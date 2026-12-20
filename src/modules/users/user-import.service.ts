import ExcelJS from "exceljs";
import type { Gender, RoleCode } from "@/lib/enums";
import { AppError } from "@/lib/api-response";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import { validateUploadedFile } from "@/lib/storage/magic-bytes";
import { hashPassword } from "@/modules/auth/password.service";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";

export interface BulkAccountPreviewRow {
  rowNumber: number;
  roleCode: RoleCode;
  roleLabel: string;
  username: string;
  fullName: string;
  email: string | null;
  gender: Gender | null;
  className: string | null;
  secondaryId: string | null;
  phone: string | null;
  entryYear: number;
}

export interface BulkAccountRowError {
  rowNumber: number;
  username: string;
  message: string;
}

export interface BulkAccountImportResult {
  dryRun: boolean;
  totalRows: number;
  validCount: number;
  errorCount: number;
  insertedCount: number;
  summaryByRole: Record<RoleCode, number>;
  previewRows: BulkAccountPreviewRow[];
  errors: BulkAccountRowError[];
}

const ROLE_ALIASES: Record<string, { roleCode: RoleCode; label: string }> = {
  SISWA: { roleCode: "SISWA", label: "Siswa" },
  SISWI: { roleCode: "SISWA", label: "Siswi" },
  MURID: { roleCode: "SISWA", label: "Siswa" },
  PESERTA_DIDIK: { roleCode: "SISWA", label: "Siswa" },
  GURU: { roleCode: "GURU", label: "Guru" },
  TEACHER: { roleCode: "GURU", label: "Guru" },
  PENDIDIK: { roleCode: "GURU", label: "Guru" },
  STAF_TU: { roleCode: "STAF_TU", label: "Tendik (Staf TU)" },
  TENDIK: { roleCode: "STAF_TU", label: "Tendik (Staf TU)" },
  TU: { roleCode: "STAF_TU", label: "Tendik (Staf TU)" },
  TATA_USAHA: { roleCode: "STAF_TU", label: "Tendik (Staf TU)" },
  TU_STAFF: { roleCode: "STAF_TU", label: "Tendik (Staf TU)" },
  PEMBINA_ESKUL: { roleCode: "PEMBINA_ESKUL", label: "Pembina Eskul" },
  PEMBINA: { roleCode: "PEMBINA_ESKUL", label: "Pembina Eskul" },
  WAKIL_KEPALA_SEKOLAH: {
    roleCode: "WAKIL_KEPALA_SEKOLAH",
    label: "Wakil Kepala Sekolah",
  },
  WAKIL_KEPALA: {
    roleCode: "WAKIL_KEPALA_SEKOLAH",
    label: "Wakil Kepala Sekolah",
  },
  WAKIL: {
    roleCode: "WAKIL_KEPALA_SEKOLAH",
    label: "Wakil Kepala Sekolah",
  },
  WAKASEK: {
    roleCode: "WAKIL_KEPALA_SEKOLAH",
    label: "Wakil Kepala Sekolah",
  },
  ADMIN: { roleCode: "ADMIN", label: "Kepala Sekolah / Admin" },
  KEPALA_SEKOLAH: { roleCode: "ADMIN", label: "Kepala Sekolah" },
  KEPSEK: { roleCode: "ADMIN", label: "Kepala Sekolah" },
};

function normalizeRoleInput(raw: string): { roleCode: RoleCode; label: string } | null {
  const key = raw
    .trim()
    .toUpperCase()
    .replace(/[\s/()-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return ROLE_ALIASES[key] ?? null;
}

function normalizeGenderInput(raw: string): Gender | null {
  const key = raw.trim().toUpperCase();
  if (!key || key === "-") return null;
  if (key === "L" || key === "MALE" || key === "LAKI-LAKI" || key === "PRIA") {
    return "MALE";
  }
  if (
    key === "P" ||
    key === "FEMALE" ||
    key === "PEREMPUAN" ||
    key === "WANITA" ||
    key === "SISWI"
  ) {
    return "FEMALE";
  }
  return null;
}

function cellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value).trim();
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === "object") {
    if ("text" in value && typeof value.text === "string") {
      return value.text.trim();
    }
    if ("result" in value && value.result !== undefined) {
      return String(value.result).trim();
    }
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((r) => r.text ?? "").join("").trim();
    }
  }
  return String(value).trim();
}

