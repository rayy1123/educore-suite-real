import { toJakartaIsoDate } from "@/lib/utils";
import type { z } from "zod";
import { AppError } from "@/lib/api-response";
import { supabaseAdmin } from "@/lib/db";
import type { AttendanceStatus, GuidanceTier, RoleCode } from "@/lib/enums";
import {
  AI_AGENT_TOOL_DECLARATIONS,
  AI_AGENT_TOOL_SCHEMAS,
  AI_ALL_TOOL_DECLARATIONS,
  AI_ALL_TOOL_SCHEMAS,
  AI_TOOL_SCHEMAS,
  assertValidDateRange,
  parseAiToolInput,
  type AiAgentToolName,
  type AiPhase2ToolName,
  type AiPhase4ToolName,
  type AiToolName,
  type CompareClassAttendanceInput,
  type DraftNotificationInput,
  type ExecuteApprovedActionToolInput,
  type GenerateAttendanceReportInput,
  type GenerateClassComparisonReportInput,
  type GenerateSchoolSummaryInput,
  type GetAttendanceDataInput,
  type GetAttendanceSummaryInput,
  type GetClassInformationInput,
  type GetClassScheduleInput,
  type GetEpoinOverviewInput,
  type GetStudentInformationInput,
  type GetTeacherInformationInput,
  type IdentifyAttendanceAnomaliesInput,
  type RequestApprovalToolInput,
} from "@/lib/validators/ai-tools";
import { computeNetScoreAndTier } from "@/modules/dashboard/dashboard.service";
import {
  approveAndExecuteAction,
  requestApproval,
} from "@/modules/ai/approval.service";
import type { AiToolDeclaration } from "@/modules/ai/provider";
import {
  calculateAttendanceStats,
  detectAttendanceAnomalies,
  normalizeIsoDate,
  type AttendanceAnomaly,
  type AttendanceStatsResult,
} from "@/modules/ai/analytics";
import {
  getTeacherClassIds,
  type AuthenticatedContext,
} from "@/modules/auth/rbac.guard";

function unwrapRelation<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value ?? null;
}

function assertNotStudent(auth: AuthenticatedContext): void {
  if (auth.roleCode === "SISWA") {
    throw new AppError(
      "FORBIDDEN",
      "Siswa tidak memiliki akses ke alat EduCore AI",
    );
  }
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function todayIsoUtc(): string {
  return toJakartaIsoDate();
}

async function resolveAccessibleClassScope(
  auth: AuthenticatedContext,
  requestedClassId?: string,
): Promise<{
  isGuruScoped: boolean;
  allowedClassIds: string[] | null;
}> {
  assertNotStudent(auth);

  if (auth.roleCode === "GURU") {
    const teacherClassIds = await getTeacherClassIds(auth);
    if (requestedClassId && !teacherClassIds.includes(requestedClassId)) {
      throw new AppError("FORBIDDEN", "Anda tidak memiliki akses ke kelas ini");
    }
    return {
      isGuruScoped: true,
      allowedClassIds: requestedClassId ? [requestedClassId] : teacherClassIds,
    };
  }

  return {
    isGuruScoped: false,
    allowedClassIds: requestedClassId ? [requestedClassId] : null,
  };
}

async function fetchEnrolledStudentIdsForClasses(
  classIds: string[],
): Promise<string[]> {
  if (classIds.length === 0) return [];
  const { data, error } = await supabaseAdmin
    .from("ClassEnrollment")
    .select("studentId")
    .in("classRoomId", classIds)
    .eq("isActive", true);

  if (error) throw error;
  return Array.from(
    new Set((data ?? []).map((row) => String(row.studentId))),
  );
}

async function fetchLateCountPel01(params: {
  startDate: string;
  endDate: string;
  allowedClassIds: string[] | null;
}): Promise<number> {
  if (params.allowedClassIds && params.allowedClassIds.length === 0) {
    return 0;
  }

  let scopedStudentIds: Set<string> | null = null;
  if (params.allowedClassIds) {
    const ids = await fetchEnrolledStudentIdsForClasses(params.allowedClassIds);
    if (ids.length === 0) {
      return 0;
    }
    scopedStudentIds = new Set(ids);
  }

  const nextDay = addDaysIso(params.endDate, 1);
  let pointQuery = supabaseAdmin
    .from("PointRecord")
    .select("id, studentId, category:PointCategory!inner(code)")
    .eq("category.code", "PEL-01")
    .eq("status", "APPROVED")
    .gte("occurredAt", `${params.startDate}T00:00:00.000Z`)
    .lt("occurredAt", `${nextDay}T00:00:00.000Z`);

  if (scopedStudentIds) {
    pointQuery = pointQuery.in("studentId", Array.from(scopedStudentIds));
  }

  const { data, error } = await pointQuery;
  if (error) throw error;

  if (!data) return 0;
  if (!scopedStudentIds) return data.length;
  return data.filter((row) => scopedStudentIds.has(String(row.studentId)))
    .length;
}

interface RawAttendanceRecordRow {
  id: string;
  studentId: string;
  status: AttendanceStatus | string;
  notes: string | null;
  student?:
    | { id: string; nis: string; fullName: string }
    | Array<{ id: string; nis: string; fullName: string }>
    | null;
  session?:
    | {
        id: string;
        scope: string;
        date: string;
        classRoomId: string;
        classRoom?:
          | { id: string; name: string; gradeLevel: number }
          | Array<{ id: string; name: string; gradeLevel: number }>
          | null;
      }
    | Array<{
        id: string;
        scope: string;
        date: string;
        classRoomId: string;
        classRoom?:
          | { id: string; name: string; gradeLevel: number }
          | Array<{ id: string; name: string; gradeLevel: number }>
          | null;
      }>
    | null;
}

async function fetchScopedAttendanceRecords(params: {
  startDate: string;
  endDate: string;
  allowedClassIds: string[] | null;
  status?: AttendanceStatus;
  limit?: number;
}): Promise<RawAttendanceRecordRow[]> {
  if (params.allowedClassIds && params.allowedClassIds.length === 0) {
    return [];
  }

  let recQuery = supabaseAdmin
    .from("AttendanceRecord")
    .select(
      "id, studentId, status, notes, student:Student(id, nis, fullName), session:AttendanceSession!inner(id, scope, date, classRoomId, classRoom:ClassRoom(id, name, gradeLevel))",
    )
    .gte("session.date", params.startDate)
    .lte("session.date", params.endDate);

  if (params.allowedClassIds) {
    recQuery = recQuery.in("session.classRoomId", params.allowedClassIds);
  }
  if (params.status) {
    recQuery = recQuery.eq("status", params.status);
  }
  if (params.limit !== undefined) {
    recQuery = recQuery.limit(params.limit);
  }

  const { data, error } = await recQuery;
  if (error) throw error;

  const rows = (data ?? []) as unknown as RawAttendanceRecordRow[];
  return rows.filter((row) => {
    const sess = unwrapRelation(row.session);
    if (!sess) return false;
    const d = normalizeIsoDate(String(sess.date));
    if (d < params.startDate || d > params.endDate) return false;
    if (
      params.allowedClassIds &&
      !params.allowedClassIds.includes(sess.classRoomId)
    ) {
      return false;
    }
    if (params.status && row.status !== params.status) {
      return false;
    }
    return true;
  });
}

// ============================================================================
// 1. get_attendance_data
// ============================================================================
export async function getAttendanceDataTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
) {
  assertNotStudent(auth);
  const input: GetAttendanceDataInput = parseAiToolInput(
    AI_TOOL_SCHEMAS.get_attendance_data,
    rawInput,
  );
  const { allowedClassIds } = await resolveAccessibleClassScope(
    auth,
    input.class_id,
  );

  const rows = await fetchScopedAttendanceRecords({
    startDate: input.start_date,
    endDate: input.end_date,
    allowedClassIds,
    status: input.attendance_status,
    limit: input.limit,
  });

  const formatted = rows
    .slice(0, input.limit)
    .map((row) => {
      const sess = unwrapRelation(row.session);
      const cls = unwrapRelation(sess?.classRoom);
      const stu = unwrapRelation(row.student);
      return {
        id: row.id,
        date: sess ? normalizeIsoDate(String(sess.date)) : "",
        scope: sess?.scope ?? "DAILY",
        status: row.status,
        notes: row.notes ?? null,
        classRoom: cls
          ? { id: cls.id, name: cls.name, gradeLevel: cls.gradeLevel }
          : { id: sess?.classRoomId ?? "", name: "Tidak diketahui", gradeLevel: null },
        student: stu
          ? { id: stu.id, nis: stu.nis, fullName: stu.fullName }
          : { id: row.studentId, nis: "", fullName: "Siswa" },
      };
    })
    .sort((a, b) => {
      const dateCmp = b.date.localeCompare(a.date);
      if (dateCmp !== 0) return dateCmp;
      return a.student.fullName.localeCompare(b.student.fullName);
    });

  return {
    period: { start_date: input.start_date, end_date: input.end_date },
    filters: {
      class_id: input.class_id ?? null,
      attendance_status: input.attendance_status ?? null,
      limit: input.limit,
    },
    total_returned: formatted.length,
    records: formatted,
  };
}

// ============================================================================
// 2. get_attendance_summary
// ============================================================================
export async function getAttendanceSummaryTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
) {
  assertNotStudent(auth);
  const input: GetAttendanceSummaryInput = parseAiToolInput(
    AI_TOOL_SCHEMAS.get_attendance_summary,
    rawInput,
  );
  const { allowedClassIds } = await resolveAccessibleClassScope(
    auth,
    input.class_id,
  );

  const [records, lateCount] = await Promise.all([
    fetchScopedAttendanceRecords({
      startDate: input.start_date,
      endDate: input.end_date,
      allowedClassIds,
    }),
    fetchLateCountPel01({
      startDate: input.start_date,
      endDate: input.end_date,
      allowedClassIds,
    }),
  ]);

  const distinctSessions = new Set<string>();
  for (const r of records) {
    const sess = unwrapRelation(r.session);
    if (sess?.id) distinctSessions.add(sess.id);
  }

  const stats: AttendanceStatsResult = calculateAttendanceStats(
    records,
    lateCount,
  );

  return {
    period: { start_date: input.start_date, end_date: input.end_date },
    class_id: input.class_id ?? null,
    scoped_class_count: allowedClassIds ? allowedClassIds.length : null,
    session_count: distinctSessions.size,
    ...stats,
    data_notes: [
      "late_count dihitung dari PointRecord kategori PEL-01 (APPROVED) pada periode yang sama karena AttendanceStatus hanya memiliki HADIR, IZIN, SAKIT, dan ALPHA.",
    ],
  };
}

// ============================================================================
// 3. compare_class_attendance
// ============================================================================
interface RawClassCompareRow {
  id: string;
  name: string;
  gradeLevel: number;
  major?:
    | { id: string; code: string; name: string }
    | Array<{ id: string; code: string; name: string }>
    | null;
  academicYear?:
    | { id: string; name: string; isActive: boolean }
    | Array<{ id: string; name: string; isActive: boolean }>
    | null;
  enrollments?: Array<{ id: string; isActive: boolean }> | null;
}

