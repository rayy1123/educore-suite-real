import {
  getActiveAcademicContextCached,
  getActiveAnnouncementsCached,
  getActivePointCategoriesCached,
} from "@/lib/cache/school-metadata-cache";
import type { GuidanceTier, PointType, RoleCode } from "@/lib/enums";
import { supabaseAdmin } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";

export interface EpoinScoreSummary {
  netScore: number;
  guidanceTier: GuidanceTier;
}

export interface SemesterAttendanceStats {
  hadir: number;
  izin: number;
  sakit: number;
  alpha: number;
  total: number;
  percentage: number;
}

export interface DashboardAnnouncement {
  id: string;
  title: string;
  body: string;
  isPinned: boolean;
  publishedAt: string;
}

export interface StudentDashboardSummary {
  roleScope: "SISWA";
  activeSemester: {
    id: string;
    number: number;
    name: string;
    academicYearName: string;
  } | null;
  student: {
    id: string;
    nis: string;
    nisn: string | null;
    fullName: string;
    photoUrl: string | null;
    className: string | null;
    majorName: string | null;
  };
  epoin: {
    netScore: number;
    guidanceTier: GuidanceTier;
    achievementTotal: number;
    violationTotal: number;
    dailyTip: string;
  };
  attendanceBySemester: {
    semester1: SemesterAttendanceStats;
    semester2: SemesterAttendanceStats;
  };
  upcomingExams: Array<{
    id: string;
    title: string;
    subjectName: string;
    subjectCode: string;
    startAt: string;
    endAt: string;
    durationMinutes: number;
    status: string;
  }>;
  recentActivities: Array<{
    id: string;
    kind: "ACHIEVEMENT" | "VIOLATION" | "ATTENDANCE";
    title: string;
    subtitle: string;
    points?: number;
    status: string;
    timestamp: string;
  }>;
  pointCategories: {
    achievements: Array<{
      id: string;
      code: string;
      name: string;
      type: PointType;
      points: number;
      description: string | null;
    }>;
    violations: Array<{
      id: string;
      code: string;
      name: string;
      type: PointType;
      points: number;
      description: string | null;
    }>;
  };
  announcements: DashboardAnnouncement[];
}

export interface GuruWeeklyScheduleItem {
  assignmentId: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  classRoomId: string;
  className: string;
  gradeLevel: number;
  dayOfWeek: number;
  dayName: string;
  startTime: string;
  endTime: string;
  roomLabel: string | null;
  isToday: boolean;
}

export interface GuruScopeSummary {
  teacherId: string;
  teacherName: string;
  homeroomClassName: string | null;
  assignedSubjects: Array<{
    id: string;
    code: string;
    name: string;
  }>;
  assignedClasses: Array<{
    id: string;
    name: string;
    gradeLevel: number;
  }>;
  teachingAssignments?: Array<{
    assignmentId: string;
    subjectId: string;
    subjectCode: string;
    subjectName: string;
    classRoomId: string;
    className: string;
  }>;
  weeklySchedule?: GuruWeeklyScheduleItem[];
  todayIsoDayOfWeek?: number;
  myJournalsCount: number;
  myExamsCount: number;
}

export interface AbsenceClassDetail {
  classRoomId: string;
  className: string;
  izin: number;
  sakit: number;
  alpha: number;
  total: number;
  students: Array<{
    fullName: string;
    status: "IZIN" | "SAKIT" | "ALPHA";
  }>;
}

export interface AbsenceDetailSummary {
  totalIzinSakitAlpha: number;
  izinCount: number;
  sakitCount: number;
  alphaCount: number;
  byClass: AbsenceClassDetail[];
}

