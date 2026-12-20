import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import { supabaseAdmin } from "@/lib/db";
import type { AttendanceSessionListQuery } from "@/lib/validators/attendance";
import type { EjournalListQuery } from "@/lib/validators/ejournal";
import type { StudentListQuery } from "@/lib/validators/student";
import type { TeacherListQuery } from "@/lib/validators/teacher";
import { listSessions } from "@/modules/attendance/attendance.service";
import { getArchiveByStudentId } from "@/modules/buku-induk/buku-induk.service";
import { getExamResults } from "@/modules/cbt/cbt.service";
import { getClassById } from "@/modules/classes/class.service";
import { listJournals } from "@/modules/ejournal/ejournal.service";
import { computeNetScoreAndTier } from "@/modules/dashboard/dashboard.service";
import { getStudentById, listStudents } from "@/modules/students/student.service";
import { listTeachers } from "@/modules/teachers/teacher.service";
import {
  formatPdfDateId,
  renderStructuredPdfBuffer,
} from "@/lib/pdf/report-document";

export interface GeneratedPdf {
  buffer: Buffer;
  filename: string;
}

export async function generateStudentProfilePdf(
  auth: AuthenticatedContext,
  studentId: string,
): Promise<GeneratedPdf> {
  const student = await getStudentById(auth, studentId);

  const [pointRes, attRes] = await Promise.all([
    supabaseAdmin
      .from("PointRecord")
      .select("type, pointsSnapshot, status")
      .eq("studentId", studentId)
      .eq("status", "APPROVED"),
    supabaseAdmin
      .from("AttendanceRecord")
      .select("status")
      .eq("studentId", studentId),
  ]);

  let achievementPts = 0;
  let violationPts = 0;
  for (const p of (pointRes.data ?? []) as Array<{
    type: string;
    pointsSnapshot: number;
  }>) {
    if (p.type === "ACHIEVEMENT") achievementPts += Number(p.pointsSnapshot ?? 0);
    else if (p.type === "VIOLATION") violationPts += Number(p.pointsSnapshot ?? 0);
  }
  const { netScore, guidanceTier } = computeNetScoreAndTier(
    achievementPts,
    violationPts,
  );

  const attCounts = { HADIR: 0, IZIN: 0, SAKIT: 0, ALPHA: 0 };
  for (const a of (attRes.data ?? []) as Array<{ status: keyof typeof attCounts }>) {
    if (a.status in attCounts) attCounts[a.status] += 1;
  }

  const enrollments = (
    student.enrollments as Array<{
      isActive?: boolean;
      classRoom?: { name?: string; major?: { code?: string; name?: string } };
      academicYear?: { name?: string };
    }>
  ) ?? [];
  const activeEnrollment = enrollments.find((e) => e.isActive) ?? enrollments[0];
  const guardians =
    (student.guardians as Array<{
      relation: string;
      fullName: string;
      phone?: string | null;
      occupation?: string | null;
    }>) ?? [];

  const birthLabel =
    student.birthPlace || student.birthDate
      ? `${student.birthPlace ?? "-"}, ${formatPdfDateId(student.birthDate)}`
      : "-";

  const buffer = await renderStructuredPdfBuffer({
    title: "BIODATA & PROFIL PESERTA DIDIK",
    subtitle: `Dokumen profil akademik dan kedisiplinan siswa (${student.fullName})`,
    printedBy: auth.username,
    includeSignature: true,
    metadata: [
      { label: "Nama Lengkap", value: student.fullName },
      { label: "NIS / NISN", value: `${student.nis} / ${student.nisn ?? "-"}` },
      {
        label: "Kelas Aktif",
        value: activeEnrollment?.classRoom?.name ?? "Belum terdaftar kelas",
      },
      {
        label: "Jurusan",
        value: activeEnrollment?.classRoom?.major?.name ?? "-",
      },
      {
        label: "Jenis Kelamin",
        value:
          student.gender === "L" || student.gender === "MALE"
            ? "Laki-laki"
            : student.gender === "P" || student.gender === "FEMALE"
              ? "Perempuan"
              : student.gender,
      },
      { label: "Tempat, Tanggal Lahir", value: birthLabel },
      { label: "Tahun Masuk / Status", value: `${student.entryYear} / ${student.status}` },
      { label: "Telepon / Alamat", value: `${student.phone ?? "-"} / ${student.address ?? "-"}` },
    ],
    stats: [
      {
        label: "Skor E-Poin Net",
        value: `${netScore > 0 ? `+${netScore}` : netScore} (${guidanceTier})`,
      },
      { label: "Poin Prestasi", value: `+${achievementPts}`, tone: "success" },
      { label: "Poin Pelanggaran", value: `-${violationPts}`, tone: "danger" },
      {
        label: "Kehadiran (H / I / S / A)",
        value: `${attCounts.HADIR} / ${attCounts.IZIN} / ${attCounts.SAKIT} / ${attCounts.ALPHA}`,
      },
    ],
    sections: [
      {
        title: "Data Orang Tua / Wali Murid",
        emptyMessage: "Belum ada data wali yang tercatat.",
        columns: [
          { key: "relation", label: "Hubungan", widthPercent: 20 },
          { key: "fullName", label: "Nama Lengkap", widthPercent: 35 },
          { key: "phone", label: "Telepon", widthPercent: 22 },
          { key: "occupation", label: "Pekerjaan", widthPercent: 23 },
        ],
        rows: guardians.map((g) => ({
          relation: g.relation,
          fullName: g.fullName,
          phone: g.phone ?? "-",
          occupation: g.occupation ?? "-",
        })),
      },
      {
        title: "Riwayat Penempatan Kelas",
        emptyMessage: "Belum ada riwayat penempatan kelas.",
        columns: [
          { key: "academicYear", label: "Tahun Ajaran", widthPercent: 30 },
          { key: "className", label: "Kelas", widthPercent: 25 },
          { key: "major", label: "Program Keahlian", widthPercent: 30 },
          { key: "status", label: "Status", widthPercent: 15, align: "center" },
        ],
        rows: enrollments.map((e) => ({
          academicYear: e.academicYear?.name ?? "-",
          className: e.classRoom?.name ?? "-",
          major: e.classRoom?.major?.name ?? e.classRoom?.major?.code ?? "-",
          status: e.isActive ? "Aktif" : "Riwayat",
        })),
      },
    ],
  });

  return {
    buffer,
    filename: `profil-siswa-${student.nis}.pdf`,
  };
}