export async function compareClassAttendanceTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
) {
  assertNotStudent(auth);
  const input: CompareClassAttendanceInput = parseAiToolInput(
    AI_TOOL_SCHEMAS.compare_class_attendance,
    rawInput,
  );
  const { allowedClassIds } = await resolveAccessibleClassScope(auth);

  if (allowedClassIds && allowedClassIds.length === 0) {
    return {
      period: { start_date: input.start_date, end_date: input.end_date },
      grade_level: input.grade_level ?? null,
      total_classes: 0,
      overall_stats: calculateAttendanceStats([], 0),
      classes: [],
      highest_attendance_class: null,
      lowest_attendance_class: null,
    };
  }

  let classQuery = supabaseAdmin
    .from("ClassRoom")
    .select(
      "id, name, gradeLevel, major:Major(id, code, name), academicYear:AcademicYear(id, name, isActive), enrollments:ClassEnrollment(id, isActive)",
    )
    .order("gradeLevel", { ascending: true })
    .order("name", { ascending: true });

  if (allowedClassIds) {
    classQuery = classQuery.in("id", allowedClassIds);
  }
  if (input.grade_level !== undefined) {
    classQuery = classQuery.eq("gradeLevel", input.grade_level);
  }

  const { data: rawClasses, error: clsErr } = await classQuery;
  if (clsErr) throw clsErr;

  const allClasses = ((rawClasses ?? []) as unknown as RawClassCompareRow[]).filter(
    (cls) => {
      if (input.grade_level !== undefined && cls.gradeLevel !== input.grade_level) {
        return false;
      }
      if (allowedClassIds && !allowedClassIds.includes(cls.id)) {
        return false;
      }
      return true;
    },
  );

  const hasActiveYearClasses = allClasses.some(
    (c) => unwrapRelation(c.academicYear)?.isActive === true,
  );
  const targetClasses = hasActiveYearClasses
    ? allClasses.filter((c) => unwrapRelation(c.academicYear)?.isActive === true)
    : allClasses;

  const targetClassIds = targetClasses.map((c) => c.id);
  const records = await fetchScopedAttendanceRecords({
    startDate: input.start_date,
    endDate: input.end_date,
    allowedClassIds: targetClassIds,
  });

  const recordsByClass = new Map<string, RawAttendanceRecordRow[]>();
  for (const rec of records) {
    const sess = unwrapRelation(rec.session);
    if (!sess) continue;
    const bucket = recordsByClass.get(sess.classRoomId) ?? [];
    bucket.push(rec);
    recordsByClass.set(sess.classRoomId, bucket);
  }

  const classComparisons = targetClasses
    .map((cls) => {
      const major = unwrapRelation(cls.major);
      const enrolledStudents = (cls.enrollments ?? []).filter(
        (e) => e.isActive,
      ).length;
      const clsRecords = recordsByClass.get(cls.id) ?? [];
      const stats = calculateAttendanceStats(clsRecords, 0);
      return {
        classRoomId: cls.id,
        className: cls.name,
        gradeLevel: cls.gradeLevel,
        majorCode: major?.code ?? null,
        majorName: major?.name ?? null,
        enrolledStudents,
        ...stats,
      };
    })
    .sort((a, b) => {
      const hasA = a.total_records > 0 ? 1 : 0;
      const hasB = b.total_records > 0 ? 1 : 0;
      if (hasA !== hasB) return hasB - hasA;
      if (b.attendance_percentage !== a.attendance_percentage) {
        return b.attendance_percentage - a.attendance_percentage;
      }
      return a.className.localeCompare(b.className);
    });

  const withData = classComparisons.filter((c) => c.total_records > 0);
  const overallStats = calculateAttendanceStats(records, 0);

  return {
    period: { start_date: input.start_date, end_date: input.end_date },
    grade_level: input.grade_level ?? null,
    total_classes: classComparisons.length,
    overall_stats: overallStats,
    classes: classComparisons,
    highest_attendance_class: withData[0] ?? null,
    lowest_attendance_class:
      withData.length > 0 ? (withData[withData.length - 1] ?? null) : null,
  };
}

// ============================================================================
// 4. identify_attendance_anomalies
// ============================================================================
export async function identifyAttendanceAnomaliesTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
) {
  assertNotStudent(auth);
  const input: IdentifyAttendanceAnomaliesInput = parseAiToolInput(
    AI_TOOL_SCHEMAS.identify_attendance_anomalies,
    rawInput,
  );
  const { allowedClassIds } = await resolveAccessibleClassScope(
    auth,
    input.class_id,
  );

  if (allowedClassIds && allowedClassIds.length === 0) {
    return {
      period: { start_date: input.start_date, end_date: input.end_date },
      class_id: input.class_id ?? null,
      total_anomalies: 0,
      by_type: {
        MISSING_DAILY_SESSION: 0,
        INCOMPLETE_SESSION: 0,
        DUPLICATE_DAILY_SESSION: 0,
        CONFLICTING_SAME_DAY_RECORD: 0,
      },
      anomalies: [] as AttendanceAnomaly[],
      verification_policy:
        "Seluruh anomali bersifat indikatif dan memerlukan verifikasi manusia (bukan klasifikasi pelanggaran otomatis).",
    };
  }

  let classQuery = supabaseAdmin
    .from("ClassRoom")
    .select(
      "id, name, gradeLevel, academicYear:AcademicYear(id, isActive), enrollments:ClassEnrollment(id, studentId, isActive)",
    )
    .order("name", { ascending: true });

  if (allowedClassIds) {
    classQuery = classQuery.in("id", allowedClassIds);
  }

  const { data: rawClasses, error: clsErr } = await classQuery;
  if (clsErr) throw clsErr;

  const fetchedClasses = (rawClasses ?? []) as unknown as Array<{
    id: string;
    name: string;
    academicYear?:
      | { id: string; isActive: boolean }
      | Array<{ id: string; isActive: boolean }>
      | null;
    enrollments?: Array<{ id: string; studentId: string; isActive: boolean }> | null;
  }>;

  const hasActiveYear = fetchedClasses.some(
    (c) => unwrapRelation(c.academicYear)?.isActive === true,
  );
  const scopedClasses = (
    hasActiveYear && !input.class_id
      ? fetchedClasses.filter(
          (c) => unwrapRelation(c.academicYear)?.isActive === true,
        )
      : fetchedClasses
  ).filter((c) => !allowedClassIds || allowedClassIds.includes(c.id));

  const enrollmentsByClass: Record<string, number> = {};
  for (const cls of scopedClasses) {
    enrollmentsByClass[cls.id] = (cls.enrollments ?? []).filter(
      (e) => e.isActive,
    ).length;
  }

  const classIdsForQuery = scopedClasses.map((c) => c.id);
  if (classIdsForQuery.length === 0) {
    return {
      period: { start_date: input.start_date, end_date: input.end_date },
      class_id: input.class_id ?? null,
      total_anomalies: 0,
      by_type: {
        MISSING_DAILY_SESSION: 0,
        INCOMPLETE_SESSION: 0,
        DUPLICATE_DAILY_SESSION: 0,
        CONFLICTING_SAME_DAY_RECORD: 0,
      },
      anomalies: [] as AttendanceAnomaly[],
      verification_policy:
        "Seluruh anomali bersifat indikatif dan memerlukan verifikasi manusia (bukan klasifikasi pelanggaran otomatis).",
    };
  }

  const sessionQuery = supabaseAdmin
    .from("AttendanceSession")
    .select("id, classRoomId, scope, date")
    .in("classRoomId", classIdsForQuery)
    .gte("date", input.start_date)
    .lte("date", input.end_date);

  const { data: rawSessions, error: sessErr } = await sessionQuery;
  if (sessErr) throw sessErr;

  const sessions = ((rawSessions ?? []) as Array<{
    id: string;
    classRoomId: string;
    scope: string;
    date: string;
  }>).filter((s) => {
    const d = normalizeIsoDate(String(s.date));
    return (
      d >= input.start_date &&
      d <= input.end_date &&
      classIdsForQuery.includes(s.classRoomId)
    );
  });

  const sessionIds = sessions.map((s) => s.id);
  let records: Array<{
    sessionId: string;
    studentId: string;
    status: string;
    studentName?: string | null;
  }> = [];

  if (sessionIds.length > 0) {
    const { data: rawRecords, error: recErr } = await supabaseAdmin
      .from("AttendanceRecord")
      .select("sessionId, studentId, status, student:Student(fullName)")
      .in("sessionId", sessionIds);

    if (recErr) throw recErr;

    records = (rawRecords ?? []).map((rec) => {
      const stu = unwrapRelation(
        rec.student as
          | { fullName?: string | null }
          | Array<{ fullName?: string | null }>
          | null,
      );
      return {
        sessionId: String(rec.sessionId),
        studentId: String(rec.studentId),
        status: String(rec.status),
        studentName: stu?.fullName ?? null,
      };
    });
  }

  const anomalies = detectAttendanceAnomalies({
    classes: scopedClasses.map((c) => ({ id: c.id, name: c.name })),
    enrollmentsByClass,
    sessions,
    records,
    startDate: input.start_date,
    endDate: input.end_date,
  });

  const byType = {
    MISSING_DAILY_SESSION: 0,
    INCOMPLETE_SESSION: 0,
    DUPLICATE_DAILY_SESSION: 0,
    CONFLICTING_SAME_DAY_RECORD: 0,
  };
  for (const a of anomalies) {
    byType[a.type] += 1;
  }

  return {
    period: { start_date: input.start_date, end_date: input.end_date },
    class_id: input.class_id ?? null,
    total_anomalies: anomalies.length,
    by_type: byType,
    anomalies,
    verification_policy:
      "Seluruh anomali bersifat indikatif dan memerlukan verifikasi manusia (bukan klasifikasi pelanggaran otomatis).",
  };
}

function normalizePersonPhonetic(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(?:s\.?pd|m\.?pd|s\.?kom|m\.?kom|s\.?ds|m\.?t|s\.?t|s\.?ag|pak|bu|ibu|bapak|ustad|ustadz)\b/g, " ")
    .replace(/ph/g, "f")
    .replace(/sy|sh/g, "s")
    .replace(/dz|zh/g, "z")
    .replace(/ch/g, "c")
    .replace(/oe/g, "u")
    .replace(/v/g, "f")
    .replace(/q/g, "k")
    .replace(/(.)\1+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        (curr[j - 1] ?? 0) + 1,
        (prev[j] ?? 0) + 1,
        (prev[j - 1] ?? 0) + cost,
      );
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j] ?? 0;
  }
  return prev[b.length] ?? 0;
}

function matchesPersonQuery(
  query: string,
  fields: Array<string | null | undefined>,
): boolean {
  const rawHay = fields.filter(Boolean).join(" ").toLowerCase();
  const rawNeedle = query.toLowerCase().trim();
  if (!rawNeedle) return true;
  if (rawHay.includes(rawNeedle)) return true;

  const normHay = normalizePersonPhonetic(fields.filter(Boolean).join(" "));
  const normNeedle = normalizePersonPhonetic(query);
  if (!normNeedle || !normHay) return false;
  if (normHay.includes(normNeedle)) return true;

  const needleTokens = normNeedle.split(" ").filter((t) => t.length >= 2);
  const hayTokens = normHay.split(" ").filter((t) => t.length >= 2);
  if (needleTokens.length === 0 || hayTokens.length === 0) return false;

  return needleTokens.every((nt) =>
    hayTokens.some((ht) => {
      if (ht.includes(nt) || (nt.length >= 4 && nt.includes(ht))) return true;
      const maxDist = nt.length >= 6 ? 2 : nt.length >= 4 ? 1 : 0;
      return maxDist > 0 && levenshteinDistance(nt, ht) <= maxDist;
    }),
  );
}