export interface StaffDashboardSummary {
  roleScope: "STAFF";
  roleCode: RoleCode;
  activeSemester: {
    id: string;
    number: number;
    name: string;
    academicYearName: string;
  } | null;
  kpis: {
    activeStudents: number;
    todayAttendanceRate: number;
    todayPresentCount: number;
    todayTotalCount: number;
    pendingEpoinApprovals: number;
    activeCbtExams: number;
  };
  absenceDetail: AbsenceDetailSummary;
  guruScope?: GuruScopeSummary | null;
  attendanceOverview: Array<{
    date: string;
    label: string;
    hadir: number;
    izin: number;
    sakit: number;
    alpha: number;
  }>;
  pendingEpoinApprovals: Array<{
    id: string;
    studentName: string;
    studentNis: string;
    categoryName: string;
    type: PointType;
    points: number;
    occurredAt: string;
    recordedBy: string;
  }>;
  recentActivities: Array<{
    id: string;
    module: string;
    action: string;
    description: string;
    actor: string;
    actorName: string;
    actorRole: string;
    timestamp: string;
  }>;
  announcements: DashboardAnnouncement[];
}

export type DashboardSummary = StudentDashboardSummary | StaffDashboardSummary;

/**
 * Compute clamped E-Poin net score [-100, +100] and corresponding GuidanceTier.
 * Shared pure helper reused across Dashboard and E-Poin modules.
 */
export function computeNetScoreAndTier(
  achievementTotal: number,
  violationTotal: number,
): EpoinScoreSummary {
  const safeAchievement = Number.isFinite(achievementTotal) ? achievementTotal : 0;
  const safeViolation = Number.isFinite(violationTotal) ? violationTotal : 0;
  const rawScore = safeAchievement - safeViolation;
  const netScore = Math.max(-100, Math.min(100, rawScore));

  let guidanceTier: GuidanceTier;
  if (netScore >= 50) {
    guidanceTier = "TELADAN";
  } else if (netScore >= -19) {
    guidanceTier = "NORMAL";
  } else if (netScore >= -39) {
    guidanceTier = "SP_1";
  } else if (netScore >= -69) {
    guidanceTier = "SP_2";
  } else {
    guidanceTier = "SP_3";
  }

  return { netScore, guidanceTier };
}

const DAILY_TIPS_BY_TIER: Record<GuidanceTier, string[]> = {
  TELADAN: [
    "Pertahankan keteladananmu hari ini dengan membantu teman yang kesulitan belajar.",
    "Konsistensi disiplinmu adalah inspirasi bagi lingkungan sekolah.",
    "Terus aktif dalam kegiatan positif dan jaga amanah sebagai siswa teladan.",
  ],
  NORMAL: [
    "Datang 10 menit lebih awal dan lengkapi atribut seragam untuk memulai hari dengan baik.",
    "Catat jadwal tugas dan ujian CBT agar persiapan belajarmu tetap optimal.",
    "Aktif berpartisipasi di kelas dan kegiatan eskul dapat menambah poin prestasimu.",
  ],
  SP_1: [
    "Fokus perbaiki kehadiran dan ketepatan waktu masuk kelas minggu ini.",
    "Konsultasikan kendala belajarmu dengan Wali Kelas atau Guru BK.",
    "Mulai kumpulkan poin prestasi kecil untuk memulihkan saldo E-Poinmu.",
  ],
  SP_2: [
    "Segera jadwalkan sesi pembinaan bersama Wali Kelas dan Guru Piket.",
    "Hindari pelanggaran tata tertib sekecil apa pun dan jaga kehadiran penuh.",
    "Komitmen perubahan sikap hari ini menentukan langkahmu ke depan.",
  ],
  SP_3: [
    "Diperlukan pendampingan intensif bersama orang tua, Wali Kelas, dan Guru BK.",
    "Patuhi seluruh kesepakatan pembinaan dan tunjukkan perbaikan disiplin setiap hari.",
  ],
};

function getDailyDisciplineTip(tier: GuidanceTier): string {
  const tips = DAILY_TIPS_BY_TIER[tier];
  const dayIndex = Math.floor(Date.now() / (1000 * 60 * 60 * 24));
  return tips[dayIndex % tips.length] ?? tips[0] ?? "Jaga kedisiplinan dan semangat belajar hari ini.";
}

function emptyAttendanceStats(): SemesterAttendanceStats {
  return { hadir: 0, izin: 0, sakit: 0, alpha: 0, total: 0, percentage: 0 };
}

