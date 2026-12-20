import {
  getActiveAcademicContextCached,
  getActivePointCategoriesCached,
} from "@/lib/cache/school-metadata-cache";
import crypto from "crypto";
import QRCode from "qrcode";
import { toJakartaIsoDate } from "@/lib/utils";
import type { AttendanceStatus } from "@/lib/enums";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import { getStorageAdapter } from "@/lib/storage";
import { encodeFileId } from "@/lib/storage/magic-bytes";
import {
  computePoseSimilarity,
  decodeVermukImageBase64,
  verifyVermukChallenge,
} from "@/modules/attendance/face-enrollment.service";
import {
  BIOMETRIC_V2_DIM,
  DEFAULT_VERMUK_THRESHOLD_V2,
  LEGACY_VERMUK_THRESHOLD_V1,
} from "@/lib/biometric/face-descriptor";
import { getSchoolSetting } from "@/modules/settings/settings.service";
import {
  buildAbsenceDetail,
  type AbsenceRecordInput,
} from "@/modules/dashboard/dashboard.service";
import {
  getActiveDutyAssignment,
  requireActiveDutyAssignment,
} from "@/modules/duty/duty.service";
import { dispatchNotification } from "@/modules/notifications/notification.service";
import {
  assertStudentAccess,
  getTeacherClassIds,
  type AuthenticatedContext,
} from "@/modules/auth/rbac.guard";
import type {
  AttendanceAnalyticsQuery,
  AttendanceSessionListQuery,
  CreateQrInput,
  RecordPiketLateInput,
  ScanQrInput,
  SelfCheckinInput,
  SubmitBulkSessionInput,
} from "@/lib/validators/attendance";

export interface AttendanceCounts {
  hadir: number;
  izin: number;
  sakit: number;
  alpha: number;
  total: number;
  percentage: number;
}

export interface MonthlySubjectAttendance extends AttendanceCounts {
  monthKey: string;
  monthLabel: string;
  subjectCode: string;
  subjectName: string;
}

function emptyCounts(): AttendanceCounts {
  return { hadir: 0, izin: 0, sakit: 0, alpha: 0, total: 0, percentage: 0 };
}

function addStatusCount(counts: AttendanceCounts, status: AttendanceStatus) {
  if (status === "HADIR") counts.hadir += 1;
  else if (status === "IZIN") counts.izin += 1;
  else if (status === "SAKIT") counts.sakit += 1;
  else if (status === "ALPHA") counts.alpha += 1;
}

function finalizeCounts(counts: AttendanceCounts): AttendanceCounts {
  const total = counts.hadir + counts.izin + counts.sakit + counts.alpha;
  const percentage =
    total > 0 ? Math.round((counts.hadir / total) * 1000) / 10 : 0;
  return { ...counts, total, percentage };
}

function unwrapRelation<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value ?? null;
}

function extractMonthKey(dateValue: string | Date | null | undefined): string | null {
  if (!dateValue) return null;
  if (dateValue instanceof Date) {
    if (Number.isNaN(dateValue.getTime())) return null;
    return dateValue.toISOString().slice(0, 7);
  }
  const match = String(dateValue).trim().match(/^(\d{4})-(\d{2})/);
  if (match) {
    return `${match[1]}-${match[2]}`;
  }
  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 7);
}

function formatMonthLabel(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split("-");
  const date = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1, 1));
  return new Intl.DateTimeFormat("id-ID", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export interface MonthlySubjectRecordInput {
  status: AttendanceStatus | string;
  session?: {
    scope?: string | null;
    date?: string | Date | null;
    teachingAssignment?:
      | {
          subject?:
            | {
                code?: string | null;
                name?: string | null;
              }
            | Array<{
                code?: string | null;
                name?: string | null;
              }>
            | null;
        }
      | Array<{
          subject?:
            | {
                code?: string | null;
                name?: string | null;
              }
            | Array<{
                code?: string | null;
                name?: string | null;
              }>
            | null;
        }>
      | null;
  } | Array<{
    scope?: string | null;
    date?: string | Date | null;
    teachingAssignment?:
      | {
          subject?:
            | {
                code?: string | null;
                name?: string | null;
              }
            | Array<{
                code?: string | null;
                name?: string | null;
              }>
            | null;
        }
      | Array<{
          subject?:
            | {
                code?: string | null;
                name?: string | null;
              }
            | Array<{
                code?: string | null;
                name?: string | null;
              }>
            | null;
        }>
      | null;
  }> | null;
}

export function buildMonthlyBySubject(
  records: MonthlySubjectRecordInput[],
): MonthlySubjectAttendance[] {
  const grouped = new Map<
    string,
    {
      monthKey: string;
      monthLabel: string;
      subjectCode: string;
      subjectName: string;
      counts: AttendanceCounts;
    }
  >();

  for (const rec of records) {
    const sess = unwrapRelation(rec.session);
    if (!sess || sess.scope !== "SUBJECT") continue;

    const monthKey = extractMonthKey(sess.date);
    if (!monthKey) continue;

    const assignment = unwrapRelation(sess.teachingAssignment);
    const subject = unwrapRelation(assignment?.subject);
    if (!subject?.code || !subject?.name) continue;

    const key = `${monthKey}::${subject.code}`;
    let entry = grouped.get(key);
    if (!entry) {
      entry = {
        monthKey,
        monthLabel: formatMonthLabel(monthKey),
        subjectCode: subject.code,
        subjectName: subject.name,
        counts: emptyCounts(),
      };
      grouped.set(key, entry);
    }
    addStatusCount(entry.counts, rec.status as AttendanceStatus);
  }

  return Array.from(grouped.values())
    .map((entry) => ({
      monthKey: entry.monthKey,
      monthLabel: entry.monthLabel,
      subjectCode: entry.subjectCode,
      subjectName: entry.subjectName,
      ...finalizeCounts(entry.counts),
    }))
    .sort((a, b) => {
      const monthCmp = b.monthKey.localeCompare(a.monthKey);
      if (monthCmp !== 0) return monthCmp;
      return a.subjectName.localeCompare(b.subjectName);
    });
}

function isWeekendIsoDate(dateStr: string): boolean {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return false;
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 || day === 6;
}

export function assertWeekdayForDailyAttendance(
  scope: string,
  dateValue: string | Date,
) {
  if (scope !== "DAILY") return;
  const dateStr =
    dateValue instanceof Date
      ? toJakartaIsoDate(dateValue)
      : String(dateValue).slice(0, 10);
  if (isWeekendIsoDate(dateStr)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Absensi harian (DAILY) dinonaktifkan pada hari Sabtu dan Minggu karena tidak ada kegiatan sekolah.",
    );
  }
}

function parseUtcDateRange(dateStr: string): { start: Date; end: Date } {
  const parsed = new Date(dateStr);
  const start = new Date(
    Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()),
  );
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, end };
}