// ============================================================================
// 5. get_student_information (PII minimized!)
// ============================================================================
export async function getStudentInformationTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
) {
  assertNotStudent(auth);
  const input: GetStudentInformationInput = parseAiToolInput(
    AI_TOOL_SCHEMAS.get_student_information,
    rawInput,
  );
  const { allowedClassIds } = await resolveAccessibleClassScope(
    auth,
    input.class_id,
  );

  if (allowedClassIds && allowedClassIds.length === 0) {
    return {
      total_returned: 0,
      filters: {
        search: input.search ?? null,
        class_id: input.class_id ?? null,
        status: input.status ?? null,
        sort_by: input.sort_by,
        limit: input.limit,
      },
      students: [],
    };
  }

  let scopedStudentIds: string[] | null = null;
  if (allowedClassIds) {
    scopedStudentIds = await fetchEnrolledStudentIdsForClasses(allowedClassIds);
    if (scopedStudentIds.length === 0) {
      return {
        total_returned: 0,
        filters: {
          search: input.search ?? null,
          class_id: input.class_id ?? null,
          status: input.status ?? null,
          sort_by: input.sort_by,
          limit: input.limit,
        },
        students: [],
      };
    }
  }

  const buildStudentSelectQuery = (applySearchFilter: boolean, maxRows: number) => {
    // Strictly omit phone, address, birthPlace, birthDate, Guardian, and User.email
    let q = supabaseAdmin
      .from("Student")
      .select(
        `
      id,
      nis,
      nisn,
      fullName,
      gender,
      entryYear,
      status,
      createdAt,
      enrollments:ClassEnrollment(
        id,
        classRoomId,
        isActive,
        classRoom:ClassRoom(
          id,
          name,
          gradeLevel,
          major:Major(code, name),
          homeroomTeacher:TeacherStaff(id, fullName)
        )
      )
    `,
      )
      .is("deletedAt", null)
      .order(input.sort_by === "newest" ? "createdAt" : "fullName", {
        ascending: input.sort_by !== "newest",
      })
      .limit(maxRows);

    if (scopedStudentIds) {
      q = q.in("id", scopedStudentIds);
    }
    if (input.status) {
      q = q.eq("status", input.status);
    }
    if (applySearchFilter && input.search) {
      const term = input.search.replace(/[,%()]/g, " ").trim();
      if (term.length > 0) {
        q = q.or(
          `fullName.ilike.%${term}%,nis.ilike.%${term}%,nisn.ilike.%${term}%`,
        );
      }
    }
    return q;
  };

  const { data, error } = await buildStudentSelectQuery(true, input.limit);
  if (error) throw error;

  let candidateRows = (data ?? []) as Array<Record<string, unknown>>;
  if (input.search && candidateRows.length === 0) {
    const fallbackRes = await buildStudentSelectQuery(false, 300);
    if (!fallbackRes.error && Array.isArray(fallbackRes.data)) {
      candidateRows = fallbackRes.data as Array<Record<string, unknown>>;
    }
  }

  const matchedRows = candidateRows
    .filter((row) => {
      if (scopedStudentIds && !scopedStudentIds.includes(String(row.id))) {
        return false;
      }
      if (input.status && row.status !== input.status) {
        return false;
      }
      if (input.search) {
        return matchesPersonQuery(input.search, [
          row.fullName as string | null,
          row.nis as string | null,
          row.nisn as string | null,
        ]);
      }
      return true;
    })
    .slice(0, input.limit);

  // Enrich focused results (1..5 students) with live E-Poin & Attendance summaries
  const epoinByStudent = new Map<
    string,
    { netScore: number; guidanceTier: string; totalRecords: number }
  >();
  const attendanceByStudent = new Map<
    string,
    { total: number; hadir: number; izin: number; sakit: number; alpha: number }
  >();

  if (matchedRows.length >= 1 && matchedRows.length <= 5) {
    const studentIds = matchedRows.map((r) => String(r.id));
    try {
      const [pointRes, attRes] = await Promise.all([
        supabaseAdmin
          .from("PointRecord")
          .select("studentId, type, pointsSnapshot, status")
          .in("studentId", studentIds)
          .eq("status", "APPROVED"),
        supabaseAdmin
          .from("AttendanceRecord")
          .select("studentId, status")
          .in("studentId", studentIds),
      ]);

      if (Array.isArray(pointRes?.data)) {
        const pointAgg = new Map<
          string,
          { achievement: number; violation: number; count: number }
        >();
        for (const p of pointRes.data as Array<{
          studentId: string;
          type?: string;
          pointsSnapshot?: number;
        }>) {
          const cur = pointAgg.get(p.studentId) ?? {
            achievement: 0,
            violation: 0,
            count: 0,
          };
          const pts = Math.abs(Number(p.pointsSnapshot ?? 0));
          if (p.type === "VIOLATION") cur.violation += pts;
          else cur.achievement += pts;
          cur.count += 1;
          pointAgg.set(p.studentId, cur);
        }
        for (const sid of studentIds) {
          const agg = pointAgg.get(sid) ?? {
            achievement: 0,
            violation: 0,
            count: 0,
          };
          const { netScore, guidanceTier } = computeNetScoreAndTier(
            agg.achievement,
            agg.violation,
          );
          epoinByStudent.set(sid, {
            netScore,
            guidanceTier,
            totalRecords: agg.count,
          });
        }
      }

      if (Array.isArray(attRes?.data)) {
        for (const sid of studentIds) {
          attendanceByStudent.set(sid, {
            total: 0,
            hadir: 0,
            izin: 0,
            sakit: 0,
            alpha: 0,
          });
        }
        for (const a of attRes.data as Array<{ studentId: string; status: string }>) {
          const cur = attendanceByStudent.get(a.studentId);
          if (!cur) continue;
          cur.total += 1;
          if (a.status === "HADIR") cur.hadir += 1;
          else if (a.status === "IZIN") cur.izin += 1;
          else if (a.status === "SAKIT") cur.sakit += 1;
          else if (a.status === "ALPHA") cur.alpha += 1;
        }
      }
    } catch {
      // Enrichment is optional; preserve base student dossier if secondary queries fail
    }
  }

  const students = matchedRows.map((row) => {
    const enrollments = (row.enrollments ?? []) as unknown as Array<{
      id: string;
      classRoomId: string;
      isActive: boolean;
      classRoom:
        | {
            id: string;
            name: string;
            gradeLevel: number;
            major?: { code: string; name: string } | Array<{ code: string; name: string }> | null;
            homeroomTeacher?:
              | { id: string; fullName: string }
              | Array<{ id: string; fullName: string }>
              | null;
          }
        | Array<{
            id: string;
            name: string;
            gradeLevel: number;
            major?: { code: string; name: string } | Array<{ code: string; name: string }> | null;
            homeroomTeacher?:
              | { id: string; fullName: string }
              | Array<{ id: string; fullName: string }>
              | null;
          }>
        | null;
    }>;
    const activeEnrollment = enrollments.find((e) => e.isActive) ?? null;
    const classRoom = unwrapRelation(activeEnrollment?.classRoom);
    const major = unwrapRelation(classRoom?.major);
    const homeroomTeacher = unwrapRelation(classRoom?.homeroomTeacher);
    const sid = String(row.id);

    return {
      id: sid,
      nis: String(row.nis),
      nisn: (row.nisn as string | null) ?? null,
      fullName: String(row.fullName),
      gender: String(row.gender),
      entryYear: Number(row.entryYear),
      status: String(row.status),
      createdAt: (row.createdAt as string | null) ?? null,
      classRoom: classRoom
        ? {
            id: classRoom.id,
            name: classRoom.name,
            gradeLevel: classRoom.gradeLevel,
            majorCode: major?.code ?? null,
            majorName: major?.name ?? null,
            homeroomTeacherName: homeroomTeacher?.fullName ?? null,
          }
        : null,
      epoinSummary: epoinByStudent.get(sid) ?? null,
      attendanceSummary: attendanceByStudent.get(sid) ?? null,
    };
  });

  return {
    total_returned: students.length,
    filters: {
      search: input.search ?? null,
      class_id: input.class_id ?? null,
      status: input.status ?? null,
      sort_by: input.sort_by,
      limit: input.limit,
    },
    students,
  };
}

// ============================================================================
// 6. get_class_information
// ============================================================================
export async function getClassInformationTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
) {
  assertNotStudent(auth);
  const input: GetClassInformationInput = parseAiToolInput(
    AI_TOOL_SCHEMAS.get_class_information,
    rawInput,
  );
  const { allowedClassIds } = await resolveAccessibleClassScope(
    auth,
    input.class_id,
  );

  if (allowedClassIds && allowedClassIds.length === 0) {
    return {
      total_classes: 0,
      filters: {
        class_id: input.class_id ?? null,
        grade_level: input.grade_level ?? null,
        major_code: input.major_code ?? null,
      },
      classes: [],
    };
  }

  let classQuery = supabaseAdmin
    .from("ClassRoom")
    .select(
      `
      id,
      name,
      gradeLevel,
      majorId,
      academicYearId,
      homeroomTeacherId,
      major:Major(id, code, name),
      academicYear:AcademicYear(id, name, isActive),
      homeroomTeacher:TeacherStaff(id, nip, fullName),
      enrollments:ClassEnrollment(id, isActive)
    `,
    )
    .order("gradeLevel", { ascending: true })
    .order("name", { ascending: true });

  if (input.class_id) {
    classQuery = classQuery.eq("id", input.class_id);
  }
  if (allowedClassIds) {
    classQuery = classQuery.in("id", allowedClassIds);
  }
  if (input.grade_level !== undefined) {
    classQuery = classQuery.eq("gradeLevel", input.grade_level);
  }

  const { data, error } = await classQuery;
  if (error) throw error;

  const majorCodeFilter = input.major_code?.toUpperCase() ?? null;
  const rows = (data ?? []) as unknown as Array<{
    id: string;
    name: string;
    gradeLevel: number;
    major?:
      | { id: string; code: string; name: string }
      | Array<{ id: string; code: string; name: string }>
      | null;
    academicYear?:
      | { id: string; name: string; isActive: boolean }
      | Array<{ id: string; name: string; isActive: boolean }>
      | null;
    homeroomTeacher?:
      | { id: string; nip: string | null; fullName: string }
      | Array<{ id: string; nip: string | null; fullName: string }>
      | null;
    enrollments?: Array<{ id: string; isActive: boolean }> | null;
  }>;

  const hasActiveYear = rows.some(
    (c) => unwrapRelation(c.academicYear)?.isActive === true,
  );

  const classes = rows
    .filter((cls) => {
      if (hasActiveYear && unwrapRelation(cls.academicYear)?.isActive !== true) {
        return false;
      }
      if (input.class_id && cls.id !== input.class_id) {
        return false;
      }
      if (allowedClassIds && !allowedClassIds.includes(cls.id)) {
        return false;
      }
      if (input.grade_level !== undefined && cls.gradeLevel !== input.grade_level) {
        return false;
      }
      if (majorCodeFilter) {
        const major = unwrapRelation(cls.major);
        if ((major?.code ?? "").toUpperCase() !== majorCodeFilter) {
          return false;
        }
      }
      return true;
    })
    .map((cls) => {
      const major = unwrapRelation(cls.major);
      const academicYear = unwrapRelation(cls.academicYear);
      const homeroomTeacher = unwrapRelation(cls.homeroomTeacher);
      const studentCount = (cls.enrollments ?? []).filter(
        (e) => e.isActive,
      ).length;

      return {
        id: cls.id,
        name: cls.name,
        gradeLevel: cls.gradeLevel,
        major: major ? { id: major.id, code: major.code, name: major.name } : null,
        academicYear: academicYear
          ? {
              id: academicYear.id,
              name: academicYear.name,
              isActive: academicYear.isActive,
            }
          : null,
        homeroomTeacher: homeroomTeacher
          ? {
              id: homeroomTeacher.id,
              nip: homeroomTeacher.nip ?? null,
              fullName: homeroomTeacher.fullName,
            }
          : null,
        studentCount,
      };
    });

  return {
    total_classes: classes.length,
    filters: {
      class_id: input.class_id ?? null,
      grade_level: input.grade_level ?? null,
      major_code: input.major_code ?? null,
    },
    classes,
  };
}