export async function generateStudentDirectoryPdf(
  auth: AuthenticatedContext,
  query: StudentListQuery,
): Promise<GeneratedPdf> {
  const result = await listStudents(auth, {
    ...query,
    page: 1,
    limit: 200,
  });

  const buffer = await renderStructuredPdfBuffer({
    title: "REKAPITULASI DATA PESERTA DIDIK",
    subtitle: "Daftar peserta didik sesuai hak akses dan filter aktif",
    printedBy: auth.username,
    orientation: "landscape",
    stats: [
      { label: "Total Siswa Tercetak", value: result.items.length },
      { label: "Total Sesuai Filter", value: result.meta.total },
      {
        label: "Siswa Aktif",
        value: result.items.filter((s) => s.status === "ACTIVE").length,
        tone: "success",
      },
    ],
    sections: [
      {
        title: "Daftar Peserta Didik",
        emptyMessage: "Tidak ada data siswa yang sesuai dengan filter.",
        columns: [
          { key: "no", label: "No", widthPercent: 5, align: "center" },
          { key: "nis", label: "NIS", widthPercent: 12 },
          { key: "nisn", label: "NISN", widthPercent: 13 },
          { key: "fullName", label: "Nama Lengkap", widthPercent: 26 },
          { key: "gender", label: "JK", widthPercent: 6, align: "center" },
          { key: "className", label: "Kelas", widthPercent: 14 },
          { key: "guardian", label: "Wali Murid", widthPercent: 14 },
          { key: "status", label: "Status", widthPercent: 10, align: "center" },
        ],
        rows: result.items.map((s, idx) => {
          const enrollments = (s.enrollments ?? []) as Array<{
            classRoom?: { name?: string };
          }>;
          const guardians = (s.guardians ?? []) as Array<{
            fullName?: string;
          }>;
          return {
            no: idx + 1,
            nis: s.nis,
            nisn: s.nisn ?? "-",
            fullName: s.fullName,
            gender: s.gender,
            className: enrollments[0]?.classRoom?.name ?? "-",
            guardian: guardians[0]?.fullName ?? "-",
            status: s.status,
          };
        }),
      },
    ],
  });

  return {
    buffer,
    filename: `rekap-data-siswa-${new Date().toISOString().slice(0, 10)}.pdf`,
  };
}