export async function listSessions(
  auth: AuthenticatedContext,
  query: AttendanceSessionListQuery,
) {
  if (auth.roleCode === "SISWA" && !auth.studentId) {
    throw new AppError("FORBIDDEN", "Profil siswa tidak ditemukan");
  }

  let guruClassIds: string[] | null = null;
  if (auth.roleCode === "GURU") {
    const teacherClassIds = await getTeacherClassIds(auth, query.semesterId);
    if (query.classRoomId && !teacherClassIds.includes(query.classRoomId)) {
      throw new AppError("FORBIDDEN", "Anda tidak memiliki akses ke kelas ini");
    }
    if (!query.classRoomId) {
      if (teacherClassIds.length === 0) {
        return {
          items: [],
          meta: {
            page: query.page,
            limit: query.limit,
            total: 0,
            totalPages: 1,
          },
        };
      }
      guruClassIds = teacherClassIds;
    }
  }

  const skip = (query.page - 1) * query.limit;
  const isSiswa = auth.roleCode === "SISWA" && Boolean(auth.studentId);
  const recordsJoin = isSiswa
    ? "records:AttendanceRecord!inner(id, studentId, status, notes, attachmentUrl, latitude, longitude, distanceMeters, facePhotoUrl, faceVerifiedAt, verificationMethod, facePoseRequested, faceSimilarityScore, student:Student(id, nis, fullName))"
    : "records:AttendanceRecord(id, studentId, status, notes, attachmentUrl, latitude, longitude, distanceMeters, facePhotoUrl, faceVerifiedAt, verificationMethod, facePoseRequested, faceSimilarityScore, student:Student(id, nis, fullName))";

  let sessionQuery = supabaseAdmin
    .from("AttendanceSession")
    .select(
      `
      id,
      scope,
      classRoomId,
      semesterId,
      teachingAssignmentId,
      date,
      createdAt,
      classRoom:ClassRoom(id, name, gradeLevel),
      semester:Semester(id, number, name),
      teachingAssignment:TeachingAssignment(
        id,
        subject:Subject(id, code, name),
        teacher:TeacherStaff(id, fullName)
      ),
      recordedByUser:User(id, username, roleCode, teacherStaff:TeacherStaff(fullName), student:Student(fullName)),
      ${recordsJoin}
    `,
      { count: "exact" },
    );

  if (guruClassIds) {
    sessionQuery = sessionQuery.in("classRoomId", guruClassIds);
  }
  if (query.classRoomId) {
    sessionQuery = sessionQuery.eq("classRoomId", query.classRoomId);
  }
  if (query.scope) {
    sessionQuery = sessionQuery.eq("scope", query.scope);
  }
  if (query.semesterId) {
    sessionQuery = sessionQuery.eq("semesterId", query.semesterId);
  }
  if (query.date) {
    const { start, end } = parseUtcDateRange(query.date);
    sessionQuery = sessionQuery
      .gte("date", start.toISOString())
      .lt("date", end.toISOString());
  }
  if (isSiswa && auth.studentId) {
    sessionQuery = sessionQuery.eq("records.studentId", auth.studentId);
  }

  const { data, count, error } = await sessionQuery
    .order("date", { ascending: false })
    .order("createdAt", { ascending: false })
    .range(skip, skip + query.limit - 1);

  if (error) throw error;

  const items = (data ?? []).map((row) => {
    const rawRecords = (row.records ?? []) as unknown as Array<{
      id: string;
      studentId: string;
      status: AttendanceStatus;
      notes: string | null;
      attachmentUrl: string | null;
      latitude?: number | null;
      longitude?: number | null;
      distanceMeters?: number | null;
      facePhotoUrl?: string | null;
      faceVerifiedAt?: string | null;
      verificationMethod?: string | null;
      facePoseRequested?: string | null;
      faceSimilarityScore?: number | null;
      student: { id: string; nis: string; fullName: string };
    }>;
    const sortedRecords = rawRecords
      .slice()
      .sort((a, b) => a.student.fullName.localeCompare(b.student.fullName));
    const recorder = unwrapRelation(
      row.recordedByUser as unknown as {
        id: string;
        username: string;
        roleCode: string;
        teacherStaff?: { fullName: string } | Array<{ fullName: string }> | null;
        student?: { fullName: string } | Array<{ fullName: string }> | null;
      } | null,
    );
    const recorderTeacher = unwrapRelation(recorder?.teacherStaff);
    const recorderStudent = unwrapRelation(recorder?.student);
    const displayName =
      recorderTeacher?.fullName ??
      recorderStudent?.fullName ??
      (recorder?.roleCode === "ADMIN" ? "Administrator" : recorder?.username ?? "-");

    return {
      ...row,
      recordedByUser: recorder
        ? {
            id: recorder.id,
            username: recorder.username,
            roleCode: recorder.roleCode,
            displayName,
          }
        : { id: "", username: "-", roleCode: "SYSTEM", displayName: "System" },
      records: sortedRecords,
    };
  });

  const total = count ?? 0;

  return {
    items,
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export async function submitBulkSession(
  auth: AuthenticatedContext,
  input: SubmitBulkSessionInput,
  ipAddress: string | null,
) {
  assertWeekdayForDailyAttendance(input.scope, input.date);
  if (auth.roleCode === "GURU") {
    if (input.scope === "SUBJECT" && !input.teachingAssignmentId) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Penugasan mengajar wajib dipilih untuk absensi mata pelajaran",
      );
    }
    const teacherClassIds = await getTeacherClassIds(auth);
    if (!teacherClassIds.includes(input.classRoomId)) {
      throw new AppError("FORBIDDEN", "Anda tidak memiliki akses ke kelas ini");
    }
  }

  const seenStudents = new Set<string>();
  for (const rec of input.records) {
    if (seenStudents.has(rec.studentId)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Duplikasi studentId dalam satu sesi absensi",
      );
    }
    seenStudents.add(rec.studentId);
  }

  const [classRoomRes, activeSemesterRes] = await Promise.all([
    supabaseAdmin
      .from("ClassRoom")
      .select("id, name")
      .eq("id", input.classRoomId)
      .maybeSingle(),
    supabaseAdmin
      .from("Semester")
      .select("id, number, name")
      .eq("isActive", true)
      .limit(1)
      .maybeSingle(),
  ]);

  if (classRoomRes.error) throw classRoomRes.error;
  if (activeSemesterRes.error) throw activeSemesterRes.error;

  const classRoom = classRoomRes.data;
  const activeSemester = activeSemesterRes.data;

  if (!classRoom) {
    throw new AppError("NOT_FOUND", "Kelas tidak ditemukan");
  }
  if (!activeSemester) {
    throw new AppError("VALIDATION_ERROR", "Semester aktif belum dikonfigurasi");
  }

  if (input.teachingAssignmentId) {
    const { data: assignment, error: assignErr } = await supabaseAdmin
      .from("TeachingAssignment")
      .select("id, classRoomId, teacherId")
      .eq("id", input.teachingAssignmentId)
      .maybeSingle();
    if (assignErr) throw assignErr;
    if (!assignment || assignment.classRoomId !== input.classRoomId) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Penugasan mengajar tidak sesuai dengan kelas yang dipilih",
      );
    }
    if (auth.roleCode === "GURU" && assignment.teacherId !== auth.teacherId) {
      throw new AppError(
        "FORBIDDEN",
        "Anda hanya dapat mencatat absensi untuk mata pelajaran yang Anda ampu",
      );
    }
  }

  const { start: sessionDate } = parseUtcDateRange(input.date);

  const summary = emptyCounts();
  for (const rec of input.records) {
    addStatusCount(summary, rec.status);
  }
  const finalizedSummary = finalizeCounts(summary);

  const sessionId = await withPgTransaction(async (client) => {
    const sessRes = await client.query<{ id: string }>(
      `INSERT INTO "AttendanceSession" ("scope", "classRoomId", "semesterId", "teachingAssignmentId", "date", "recordedByUserId")
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [
        input.scope,
        input.classRoomId,
        activeSemester.id,
        input.teachingAssignmentId ?? null,
        sessionDate,
        auth.userId,
      ],
    );
    const createdSessionId = sessRes.rows[0]!.id;

    for (const rec of input.records) {
      await client.query(
        `INSERT INTO "AttendanceRecord" ("sessionId", "studentId", "status", "notes", "attachmentUrl")
         VALUES ($1, $2, $3, $4, $5)`,
        [
          createdSessionId,
          rec.studentId,
          rec.status,
          rec.notes ?? null,
          rec.attachmentUrl ? rec.attachmentUrl : null,
        ],
      );
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'ATTENDANCE', 'SUBMIT_ATTENDANCE_SESSION', 'AttendanceSession', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        createdSessionId,
        JSON.stringify({
          scope: input.scope,
          classRoomId: input.classRoomId,
          date: sessionDate.toISOString().slice(0, 10),
          summary: {
            hadir: finalizedSummary.hadir,
            izin: finalizedSummary.izin,
            sakit: finalizedSummary.sakit,
            alpha: finalizedSummary.alpha,
            total: finalizedSummary.total,
            percentage: finalizedSummary.percentage,
          },
        }),
        ipAddress,
      ],
    );

    return createdSessionId;
  });

  const { data: session, error: fetchErr } = await supabaseAdmin
    .from("AttendanceSession")
    .select(
      "*, classRoom:ClassRoom(id, name), semester:Semester(id, number, name)",
    )
    .eq("id", sessionId)
    .single();

  if (fetchErr || !session) {
    throw fetchErr ?? new Error("Failed to fetch created attendance session");
  }

  return {
    session,
    summary: finalizedSummary,
  };
}

export async function getAttendanceAnalytics(
  auth: AuthenticatedContext,
  query: AttendanceAnalyticsQuery,
) {
  if (auth.roleCode === "SISWA") {
    const targetStudentId = query.studentId ?? auth.studentId;
    if (!targetStudentId) {
      throw new AppError("FORBIDDEN", "Profil siswa tidak ditemukan");
    }
    assertStudentAccess(auth, targetStudentId);

    return buildStudentAttendanceAnalytics(targetStudentId, query.semesterId);
  }

  if (query.studentId) {
    return buildStudentAttendanceAnalytics(query.studentId, query.semesterId);
  }

  let guruScopeClassIds: string[] | null = null;
  if (auth.roleCode === "GURU") {
    const teacherClassIds = await getTeacherClassIds(auth, query.semesterId);
    if (query.classRoomId && !teacherClassIds.includes(query.classRoomId)) {
      throw new AppError("FORBIDDEN", "Anda tidak memiliki akses ke kelas ini");
    }
    if (!query.classRoomId) {
      if (teacherClassIds.length === 0) {
        return {
          mode: "CLASS" as const,
          classRoomId: null,
          overall: emptyCounts(),
          bySemester: {
            semester1: emptyCounts(),
            semester2: emptyCounts(),
          },
          monthlyBySubject: [],
          absenceDetail: buildAbsenceDetail([]),
          students: [],
        };
      }
      guruScopeClassIds = teacherClassIds;
    }
  }

  let recQuery = supabaseAdmin
    .from("AttendanceRecord")
    .select(
      "status, studentId, student:Student(id, nis, fullName), session:AttendanceSession!inner(scope, date, classRoomId, semesterId, classRoom:ClassRoom(id, name), semester:Semester(number), teachingAssignment:TeachingAssignment(id, subject:Subject(id, code, name)))",
    );

  if (guruScopeClassIds) {
    recQuery = recQuery.in("session.classRoomId", guruScopeClassIds);
  }
  if (query.classRoomId) {
    recQuery = recQuery.eq("session.classRoomId", query.classRoomId);
  }
  if (query.semesterId) {
    recQuery = recQuery.eq("session.semesterId", query.semesterId);
  }

  const { data: records, error } = await recQuery;
  if (error) throw error;

  const overall = emptyCounts();
  const sem1 = emptyCounts();
  const sem2 = emptyCounts();
  const perStudent = new Map<
    string,
    {
      studentId: string;
      nis: string;
      fullName: string;
      counts: AttendanceCounts;
    }
  >();

  for (const rec of records ?? []) {
    const status = rec.status as AttendanceStatus;
    const stu = rec.student as unknown as {
      id: string;
      nis: string;
      fullName: string;
    };
    const sess = rec.session as unknown as {
      semester: { number: number };
    };

    addStatusCount(overall, status);
    addStatusCount(sess.semester.number === 2 ? sem2 : sem1, status);

    let entry = perStudent.get(rec.studentId);
    if (!entry) {
      entry = {
        studentId: stu.id,
        nis: stu.nis,
        fullName: stu.fullName,
        counts: emptyCounts(),
      };
      perStudent.set(rec.studentId, entry);
    }
    addStatusCount(entry.counts, status);
  }

  return {
    mode: query.classRoomId ? ("CLASS" as const) : ("SCHOOL" as const),
    classRoomId: query.classRoomId ?? null,
    overall: finalizeCounts(overall),
    bySemester: {
      semester1: finalizeCounts(sem1),
      semester2: finalizeCounts(sem2),
    },
    monthlyBySubject: buildMonthlyBySubject(
      (records ?? []) as unknown as MonthlySubjectRecordInput[],
    ),
    absenceDetail: buildAbsenceDetail(
      (records ?? []) as unknown as AbsenceRecordInput[],
    ),
    students: Array.from(perStudent.values())
      .map((s) => ({
        studentId: s.studentId,
        nis: s.nis,
        fullName: s.fullName,
        ...finalizeCounts(s.counts),
      }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName)),
  };
}

async function buildStudentAttendanceAnalytics(
  studentId: string,
  semesterId?: string,
) {
  const { data: student, error: stuErr } = await supabaseAdmin
    .from("Student")
    .select("id, nis, fullName")
    .eq("id", studentId)
    .is("deletedAt", null)
    .maybeSingle();

  if (stuErr) throw stuErr;

  if (!student) {
    throw new AppError("NOT_FOUND", "Data siswa tidak ditemukan");
  }

  let recQuery = supabaseAdmin
    .from("AttendanceRecord")
    .select(
      "status, session:AttendanceSession!inner(scope, date, semesterId, semester:Semester(number), teachingAssignment:TeachingAssignment(id, subject:Subject(id, code, name)))",
    )
    .eq("studentId", studentId);

  if (semesterId) {
    recQuery = recQuery.eq("session.semesterId", semesterId);
  }

  const { data: records, error: recErr } = await recQuery;
  if (recErr) throw recErr;

  const overall = emptyCounts();
  const sem1 = emptyCounts();
  const sem2 = emptyCounts();

  for (const rec of records ?? []) {
    const status = rec.status as AttendanceStatus;
    const sess = rec.session as unknown as {
      semester: { number: number };
    };
    addStatusCount(overall, status);
    addStatusCount(sess.semester.number === 2 ? sem2 : sem1, status);
  }

  return {
    mode: "STUDENT" as const,
    student,
    overall: finalizeCounts(overall),
    bySemester: {
      semester1: finalizeCounts(sem1),
      semester2: finalizeCounts(sem2),
    },
    monthlyBySubject: buildMonthlyBySubject(
      (records ?? []) as unknown as MonthlySubjectRecordInput[],
    ),
  };
}

export async function createQrToken(
  auth: AuthenticatedContext,
  input: CreateQrInput,
  ipAddress: string | null = null,
) {
  const { data: rolePerm, error: permErr } = await supabaseAdmin
    .from("RolePermission")
    .select("id, Permission!inner(module, action)")
    .eq("roleCode", auth.roleCode)
    .eq("Permission.module", "ATTENDANCE")
    .eq("Permission.action", "CREATE")
    .limit(1)
    .maybeSingle();

  if (permErr) throw permErr;
  if (!rolePerm) {
    throw new AppError(
      "FORBIDDEN",
      "Anda tidak memiliki izin untuk membuat QR absensi",
    );
  }
  assertWeekdayForDailyAttendance(input.scope, getJakartaNowClock().dateStr);

  if (auth.roleCode === "GURU") {
    if (input.scope === "SUBJECT" && !input.teachingAssignmentId) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Penugasan mengajar wajib dipilih untuk QR absensi mata pelajaran",
      );
    }
    const teacherClassIds = await getTeacherClassIds(auth);
    if (!teacherClassIds.includes(input.classRoomId)) {
      throw new AppError("FORBIDDEN", "Anda tidak memiliki akses ke kelas ini");
    }
  }

  const [classRoomRes, activeSemesterRes] = await Promise.all([
    supabaseAdmin
      .from("ClassRoom")
      .select("id, name")
      .eq("id", input.classRoomId)
      .maybeSingle(),
    supabaseAdmin
      .from("Semester")
      .select("id, number, name")
      .eq("isActive", true)
      .limit(1)
      .maybeSingle(),
  ]);

  if (classRoomRes.error) throw classRoomRes.error;
  if (activeSemesterRes.error) throw activeSemesterRes.error;

  const classRoom = classRoomRes.data;
  const activeSemester = activeSemesterRes.data;

  if (!classRoom) {
    throw new AppError("NOT_FOUND", "Kelas tidak ditemukan");
  }
  if (!activeSemester) {
    throw new AppError("VALIDATION_ERROR", "Semester aktif belum dikonfigurasi");
  }

  if (input.teachingAssignmentId) {
    const { data: assignment, error: assignErr } = await supabaseAdmin
      .from("TeachingAssignment")
      .select("id, classRoomId, teacherId")
      .eq("id", input.teachingAssignmentId)
      .maybeSingle();
    if (assignErr) throw assignErr;
    if (!assignment || assignment.classRoomId !== input.classRoomId) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Penugasan mengajar tidak sesuai dengan kelas yang dipilih",
      );
    }
    if (auth.roleCode === "GURU" && assignment.teacherId !== auth.teacherId) {
      throw new AppError(
        "FORBIDDEN",
        "Anda hanya dapat membuat QR absensi untuk mata pelajaran yang Anda ampu",
      );
    }
  }

  const token = `SMKNUSANTARA-QR-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
  const expiresAt = new Date(
    Date.now() + (input.expiresInMinutes ?? 15) * 60 * 1000,
  ).toISOString();

  const created = await withPgTransaction(async (client) => {
    const res = await client.query<{
      id: string;
      token: string;
      classRoomId: string;
      scope: string;
      expiresAt: string;
    }>(
      `INSERT INTO "QrAttendanceToken" ("token", "classRoomId", "semesterId", "scope", "teachingAssignmentId", "createdByUserId", "expiresAt", "isActive")
       VALUES ($1, $2, $3, $4, $5, $6, $7, true)
       RETURNING id, token, "classRoomId", scope, "expiresAt"`,
      [
        token,
        classRoom.id,
        activeSemester.id,
        input.scope,
        input.teachingAssignmentId ?? null,
        auth.userId,
        expiresAt,
      ],
    );
    const row = res.rows[0]!;

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'ATTENDANCE', 'CREATE_QR_ATTENDANCE_TOKEN', 'QrAttendanceToken', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        row.id,
        JSON.stringify({
          classRoomId: classRoom.id,
          className: classRoom.name,
          scope: input.scope,
          expiresAt,
        }),
        ipAddress,
      ],
    );

    return row;
  });

  const qrDataUrl = await QRCode.toDataURL(created.token, {
    width: 320,
    margin: 2,
  });

  return {
    id: created.id,
    token: created.token,
    classRoomId: classRoom.id,
    className: classRoom.name,
    scope: created.scope,
    expiresAt: created.expiresAt,
    qrDataUrl,
  };
}

