import path from "path";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import type { ModuleCode } from "@/lib/enums";
import { supabaseAdmin } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import { storage } from "@/lib/storage";
import { computeNetScoreAndTier } from "@/modules/dashboard/dashboard.service";
import { recordAuditLog } from "@/modules/auth/audit.service";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import type {
  CreateExportJobInput,
  ExportJobListQuery,
  ExportModule,
} from "@/lib/validators/reports";

function toDateSlice10(val: string | Date): string {
  return val instanceof Date ? val.toISOString().slice(0, 10) : String(val).slice(0, 10);
}

async function getTeacherAllowedClassIds(
  auth: AuthenticatedContext,
): Promise<string[] | null> {
  if (auth.roleCode !== "GURU" || !auth.teacherId) {
    return null;
  }

  const [homeroomRes, assignRes] = await Promise.all([
    supabaseAdmin
      .from("ClassRoom")
      .select("id")
      .eq("homeroomTeacherId", auth.teacherId),
    supabaseAdmin
      .from("TeachingAssignment")
      .select("classRoomId")
      .eq("teacherId", auth.teacherId),
  ]);

  if (homeroomRes.error) throw homeroomRes.error;
  if (assignRes.error) throw assignRes.error;

  const set = new Set<string>();
  for (const c of homeroomRes.data ?? []) set.add(c.id);
  for (const a of assignRes.data ?? []) set.add(a.classRoomId);
  return Array.from(set);
}

async function queryExportRows(
  auth: AuthenticatedContext,
  module: ExportModule,
  filters: CreateExportJobInput["filters"],
): Promise<Record<string, unknown>[]> {
  const teacherClassIds = await getTeacherAllowedClassIds(auth);

  if (
    teacherClassIds !== null &&
    filters.classRoomId &&
    !teacherClassIds.includes(filters.classRoomId)
  ) {
    throw new AppError(
      "FORBIDDEN",
      "Anda tidak memiliki akses ekspor untuk kelas tersebut",
    );
  }

  const classFilterIds = filters.classRoomId
    ? [filters.classRoomId]
    : teacherClassIds;

  switch (module) {
    case "EPOIN": {
      const studentJoin = classFilterIds
        ? "student:Student!inner(nis, fullName, enrollments:ClassEnrollment!inner(classRoomId))"
        : "student:Student(nis, fullName)";

      let q = supabaseAdmin
        .from("PointRecord")
        .select(
          `
          type, pointsSnapshot, status, occurredAt, notes,
          ${studentJoin},
          category:PointCategory(code, name, type)
        `,
        );

      if (filters.semesterId) {
        q = q.eq("semesterId", filters.semesterId);
      }
      if (classFilterIds) {
        q = q.in("student.enrollments.classRoomId", classFilterIds);
      }

      const { data, error } = await q
        .order("occurredAt", { ascending: false })
        .limit(2000);

      if (error) throw error;

      const records = (data ?? []) as unknown as Array<{
        type: string;
        pointsSnapshot: number;
        status: string;
        occurredAt: string | Date;
        notes: string | null;
        student: { nis: string; fullName: string };
        category: { code: string; name: string; type: string };
      }>;

      return records.map((r) => ({
        NIS: r.student.nis,
        NamaSiswa: r.student.fullName,
        Tipe: r.category.type,
        Kategori: r.category.name,
        Poin: r.type === "VIOLATION" ? -r.pointsSnapshot : r.pointsSnapshot,
        Status: r.status,
        Tanggal: toDateSlice10(r.occurredAt),
        Catatan: r.notes ?? "",
      }));
    }

    case "ATTENDANCE": {
      const hasSessionFilter = Boolean(filters.semesterId || classFilterIds);
      const sessionJoin = hasSessionFilter
        ? "session:AttendanceSession!inner(date, scope, semesterId, classRoomId, classRoom:ClassRoom(name))"
        : "session:AttendanceSession(date, scope, semesterId, classRoomId, classRoom:ClassRoom(name))";

      let q = supabaseAdmin
        .from("AttendanceRecord")
        .select(
          `
          status, notes, createdAt,
          student:Student(nis, fullName),
          ${sessionJoin}
        `,
        );

      if (filters.semesterId) {
        q = q.eq("session.semesterId", filters.semesterId);
      }
      if (classFilterIds) {
        q = q.in("session.classRoomId", classFilterIds);
      }

      const { data, error } = await q
        .order("createdAt", { ascending: false })
        .limit(5000);

      if (error) throw error;

      const records = (data ?? []) as unknown as Array<{
        status: string;
        notes: string | null;
        student: { nis: string; fullName: string };
        session: {
          date: string | Date;
          scope: string;
          classRoom: { name: string };
        };
      }>;

      return records.map((r) => ({
        Tanggal: toDateSlice10(r.session.date),
        Kelas: r.session.classRoom.name,
        Lingkup: r.session.scope,
        NIS: r.student.nis,
        NamaSiswa: r.student.fullName,
        Status: r.status,
        Catatan: r.notes ?? "",
      }));
    }

    case "CBT": {
      const examJoin = filters.semesterId
        ? "exam:Exam!inner(title, status, semesterId)"
        : "exam:Exam(title, status, semesterId)";

      let q = supabaseAdmin
        .from("ExamAttempt")
        .select(
          `
          status, totalScore, tabSwitchCount, startedAt,
          ${examJoin},
          student:Student(nis, fullName)
        `,
        );

      if (filters.semesterId) {
        q = q.eq("exam.semesterId", filters.semesterId);
      }

      const { data, error } = await q
        .order("startedAt", { ascending: false })
        .limit(3000);

      if (error) throw error;

      const attempts = (data ?? []) as unknown as Array<{
        status: string;
        totalScore: number | string | null;
        tabSwitchCount: number;
        exam: { title: string; status: string };
        student: { nis: string; fullName: string };
      }>;

      return attempts.map((a) => ({
        Ujian: a.exam.title,
        StatusUjian: a.exam.status,
        NIS: a.student.nis,
        NamaSiswa: a.student.fullName,
        Status: a.status,
        SkorAkhir: a.totalScore !== null && a.totalScore !== undefined ? String(a.totalScore) : "",
        TabSwitch: a.tabSwitchCount,
      }));
    }

    case "ERAPOR": {
      let q = supabaseAdmin
        .from("ReportCard")
        .select(
          `
          status, averageScore, attendanceSummary, epoinSummary, createdAt,
          student:Student(nis, fullName),
          classRoom:ClassRoom(name),
          semester:Semester(number, name)
        `,
        );

      if (filters.semesterId) {
        q = q.eq("semesterId", filters.semesterId);
      }
      if (classFilterIds) {
        q = q.in("classRoomId", classFilterIds);
      }

      const { data, error } = await q
        .order("createdAt", { ascending: false })
        .limit(3000);

      if (error) throw error;

      const cards = (data ?? []) as unknown as Array<{
        status: string;
        averageScore: number | string;
        attendanceSummary: Record<string, unknown> | null;
        epoinSummary: Record<string, unknown> | null;
        student: { nis: string; fullName: string };
        classRoom: { name: string };
        semester: { number: number; name: string };
      }>;

      return cards.map((c) => {
        const att = (c.attendanceSummary ?? {}) as Record<string, unknown>;
        const ep = (c.epoinSummary ?? {}) as Record<string, unknown>;
        return {
          NIS: c.student.nis,
          NamaSiswa: c.student.fullName,
          Kelas: c.classRoom.name,
          Semester: `${c.semester.number} (${c.semester.name})`,
          Status: c.status,
          RataRata: String(c.averageScore),
          Hadir: att.hadir ?? att.HADIR ?? 0,
          Izin: att.izin ?? att.IZIN ?? 0,
          Sakit: att.sakit ?? att.SAKIT ?? 0,
          Alpha: att.alpha ?? att.ALPHA ?? 0,
          NetPoin: ep.netScore ?? 0,
        };
      });
    }

    case "BUKU_INDUK": {
      const { data, error } = await supabaseAdmin
        .from("StudentArchiveRecord")
        .select(
          `
          graduationYear, certificateNumber, updatedAt,
          student:Student(nis, nisn, fullName, entryYear, status)
        `,
        )
        .order("updatedAt", { ascending: false })
        .limit(3000);

      if (error) throw error;

      const archives = (data ?? []) as unknown as Array<{
        graduationYear: number | null;
        certificateNumber: string | null;
        student: {
          nis: string;
          nisn: string | null;
          fullName: string;
          entryYear: number;
          status: string;
        };
      }>;

      return archives.map((a) => ({
        NIS: a.student.nis,
        NISN: a.student.nisn ?? "",
        NamaSiswa: a.student.fullName,
        TahunMasuk: a.student.entryYear,
        TahunLulus: a.graduationYear ?? "",
        Status: a.student.status,
        NomorIjazah: a.certificateNumber ?? "",
      }));
    }

    case "STUDENTS": {
      const selectCols = classFilterIds
        ? "nis, nisn, fullName, gender, entryYear, status, enrollments:ClassEnrollment!inner(classRoomId)"
        : "nis, nisn, fullName, gender, entryYear, status";

      let q = supabaseAdmin
        .from("Student")
        .select(selectCols)
        .is("deletedAt", null);

      if (classFilterIds) {
        q = q.in("enrollments.classRoomId", classFilterIds);
      }

      const { data, error } = await q
        .order("fullName", { ascending: true })
        .limit(5000);

      if (error) throw error;

      const students = (data ?? []) as unknown as Array<{
        nis: string;
        nisn: string | null;
        fullName: string;
        gender: string;
        entryYear: number;
        status: string;
      }>;

      return students.map((s) => ({
        NIS: s.nis,
        NISN: s.nisn ?? "",
        NamaLengkap: s.fullName,
        Gender: s.gender,
        TahunMasuk: s.entryYear,
        Status: s.status,
      }));
    }
  }
}