export async function generateTeachersPdf(
  auth: AuthenticatedContext,
  query: TeacherListQuery,
): Promise<GeneratedPdf> {
  const result = await listTeachers(auth, {
    ...query,
    page: 1,
    limit: 200,
  });

  const buffer = await renderStructuredPdfBuffer({
    title: "REKAP DATA PENDIDIK & TENAGA KEPENDIDIKAN",
    subtitle: "Daftar pendidik, staf, wali kelas, dan penugasan mata pelajaran",
    printedBy: auth.username,
    orientation: "landscape",
    stats: [
      { label: "Total Tercetak", value: result.items.length },
      {
        label: "Status Aktif",
        value: result.items.filter((t) => t.isActive).length,
        tone: "success",
      },
    ],
    sections: [
      {
        title: "Daftar Pendidik & Staf",
        emptyMessage: "Tidak ada data pendidik atau staf.",
        columns: [
          { key: "no", label: "No", widthPercent: 5, align: "center" },
          { key: "nip", label: "NIP / NUPTK", widthPercent: 17 },
          { key: "fullName", label: "Nama Lengkap", widthPercent: 24 },
          { key: "staffType", label: "Jabatan / Jenis", widthPercent: 14 },
          { key: "homeroom", label: "Wali Kelas", widthPercent: 14 },
          { key: "assignments", label: "Pengampu Mapel", widthPercent: 18 },
          { key: "status", label: "Status", widthPercent: 8, align: "center" },
        ],
        rows: result.items.map((t, idx) => {
          const homerooms = (t.homeroomClasses ?? []) as Array<{ name: string }>;
          const assignments = (t.teachingAssignments ?? []) as Array<{
            subject?: { name?: string };
            classRoom?: { name?: string };
          }>;
          return {
            no: idx + 1,
            nip: t.nip ?? t.nuptk ?? "-",
            fullName: t.fullName,
            staffType: t.staffType,
            homeroom: homerooms.map((h) => h.name).join(", ") || "-",
            assignments:
              assignments
                .slice(0, 4)
                .map(
                  (a) =>
                    `${a.subject?.name ?? "-"} (${a.classRoom?.name ?? "-"})`,
                )
                .join(", ") || "-",
            status: t.isActive ? "Aktif" : "Nonaktif",
          };
        }),
      },
    ],
  });

  return {
    buffer,
    filename: `rekap-pendidik-${new Date().toISOString().slice(0, 10)}.pdf`,
  };
}

export async function generateClassRosterPdf(
  auth: AuthenticatedContext,
  classId: string,
): Promise<GeneratedPdf> {
  const cls = await getClassById(auth, classId);
  const majorObj = Array.isArray(cls.major) ? cls.major[0] : cls.major;
  const academicYearObj = Array.isArray(cls.academicYear)
    ? cls.academicYear[0]
    : cls.academicYear;
  const homeroomObj = Array.isArray(cls.homeroomTeacher)
    ? cls.homeroomTeacher[0]
    : cls.homeroomTeacher;

  const buffer = await renderStructuredPdfBuffer({
    title: `DAFTAR ANGGOTA KELAS ${cls.name}`,
    subtitle: "Dokumen resmi peserta didik dan wali kelas rombongan belajar",
    printedBy: auth.username,
    includeSignature: true,
    metadata: [
      { label: "Nama Kelas", value: cls.name },
      { label: "Tingkat", value: `Kelas ${cls.gradeLevel}` },
      {
        label: "Jurusan / Program",
        value: majorObj ? `${majorObj.code} — ${majorObj.name}` : "-",
      },
      { label: "Tahun Ajaran", value: academicYearObj?.name ?? "-" },
      {
        label: "Wali Kelas",
        value: homeroomObj
          ? `${homeroomObj.fullName}${homeroomObj.nip ? ` (NIP: ${homeroomObj.nip})` : ""}`
          : "Belum ditetapkan",
      },
      { label: "Jumlah Siswa Aktif", value: `${cls.studentCount} siswa` },
    ],
    sections: [
      {
        title: "Daftar Peserta Didik",
        emptyMessage: "Belum ada siswa terdaftar di kelas ini.",
        columns: [
          { key: "no", label: "No", widthPercent: 7, align: "center" },
          { key: "nis", label: "NIS", widthPercent: 18 },
          { key: "nisn", label: "NISN", widthPercent: 18 },
          { key: "fullName", label: "Nama Lengkap", widthPercent: 37 },
          { key: "gender", label: "JK", widthPercent: 8, align: "center" },
          { key: "status", label: "Status", widthPercent: 12, align: "center" },
        ],
        rows: cls.students.map((st, idx) => ({
          no: idx + 1,
          nis: st.nis,
          nisn: st.nisn ?? "-",
          fullName: st.fullName,
          gender: st.gender,
          status: st.status,
        })),
      },
    ],
  });

  const safeClass = cls.name.toLowerCase().replace(/\s+/g, "-");
  return {
    buffer,
    filename: `daftar-kelas-${safeClass}.pdf`,
  };
}