function mapRoleToStaffType(roleCode: RoleCode): string {
  switch (roleCode) {
    case "ADMIN":
      return "KEPALA_SEKOLAH";
    case "WAKIL_KEPALA_SEKOLAH":
      return "WAKASEK";
    case "STAF_TU":
      return "TU_STAFF";
    case "PEMBINA_ESKUL":
      return "PEMBINA";
    case "GURU":
    default:
      return "TEACHER";
  }
}

export async function generateBulkAccountsTemplateXlsx(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "EduCore-Suite SMK Nusantara Jakarta";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Data Akun", {
    views: [{ state: "frozen", ySplit: 4 }],
  });

  sheet.columns = [
    { key: "peran", width: 24 },
    { key: "username", width: 22 },
    { key: "nama_lengkap", width: 30 },
    { key: "password", width: 18 },
    { key: "email", width: 30 },
    { key: "jenis_kelamin", width: 15 },
    { key: "kelas", width: 18 },
    { key: "nisn_atau_nuptk", width: 24 },
    { key: "telepon", width: 18 },
    { key: "tahun_masuk", width: 15 },
  ];

  // Title banner
  sheet.mergeCells("A1:J1");
  const titleCell = sheet.getCell("A1");
  titleCell.value =
    "TEMPLATE IMPOR AKUN MASSAL — EDUCORE SUITE (SMK NUSANTARA JAKARTA)";
  titleCell.font = { name: "Calibri", size: 13, bold: true, color: { argb: "FFFFFFFF" } };
  titleCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF0F2942" },
  };
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  sheet.getRow(1).height = 28;

  sheet.mergeCells("A2:J2");
  const subtitleCell = sheet.getCell("A2");
  subtitleCell.value =
    "Mendukung Siswa, Siswi, Guru, Tendik (Staf TU), Pembina Eskul, Wakil Kepala Sekolah, dan Kepala Sekolah. Isi mulai baris 5 (baris 5–11 adalah contoh siap diedit/hapus).";
  subtitleCell.font = { name: "Calibri", size: 10, italic: true, color: { argb: "FF334155" } };
  subtitleCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFE2E8F0" },
  };
  subtitleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  sheet.getRow(2).height = 22;

  sheet.getRow(3).height = 8;

  const headers = [
    "peran",
    "username",
    "nama_lengkap",
    "password",
    "email",
    "jenis_kelamin",
    "kelas",
    "nisn_atau_nuptk",
    "telepon",
    "tahun_masuk",
  ];
  const headerRow = sheet.getRow(4);
  headerRow.values = headers;
  headerRow.height = 26;
  headerRow.eachCell((cell) => {
    cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF1D4ED8" },
    };
    cell.alignment = { vertical: "middle", horizontal: "center" };
    cell.border = {
      top: { style: "thin", color: { argb: "FF1E3A8A" } },
      bottom: { style: "medium", color: { argb: "FF1E3A8A" } },
      left: { style: "thin", color: { argb: "FF3B82F6" } },
      right: { style: "thin", color: { argb: "FF3B82F6" } },
    };
  });

  const sampleRows: Array<Array<string | number>> = [
    ["SISWA", "2026901", "Andika Pratama", "Siswa@2026", "andika.2026901@smknusantara.sch.id", "L", "X RPL 1", "0109901001", "081234560001", 2026],
    ["SISWI", "2026902", "Nadia Salsabila", "Siswa@2026", "nadia.2026902@smknusantara.sch.id", "P", "X DKV 1", "0109902002", "081234560002", 2026],
    ["GURU", "guru.baru01", "Rudi Hartono, S.Pd.", "Guru@2026", "rudi.hartono@smknusantara.sch.id", "-", "-", "198804122015011001", "081234560003", ""],
    ["TENDIK", "tendik.tu01", "Dewi Lestari, A.Md.", "Tendik@2026", "dewi.tu@smknusantara.sch.id", "-", "-", "199203102019022003", "081234560004", ""],
    ["PEMBINA_ESKUL", "pembina.eskul01", "Hendra Wijaya, S.Or.", "Pembina@2026", "hendra.eskul@smknusantara.sch.id", "-", "-", "", "081234560005", ""],
    ["WAKIL_KEPALA_SEKOLAH", "wakasek.baru01", "Dra. Sri Mulyani, M.Pd.", "Wakasek@2026", "wakasek.kur@smknusantara.sch.id", "-", "-", "197808152006042001", "081234560006", ""],
    ["KEPALA_SEKOLAH", "kepsek.nusantara", "Drs. H. Ahmad Yani, M.M.", "Kepsek@2026", "kepsek@smknusantara.sch.id", "-", "-", "197201021999031002", "081234560007", ""],
  ];

  sampleRows.forEach((vals, idx) => {
    const rowNum = 5 + idx;
    const row = sheet.getRow(rowNum);
    row.values = vals;
    row.height = 21;
    const zebra = idx % 2 === 1 ? "FFF8FAFC" : "FFFFFFFF";
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = { name: "Calibri", size: 10.5, color: { argb: "FF0F172A" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: zebra } };
      cell.alignment = {
        vertical: "middle",
        horizontal:
          colNumber === 1 || colNumber === 6 || colNumber === 10
            ? "center"
            : "left",
      };
      cell.border = {
        top: { style: "thin", color: { argb: "FFCBD5E1" } },
        bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
        left: { style: "thin", color: { argb: "FFCBD5E1" } },
        right: { style: "thin", color: { argb: "FFCBD5E1" } },
      };
    });
  });

  // Add data validations (dropdowns) for rows 5..300
  for (let r = 5; r <= 300; r += 1) {
    sheet.getCell(`A${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [
        '"SISWA,SISWI,GURU,TENDIK,STAF_TU,PEMBINA_ESKUL,WAKIL_KEPALA_SEKOLAH,KEPALA_SEKOLAH,ADMIN"',
      ],
    };
    sheet.getCell(`F${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ['"L,P,-"'],
    };
  }

  sheet.autoFilter = "A4:J4";

  // Sheet 2: Instructions
  const guide = workbook.addWorksheet("Panduan Pengisian");
  guide.columns = [
    { key: "col", width: 24 },
    { key: "req", width: 16 },
    { key: "desc", width: 66 },
  ];

  guide.mergeCells("A1:C1");
  const gTitle = guide.getCell("A1");
  gTitle.value = "PANDUAN PENGISIAN TEMPLATE AKUN MASSAL EDUCORE SUITE";
  gTitle.font = { name: "Calibri", size: 13, bold: true, color: { argb: "FFFFFFFF" } };
  gTitle.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F2942" } };
  gTitle.alignment = { vertical: "middle", indent: 1 };
  guide.getRow(1).height = 28;

  const guideHeader = guide.getRow(3);
  guideHeader.values = ["Nama Kolom", "Sifat", "Keterangan & Format yang Diterima"];
  guideHeader.height = 24;
  guideHeader.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1D4ED8" } };
  });

  const guideRows: Array<[string, string, string]> = [
    [
      "peran",
      "WAJIB",
      "Pilih/ketik: SISWA, SISWI, GURU, TENDIK / STAF_TU, PEMBINA_ESKUL, WAKIL_KEPALA_SEKOLAH / WAKASEK, atau KEPALA_SEKOLAH / ADMIN.",
    ],
    [
      "username",
      "WAJIB",
      "Username unik untuk login (untuk siswa gunakan NIS, untuk guru/tendik gunakan NIP atau username singkat huruf/angka/titik, minimal 3 karakter).",
    ],
    ["nama_lengkap", "WAJIB", "Nama lengkap beserta gelar jika pendidik/pimpinan."],
    [
      "password",
      "WAJIB",
      "Kata sandi awal minimal 6 karakter (di-hash otomatis dengan Argon2id sebelum disimpan ke database).",
    ],
    ["email", "Opsional", "Alamat email sekolah yang unik (kosongkan jika belum ada)."],
    [
      "jenis_kelamin",
      "Siswa Wajib",
      "Isi L (Laki-laki) atau P (Perempuan). Untuk Siswi otomatis diset Perempuan; pegawai boleh '-'.",
    ],
    [
      "kelas",
      "Opsional (Siswa)",
      "Nama kelas aktif persis seperti di sistem, misal: X RPL 1, X DKV 1, XI RPL 1, XI DKV 1.",
    ],
    [
      "nisn_atau_nuptk",
      "Opsional",
      "Untuk SISWA/SISWI disimpan sebagai NISN; untuk Guru/Tendik/Wakasek/Kepsek disimpan sebagai NIP/NUPTK.",
    ],
    ["telepon", "Opsional", "Nomor telepon/WhatsApp aktif."],
    ["tahun_masuk", "Opsional (Siswa)", "Tahun angkatan masuk (contoh: 2026). Default tahun berjalan."],
  ];

  guideRows.forEach((vals, idx) => {
    const row = guide.getRow(4 + idx);
    row.values = vals;
    row.height = 24;
    row.eachCell((cell) => {
      cell.alignment = { vertical: "middle", wrapText: true };
      cell.border = {
        top: { style: "thin", color: { argb: "FFCBD5E1" } },
        bottom: { style: "thin", color: { argb: "FFCBD5E1" } },
        left: { style: "thin", color: { argb: "FFCBD5E1" } },
        right: { style: "thin", color: { argb: "FFCBD5E1" } },
      };
    });
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

interface ParsedCandidateRow {
  rowNumber: number;
  roleCode: RoleCode;
  roleLabel: string;
  username: string;
  fullName: string;
  password: string;
  email: string | null;
  gender: Gender | null;
  className: string | null;
  secondaryId: string | null;
  phone: string | null;
  entryYear: number;
}

export async function importBulkUsersFromFile(
  auth: AuthenticatedContext,
  input: {
    buffer: Buffer;
    filename: string;
    mimeType?: string | null;
    dryRun: boolean;
  },
  ipAddress?: string | null,
): Promise<BulkAccountImportResult> {
  if (auth.roleCode !== "ADMIN") {
    throw new AppError(
      "FORBIDDEN",
      "Hanya Administrator / Kepala Sekolah yang dapat melakukan impor akun massal",
    );
  }

  validateUploadedFile({
    buffer: input.buffer,
    filename: input.filename || "accounts.xlsx",
    claimedMime: input.mimeType,
  });

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(input.buffer as unknown as ArrayBuffer);

  const sheet =
    workbook.getWorksheet("Data Akun") ??
    workbook.worksheets.find((ws) => !/panduan/i.test(ws.name)) ??
    workbook.worksheets[0];

  if (!sheet) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Worksheet 'Data Akun' tidak ditemukan dalam file Excel",
    );
  }

  // Locate header row dynamically (looks for 'peran' and 'username')
  let headerRowIdx = -1;
  const colMap: Record<string, number> = {};

  for (let r = 1; r <= Math.min(sheet.rowCount, 15); r += 1) {
    const row = sheet.getRow(r);
    const detected: Record<string, number> = {};
    row.eachCell((cell, colNumber) => {
      const normalized = cellToString(cell.value)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
      if (normalized) {
        detected[normalized] = colNumber;
      }
    });
    if (
      (detected.peran || detected.role || detected.rolecode) &&
      (detected.username || detected.nis_nip)
    ) {
      headerRowIdx = r;
      Object.assign(colMap, detected);
      break;
    }
  }

  if (headerRowIdx === -1) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Header template tidak sesuai. Gunakan template resmi dengan kolom 'peran', 'username', 'nama_lengkap', dan 'password'.",
    );
  }

  const colPeran = colMap.peran ?? colMap.role ?? colMap.rolecode;
  const colUsername = colMap.username ?? colMap.nis_nip;
  const colNama = colMap.nama_lengkap ?? colMap.nama ?? colMap.fullname;
  const colPassword = colMap.password ?? colMap.kata_sandi;
  const colEmail = colMap.email;
  const colGender = colMap.jenis_kelamin ?? colMap.gender ?? colMap.lp;
  const colKelas = colMap.kelas ?? colMap.class;
  const colSecondary = colMap.nisn_atau_nuptk ?? colMap.nisn ?? colMap.nip ?? colMap.nuptk;
  const colPhone = colMap.telepon ?? colMap.phone ?? colMap.hp;
  const colEntryYear = colMap.tahun_masuk ?? colMap.entryyear;

  if (!colPeran || !colUsername || !colNama || !colPassword) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Kolom wajib (peran, username, nama_lengkap, password) belum lengkap pada file Excel",
    );
  }

  const [existingUsersRes, existingStudentsRes, activeYearRes] = await Promise.all([
    supabaseAdmin
      .from("User")
      .select("username, email")
      .is("deletedAt", null),
    supabaseAdmin
      .from("Student")
      .select("nis")
      .is("deletedAt", null),
    supabaseAdmin
      .from("AcademicYear")
      .select("id")
      .eq("isActive", true)
      .limit(1)
      .maybeSingle(),
  ]);

  if (existingUsersRes.error) throw existingUsersRes.error;
  if (existingStudentsRes.error) throw existingStudentsRes.error;
  if (activeYearRes.error) throw activeYearRes.error;

  const existingUsernames = new Set(
    (existingUsersRes.data ?? []).map((u) => u.username.toLowerCase()),
  );
  const existingEmails = new Set(
    (existingUsersRes.data ?? [])
      .map((u) => u.email?.toLowerCase())
      .filter((e): e is string => Boolean(e)),
  );
  const existingNisSet = new Set(
    (existingStudentsRes.data ?? []).map((s) => s.nis.toLowerCase()),
  );

  const classRoomMap = new Map<string, string>();
  if (activeYearRes.data?.id) {
    const { data: classes } = await supabaseAdmin
      .from("ClassRoom")
      .select("id, name")
      .eq("academicYearId", activeYearRes.data.id);
    for (const c of classes ?? []) {
      classRoomMap.set(c.name.trim().toUpperCase(), c.id);
    }
  }

  const candidates: ParsedCandidateRow[] = [];
  const errors: BulkAccountRowError[] = [];
  const seenUsernames = new Set<string>();
  const seenEmails = new Set<string>();
  const currentYear = new Date().getFullYear();

  let totalRows = 0;

  for (let r = headerRowIdx + 1; r <= sheet.rowCount; r += 1) {
    const row = sheet.getRow(r);
    const rawRole = cellToString(row.getCell(colPeran).value);
    const rawUsername = cellToString(row.getCell(colUsername).value);
    const rawNama = cellToString(row.getCell(colNama).value);
    const rawPassword = cellToString(row.getCell(colPassword).value);
    const rawEmail = colEmail ? cellToString(row.getCell(colEmail).value) : "";
    const rawGender = colGender ? cellToString(row.getCell(colGender).value) : "";
    const rawClass = colKelas ? cellToString(row.getCell(colKelas).value) : "";
    const rawSecondary = colSecondary ? cellToString(row.getCell(colSecondary).value) : "";
    const rawPhone = colPhone ? cellToString(row.getCell(colPhone).value) : "";
    const rawEntryYear = colEntryYear ? cellToString(row.getCell(colEntryYear).value) : "";

    if (!rawRole && !rawUsername && !rawNama && !rawPassword) {
      continue;
    }

    totalRows += 1;

    const normalizedRole = normalizeRoleInput(rawRole);
    if (!normalizedRole) {
      errors.push({
        rowNumber: r,
        username: rawUsername || "-",
        message: `Peran '${rawRole}' tidak dikenali (gunakan SISWA, SISWI, GURU, TENDIK, PEMBINA_ESKUL, WAKASEK, atau KEPALA_SEKOLAH)`,
      });
      continue;
    }

    if (!rawUsername || rawUsername.length < 3 || /\s/.test(rawUsername)) {
      errors.push({
        rowNumber: r,
        username: rawUsername || "-",
        message: "Username wajib minimal 3 karakter dan tanpa spasi",
      });
      continue;
    }

    if (!rawNama || rawNama.length < 2) {
      errors.push({
        rowNumber: r,
        username: rawUsername,
        message: "Nama lengkap wajib diisi",
      });
      continue;
    }

    if (!rawPassword || rawPassword.length < 6) {
      errors.push({
        rowNumber: r,
        username: rawUsername,
        message: "Kata sandi awal minimal 6 karakter",
      });
      continue;
    }

    const unameLower = rawUsername.toLowerCase();
    if (existingUsernames.has(unameLower) || seenUsernames.has(unameLower)) {
      errors.push({
        rowNumber: r,
        username: rawUsername,
        message: "Username sudah terdaftar atau duplikat di file",
      });
      continue;
    }
    if (normalizedRole.roleCode === "SISWA" && existingNisSet.has(unameLower)) {
      errors.push({
        rowNumber: r,
        username: rawUsername,
        message: `NIS '${rawUsername}' sudah terdaftar di data siswa`,
      });
      continue;
    }

    const emailNormalized = rawEmail ? rawEmail.trim().toLowerCase() : null;
    if (emailNormalized) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalized)) {
        errors.push({
          rowNumber: r,
          username: rawUsername,
          message: `Format email '${rawEmail}' tidak valid`,
        });
        continue;
      }
      if (existingEmails.has(emailNormalized) || seenEmails.has(emailNormalized)) {
        errors.push({
          rowNumber: r,
          username: rawUsername,
          message: `Email '${emailNormalized}' sudah terdaftar atau duplikat di file`,
        });
        continue;
      }
    }

    let gender = normalizeGenderInput(rawGender);
    if (normalizedRole.roleCode === "SISWA") {
      if (!gender && rawRole.trim().toUpperCase().includes("SISWI")) {
        gender = "FEMALE";
      }
      if (!gender) {
        gender = "MALE";
      }
    }

    const cleanClass =
      rawClass && rawClass !== "-" ? rawClass.trim() : null;
    if (
      normalizedRole.roleCode === "SISWA" &&
      cleanClass &&
      !classRoomMap.has(cleanClass.toUpperCase())
    ) {
      errors.push({
        rowNumber: r,
        username: rawUsername,
        message: `Kelas '${cleanClass}' tidak ditemukan pada tahun ajaran aktif`,
      });
      continue;
    }

    const parsedYear = Number(rawEntryYear);
    const entryYear =
      Number.isInteger(parsedYear) && parsedYear >= 2000 && parsedYear <= currentYear + 1
        ? parsedYear
        : currentYear;

    seenUsernames.add(unameLower);
    if (emailNormalized) seenEmails.add(emailNormalized);

    candidates.push({
      rowNumber: r,
      roleCode: normalizedRole.roleCode,
      roleLabel: normalizedRole.label,
      username: rawUsername.trim(),
      fullName: rawNama.trim(),
      password: rawPassword,
      email: emailNormalized,
      gender,
      className: cleanClass,
      secondaryId: rawSecondary && rawSecondary !== "-" ? rawSecondary.trim() : null,
      phone: rawPhone && rawPhone !== "-" ? rawPhone.trim() : null,
      entryYear,
    });
  }

  const summaryByRole: Record<RoleCode, number> = {
    SISWA: 0,
    GURU: 0,
    STAF_TU: 0,
    PEMBINA_ESKUL: 0,
    WAKIL_KEPALA_SEKOLAH: 0,
    ADMIN: 0,
  };
  for (const c of candidates) {
    summaryByRole[c.roleCode] += 1;
  }

  const previewRows: BulkAccountPreviewRow[] = candidates.slice(0, 50).map((c) => ({
    rowNumber: c.rowNumber,
    roleCode: c.roleCode,
    roleLabel: c.roleLabel,
    username: c.username,
    fullName: c.fullName,
    email: c.email,
    gender: c.gender,
    className: c.className,
    secondaryId: c.secondaryId,
    phone: c.phone,
    entryYear: c.entryYear,
  }));

  if (input.dryRun) {
    return {
      dryRun: true,
      totalRows,
      validCount: candidates.length,
      errorCount: errors.length,
      insertedCount: 0,
      summaryByRole,
      previewRows,
      errors,
    };
  }

  if (candidates.length === 0 || errors.length > 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      errors[0]?.message
        ? `Impor dibatalkan (${errors.length} baris bermasalah). Baris ${errors[0].rowNumber}: ${errors[0].message}`
        : "Tidak ada data akun valid untuk diimpor",
    );
  }

  const hashedCandidates = await Promise.all(
    candidates.map(async (c) => ({
      ...c,
      passwordHash: await hashPassword(c.password),
    })),
  );

  const insertedCount = await withPgTransaction(async (client) => {
    let count = 0;

    for (const item of hashedCandidates) {
      const userRes = await client.query<{ id: string }>(
        `INSERT INTO "User" ("username", "email", "passwordHash", "roleCode", "isActive")
         VALUES ($1, $2, $3, $4, true)
         RETURNING id`,
        [item.username, item.email, item.passwordHash, item.roleCode],
      );
      const userId = userRes.rows[0]!.id;

      if (item.roleCode === "SISWA") {
        const studentRes = await client.query<{ id: string }>(
          `INSERT INTO "Student" ("userId", "nis", "nisn", "fullName", "gender", "phone", "entryYear", "status")
           VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE')
           RETURNING id`,
          [
            userId,
            item.username,
            item.secondaryId,
            item.fullName,
            item.gender ?? "MALE",
            item.phone,
            item.entryYear,
          ],
        );
        const studentId = studentRes.rows[0]!.id;

        if (item.className && activeYearRes.data?.id) {
          const matchedClassId = classRoomMap.get(item.className.toUpperCase());
          if (matchedClassId) {
            await client.query(
              `INSERT INTO "ClassEnrollment" ("studentId", "classRoomId", "academicYearId", "isActive")
               VALUES ($1, $2, $3, true)`,
              [studentId, matchedClassId, activeYearRes.data.id],
            );
          }
        }
      } else {
        await client.query(
          `INSERT INTO "TeacherStaff" ("userId", "nip", "fullName", "staffType", "phone", "email", "isActive")
           VALUES ($1, $2, $3, $4, $5, $6, true)`,
          [
            userId,
            item.secondaryId,
            item.fullName,
            mapRoleToStaffType(item.roleCode),
            item.phone,
            item.email,
          ],
        );
      }

      count += 1;
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'USERS_ROLES', 'BULK_IMPORT_ACCOUNTS', 'User', 'bulk_import', $3::jsonb, $4)`,
      [
        auth.userId,
        auth.roleCode,
        JSON.stringify({
          insertedCount: count,
          summaryByRole,
          filename: input.filename,
        }),
        ipAddress ?? null,
      ],
    );

    return count;
  });

  return {
    dryRun: false,
    totalRows,
    validCount: candidates.length,
    errorCount: 0,
    insertedCount,
    summaryByRole,
    previewRows,
    errors: [],
  };
}