export async function listActiveQrTokens(auth: AuthenticatedContext) {
  if (auth.roleCode === "SISWA") {
    throw new AppError(
      "FORBIDDEN",
      "Siswa tidak dapat melihat daftar token QR aktif",
    );
  }

  let teacherClassIds: string[] | null = null;
  if (auth.roleCode === "GURU") {
    teacherClassIds = await getTeacherClassIds(auth);
    if (teacherClassIds.length === 0) {
      return [];
    }
  }

  const nowIso = new Date().toISOString();
  let query = supabaseAdmin
    .from("QrAttendanceToken")
    .select(
      "id, token, classRoomId, semesterId, scope, teachingAssignmentId, createdByUserId, expiresAt, isActive, createdAt, classRoom:ClassRoom(id, name)",
    )
    .eq("isActive", true)
    .gt("expiresAt", nowIso)
    .order("createdAt", { ascending: false });

  if (teacherClassIds) {
    query = query.in("classRoomId", teacherClassIds);
  }

  const { data: tokens, error } = await query;
  if (error) throw error;

  const items = tokens ?? [];
  if (items.length === 0) {
    return [];
  }

  const enriched = await Promise.all(
    items.map(async (item) => {
      const tokenDate = toJakartaIsoDate(new Date(item.createdAt));
      let sessQuery = supabaseAdmin
        .from("AttendanceSession")
        .select("id")
        .eq("classRoomId", item.classRoomId)
        .eq("semesterId", item.semesterId)
        .eq("scope", item.scope)
        .eq("date", tokenDate);

      if (item.teachingAssignmentId) {
        sessQuery = sessQuery.eq("teachingAssignmentId", item.teachingAssignmentId);
      } else {
        sessQuery = sessQuery.is("teachingAssignmentId", null);
      }

      const { data: sessions } = await sessQuery;
      const sessionIds = (sessions ?? []).map((s) => s.id);
      let scanCount = 0;

      if (sessionIds.length > 0) {
        const { count } = await supabaseAdmin
          .from("AttendanceRecord")
          .select("id", { count: "exact", head: true })
          .in("sessionId", sessionIds)
          .eq("status", "HADIR");
        scanCount = count ?? 0;
      }

      const qrDataUrl = await QRCode.toDataURL(item.token, {
        width: 280,
        margin: 2,
      });

      const classRoom = item.classRoom as unknown as {
        id: string;
        name: string;
      } | null;

      return {
        id: item.id,
        token: item.token,
        classRoomId: item.classRoomId,
        className: classRoom?.name ?? "-",
        scope: item.scope,
        expiresAt: item.expiresAt,
        createdAt: item.createdAt,
        scanCount,
        qrDataUrl,
      };
    }),
  );

  return enriched;
}