export interface AttendanceExportRow {
  Tanggal: string;
  Kelas: string;
  Lingkup: string;
  NIS: string;
  NamaSiswa: string;
  Status: string;
  Catatan: string;
}

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: "FFE2E8F0" } },
  left: { style: "thin", color: { argb: "FFE2E8F0" } },
  bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
  right: { style: "thin", color: { argb: "FFE2E8F0" } },
};

const MODULE_TITLE_LABELS: Record<ExportModule, string> = {
  EPOIN: "LAPORAN REKAPITULASI E-POIN SISWA",
  ATTENDANCE: "LAPORAN REKAPITULASI & KLASIFIKASI ABSENSI DIGITAL",
  CBT: "LAPORAN HASIL & AKTIVITAS UJIAN (CBT)",
  ERAPOR: "LAPORAN REKAPITULASI E-RAPOR DIGITAL",
  BUKU_INDUK: "BUKU INDUK PESERTA DIDIK DIGITAL",
  STUDENTS: "BUKU DATA INDUK PESERTA DIDIK",
};

function classifyAttendanceTier(pct: number): {
  label: string;
  fillArgb: string;
  textArgb: string;
} {
  if (pct >= 95) {
    return {
      label: "Sangat Baik (Prima)",
      fillArgb: "FFDCFCE7",
      textArgb: "FF166534",
    };
  }
  if (pct >= 85) {
    return {
      label: "Baik",
      fillArgb: "FFDBEAFE",
      textArgb: "FF1E40AF",
    };
  }
  if (pct >= 75) {
    return {
      label: "Perlu Pemantauan",
      fillArgb: "FFFEF3C7",
      textArgb: "FF92400E",
    };
  }
  return {
    label: "Prioritas Pembinaan",
    fillArgb: "FFFEE2E2",
    textArgb: "FF991B1B",
  };
}