function finalizeAttendanceStats(
  stats: SemesterAttendanceStats,
): SemesterAttendanceStats {
  const total = stats.hadir + stats.izin + stats.sakit + stats.alpha;
  const percentage =
    total > 0 ? Math.round((stats.hadir / total) * 1000) / 10 : 0;
  return { ...stats, total, percentage };
}

function toLocalDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const DAY_LABELS = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const ISO_DAY_NAMES: Record<number, string> = {
  1: "Senin",
  2: "Selasa",
  3: "Rabu",
  4: "Kamis",
  5: "Jumat",
  6: "Sabtu",
  7: "Minggu",
};

function getWibIsoDayOfWeek(): number {
  const wib = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const jsDay = wib.getUTCDay();
  return jsDay === 0 ? 7 : jsDay;
}

export interface AbsenceRecordInput {
  status: string;
  student?: { fullName?: string | null } | Array<{ fullName?: string | null }> | null;
  session?: {
    classRoomId?: string | null;
    classRoom?: { id?: string | null; name?: string | null } | Array<{ id?: string | null; name?: string | null }> | null;
  } | null;
}

/**
 * Aggregate IZIN / SAKIT / ALPHA attendance records grouped by classRoom
 * and sorted descending by total absences.
 */
export function buildAbsenceDetail(
  records: AbsenceRecordInput[],
): AbsenceDetailSummary {
  let izinCount = 0;
  let sakitCount = 0;
  let alphaCount = 0;

  const classMap = new Map<string, AbsenceClassDetail>();

  for (const rec of records) {
    if (rec.status !== "IZIN" && rec.status !== "SAKIT" && rec.status !== "ALPHA") {
      continue;
    }

    if (rec.status === "IZIN") izinCount += 1;
    else if (rec.status === "SAKIT") sakitCount += 1;
    else if (rec.status === "ALPHA") alphaCount += 1;

    const sess = rec.session;
    const rawClassRoom = sess?.classRoom;
    const classRoom = Array.isArray(rawClassRoom)
      ? (rawClassRoom[0] ?? null)
      : (rawClassRoom ?? null);

    const classRoomId = classRoom?.id ?? sess?.classRoomId ?? "unknown";
    const className = classRoom?.name ?? "Lainnya";

    const rawStudent = rec.student;
    const student = Array.isArray(rawStudent)
      ? (rawStudent[0] ?? null)
      : (rawStudent ?? null);
    const fullName = student?.fullName ?? "Siswa";

    let entry = classMap.get(classRoomId);
    if (!entry) {
      entry = {
        classRoomId,
        className,
        izin: 0,
        sakit: 0,
        alpha: 0,
        total: 0,
        students: [],
      };
      classMap.set(classRoomId, entry);
    }

    if (rec.status === "IZIN") entry.izin += 1;
    else if (rec.status === "SAKIT") entry.sakit += 1;
    else if (rec.status === "ALPHA") entry.alpha += 1;

    entry.total += 1;
    entry.students.push({
      fullName,
      status: rec.status,
    });
  }

  const byClass = Array.from(classMap.values()).sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    return a.className.localeCompare(b.className);
  });

  return {
    totalIzinSakitAlpha: izinCount + sakitCount + alphaCount,
    izinCount,
    sakitCount,
    alphaCount,
    byClass,
  };
}

/**
 * Fetch role-scoped dashboard summary for SISWA or Staff/Admin roles.
 */