const EARTH_RADIUS_METERS = 6_371_000;

export function computeHaversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c);
}

export interface VermukGeofenceValidationResult {
  latitude: number | null;
  longitude: number | null;
  distanceMeters: number | null;
  radiusLimitMeters: number;
  facePhotoUrl: string | null;
  faceVerifiedAt: string | null;
  facePoseRequested: "FRONT" | "LEFT" | "RIGHT" | null;
  faceSimilarityScore: number | null;
  livenessScore: number | null;
  calibratedThreshold: number;
  requireGeofence: boolean;
  requireFaceVerification: boolean;
}

export async function validateVermukAndGeofence(
  auth: AuthenticatedContext,
  payload: {
    latitude?: number;
    longitude?: number;
    accuracyMeters?: number;
    facePhotoBase64?: string;
    facePoseRequested?: "FRONT" | "LEFT" | "RIGHT";
    faceDescriptor?: number[];
    faceChallengeToken?: string;
    livenessScore?: number;
  },
  options?: {
    enforceBiometricMatch?: boolean;
  },
): Promise<VermukGeofenceValidationResult> {
  const schoolSetting = await getSchoolSetting();
  const schoolLat = Number(schoolSetting.schoolLatitude ?? -6.2868493);
  const schoolLng = Number(schoolSetting.schoolLongitude ?? 106.8756049);
  const radiusLimitMeters = Number(
    schoolSetting.attendanceRadiusMeters ?? 150,
  );
  const requireGeofence = Boolean(schoolSetting.requireGeofence ?? true);
  const requireFaceVerification = Boolean(
    schoolSetting.requireFaceVerification ?? true,
  );

  const latitude: number | null =
    typeof payload.latitude === "number" && Number.isFinite(payload.latitude)
      ? payload.latitude
      : null;
  const longitude: number | null =
    typeof payload.longitude === "number" && Number.isFinite(payload.longitude)
      ? payload.longitude
      : null;
  let distanceMeters: number | null = null;

  if (latitude !== null && longitude !== null) {
    distanceMeters = computeHaversineMeters(
      latitude,
      longitude,
      schoolLat,
      schoolLng,
    );
  }

  if (requireGeofence) {
    if (latitude === null || longitude === null || distanceMeters === null) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Lokasi GPS perangkat wajib diaktifkan untuk verifikasi radius sekolah",
      );
    }
    if (distanceMeters > radiusLimitMeters) {
      throw new AppError(
        "FORBIDDEN",
        `Anda berada di luar area sekolah (${distanceMeters} m dari ${schoolSetting.schoolName ?? "SMK Nusantara Jakarta"}, batas radius ${radiusLimitMeters} m). Silakan absen di dalam area sekolah.`,
      );
    }
  }

  let facePhotoUrl: string | null = null;
  let faceVerifiedAt: string | null = null;
  const facePoseRequested = payload.facePoseRequested ?? null;
  let faceSimilarityScore: number | null = null;
  const livenessScore: number | null =
    typeof payload.livenessScore === "number" && Number.isFinite(payload.livenessScore)
      ? Math.round(payload.livenessScore * 10) / 10
      : null;
  let calibratedThreshold: number = DEFAULT_VERMUK_THRESHOLD_V2;
  const enforceBiometricMatch = Boolean(options?.enforceBiometricMatch);

  if (payload.faceChallengeToken) {
    verifyVermukChallenge(
      auth,
      payload.faceChallengeToken,
      facePoseRequested ?? undefined,
    );
  }

  if (requireFaceVerification && !payload.facePhotoBase64) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Verifikasi muka (foto kamera langsung) wajib dilakukan sebelum mengirim absensi",
    );
  }

  if (requireFaceVerification && livenessScore !== null && livenessScore < 0.4) {
    throw new AppError(
      "FORBIDDEN",
      "Liveness check gagal: foto tampak statis (terindikasi foto layar/cetak). Kedipkan mata atau gerakkan wajah sedikit di depan kamera.",
    );
  }

  if (auth.studentId && requireFaceVerification && (enforceBiometricMatch || Array.isArray(payload.faceDescriptor))) {
    const { data: enrolled } = await supabaseAdmin
      .from("StudentFaceProfile")
      .select("frontDescriptor, leftDescriptor, rightDescriptor, calibratedThreshold, biometricVersion")
      .eq("studentId", auth.studentId)
      .maybeSingle();

    const hasValidEnrolledProfile = Boolean(
      enrolled &&
      (Array.isArray(enrolled.frontDescriptor) ||
        Array.isArray(enrolled.leftDescriptor) ||
        Array.isArray(enrolled.rightDescriptor)),
    );

    if (enforceBiometricMatch && !hasValidEnrolledProfile) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Profil wajah Anda belum ditraining (3 pose). Lakukan Training Wajah terlebih dahulu pada akun Anda agar anti-joki aktif.",
      );
    }

    if (enrolled && hasValidEnrolledProfile) {
      const pose = facePoseRequested ?? "FRONT";
      const refDescRaw =
        pose === "LEFT"
          ? enrolled.leftDescriptor
          : pose === "RIGHT"
            ? enrolled.rightDescriptor
            : enrolled.frontDescriptor;
      const refDesc = Array.isArray(refDescRaw) ? (refDescRaw as number[]) : null;
      const isV2 = Array.isArray(refDesc) && refDesc.length === BIOMETRIC_V2_DIM;
      calibratedThreshold =
        typeof enrolled.calibratedThreshold === "number"
          ? enrolled.calibratedThreshold
          : isV2
            ? DEFAULT_VERMUK_THRESHOLD_V2
            : LEGACY_VERMUK_THRESHOLD_V1;

      if (enforceBiometricMatch && !Array.isArray(payload.faceDescriptor)) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Ekstraksi biometrik wajah tidak ditemukan. Gunakan kamera aktif langsung pada akun Anda.",
        );
      }

      if (Array.isArray(payload.faceDescriptor)) {
        faceSimilarityScore = computePoseSimilarity(payload.faceDescriptor, refDesc);

        if (
          faceSimilarityScore === null ||
          faceSimilarityScore < calibratedThreshold
        ) {
          try {
            await supabaseAdmin.from("AuditLog").insert({
              actorUserId: auth.userId,
              actorRole: auth.roleCode,
              module: "ATTENDANCE",
              action: "VERMUK_ANTI_JOKI_REJECTED",
              entityType: "StudentFaceProfile",
              entityId: auth.studentId,
              newValues: {
                poseRequested: pose,
                similarityScore: faceSimilarityScore,
                calibratedThreshold,
                livenessScore,
              },
            });
          } catch {
            // Best-effort security log
          }

          throw new AppError(
            "FORBIDDEN",
            `Verifikasi wajah gagal (${faceSimilarityScore ?? 0}% < threshold ${calibratedThreshold}%). Wajah tidak cocok dengan pemilik akun terdaftar — upaya joki ditolak.`,
          );
        }
      }
    }
  }

  if (payload.facePhotoBase64) {
    const { buffer, extension } = decodeVermukImageBase64(payload.facePhotoBase64);
    const ownerTag = auth.studentId ?? auth.userId;
    const saved = await getStorageAdapter().save(
      "attendance-vermuk",
      `vermuk-${ownerTag}-${Date.now()}${extension}`,
      buffer,
    );
    facePhotoUrl = `/api/v1/files/${encodeFileId(saved.key)}`;
    faceVerifiedAt = new Date().toISOString();
  }

  return {
    latitude,
    longitude,
    distanceMeters,
    radiusLimitMeters,
    facePhotoUrl,
    faceVerifiedAt,
    facePoseRequested,
    faceSimilarityScore,
    livenessScore,
    calibratedThreshold,
    requireGeofence,
    requireFaceVerification,
  };
}