export async function generateAttendancePdf(
  auth: AuthenticatedContext,
  query: AttendanceSessionListQuery,
): Promise<GeneratedPdf> {
  const result = await listSessions(auth, {
    ...query,
    page: 1,
    limit: 120,
  });

  let totalPresent = 0;
  let totalIzin = 0;
  let totalSakit = 0;
  let totalAlpha = 0;

  const sessionRows: Array<Record<string, string | number>> = [];
  const absentRows: Array<Record<string, string | number>> = [];

  for (const s of result.items as Array<{
    date: string;
    scope: string;
    classRoom?: { name?: string } | Array<{ name?: string }> | null;
    teachingAssignment?: {
      subject?: { name?: string } | Array<{ name?: string }> | null;
      teacher?: { fullName?: string } | Array<{ fullName?: string }> | null;
    } | null;
    records?: Array<{
      status: string;
      notes?: string | null;
      student?: { nis?: string; fullName?: string } | null;
    }>;
  }>) {
    const cls = Array.isArray(s.classRoom) ? s.classRoom[0] : s.classRoom;
    const subj = Array.isArray(s.teachingAssignment?.subject)
      ? s.teachingAssignment?.subject[0]
      : s.teachingAssignment?.subject;
    const records = s.records ?? [];

    let h = 0;
    let i = 0;
    let sk = 0;
    let a = 0;

    for (const r of records) {
      if (r.status === "HADIR") h += 1;
      else if (r.status === "IZIN") {
        i += 1;
        absentRows.push({
          date: formatPdfDateId(s.date),
          className: cls?.name ?? "-",
          nis: r.student?.nis ?? "-",
          fullName: r.student?.fullName ?? "-",
          status: r.status,
          notes: r.notes ?? "-",
        });
      } else if (r.status === "SAKIT") {
        sk += 1;
        absentRows.push({
          date: formatPdfDateId(s.date),
          className: cls?.name ?? "-",
          nis: r.student?.nis ?? "-",
          fullName: r.student?.fullName ?? "-",
          status: r.status,
          notes: r.notes ?? "-",
        });
      } else if (r.status === "ALPHA") {
        a += 1;
        absentRows.push({
          date: formatPdfDateId(s.date),
          className: cls?.name ?? "-",
          nis: r.student?.nis ?? "-",
          fullName: r.student?.fullName ?? "-",
          status: r.status,
          notes: r.notes ?? "-",
        });
      }
    }

    totalPresent += h;
    totalIzin += i;
    totalSakit += sk;
    totalAlpha += a;

    sessionRows.push({
      date: formatPdfDateId(s.date),
      className: cls?.name ?? "-",
      scope: s.scope,
      subject: subj?.name ?? "Harian / QR",
      hadir: h,
      izin: i,
      sakit: sk,
      alpha: a,
    });
  }

  const totalAll = totalPresent + totalIzin + totalSakit + totalAlpha;
  const pct =
    totalAll > 0 ? `${((totalPresent / totalAll) * 100).toFixed(1)}%` : "0%";

  const buffer = await renderStructuredPdfBuffer({
    title: "REKAPITULASI ABSENSI DIGITAL",
    subtitle: "Ringkasan sesi kehadiran per kelas dan daftar ketidakhadiran",
    printedBy: auth.username,
    orientation: "landscape",
    stats: [
      { label: "Total Sesi", value: sessionRows.length },
      { label: "Kehadiran", value: pct, tone: "success" },
      { label: "Hadir", value: totalPresent, tone: "success" },
      { label: "Izin / Sakit", value: `${totalIzin} / ${totalSakit}`, tone: "warning" },
      { label: "Alpha", value: totalAlpha, tone: "danger" },
    ],
    sections: [
      {
        title: "Rekap Sesi Kehadiran",
        emptyMessage: "Belum ada sesi absensi tercatat.",
        columns: [
          { key: "date", label: "Tanggal", widthPercent: 14 },
          { key: "className", label: "Kelas", widthPercent: 14 },
          { key: "scope", label: "Jenis", widthPercent: 16 },
          { key: "subject", label: "Mapel / Keterangan", widthPercent: 28 },
          { key: "hadir", label: "Hadir", widthPercent: 7, align: "center" },
          { key: "izin", label: "Izin", widthPercent: 7, align: "center" },
          { key: "sakit", label: "Sakit", widthPercent: 7, align: "center" },
          { key: "alpha", label: "Alpha", widthPercent: 7, align: "center" },
        ],
        rows: sessionRows,
      },
      {
        title: "Rincian Siswa Tidak Hadir (Izin / Sakit / Alpha)",
        emptyMessage: "Seluruh siswa hadir pada sesi yang dicetak.",
        columns: [
          { key: "date", label: "Tanggal", widthPercent: 13 },
          { key: "className", label: "Kelas", widthPercent: 12 },
          { key: "nis", label: "NIS", widthPercent: 14 },
          { key: "fullName", label: "Nama Siswa", widthPercent: 25 },
          { key: "status", label: "Status", widthPercent: 11, align: "center" },
          { key: "notes", label: "Catatan", widthPercent: 25 },
        ],
        rows: absentRows.slice(0, 120),
      },
    ],
  });

  return {
    buffer,
    filename: `rekap-absensi-${new Date().toISOString().slice(0, 10)}.pdf`,
  };
}