export async function getDashboardSummary(
  auth: AuthenticatedContext,
): Promise<DashboardSummary> {
  const now = new Date();
  const nowIso = now.toISOString();

  const [academicCtx, activeAnnouncements] = await Promise.all([
    getActiveAcademicContextCached(),
    getActiveAnnouncementsCached(),
  ]);

  const activeSemester = academicCtx.activeSemester;
  const semesterSummary = activeSemester
    ? {
        id: activeSemester.id,
        number: activeSemester.number,
        name: activeSemester.name,
        academicYearName: activeSemester.academicYearName,
      }
    : null;

  const announcements = activeAnnouncements
    .filter((a) => {
      const roles = a.targetRoles ?? [];
      return roles.length === 0 || roles.includes(auth.roleCode);
    })
    .slice(0, 5);

  const formattedAnnouncements: DashboardAnnouncement[] = announcements.map(
    (a) => ({
      id: a.id,
      title: a.title,
      body: a.body,
      isPinned: a.isPinned,
      publishedAt: new Date(a.publishedAt).toISOString(),
    }),
  );

  if (auth.roleCode === "SISWA") {
    if (!auth.studentId) {
      throw new AppError("NOT_FOUND", "Profil siswa tidak ditemukan");
    }

    const { data: student, error: studentErr } = await supabaseAdmin
      .from("Student")
      .select(
        `
        id,
        nis,
        nisn,
        fullName,
        photoUrl,
        enrollments:ClassEnrollment(
          isActive,
          academicYearId,
          createdAt,
          classRoom:ClassRoom(
            id,
            name,
            major:Major(name)
          )
        )
      `,
      )
      .eq("id", auth.studentId)
      .maybeSingle();

    if (studentErr) throw studentErr;
    if (!student) {
      throw new AppError("NOT_FOUND", "Data siswa tidak ditemukan");
    }

    const enrollments = (
      (student.enrollments ?? []) as unknown as Array<{
        isActive: boolean;
        academicYearId: string;
        createdAt: string;
        classRoom: { id: string; name: string; major: { name: string } };
      }>
    )
      .filter(
        (e) =>
          e.isActive &&
          (!activeSemester || e.academicYearId === activeSemester.academicYearId),
      )
      .sort((a, b) =>
        new Date(b.createdAt).toISOString().localeCompare(new Date(a.createdAt).toISOString()),
      );

    const currentEnrollment = enrollments[0] ?? null;
    const currentClassId = currentEnrollment?.classRoom.id ?? null;

    let approvedPointsQuery = supabaseAdmin
      .from("PointRecord")
      .select("type, pointsSnapshot")
      .eq("studentId", student.id)
      .eq("status", "APPROVED");

    if (activeSemester) {
      approvedPointsQuery = approvedPointsQuery.eq(
        "academicYearId",
        activeSemester.academicYearId,
      );
    }

    let attendanceRecordsQuery = supabaseAdmin
      .from("AttendanceRecord")
      .select(
        "status, session:AttendanceSession!inner(semester:Semester!inner(number, academicYearId))",
      )
      .eq("studentId", student.id);

    if (activeSemester) {
      attendanceRecordsQuery = attendanceRecordsQuery.eq(
        "session.semester.academicYearId",
        activeSemester.academicYearId,
      );
    }

    let upcomingExamsQuery = supabaseAdmin
      .from("Exam")
      .select(
        "id, title, startAt, endAt, durationMinutes, status, subject:Subject(name, code)",
      )
      .in("status", ["PUBLISHED", "ONGOING"])
      .gt("endAt", nowIso)
      .order("startAt", { ascending: true })
      .limit(5);

    if (currentClassId) {
      upcomingExamsQuery = upcomingExamsQuery.contains("classRoomIds", [
        currentClassId,
      ]);
    }

    const [
      approvedPointsRes,
      recentPointsRes,
      attendanceRecordsRes,
      recentAttendanceRes,
      upcomingExamsRes,
      pointCategoriesData,
    ] = await Promise.all([
      approvedPointsQuery,
      supabaseAdmin
        .from("PointRecord")
        .select(
          "id, type, pointsSnapshot, status, occurredAt, notes, category:PointCategory(name, code)",
        )
        .eq("studentId", student.id)
        .order("occurredAt", { ascending: false })
        .limit(10),
      attendanceRecordsQuery,
      supabaseAdmin
        .from("AttendanceRecord")
        .select(
          "id, status, notes, createdAt, session:AttendanceSession(date, scope)",
        )
        .eq("studentId", student.id)
        .order("createdAt", { ascending: false })
        .limit(10),
      upcomingExamsQuery,
      getActivePointCategoriesCached(),
    ]);

    if (approvedPointsRes.error) throw approvedPointsRes.error;
    if (recentPointsRes.error) throw recentPointsRes.error;
    if (attendanceRecordsRes.error) throw attendanceRecordsRes.error;
    if (recentAttendanceRes.error) throw recentAttendanceRes.error;
    if (upcomingExamsRes.error) throw upcomingExamsRes.error;

    const approvedPoints = approvedPointsRes.data ?? [];
    const recentPoints = recentPointsRes.data ?? [];
    const attendanceRecords = attendanceRecordsRes.data ?? [];
    const recentAttendance = recentAttendanceRes.data ?? [];
    const upcomingExams = upcomingExamsRes.data ?? [];
    const pointCategories = pointCategoriesData;

    let achievementTotal = 0;
    let violationTotal = 0;
    for (const rec of approvedPoints) {
      if (rec.type === "ACHIEVEMENT") {
        achievementTotal += rec.pointsSnapshot;
      } else {
        violationTotal += rec.pointsSnapshot;
      }
    }

    const { netScore, guidanceTier } = computeNetScoreAndTier(
      achievementTotal,
      violationTotal,
    );

    const sem1 = emptyAttendanceStats();
    const sem2 = emptyAttendanceStats();
    for (const rec of attendanceRecords) {
      const sess = rec.session as unknown as {
        semester: { number: number };
      };
      const target = sess.semester.number === 2 ? sem2 : sem1;
      if (rec.status === "HADIR") target.hadir += 1;
      else if (rec.status === "IZIN") target.izin += 1;
      else if (rec.status === "SAKIT") target.sakit += 1;
      else if (rec.status === "ALPHA") target.alpha += 1;
    }

    const combinedActivities = [
      ...recentPoints.map((p) => {
        const cat = p.category as unknown as { name: string; code: string };
        return {
          id: `pt-${p.id}`,
          kind: p.type as "ACHIEVEMENT" | "VIOLATION",
          title: cat.name,
          subtitle: p.notes ?? `Kode ${cat.code}`,
          points: p.type === "ACHIEVEMENT" ? p.pointsSnapshot : -p.pointsSnapshot,
          status: p.status,
          timestamp: new Date(p.occurredAt).toISOString(),
        };
      }),
      ...recentAttendance.map((a) => {
        const sess = a.session as unknown as { date: string; scope: string };
        return {
          id: `att-${a.id}`,
          kind: "ATTENDANCE" as const,
          title: `Absensi ${sess.scope === "DAILY" ? "Harian" : "Mata Pelajaran"}: ${a.status}`,
          subtitle:
            a.notes ??
            `Tanggal ${new Date(sess.date).toISOString().slice(0, 10)}`,
          status: a.status,
          timestamp: new Date(a.createdAt).toISOString(),
        };
      }),
    ]
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, 15);

    return {
      roleScope: "SISWA",
      activeSemester: semesterSummary,
      student: {
        id: student.id,
        nis: student.nis,
        nisn: student.nisn,
        fullName: student.fullName,
        photoUrl: student.photoUrl,
        className: currentEnrollment?.classRoom.name ?? null,
        majorName: currentEnrollment?.classRoom.major.name ?? null,
      },
      epoin: {
        netScore,
        guidanceTier,
        achievementTotal,
        violationTotal,
        dailyTip: getDailyDisciplineTip(guidanceTier),
      },
      attendanceBySemester: {
        semester1: finalizeAttendanceStats(sem1),
        semester2: finalizeAttendanceStats(sem2),
      },
      upcomingExams: upcomingExams.map((e) => {
        const subj = e.subject as unknown as { name: string; code: string };
        return {
          id: e.id,
          title: e.title,
          subjectName: subj.name,
          subjectCode: subj.code,
          startAt: new Date(e.startAt).toISOString(),
          endAt: new Date(e.endAt).toISOString(),
          durationMinutes: e.durationMinutes,
          status: e.status,
        };
      }),
      recentActivities: combinedActivities,
      pointCategories: {
        achievements: pointCategories.filter((c) => c.type === "ACHIEVEMENT"),
        violations: pointCategories.filter((c) => c.type === "VIOLATION"),
      },
      announcements: formattedAnnouncements,
    };
  }

  // Staff & Admin dashboard
  const todayStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const sevenDaysAgo = new Date(todayStart);
  sevenDaysAgo.setUTCDate(sevenDaysAgo.getUTCDate() - 6);

  const [
    activeStudentsRes,
    pendingCountRes,
    activeCbtExamsRes,
    recent7DaysAttendanceRes,
    pendingEpoinListRes,
    recentAuditLogsRes,
    guruTeacherRes,
  ] = await Promise.all([
    supabaseAdmin
      .from("Student")
      .select("*", { count: "exact", head: true })
      .eq("status", "ACTIVE")
      .is("deletedAt", null),
    supabaseAdmin
      .from("PointRecord")
      .select("*", { count: "exact", head: true })
      .eq("status", "PENDING"),
    supabaseAdmin
      .from("Exam")
      .select("*", { count: "exact", head: true })
      .in("status", ["PUBLISHED", "ONGOING"])
      .gt("endAt", nowIso),
    supabaseAdmin
      .from("AttendanceRecord")
      .select(
        "status, student:Student(fullName), session:AttendanceSession!inner(date, classRoomId, classRoom:ClassRoom(id, name))",
      )
      .gte("session.date", sevenDaysAgo.toISOString()),
    supabaseAdmin
      .from("PointRecord")
      .select(
        "id, type, pointsSnapshot, occurredAt, student:Student(nis, fullName), category:PointCategory(name), recordedByUser:User!PointRecord_recordedByUserId_fkey(username)",
      )
      .eq("status", "PENDING")
      .order("createdAt", { ascending: false })
      .limit(8),
    (() => {
      let auditQ = supabaseAdmin
        .from("AuditLog")
        .select(
          "id, actorRole, module, action, entityType, createdAt, actorUser:User(username, roleCode, teacherStaff:TeacherStaff(fullName), student:Student(fullName))",
        );
      if (auth.roleCode !== "ADMIN") {
        auditQ = auditQ.eq("actorUserId", auth.userId);
      }
      return auditQ.order("createdAt", { ascending: false }).limit(10);
    })(),
    auth.roleCode === "GURU"
      ? supabaseAdmin
          .from("TeacherStaff")
          .select("id, fullName")
          .eq("userId", auth.userId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (activeStudentsRes.error) throw activeStudentsRes.error;
  if (pendingCountRes.error) throw pendingCountRes.error;
  if (activeCbtExamsRes.error) throw activeCbtExamsRes.error;
  if (recent7DaysAttendanceRes.error) throw recent7DaysAttendanceRes.error;
  if (pendingEpoinListRes.error) throw pendingEpoinListRes.error;
  if (recentAuditLogsRes.error) throw recentAuditLogsRes.error;
  if (guruTeacherRes.error) throw guruTeacherRes.error;

  const activeStudents = activeStudentsRes.count ?? 0;
  const pendingCount = pendingCountRes.count ?? 0;
  const activeCbtExams = activeCbtExamsRes.count ?? 0;
  const recent7DaysAttendance = recent7DaysAttendanceRes.data ?? [];
  const pendingEpoinList = pendingEpoinListRes.data ?? [];
  const recentAuditLogs = recentAuditLogsRes.data ?? [];

  // Build 7-day attendance buckets
  const dayBuckets = new Map<
    string,
    { date: string; label: string; hadir: number; izin: number; sakit: number; alpha: number }
  >();
  for (let i = 0; i < 7; i++) {
    const d = new Date(sevenDaysAgo);
    d.setUTCDate(sevenDaysAgo.getUTCDate() + i);
    const key = toLocalDateKey(d);
    dayBuckets.set(key, {
      date: key,
      label: DAY_LABELS[d.getUTCDay()] ?? key,
      hadir: 0,
      izin: 0,
      sakit: 0,
      alpha: 0,
    });
  }

  for (const rec of recent7DaysAttendance) {
    const sess = rec.session as unknown as { date: string };
    const key = toLocalDateKey(new Date(sess.date));
    const bucket = dayBuckets.get(key);
    if (!bucket) continue;
    if (rec.status === "HADIR") bucket.hadir += 1;
    else if (rec.status === "IZIN") bucket.izin += 1;
    else if (rec.status === "SAKIT") bucket.sakit += 1;
    else if (rec.status === "ALPHA") bucket.alpha += 1;
  }

  const todayKey = toLocalDateKey(todayStart);
  const todayBucket = dayBuckets.get(todayKey);
  const todayPresentCount = todayBucket?.hadir ?? 0;
  const todayTotalCount = todayBucket
    ? todayBucket.hadir + todayBucket.izin + todayBucket.sakit + todayBucket.alpha
    : 0;
  const todayAttendanceRate =
    todayTotalCount > 0
      ? Math.round((todayPresentCount / todayTotalCount) * 1000) / 10
      : 0;

  const absenceDetail = buildAbsenceDetail(
    recent7DaysAttendance as unknown as AbsenceRecordInput[],
  );

  let guruScope: GuruScopeSummary | null = null;
  if (auth.roleCode === "GURU") {
    const teacher = guruTeacherRes.data;

    if (teacher) {
      let assignQuery = supabaseAdmin
        .from("TeachingAssignment")
        .select(
          "id, subject:Subject(id, code, name), classRoom:ClassRoom(id, name, gradeLevel), schedules:TeachingSchedule(id, dayOfWeek, startTime, endTime, roomLabel)",
        )
        .eq("teacherId", teacher.id);

      if (semesterSummary?.id) {
        assignQuery = assignQuery.eq("semesterId", semesterSummary.id);
      }

      const [assignRes, homeroomRes, journalsRes, examsRes] = await Promise.all([
        assignQuery,
        supabaseAdmin
          .from("ClassRoom")
          .select("id, name, gradeLevel")
          .eq("homeroomTeacherId", teacher.id)
          .limit(1)
          .maybeSingle(),
        supabaseAdmin
          .from("TeachingJournal")
          .select("id, teachingAssignment:TeachingAssignment!inner(teacherId)", {
            count: "exact",
            head: true,
          })
          .eq("teachingAssignment.teacherId", teacher.id),
        supabaseAdmin
          .from("Exam")
          .select("id", { count: "exact", head: true })
          .eq("createdByTeacherId", teacher.id),
      ]);

      if (assignRes.error) throw assignRes.error;
      if (homeroomRes.error) throw homeroomRes.error;
      if (journalsRes.error) throw journalsRes.error;
      if (examsRes.error) throw examsRes.error;

      const subjectMap = new Map<string, { id: string; code: string; name: string }>();
      const classMap = new Map<
        string,
        { id: string; name: string; gradeLevel: number }
      >();
      const teachingAssignments: NonNullable<GuruScopeSummary["teachingAssignments"]> = [];
      const weeklySchedule: GuruWeeklyScheduleItem[] = [];
      const todayIsoDayOfWeek = getWibIsoDayOfWeek();

      for (const row of assignRes.data ?? []) {
        const subj = row.subject as unknown as
          | { id: string; code: string; name: string }
          | null;
        if (subj && !subjectMap.has(subj.id)) {
          subjectMap.set(subj.id, subj);
        }
        const cls = row.classRoom as unknown as
          | { id: string; name: string; gradeLevel: number }
          | null;
        if (cls && !classMap.has(cls.id)) {
          classMap.set(cls.id, cls);
        }

        if (subj && cls) {
          teachingAssignments.push({
            assignmentId: row.id,
            subjectId: subj.id,
            subjectCode: subj.code,
            subjectName: subj.name,
            classRoomId: cls.id,
            className: cls.name,
          });

          const rawSchedules = (
            (row as unknown as {
              schedules?: Array<{
                dayOfWeek: number;
                startTime: string;
                endTime: string;
                roomLabel: string | null;
              }>;
            }).schedules ?? []
          );
          for (const sched of rawSchedules) {
            weeklySchedule.push({
              assignmentId: row.id,
              subjectId: subj.id,
              subjectCode: subj.code,
              subjectName: subj.name,
              classRoomId: cls.id,
              className: cls.name,
              gradeLevel: cls.gradeLevel,
              dayOfWeek: sched.dayOfWeek,
              dayName: ISO_DAY_NAMES[sched.dayOfWeek] ?? `Hari ${sched.dayOfWeek}`,
              startTime: sched.startTime,
              endTime: sched.endTime,
              roomLabel: sched.roomLabel,
              isToday: sched.dayOfWeek === todayIsoDayOfWeek,
            });
          }
        }
      }

      weeklySchedule.sort(
        (a, b) =>
          a.dayOfWeek - b.dayOfWeek ||
          a.startTime.localeCompare(b.startTime) ||
          a.className.localeCompare(b.className),
      );
      teachingAssignments.sort(
        (a, b) =>
          a.subjectName.localeCompare(b.subjectName) ||
          a.className.localeCompare(b.className),
      );

      if (homeroomRes.data && !classMap.has(homeroomRes.data.id)) {
        classMap.set(homeroomRes.data.id, {
          id: homeroomRes.data.id,
          name: homeroomRes.data.name,
          gradeLevel: homeroomRes.data.gradeLevel,
        });
      }

      guruScope = {
        teacherId: teacher.id,
        teacherName: teacher.fullName,
        homeroomClassName: homeroomRes.data?.name ?? null,
        assignedSubjects: Array.from(subjectMap.values()).sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
        assignedClasses: Array.from(classMap.values()).sort((a, b) =>
          a.name.localeCompare(b.name),
        ),
        teachingAssignments,
        weeklySchedule,
        todayIsoDayOfWeek,
        myJournalsCount: journalsRes.count ?? 0,
        myExamsCount: examsRes.count ?? 0,
      };
    }
  }

  return {
    roleScope: "STAFF",
    roleCode: auth.roleCode,
    activeSemester: semesterSummary,
    kpis: {
      activeStudents,
      todayAttendanceRate,
      todayPresentCount,
      todayTotalCount,
      pendingEpoinApprovals: pendingCount,
      activeCbtExams,
    },
    absenceDetail,
    ...(guruScope ? { guruScope } : {}),
    attendanceOverview: Array.from(dayBuckets.values()),
    pendingEpoinApprovals: pendingEpoinList.map((p) => {
      const stu = p.student as unknown as { nis: string; fullName: string };
      const cat = p.category as unknown as { name: string };
      const recBy = p.recordedByUser as unknown as { username: string };
      return {
        id: p.id,
        studentName: stu.fullName,
        studentNis: stu.nis,
        categoryName: cat.name,
        type: p.type as PointType,
        points: p.pointsSnapshot,
        occurredAt: new Date(p.occurredAt).toISOString(),
        recordedBy: recBy.username,
      };
    }),
    recentActivities: recentAuditLogs.map((log) => {
      const actorUser = log.actorUser as unknown as {
        username: string;
        roleCode?: string;
        teacherStaff?: { fullName: string } | Array<{ fullName: string }> | null;
        student?: { fullName: string } | Array<{ fullName: string }> | null;
      } | null;
      const teacherStaff = actorUser?.teacherStaff
        ? Array.isArray(actorUser.teacherStaff)
          ? (actorUser.teacherStaff[0] ?? null)
          : actorUser.teacherStaff
        : null;
      const student = actorUser?.student
        ? Array.isArray(actorUser.student)
          ? (actorUser.student[0] ?? null)
          : actorUser.student
        : null;
      const role = actorUser?.roleCode ?? log.actorRole;
      const actorName =
        teacherStaff?.fullName ??
        student?.fullName ??
        (role === "ADMIN" ? "Administrator" : log.actorRole);

      return {
        id: log.id,
        module: log.module,
        action: log.action,
        description: `${log.action} pada ${log.entityType} (${log.module})`,
        actor: actorName,
        actorName,
        actorRole: log.actorRole,
        timestamp: new Date(log.createdAt).toISOString(),
      };
    }),
    announcements: formattedAnnouncements,
  };
}