// ============================================================================
// 7. get_class_schedule
// ============================================================================
export async function getClassScheduleTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
) {
  assertNotStudent(auth);
  const input: GetClassScheduleInput = parseAiToolInput(
    AI_TOOL_SCHEMAS.get_class_schedule,
    rawInput,
  );
  const { allowedClassIds } = await resolveAccessibleClassScope(
    auth,
    input.class_id,
  );

  if (
    auth.roleCode === "GURU" &&
    input.teacher_id &&
    input.teacher_id !== auth.teacherId
  ) {
    throw new AppError(
      "FORBIDDEN",
      "Guru hanya dapat melihat jadwal mengajarnya sendiri",
    );
  }

  if (allowedClassIds && allowedClassIds.length === 0) {
    return {
      filters: {
        class_id: input.class_id ?? null,
        teacher_id: input.teacher_id ?? null,
      },
      teaching_assignments: [],
      duty_events: [],
      data_note:
        "Jadwal diturunkan dari penugasan mengajar (TeachingAssignment) dan jadwal piket (DutyEvent) aktif.",
    };
  }

  let assignQuery = supabaseAdmin
    .from("TeachingAssignment")
    .select(
      `
      id,
      teacherId,
      subjectId,
      classRoomId,
      semesterId,
      teacher:TeacherStaff(id, nip, fullName, staffType),
      subject:Subject(id, code, name, kkm),
      classRoom:ClassRoom(id, name, gradeLevel),
      semester:Semester(id, number, name, isActive)
    `,
    );

  if (allowedClassIds) {
    assignQuery = assignQuery.in("classRoomId", allowedClassIds);
  }
  if (input.teacher_id) {
    assignQuery = assignQuery.eq("teacherId", input.teacher_id);
  }

  const dutyQuery = supabaseAdmin
    .from("DutyEvent")
    .select(
      `
      id,
      title,
      area,
      startsAt,
      endsAt,
      status,
      notes,
      assignments:DutyEventAssignment(
        teacherId,
        teacher:TeacherStaff(id, nip, fullName)
      )
    `,
    )
    .in("status", ["SCHEDULED", "ACTIVE"])
    .order("startsAt", { ascending: true });

  const [assignRes, dutyRes] = await Promise.all([assignQuery, dutyQuery]);
  if (assignRes.error) throw assignRes.error;
  if (dutyRes.error) throw dutyRes.error;

  const teachingAssignments = (
    (assignRes.data ?? []) as unknown as Array<{
      id: string;
      teacherId: string;
      classRoomId: string;
      semesterId: string;
      teacher?:
        | { id: string; nip: string | null; fullName: string; staffType: string }
        | Array<{ id: string; nip: string | null; fullName: string; staffType: string }>
        | null;
      subject?:
        | { id: string; code: string; name: string; kkm: number }
        | Array<{ id: string; code: string; name: string; kkm: number }>
        | null;
      classRoom?:
        | { id: string; name: string; gradeLevel: number }
        | Array<{ id: string; name: string; gradeLevel: number }>
        | null;
      semester?:
        | { id: string; number: number; name: string; isActive: boolean }
        | Array<{ id: string; number: number; name: string; isActive: boolean }>
        | null;
    }>
  )
    .filter((a) => {
      if (allowedClassIds && !allowedClassIds.includes(a.classRoomId)) {
        return false;
      }
      if (input.teacher_id && a.teacherId !== input.teacher_id) {
        return false;
      }
      return true;
    })
    .map((a) => {
      const teacher = unwrapRelation(a.teacher);
      const subject = unwrapRelation(a.subject);
      const classRoom = unwrapRelation(a.classRoom);
      const semester = unwrapRelation(a.semester);
      return {
        id: a.id,
        classRoom: classRoom
          ? {
              id: classRoom.id,
              name: classRoom.name,
              gradeLevel: classRoom.gradeLevel,
            }
          : null,
        subject: subject
          ? {
              id: subject.id,
              code: subject.code,
              name: subject.name,
              kkm: subject.kkm,
            }
          : null,
        teacher: teacher
          ? {
              id: teacher.id,
              nip: teacher.nip ?? null,
              fullName: teacher.fullName,
              staffType: teacher.staffType,
            }
          : null,
        semester: semester
          ? {
              id: semester.id,
              number: semester.number,
              name: semester.name,
              isActive: semester.isActive,
            }
          : null,
      };
    });

  const targetTeacherId =
    auth.roleCode === "GURU" ? auth.teacherId : (input.teacher_id ?? null);

  const dutyEvents = (
    (dutyRes.data ?? []) as unknown as Array<{
      id: string;
      title: string;
      area: string;
      startsAt: string;
      endsAt: string;
      status: string;
      notes: string | null;
      assignments?: Array<{
        teacherId: string;
        teacher?:
          | { id: string; nip: string | null; fullName: string }
          | Array<{ id: string; nip: string | null; fullName: string }>
          | null;
      }> | null;
    }>
  )
    .filter((ev) => {
      if (!targetTeacherId) return true;
      return (ev.assignments ?? []).some(
        (asg) => asg.teacherId === targetTeacherId,
      );
    })
    .map((ev) => ({
      id: ev.id,
      title: ev.title,
      area: ev.area,
      startsAt: ev.startsAt,
      endsAt: ev.endsAt,
      status: ev.status,
      notes: ev.notes ?? null,
      teachers: (ev.assignments ?? []).map((asg) => {
        const t = unwrapRelation(asg.teacher);
        return {
          id: asg.teacherId,
          nip: t?.nip ?? null,
          fullName: t?.fullName ?? "Guru",
        };
      }),
    }));

  return {
    filters: {
      class_id: input.class_id ?? null,
      teacher_id: input.teacher_id ?? null,
    },
    teaching_assignments: teachingAssignments,
    duty_events: dutyEvents,
    data_note:
      "Jadwal diturunkan dari penugasan mengajar (TeachingAssignment) dan jadwal piket (DutyEvent) aktif.",
  };
}

// ============================================================================
// 8. get_teacher_information (PII minimized!)
// ============================================================================
export async function getTeacherInformationTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
) {
  assertNotStudent(auth);
  const input: GetTeacherInformationInput = parseAiToolInput(
    AI_TOOL_SCHEMAS.get_teacher_information,
    rawInput,
  );

  if (auth.roleCode === "GURU" && !auth.teacherId) {
    return {
      total_returned: 0,
      filters: {
        search: input.search ?? null,
        staff_type: input.staff_type ?? null,
      },
      teachers: [],
    };
  }

  const buildTeacherSelectQuery = (applySearchFilter: boolean) => {
    // Strictly omit phone, email, and photoUrl
    let q = supabaseAdmin
      .from("TeacherStaff")
      .select(
        `
      id,
      userId,
      nip,
      nuptk,
      fullName,
      staffType,
      isActive,
      homeroomClasses:ClassRoom(id, name, gradeLevel),
      teachingAssignments:TeachingAssignment(
        id,
        subject:Subject(code, name),
        classRoom:ClassRoom(id, name, gradeLevel)
      )
    `,
      )
      .is("deletedAt", null)
      .order("fullName", { ascending: true });

    if (auth.roleCode === "GURU" && auth.teacherId) {
      q = q.eq("id", auth.teacherId);
    }
    if (input.staff_type) {
      q = q.eq("staffType", input.staff_type);
    }
    if (applySearchFilter && input.search) {
      const term = input.search.replace(/[,%()]/g, " ").trim();
      if (term.length > 0) {
        q = q.or(
          `fullName.ilike.%${term}%,nip.ilike.%${term}%,nuptk.ilike.%${term}%`,
        );
      }
    }
    return q;
  };

  const { data, error } = await buildTeacherSelectQuery(true);
  if (error) throw error;

  let candidateTeachers = (data ?? []) as Array<Record<string, unknown>>;
  if (input.search && candidateTeachers.length === 0) {
    const fallbackRes = await buildTeacherSelectQuery(false);
    if (!fallbackRes.error && Array.isArray(fallbackRes.data)) {
      candidateTeachers = fallbackRes.data as Array<Record<string, unknown>>;
    }
  }

  const teachers = candidateTeachers
    .filter((row) => {
      if (auth.roleCode === "GURU" && row.id !== auth.teacherId) {
        return false;
      }
      if (input.staff_type && row.staffType !== input.staff_type) {
        return false;
      }
      if (input.search) {
        const homeroomNames = ((row.homeroomClasses ?? []) as Array<{ name?: string }>).map(
          (c) => c.name,
        );
        const assignmentFields = (
          (row.teachingAssignments ?? []) as unknown as Array<{
            subject?: { code?: string; name?: string } | Array<{ code?: string; name?: string }> | null;
            classRoom?: { name?: string } | Array<{ name?: string }> | null;
          }>
        ).flatMap((a) => {
          const s = unwrapRelation(a.subject);
          const c = unwrapRelation(a.classRoom);
          return [s?.code, s?.name, c?.name];
        });
        return matchesPersonQuery(input.search, [
          row.fullName as string | null,
          row.nip as string | null,
          row.nuptk as string | null,
          String(row.staffType ?? ""),
          ...homeroomNames,
          ...assignmentFields,
        ]);
      }
      return true;
    })
    .map((row) => {
      const homeroomClasses = (
        (row.homeroomClasses ?? []) as Array<{
          id: string;
          name: string;
          gradeLevel: number;
        }>
      ).map((c) => ({ id: c.id, name: c.name, gradeLevel: c.gradeLevel }));

      const teachingAssignments = (
        (row.teachingAssignments ?? []) as unknown as Array<{
          id: string;
          subject?:
            | { code: string; name: string }
            | Array<{ code: string; name: string }>
            | null;
          classRoom?:
            | { id: string; name: string; gradeLevel: number }
            | Array<{ id: string; name: string; gradeLevel: number }>
            | null;
        }>
      ).map((a) => {
        const subj = unwrapRelation(a.subject);
        const cls = unwrapRelation(a.classRoom);
        return {
          id: a.id,
          subjectCode: subj?.code ?? null,
          subjectName: subj?.name ?? null,
          classRoomId: cls?.id ?? null,
          className: cls?.name ?? null,
        };
      });

      return {
        id: String(row.id),
        userId: String(row.userId),
        nip: (row.nip as string | null) ?? null,
        nuptk: (row.nuptk as string | null) ?? null,
        fullName: String(row.fullName),
        staffType: String(row.staffType),
        isActive: Boolean(row.isActive),
        homeroomClasses,
        teachingAssignments,
      };
    });

  return {
    total_returned: teachers.length,
    filters: {
      search: input.search ?? null,
      staff_type: input.staff_type ?? null,
    },
    teachers,
  };
}

// ============================================================================
// 9. generate_attendance_report
// ============================================================================
export async function generateAttendanceReportTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
) {
  assertNotStudent(auth);
  const input: GenerateAttendanceReportInput = parseAiToolInput(
    AI_TOOL_SCHEMAS.generate_attendance_report,
    rawInput,
  );
  const { allowedClassIds } = await resolveAccessibleClassScope(
    auth,
    input.class_id,
  );

  const [summary, anomalyReport, scopedRecords] = await Promise.all([
    getAttendanceSummaryTool(auth, input),
    identifyAttendanceAnomaliesTool(auth, input),
    fetchScopedAttendanceRecords({
      startDate: input.start_date,
      endDate: input.end_date,
      allowedClassIds,
    }),
  ]);

  const byDateMap = new Map<string, RawAttendanceRecordRow[]>();
  for (const rec of scopedRecords) {
    const sess = unwrapRelation(rec.session);
    if (!sess) continue;
    const dateKey = normalizeIsoDate(String(sess.date));
    const list = byDateMap.get(dateKey) ?? [];
    list.push(rec);
    byDateMap.set(dateKey, list);
  }

  const dailyBreakdown = Array.from(byDateMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => ({
      date,
      ...calculateAttendanceStats(list, 0),
    }));

  const observations: string[] = [];
  if (summary.total_records === 0) {
    observations.push(
      `Tidak ditemukan catatan kehadiran pada periode ${input.start_date} s.d. ${input.end_date}.`,
    );
  } else {
    observations.push(
      `Tingkat kehadiran tercatat sebesar ${summary.attendance_percentage}% (${summary.present_count} hadir dari ${summary.total_records} rekaman absensi pada ${summary.session_count} sesi).`,
    );
    observations.push(
      `Rincian ketidakhadiran: ALPHA ${summary.absent_count}, IZIN ${summary.excused_count}, SAKIT ${summary.sick_count}, serta ${summary.late_count} catatan keterlambatan (PEL-01).`,
    );
  }

  if (anomalyReport.total_anomalies > 0) {
    observations.push(
      `Terdeteksi ${anomalyReport.total_anomalies} anomali pencatatan kehadiran yang memerlukan verifikasi manusia.`,
    );
  }

  const limitations: string[] = [
    "late_count bersumber dari PointRecord kategori PEL-01 (APPROVED) karena AttendanceStatus tidak memiliki status LATE terpisah.",
    "Hari libur nasional atau agenda sekolah di luar Sabtu–Minggu tidak otomatis dikecualikan dari deteksi sesi DAILY yang hilang.",
  ];
  if (auth.roleCode === "GURU") {
    limitations.push(
      "Cakupan laporan dibatasi pada kelas yang Anda ampu atau perwalian Anda (RBAC GURU).",
    );
  }

  return {
    report_type: "ATTENDANCE_REPORT" as const,
    reporting_period: {
      start_date: input.start_date,
      end_date: input.end_date,
    },
    data_source: [
      "AttendanceSession",
      "AttendanceRecord",
      "ClassEnrollment",
      "PointRecord (PEL-01)",
    ],
    generated_at: new Date().toISOString(),
    statistical_summary: {
      total_records: summary.total_records,
      present_count: summary.present_count,
      absent_count: summary.absent_count,
      late_count: summary.late_count,
      excused_count: summary.excused_count,
      sick_count: summary.sick_count,
      attendance_percentage: summary.attendance_percentage,
      session_count: summary.session_count,
      anomaly_count: anomalyReport.total_anomalies,
      formula: summary.formula,
    },
    relevant_observations: observations,
    data_limitations: limitations,
    details: {
      class_id: input.class_id ?? null,
      daily_breakdown: dailyBreakdown,
      anomalies: anomalyReport.anomalies,
    },
  };
}