export async function generateCbtExamPdf(
  auth: AuthenticatedContext,
  examId: string,
): Promise<GeneratedPdf> {
  const results = await getExamResults(auth, examId);
  const subjectObj = Array.isArray(results.exam.subject)
    ? results.exam.subject[0]
    : results.exam.subject;
  const semesterObj = Array.isArray(results.exam.semester)
    ? results.exam.semester[0]
    : results.exam.semester;

  const buffer = await renderStructuredPdfBuffer({
    title: `REKAP HASIL UJIAN CBT: ${results.exam.title}`,
    subtitle: "Daftar nilai peserta, integritas ujian, dan statistik hasil evaluasi",
    printedBy: auth.username,
    includeSignature: true,
    metadata: [
      { label: "Judul Ujian", value: results.exam.title },
      { label: "Mata Pelajaran", value: subjectObj?.name ?? "-" },
      { label: "Semester", value: semesterObj?.name ?? "-" },
      {
        label: "Durasi / Skor Maks",
        value: `${results.exam.durationMinutes} menit / ${results.exam.maxTotalScore} poin`,
      },
      { label: "Status Ujian", value: results.exam.status },
      {
        label: "Waktu Pelaksanaan",
        value: `${formatPdfDateId(results.exam.startAt)} s.d. ${formatPdfDateId(results.exam.endAt)}`,
      },
    ],
    stats: [
      { label: "Total Peserta", value: results.summary.totalAttempts },
      { label: "Sudah Dinilai", value: results.summary.gradedCount, tone: "success" },
      { label: "Rata-rata", value: results.summary.averageScore.toFixed(1) },
      { label: "Tertinggi", value: results.summary.highestScore, tone: "success" },
      { label: "Indikasi Pelanggaran", value: results.summary.flaggedAntiCheatCount, tone: "warning" },
    ],
    sections: [
      {
        title: "Daftar Nilai Peserta Ujian",
        emptyMessage: "Belum ada peserta yang mengerjakan ujian ini.",
        columns: [
          { key: "no", label: "No", widthPercent: 6, align: "center" },
          { key: "nis", label: "NIS", widthPercent: 15 },
          { key: "fullName", label: "Nama Peserta", widthPercent: 31 },
          { key: "status", label: "Status", widthPercent: 14, align: "center" },
          { key: "score", label: "Skor", widthPercent: 12, align: "right" },
          { key: "flags", label: "Tab / Fullscreen", widthPercent: 22, align: "center" },
        ],
        rows: results.attempts.map((att, idx) => {
          const st = Array.isArray(att.student) ? att.student[0] : att.student;
          return {
            no: idx + 1,
            nis: st?.nis ?? "-",
            fullName: st?.fullName ?? "-",
            status: att.status,
            score: att.totalScore !== null ? att.totalScore : "-",
            flags: `${att.tabSwitchCount} / ${att.fullscreenExitCount}`,
          };
        }),
      },
    ],
  });

  return {
    buffer,
    filename: `hasil-cbt-${examId.slice(0, 8)}.pdf`,
  };
}