export async function scanQrToken(
  auth: AuthenticatedContext,
  tokenOrInput: string | ScanQrInput,
  ipAddress: string | null = null,
) {
  if (auth.roleCode !== "SISWA" || !auth.studentId) {
    throw new AppError(
      "FORBIDDEN",
      "Hanya siswa yang dapat melakukan absensi via QR kelas",
    );
  }

  const input: ScanQrInput =
    typeof tokenOrInput === "string"
      ? { token: tokenOrInput }
      : tokenOrInput;

  const trimmedToken = input.token.trim();
  const { data: qrToken, error: qrErr } = await supabaseAdmin
    .from("QrAttendanceToken")
    .select(
      "id, token, classRoomId, semesterId, scope, teachingAssignmentId, createdByUserId, expiresAt, isActive, classRoom:ClassRoom(id, name)",
    )
    .eq("token", trimmedToken)
    .maybeSingle();

  if (qrErr) throw qrErr;
  if (!qrToken) {
    throw new AppError("NOT_FOUND", "Token QR tidak ditemukan");
  }

  if (!qrToken.isActive || new Date(qrToken.expiresAt) <= new Date()) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Token QR sudah kadaluarsa atau tidak aktif",
    );
  }
  assertWeekdayForDailyAttendance(qrToken.scope, getJakartaNowClock().dateStr);

  const { data: enrollment, error: enrollErr } = await supabaseAdmin
    .from("ClassEnrollment")
    .select("id")
    .eq("studentId", auth.studentId)
    .eq("classRoomId", qrToken.classRoomId)
    .eq("isActive", true)
    .maybeSingle();

  if (enrollErr) throw enrollErr;
  if (!enrollment) {
    throw new AppError(
      "FORBIDDEN",
      "Anda tidak terdaftar pada kelas yang sesuai dengan QR ini",
    );
  }

  const vermukCheck = await validateVermukAndGeofence(
    auth,
    {
      latitude: input.latitude,
      longitude: input.longitude,
      accuracyMeters: input.accuracyMeters,
      facePhotoBase64: input.facePhotoBase64,
      facePoseRequested: input.facePoseRequested,
      faceDescriptor: input.faceDescriptor,
      faceChallengeToken: input.faceChallengeToken,
      livenessScore: input.livenessScore,
    },
    { enforceBiometricMatch: true },
  );

  const verificationMethod = vermukCheck.facePhotoUrl
    ? "QR_VERMUK_GPS"
    : vermukCheck.distanceMeters !== null
      ? "QR_GPS"
      : "QR_TOKEN";
  const recordNotes =
    vermukCheck.distanceMeters !== null
      ? `Check-in QR + Vermuk (${vermukCheck.distanceMeters} m dari sekolah)`
      : "Check-in via QR Kelas";

  const todayStr = getJakartaNowClock().dateStr;

  const result = await withPgTransaction(async (client) => {
    const sessSelect = qrToken.teachingAssignmentId
      ? await client.query<{ id: string }>(
          `SELECT id FROM "AttendanceSession"
           WHERE "classRoomId" = $1 AND "semesterId" = $2 AND "scope" = $3 AND "date" = $4::date AND "teachingAssignmentId" = $5
           LIMIT 1`,
          [
            qrToken.classRoomId,
            qrToken.semesterId,
            qrToken.scope,
            todayStr,
            qrToken.teachingAssignmentId,
          ],
        )
      : await client.query<{ id: string }>(
          `SELECT id FROM "AttendanceSession"
           WHERE "classRoomId" = $1 AND "semesterId" = $2 AND "scope" = $3 AND "date" = $4::date AND "teachingAssignmentId" IS NULL
           LIMIT 1`,
          [qrToken.classRoomId, qrToken.semesterId, qrToken.scope, todayStr],
        );

    let sessionId = sessSelect.rows[0]?.id;

    if (!sessionId) {
      const insertSess = await client.query<{ id: string }>(
        `INSERT INTO "AttendanceSession" ("scope", "classRoomId", "semesterId", "teachingAssignmentId", "date", "recordedByUserId")
         VALUES ($1, $2, $3, $4, $5::date, $6)
         RETURNING id`,
        [
          qrToken.scope,
          qrToken.classRoomId,
          qrToken.semesterId,
          qrToken.teachingAssignmentId ?? null,
          todayStr,
          qrToken.createdByUserId,
        ],
      );
      sessionId = insertSess.rows[0]!.id;
    }

    const upsertRec = await client.query<{ id: string }>(
      `INSERT INTO "AttendanceRecord" (
         "sessionId", "studentId", "status", "notes",
         "latitude", "longitude", "distanceMeters",
         "facePhotoUrl", "faceVerifiedAt", "verificationMethod",
         "facePoseRequested", "faceSimilarityScore"
       )
       VALUES ($1, $2, 'HADIR', $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT ("sessionId", "studentId")
       DO UPDATE SET
         "status" = 'HADIR',
         "notes" = $3,
         "latitude" = COALESCE($4, "AttendanceRecord"."latitude"),
         "longitude" = COALESCE($5, "AttendanceRecord"."longitude"),
         "distanceMeters" = COALESCE($6, "AttendanceRecord"."distanceMeters"),
         "facePhotoUrl" = COALESCE($7, "AttendanceRecord"."facePhotoUrl"),
         "faceVerifiedAt" = COALESCE($8, "AttendanceRecord"."faceVerifiedAt"),
         "verificationMethod" = $9,
         "facePoseRequested" = COALESCE($10, "AttendanceRecord"."facePoseRequested"),
         "faceSimilarityScore" = COALESCE($11, "AttendanceRecord"."faceSimilarityScore"),
         "updatedAt" = now()
       RETURNING id`,
      [
        sessionId,
        auth.studentId,
        recordNotes,
        vermukCheck.latitude,
        vermukCheck.longitude,
        vermukCheck.distanceMeters,
        vermukCheck.facePhotoUrl,
        vermukCheck.faceVerifiedAt,
        verificationMethod,
        vermukCheck.facePoseRequested,
        vermukCheck.faceSimilarityScore,
      ],
    );
    const recordId = upsertRec.rows[0]!.id;

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'ATTENDANCE', 'SCAN_QR_ATTENDANCE', 'AttendanceRecord', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        recordId,
        JSON.stringify({
          qrTokenId: qrToken.id,
          sessionId,
          classRoomId: qrToken.classRoomId,
          studentId: auth.studentId,
          status: "HADIR",
          distanceMeters: vermukCheck.distanceMeters,
          verificationMethod,
          notes: recordNotes,
        }),
        ipAddress,
      ],
    );

    return { sessionId, recordId };
  });

  const classRoom = qrToken.classRoom as unknown as {
    id: string;
    name: string;
  } | null;

  return {
    sessionId: result.sessionId,
    recordId: result.recordId,
    classRoomId: qrToken.classRoomId,
    className: classRoom?.name ?? "-",
    scope: qrToken.scope,
    date: todayStr,
    status: "HADIR" as const,
    notes: recordNotes,
    distanceMeters: vermukCheck.distanceMeters,
    facePhotoUrl: vermukCheck.facePhotoUrl,
    faceVerifiedAt: vermukCheck.faceVerifiedAt,
    facePoseRequested: vermukCheck.facePoseRequested,
    faceSimilarityScore: vermukCheck.faceSimilarityScore,
    verificationMethod,
  };
}

export interface SelfCheckinWindowStatus {
  openTime: string;
  closeTime: string;
  enforceWindow: boolean;
  isOpen: boolean;
  currentHhmm: string;
  isWeekend: boolean;
  reasonCode:
    | "OPEN"
    | "NOT_YET_OPEN"
    | "CLOSED"
    | "WEEKEND"
    | "WINDOW_BYPASSED";
  reason: string;
}

export function evaluateSelfCheckinWindow(
  clock: { hhmm: string; isWeekend: boolean },
  setting: {
    selfCheckinOpenTime?: string | null;
    selfCheckinCloseTime?: string | null;
    enforceSelfCheckinWindow?: boolean | null;
  },
): SelfCheckinWindowStatus {
  const openTime = setting.selfCheckinOpenTime?.trim() || "06:30";
  const closeTime = setting.selfCheckinCloseTime?.trim() || "07:30";
  const enforceWindow = Boolean(setting.enforceSelfCheckinWindow ?? true);

  if (clock.isWeekend) {
    return {
      openTime,
      closeTime,
      enforceWindow,
      isOpen: false,
      currentHhmm: clock.hhmm,
      isWeekend: true,
      reasonCode: "WEEKEND",
      reason:
        "Absensi harian mandiri dinonaktifkan pada hari Sabtu dan Minggu.",
    };
  }

  if (!enforceWindow) {
    return {
      openTime,
      closeTime,
      enforceWindow,
      isOpen: true,
      currentHhmm: clock.hhmm,
      isWeekend: false,
      reasonCode: "WINDOW_BYPASSED",
      reason: `Pembatasan jam absen mandiri (${openTime}–${closeTime} WIB) sedang dilonggarkan oleh admin.`,
    };
  }

  if (clock.hhmm < openTime) {
    return {
      openTime,
      closeTime,
      enforceWindow,
      isOpen: false,
      currentHhmm: clock.hhmm,
      isWeekend: false,
      reasonCode: "NOT_YET_OPEN",
      reason: `Absen harian mandiri dibuka pukul ${openTime} WIB dan ditutup 1 jam setelahnya (${closeTime} WIB). Saat ini pukul ${clock.hhmm} WIB.`,
    };
  }

  if (clock.hhmm > closeTime) {
    return {
      openTime,
      closeTime,
      enforceWindow,
      isOpen: false,
      currentHhmm: clock.hhmm,
      isWeekend: false,
      reasonCode: "CLOSED",
      reason: `Absen harian mandiri sudah ditutup (buka pukul ${openTime}–${closeTime} WIB, durasi 1 jam). Saat ini pukul ${clock.hhmm} WIB; silakan melapor ke Guru Piket atau ajukan keterangan pada menu Surat Izin.`,
    };
  }

  return {
    openTime,
    closeTime,
    enforceWindow,
    isOpen: true,
    currentHhmm: clock.hhmm,
    isWeekend: false,
    reasonCode: "OPEN",
    reason: `Sesi absen harian mandiri sedang aktif (${openTime}–${closeTime} WIB).`,
  };
}