// ============================================================================
// 10. generate_class_comparison_report
// ============================================================================
export async function generateClassComparisonReportTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
) {
  assertNotStudent(auth);
  const input: GenerateClassComparisonReportInput = parseAiToolInput(
    AI_TOOL_SCHEMAS.generate_class_comparison_report,
    rawInput,
  );

  const [comparison, anomalyReport] = await Promise.all([
    compareClassAttendanceTool(auth, input),
    identifyAttendanceAnomaliesTool(auth, {
      start_date: input.start_date,
      end_date: input.end_date,
    }),
  ]);

  const includedClassIds = new Set(
    comparison.classes.map((c) => c.classRoomId),
  );
  const relevantAnomalies = anomalyReport.anomalies.filter((a) =>
    includedClassIds.has(a.classRoomId),
  );

  const observations: string[] = [];
  if (comparison.total_classes === 0) {
    observations.push(
      "Tidak ditemukan kelas yang sesuai dengan filter tingkat/hak akses Anda.",
    );
  } else if (comparison.overall_stats.total_records === 0) {
    observations.push(
      `Terdapat ${comparison.total_classes} kelas dalam cakupan, namun belum ada rekaman absensi pada periode ${input.start_date} s.d. ${input.end_date}.`,
    );
  } else {
    observations.push(
      `Rata-rata kehadiran keseluruhan dari ${comparison.total_classes} kelas adalah ${comparison.overall_stats.attendance_percentage}% (${comparison.overall_stats.total_records} rekaman).`,
    );
    if (comparison.highest_attendance_class) {
      observations.push(
        `Kehadiran tertinggi: ${comparison.highest_attendance_class.className} (${comparison.highest_attendance_class.attendance_percentage}%).`,
      );
    }
    if (
      comparison.lowest_attendance_class &&
      comparison.lowest_attendance_class.classRoomId !==
        comparison.highest_attendance_class?.classRoomId
    ) {
      observations.push(
        `Kehadiran terendah: ${comparison.lowest_attendance_class.className} (${comparison.lowest_attendance_class.attendance_percentage}%).`,
      );
    }
  }

  if (relevantAnomalies.length > 0) {
    observations.push(
      `Ditemukan ${relevantAnomalies.length} indikasi anomali kehadiran pada kelas-kelas yang dibandingkan (memerlukan verifikasi manusia).`,
    );
  }

  const limitations: string[] = [
    "Perbandingan per kelas hanya menghitung catatan absensi (HADIR/IZIN/SAKIT/ALPHA) pada kelas yang memiliki rekaman pada periode laporan.",
    "Kelas tanpa rekaman absensi pada periode ini ditempatkan di bagian bawah daftar dengan attendance_percentage = 0.",
  ];
  if (auth.roleCode === "GURU") {
    limitations.push(
      "Cakupan perbandingan dibatasi pada kelas yang Anda ampu atau perwalian Anda (RBAC GURU).",
    );
  }

  return {
    report_type: "CLASS_COMPARISON_REPORT" as const,
    reporting_period: {
      start_date: input.start_date,
      end_date: input.end_date,
    },
    data_source: [
      "ClassRoom",
      "Major",
      "ClassEnrollment",
      "AttendanceSession",
      "AttendanceRecord",
    ],
    generated_at: new Date().toISOString(),
    statistical_summary: {
      total_classes: comparison.total_classes,
      overall_attendance_percentage:
        comparison.overall_stats.attendance_percentage,
      total_records: comparison.overall_stats.total_records,
      present_count: comparison.overall_stats.present_count,
      absent_count: comparison.overall_stats.absent_count,
      excused_count: comparison.overall_stats.excused_count,
      sick_count: comparison.overall_stats.sick_count,
      anomaly_count: relevantAnomalies.length,
    },
    relevant_observations: observations,
    data_limitations: limitations,
    details: {
      grade_level: input.grade_level ?? null,
      highest_attendance_class: comparison.highest_attendance_class,
      lowest_attendance_class: comparison.lowest_attendance_class,
      classes: comparison.classes,
      anomalies: relevantAnomalies,
    },
  };
}

// ============================================================================
// 11. generate_school_summary
// ============================================================================
export async function generateSchoolSummaryTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
) {
  const input: GenerateSchoolSummaryInput = parseAiToolInput(
    AI_TOOL_SCHEMAS.generate_school_summary,
    rawInput,
  );
  assertNotStudent(auth);

  const today = todayIsoUtc();
  const endDate = input.end_date ?? today;
  const startDate = input.start_date ?? addDaysIso(endDate, -6);
  assertValidDateRange(startDate, endDate);

  const { allowedClassIds } = await resolveAccessibleClassScope(auth);

  const [classInfo, attendanceSummary, comparison, anomalyReport] =
    await Promise.all([
      getClassInformationTool(auth, {}),
      getAttendanceSummaryTool(auth, {
        start_date: startDate,
        end_date: endDate,
      }),
      compareClassAttendanceTool(auth, {
        start_date: startDate,
        end_date: endDate,
      }),
      identifyAttendanceAnomaliesTool(auth, {
        start_date: startDate,
        end_date: endDate,
      }),
    ]);

  let activeStudentCount = 0;
  if (allowedClassIds) {
    const scopedStudentIds =
      await fetchEnrolledStudentIdsForClasses(allowedClassIds);
    activeStudentCount = scopedStudentIds.length;
  } else {
    const { count, error: stuErr } = await supabaseAdmin
      .from("Student")
      .select("id", { count: "exact", head: true })
      .eq("status", "ACTIVE")
      .is("deletedAt", null);
    if (stuErr) throw stuErr;
    activeStudentCount = count ?? 0;
  }

  let activeTeacherCount = 0;
  if (auth.roleCode === "GURU") {
    activeTeacherCount = auth.teacherId ? 1 : 0;
  } else {
    const { count, error: teaErr } = await supabaseAdmin
      .from("TeacherStaff")
      .select("id", { count: "exact", head: true })
      .eq("isActive", true)
      .is("deletedAt", null);
    if (teaErr) throw teaErr;
    activeTeacherCount = count ?? 0;
  }

  const observations: string[] = [
    `Cakupan ${auth.roleCode === "GURU" ? "kelas ampu/wali guru" : "sekolah"} mencakup ${activeStudentCount} siswa aktif, ${activeTeacherCount} guru/staf aktif, dan ${classInfo.total_classes} kelas.`,
  ];

  if (attendanceSummary.total_records > 0) {
    observations.push(
      `Kehadiran periode ${startDate} s.d. ${endDate} mencapai ${attendanceSummary.attendance_percentage}% dari ${attendanceSummary.total_records} rekaman absensi (${attendanceSummary.late_count} keterlambatan PEL-01).`,
    );
  } else {
    observations.push(
      `Belum terdapat rekaman absensi pada periode ${startDate} s.d. ${endDate}.`,
    );
  }

  if (anomalyReport.total_anomalies > 0) {
    observations.push(
      `Terdapat ${anomalyReport.total_anomalies} indikasi anomali kehadiran yang perlu diverifikasi secara manual.`,
    );
  }

  const limitations: string[] = [
    "Ringkasan sekolah menyajikan metrik agregat tanpa mengekspos data pribadi sensitif (PII) siswa maupun kontak guru.",
    "late_count berasal dari PointRecord kategori PEL-01 (APPROVED).",
  ];
  if (auth.roleCode === "GURU") {
    limitations.push(
      "Karena peran Anda adalah GURU, ringkasan dibatasi pada kelas yang Anda ampu atau perwalian Anda.",
    );
  }

  return {
    report_type: "SCHOOL_SUMMARY" as const,
    reporting_period: {
      start_date: startDate,
      end_date: endDate,
    },
    data_source: [
      "Student",
      "TeacherStaff",
      "ClassRoom",
      "AttendanceSession",
      "AttendanceRecord",
      "PointRecord (PEL-01)",
    ],
    generated_at: new Date().toISOString(),
    statistical_summary: {
      scope:
        auth.roleCode === "GURU" ? "TEACHER_ASSIGNED_CLASSES" : "SCHOOL_WIDE",
      active_students: activeStudentCount,
      active_teachers_staff: activeTeacherCount,
      total_classes: classInfo.total_classes,
      attendance: {
        total_records: attendanceSummary.total_records,
        present_count: attendanceSummary.present_count,
        absent_count: attendanceSummary.absent_count,
        late_count: attendanceSummary.late_count,
        excused_count: attendanceSummary.excused_count,
        sick_count: attendanceSummary.sick_count,
        attendance_percentage: attendanceSummary.attendance_percentage,
        session_count: attendanceSummary.session_count,
      },
      anomaly_count: anomalyReport.total_anomalies,
    },
    relevant_observations: observations,
    data_limitations: limitations,
    details: {
      highest_attendance_class: comparison.highest_attendance_class,
      lowest_attendance_class: comparison.lowest_attendance_class,
      anomaly_breakdown: anomalyReport.by_type,
    },
  };
}

// ============================================================================
// 12. draft_notification (DRAFT_ONLY — never inserts into Notification!)
// ============================================================================
interface ResolvedDraftRecipient {
  userId: string;
  roleCode: RoleCode | string;
  label: string;
}