export async function generateEjournalPdf(
  auth: AuthenticatedContext,
  query: EjournalListQuery,
): Promise<GeneratedPdf> {
  const result = await listJournals(auth, {
    ...query,
    page: 1,
    limit: 150,
  });

  const rows = (result.items as Array<{
    date: string;
    topic: string;
    learningMethod?: string | null;
    absentCount: number;
    status: string;
    teachingAssignment?: {
      teacher?: { fullName?: string } | Array<{ fullName?: string }> | null;
      subject?: { name?: string } | Array<{ name?: string }> | null;
      classRoom?: { name?: string } | Array<{ name?: string }> | null;
    } | null;
  }>).map((j, idx) => {
    const teacher = Array.isArray(j.teachingAssignment?.teacher)
      ? j.teachingAssignment?.teacher[0]
      : j.teachingAssignment?.teacher;
    const subject = Array.isArray(j.teachingAssignment?.subject)
      ? j.teachingAssignment?.subject[0]
      : j.teachingAssignment?.subject;
    const cls = Array.isArray(j.teachingAssignment?.classRoom)
      ? j.teachingAssignment?.classRoom[0]
      : j.teachingAssignment?.classRoom;

    return {
      no: idx + 1,
      date: formatPdfDateId(j.date),
      teacher: teacher?.fullName ?? "-",
      className: cls?.name ?? "-",
      subject: subject?.name ?? "-",
      topic: j.topic,
      absentCount: j.absentCount,
      status: j.status,
    };
  });

  const buffer = await renderStructuredPdfBuffer({
    title: "REKAPITULASI E-JURNAL MENGAJAR GURU",
    subtitle: "Catatan materi pembelajaran, kelas, ketidakhadiran, dan status verifikasi",
    printedBy: auth.username,
    orientation: "landscape",
    stats: [
      { label: "Total Jurnal", value: rows.length },
      {
        label: "Terverifikasi",
        value: rows.filter((r) => r.status === "VERIFIED").length,
        tone: "success",
      },
      {
        label: "Menunggu Verifikasi",
        value: rows.filter((r) => r.status === "SUBMITTED").length,
        tone: "warning",
      },
    ],
    sections: [
      {
        title: "Daftar Jurnal Mengajar",
        emptyMessage: "Belum ada catatan E-Jurnal mengajar.",
        columns: [
          { key: "no", label: "No", widthPercent: 5, align: "center" },
          { key: "date", label: "Tanggal", widthPercent: 11 },
          { key: "teacher", label: "Guru Pengampu", widthPercent: 18 },
          { key: "className", label: "Kelas", widthPercent: 11 },
          { key: "subject", label: "Mata Pelajaran", widthPercent: 16 },
          { key: "topic", label: "Topik / Materi", widthPercent: 23 },
          { key: "absentCount", label: "Absen", widthPercent: 6, align: "center" },
          { key: "status", label: "Status", widthPercent: 10, align: "center" },
        ],
        rows,
      },
    ],
  });

  return {
    buffer,
    filename: `rekap-ejurnal-${new Date().toISOString().slice(0, 10)}.pdf`,
  };
}

