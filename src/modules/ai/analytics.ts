import type { AttendanceStatus } from "@/lib/enums";

export const ANOMALY_VERIFICATION_NOTE =
  "Memerlukan verifikasi manusia (bukan klasifikasi pelanggaran otomatis)" as const;

export interface AttendanceStatRecordInput {
  status: AttendanceStatus | string;
}

export interface AttendanceStatsResult {
  total_records: number;
  present_count: number;
  absent_count: number;
  late_count: number;
  excused_count: number;
  sick_count: number;
  attendance_percentage: number;
  formula: string;
}

export function calculateAttendanceStats(
  records: readonly AttendanceStatRecordInput[],
  lateCount = 0,
): AttendanceStatsResult {
  let presentCount = 0;
  let absentCount = 0;
  let excusedCount = 0;
  let sickCount = 0;

  for (const record of records) {
    switch (record.status) {
      case "HADIR":
        presentCount += 1;
        break;
      case "ALPHA":
        absentCount += 1;
        break;
      case "IZIN":
        excusedCount += 1;
        break;
      case "SAKIT":
        sickCount += 1;
        break;
      default:
        break;
    }
  }

  const totalRecords =
    presentCount + absentCount + excusedCount + sickCount;
  const safeLateCount =
    Number.isFinite(lateCount) && lateCount > 0 ? Math.floor(lateCount) : 0;
  const attendancePercentage =
    totalRecords > 0
      ? Math.round((presentCount / totalRecords) * 1000) / 10
      : 0;

  return {
    total_records: totalRecords,
    present_count: presentCount,
    absent_count: absentCount,
    late_count: safeLateCount,
    excused_count: excusedCount,
    sick_count: sickCount,
    attendance_percentage: attendancePercentage,
    formula:
      "attendance_percentage = total_records > 0 ? round((present_count / total_records) * 100, 1) : 0; late_count berasal dari PointRecord PEL-01 (APPROVED)",
  };
}

export interface AnomalyClassInput {
  id: string;
  name: string;
}

export interface AnomalySessionInput {
  id: string;
  classRoomId: string;
  scope: string;
  date: string;
}

export interface AnomalyRecordInput {
  sessionId: string;
  studentId: string;
  status: AttendanceStatus | string;
  studentName?: string | null;
}

export interface DetectAttendanceAnomaliesInput {
  classes: readonly AnomalyClassInput[];
  enrollmentsByClass: Record<string, number> | ReadonlyMap<string, number>;
  sessions: readonly AnomalySessionInput[];
  records: readonly AnomalyRecordInput[];
  startDate: string;
  endDate: string;
}

export type AttendanceAnomalyType =
  | "MISSING_DAILY_SESSION"
  | "INCOMPLETE_SESSION"
  | "DUPLICATE_DAILY_SESSION"
  | "CONFLICTING_SAME_DAY_RECORD";

export type AttendanceAnomalySeverity = "LOW" | "MEDIUM" | "HIGH";

export interface AttendanceAnomaly {
  type: AttendanceAnomalyType;
  severity: AttendanceAnomalySeverity;
  classRoomId: string;
  className: string;
  date: string;
  dayName: string;
  detail: string;
  verificationNote: typeof ANOMALY_VERIFICATION_NOTE;
}

const INDONESIAN_DAYS = [
  "Minggu",
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
] as const;

export function getIndonesianDayName(dateStr: string): string {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return "";
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return INDONESIAN_DAYS[day] ?? "";
}

export function normalizeIsoDate(value: string): string {
  return value.trim().slice(0, 10);
}

export function isWeekendIsoDate(dateStr: string): boolean {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return false;
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 || day === 6;
}