export async function draftNotificationTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
) {
  assertNotStudent(auth);
  const input: DraftNotificationInput = parseAiToolInput(
    AI_TOOL_SCHEMAS.draft_notification,
    rawInput,
  );

  if (
    auth.roleCode === "GURU" &&
    input.target_class_ids &&
    input.target_class_ids.length > 0
  ) {
    const teacherClassIds = await getTeacherClassIds(auth);
    for (const classId of input.target_class_ids) {
      if (!teacherClassIds.includes(classId)) {
        throw new AppError(
          "FORBIDDEN",
          "Anda tidak memiliki akses untuk menargetkan kelas ini",
        );
      }
    }
  }

  const recipientMap = new Map<string, ResolvedDraftRecipient>();
  const warnings: string[] = [];

  if (input.target_class_ids && input.target_class_ids.length > 0) {
    const uniqueClassIds = Array.from(new Set(input.target_class_ids));
    const { data: classRows, error: clsErr } = await supabaseAdmin
      .from("ClassRoom")
      .select(
        "id, name, homeroomTeacherId, homeroomTeacher:TeacherStaff(id, userId, fullName)",
      )
      .in("id", uniqueClassIds);

    if (clsErr) throw clsErr;

    const foundClasses = (classRows ?? []) as unknown as Array<{
      id: string;
      name: string;
      homeroomTeacherId: string | null;
      homeroomTeacher?:
        | { id: string; userId: string; fullName: string }
        | Array<{ id: string; userId: string; fullName: string }>
        | null;
    }>;

    const foundClassIds = new Set(foundClasses.map((c) => c.id));
    const missingClassIds = uniqueClassIds.filter((id) => !foundClassIds.has(id));
    if (missingClassIds.length > 0) {
      throw new AppError(
        "NOT_FOUND",
        `Kelas target tidak ditemukan: ${missingClassIds.join(", ")}`,
      );
    }

    for (const cls of foundClasses) {
      const homeroom = unwrapRelation(cls.homeroomTeacher);
      if (!homeroom?.userId) {
        warnings.push(
          `Kelas ${cls.name} belum memiliki wali kelas terdaftar.`,
        );
        continue;
      }
      recipientMap.set(homeroom.userId, {
        userId: homeroom.userId,
        roleCode: "GURU",
        label: `Wali Kelas ${cls.name} (${homeroom.fullName})`,
      });
    }
  }

  if (input.target_role) {
    const { data: roleUsers, error: roleErr } = await supabaseAdmin
      .from("User")
      .select("id, username, roleCode")
      .eq("roleCode", input.target_role)
      .eq("isActive", true)
      .is("deletedAt", null);

    if (roleErr) throw roleErr;

    for (const u of roleUsers ?? []) {
      const uid = String(u.id);
      if (!recipientMap.has(uid)) {
        recipientMap.set(uid, {
          userId: uid,
          roleCode: String(u.roleCode),
          label: `${u.username} (${u.roleCode})`,
        });
      }
    }
  }

  if (input.target_user_ids && input.target_user_ids.length > 0) {
    const uniqueUserIds = Array.from(new Set(input.target_user_ids));
    const { data: explicitUsers, error: userErr } = await supabaseAdmin
      .from("User")
      .select("id, username, roleCode")
      .in("id", uniqueUserIds)
      .eq("isActive", true)
      .is("deletedAt", null);

    if (userErr) throw userErr;

    const foundUsers = explicitUsers ?? [];
    const foundUserIds = new Set(foundUsers.map((u) => String(u.id)));
    const missingUserIds = uniqueUserIds.filter((id) => !foundUserIds.has(id));
    if (missingUserIds.length > 0) {
      throw new AppError(
        "NOT_FOUND",
        `Pengguna target tidak ditemukan atau tidak aktif: ${missingUserIds.join(", ")}`,
      );
    }

    for (const u of foundUsers) {
      const uid = String(u.id);
      if (!recipientMap.has(uid)) {
        recipientMap.set(uid, {
          userId: uid,
          roleCode: String(u.roleCode),
          label: `${u.username} (${u.roleCode})`,
        });
      }
    }
  }

  const recipients = Array.from(recipientMap.values());
  if (recipients.length === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Tidak ada penerima aktif yang valid untuk draf notifikasi ini",
    );
  }

  // Strictly return a DRAFT_ONLY payload without writing to Notification table.
  return {
    status: "DRAFT_ONLY" as const,
    sent: false as const,
    requires_approval: true as const,
    approval_action_type: "SEND_NOTIFICATION" as const,
    draft: {
      title: input.title,
      message: input.message,
      reason: input.reason,
      target_role: input.target_role ?? null,
      target_class_ids: input.target_class_ids ?? [],
      target_user_ids: input.target_user_ids ?? [],
      recipient_count: recipients.length,
      recipients,
      created_by_user_id: auth.userId,
      created_by_role: auth.roleCode,
    },
    warnings,
  };
}

// ============================================================================
// 12b. get_epoin_overview (PII minimized, RBAC-scoped E-Poin snapshot)
// ============================================================================
interface RawEpoinStudentRel {
  id: string;
  nis: string;
  fullName: string;
  enrollments?: Array<{
    isActive: boolean;
    classRoom?: { id: string; name: string } | Array<{ id: string; name: string }> | null;
  }> | null;
}

function extractActiveStudentClassName(
  student: RawEpoinStudentRel | null,
): string | null {
  if (!student) return null;
  const activeEnroll = (student.enrollments ?? []).find((e) => e.isActive);
  const cls = unwrapRelation(activeEnroll?.classRoom);
  return cls?.name ?? null;
}

export async function getEpoinOverviewTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
) {
  assertNotStudent(auth);
  const input: GetEpoinOverviewInput = parseAiToolInput(
    AI_ALL_TOOL_SCHEMAS.get_epoin_overview,
    rawInput,
  );
  const { allowedClassIds } = await resolveAccessibleClassScope(
    auth,
    input.class_id,
  );

  const emptyResult = {
    filters: {
      class_id: input.class_id ?? null,
      guidance_tier: input.guidance_tier ?? null,
      limit: input.limit,
    },
    total_approved_records: 0,
    pending_records_count: 0,
    pending_appeals_count: 0,
    active_sanctions_count: 0,
    active_sanctions: [],
    top_achievements: [],
    recent_violations: [],
  };

  if (allowedClassIds && allowedClassIds.length === 0) {
    return emptyResult;
  }

  let scopedStudentIds: string[] | null = null;
  if (allowedClassIds) {
    scopedStudentIds = await fetchEnrolledStudentIdsForClasses(allowedClassIds);
    if (scopedStudentIds.length === 0) {
      return emptyResult;
    }
  }

  let pointQuery = supabaseAdmin
    .from("PointRecord")
    .select(
      `
      id,
      studentId,
      type,
      pointsSnapshot,
      occurredAt,
      status,
      student:Student(
        id,
        nis,
        fullName,
        enrollments:ClassEnrollment(
          isActive,
          classRoom:ClassRoom(id, name)
        )
      ),
      category:PointCategory(id, code, name)
    `,
    )
    .in("status", ["APPROVED", "PENDING"])
    .order("occurredAt", { ascending: false });

  let sanctionQuery = supabaseAdmin
    .from("SanctionCase")
    .select(
      `
      id,
      studentId,
      tier,
      netScoreAtTrigger,
      status,
      createdAt,
      student:Student(
        id,
        nis,
        fullName,
        enrollments:ClassEnrollment(
          isActive,
          classRoom:ClassRoom(id, name)
        )
      )
    `,
    )
    .in("status", ["OPEN", "IN_GUIDANCE"])
    .order("createdAt", { ascending: false });

  let appealQuery = supabaseAdmin
    .from("PointAppeal")
    .select("id, studentId, status")
    .eq("status", "PENDING");

  if (scopedStudentIds) {
    pointQuery = pointQuery.in("studentId", scopedStudentIds);
    sanctionQuery = sanctionQuery.in("studentId", scopedStudentIds);
    appealQuery = appealQuery.in("studentId", scopedStudentIds);
  }
  if (input.guidance_tier) {
    sanctionQuery = sanctionQuery.eq("tier", input.guidance_tier);
  }

  const [pointRes, sanctionRes, appealRes] = await Promise.all([
    pointQuery,
    sanctionQuery,
    appealQuery,
  ]);

  if (pointRes.error) throw pointRes.error;
  if (sanctionRes.error) throw sanctionRes.error;
  if (appealRes.error) throw appealRes.error;

  const scopedSet = scopedStudentIds ? new Set(scopedStudentIds) : null;

  const rawPoints = (
    (pointRes.data ?? []) as unknown as Array<{
      id: string;
      studentId: string;
      type: "ACHIEVEMENT" | "VIOLATION" | string;
      pointsSnapshot: number;
      occurredAt: string;
      status: string;
      student?: RawEpoinStudentRel | RawEpoinStudentRel[] | null;
      category?:
        | { id: string; code: string; name: string }
        | Array<{ id: string; code: string; name: string }>
        | null;
    }>
  ).filter((row) => {
    if (scopedSet && !scopedSet.has(String(row.studentId))) return false;
    return row.status === "APPROVED" || row.status === "PENDING";
  });

  const approvedRecords = rawPoints.filter((r) => r.status === "APPROVED");
  const pendingRecordsCount = rawPoints.filter((r) => r.status === "PENDING").length;

  // Compute per-student net score & guidance tier from APPROVED records
  const totalsByStudent = new Map<
    string,
    { achievement: number; violation: number }
  >();
  for (const rec of approvedRecords) {
    const sid = String(rec.studentId);
    const curr = totalsByStudent.get(sid) ?? { achievement: 0, violation: 0 };
    if (rec.type === "ACHIEVEMENT") {
      curr.achievement += Number(rec.pointsSnapshot ?? 0);
    } else if (rec.type === "VIOLATION") {
      curr.violation += Number(rec.pointsSnapshot ?? 0);
    }
    totalsByStudent.set(sid, curr);
  }

  const tierByStudent = new Map<string, GuidanceTier>();
  for (const [sid, tot] of totalsByStudent.entries()) {
    tierByStudent.set(
      sid,
      computeNetScoreAndTier(tot.achievement, tot.violation).guidanceTier,
    );
  }

  const rawSanctions = (
    (sanctionRes.data ?? []) as unknown as Array<{
      id: string;
      studentId: string;
      tier: string;
      netScoreAtTrigger: number;
      status: string;
      createdAt: string;
      student?: RawEpoinStudentRel | RawEpoinStudentRel[] | null;
    }>
  ).filter((sc) => {
    if (scopedSet && !scopedSet.has(String(sc.studentId))) return false;
    if (sc.status !== "OPEN" && sc.status !== "IN_GUIDANCE") return false;
    if (input.guidance_tier && sc.tier !== input.guidance_tier) return false;
    return true;
  });

  const activeSanctions = rawSanctions.slice(0, input.limit).map((sc) => {
    const stu = unwrapRelation(sc.student);
    return {
      id: String(sc.id),
      studentName: stu?.fullName ?? "Siswa",
      nis: stu?.nis ?? "-",
      className: extractActiveStudentClassName(stu),
      tier: String(sc.tier),
      netScoreAtTrigger: Number(sc.netScoreAtTrigger ?? 0),
      status: String(sc.status),
      createdAt: String(sc.createdAt),
    };
  });

  const pendingAppealsCount = (
    (appealRes.data ?? []) as Array<{
      id: string;
      studentId: string;
      status: string;
    }>
  ).filter((ap) => {
    if (scopedSet && !scopedSet.has(String(ap.studentId))) return false;
    return ap.status === "PENDING";
  }).length;

  const mapPointEntry = (rec: (typeof approvedRecords)[number]) => {
    const stu = unwrapRelation(rec.student);
    const cat = unwrapRelation(rec.category);
    const tier = tierByStudent.get(String(rec.studentId)) ?? "NORMAL";
    return {
      studentName: stu?.fullName ?? "Siswa",
      nis: stu?.nis ?? "-",
      className: extractActiveStudentClassName(stu),
      tier,
      categoryCode: cat?.code ?? "-",
      categoryName: cat?.name ?? "-",
      points: Number(rec.pointsSnapshot ?? 0),
      occurredAt: String(rec.occurredAt),
    };
  };

  const matchesRequestedTier = (studentId: string) =>
    !input.guidance_tier ||
    (tierByStudent.get(studentId) ?? "NORMAL") === input.guidance_tier;

  const topAchievements = approvedRecords
    .filter(
      (r) =>
        r.type === "ACHIEVEMENT" && matchesRequestedTier(String(r.studentId)),
    )
    .sort((a, b) => {
      const diff = Number(b.pointsSnapshot ?? 0) - Number(a.pointsSnapshot ?? 0);
      if (diff !== 0) return diff;
      return String(b.occurredAt).localeCompare(String(a.occurredAt));
    })
    .slice(0, input.limit)
    .map(mapPointEntry);

  const recentViolations = approvedRecords
    .filter(
      (r) =>
        r.type === "VIOLATION" && matchesRequestedTier(String(r.studentId)),
    )
    .sort((a, b) => String(b.occurredAt).localeCompare(String(a.occurredAt)))
    .slice(0, input.limit)
    .map(mapPointEntry);

  return {
    filters: {
      class_id: input.class_id ?? null,
      guidance_tier: input.guidance_tier ?? null,
      limit: input.limit,
    },
    total_approved_records: approvedRecords.length,
    pending_records_count: pendingRecordsCount,
    pending_appeals_count: pendingAppealsCount,
    active_sanctions_count: rawSanctions.length,
    active_sanctions: activeSanctions,
    top_achievements: topAchievements,
    recent_violations: recentViolations,
  };
}

// ============================================================================
// 13. request_approval (Phase 4 — creates PENDING AiApproval, never auto-executes)
// ============================================================================
export interface AiToolExecutionContext {
  sessionId?: string;
  taskId?: string;
  ipAddress?: string | null;
}