function getStatusCellColors(statusRaw: string): {
  fillArgb: string;
  textArgb: string;
} {
  const s = statusRaw.toUpperCase();
  if (s === "HADIR" || s === "APPROVED") {
    return { fillArgb: "FFDCFCE7", textArgb: "FF166534" };
  }
  if (s === "SAKIT") {
    return { fillArgb: "FFE0F2FE", textArgb: "FF075985" };
  }
  if (s === "IZIN" || s === "PENDING") {
    return { fillArgb: "FFFEF3C7", textArgb: "FF92400E" };
  }
  if (s === "ALPHA" || s === "TERLAMBAT" || s === "REJECTED") {
    return { fillArgb: "FFFEE2E2", textArgb: "FF991B1B" };
  }
  return { fillArgb: "FFF1F5F9", textArgb: "FF334155" };
}

function applyBannerHeader(
  sheet: ExcelJS.Worksheet,
  colCount: number,
  title: string,
  subtitle: string,
) {
  const lastColLetter = sheet.getColumn(Math.max(1, colCount)).letter;
  sheet.mergeCells(`A1:${lastColLetter}1`);
  const titleCell = sheet.getCell("A1");
  titleCell.value = title;
  titleCell.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
  titleCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF1E3A8A" },
  };
  titleCell.alignment = { vertical: "middle", horizontal: "center" };
  sheet.getRow(1).height = 28;

  sheet.mergeCells(`A2:${lastColLetter}2`);
  const subCell = sheet.getCell("A2");
  subCell.value = subtitle;
  subCell.font = { italic: true, size: 10, color: { argb: "FF1E3A8A" } };
  subCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFEFF6FF" },
  };
  subCell.alignment = { vertical: "middle", horizontal: "center" };
  sheet.getRow(2).height = 20;
}

function styleTableHeaderRow(row: ExcelJS.Row) {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF334155" },
    };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = THIN_BORDER;
  });
}

function styleSectionTitleRow(
  sheet: ExcelJS.Worksheet,
  rowNumber: number,
  colCount: number,
  text: string,
) {
  const lastCol = sheet.getColumn(Math.max(1, colCount)).letter;
  sheet.mergeCells(`A${rowNumber}:${lastCol}${rowNumber}`);
  const cell = sheet.getCell(`A${rowNumber}`);
  cell.value = text;
  cell.font = { bold: true, size: 11, color: { argb: "FF0F172A" } };
  cell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFE2E8F0" },
  };
  cell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  sheet.getRow(rowNumber).height = 22;
}