export async function generateBukuIndukPdf(
  auth: AuthenticatedContext,
  studentId: string,
): Promise<GeneratedPdf> {
  const archive = (await getArchiveByStudentId(auth, studentId)) as {
    nis: string;
    nisn?: string | null;
    fullName: string;
    graduationYear?: number | null;
    certificateNumber?: string | null;
    archivedAt?: string;
    bioSnapshot?: {
      gender?: string;
      birthPlace?: string | null;
      birthDate?: string | null;
      address?: string | null;
      phone?: string | null;
      entryYear?: number;
      status?: string;
      guardians?: Array<{
        relation: string;
        fullName: string;
        phone?: string | null;
        occupation?: string | null;
      }>;
    };
    academicHistory?: {
      enrollments?: Array<{
        academicYear: string;
        className: string;
        majorName: string;
        isActive: boolean;
      }>;
      reportCards?: Array<{
        academicYear: string;
        semester: string;
        className: string;
        averageScore: number;
        status: string;
      }>;
    };
    epoinFinalSummary?: {
      totalAchievementPoints?: number;
      totalViolationPoints?: number;
      netPoints?: number;
    };
  };

  const bio = archive.bioSnapshot ?? {};
  const enrollments = archive.academicHistory?.enrollments ?? [];
  const reportCards = archive.academicHistory?.reportCards ?? [];
  const epoin = archive.epoinFinalSummary ?? {};

  const buffer = await renderStructuredPdfBuffer({
    title: "ARSIP BUKU INDUK PESERTA DIDIK",
    subtitle: `Dokumen Induk Resmi Siswa — ${archive.fullName}`,
    printedBy: auth.username,
    includeSignature: true,
    metadata: [
      { label: "Nama Lengkap", value: archive.fullName },
      { label: "NIS / NISN", value: `${archive.nis} / ${archive.nisn ?? "-"}` },
      {
        label: "Jenis Kelamin",
        value:
          bio.gender === "L" || bio.gender === "MALE"
            ? "Laki-laki"
            : bio.gender === "P" || bio.gender === "FEMALE"
              ? "Perempuan"
              : bio.gender ?? "-",
      },
      {
        label: "Tempat, Tanggal Lahir",
        value: `${bio.birthPlace ?? "-"}, ${formatPdfDateId(bio.birthDate)}`,
      },
      { label: "Tahun Masuk", value: String(bio.entryYear ?? "-") },
      {
        label: "Tahun Lulus / No. Ijazah",
        value: `${archive.graduationYear ?? "-"} / ${archive.certificateNumber ?? "-"}`,
      },
      { label: "Alamat", value: bio.address ?? "-" },
      { label: "Terakhir Diarsipkan", value: formatPdfDateId(archive.archivedAt) },
    ],
    stats: [
      { label: "Net E-Poin", value: epoin.netPoints ?? 0 },
      { label: "Total Prestasi", value: `+${epoin.totalAchievementPoints ?? 0}`, tone: "success" },
      { label: "Total Pelanggaran", value: `-${epoin.totalViolationPoints ?? 0}`, tone: "danger" },
      { label: "Rapor Tersimpan", value: reportCards.length },
    ],
    sections: [
      {
        title: "Riwayat Penempatan Kelas",
        emptyMessage: "Tidak ada riwayat penempatan kelas.",
        columns: [
          { key: "academicYear", label: "Tahun Ajaran", widthPercent: 28 },
          { key: "className", label: "Kelas", widthPercent: 22 },
          { key: "majorName", label: "Program Keahlian", widthPercent: 35 },
          { key: "status", label: "Status", widthPercent: 15, align: "center" },
        ],
        rows: enrollments.map((e) => ({
          academicYear: e.academicYear,
          className: e.className,
          majorName: e.majorName,
          status: e.isActive ? "Aktif" : "Riwayat",
        })),
      },
      {
        title: "Riwayat Hasil Belajar (E-Rapor)",
        emptyMessage: "Belum ada arsip E-Rapor.",
        columns: [
          { key: "academicYear", label: "Tahun Ajaran", widthPercent: 24 },
          { key: "semester", label: "Semester", widthPercent: 24 },
          { key: "className", label: "Kelas", widthPercent: 20 },
          { key: "averageScore", label: "Rata-rata", widthPercent: 16, align: "right" },
          { key: "status", label: "Status", widthPercent: 16, align: "center" },
        ],
        rows: reportCards.map((rc) => ({
          academicYear: rc.academicYear,
          semester: rc.semester,
          className: rc.className,
          averageScore: rc.averageScore.toFixed(2),
          status: rc.status,
        })),
      },
    ],
  });

  return {
    buffer,
    filename: `buku-induk-${archive.nis}.pdf`,
  };
}