export async function submitStudentSelfCheckin(
  auth: AuthenticatedContext,
  input: SelfCheckinInput,
  ipAddress: string | null = null,
) {
  if (auth.roleCode !== "SISWA" || !auth.studentId) {
    throw new AppError(
      "FORBIDDEN",
      "Hanya siswa yang dapat melakukan absensi mandiri Vermuk",
    );
  }
  const clock = getJakartaNowClock();
  assertWeekdayForDailyAttendance("DAILY", clock.dateStr);

  const schoolSetting = await getSchoolSetting();
  const windowStatus = evaluateSelfCheckinWindow(clock, schoolSetting);
  if (!windowStatus.isOpen) {
    throw new AppError("VALIDATION_ERROR", windowStatus.reason);
  }

  const [enrollmentRes, semesterRes] = await Promise.all([
    supabaseAdmin
      .from("ClassEnrollment")
      .select(
        "id, classRoomId, student:Student(id, fullName, nis), classRoom:ClassRoom(id, name, homeroomTeacherId)",
      )
      .eq("studentId", auth.studentId)
      .eq("isActive", true)
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from("Semester")
      .select("id, name")
      .eq("isActive", true)
      .limit(1)
      .maybeSingle(),
  ]);

  if (enrollmentRes.error) throw enrollmentRes.error;
  if (semesterRes.error) throw semesterRes.error;

  const enrollment = enrollmentRes.data;
  const activeSemester = semesterRes.data;

  if (!enrollment) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Anda belum terdaftar di kelas aktif manapun",
    );
  }
  if (!activeSemester) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Semester aktif belum dikonfigurasi",
    );
  }

  const vermukCheck = await validateVermukAndGeofence(auth, input, {
    enforceBiometricMatch: true,
  });
  const todayStr = getJakartaNowClock().dateStr;
  const verificationMethod = vermukCheck.facePhotoUrl
    ? "SELF_VERMUK_GPS"
    : "SELF_GPS";
  const recordNotes =
    vermukCheck.distanceMeters !== null
      ? `Absen Mandiri Vermuk + GPS (${vermukCheck.distanceMeters} m dari sekolah)`
      : "Absen Mandiri Vermuk";

  const result = await withPgTransaction(async (client) => {
    const sessSelect = await client.query<{ id: string }>(
      `SELECT id FROM "AttendanceSession"
       WHERE "classRoomId" = $1 AND "semesterId" = $2 AND "scope" = 'DAILY' AND "date" = $3::date AND "teachingAssignmentId" IS NULL
       LIMIT 1`,
      [enrollment.classRoomId, activeSemester.id, todayStr],
    );

    let sessionId = sessSelect.rows[0]?.id;
    if (!sessionId) {
      const insertSess = await client.query<{ id: string }>(
        `INSERT INTO "AttendanceSession" ("scope", "classRoomId", "semesterId", "teachingAssignmentId", "date", "recordedByUserId")
         VALUES ('DAILY', $1, $2, NULL, $3::date, $4)
         RETURNING id`,
        [enrollment.classRoomId, activeSemester.id, todayStr, auth.userId],
      );
      sessionId = insertSess.rows[0]!.id;
    }

    const upsertRec = await client.query<{ id: string }>(
      `INSERT INTO "AttendanceRecord" (
         "sessionId", "studentId", "status", "notes",
         "latitude", "longitude", "distanceMeters",
         "facePhotoUrl", "faceVerifiedAt", "verificationMethod",
         "facePoseRequested", "faceSimilarityScore"
       )
       VALUES ($1, $2, 'HADIR', $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT ("sessionId", "studentId")
       DO UPDATE SET
         "status" = 'HADIR',
         "notes" = $3,
         "latitude" = COALESCE($4, "AttendanceRecord"."latitude"),
         "longitude" = COALESCE($5, "AttendanceRecord"."longitude"),
         "distanceMeters" = COALESCE($6, "AttendanceRecord"."distanceMeters"),
         "facePhotoUrl" = COALESCE($7, "AttendanceRecord"."facePhotoUrl"),
         "faceVerifiedAt" = COALESCE($8, "AttendanceRecord"."faceVerifiedAt"),
         "verificationMethod" = $9,
         "facePoseRequested" = COALESCE($10, "AttendanceRecord"."facePoseRequested"),
         "faceSimilarityScore" = COALESCE($11, "AttendanceRecord"."faceSimilarityScore"),
         "updatedAt" = now()
       RETURNING id`,
      [
        sessionId,
        auth.studentId,
        recordNotes,
        vermukCheck.latitude,
        vermukCheck.longitude,
        vermukCheck.distanceMeters,
        vermukCheck.facePhotoUrl,
        vermukCheck.faceVerifiedAt,
        verificationMethod,
        vermukCheck.facePoseRequested,
        vermukCheck.faceSimilarityScore,
      ],
    );
    const recordId = upsertRec.rows[0]!.id;

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'ATTENDANCE', 'SELF_CHECKIN_VERMUK', 'AttendanceRecord', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        recordId,
        JSON.stringify({
          sessionId,
          classRoomId: enrollment.classRoomId,
          studentId: auth.studentId,
          status: "HADIR",
          distanceMeters: vermukCheck.distanceMeters,
          verificationMethod,
          notes: recordNotes,
        }),
        ipAddress,
      ],
    );

    return { sessionId, recordId };
  });

  const cls = unwrapRelation(
    enrollment.classRoom as unknown as {
      id: string;
      name: string;
      homeroomTeacherId: string | null;
    } | null,
  );
  const stu = unwrapRelation(
    enrollment.student as unknown as {
      id: string;
      fullName: string;
      nis: string;
    } | null,
  );
  const clsName = cls?.name ?? "-";
  const stuName = stu?.fullName ?? "Siswa";
  const stuNis = stu?.nis ?? "-";

  let piketNotifiedCount = 0;
  let walasNotified = false;
  try {
    const nowIso = new Date().toISOString();
    const [piketRes, walasTeacherRes] = await Promise.all([
      supabaseAdmin
        .from("DutyEventAssignment")
        .select(
          "teacher:TeacherStaff(id, userId), dutyEvent:DutyEvent!inner(id, status, startsAt, endsAt)",
        )
        .eq("dutyEvent.status", "ACTIVE")
        .lte("dutyEvent.startsAt", nowIso)
        .gt("dutyEvent.endsAt", nowIso),
      cls?.homeroomTeacherId
        ? supabaseAdmin
            .from("TeacherStaff")
            .select("id, userId")
            .eq("id", cls.homeroomTeacherId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

    const piketUserIds = Array.from(
      new Set(
        (piketRes.data ?? [])
          .map((row) =>
            unwrapRelation(
              row.teacher as unknown as { id: string; userId: string | null } | null,
            )?.userId,
          )
          .filter((uid): uid is string => Boolean(uid)),
      ),
    );
    const walasUserId = walasTeacherRes.data?.userId ?? null;
    const distInfo =
      vermukCheck.distanceMeters !== null
        ? `${vermukCheck.distanceMeters} m dari sekolah`
        : "area sekolah";

    if (piketUserIds.length > 0) {
      await dispatchNotification({
        userIds: piketUserIds,
        module: "ATTENDANCE",
        title: `Absen Mandiri Masuk (${clsName})`,
        message: `${stuName} (${stuNis}) mengisi absen harian mandiri pukul ${clock.hhmm} WIB via Vermuk (${distInfo}).`,
        actionUrl: "/attendance?tab=PIKET",
      });
      piketNotifiedCount = piketUserIds.length;
    }

    if (walasUserId && !piketUserIds.includes(walasUserId)) {
      await dispatchNotification({
        userIds: [walasUserId],
        module: "ATTENDANCE",
        title: `Absen Mandiri Siswa ${clsName}`,
        message: `${stuName} (${stuNis}) mengisi absen harian mandiri pukul ${clock.hhmm} WIB via Vermuk (${distInfo}).`,
        actionUrl: "/attendance",
      });
      walasNotified = true;
    } else if (walasUserId && piketUserIds.includes(walasUserId)) {
      walasNotified = true;
    }
  } catch {
    // Notification dispatch must not fail committed self check-in
  }

  return {
    sessionId: result.sessionId,
    recordId: result.recordId,
    classRoomId: enrollment.classRoomId,
    className: clsName,
    scope: "DAILY" as const,
    date: todayStr,
    status: "HADIR" as const,
    notes: recordNotes,
    distanceMeters: vermukCheck.distanceMeters,
    facePhotoUrl: vermukCheck.facePhotoUrl,
    faceVerifiedAt: vermukCheck.faceVerifiedAt,
    facePoseRequested: vermukCheck.facePoseRequested,
    faceSimilarityScore: vermukCheck.faceSimilarityScore,
    verificationMethod,
    routedTo: {
      piketNotifiedCount,
      walasNotified,
    },
  };
}

export async function listSelfCheckinIncomingQueue(
  auth: AuthenticatedContext,
  dateParam?: string,
) {
  const isLeader =
    auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH";

  if (!isLeader && auth.roleCode !== "GURU") {
    throw new AppError(
      "FORBIDDEN",
      "Tidak diizinkan mengakses antrean absen harian mandiri",
    );
  }

  const targetDate = dateParam?.trim() || getJakartaNowClock().dateStr;
  const [activeDuty, homeroomRes] = await Promise.all([
    auth.roleCode === "GURU" ? getActiveDutyAssignment(auth) : Promise.resolve(null),
    auth.roleCode === "GURU" && auth.teacherId
      ? supabaseAdmin
          .from("ClassRoom")
          .select("id, name")
          .eq("homeroomTeacherId", auth.teacherId)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (homeroomRes.error) throw homeroomRes.error;
  const homeroomClassIds = (homeroomRes.data ?? []).map((c) => c.id);
  const isPiket = Boolean(activeDuty);

  if (auth.roleCode === "GURU" && !isPiket && homeroomClassIds.length === 0) {
    throw new AppError(
      "FORBIDDEN",
      "Antrean absen mandiri masuk hanya untuk Guru Piket aktif atau Wali Kelas",
    );
  }

  let query = supabaseAdmin
    .from("AttendanceRecord")
    .select(
      `
      id,
      status,
      notes,
      distanceMeters,
      faceVerifiedAt,
      facePoseRequested,
      faceSimilarityScore,
      verificationMethod,
      updatedAt,
      student:Student!inner(id, fullName, nis),
      session:AttendanceSession!inner(
        id,
        date,
        scope,
        classRoomId,
        classRoom:ClassRoom(id, name, homeroomTeacherId)
      )
    `,
    )
    .in("verificationMethod", ["SELF_VERMUK_GPS", "SELF_GPS"])
    .eq("session.scope", "DAILY")
    .eq("session.date", targetDate)
    .order("updatedAt", { ascending: false })
    .limit(100);

  if (auth.roleCode === "GURU" && !isPiket && homeroomClassIds.length > 0) {
    query = query.in("session.classRoomId", homeroomClassIds);
  }

  const { data, error } = await query;
  if (error) throw error;

  const routeRole = isLeader
    ? "LEADERSHIP"
    : isPiket && homeroomClassIds.length > 0
      ? "PIKET_AND_WALAS"
      : isPiket
        ? "PIKET"
        : "WALAS";

  return {
    date: targetDate,
    routeRole,
    records: (data ?? []).map((row) => {
      const stu = unwrapRelation(
        row.student as unknown as {
          id: string;
          fullName: string;
          nis: string;
        } | null,
      );
      const sess = unwrapRelation(
        row.session as unknown as {
          id: string;
          date: string;
          classRoomId: string;
          classRoom: { id: string; name: string } | Array<{ id: string; name: string }> | null;
        } | null,
      );
      const cls = unwrapRelation(sess?.classRoom);
      return {
        id: row.id,
        status: row.status,
        notes: row.notes,
        distanceMeters: row.distanceMeters,
        faceVerifiedAt: row.faceVerifiedAt,
        facePoseRequested: row.facePoseRequested,
        faceSimilarityScore: row.faceSimilarityScore,
        verificationMethod: row.verificationMethod,
        updatedAt: row.updatedAt,
        student: stu,
        classRoomId: sess?.classRoomId ?? null,
        className: cls?.name ?? "-",
      };
    }),
  };
}

function getJakartaNowClock(): {
  isoDayOfWeek: number;
  hhmm: string;
  dateStr: string;
  isWeekend: boolean;
} {
  const wibMs = Date.now() + 7 * 60 * 60 * 1000;
  const wibDate = new Date(wibMs);
  const jsDay = wibDate.getUTCDay(); // 0=Sun..6=Sat
  const isoDayOfWeek = jsDay === 0 ? 7 : jsDay;
  const hh = String(wibDate.getUTCHours()).padStart(2, "0");
  const mm = String(wibDate.getUTCMinutes()).padStart(2, "0");
  return {
    isoDayOfWeek,
    hhmm: `${hh}:${mm}`,
    dateStr: toJakartaIsoDate(new Date()),
    isWeekend: jsDay === 0 || jsDay === 6,
  };
}

export async function getAttendanceScope(auth: AuthenticatedContext) {
  const schoolSetting = await getSchoolSetting();
  const currentClock = getJakartaNowClock();
  const selfCheckinWindow = evaluateSelfCheckinWindow(currentClock, schoolSetting);
  const geofence = {
    schoolName: schoolSetting.schoolName ?? "SMK Nusantara Jakarta",
    schoolLatitude: Number(schoolSetting.schoolLatitude ?? -6.2868493),
    schoolLongitude: Number(schoolSetting.schoolLongitude ?? 106.8756049),
    attendanceRadiusMeters: Number(schoolSetting.attendanceRadiusMeters ?? 150),
    requireFaceVerification: Boolean(
      schoolSetting.requireFaceVerification ?? true,
    ),
    requireGeofence: Boolean(schoolSetting.requireGeofence ?? true),
  };

  if (auth.roleCode === "SISWA") {
    let studentClassName: string | null = null;
    if (auth.studentId) {
      const { data: ownEnroll } = await supabaseAdmin
        .from("ClassEnrollment")
        .select("classRoom:ClassRoom(name)")
        .eq("studentId", auth.studentId)
        .eq("isActive", true)
        .limit(1)
        .maybeSingle();
      const cls = unwrapRelation(
        ownEnroll?.classRoom as unknown as { name: string } | null,
      );
      studentClassName = cls?.name ?? null;
    }

    return {
      classRooms: [],
      homeroomClassIds: [],
      teachingAssignments: [],
      activeDutyEvent: null,
      lateCategories: [],
      currentClock,
      selfCheckinWindow,
      geofence,
      studentClassName,
    };
  }

  const [academicCtx, activeDutyAssignment, allCategories] =
    await Promise.all([
      getActiveAcademicContextCached(),
      auth.roleCode === "GURU" ? getActiveDutyAssignment(auth) : Promise.resolve(null),
      getActivePointCategoriesCached(),
    ]);

  const activeYearId = academicCtx.activeYearId ?? undefined;
  const activeSemesterId = academicCtx.activeSemester?.id;
  const categories = allCategories
    .filter((c) => c.type === "VIOLATION")
    .map((c) => ({ id: c.id, code: c.code, name: c.name, points: c.points }))
    .sort((a, b) => {
      const aLate = a.code === "PKT-LATE" || /terlambat/i.test(a.name) ? 0 : 1;
      const bLate = b.code === "PKT-LATE" || /terlambat/i.test(b.name) ? 0 : 1;
      return aLate - bLate || a.code.localeCompare(b.code);
    });

  let classesQuery = supabaseAdmin
    .from("ClassRoom")
    .select(
      "id, name, gradeLevel, homeroomTeacherId, major:Major(id, code, name)",
    )
    .order("gradeLevel", { ascending: true })
    .order("name", { ascending: true });

  if (activeYearId) {
    classesQuery = classesQuery.eq("academicYearId", activeYearId);
  }

  let assignQuery = supabaseAdmin
    .from("TeachingAssignment")
    .select(
      `
      id,
      teacherId,
      classRoomId,
      subjectId,
      semesterId,
      subject:Subject(id, code, name),
      classRoom:ClassRoom(id, name, gradeLevel),
      schedules:TeachingSchedule(id, dayOfWeek, startTime, endTime, roomLabel)
    `,
    );

  if (activeSemesterId) {
    assignQuery = assignQuery.eq("semesterId", activeSemesterId);
  }
  if (auth.roleCode === "GURU") {
    if (!auth.teacherId) {
      const unwrappedDuty = activeDutyAssignment
        ? unwrapRelation(
            activeDutyAssignment.dutyEvent as unknown as
              | Record<string, unknown>
              | Array<Record<string, unknown>>
              | null,
          )
        : null;
      return {
        classRooms: [],
        homeroomClassIds: [],
        teachingAssignments: [],
        activeDutyEvent: unwrappedDuty,
        lateCategories: categories,
        currentClock,
        selfCheckinWindow,
        geofence,
      };
    }
    assignQuery = assignQuery.eq("teacherId", auth.teacherId);
  }

  const [classesRes, assignRes] = await Promise.all([classesQuery, assignQuery]);
  if (classesRes.error) throw classesRes.error;
  if (assignRes.error) throw assignRes.error;

  const rawAssignments = (assignRes.data ?? []).map((a) => {
    const subj = unwrapRelation(
      a.subject as unknown as { id: string; code: string; name: string } | null,
    );
    const cls = unwrapRelation(
      a.classRoom as unknown as {
        id: string;
        name: string;
        gradeLevel: number;
      } | null,
    );
    const schedules = (
      (a.schedules ?? []) as Array<{
        id: string;
        dayOfWeek: number;
        startTime: string;
        endTime: string;
        roomLabel: string | null;
      }>
    )
      .slice()
      .sort(
        (x, y) =>
          x.dayOfWeek - y.dayOfWeek || x.startTime.localeCompare(y.startTime),
      );

    const isScheduledNow = schedules.some(
      (s) =>
        s.dayOfWeek === currentClock.isoDayOfWeek &&
        currentClock.hhmm >= s.startTime &&
        currentClock.hhmm <= s.endTime,
    );
    const isScheduledToday = schedules.some(
      (s) => s.dayOfWeek === currentClock.isoDayOfWeek,
    );

    return {
      id: a.id,
      classRoomId: a.classRoomId,
      subjectId: a.subjectId,
      subjectCode: subj?.code ?? "-",
      subjectName: subj?.name ?? "-",
      className: cls?.name ?? "-",
      schedules,
      isScheduledNow,
      isScheduledToday,
    };
  });

  const allowedClassIdSet = new Set<string>();
  const homeroomClassIds: string[] = [];

  for (const c of classesRes.data ?? []) {
    if (auth.teacherId && c.homeroomTeacherId === auth.teacherId) {
      homeroomClassIds.push(c.id);
      allowedClassIdSet.add(c.id);
    }
  }
  for (const a of rawAssignments) {
    allowedClassIdSet.add(a.classRoomId);
  }

  const filteredClasses =
    auth.roleCode === "GURU"
      ? (classesRes.data ?? []).filter((c) => allowedClassIdSet.has(c.id))
      : (classesRes.data ?? []);

  return {
    classRooms: filteredClasses,
    homeroomClassIds,
    teachingAssignments: rawAssignments,
    activeDutyEvent: activeDutyAssignment
      ? unwrapRelation(
          activeDutyAssignment.dutyEvent as unknown as
            | Record<string, unknown>
            | Array<Record<string, unknown>>
            | null,
        )
      : null,
    lateCategories: categories,
    currentClock,
    selfCheckinWindow,
    geofence,
  };
}

export async function listPiketStudents(
  auth: AuthenticatedContext,
  search = "",
) {
  const isLeader =
    auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH";

  if (!isLeader && auth.roleCode !== "GURU") {
    throw new AppError("FORBIDDEN", "Tidak diizinkan mengakses daftar siswa piket");
  }
  if (auth.roleCode === "GURU") {
    await requireActiveDutyAssignment(auth);
  }

  let q = supabaseAdmin
    .from("Student")
    .select(
      "id, nis, fullName, enrollments:ClassEnrollment(isActive, classRoom:ClassRoom(name))",
    )
    .eq("status", "ACTIVE")
    .is("deletedAt", null)
    .order("fullName", { ascending: true })
    .limit(60);

  const trimmed = search.trim();
  if (trimmed) {
    q = q.or(`fullName.ilike.%${trimmed}%,nis.ilike.%${trimmed}%`);
  }

  const { data, error } = await q;
  if (error) throw error;

  return (data ?? []).map((row) => {
    const enrollments = (row.enrollments ?? []) as unknown as Array<{
      isActive: boolean;
      classRoom: { name: string } | Array<{ name: string }> | null;
    }>;
    const activeEnr = enrollments.find((e) => e.isActive) ?? enrollments[0];
    const cls = unwrapRelation(activeEnr?.classRoom);
    return {
      id: row.id,
      nis: row.nis,
      fullName: row.fullName,
      className: cls?.name ?? "-",
    };
  });
}

export async function listPiketLateRecords(auth: AuthenticatedContext) {
  const isLeader =
    auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH";

  if (!isLeader && auth.roleCode !== "GURU") {
    throw new AppError("FORBIDDEN", "Tidak diizinkan melihat catatan piket");
  }
  if (auth.roleCode === "GURU") {
    await requireActiveDutyAssignment(auth);
  }

  const { data, error } = await supabaseAdmin
    .from("PointRecord")
    .select(
      `
      id,
      studentId,
      pointsSnapshot,
      occurredAt,
      notes,
      status,
      student:Student(id, nis, fullName, enrollments:ClassEnrollment(isActive, classRoom:ClassRoom(id, name))),
      category:PointCategory(id, code, name),
      recordedByUser:User!PointRecord_recordedByUserId_fkey(id, username, teacherStaff:TeacherStaff(fullName))
    `,
    )
    .ilike("notes", "[PIKET TERLAMBAT%")
    .order("occurredAt", { ascending: false })
    .limit(30);

  if (error) throw error;
  return data ?? [];
}

export async function recordPiketLateness(
  auth: AuthenticatedContext,
  input: RecordPiketLateInput,
  ipAddress: string | null = null,
) {
  const isLeader =
    auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH";
  if (!isLeader && auth.roleCode !== "GURU") {
    throw new AppError(
      "FORBIDDEN",
      "Hanya Guru Piket (event aktif), Wakil Kepala Sekolah, atau Admin yang dapat mencatat keterlambatan piket",
    );
  }
  if (auth.roleCode === "GURU") {
    await requireActiveDutyAssignment(auth);
  }
  assertWeekdayForDailyAttendance("DAILY", input.date);

  const [studentRes, semesterRes] = await Promise.all([
    supabaseAdmin
      .from("Student")
      .select(
        "id, userId, nis, fullName, enrollments:ClassEnrollment(isActive, academicYearId, classRoomId, classRoom:ClassRoom(id, name))",
      )
      .eq("id", input.studentId)
      .is("deletedAt", null)
      .maybeSingle(),
    supabaseAdmin
      .from("Semester")
      .select("id, academicYearId, name")
      .eq("isActive", true)
      .limit(1)
      .maybeSingle(),
  ]);

  if (studentRes.error) throw studentRes.error;
  if (semesterRes.error) throw semesterRes.error;
  if (!studentRes.data) {
    throw new AppError("NOT_FOUND", "Data siswa tidak ditemukan");
  }
  const activeSemester = semesterRes.data;
  if (!activeSemester) {
    throw new AppError("VALIDATION_ERROR", "Semester aktif belum dikonfigurasi");
  }

  const enrollments = (
    (studentRes.data.enrollments ?? []) as unknown as Array<{
      isActive: boolean;
      academicYearId: string;
      classRoomId: string;
      classRoom: { id: string; name: string } | null;
    }>
  ).filter((e) => e.isActive);

  const activeEnrollment = enrollments[0];
  if (!activeEnrollment) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Siswa belum terdaftar pada kelas aktif tahun ajaran ini",
    );
  }

  let catQuery = supabaseAdmin
    .from("PointCategory")
    .select("id, code, name, points, type")
    .eq("isActive", true)
    .is("deletedAt", null);

  if (input.categoryId) {
    catQuery = catQuery.eq("id", input.categoryId);
  } else {
    catQuery = catQuery.eq("code", "PKT-LATE");
  }

  const catRes = await catQuery.limit(1).maybeSingle();
  if (catRes.error) throw catRes.error;
  let category = catRes.data;

  if (!category && !input.categoryId) {
    const fallbackRes = await supabaseAdmin
      .from("PointCategory")
      .select("id, code, name, points, type")
      .eq("type", "VIOLATION")
      .eq("isActive", true)
      .is("deletedAt", null)
      .order("points", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (fallbackRes.error) throw fallbackRes.error;
    category = fallbackRes.data;
  }

  if (!category || category.type !== "VIOLATION") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Kategori poin pelanggaran keterlambatan tidak ditemukan",
    );
  }

  const noteText = `[PIKET TERLAMBAT ${input.arrivalTime}] ${input.notes?.trim() || "Terlambat hadir ke sekolah"}`;
  const { start: sessionDate } = parseUtcDateRange(input.date);

  const result = await withPgTransaction(async (client) => {
    const existingSession = await client.query<{ id: string }>(
      `SELECT id FROM "AttendanceSession"
       WHERE "classRoomId" = $1 AND "semesterId" = $2 AND "scope" = 'DAILY' AND "date" = $3 AND "teachingAssignmentId" IS NULL
       LIMIT 1`,
      [activeEnrollment.classRoomId, activeSemester.id, sessionDate],
    );

    let sessionId: string;
    if (existingSession.rows[0]) {
      sessionId = existingSession.rows[0].id;
    } else {
      const ins = await client.query<{ id: string }>(
        `INSERT INTO "AttendanceSession" ("scope", "classRoomId", "semesterId", "teachingAssignmentId", "date", "recordedByUserId")
         VALUES ('DAILY', $1, $2, NULL, $3, $4)
         RETURNING id`,
        [
          activeEnrollment.classRoomId,
          activeSemester.id,
          sessionDate,
          auth.userId,
        ],
      );
      sessionId = ins.rows[0]!.id;
    }

    const attUpsert = await client.query<{ id: string }>(
      `INSERT INTO "AttendanceRecord" ("sessionId", "studentId", "status", "notes")
       VALUES ($1, $2, 'HADIR', $3)
       ON CONFLICT ("sessionId", "studentId")
       DO UPDATE SET "notes" = $3, "updatedAt" = now()
       RETURNING id`,
      [sessionId, studentRes.data!.id, noteText],
    );

    const pointInsert = await client.query<{ id: string }>(
      `INSERT INTO "PointRecord"
       ("studentId", "categoryId", "type", "pointsSnapshot", "academicYearId", "occurredAt", "notes", "status", "recordedByUserId", "approvedByUserId", "approvedAt")
       VALUES ($1, $2, 'VIOLATION', $3, $4, $5, $6, 'APPROVED', $7, $7, now())
       RETURNING id`,
      [
        studentRes.data!.id,
        category!.id,
        category!.points,
        activeSemester.academicYearId,
        new Date(`${input.date.slice(0, 10)}T${input.arrivalTime}:00+07:00`),
        noteText,
        auth.userId,
      ],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", module, action, "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'ATTENDANCE', 'PIKET_RECORD_LATE', 'PointRecord', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        pointInsert.rows[0]!.id,
        JSON.stringify({
          studentId: studentRes.data!.id,
          attendanceRecordId: attUpsert.rows[0]!.id,
          categoryCode: category!.code,
          points: category!.points,
          arrivalTime: input.arrivalTime,
          date: input.date,
        }),
        ipAddress,
      ],
    );

    return {
      attendanceRecordId: attUpsert.rows[0]!.id,
      pointRecordId: pointInsert.rows[0]!.id,
      studentName: studentRes.data!.fullName,
      className: activeEnrollment.classRoom?.name ?? "-",
      pointsDeducted: category!.points,
      notes: noteText,
    };
  });

  if (studentRes.data.userId) {
    await dispatchNotification({
      userIds: [studentRes.data.userId],
      module: "EPOIN",
      title: `Catatan Keterlambatan Piket (${input.arrivalTime})`,
      message: `${noteText} • Poin pelanggaran: -${category.points} (${category.name})`,
      actionUrl: "/epoin",
    });
  }

  return result;
}