export function enumerateWeekdays(startDate: string, endDate: string): string[] {
  if (!startDate || !endDate || startDate > endDate) {
    return [];
  }

  const [sy, sm, sd] = startDate.split("-").map(Number);
  const [ey, em, ed] = endDate.split("-").map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) {
    return [];
  }

  const cursor = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));
  const weekdays: string[] = [];

  while (cursor <= end) {
    const day = cursor.getUTCDay();
    if (day >= 1 && day <= 5) {
      weekdays.push(cursor.toISOString().slice(0, 10));
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return weekdays;
}

function getEnrolledCount(
  enrollmentsByClass: Record<string, number> | ReadonlyMap<string, number>,
  classRoomId: string,
): number {
  if (enrollmentsByClass instanceof Map) {
    return enrollmentsByClass.get(classRoomId) ?? 0;
  }
  const mapObj = enrollmentsByClass as Record<string, number>;
  return mapObj[classRoomId] ?? 0;
}

export function detectAttendanceAnomalies(
  input: DetectAttendanceAnomaliesInput,
): AttendanceAnomaly[] {
  const anomalies: AttendanceAnomaly[] = [];
  const classNameById = new Map<string, string>();
  for (const cls of input.classes) {
    classNameById.set(cls.id, cls.name);
  }

  const sessionsInRange = input.sessions
    .map((s) => ({
      ...s,
      normalizedDate: normalizeIsoDate(s.date),
    }))
    .filter(
      (s) =>
        s.normalizedDate >= input.startDate &&
        s.normalizedDate <= input.endDate &&
        !(s.scope === "DAILY" && isWeekendIsoDate(s.normalizedDate)),
    );

  const sessionMap = new Map<
    string,
    { id: string; classRoomId: string; scope: string; date: string }
  >();
  const dailySessionsByClassDate = new Map<
    string,
    Array<{ id: string; classRoomId: string; date: string }>
  >();

  for (const sess of sessionsInRange) {
    sessionMap.set(sess.id, {
      id: sess.id,
      classRoomId: sess.classRoomId,
      scope: sess.scope,
      date: sess.normalizedDate,
    });

    if (sess.scope === "DAILY") {
      const key = `${sess.classRoomId}::${sess.normalizedDate}`;
      const list = dailySessionsByClassDate.get(key) ?? [];
      list.push({
        id: sess.id,
        classRoomId: sess.classRoomId,
        date: sess.normalizedDate,
      });
      dailySessionsByClassDate.set(key, list);
    }
  }

  // 1. Missing DAILY attendance sessions on weekdays (Mon-Fri) per active class
  const weekdays = enumerateWeekdays(input.startDate, input.endDate);
  for (const cls of input.classes) {
    const enrolledCount = getEnrolledCount(input.enrollmentsByClass, cls.id);
    if (enrolledCount <= 0) {
      continue;
    }
    for (const dateStr of weekdays) {
      const key = `${cls.id}::${dateStr}`;
      const existingDaily = dailySessionsByClassDate.get(key);
      if (!existingDaily || existingDaily.length === 0) {
        const dayName = getIndonesianDayName(dateStr);
        anomalies.push({
          type: "MISSING_DAILY_SESSION",
          severity: "MEDIUM",
          classRoomId: cls.id,
          className: cls.name,
          date: dateStr,
          dayName,
          detail: `Tidak ditemukan sesi absensi DAILY untuk kelas ${cls.name} pada hari kerja ${dayName ? `${dayName}, ` : ""}${dateStr} (${enrolledCount} siswa aktif terdaftar).`,
          verificationNote: ANOMALY_VERIFICATION_NOTE,
        });
      }
    }
  }

  // Group records by sessionId and by (studentId, date)
  const recordedStudentsBySession = new Map<string, Set<string>>();
  const studentDayRecords = new Map<
    string,
    {
      studentId: string;
      studentName: string | null;
      classRoomId: string;
      date: string;
      statuses: Set<string>;
    }
  >();

  for (const rec of input.records) {
    const sess = sessionMap.get(rec.sessionId);
    if (!sess) {
      continue;
    }

    let sessStudents = recordedStudentsBySession.get(rec.sessionId);
    if (!sessStudents) {
      sessStudents = new Set<string>();
      recordedStudentsBySession.set(rec.sessionId, sessStudents);
    }
    sessStudents.add(rec.studentId);

    const studentDayKey = `${rec.studentId}::${sess.date}`;
    let entry = studentDayRecords.get(studentDayKey);
    if (!entry) {
      entry = {
        studentId: rec.studentId,
        studentName: rec.studentName ?? null,
        classRoomId: sess.classRoomId,
        date: sess.date,
        statuses: new Set<string>(),
      };
      studentDayRecords.set(studentDayKey, entry);
    } else if (!entry.studentName && rec.studentName) {
      entry.studentName = rec.studentName;
    }
    entry.statuses.add(String(rec.status));
  }

  // 2. Incomplete attendance sessions (recordedCount < enrolledCount)
  for (const sess of sessionsInRange) {
    const enrolledCount = getEnrolledCount(
      input.enrollmentsByClass,
      sess.classRoomId,
    );
    if (enrolledCount <= 0) {
      continue;
    }
    const recordedCount = recordedStudentsBySession.get(sess.id)?.size ?? 0;
    if (recordedCount < enrolledCount) {
      const className = classNameById.get(sess.classRoomId) ?? sess.classRoomId;
      const dayName = getIndonesianDayName(sess.normalizedDate);
      anomalies.push({
        type: "INCOMPLETE_SESSION",
        severity: recordedCount === 0 ? "HIGH" : "MEDIUM",
        classRoomId: sess.classRoomId,
        className,
        date: sess.normalizedDate,
        dayName,
        detail: `Sesi absensi ${sess.scope} kelas ${className} pada ${dayName ? `${dayName}, ` : ""}${sess.normalizedDate} hanya mencatat ${recordedCount} dari ${enrolledCount} siswa terdaftar.`,
        verificationNote: ANOMALY_VERIFICATION_NOTE,
      });
    }
  }

  // 3. Duplicate DAILY sessions for the same classRoomId + date
  for (const group of dailySessionsByClassDate.values()) {
    if (group.length > 1) {
      const first = group[0]!;
      const className =
        classNameById.get(first.classRoomId) ?? first.classRoomId;
      const dayName = getIndonesianDayName(first.date);
      anomalies.push({
        type: "DUPLICATE_DAILY_SESSION",
        severity: "HIGH",
        classRoomId: first.classRoomId,
        className,
        date: first.date,
        dayName,
        detail: `Ditemukan ${group.length} sesi absensi DAILY duplikat untuk kelas ${className} pada ${dayName ? `${dayName}, ` : ""}${first.date}.`,
        verificationNote: ANOMALY_VERIFICATION_NOTE,
      });
    }
  }

  // 4. Conflicting same-day records for the same student
  for (const entry of studentDayRecords.values()) {
    if (entry.statuses.size > 1) {
      const statuses = Array.from(entry.statuses).sort();
      const className =
        classNameById.get(entry.classRoomId) ?? entry.classRoomId;
      const studentLabel = entry.studentName
        ? `${entry.studentName} (${entry.studentId})`
        : entry.studentId;
      const hasMajorConflict =
        entry.statuses.has("HADIR") &&
        (entry.statuses.has("ALPHA") ||
          entry.statuses.has("IZIN") ||
          entry.statuses.has("SAKIT"));

      const dayName = getIndonesianDayName(entry.date);
      anomalies.push({
        type: "CONFLICTING_SAME_DAY_RECORD",
        severity: hasMajorConflict || entry.statuses.has("ALPHA") ? "HIGH" : "MEDIUM",
        classRoomId: entry.classRoomId,
        className,
        date: entry.date,
        dayName,
        detail: `Siswa ${studentLabel} memiliki status kehadiran berbeda pada ${dayName ? `${dayName}, ` : ""}${entry.date}: ${statuses.join(" vs ")}.`,
        verificationNote: ANOMALY_VERIFICATION_NOTE,
      });
    }
  }

  return anomalies.sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    const classCmp = a.className.localeCompare(b.className);
    if (classCmp !== 0) return classCmp;
    return a.type.localeCompare(b.type);
  });
}