export function buildStyledAttendanceWorkbook(
  rawRows: Record<string, unknown>[],
): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "EduCore Suite — SMK Nusantara Jakarta";
  workbook.created = new Date();

  const printedAtWib = new Date().toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const rows: AttendanceExportRow[] = rawRows.map((r) => ({
    Tanggal: String(r.Tanggal ?? ""),
    Kelas: String(r.Kelas ?? "-"),
    Lingkup: String(r.Lingkup ?? "DAILY").toUpperCase(),
    NIS: String(r.NIS ?? ""),
    NamaSiswa: String(r.NamaSiswa ?? "-"),
    Status: String(r.Status ?? "").toUpperCase(),
    Catatan: String(r.Catatan ?? ""),
  }));

  // Aggregate classifications
  type StatBucket = {
    total: number;
    HADIR: number;
    SAKIT: number;
    IZIN: number;
    ALPHA: number;
    OTHER: number;
  };
  const makeBucket = (): StatBucket => ({
    total: 0,
    HADIR: 0,
    SAKIT: 0,
    IZIN: 0,
    ALPHA: 0,
    OTHER: 0,
  });
  const bump = (bucket: StatBucket, status: string) => {
    bucket.total += 1;
    if (status === "HADIR") bucket.HADIR += 1;
    else if (status === "SAKIT") bucket.SAKIT += 1;
    else if (status === "IZIN") bucket.IZIN += 1;
    else if (status === "ALPHA") bucket.ALPHA += 1;
    else bucket.OTHER += 1;
  };

  const globalBucket = makeBucket();
  const classMap = new Map<string, StatBucket>();
  const scopeMap = new Map<string, StatBucket>();
  const studentMap = new Map<
    string,
    { nis: string; nama: string; kelas: string; stats: StatBucket }
  >();

  for (const row of rows) {
    bump(globalBucket, row.Status);

    const clsBucket = classMap.get(row.Kelas) ?? makeBucket();
    bump(clsBucket, row.Status);
    classMap.set(row.Kelas, clsBucket);

    const scopeBucket = scopeMap.get(row.Lingkup) ?? makeBucket();
    bump(scopeBucket, row.Status);
    scopeMap.set(row.Lingkup, scopeBucket);

    const stuKey = `${row.NIS}::${row.Kelas}`;
    const stuEntry = studentMap.get(stuKey) ?? {
      nis: row.NIS,
      nama: row.NamaSiswa,
      kelas: row.Kelas,
      stats: makeBucket(),
    };
    bump(stuEntry.stats, row.Status);
    studentMap.set(stuKey, stuEntry);
  }

  // SHEET 1: Ringkasan & Klasifikasi
  const summarySheet = workbook.addWorksheet("Ringkasan & Klasifikasi", {
    views: [{ showGridLines: true }],
  });
  summarySheet.columns = [
    { key: "c1", width: 8 },
    { key: "c2", width: 16 },
    { key: "c3", width: 28 },
    { key: "c4", width: 16 },
    { key: "c5", width: 12 },
    { key: "c6", width: 12 },
    { key: "c7", width: 12 },
    { key: "c8", width: 12 },
    { key: "c9", width: 14 },
    { key: "c10", width: 15 },
    { key: "c11", width: 24 },
  ];

  applyBannerHeader(
    summarySheet,
    11,
    "LAPORAN REKAPITULASI & KLASIFIKASI ABSENSI DIGITAL",
    `SMK NUSANTARA JAKARTA • EduCore Suite • Dicetak ${printedAtWib} WIB • Total ${rows.length} Catatan`,
  );

  let cursor = 4;
  styleSectionTitleRow(
    summarySheet,
    cursor++,
    11,
    "A. KLASIFIKASI STATUS KEHADIRAN GLOBAL",
  );
  const statusHeader = summarySheet.getRow(cursor++);
  statusHeader.values = [
    "No",
    "Kode Status",
    "Klasifikasi Status",
    "Jumlah Catatan",
    "Persentase",
    "Keterangan",
  ];
  styleTableHeaderRow(statusHeader);

  const statusMeta: Array<{
    key: keyof StatBucket;
    code: string;
    label: string;
    desc: string;
  }> = [
    {
      key: "HADIR",
      code: "HADIR",
      label: "Hadir Tepat Waktu / Aktif",
      desc: "Siswa hadir mengikuti KBM / absensi harian",
    },
    {
      key: "SAKIT",
      code: "SAKIT",
      label: "Tidak Hadir — Sakit",
      desc: "Disertai pemberitahuan / surat keterangan sakit",
    },
    {
      key: "IZIN",
      code: "IZIN",
      label: "Tidak Hadir — Izin / Dispensasi",
      desc: "Izin keperluan keluarga atau tugas sekolah",
    },
    {
      key: "ALPHA",
      code: "ALPHA",
      label: "Tanpa Keterangan (Alpha)",
      desc: "Perlu konfirmasi wali kelas & pembinaan",
    },
  ];
  statusMeta.forEach((item, idx) => {
    const count = globalBucket[item.key];
    const pct =
      globalBucket.total > 0
        ? Math.round((count / globalBucket.total) * 1000) / 10
        : 0;
    const row = summarySheet.getRow(cursor++);
    row.values = [idx + 1, item.code, item.label, count, `${pct}%`, item.desc];
    row.height = 20;
    const colors = getStatusCellColors(item.code);
    for (let c = 1; c <= 6; c++) {
      const cell = row.getCell(c);
      cell.border = THIN_BORDER;
      cell.alignment = {
        vertical: "middle",
        horizontal: c === 1 || c === 2 || c === 4 || c === 5 ? "center" : "left",
      };
      if (c === 2) {
        cell.font = { bold: true, color: { argb: colors.textArgb } };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: colors.fillArgb },
        };
      }
    }
  });

  cursor += 1;
  styleSectionTitleRow(
    summarySheet,
    cursor++,
    11,
    "B. KLASIFIKASI TINGKAT KEHADIRAN PER KELAS",
  );
  const classHeader = summarySheet.getRow(cursor++);
  classHeader.values = [
    "No",
    "Kelas",
    "Total Catatan",
    "Hadir",
    "Sakit",
    "Izin",
    "Alpha",
    "% Kehadiran",
    "Klasifikasi Disiplin Kelas",
  ];
  styleTableHeaderRow(classHeader);

  const sortedClasses = Array.from(classMap.entries()).sort(([a], [b]) =>
    a.localeCompare(b, "id"),
  );
  sortedClasses.forEach(([kelas, st], idx) => {
    const pct =
      st.total > 0 ? Math.round((st.HADIR / st.total) * 1000) / 10 : 0;
    const tier = classifyAttendanceTier(pct);
    const row = summarySheet.getRow(cursor++);
    row.values = [
      idx + 1,
      kelas,
      st.total,
      st.HADIR,
      st.SAKIT,
      st.IZIN,
      st.ALPHA,
      `${pct}%`,
      tier.label,
    ];
    row.height = 20;
    for (let c = 1; c <= 9; c++) {
      const cell = row.getCell(c);
      cell.border = THIN_BORDER;
      cell.alignment = {
        vertical: "middle",
        horizontal: c === 2 || c === 9 ? "left" : "center",
      };
      if (c === 9) {
        cell.font = { bold: true, color: { argb: tier.textArgb } };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: tier.fillArgb },
        };
      } else if (idx % 2 === 1) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF8FAFC" },
        };
      }
    }
  });

  cursor += 1;
  styleSectionTitleRow(
    summarySheet,
    cursor++,
    11,
    "C. KLASIFIKASI BERDASARKAN LINGKUP SESI (HARIAN VS MATA PELAJARAN)",
  );
  const scopeHeader = summarySheet.getRow(cursor++);
  scopeHeader.values = [
    "No",
    "Lingkup",
    "Keterangan Lingkup",
    "Total Catatan",
    "Hadir",
    "Sakit",
    "Izin",
    "Alpha",
    "% Kehadiran",
  ];
  styleTableHeaderRow(scopeHeader);
  Array.from(scopeMap.entries()).forEach(([scope, st], idx) => {
    const pct =
      st.total > 0 ? Math.round((st.HADIR / st.total) * 1000) / 10 : 0;
    const label =
      scope === "SUBJECT"
        ? "Absensi Per Mata Pelajaran (Guru Mapel)"
        : "Absensi Kehadiran Harian (Wali Kelas / Piket / Vermuk)";
    const row = summarySheet.getRow(cursor++);
    row.values = [
      idx + 1,
      scope,
      label,
      st.total,
      st.HADIR,
      st.SAKIT,
      st.IZIN,
      st.ALPHA,
      `${pct}%`,
    ];
    row.height = 20;
    for (let c = 1; c <= 9; c++) {
      const cell = row.getCell(c);
      cell.border = THIN_BORDER;
      cell.alignment = {
        vertical: "middle",
        horizontal: c === 3 ? "left" : "center",
      };
    }
  });

  cursor += 1;
  styleSectionTitleRow(
    summarySheet,
    cursor++,
    11,
    "D. KLASIFIKASI KEHADIRAN PER SISWA (URUTAN PRIORITAS PEMBINAAN)",
  );
  const stuHeader = summarySheet.getRow(cursor++);
  stuHeader.values = [
    "No",
    "NIS",
    "Nama Siswa",
    "Kelas",
    "Hadir",
    "Sakit",
    "Izin",
    "Alpha",
    "Total Sesi",
    "% Kehadiran",
    "Klasifikasi Kehadiran",
  ];
  styleTableHeaderRow(stuHeader);

  const sortedStudents = Array.from(studentMap.values()).sort((a, b) => {
    const aPct = a.stats.total > 0 ? a.stats.HADIR / a.stats.total : 1;
    const bPct = b.stats.total > 0 ? b.stats.HADIR / b.stats.total : 1;
    if (aPct !== bPct) return aPct - bPct;
    return b.stats.ALPHA - a.stats.ALPHA || a.nama.localeCompare(b.nama, "id");
  });

  sortedStudents.forEach((stu, idx) => {
    const pct =
      stu.stats.total > 0
        ? Math.round((stu.stats.HADIR / stu.stats.total) * 1000) / 10
        : 0;
    const tier = classifyAttendanceTier(pct);
    const row = summarySheet.getRow(cursor++);
    row.values = [
      idx + 1,
      stu.nis,
      stu.nama,
      stu.kelas,
      stu.stats.HADIR,
      stu.stats.SAKIT,
      stu.stats.IZIN,
      stu.stats.ALPHA,
      stu.stats.total,
      `${pct}%`,
      tier.label,
    ];
    row.height = 20;
    for (let c = 1; c <= 11; c++) {
      const cell = row.getCell(c);
      cell.border = THIN_BORDER;
      cell.alignment = {
        vertical: "middle",
        horizontal: c === 3 || c === 4 || c === 11 ? "left" : "center",
      };
      if (c === 11) {
        cell.font = { bold: true, color: { argb: tier.textArgb } };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: tier.fillArgb },
        };
      } else if (idx % 2 === 1) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF8FAFC" },
        };
      }
    }
  });

  // SHEET 2: Data Absensi (Template Rapi)
  const detailSheet = workbook.addWorksheet("Data Absensi", {
    views: [{ state: "frozen", ySplit: 4 }],
  });
  detailSheet.columns = [
    { key: "no", width: 7 },
    { key: "tanggal", width: 14 },
    { key: "kelas", width: 14 },
    { key: "lingkup", width: 14 },
    { key: "nis", width: 14 },
    { key: "nama", width: 30 },
    { key: "status", width: 14 },
    { key: "catatan", width: 44 },
  ];

  applyBannerHeader(
    detailSheet,
    8,
    "DATA DETAIL KEHADIRAN SISWA (TEMPLATE RESMI)",
    `SMK NUSANTARA JAKARTA • EduCore Suite • Dicetak ${printedAtWib} WIB • ${rows.length} Baris Data`,
  );

  const detailHeader = detailSheet.getRow(4);
  detailHeader.values = [
    "No",
    "Tanggal",
    "Kelas",
    "Lingkup Sesi",
    "NIS",
    "Nama Siswa",
    "Status Kehadiran",
    "Catatan / Keterangan",
  ];
  styleTableHeaderRow(detailHeader);
  detailSheet.autoFilter = "A4:H4";

  if (rows.length === 0) {
    const emptyRow = detailSheet.getRow(5);
    emptyRow.values = ["-", "Tidak ada data absensi sesuai filter"];
  } else {
    rows.forEach((r, idx) => {
      const excelRow = detailSheet.getRow(5 + idx);
      excelRow.values = [
        idx + 1,
        r.Tanggal,
        r.Kelas,
        r.Lingkup,
        r.NIS,
        r.NamaSiswa,
        r.Status,
        r.Catatan,
      ];
      excelRow.height = 20;
      const statusColors = getStatusCellColors(r.Status);
      for (let c = 1; c <= 8; c++) {
        const cell = excelRow.getCell(c);
        cell.border = THIN_BORDER;
        cell.alignment = {
          vertical: "middle",
          horizontal: c === 6 || c === 8 ? "left" : "center",
          wrapText: true,
        };
        if (c === 7) {
          cell.font = { bold: true, color: { argb: statusColors.textArgb } };
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: statusColors.fillArgb },
          };
        } else if (idx % 2 === 1) {
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF8FAFC" },
          };
        }
      }
    });
  }

  return workbook;
}