export async function requestApprovalTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
  context?: AiToolExecutionContext,
) {
  assertNotStudent(auth);
  const input: RequestApprovalToolInput = parseAiToolInput(
    AI_ALL_TOOL_SCHEMAS.request_approval,
    rawInput,
  );
  const sessionId = input.session_id ?? context?.sessionId;
  if (!sessionId) {
    throw new AppError(
      "VALIDATION_ERROR",
      "session_id wajib disertakan untuk mengajukan persetujuan",
    );
  }

  return requestApproval(auth, {
    sessionId,
    taskId: input.task_id ?? context?.taskId ?? null,
    actionType: input.action_type,
    actionTitle: input.action_title,
    explanation: input.explanation,
    actionPayload: input.action_payload,
    expiresInHours: input.expires_in_hours,
  });
}

// ============================================================================
// 14. execute_approved_action (Phase 4 — atomic RBAC-guarded approval execution)
// ============================================================================
export async function executeApprovedActionTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
  context?: AiToolExecutionContext,
) {
  assertNotStudent(auth);
  const input: ExecuteApprovedActionToolInput = parseAiToolInput(
    AI_ALL_TOOL_SCHEMAS.execute_approved_action,
    rawInput,
  );
  return approveAndExecuteAction(auth, input.approval_id, context?.ipAddress);
}

// ============================================================================
// Tool Registry
// ============================================================================
export interface AiToolRegistryEntry<
  TSchema extends z.ZodTypeAny = z.ZodTypeAny,
  TResult = unknown,
> {
  declaration: AiToolDeclaration;
  schema: TSchema;
  readOnly: boolean;
  execute: (
    auth: AuthenticatedContext,
    rawInput: unknown,
    context?: AiToolExecutionContext,
  ) => Promise<TResult>;
}

const declarationByName = new Map<string, AiToolDeclaration>(
  AI_ALL_TOOL_DECLARATIONS.map((decl) => [decl.name, decl]),
);

function requireDeclaration(name: AiToolName): AiToolDeclaration {
  const decl = declarationByName.get(name);
  if (!decl) {
    throw new Error(`Missing AI tool declaration for ${name}`);
  }
  return decl;
}

export const AI_TOOL_REGISTRY: Record<AiPhase2ToolName, AiToolRegistryEntry> = {
  get_attendance_data: {
    declaration: requireDeclaration("get_attendance_data"),
    schema: AI_TOOL_SCHEMAS.get_attendance_data,
    readOnly: true,
    execute: getAttendanceDataTool,
  },
  get_attendance_summary: {
    declaration: requireDeclaration("get_attendance_summary"),
    schema: AI_TOOL_SCHEMAS.get_attendance_summary,
    readOnly: true,
    execute: getAttendanceSummaryTool,
  },
  compare_class_attendance: {
    declaration: requireDeclaration("compare_class_attendance"),
    schema: AI_TOOL_SCHEMAS.compare_class_attendance,
    readOnly: true,
    execute: compareClassAttendanceTool,
  },
  identify_attendance_anomalies: {
    declaration: requireDeclaration("identify_attendance_anomalies"),
    schema: AI_TOOL_SCHEMAS.identify_attendance_anomalies,
    readOnly: true,
    execute: identifyAttendanceAnomaliesTool,
  },
  get_student_information: {
    declaration: requireDeclaration("get_student_information"),
    schema: AI_TOOL_SCHEMAS.get_student_information,
    readOnly: true,
    execute: getStudentInformationTool,
  },
  get_class_information: {
    declaration: requireDeclaration("get_class_information"),
    schema: AI_TOOL_SCHEMAS.get_class_information,
    readOnly: true,
    execute: getClassInformationTool,
  },
  get_class_schedule: {
    declaration: requireDeclaration("get_class_schedule"),
    schema: AI_TOOL_SCHEMAS.get_class_schedule,
    readOnly: true,
    execute: getClassScheduleTool,
  },
  get_teacher_information: {
    declaration: requireDeclaration("get_teacher_information"),
    schema: AI_TOOL_SCHEMAS.get_teacher_information,
    readOnly: true,
    execute: getTeacherInformationTool,
  },
  generate_attendance_report: {
    declaration: requireDeclaration("generate_attendance_report"),
    schema: AI_TOOL_SCHEMAS.generate_attendance_report,
    readOnly: true,
    execute: generateAttendanceReportTool,
  },
  generate_class_comparison_report: {
    declaration: requireDeclaration("generate_class_comparison_report"),
    schema: AI_TOOL_SCHEMAS.generate_class_comparison_report,
    readOnly: true,
    execute: generateClassComparisonReportTool,
  },
  generate_school_summary: {
    declaration: requireDeclaration("generate_school_summary"),
    schema: AI_TOOL_SCHEMAS.generate_school_summary,
    readOnly: true,
    execute: generateSchoolSummaryTool,
  },
  draft_notification: {
    declaration: requireDeclaration("draft_notification"),
    schema: AI_TOOL_SCHEMAS.draft_notification,
    readOnly: false,
    execute: draftNotificationTool,
  },
};

export const AI_PHASE4_TOOL_REGISTRY: Record<
  AiPhase4ToolName,
  AiToolRegistryEntry
> = {
  request_approval: {
    declaration: requireDeclaration("request_approval"),
    schema: AI_ALL_TOOL_SCHEMAS.request_approval,
    readOnly: false,
    execute: requestApprovalTool,
  },
  execute_approved_action: {
    declaration: requireDeclaration("execute_approved_action"),
    schema: AI_ALL_TOOL_SCHEMAS.execute_approved_action,
    readOnly: false,
    execute: executeApprovedActionTool,
  },
};

export const AI_ALL_TOOL_REGISTRY: Record<AiToolName, AiToolRegistryEntry> = {
  ...AI_TOOL_REGISTRY,
  get_epoin_overview: {
    declaration: requireDeclaration("get_epoin_overview"),
    schema: AI_ALL_TOOL_SCHEMAS.get_epoin_overview,
    readOnly: true,
    execute: getEpoinOverviewTool,
  },
  ...AI_PHASE4_TOOL_REGISTRY,
};

const agentDeclByName = new Map<string, AiToolDeclaration>(
  AI_AGENT_TOOL_DECLARATIONS.map((decl) => [decl.name, decl]),
);

function requireAgentDeclaration(name: AiAgentToolName): AiToolDeclaration {
  const decl = agentDeclByName.get(name);
  if (!decl) throw new Error(`Missing AI agent tool declaration for ${name}`);
  return decl;
}

export async function agentListTeachingAssignmentsTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
) {
  assertNotStudent(auth);
  const input = parseAiToolInput(
    AI_AGENT_TOOL_SCHEMAS.agent_list_teaching_assignments,
    rawInput,
  );

  let q = supabaseAdmin
    .from("TeachingAssignment")
    .select(
      `id, teacherId,
       teacher:TeacherStaff(id, fullName, nip),
       subject:Subject(id, code, name),
       classRoom:ClassRoom(id, name, gradeLevel)`,
    )
    .limit(50);

  if (
    (auth.roleCode === "GURU" || auth.roleCode === "PEMBINA_ESKUL") &&
    auth.teacherId
  ) {
    q = q.eq("teacherId", auth.teacherId);
  }

  const { data, error } = await q;
  if (error) throw error;

  const todayIso = toJakartaIsoDate(new Date());
  const [y, m, d] = todayIso.split("-").map(Number);
  const utcMid = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  const dow = utcMid.getUTCDay();
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  const monUtc = new Date(utcMid.getTime() + diffToMon * 24 * 60 * 60 * 1000);
  const dayNames = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const currentWeekDates: Record<string, string> = {};
  for (let i = 1; i <= 6; i++) {
    const dt = new Date(monUtc.getTime() + (i - 1) * 24 * 60 * 60 * 1000);
    currentWeekDates[dayNames[i]!] = dt.toISOString().slice(0, 10);
  }

  const rawRows = data ?? [];
  const assignmentIds = rawRows.map((r) => String(r.id)).filter(Boolean);
  const scheduleByAssignment = new Map<
    string,
    Array<{
      dayOfWeek: number;
      dayName: string;
      startTime: string;
      endTime: string;
      room: string | null;
      currentWeekDate: string | null;
    }>
  >();

  if (assignmentIds.length > 0) {
    const { data: schedRows } = await supabaseAdmin
      .from("TeachingSchedule")
      .select("teachingAssignmentId, dayOfWeek, startTime, endTime, room")
      .in("teachingAssignmentId", assignmentIds)
      .order("dayOfWeek", { ascending: true });

    for (const s of schedRows ?? []) {
      const aId = String(s.teachingAssignmentId);
      const dayNum = Number(s.dayOfWeek ?? 1);
      const dName = dayNames[dayNum] ?? `Hari-${dayNum}`;
      const list = scheduleByAssignment.get(aId) ?? [];
      list.push({
        dayOfWeek: dayNum,
        dayName: dName,
        startTime: String(s.startTime ?? "07:00"),
        endTime: String(s.endTime ?? "08:30"),
        room: (s.room as string | null) ?? null,
        currentWeekDate: currentWeekDates[dName] ?? null,
      });
      scheduleByAssignment.set(aId, list);
    }
  }

  const normalizeName = (v?: string | null) =>
    String(v ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();

  const assignments = rawRows
    .map((row) => {
      const teacher = unwrapRelation(
        row.teacher as unknown as { id: string; fullName: string; nip: string } | null,
      );
      const subject = unwrapRelation(
        row.subject as unknown as { id: string; code: string; name: string } | null,
      );
      const classRoom = unwrapRelation(
        row.classRoom as unknown as { id: string; name: string; gradeLevel: number } | null,
      );
      const id = String(row.id);
      return {
        id,
        teacherName: teacher?.fullName ?? null,
        subjectName: subject?.name ?? null,
        subjectCode: subject?.code ?? null,
        className: classRoom?.name ?? null,
        schedules: scheduleByAssignment.get(id) ?? [],
      };
    })
    .filter((item) => {
      if (input.class_name) {
        const qNorm = normalizeName(input.class_name);
        const cNorm = normalizeName(item.className);
        if (cNorm !== qNorm && !cNorm.startsWith(qNorm)) {
          return false;
        }
      }
      if (
        input.subject_name &&
        !normalizeName(item.subjectName).includes(normalizeName(input.subject_name))
      ) {
        return false;
      }
      return true;
    });

  return {
    today_wib: todayIso,
    current_week_dates: currentWeekDates,
    total_returned: assignments.length,
    assignments,
  };
}

export async function agentPrepareEjournalEntryTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
  context?: AiToolExecutionContext,
) {
  assertNotStudent(auth);
  const input = parseAiToolInput(
    AI_AGENT_TOOL_SCHEMAS.agent_prepare_ejournal_entry,
    rawInput,
  );
  const sessionId = input.session_id ?? context?.sessionId;
  if (!sessionId) {
    throw new AppError("VALIDATION_ERROR", "session_id dibutuhkan untuk menyimpan draf E-Jurnal");
  }

  const normalizeName = (v?: string | null) =>
    String(v ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();

  let resolvedAssignmentId = input.teaching_assignment_id;
  let resolvedLabel = "";

  const allMine = await agentListTeachingAssignmentsTool(auth, {});

  if (resolvedAssignmentId) {
    const matched = allMine.assignments.find((a) => a.id === resolvedAssignmentId);
    if (!matched) {
      throw new AppError(
        "FORBIDDEN",
        "teaching_assignment_id tidak ditemukan atau di luar penugasan mengajar Anda.",
      );
    }
    resolvedLabel = `${matched.subjectName ?? "Mapel"} — ${matched.className ?? "Kelas"}`;
  } else {
    const qClass = normalizeName(input.class_name);
    const qSubj = normalizeName(input.subject_name);
    const matched =
      allMine.assignments.find(
        (a) =>
          (!qClass || normalizeName(a.className) === qClass) &&
          (!qSubj || normalizeName(a.subjectName).includes(qSubj)),
      ) ??
      (qClass
        ? undefined
        : allMine.assignments.find(
            (a) => !qSubj || normalizeName(a.subjectName).includes(qSubj),
          ));

    if (!matched) {
      const availableList = allMine.assignments
        .slice(0, 8)
        .map((a) => `${a.className} (${a.subjectName})`)
        .join(", ");
      throw new AppError(
        "NOT_FOUND",
        `Penugasan mengajar tidak cocok untuk kelas "${input.class_name ?? "-"}" / mapel "${input.subject_name ?? "-"}". Penugasan tersedia: ${availableList || "kosong"}.`,
      );
    }
    resolvedAssignmentId = matched.id;
    resolvedLabel = `${matched.subjectName ?? "Mapel"} — ${matched.className ?? "Kelas"}`;
  }

  // Prevent generating duplicate PENDING entries with identical assignment + date in one session
  const { data: existingPending } = await supabaseAdmin
    .from("AiApproval")
    .select("id, actionPayload")
    .eq("sessionId", sessionId)
    .eq("actionType", "CREATE_EJOURNAL")
    .eq("status", "PENDING");

  const hasSameSlotDate = (existingPending ?? []).some((row) => {
    const p = (row.actionPayload ?? {}) as Record<string, unknown>;
    return (
      String(p.teachingAssignmentId ?? "") === resolvedAssignmentId &&
      String(p.date ?? "").slice(0, 10) === input.date.slice(0, 10)
    );
  });

  if (hasSameSlotDate) {
    throw new AppError(
      "CONFLICT",
      `Sudah disiapkan draf E-Jurnal untuk ${resolvedLabel} pada tanggal ${input.date}. Gunakan tanggal hari mengajar lain pada minggu ini (lihat jadwal Senin–Sabtu pada currentWeekDate) agar tanggalnya berbeda dan akurat!`,
    );
  }

  const approval = await requestApproval(auth, {
    sessionId,
    taskId: context?.taskId ?? null,
    actionType: "CREATE_EJOURNAL",
    actionTitle: `Terbitkan E-Jurnal (${input.date}): ${input.topic}${resolvedLabel ? ` — ${resolvedLabel}` : ""}`,
    explanation: `Disusun oleh EduCore-AI Agent Mode untuk tanggal ${input.date} (${input.learning_method}).`,
    actionPayload: {
      teachingAssignmentId: resolvedAssignmentId,
      date: input.date,
      topic: input.topic,
      learningMethod: input.learning_method,
      notes: input.notes ?? null,
      absentCount: input.absent_count,
    },
  });

  return approval;
}

export async function agentPrepareSchoolEventTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
  context?: AiToolExecutionContext,
) {
  assertNotStudent(auth);
  const input = parseAiToolInput(
    AI_AGENT_TOOL_SCHEMAS.agent_prepare_school_event,
    rawInput,
  );
  if (input.end_time <= input.start_time) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Jam selesai (end_time) harus lebih besar dari jam mulai (start_time)",
    );
  }
  const sessionId = input.session_id ?? context?.sessionId;
  if (!sessionId) {
    throw new AppError("VALIDATION_ERROR", "session_id dibutuhkan untuk menyimpan draf Event Sekolah");
  }

  const sanitizedRoles = input.target_roles.filter((r) => r !== "SISWA");
  const approval = await requestApproval(auth, {
    sessionId,
    taskId: context?.taskId ?? null,
    actionType: "CREATE_SCHOOL_EVENT",
    actionTitle: `Buat Event Sekolah: ${input.title}`,
    explanation: `Agenda ${input.agenda_type} pada ${input.meeting_date} pukul ${input.start_time}–${input.end_time} WIB di ${input.location}.`,
    actionPayload: {
      title: input.title,
      agendaType: input.agenda_type,
      meetingDate: input.meeting_date,
      startTime: input.start_time,
      endTime: input.end_time,
      location: input.location,
      description: input.description ?? null,
      targetRoles:
        sanitizedRoles.length > 0
          ? sanitizedRoles
          : ["GURU", "WAKIL_KEPALA_SEKOLAH"],
    },
  });

  return approval;
}

export async function agentListEpoinCategoriesTool(
  auth: AuthenticatedContext,
) {
  assertNotStudent(auth);
  const { data, error } = await supabaseAdmin
    .from("PointCategory")
    .select("id, code, name, type, points")
    .eq("isActive", true)
    .is("deletedAt", null)
    .order("type", { ascending: true })
    .order("name", { ascending: true });
  if (error) throw error;
  return {
    total_returned: (data ?? []).length,
    categories: data ?? [],
  };
}

export async function agentPrepareEpoinBatchTool(
  auth: AuthenticatedContext,
  rawInput: unknown,
  context?: AiToolExecutionContext,
) {
  assertNotStudent(auth);
  const input = parseAiToolInput(
    AI_AGENT_TOOL_SCHEMAS.agent_prepare_epoin_batch,
    rawInput,
  );
  const sessionId = input.session_id ?? context?.sessionId;
  if (!sessionId) {
    throw new AppError("VALIDATION_ERROR", "session_id dibutuhkan untuk menyiapkan persetujuan E-Poin");
  }

  const normalizeText = (v?: string | null) =>
    String(v ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();

  // 1. Resolve target students (either by exact/normalized className or studentSearch)
  const [classesRes, catsRes, semRes] = await Promise.all([
    supabaseAdmin.from("ClassRoom").select("id, name, gradeLevel").order("name"),
    supabaseAdmin
      .from("PointCategory")
      .select("id, code, name, type, points")
      .eq("isActive", true)
      .is("deletedAt", null),
    supabaseAdmin
      .from("Semester")
      .select("id, academicYearId, name")
      .eq("isActive", true)
      .limit(1)
      .maybeSingle(),
  ]);

  const allClasses = classesRes.data ?? [];
  let matchedClass: { id: string; name: string; gradeLevel: number } | undefined;

  if (input.class_name) {
    const qNorm = normalizeText(input.class_name);
    matchedClass = allClasses.find((c) => normalizeText(c.name) === qNorm);
    if (!matchedClass) {
      const available = allClasses.map((c) => c.name).join(", ");
      throw new AppError(
        "NOT_FOUND",
        `Kelas "${input.class_name}" tidak ditemukan di database. Mohon klarifikasi kelas yang tepat. Kelas aktif saat ini: ${available || "belum ada"}.`,
      );
    }
  }

  let enrolledIds: string[] | null = null;
  if (matchedClass) {
    enrolledIds = await fetchEnrolledStudentIdsForClasses([matchedClass.id]);
    if (enrolledIds.length === 0) {
      throw new AppError(
        "NOT_FOUND",
        `Tidak ditemukan siswa aktif pada kelas ${matchedClass.name}.`,
      );
    }
  }

  let studentQuery = supabaseAdmin
    .from("Student")
    .select("id, nis, fullName, status")
    .eq("status", "ACTIVE")
    .is("deletedAt", null)
    .order("fullName", { ascending: true })
    .limit(60);

  if (enrolledIds) {
    studentQuery = studentQuery.in("id", enrolledIds);
  }
  const { data: studentsRaw, error: stuErr } = await studentQuery;
  if (stuErr) throw stuErr;

  let targetStudents = studentsRaw ?? [];
  if (input.student_search) {
    const sq = normalizeText(input.student_search);
    targetStudents = targetStudents.filter(
      (s) =>
        normalizeText(s.fullName).includes(sq) ||
        normalizeText(s.nis).includes(sq),
    );
  } else if (!matchedClass) {
    const available = allClasses.map((c) => c.name).join(", ");
    throw new AppError(
      "VALIDATION_ERROR",
      `Target penerima E-Poin belum spesifik. Tentukan nama kelas (tersedia: ${available}) atau nama/NIS siswa.`,
    );
  }

  if (targetStudents.length === 0) {
    throw new AppError(
      "NOT_FOUND",
      `Tidak ditemukan siswa aktif untuk target ${matchedClass ? `kelas ${matchedClass.name}` : input.student_search}.`,
    );
  }

  const allCategories = catsRes.data ?? [];
  const inferredType =
    input.point_type ?? (input.points < 0 ? "VIOLATION" : "ACHIEVEMENT");
  const chosenCat =
    (input.category_id
      ? allCategories.find((c) => c.id === input.category_id)
      : undefined) ??
    (input.category_keyword
      ? allCategories.find((c) =>
          normalizeText(c.name).includes(normalizeText(input.category_keyword)),
        )
      : undefined) ??
    allCategories.find((c) => c.type === inferredType) ??
    allCategories[0];

  if (!chosenCat) {
    throw new AppError(
      "NOT_FOUND",
      "Kategori E-Poin aktif tidak ditemukan di database.",
    );
  }
  if (!semRes.data) {
    throw new AppError(
      "NOT_FOUND",
      "Semester aktif belum diatur di sistem.",
    );
  }

  const pointLabel = input.points > 0 ? `+${input.points}` : String(input.points);
  const targetLabel = matchedClass
    ? `Seluruh Kelas ${matchedClass.name} (${targetStudents.length} siswa)`
    : `${targetStudents.map((s) => s.fullName).join(", ")} (${targetStudents.length} siswa)`;

  const approval = await requestApproval(auth, {
    sessionId,
    taskId: context?.taskId ?? null,
    actionType: "CREATE_EPOIN_BATCH",
    actionTitle: `Pengajuan ${pointLabel} E-Poin untuk ${targetLabel}`,
    explanation: `Peminta: ${auth.username} (${auth.roleCode}) • Target: ${targetLabel} • Kategori: ${chosenCat.name} • Nilai: ${pointLabel} poin • Alasan: ${input.reason}`,
    actionPayload: {
      requestedByUsername: auth.username,
      requestedByRole: auth.roleCode,
      classRoomId: matchedClass?.id ?? null,
      className: matchedClass?.name ?? null,
      studentIds: targetStudents.map((s) => s.id),
      studentNames: targetStudents.map((s) => s.fullName),
      categoryId: chosenCat.id,
      categoryName: chosenCat.name,
      pointType: chosenCat.type,
      points: input.points,
      academicYearId: semRes.data.academicYearId,
      semesterId: semRes.data.id,
      reason: input.reason,
    },
  });

  return approval;
}

export const AI_AGENT_TOOL_REGISTRY: Record<AiAgentToolName, AiToolRegistryEntry> = {
  agent_list_teaching_assignments: {
    declaration: requireAgentDeclaration("agent_list_teaching_assignments"),
    schema: AI_AGENT_TOOL_SCHEMAS.agent_list_teaching_assignments,
    readOnly: true,
    execute: agentListTeachingAssignmentsTool,
  },
  agent_prepare_ejournal_entry: {
    declaration: requireAgentDeclaration("agent_prepare_ejournal_entry"),
    schema: AI_AGENT_TOOL_SCHEMAS.agent_prepare_ejournal_entry,
    readOnly: false,
    execute: agentPrepareEjournalEntryTool,
  },
  agent_prepare_school_event: {
    declaration: requireAgentDeclaration("agent_prepare_school_event"),
    schema: AI_AGENT_TOOL_SCHEMAS.agent_prepare_school_event,
    readOnly: false,
    execute: agentPrepareSchoolEventTool,
  },
  agent_list_epoin_categories: {
    declaration: requireAgentDeclaration("agent_list_epoin_categories"),
    schema: AI_AGENT_TOOL_SCHEMAS.agent_list_epoin_categories,
    readOnly: true,
    execute: agentListEpoinCategoriesTool,
  },
  agent_prepare_epoin_batch: {
    declaration: requireAgentDeclaration("agent_prepare_epoin_batch"),
    schema: AI_AGENT_TOOL_SCHEMAS.agent_prepare_epoin_batch,
    readOnly: false,
    execute: agentPrepareEpoinBatchTool,
  },
};

export async function executeAiTool(
  toolName: string,
  auth: AuthenticatedContext,
  rawInput: unknown,
  context?: AiToolExecutionContext,
): Promise<unknown> {
  assertNotStudent(auth);
  const entry =
    AI_ALL_TOOL_REGISTRY[toolName as AiToolName] ??
    AI_AGENT_TOOL_REGISTRY[toolName as AiAgentToolName];
  if (!entry) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Tool EduCore AI tidak dikenal: ${toolName}`,
    );
  }
  return entry.execute(auth, rawInput, context);
}