interface EpoinExportRow {
  NIS: string;
  NamaSiswa: string;
  Tipe: string;
  Kategori: string;
  Poin: number;
  Status: string;
  Tanggal: string;
  Catatan: string;
}

function getGuidanceTierDisplay(tier: string): {
  label: string;
  fillArgb: string;
  textArgb: string;
} {
  switch (tier) {
    case "TELADAN":
      return { label: "Teladan", fillArgb: "FFDCFCE7", textArgb: "FF166534" };
    case "NORMAL":
      return { label: "Normal", fillArgb: "FFDBEAFE", textArgb: "FF1E40AF" };
    case "SP_1":
      return { label: "SP 1 (Pembinaan Ringan)", fillArgb: "FFFEF3C7", textArgb: "FF92400E" };
    case "SP_2":
      return { label: "SP 2 (Pembinaan Sedang)", fillArgb: "FFFFEDD5", textArgb: "FF9A3412" };
    case "SP_3":
      return { label: "SP 3 (Pembinaan Intensif)", fillArgb: "FFFEE2E2", textArgb: "FF991B1B" };
    default:
      return { label: tier, fillArgb: "FFF1F5F9", textArgb: "FF334155" };
  }
}

export function buildStyledEpoinWorkbook(
  rawRows: Record<string, unknown>[],
): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "EduCore Suite — SMK Nusantara Jakarta";
  workbook.created = new Date();

  const printedAtWib = new Date().toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const rows: EpoinExportRow[] = rawRows.map((r) => ({
    NIS: String(r.NIS ?? ""),
    NamaSiswa: String(r.NamaSiswa ?? "-"),
    Tipe: String(r.Tipe ?? "").toUpperCase(),
    Kategori: String(r.Kategori ?? "-"),
    Poin: Number(r.Poin ?? 0) || 0,
    Status: String(r.Status ?? "PENDING").toUpperCase(),
    Tanggal: String(r.Tanggal ?? ""),
    Catatan: String(r.Catatan ?? ""),
  }));

  let approvedAchievementCount = 0;
  let approvedViolationCount = 0;
  let approvedAchievementPts = 0;
  let approvedViolationPts = 0;
  let pendingCount = 0;
  let rejectedCount = 0;

  const studentMap = new Map<
    string,
    {
      nis: string;
      nama: string;
      achPts: number;
      vioPts: number;
      nonApprovedCount: number;
    }
  >();

  for (const row of rows) {
    const absPts = Math.abs(row.Poin);
    const key = row.NIS || row.NamaSiswa;
    const stu = studentMap.get(key) ?? {
      nis: row.NIS,
      nama: row.NamaSiswa,
      achPts: 0,
      vioPts: 0,
      nonApprovedCount: 0,
    };

    if (row.Status === "APPROVED") {
      if (row.Tipe === "ACHIEVEMENT") {
        approvedAchievementCount += 1;
        approvedAchievementPts += absPts;
        stu.achPts += absPts;
      } else {
        approvedViolationCount += 1;
        approvedViolationPts += absPts;
        stu.vioPts += absPts;
      }
    } else {
      stu.nonApprovedCount += 1;
      if (row.Status === "PENDING") pendingCount += 1;
      else if (row.Status === "REJECTED") rejectedCount += 1;
    }

    studentMap.set(key, stu);
  }

  // SHEET 1: Ringkasan & Klasifikasi
  const summarySheet = workbook.addWorksheet("Ringkasan & Klasifikasi", {
    views: [{ showGridLines: true }],
  });
  summarySheet.columns = [
    { key: "c1", width: 7 },
    { key: "c2", width: 15 },
    { key: "c3", width: 28 },
    { key: "c4", width: 18 },
    { key: "c5", width: 18 },
    { key: "c6", width: 15 },
    { key: "c7", width: 18 },
    { key: "c8", width: 26 },
  ];

  applyBannerHeader(
    summarySheet,
    8,
    "LAPORAN REKAPITULASI & KLASIFIKASI E-POIN SISWA",
    `SMK NUSANTARA JAKARTA • EduCore Suite • Dicetak ${printedAtWib} WIB • Total ${rows.length} Catatan`,
  );

  let cursor = 4;
  styleSectionTitleRow(
    summarySheet,
    cursor++,
    8,
    "A. KLASIFIKASI JENIS & STATUS PENGAJUAN E-POIN",
  );
  const metaHeader = summarySheet.getRow(cursor++);
  metaHeader.values = [
    "No",
    "Kategori",
    "Klasifikasi",
    "Jumlah Catatan",
    "Akumulasi Poin",
    "Persentase",
    "Status Data",
    "Keterangan",
  ];
  styleTableHeaderRow(metaHeader);

  const summaryRows = [
    {
      cat: "ACHIEVEMENT",
      label: "Prestasi Terverifikasi",
      count: approvedAchievementCount,
      pts: `+${approvedAchievementPts}`,
      status: "APPROVED",
      desc: "Poin positif penambah skor bersih siswa",
    },
    {
      cat: "VIOLATION",
      label: "Pelanggaran Terverifikasi",
      count: approvedViolationCount,
      pts: `-${approvedViolationPts}`,
      status: "APPROVED",
      desc: "Poin pengurang skor bersih & dasar SP",
    },
    {
      cat: "PENDING",
      label: "Menunggu Verifikasi",
      count: pendingCount,
      pts: "-",
      status: "PENDING",
      desc: "Belum masuk perhitungan skor bersih kanonis",
    },
    {
      cat: "REJECTED",
      label: "Ditolak / Dibatalkan",
      count: rejectedCount,
      pts: "-",
      status: "REJECTED",
      desc: "Tidak dihitung dalam akumulasi E-Poin",
    },
  ];

  summaryRows.forEach((item, idx) => {
    const pct =
      rows.length > 0 ? Math.round((item.count / rows.length) * 1000) / 10 : 0;
    const excelRow = summarySheet.getRow(cursor++);
    excelRow.values = [
      idx + 1,
      item.cat,
      item.label,
      item.count,
      item.pts,
      `${pct}%`,
      item.status,
      item.desc,
    ];
    excelRow.height = 20;
    const statusColors = getStatusCellColors(item.status);
    for (let c = 1; c <= 8; c++) {
      const cell = excelRow.getCell(c);
      cell.border = THIN_BORDER;
      cell.alignment = {
        vertical: "middle",
        horizontal: c === 3 || c === 8 ? "left" : "center",
      };
      if (c === 7) {
        cell.font = { bold: true, color: { argb: statusColors.textArgb } };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: statusColors.fillArgb },
        };
      } else if (idx % 2 === 1) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF8FAFC" },
        };
      }
    }
  });

  cursor += 1;
  styleSectionTitleRow(
    summarySheet,
    cursor++,
    8,
    "B. KLASIFIKASI TINGKAT PEMBINAAN PER SISWA (SKOR BERSIH KANONIS)",
  );
  const stuHeader = summarySheet.getRow(cursor++);
  stuHeader.values = [
    "No",
    "NIS",
    "Nama Siswa",
    "Poin Prestasi (+)",
    "Poin Pelanggaran (-)",
    "Skor Bersih",
    "Pending / Ditolak",
    "Tingkat Pembinaan",
  ];
  styleTableHeaderRow(stuHeader);

  const rankedStudents = Array.from(studentMap.values())
    .map((s) => ({
      ...s,
      ...computeNetScoreAndTier(s.achPts, s.vioPts),
    }))
    .sort((a, b) => a.netScore - b.netScore || a.nis.localeCompare(b.nis, "id"));

  rankedStudents.forEach((stu, idx) => {
    const tierStyle = getGuidanceTierDisplay(stu.guidanceTier);
    const excelRow = summarySheet.getRow(cursor++);
    excelRow.values = [
      idx + 1,
      stu.nis,
      stu.nama,
      stu.achPts,
      stu.vioPts,
      stu.netScore,
      stu.nonApprovedCount,
      tierStyle.label,
    ];
    excelRow.height = 20;
    for (let c = 1; c <= 8; c++) {
      const cell = excelRow.getCell(c);
      cell.border = THIN_BORDER;
      cell.alignment = {
        vertical: "middle",
        horizontal: c === 3 || c === 8 ? "left" : "center",
      };
      if (c === 8) {
        cell.font = { bold: true, color: { argb: tierStyle.textArgb } };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: tierStyle.fillArgb },
        };
      } else if (idx % 2 === 1) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF8FAFC" },
        };
      }
    }
  });

  // SHEET 2: Data E-Poin (Template Rapi)
  const detailSheet = workbook.addWorksheet("Data E-Poin", {
    views: [{ state: "frozen", ySplit: 4 }],
  });
  detailSheet.columns = [
    { key: "no", width: 7 },
    { key: "tanggal", width: 14 },
    { key: "nis", width: 14 },
    { key: "nama", width: 28 },
    { key: "tipe", width: 16 },
    { key: "kategori", width: 28 },
    { key: "poin", width: 10 },
    { key: "status", width: 14 },
    { key: "catatan", width: 40 },
  ];

  applyBannerHeader(
    detailSheet,
    9,
    "DATA DETAIL CATATAN E-POIN SISWA (TEMPLATE RESMI)",
    `SMK NUSANTARA JAKARTA • EduCore Suite • Dicetak ${printedAtWib} WIB • ${rows.length} Baris Data`,
  );

  const detailHeader = detailSheet.getRow(4);
  detailHeader.values = [
    "No",
    "Tanggal",
    "NIS",
    "Nama Siswa",
    "Tipe",
    "Kategori",
    "Poin",
    "Status",
    "Catatan / Keterangan",
  ];
  styleTableHeaderRow(detailHeader);
  detailSheet.autoFilter = "A4:I4";

  if (rows.length === 0) {
    const emptyRow = detailSheet.getRow(5);
    emptyRow.values = ["-", "Tidak ada data E-Poin sesuai filter"];
  } else {
    rows.forEach((r, idx) => {
      const excelRow = detailSheet.getRow(5 + idx);
      excelRow.values = [
        idx + 1,
        r.Tanggal,
        r.NIS,
        r.NamaSiswa,
        r.Tipe,
        r.Kategori,
        r.Poin,
        r.Status,
        r.Catatan,
      ];
      excelRow.height = 20;
      const statusColors = getStatusCellColors(r.Status);
      const isAchievement = r.Tipe === "ACHIEVEMENT";
      for (let c = 1; c <= 9; c++) {
        const cell = excelRow.getCell(c);
        cell.border = THIN_BORDER;
        cell.alignment = {
          vertical: "middle",
          horizontal: c === 4 || c === 6 || c === 9 ? "left" : "center",
          wrapText: true,
        };
        if (c === 5) {
          cell.font = {
            bold: true,
            color: { argb: isAchievement ? "FF166534" : "FF991B1B" },
          };
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: isAchievement ? "FFDCFCE7" : "FFFEE2E2" },
          };
        } else if (c === 8) {
          cell.font = { bold: true, color: { argb: statusColors.textArgb } };
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: statusColors.fillArgb },
          };
        } else if (idx % 2 === 1) {
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF8FAFC" },
          };
        }
      }
    });
  }

  return workbook;
}

async function generateExportBuffer(
  module: ExportModule,
  format: "CSV" | "XLSX",
  rows: Record<string, unknown>[],
): Promise<Buffer> {
  if (format === "CSV") {
    const csv = Papa.unparse(rows.length > 0 ? rows : [{ Info: "Tidak ada data" }]);
    return Buffer.from(csv, "utf8");
  }

  if (module === "ATTENDANCE") {
    const workbook = buildStyledAttendanceWorkbook(rows);
    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }

  if (module === "EPOIN") {
    const workbook = buildStyledEpoinWorkbook(rows);
    const arrayBuffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(arrayBuffer);
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "EduCore Suite — SMK Nusantara Jakarta";
  const sheet = workbook.addWorksheet(module, {
    views: [{ state: "frozen", ySplit: 4 }],
  });

  if (rows.length > 0) {
    const headers = Object.keys(rows[0]!);
    const colWidths = headers.map((h) => {
      const maxVal = rows.reduce(
        (acc, r) => Math.max(acc, String(r[h] ?? "").length),
        h.length,
      );
      return {
        key: h,
        width: Math.min(46, Math.max(15, maxVal + 4)),
      };
    });
    sheet.columns = colWidths;
    applyBannerHeader(
      sheet,
      headers.length,
      MODULE_TITLE_LABELS[module],
      `SMK NUSANTARA JAKARTA • EduCore Suite • Total ${rows.length} Baris Data`,
    );
    const hdrRow = sheet.getRow(4);
    hdrRow.values = headers;
    styleTableHeaderRow(hdrRow);
    const lastLetter = sheet.getColumn(headers.length).letter;
    sheet.autoFilter = `A4:${lastLetter}4`;

    rows.forEach((row, idx) => {
      const excelRow = sheet.getRow(5 + idx);
      excelRow.values = headers.map((h) => (row[h] ?? "") as ExcelJS.CellValue);
      excelRow.height = 20;
      headers.forEach((h, colIdx) => {
        const cell = excelRow.getCell(colIdx + 1);
        cell.border = THIN_BORDER;
        cell.alignment = { vertical: "middle", wrapText: true };
        if (h === "Status") {
          const colors = getStatusCellColors(String(row[h] ?? ""));
          cell.font = { bold: true, color: { argb: colors.textArgb } };
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: colors.fillArgb },
          };
        } else if (idx % 2 === 1) {
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF8FAFC" },
          };
        }
      });
    });
  } else {
    sheet.addRow(["Tidak ada data"]);
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function createExportJob(
  auth: AuthenticatedContext,
  input: CreateExportJobInput,
  ipAddress?: string | null,
) {
  if (auth.roleCode === "SISWA") {
    throw new AppError("FORBIDDEN", "Siswa tidak diizinkan mengekspor laporan");
  }

  const { data: job, error: createErr } = await supabaseAdmin
    .from("ExportJob")
    .insert({
      requestedByUserId: auth.userId,
      module: input.module as ModuleCode,
      format: input.format,
      filters: input.filters as object,
      status: "PROCESSING",
    })
    .select("*")
    .single();

  if (createErr || !job) {
    throw createErr ?? new Error("Failed to create export job");
  }

  try {
    const rows = await queryExportRows(auth, input.module, input.filters);
    const buffer = await generateExportBuffer(
      input.module,
      input.format,
      rows,
    );

    const ext = input.format.toLowerCase();
    const filename = `report-${input.module.toLowerCase()}-${job.id}.${ext}`;
    const saved = await storage.save("exports", filename, buffer);

    const { data: completed, error: updateErr } = await supabaseAdmin
      .from("ExportJob")
      .update({
        status: "COMPLETED",
        fileUrl: saved.key,
        completedAt: new Date().toISOString(),
      })
      .eq("id", job.id)
      .select("*")
      .single();

    if (updateErr || !completed) {
      throw updateErr ?? new Error("Failed to complete export job");
    }

    await recordAuditLog({
      actorUserId: auth.userId,
      actorRole: auth.roleCode,
      module: "REPORTS",
      action: "EXPORT",
      entityType: "ExportJob",
      entityId: job.id,
      newValues: {
        module: input.module,
        format: input.format,
        rowCount: rows.length,
      },
      ipAddress,
    });

    return {
      ...completed,
      downloadUrl: `/api/v1/reports/jobs/${job.id}/download`,
      rowCount: rows.length,
    };
  } catch (err) {
    await supabaseAdmin
      .from("ExportJob")
      .update({
        status: "FAILED",
        errorMessage:
          err instanceof Error ? err.message : "Gagal membuat file ekspor",
      })
      .eq("id", job.id);
    throw err;
  }
}

export async function listExportJobs(
  auth: AuthenticatedContext,
  query: ExportJobListQuery,
) {
  const skip = (query.page - 1) * query.limit;
  const isAdmin = auth.roleCode === "ADMIN" || auth.roleCode === "STAF_TU";

  let q = supabaseAdmin
    .from("ExportJob")
    .select(
      `
      *,
      requestedByUser:User(username, roleCode)
    `,
      { count: "exact" },
    );

  if (!isAdmin) {
    q = q.eq("requestedByUserId", auth.userId);
  }

  const { data, count, error } = await q
    .order("createdAt", { ascending: false })
    .range(skip, skip + query.limit - 1);

  if (error) throw error;

  const items = data ?? [];
  const total = count ?? 0;

  return {
    items: items.map((job) => ({
      ...job,
      downloadUrl:
        job.status === "COMPLETED"
          ? `/api/v1/reports/jobs/${job.id}/download`
          : null,
    })),
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export async function downloadExportJob(
  auth: AuthenticatedContext,
  jobId: string,
) {
  const { data: job, error: findErr } = await supabaseAdmin
    .from("ExportJob")
    .select("*")
    .eq("id", jobId)
    .maybeSingle();

  if (findErr) throw findErr;
  if (!job) {
    throw new AppError("NOT_FOUND", "Job ekspor tidak ditemukan");
  }

  if (
    job.requestedByUserId !== auth.userId &&
    auth.roleCode !== "ADMIN" &&
    auth.roleCode !== "STAF_TU"
  ) {
    throw new AppError(
      "FORBIDDEN",
      "Anda tidak memiliki akses ke file ekspor ini",
    );
  }

  if (job.status !== "COMPLETED" || !job.fileUrl) {
    throw new AppError("VALIDATION_ERROR", "File ekspor belum siap");
  }

  const exists = await storage.exists(job.fileUrl);
  if (!exists) {
    throw new AppError("NOT_FOUND", "File ekspor tidak ditemukan di storage");
  }

  const buffer = await storage.read(job.fileUrl);
  const filename = path.basename(job.fileUrl);
  const mimeType =
    job.format === "XLSX"
      ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : "text/csv; charset=utf-8";

  return { buffer, filename, mimeType };
}
