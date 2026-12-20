import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import argon2 from "argon2";
import {
  RoleCode,
  ModuleCode,
  PointType,
  Gender,
  StudentStatus,
  ApprovalStatus,
  GuidanceTier,
  SanctionStatus,
  AttendanceScope,
  AttendanceStatus,
  QuestionType,
  ExamStatus,
  AttemptStatus,
  JournalStatus,
  ReportCardStatus,
  LetterDirection,
  AppealStatus,
} from "../src/lib/enums";

function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    let val = line.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

const ACTIONS = [
  "READ",
  "CREATE",
  "UPDATE",
  "DELETE",
  "APPROVE",
  "EXPORT",
] as const;
type ActionCode = (typeof ACTIONS)[number];

const RBAC_MATRIX: Record<RoleCode, Partial<Record<ModuleCode, ActionCode[]>>> = {
  SISWA: {
    DASHBOARD: ["READ"],
    STUDENTS: ["READ"],
    EPOIN: ["READ"],
    ATTENDANCE: ["READ"],
    CBT: ["READ"],
    ERAPOR: ["READ"],
    ESURAT: ["READ"],
    NOTIFICATIONS: ["READ"],
  },
  GURU: {
    DASHBOARD: ["READ"],
    STUDENTS: ["READ"],
    EPOIN: ["READ", "CREATE"],
    ATTENDANCE: ["READ", "CREATE", "UPDATE"],
    CBT: ["READ", "CREATE", "UPDATE", "DELETE"],
    EJOURNAL: ["READ", "CREATE", "UPDATE"],
    ERAPOR: ["READ", "CREATE", "UPDATE"],
    ESURAT: ["READ"],
    NOTIFICATIONS: ["READ", "CREATE"],
    REPORTS: ["READ", "EXPORT"],
    EDUCORE_AI: ["READ", "CREATE"],
  },
  STAF_TU: {
    DASHBOARD: ["READ"],
    STUDENTS: ["READ", "CREATE", "UPDATE", "EXPORT"],
    TEACHERS: ["READ", "CREATE", "UPDATE"],
    EPOIN: ["READ", "EXPORT"],
    ATTENDANCE: ["READ", "EXPORT"],
    CBT: ["READ"],
    EJOURNAL: ["READ"],
    ERAPOR: ["READ", "EXPORT"],
    ESURAT: ["READ", "CREATE", "UPDATE", "EXPORT"],
    BUKU_INDUK: ["READ", "CREATE", "UPDATE", "EXPORT"],
    NOTIFICATIONS: ["READ", "CREATE"],
    SETTINGS: ["READ"],
    REPORTS: ["READ", "EXPORT"],
    EDUCORE_AI: ["READ", "CREATE"],
  },
  WAKIL_KEPALA_SEKOLAH: {
    DASHBOARD: ["READ"],
    STUDENTS: ["READ"],
    TEACHERS: ["READ"],
    EPOIN: ["READ", "CREATE", "UPDATE", "APPROVE", "EXPORT"],
    ATTENDANCE: ["READ", "CREATE", "UPDATE", "EXPORT"],
    CBT: ["READ"],
    EJOURNAL: ["READ", "APPROVE"],
    ERAPOR: ["READ"],
    ESURAT: ["READ", "CREATE"],
    BUKU_INDUK: ["READ"],
    NOTIFICATIONS: ["READ", "CREATE"],
    REPORTS: ["READ", "EXPORT"],
    EDUCORE_AI: ["READ", "CREATE", "APPROVE", "EXPORT"],
  },
  PEMBINA_ESKUL: {
    DASHBOARD: ["READ"],
    STUDENTS: ["READ"],
    EPOIN: ["READ", "CREATE"],
    ATTENDANCE: ["READ"],
    EJOURNAL: ["READ", "CREATE"],
    NOTIFICATIONS: ["READ", "CREATE"],
    REPORTS: ["READ", "EXPORT"],
    EDUCORE_AI: ["READ", "CREATE"],
  },
  ADMIN: {
    DASHBOARD: ["READ"],
    STUDENTS: ["READ", "CREATE", "UPDATE", "DELETE", "EXPORT"],
    TEACHERS: ["READ", "CREATE", "UPDATE", "DELETE"],
    EPOIN: ["READ", "CREATE", "UPDATE", "DELETE", "APPROVE", "EXPORT"],
    ATTENDANCE: ["READ", "CREATE", "UPDATE", "DELETE", "EXPORT"],
    CBT: ["READ", "CREATE", "UPDATE", "DELETE", "EXPORT"],
    EJOURNAL: ["READ", "CREATE", "UPDATE", "DELETE", "APPROVE", "EXPORT"],
    ERAPOR: ["READ", "CREATE", "UPDATE", "DELETE", "APPROVE", "EXPORT"],
    ESURAT: ["READ", "CREATE", "UPDATE", "DELETE", "EXPORT"],
    BUKU_INDUK: ["READ", "CREATE", "UPDATE", "DELETE", "EXPORT"],
    NOTIFICATIONS: ["READ", "CREATE", "UPDATE", "DELETE"],
    USERS_ROLES: ["READ", "CREATE", "UPDATE", "DELETE"],
    SETTINGS: ["READ", "CREATE", "UPDATE"],
    REPORTS: ["READ", "EXPORT"],
    EDUCORE_AI: ["READ", "CREATE", "APPROVE", "EXPORT"],
  },
};

async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
}

function assertNoError<T>(
  res: { data: T; error: { message: string } | null },
  context: string
): NonNullable<T> {
  if (res.error) {
    throw new Error(`${context}: ${res.error.message}`);
  }
  if (res.data === null || res.data === undefined) {
    throw new Error(`${context}: empty response data`);
  }
  return res.data as NonNullable<T>;
}

/** Generate a deterministic UUID v4-formatted string from a stable key for idempotent seeding. */
function deterministicUuid(key: string): string {
  const hash = crypto.createHash("sha256").update(`educore:${key}`).digest();
  const bytes = Uint8Array.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Buffer.from(bytes).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function daysOffsetIso(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString();
}

function daysOffsetDate(days: number): string {
  return daysOffsetIso(days).slice(0, 10);
}

async function main() {
  const { supabaseAdmin } = await import("../src/lib/db");

  console.log("Seeding EduCore Suite database via Supabase...");

  // 1. Seed Permissions (15 modules x 6 actions)
  const modules = Object.values(ModuleCode);
  const permissionRows = modules.flatMap((mod) =>
    ACTIONS.map((action) => ({ module: mod, action }))
  );

  const perms = assertNoError(
    await supabaseAdmin
      .from("Permission")
      .upsert(permissionRows, { onConflict: "module,action" })
      .select("id, module, action"),
    "Upsert Permission"
  );

  const permissionMap = new Map<string, string>();
  for (const p of perms) {
    permissionMap.set(`${p.module}:${p.action}`, p.id);
  }

  // 2. Seed RolePermission Matrix
  const rolePermRows: Array<{ roleCode: RoleCode; permissionId: string }> = [];
  for (const roleCode of Object.values(RoleCode)) {
    const roleModules = RBAC_MATRIX[roleCode];
    for (const [mod, actions] of Object.entries(roleModules)) {
      if (!actions) continue;
      for (const action of actions) {
        const permissionId = permissionMap.get(`${mod}:${action}`);
        if (permissionId) {
          rolePermRows.push({ roleCode, permissionId });
        }
      }
    }
  }

  assertNoError(
    await supabaseAdmin
      .from("RolePermission")
      .upsert(rolePermRows, { onConflict: "roleCode,permissionId" })
      .select("id"),
    "Upsert RolePermission"
  );

  // Clean up deprecated E-Voting data & EVOTING RBAC permissions if present
  assertNoError(
    await supabaseAdmin
      .from("VoteBallot")
      .delete()
      .neq("id", "00000000-0000-0000-0000-000000000000")
      .select("id"),
    "Cleanup VoteBallot"
  );
  assertNoError(
    await supabaseAdmin
      .from("ElectionCandidate")
      .delete()
      .neq("id", "00000000-0000-0000-0000-000000000000")
      .select("id"),
    "Cleanup ElectionCandidate"
  );
  assertNoError(
    await supabaseAdmin
      .from("Election")
      .delete()
      .neq("id", "00000000-0000-0000-0000-000000000000")
      .select("id"),
    "Cleanup Election"
  );
  const oldEvotingPerms = assertNoError(
    await supabaseAdmin
      .from("Permission")
      .select("id")
      .eq("module", "EVOTING"),
    "Find EVOTING Permissions"
  );
  if (oldEvotingPerms.length > 0) {
    const permIds = oldEvotingPerms.map((p) => p.id);
    assertNoError(
      await supabaseAdmin
        .from("RolePermission")
        .delete()
        .in("permissionId", permIds)
        .select("id"),
      "Cleanup EVOTING RolePermission"
    );
    assertNoError(
      await supabaseAdmin
        .from("Permission")
        .delete()
        .in("id", permIds)
        .select("id"),
      "Cleanup EVOTING Permission"
    );
  }

  // 3. Seed Default SchoolSetting
  assertNoError(
    await supabaseAdmin
      .from("SchoolSetting")
      .upsert(
        {
          id: "default",
          schoolName: "SMK Nusantara Jakarta",
          npsn: "20260001",
          address: "Jl. Pendidikan Merdeka No. 1, Jakarta",
          phone: "(021) 555-0123",
          email: "info@smknusantara-jkt.sch.id",
          principalName: "Dr. Hendra Wijaya, M.Pd.",
          principalNip: "197504122000031002",
          logoUrl: "/images/smk-nusantara-logo.svg",
          epoinResetPolicy: "RESET_ANNUAL",
          defaultAccent: "indigo",
        },
        { onConflict: "id" }
      )
      .select("id")
      .single(),
    "Upsert SchoolSetting"
  );

  // 4. Seed Active AcademicYear 2026/2027 & Semesters 1/2
  const academicYear = assertNoError(
    await supabaseAdmin
      .from("AcademicYear")
      .upsert(
        {
          name: "2026/2027",
          startDate: "2026-07-13T00:00:00.000Z",
          endDate: "2027-06-25T23:59:59.000Z",
          isActive: true,
        },
        { onConflict: "name" }
      )
      .select("id, name")
      .single(),
    "Upsert AcademicYear"
  );

  const semesters = assertNoError(
    await supabaseAdmin
      .from("Semester")
      .upsert(
        [
          {
            academicYearId: academicYear.id,
            number: 1,
            name: "Ganjil",
            isActive: true,
          },
          {
            academicYearId: academicYear.id,
            number: 2,
            name: "Genap",
            isActive: false,
          },
        ],
        { onConflict: "academicYearId,number" }
      )
      .select("id, number, name"),
    "Upsert Semester"
  );

  const semesterMap = new Map<number, { id: string; name: string }>();
  for (const s of semesters) {
    semesterMap.set(s.number, { id: s.id, name: s.name });
  }
  const sem1 = semesterMap.get(1)!;
  const sem2 = semesterMap.get(2)!;

  // 5. Seed Majors
  const majorsData = [
    { code: "RPL", name: "Rekayasa Perangkat Lunak" },
    { code: "TKJ", name: "Teknik Komputer dan Jaringan" },
    { code: "DKV", name: "Desain Komunikasi Visual" },
  ];

  const majors = assertNoError(
    await supabaseAdmin
      .from("Major")
      .upsert(majorsData, { onConflict: "code" })
      .select("id, code, name"),
    "Upsert Major"
  );

  const majorMap = new Map<string, { id: string; name: string }>();
  for (const m of majors) {
    majorMap.set(m.code, { id: m.id, name: m.name });
  }

  // 6. Seed ClassRooms (including 4 target classes: X RPL 1, X DKV 1, XI RPL 1, XI DKV 1)
  const classRoomsData = [
    {
      name: "X RPL 1",
      gradeLevel: 10,
      majorId: majorMap.get("RPL")!.id,
      academicYearId: academicYear.id,
    },
    {
      name: "X DKV 1",
      gradeLevel: 10,
      majorId: majorMap.get("DKV")!.id,
      academicYearId: academicYear.id,
    },
    {
      name: "XI RPL 1",
      gradeLevel: 11,
      majorId: majorMap.get("RPL")!.id,
      academicYearId: academicYear.id,
    },
    {
      name: "XI DKV 1",
      gradeLevel: 11,
      majorId: majorMap.get("DKV")!.id,
      academicYearId: academicYear.id,
    },
    {
      name: "XII RPL 1",
      gradeLevel: 12,
      majorId: majorMap.get("RPL")!.id,
      academicYearId: academicYear.id,
    },
    {
      name: "XI TKJ 1",
      gradeLevel: 11,
      majorId: majorMap.get("TKJ")!.id,
      academicYearId: academicYear.id,
    },
  ];

  const classRooms = assertNoError(
    await supabaseAdmin
      .from("ClassRoom")
      .upsert(classRoomsData, { onConflict: "name,academicYearId" })
      .select("id, name, gradeLevel, majorId"),
    "Upsert ClassRoom"
  );

  const classRoomMap = new Map<
    string,
    { id: string; name: string; gradeLevel: number; majorId: string }
  >();
  for (const c of classRooms) {
    classRoomMap.set(c.name, c);
  }

  // 7. Seed Subjects (12 SMK Subjects)
  const subjectsData = [
    { code: "MTK", name: "Matematika", kkm: 75 },
    { code: "BIN", name: "Bahasa Indonesia", kkm: 75 },
    { code: "BING", name: "Bahasa Inggris", kkm: 75 },
    { code: "PWB", name: "Pemrograman Web & Perangkat Bergerak", kkm: 78 },
    { code: "BASDAT", name: "Basis Data", kkm: 78 },
    { code: "PBO", name: "Pemrograman Berorientasi Objek", kkm: 78 },
    { code: "PKK", name: "Produk Kreatif & Kewirausahaan", kkm: 75 },
    { code: "INF", name: "Informatika", kkm: 75 },
    { code: "PAI", name: "Pendidikan Agama Islam", kkm: 75 },
    { code: "PPKN", name: "Pendidikan Pancasila & Kewarganegaraan", kkm: 75 },
    { code: "PJOK", name: "Pendidikan Jasmani, Olahraga & Kesehatan", kkm: 75 },
    { code: "SEJ", name: "Sejarah Indonesia", kkm: 75 },
  ];

  const subjects = assertNoError(
    await supabaseAdmin
      .from("Subject")
      .upsert(subjectsData, { onConflict: "code" })
      .select("id, code, name, kkm"),
    "Upsert Subject"
  );

  const subjectMap = new Map<string, { id: string; code: string; name: string; kkm: number }>();
  for (const sub of subjects) {
    subjectMap.set(sub.code, sub);
  }

  // 8. Seed Sample PointCategory Catalog (Prestasi & Pelanggaran)
  const pointCategories = [
    {
      code: "PRES-01",
      name: "Juara 1 Lomba Tingkat Nasional",
      type: PointType.ACHIEVEMENT,
      points: 50,
      description:
        "Meraih Juara 1 kompetisi akademik/non-akademik tingkat nasional",
    },
    {
      code: "PRES-02",
      name: "Juara Lomba Tingkat Provinsi/Kota",
      type: PointType.ACHIEVEMENT,
      points: 30,
      description:
        "Meraih podium pada kompetisi resmi tingkat kota/provinsi",
    },
    {
      code: "PRES-03",
      name: "Aktif Kepengurusan OSIS / Ekstrakurikuler",
      type: PointType.ACHIEVEMENT,
      points: 15,
      description:
        "Kontribusi aktif dalam kepanitiaan atau organisasi sekolah",
    },
    {
      code: "PRES-04",
      name: "Kehadiran Penuh 1 Bulan Tanpa Terlambat",
      type: PointType.ACHIEVEMENT,
      points: 10,
      description:
        "Rekam absensi 100% hadir tepat waktu selama 1 bulan penuh",
    },
    {
      code: "PEL-01",
      name: "Terlambat Masuk Sekolah (> 15 Menit)",
      type: PointType.VIOLATION,
      points: 5,
      description:
        "Datang melewati batas toleransi keterlambatan gerbang sekolah",
    },
    {
      code: "PEL-02",
      name: "Atribut Seragam Tidak Lengkap",
      type: PointType.VIOLATION,
      points: 5,
      description: "Tidak memakai dasi, ikat pinggang, atau badge sekolah",
    },
    {
      code: "PEL-03",
      name: "Membolos / Meninggalkan Kelas Tanpa Izin",
      type: PointType.VIOLATION,
      points: 20,
      description:
        "Tidak berada di kelas saat jam pelajaran tanpa surat izin resmi",
    },
    {
      code: "PEL-04",
      name: "Merusak Fasilitas Sekolah",
      type: PointType.VIOLATION,
      points: 30,
      description: "Vandalisme atau perusakan sarana prasarana sekolah",
    },
    {
      code: "PEL-05",
      name: "Perkelahian / Intimidasi (Bullying)",
      type: PointType.VIOLATION,
      points: 50,
      description:
        "Tindakan kekerasan fisik atau verbal terhadap warga sekolah",
    },
  ];

  const savedPointCategories = assertNoError(
    await supabaseAdmin
      .from("PointCategory")
      .upsert(pointCategories, { onConflict: "code" })
      .select("id, code, type, points"),
    "Upsert PointCategory"
  );

  const pointCategoryMap = new Map<
    string,
    { id: string; code: string; type: PointType; points: number }
  >();
  for (const pc of savedPointCategories) {
    pointCategoryMap.set(pc.code, pc as { id: string; code: string; type: PointType; points: number });
  }

  // 9. Seed Staff & Teacher Accounts (Argon2id hashed)
  const demoPasswordHash = await hashPassword("EduCore2026!");

  const adminUser = assertNoError(
    await supabaseAdmin
      .from("User")
      .upsert(
        {
          username: "admin",
          email: "admin@educore.sch.id",
          passwordHash: demoPasswordHash,
          roleCode: RoleCode.ADMIN,
          isActive: true,
        },
        { onConflict: "username" }
      )
      .select("id")
      .single(),
    "Upsert admin user"
  );

  // Dedicated Server Operations & Telemetry Monitor Account
  assertNoError(
    await supabaseAdmin
      .from("User")
      .upsert(
        {
          username: "server_ops",
          email: "server-ops@educore.sch.id",
          passwordHash: demoPasswordHash,
          roleCode: RoleCode.ADMIN,
          isActive: true,
        },
        { onConflict: "username" }
      )
      .select("id")
      .single(),
    "Upsert server_ops account"
  );

  const staffSpecs = [
    {
      username: "198501012010011001",
      email: "budi.santoso@educore.sch.id",
      roleCode: RoleCode.GURU,
      nip: "198501012010011001",
      nuptk: "1234567890123456",
      fullName: "Budi Santoso, S.Kom., M.T.",
      staffType: "TEACHER",
      phone: "081234567801",
      homeroomClass: "XI RPL 1",
    },
    {
      username: "198705102011012002",
      email: "ratna.dewi@educore.sch.id",
      roleCode: RoleCode.GURU,
      nip: "198705102011012002",
      nuptk: "2234567890123457",
      fullName: "Ratna Dewi, S.Pd.",
      staffType: "TEACHER",
      phone: "081234567805",
      homeroomClass: "X RPL 1",
    },
    {
      username: "199102142016011006",
      email: "dimas.prasetyo@educore.sch.id",
      roleCode: RoleCode.GURU,
      nip: "199102142016011006",
      nuptk: "3234567890123458",
      fullName: "Dimas Prasetyo, S.Ds.",
      staffType: "TEACHER",
      phone: "081234567806",
      homeroomClass: "X DKV 1",
    },
    {
      username: "198908222014022007",
      email: "sari.kusuma@educore.sch.id",
      roleCode: RoleCode.GURU,
      nip: "198908222014022007",
      nuptk: "4234567890123459",
      fullName: "Sari Kusuma, M.Kom.",
      staffType: "TEACHER",
      phone: "081234567807",
      homeroomClass: "XI DKV 1",
    },
    {
      username: "198803152012012003",
      email: "siti.aminah@educore.sch.id",
      roleCode: RoleCode.STAF_TU,
      nip: "198803152012012003",
      nuptk: null,
      fullName: "Siti Aminah, S.E.",
      staffType: "TU_STAFF",
      phone: "081234567802",
      homeroomClass: null,
    },
    {
      username: "198207202009021004",
      email: "ahmad.fauzi@educore.sch.id",
      roleCode: RoleCode.GURU,
      nip: "198207202009021004",
      nuptk: null,
      fullName: "Ahmad Fauzi, S.Pd.",
      staffType: "PIKET",
      phone: "081234567803",
      homeroomClass: null,
    },
    {
      username: "199011052015031005",
      email: "rizky.pratama@educore.sch.id",
      roleCode: RoleCode.PEMBINA_ESKUL,
      nip: "199011052015031005",
      nuptk: null,
      fullName: "Rizky Pratama, S.Pd.",
      staffType: "PEMBINA",
      phone: "081234567804",
      homeroomClass: null,
    },
    {
      username: "197905122005011008",
      email: "wahyu.pratama@educore.sch.id",
      roleCode: RoleCode.WAKIL_KEPALA_SEKOLAH,
      nip: "197905122005011008",
      nuptk: "5234567890123460",
      fullName: "Drs. Wahyu Pratama, M.Pd.",
      staffType: "PIKET",
      phone: "081234567808",
      homeroomClass: null,
    },
  ];

  const staffByUsername = new Map<
    string,
    { userId: string; staffId: string; fullName: string }
  >();

  for (const sp of staffSpecs) {
    const u = assertNoError(
      await supabaseAdmin
        .from("User")
        .upsert(
          {
            username: sp.username,
            email: sp.email,
            passwordHash: demoPasswordHash,
            roleCode: sp.roleCode,
            isActive: true,
          },
          { onConflict: "username" }
        )
        .select("id")
        .single(),
      `Upsert user ${sp.username}`
    );

    const st = assertNoError(
      await supabaseAdmin
        .from("TeacherStaff")
        .upsert(
          {
            userId: u.id,
            nip: sp.nip,
            nuptk: sp.nuptk,
            fullName: sp.fullName,
            staffType: sp.staffType,
            phone: sp.phone,
            email: sp.email,
          },
          { onConflict: "userId" }
        )
        .select("id")
        .single(),
      `Upsert TeacherStaff ${sp.username}`
    );

    staffByUsername.set(sp.username, {
      userId: u.id,
      staffId: st.id,
      fullName: sp.fullName,
    });

    if (sp.homeroomClass) {
      const cls = classRoomMap.get(sp.homeroomClass);
      if (cls) {
        const updateRes = await supabaseAdmin
          .from("ClassRoom")
          .update({ homeroomTeacherId: st.id })
          .eq("id", cls.id);
        if (updateRes.error) {
          throw new Error(
            `Update homeroomTeacherId (${sp.homeroomClass}): ${updateRes.error.message}`
          );
        }
      }
    }
  }

  const guruBudi = staffByUsername.get("198501012010011001")!;
  const guruRatna = staffByUsername.get("198705102011012002")!;
  const guruDimas = staffByUsername.get("199102142016011006")!;
  const guruSari = staffByUsername.get("198908222014022007")!;
  const stafTuSiti = staffByUsername.get("198803152012012003")!;
  const piketAhmad = staffByUsername.get("198207202009021004")!;
  const pembinaRizky = staffByUsername.get("199011052015031005")!;

  // 10. Seed TeachingAssignments across 12 SMK subjects for all 4 target classes (7-10 mapel per class)
  const assignmentSpecs: Array<{
    key: string;
    teacherNip: string;
    subjectCode: string;
    className: string;
  }> = [
    // X RPL 1 (8 mapel)
    { key: "XRPL1-MTK", teacherNip: "198705102011012002", subjectCode: "MTK", className: "X RPL 1" },
    { key: "XRPL1-BIN", teacherNip: "198705102011012002", subjectCode: "BIN", className: "X RPL 1" },
    { key: "XRPL1-BING", teacherNip: "199102142016011006", subjectCode: "BING", className: "X RPL 1" },
    { key: "XRPL1-PWB", teacherNip: "198501012010011001", subjectCode: "PWB", className: "X RPL 1" },
    { key: "XRPL1-INF", teacherNip: "198501012010011001", subjectCode: "INF", className: "X RPL 1" },
    { key: "XRPL1-PAI", teacherNip: "199102142016011006", subjectCode: "PAI", className: "X RPL 1" },
    { key: "XRPL1-PPKN", teacherNip: "198908222014022007", subjectCode: "PPKN", className: "X RPL 1" },
    { key: "XRPL1-PJOK", teacherNip: "199011052015031005", subjectCode: "PJOK", className: "X RPL 1" },
    // X DKV 1 (7 mapel)
    { key: "XDKV1-MTK", teacherNip: "198705102011012002", subjectCode: "MTK", className: "X DKV 1" },
    { key: "XDKV1-BIN", teacherNip: "198705102011012002", subjectCode: "BIN", className: "X DKV 1" },
    { key: "XDKV1-BING", teacherNip: "199102142016011006", subjectCode: "BING", className: "X DKV 1" },
    { key: "XDKV1-PWB", teacherNip: "198908222014022007", subjectCode: "PWB", className: "X DKV 1" },
    { key: "XDKV1-INF", teacherNip: "198501012010011001", subjectCode: "INF", className: "X DKV 1" },
    { key: "XDKV1-SEJ", teacherNip: "199102142016011006", subjectCode: "SEJ", className: "X DKV 1" },
    { key: "XDKV1-PJOK", teacherNip: "199011052015031005", subjectCode: "PJOK", className: "X DKV 1" },
    // XI RPL 1 (9 mapel)
    { key: "XIRPL1-PWB", teacherNip: "198501012010011001", subjectCode: "PWB", className: "XI RPL 1" },
    { key: "XIRPL1-BASDAT", teacherNip: "198501012010011001", subjectCode: "BASDAT", className: "XI RPL 1" },
    { key: "XIRPL1-PBO", teacherNip: "198908222014022007", subjectCode: "PBO", className: "XI RPL 1" },
    { key: "XIRPL1-MTK", teacherNip: "198705102011012002", subjectCode: "MTK", className: "XI RPL 1" },
    { key: "XIRPL1-BIN", teacherNip: "198705102011012002", subjectCode: "BIN", className: "XI RPL 1" },
    { key: "XIRPL1-BING", teacherNip: "199102142016011006", subjectCode: "BING", className: "XI RPL 1" },
    { key: "XIRPL1-PKK", teacherNip: "198908222014022007", subjectCode: "PKK", className: "XI RPL 1" },
    { key: "XIRPL1-PAI", teacherNip: "199102142016011006", subjectCode: "PAI", className: "XI RPL 1" },
    { key: "XIRPL1-PPKN", teacherNip: "198908222014022007", subjectCode: "PPKN", className: "XI RPL 1" },
    // XI DKV 1 (7 mapel)
    { key: "XIDKV1-BING", teacherNip: "199102142016011006", subjectCode: "BING", className: "XI DKV 1" },
    { key: "XIDKV1-BIN", teacherNip: "198705102011012002", subjectCode: "BIN", className: "XI DKV 1" },
    { key: "XIDKV1-MTK", teacherNip: "198705102011012002", subjectCode: "MTK", className: "XI DKV 1" },
    { key: "XIDKV1-PWB", teacherNip: "198908222014022007", subjectCode: "PWB", className: "XI DKV 1" },
    { key: "XIDKV1-PKK", teacherNip: "198908222014022007", subjectCode: "PKK", className: "XI DKV 1" },
    { key: "XIDKV1-PAI", teacherNip: "199102142016011006", subjectCode: "PAI", className: "XI DKV 1" },
    { key: "XIDKV1-SEJ", teacherNip: "199102142016011006", subjectCode: "SEJ", className: "XI DKV 1" },
  ];

  const assignmentRows = assignmentSpecs.map((a) => ({
    teacherId: staffByUsername.get(a.teacherNip)!.staffId,
    subjectId: subjectMap.get(a.subjectCode)!.id,
    classRoomId: classRoomMap.get(a.className)!.id,
    semesterId: sem1.id,
  }));

  const savedAssignments = assertNoError(
    await supabaseAdmin
      .from("TeachingAssignment")
      .upsert(assignmentRows, {
        onConflict: "teacherId,subjectId,classRoomId,semesterId",
      })
      .select("id, teacherId, subjectId, classRoomId"),
    "Upsert TeachingAssignment"
  );

  const assignmentByKey = new Map<string, string>();
  for (const spec of assignmentSpecs) {
    const tId = staffByUsername.get(spec.teacherNip)!.staffId;
    const sId = subjectMap.get(spec.subjectCode)!.id;
    const cId = classRoomMap.get(spec.className)!.id;
    const found = savedAssignments.find(
      (r) => r.teacherId === tId && r.subjectId === sId && r.classRoomId === cId
    );
    if (found) assignmentByKey.set(spec.key, found.id);
  }

  // 11. Seed 16 Students (4 per class across X RPL 1, X DKV 1, XI RPL 1, XI DKV 1) + Guardians + ClassEnrollments
  const studentSpecs = [
    // X RPL 1
    {
      nis: "2026002",
      nisn: "0101234502",
      fullName: "Aulia Putri",
      email: "aulia.putri@siswa.educore.sch.id",
      gender: Gender.FEMALE,
      birthPlace: "Bandung",
      birthDate: "2010-03-11T00:00:00.000Z",
      address: "Jl. Kenanga No. 5, Jakarta Timur",
      phone: "085712340002",
      entryYear: 2026,
      className: "X RPL 1",
      guardianName: "Surya Putra",
      guardianRelation: "Ayah",
      guardianPhone: "081312340002",
      guardianOccupation: "Karyawan Swasta",
    },
    {
      nis: "2026003",
      nisn: "0101234503",
      fullName: "Bagas Pratama",
      email: "bagas.pratama@siswa.educore.sch.id",
      gender: Gender.MALE,
      birthPlace: "Jakarta",
      birthDate: "2010-07-22T00:00:00.000Z",
      address: "Jl. Anggrek No. 18, Jakarta Barat",
      phone: "085712340003",
      entryYear: 2026,
      className: "X RPL 1",
      guardianName: "Rina Pratama",
      guardianRelation: "Ibu",
      guardianPhone: "081312340003",
      guardianOccupation: "Wiraswasta",
    },
    {
      nis: "2026004",
      nisn: "0101234504",
      fullName: "Citra Lestari",
      email: "citra.lestari@siswa.educore.sch.id",
      gender: Gender.FEMALE,
      birthPlace: "Bekasi",
      birthDate: "2010-01-19T00:00:00.000Z",
      address: "Jl. Mawar No. 9, Bekasi",
      phone: "085712340004",
      entryYear: 2026,
      className: "X RPL 1",
      guardianName: "Wahyu Lestari",
      guardianRelation: "Ayah",
      guardianPhone: "081312340004",
      guardianOccupation: "Pegawai Negeri",
    },
    {
      nis: "2026005",
      nisn: "0101234505",
      fullName: "Dani Kurniawan",
      email: "dani.kurniawan@siswa.educore.sch.id",
      gender: Gender.MALE,
      birthPlace: "Depok",
      birthDate: "2010-09-05T00:00:00.000Z",
      address: "Jl. Flamboyan No. 3, Depok",
      phone: "085712340005",
      entryYear: 2026,
      className: "X RPL 1",
      guardianName: "Dewi Kurnia",
      guardianRelation: "Ibu",
      guardianPhone: "081312340005",
      guardianOccupation: "Guru",
    },
    // X DKV 1
    {
      nis: "2026006",
      nisn: "0101234506",
      fullName: "Eka Saputra",
      email: "eka.saputra@siswa.educore.sch.id",
      gender: Gender.MALE,
      birthPlace: "Tangerang",
      birthDate: "2010-04-14T00:00:00.000Z",
      address: "Jl. Cempaka No. 21, Tangerang",
      phone: "085712340006",
      entryYear: 2026,
      className: "X DKV 1",
      guardianName: "Bambang Saputra",
      guardianRelation: "Ayah",
      guardianPhone: "081312340006",
      guardianOccupation: "Desainer Grafis",
    },
    {
      nis: "2026007",
      nisn: "0101234507",
      fullName: "Farah Nabila",
      email: "farah.nabila@siswa.educore.sch.id",
      gender: Gender.FEMALE,
      birthPlace: "Jakarta",
      birthDate: "2010-06-30T00:00:00.000Z",
      address: "Jl. Teratai No. 14, Jakarta Pusat",
      phone: "085712340007",
      entryYear: 2026,
      className: "X DKV 1",
      guardianName: "Hasan Basri",
      guardianRelation: "Ayah",
      guardianPhone: "081312340007",
      guardianOccupation: "Pedagang",
    },
    {
      nis: "2026008",
      nisn: "0101234508",
      fullName: "Gilang Ramadhan",
      email: "gilang.ramadhan@siswa.educore.sch.id",
      gender: Gender.MALE,
      birthPlace: "Bogor",
      birthDate: "2010-08-17T00:00:00.000Z",
      address: "Jl. Dahlia No. 7, Bogor",
      phone: "085712340008",
      entryYear: 2026,
      className: "X DKV 1",
      guardianName: "Siti Rahma",
      guardianRelation: "Ibu",
      guardianPhone: "081312340008",
      guardianOccupation: "Ibu Rumah Tangga",
    },
    {
      nis: "2026009",
      nisn: "0101234509",
      fullName: "Hana Azzahra",
      email: "hana.azzahra@siswa.educore.sch.id",
      gender: Gender.FEMALE,
      birthPlace: "Jakarta",
      birthDate: "2010-11-02T00:00:00.000Z",
      address: "Jl. Kamboja No. 11, Jakarta Selatan",
      phone: "085712340009",
      entryYear: 2026,
      className: "X DKV 1",
      guardianName: "Fajar Sidik",
      guardianRelation: "Ayah",
      guardianPhone: "081312340009",
      guardianOccupation: "Arsitek",
    },
    // XI RPL 1
    {
      nis: "2026001",
      nisn: "0091234567",
      fullName: "Naufal Hidayat",
      email: "naufal.hidayat@siswa.educore.sch.id",
      gender: Gender.MALE,
      birthPlace: "Jakarta",
      birthDate: "2009-05-14T00:00:00.000Z",
      address: "Jl. Melati No. 12, Jakarta Selatan",
      phone: "085712345678",
      entryYear: 2025,
      className: "XI RPL 1",
      guardianName: "Hidayatullah",
      guardianRelation: "Ayah",
      guardianPhone: "081312340001",
      guardianOccupation: "Insinyur",
    },
    {
      nis: "2026010",
      nisn: "0091234510",
      fullName: "Iqbal Maulana",
      email: "iqbal.maulana@siswa.educore.sch.id",
      gender: Gender.MALE,
      birthPlace: "Jakarta",
      birthDate: "2009-02-28T00:00:00.000Z",
      address: "Jl. Kemuning No. 25, Jakarta Timur",
      phone: "085712340010",
      entryYear: 2025,
      className: "XI RPL 1",
      guardianName: "Maulana Malik",
      guardianRelation: "Ayah",
      guardianPhone: "081312340010",
      guardianOccupation: "Wiraswasta",
    },
    {
      nis: "2026011",
      nisn: "0091234511",
      fullName: "Jasmine Maharani",
      email: "jasmine.maharani@siswa.educore.sch.id",
      gender: Gender.FEMALE,
      birthPlace: "Surabaya",
      birthDate: "2009-10-08T00:00:00.000Z",
      address: "Jl. Bougenville No. 4, Jakarta Selatan",
      phone: "085712340011",
      entryYear: 2025,
      className: "XI RPL 1",
      guardianName: "Ratih Maharani",
      guardianRelation: "Ibu",
      guardianPhone: "081312340011",
      guardianOccupation: "Dokter",
    },
    {
      nis: "2026012",
      nisn: "0091234512",
      fullName: "Kevin Wijaya",
      email: "kevin.wijaya@siswa.educore.sch.id",
      gender: Gender.MALE,
      birthPlace: "Jakarta",
      birthDate: "2009-12-19T00:00:00.000Z",
      address: "Jl. Pinus No. 8, Jakarta Utara",
      phone: "085712340012",
      entryYear: 2025,
      className: "XI RPL 1",
      guardianName: "Hendra Wijaya",
      guardianRelation: "Ayah",
      guardianPhone: "081312340012",
      guardianOccupation: "Pengusaha",
    },
    // XI DKV 1
    {
      nis: "2026013",
      nisn: "0091234513",
      fullName: "Laila Nurhaliza",
      email: "laila.nurhaliza@siswa.educore.sch.id",
      gender: Gender.FEMALE,
      birthPlace: "Jakarta",
      birthDate: "2009-04-03T00:00:00.000Z",
      address: "Jl. Merpati No. 16, Jakarta Barat",
      phone: "085712340013",
      entryYear: 2025,
      className: "XI DKV 1",
      guardianName: "Nurdin Halim",
      guardianRelation: "Ayah",
      guardianPhone: "081312340013",
      guardianOccupation: "Karyawan Swasta",
    },
    {
      nis: "2026014",
      nisn: "0091234514",
      fullName: "Muhammad Rizki",
      email: "muhammad.rizki@siswa.educore.sch.id",
      gender: Gender.MALE,
      birthPlace: "Bekasi",
      birthDate: "2009-07-11T00:00:00.000Z",
      address: "Jl. Rajawali No. 2, Bekasi",
      phone: "085712340014",
      entryYear: 2025,
      className: "XI DKV 1",
      guardianName: "Yusuf Mansur",
      guardianRelation: "Ayah",
      guardianPhone: "081312340014",
      guardianOccupation: "Teknisi",
    },
    {
      nis: "2026015",
      nisn: "0091234515",
      fullName: "Nadia Permata",
      email: "nadia.permata@siswa.educore.sch.id",
      gender: Gender.FEMALE,
      birthPlace: "Depok",
      birthDate: "2009-09-25T00:00:00.000Z",
      address: "Jl. Nuri No. 19, Depok",
      phone: "085712340015",
      entryYear: 2025,
      className: "XI DKV 1",
      guardianName: "Intan Permata",
      guardianRelation: "Ibu",
      guardianPhone: "081312340015",
      guardianOccupation: "Akuntan",
    },
    {
      nis: "2026016",
      nisn: "0091234516",
      fullName: "Oscar Fernando",
      email: "oscar.fernando@siswa.educore.sch.id",
      gender: Gender.MALE,
      birthPlace: "Tangerang",
      birthDate: "2009-01-30T00:00:00.000Z",
      address: "Jl. Elang No. 6, Tangerang",
      phone: "085712340016",
      entryYear: 2025,
      className: "XI DKV 1",
      guardianName: "Antonius Fernando",
      guardianRelation: "Ayah",
      guardianPhone: "081312340016",
      guardianOccupation: "Fotografer",
    },
  ];

  const studentByNis = new Map<
    string,
    {
      id: string;
      userId: string;
      nis: string;
      nisn: string;
      fullName: string;
      className: string;
      classRoomId: string;
      gender: Gender;
      birthPlace: string;
      birthDate: string;
      address: string;
      phone: string;
      entryYear: number;
      guardian: {
        relation: string;
        fullName: string;
        phone: string;
        occupation: string;
      };
    }
  >();

  for (const st of studentSpecs) {
    const u = assertNoError(
      await supabaseAdmin
        .from("User")
        .upsert(
          {
            username: st.nis,
            email: st.email,
            passwordHash: demoPasswordHash,
            roleCode: RoleCode.SISWA,
            isActive: true,
          },
          { onConflict: "username" }
        )
        .select("id")
        .single(),
      `Upsert student user ${st.nis}`
    );

    const studentRow = assertNoError(
      await supabaseAdmin
        .from("Student")
        .upsert(
          {
            userId: u.id,
            nis: st.nis,
            nisn: st.nisn,
            fullName: st.fullName,
            gender: st.gender,
            birthPlace: st.birthPlace,
            birthDate: st.birthDate,
            address: st.address,
            phone: st.phone,
            entryYear: st.entryYear,
            status: StudentStatus.ACTIVE,
          },
          { onConflict: "userId" }
        )
        .select("id")
        .single(),
      `Upsert Student ${st.nis}`
    );

    assertNoError(
      await supabaseAdmin
        .from("Guardian")
        .upsert(
          {
            id: deterministicUuid(`guardian:${st.nis}:primary`),
            studentId: studentRow.id,
            relation: st.guardianRelation,
            fullName: st.guardianName,
            phone: st.guardianPhone,
            occupation: st.guardianOccupation,
          },
          { onConflict: "id" }
        )
        .select("id")
        .single(),
      `Upsert Guardian ${st.nis}`
    );

    const cls = classRoomMap.get(st.className)!;
    assertNoError(
      await supabaseAdmin
        .from("ClassEnrollment")
        .upsert(
          {
            studentId: studentRow.id,
            classRoomId: cls.id,
            academicYearId: academicYear.id,
            isActive: true,
          },
          { onConflict: "studentId,academicYearId" }
        )
        .select("id")
        .single(),
      `Upsert ClassEnrollment ${st.nis}`
    );

    studentByNis.set(st.nis, {
      id: studentRow.id,
      userId: u.id,
      nis: st.nis,
      nisn: st.nisn,
      fullName: st.fullName,
      className: st.className,
      classRoomId: cls.id,
      gender: st.gender,
      birthPlace: st.birthPlace,
      birthDate: st.birthDate,
      address: st.address,
      phone: st.phone,
      entryYear: st.entryYear,
      guardian: {
        relation: st.guardianRelation,
        fullName: st.guardianName,
        phone: st.guardianPhone,
        occupation: st.guardianOccupation,
      },
    });
  }

  // 12. Seed E-Surat (LetterTemplate & Letters) BEFORE SanctionCase so SP1 letter can be linked
  const letterTemplates = [
    {
      code: "TEMPLATE_SP1",
      name: "Surat Peringatan 1 (SP 1)",
      categoryCode: "SP1",
      bodyHtml:
        "<p>Dengan hormat, kami memberitahukan bahwa siswa atas nama <strong>{{studentName}}</strong> (NIS: {{nis}}, Kelas: {{className}}) telah mencapai poin pelanggaran yang memerlukan Surat Peringatan 1 (SP 1). Diharapkan perhatian dan pembinaan bersama orang tua/wali.</p>",
      isActive: true,
    },
    {
      code: "TEMPLATE_SP2",
      name: "Surat Peringatan 2 (SP 2)",
      categoryCode: "SP2",
      bodyHtml:
        "<p>Dengan hormat, kami mengundang orang tua/wali dari siswa <strong>{{studentName}}</strong> (NIS: {{nis}}, Kelas: {{className}}) untuk menghadiri sesi pembinaan khusus terkait Surat Peringatan 2 (SP 2).</p>",
      isActive: true,
    },
    {
      code: "SURAT_AKTIF",
      name: "Surat Keterangan Siswa Aktif",
      categoryCode: "SK_AKTIF",
      bodyHtml:
        "<p>Yang bertanda tangan di bawah ini Kepala SMK Nusantara Jakarta menerangkan bahwa <strong>{{studentName}}</strong> (NIS: {{nis}}, Kelas: {{className}}) adalah benar siswa aktif pada Tahun Ajaran 2026/2027.</p>",
      isActive: true,
    },
  ];

  const savedTemplates = assertNoError(
    await supabaseAdmin
      .from("LetterTemplate")
      .upsert(letterTemplates, { onConflict: "code" })
      .select("id, code"),
    "Upsert LetterTemplate"
  );
  const templateMap = new Map<string, string>();
  for (const t of savedTemplates) {
    templateMap.set(t.code, t.id);
  }

  const iqbalStudent = studentByNis.get("2026010")!;
  const naufalStudent = studentByNis.get("2026001")!;

  const lettersData = [
    {
      referenceNumber: "001/SP1/20260001/2026",
      direction: LetterDirection.OUTGOING,
      categoryCode: "SP1",
      subject: "Surat Peringatan 1 - Iqbal Maulana (XI RPL 1)",
      recipientOrSender: "Bapak Maulana Malik (Wali dari Iqbal Maulana)",
      letterDate: daysOffsetDate(-3),
      contentHtml:
        "<p>Dengan hormat, kami memberitahukan bahwa siswa atas nama <strong>Iqbal Maulana</strong> (NIS: 2026010, Kelas: XI RPL 1) telah mencapai skor bersih -30 poin sehingga diterbitkan Surat Peringatan 1 (SP 1).</p>",
      templateId: templateMap.get("TEMPLATE_SP1")!,
      relatedStudentId: iqbalStudent.id,
      createdByUserId: stafTuSiti.userId,
    },
    {
      referenceNumber: "002/SK_AKTIF/20260001/2026",
      direction: LetterDirection.OUTGOING,
      categoryCode: "SK_AKTIF",
      subject: "Surat Keterangan Siswa Aktif - Naufal Hidayat (XI RPL 1)",
      recipientOrSender: "Naufal Hidayat",
      letterDate: daysOffsetDate(-2),
      contentHtml:
        "<p>Kepala SMK Nusantara Jakarta menerangkan bahwa <strong>Naufal Hidayat</strong> (NIS: 2026001, Kelas: XI RPL 1) adalah benar siswa aktif Tahun Ajaran 2026/2027.</p>",
      templateId: templateMap.get("SURAT_AKTIF")!,
      relatedStudentId: naufalStudent.id,
      createdByUserId: stafTuSiti.userId,
    },
    {
      referenceNumber: "UND-DINAS/045/IX/2026",
      direction: LetterDirection.INCOMING,
      categoryCode: "UNDANGAN",
      subject: "Undangan Lomba Kompetensi Siswa (LKS) Tingkat Provinsi",
      recipientOrSender: "Dinas Pendidikan Provinsi DKI Jakarta",
      letterDate: daysOffsetDate(-5),
      contentHtml:
        "<p>Mengundang perwakilan SMK Nusantara Jakarta untuk mengikuti LKS bidang Web Technologies dan Graphic Design Technology.</p>",
      templateId: null,
      relatedStudentId: null,
      createdByUserId: stafTuSiti.userId,
    },
  ];

  const savedLetters = assertNoError(
    await supabaseAdmin
      .from("Letter")
      .upsert(lettersData, { onConflict: "referenceNumber" })
      .select("id, referenceNumber"),
    "Upsert Letter"
  );
  const sp1LetterId = savedLetters.find(
    (l) => l.referenceNumber === "001/SP1/20260001/2026"
  )!.id;

  // 13. Seed E-Poin (PointRecord & SanctionCase)
  const pointRecordSpecs: Array<{
    key: string;
    nis: string;
    catCode: string;
    status: ApprovalStatus;
    daysAgo: number;
    notes: string;
    recordedByUserId: string;
  }> = [
    // Naufal Hidayat (2026001): PRES-02 (+30) + PRES-03 (+15) + PEL-01 (-5) = +40 NORMAL + 1 PENDING
    {
      key: "2026001-pres02",
      nis: "2026001",
      catCode: "PRES-02",
      status: ApprovalStatus.APPROVED,
      daysAgo: 14,
      notes: "Juara 2 LKS Web Technologies tingkat Kota",
      recordedByUserId: pembinaRizky.userId,
    },
    {
      key: "2026001-pres03",
      nis: "2026001",
      catCode: "PRES-03",
      status: ApprovalStatus.APPROVED,
      daysAgo: 10,
      notes: "Koordinator Seksi IT OSIS",
      recordedByUserId: pembinaRizky.userId,
    },
    {
      key: "2026001-pel01",
      nis: "2026001",
      catCode: "PEL-01",
      status: ApprovalStatus.APPROVED,
      daysAgo: 6,
      notes: "Terlambat upacara hari Senin",
      recordedByUserId: piketAhmad.userId,
    },
    {
      key: "2026001-pending",
      nis: "2026001",
      catCode: "PRES-04",
      status: ApprovalStatus.PENDING,
      daysAgo: 1,
      notes: "Menunggu persetujuan kehadiran penuh bulan ini",
      recordedByUserId: guruBudi.userId,
    },
    // TELADAN >= 50: Aulia Putri (2026002) +55
    {
      key: "2026002-pres01",
      nis: "2026002",
      catCode: "PRES-01",
      status: ApprovalStatus.APPROVED,
      daysAgo: 12,
      notes: "Juara 1 Olimpiade Informatika Nasional",
      recordedByUserId: guruRatna.userId,
    },
    {
      key: "2026002-pel02",
      nis: "2026002",
      catCode: "PEL-02",
      status: ApprovalStatus.APPROVED,
      daysAgo: 8,
      notes: "Lupa membawa dasi saat pemeriksaan pagi",
      recordedByUserId: piketAhmad.userId,
    },
    {
      key: "2026002-pres04",
      nis: "2026002",
      catCode: "PRES-04",
      status: ApprovalStatus.APPROVED,
      daysAgo: 4,
      notes: "Kehadiran penuh 1 bulan",
      recordedByUserId: guruRatna.userId,
    },
    // TELADAN >= 50: Eka Saputra (2026006) +60
    {
      key: "2026006-pres01",
      nis: "2026006",
      catCode: "PRES-01",
      status: ApprovalStatus.APPROVED,
      daysAgo: 11,
      notes: "Juara 1 Desain Poster Nasional",
      recordedByUserId: guruDimas.userId,
    },
    {
      key: "2026006-pres04",
      nis: "2026006",
      catCode: "PRES-04",
      status: ApprovalStatus.APPROVED,
      daysAgo: 3,
      notes: "Rekam absensi bersih selama 1 bulan",
      recordedByUserId: guruDimas.userId,
    },
    // TELADAN >= 50: Jasmine Maharani (2026011) +50
    {
      key: "2026011-pres01",
      nis: "2026011",
      catCode: "PRES-01",
      status: ApprovalStatus.APPROVED,
      daysAgo: 9,
      notes: "Juara 1 Hackathon Pelajar Nasional",
      recordedByUserId: guruBudi.userId,
    },
    // SP_1 (-20..-39): Citra Lestari (2026004) -25
    {
      key: "2026004-pel03",
      nis: "2026004",
      catCode: "PEL-03",
      status: ApprovalStatus.APPROVED,
      daysAgo: 7,
      notes: "Meninggalkan jam pelajaran tanpa izin",
      recordedByUserId: piketAhmad.userId,
    },
    {
      key: "2026004-pel01",
      nis: "2026004",
      catCode: "PEL-01",
      status: ApprovalStatus.APPROVED,
      daysAgo: 5,
      notes: "Terlambat masuk gerbang sekolah",
      recordedByUserId: piketAhmad.userId,
    },
    // SP_1 (-20..-39): Iqbal Maulana (2026010) -30
    {
      key: "2026010-pel04",
      nis: "2026010",
      catCode: "PEL-04",
      status: ApprovalStatus.APPROVED,
      daysAgo: 5,
      notes: "Mencoret meja laboratorium komputer",
      recordedByUserId: guruBudi.userId,
    },
    // SP_2 (-40..-69): Gilang Ramadhan (2026008) -50
    {
      key: "2026008-pel05",
      nis: "2026008",
      catCode: "PEL-05",
      status: ApprovalStatus.APPROVED,
      daysAgo: 6,
      notes: "Terlibat perselisihan fisik di area kantin",
      recordedByUserId: piketAhmad.userId,
    },
    // Other NORMAL + PENDING records for approval queue
    {
      key: "2026003-pres04",
      nis: "2026003",
      catCode: "PRES-04",
      status: ApprovalStatus.APPROVED,
      daysAgo: 5,
      notes: "Kehadiran penuh 1 bulan",
      recordedByUserId: guruRatna.userId,
    },
    {
      key: "2026005-pending",
      nis: "2026005",
      catCode: "PEL-01",
      status: ApprovalStatus.PENDING,
      daysAgo: 1,
      notes: "Terlambat 20 menit, menunggu validasi guru piket",
      recordedByUserId: guruRatna.userId,
    },
    {
      key: "2026007-pres03",
      nis: "2026007",
      catCode: "PRES-03",
      status: ApprovalStatus.APPROVED,
      daysAgo: 8,
      notes: "Panitia Pameran Karya DKV",
      recordedByUserId: guruDimas.userId,
    },
    {
      key: "2026009-pending",
      nis: "2026009",
      catCode: "PRES-03",
      status: ApprovalStatus.PENDING,
      daysAgo: 1,
      notes: "Pengajuan poin keaktifan ekstrakurikuler fotografi",
      recordedByUserId: pembinaRizky.userId,
    },
    {
      key: "2026012-pres03",
      nis: "2026012",
      catCode: "PRES-03",
      status: ApprovalStatus.APPROVED,
      daysAgo: 7,
      notes: "Anggota tim robotik sekolah",
      recordedByUserId: guruBudi.userId,
    },
    {
      key: "2026013-pres02",
      nis: "2026013",
      catCode: "PRES-02",
      status: ApprovalStatus.APPROVED,
      daysAgo: 9,
      notes: "Juara 3 Lomba Ilustrasi Digital Kota",
      recordedByUserId: guruSari.userId,
    },
    {
      key: "2026014-pel02",
      nis: "2026014",
      catCode: "PEL-02",
      status: ApprovalStatus.APPROVED,
      daysAgo: 4,
      notes: "Tidak memakai ikat pinggang",
      recordedByUserId: piketAhmad.userId,
    },
    {
      key: "2026014-pending",
      nis: "2026014",
      catCode: "PEL-01",
      status: ApprovalStatus.PENDING,
      daysAgo: 0,
      notes: "Terlambat masuk jam pertama, menunggu persetujuan",
      recordedByUserId: guruSari.userId,
    },
    {
      key: "2026015-pres03",
      nis: "2026015",
      catCode: "PRES-03",
      status: ApprovalStatus.APPROVED,
      daysAgo: 6,
      notes: "Ketua panitia bulan bahasa",
      recordedByUserId: guruSari.userId,
    },
    {
      key: "2026016-pending",
      nis: "2026016",
      catCode: "PRES-04",
      status: ApprovalStatus.PENDING,
      daysAgo: 0,
      notes: "Kehadiran penuh 1 bulan",
      recordedByUserId: guruSari.userId,
    },
  ];

  const pointRecordRows = pointRecordSpecs.map((pr) => {
    const cat = pointCategoryMap.get(pr.catCode)!;
    const st = studentByNis.get(pr.nis)!;
    const isApproved = pr.status === ApprovalStatus.APPROVED;
    return {
      id: deterministicUuid(`point-record:${pr.key}`),
      studentId: st.id,
      categoryId: cat.id,
      academicYearId: academicYear.id,
      semesterId: sem1.id,
      type: cat.type,
      pointsSnapshot: cat.points,
      occurredAt: daysOffsetIso(-pr.daysAgo),
      notes: pr.notes,
      recordedByUserId: pr.recordedByUserId,
      status: pr.status,
      approvedByUserId: isApproved ? piketAhmad.userId : null,
      approvedAt: isApproved ? daysOffsetIso(-pr.daysAgo) : null,
    };
  });

  assertNoError(
    await supabaseAdmin
      .from("PointRecord")
      .upsert(pointRecordRows, { onConflict: "id" })
      .select("id"),
    "Upsert PointRecord"
  );

  // SanctionCases (2 OPEN SP_1, 1 IN_GUIDANCE SP_2)
  const sanctionCases = [
    {
      id: deterministicUuid("sanction:2026004:sp1"),
      studentId: studentByNis.get("2026004")!.id,
      academicYearId: academicYear.id,
      tier: GuidanceTier.SP_1,
      netScoreAtTrigger: -25,
      status: SanctionStatus.OPEN,
      handlerUserId: piketAhmad.userId,
      guidanceNotes: "Perlu pemanggilan dan pembinaan awal oleh wali kelas X RPL 1.",
      letterId: null,
    },
    {
      id: deterministicUuid("sanction:2026010:sp1"),
      studentId: studentByNis.get("2026010")!.id,
      academicYearId: academicYear.id,
      tier: GuidanceTier.SP_1,
      netScoreAtTrigger: -30,
      status: SanctionStatus.OPEN,
      handlerUserId: guruBudi.userId,
      guidanceNotes: "Surat Peringatan 1 telah diterbitkan dan dikirimkan ke orang tua.",
      letterId: sp1LetterId,
    },
    {
      id: deterministicUuid("sanction:2026008:sp2"),
      studentId: studentByNis.get("2026008")!.id,
      academicYearId: academicYear.id,
      tier: GuidanceTier.SP_2,
      netScoreAtTrigger: -50,
      status: SanctionStatus.IN_GUIDANCE,
      handlerUserId: piketAhmad.userId,
      guidanceNotes: "Sedang menjalani sesi konseling mingguan bersama guru BK dan wali kelas X DKV 1.",
      letterId: null,
    },
  ];

  assertNoError(
    await supabaseAdmin
      .from("SanctionCase")
      .upsert(sanctionCases, { onConflict: "id" })
      .select("id"),
    "Upsert SanctionCase"
  );

  // 13b. Seed PointAppeal (Iqbal Maulana 2026010 appealing a VIOLATION record as PENDING)
  const pointAppealsData = [
    {
      id: deterministicUuid("point-appeal:2026010-pel04"),
      pointRecordId: deterministicUuid("point-record:2026010-pel04"),
      studentId: studentByNis.get("2026010")!.id,
      reason:
        "Saat kejadian saya sedang membantu teknisi lab komputer memindahkan perangkat jaringan atas izin guru piket, mohon peninjauan ulang poin pelanggaran.",
      evidenceUrl: null,
      status: AppealStatus.PENDING,
      reviewedByUserId: null,
      reviewNotes: null,
      reviewedAt: null,
    },
  ];

  assertNoError(
    await supabaseAdmin
      .from("PointAppeal")
      .upsert(pointAppealsData, { onConflict: "id" })
      .select("id"),
    "Upsert PointAppeal"
  );

  // 14. Seed Digital Attendance (last 7 days DAILY + SUBJECT sessions for all 4 classes)
  const targetClassNames = ["X RPL 1", "X DKV 1", "XI RPL 1", "XI DKV 1"] as const;
  const subjectAssignmentPerClass: Record<string, { key: string; userId: string }> = {
    "X RPL 1": { key: "XRPL1-PWB", userId: guruBudi.userId },
    "X DKV 1": { key: "XDKV1-BING", userId: guruDimas.userId },
    "XI RPL 1": { key: "XIRPL1-PWB", userId: guruBudi.userId },
    "XI DKV 1": { key: "XIDKV1-PWB", userId: guruSari.userId },
  };

  const attendanceStatusPool: AttendanceStatus[] = [
    AttendanceStatus.HADIR,
    AttendanceStatus.HADIR,
    AttendanceStatus.HADIR,
    AttendanceStatus.HADIR,
    AttendanceStatus.HADIR,
    AttendanceStatus.HADIR,
    AttendanceStatus.IZIN,
    AttendanceStatus.SAKIT,
    AttendanceStatus.ALPHA,
  ];

  const attendanceSessions: Array<{
    id: string;
    scope: AttendanceScope;
    classRoomId: string;
    semesterId: string;
    teachingAssignmentId: string | null;
    date: string;
    recordedByUserId: string;
    className: string;
    dayOffset: number;
  }> = [];

  for (let dayOffset = 6; dayOffset >= 0; dayOffset--) {
    const dateStr = daysOffsetDate(-dayOffset);
    for (const className of targetClassNames) {
      const cls = classRoomMap.get(className)!;
      attendanceSessions.push({
        id: deterministicUuid(`att-daily:${className}:${dayOffset}`),
        scope: AttendanceScope.DAILY,
        classRoomId: cls.id,
        semesterId: sem1.id,
        teachingAssignmentId: null,
        date: dateStr,
        recordedByUserId: piketAhmad.userId,
        className,
        dayOffset,
      });

      if (dayOffset % 2 === 0) {
        const subAssign = subjectAssignmentPerClass[className]!;
        attendanceSessions.push({
          id: deterministicUuid(`att-subject:${className}:${dayOffset}`),
          scope: AttendanceScope.SUBJECT,
          classRoomId: cls.id,
          semesterId: sem1.id,
          teachingAssignmentId: assignmentByKey.get(subAssign.key) ?? null,
          date: dateStr,
          recordedByUserId: subAssign.userId,
          className,
          dayOffset,
        });
      }
    }
  }

  assertNoError(
    await supabaseAdmin
      .from("AttendanceSession")
      .upsert(
        attendanceSessions.map((s) => ({
          id: s.id,
          scope: s.scope,
          classRoomId: s.classRoomId,
          semesterId: s.semesterId,
          teachingAssignmentId: s.teachingAssignmentId,
          date: s.date,
          recordedByUserId: s.recordedByUserId,
        })),
        { onConflict: "id" }
      )
      .select("id"),
    "Upsert AttendanceSession"
  );

  const attendanceRecordRows: Array<{
    sessionId: string;
    studentId: string;
    status: AttendanceStatus;
    notes: string | null;
  }> = [];

  for (const sess of attendanceSessions) {
    const classStudents = Array.from(studentByNis.values()).filter(
      (s) => s.className === sess.className
    );
    classStudents.forEach((st, idx) => {
      const statusIdx = (sess.dayOffset + idx + (sess.scope === AttendanceScope.SUBJECT ? 1 : 0)) % attendanceStatusPool.length;
      const status = attendanceStatusPool[statusIdx]!;
      const notes =
        status === AttendanceStatus.IZIN
          ? "Izin keperluan keluarga"
          : status === AttendanceStatus.SAKIT
          ? "Surat keterangan dokter terlampir"
          : status === AttendanceStatus.ALPHA
          ? "Tanpa keterangan"
          : null;
      attendanceRecordRows.push({
        sessionId: sess.id,
        studentId: st.id,
        status,
        notes,
      });
    });
  }

  assertNoError(
    await supabaseAdmin
      .from("AttendanceRecord")
      .upsert(attendanceRecordRows, { onConflict: "sessionId,studentId" })
      .select("id"),
    "Upsert AttendanceRecord"
  );

  // 15. Seed CBT (2 QuestionBanks, Questions, 2 PUBLISHED/ONGOING Exams, 1 CLOSED Exam with Attempts & Answers)
  const pwbBankId = deterministicUuid("qbank:pwb");
  const mtkBankId = deterministicUuid("qbank:mtk");

  assertNoError(
    await supabaseAdmin
      .from("QuestionBank")
      .upsert(
        [
          {
            id: pwbBankId,
            subjectId: subjectMap.get("PWB")!.id,
            teacherId: guruBudi.staffId,
            title: "Bank Soal Pemrograman Web",
            gradeLevel: 11,
          },
          {
            id: mtkBankId,
            subjectId: subjectMap.get("MTK")!.id,
            teacherId: guruRatna.staffId,
            title: "Bank Soal Matematika",
            gradeLevel: 10,
          },
        ],
        { onConflict: "id" }
      )
      .select("id"),
    "Upsert QuestionBank"
  );

  const pwbQuestions = [
    {
      id: deterministicUuid("q:pwb:1"),
      bankId: pwbBankId,
      type: QuestionType.MULTIPLE_CHOICE,
      prompt: "Manakah HTTP status code yang menunjukkan resource berhasil dibuat (Created)?",
      options: [
        { id: "a", text: "200 OK", isCorrect: false },
        { id: "b", text: "201 Created", isCorrect: true },
        { id: "c", text: "204 No Content", isCorrect: false },
        { id: "d", text: "400 Bad Request", isCorrect: false },
      ],
      correctAnswer: "b",
      points: 25,
    },
    {
      id: deterministicUuid("q:pwb:2"),
      bankId: pwbBankId,
      type: QuestionType.MULTIPLE_CHOICE,
      prompt: "Hook React manakah yang digunakan untuk menjalankan side-effect setelah render?",
      options: [
        { id: "a", text: "useState", isCorrect: false },
        { id: "b", text: "useMemo", isCorrect: false },
        { id: "c", text: "useEffect", isCorrect: true },
        { id: "d", text: "useRef", isCorrect: false },
      ],
      correctAnswer: "c",
      points: 25,
    },
    {
      id: deterministicUuid("q:pwb:3"),
      bankId: pwbBankId,
      type: QuestionType.TRUE_FALSE,
      prompt: "Server Components di Next.js App Router berjalan di sisi server secara default.",
      options: [
        { id: "true", text: "Benar", isCorrect: true },
        { id: "false", text: "Salah", isCorrect: false },
      ],
      correctAnswer: "true",
      points: 20,
    },
    {
      id: deterministicUuid("q:pwb:4"),
      bankId: pwbBankId,
      type: QuestionType.ESSAY,
      prompt: "Jelaskan perbedaan antara autentikasi berbasis sesi (cookie) dan JWT stateless!",
      options: null,
      correctAnswer: null,
      points: 30,
    },
  ];

  const mtkQuestions = [
    {
      id: deterministicUuid("q:mtk:1"),
      bankId: mtkBankId,
      type: QuestionType.MULTIPLE_CHOICE,
      prompt: "Jika f(x) = 2x + 5, berapakah nilai f(4)?",
      options: [
        { id: "a", text: "11", isCorrect: false },
        { id: "b", text: "13", isCorrect: true },
        { id: "c", text: "15", isCorrect: false },
        { id: "d", text: "9", isCorrect: false },
      ],
      correctAnswer: "b",
      points: 30,
    },
    {
      id: deterministicUuid("q:mtk:2"),
      bankId: mtkBankId,
      type: QuestionType.TRUE_FALSE,
      prompt: "Jumlah sudut dalam sebuah segitiga selalu 180 derajat.",
      options: [
        { id: "true", text: "Benar", isCorrect: true },
        { id: "false", text: "Salah", isCorrect: false },
      ],
      correctAnswer: "true",
      points: 30,
    },
    {
      id: deterministicUuid("q:mtk:3"),
      bankId: mtkBankId,
      type: QuestionType.ESSAY,
      prompt: "Tentukan himpunan penyelesaian dari persamaan kuadrat x^2 - 5x + 6 = 0 beserta langkahnya!",
      options: null,
      correctAnswer: null,
      points: 40,
    },
  ];

  assertNoError(
    await supabaseAdmin
      .from("Question")
      .upsert([...pwbQuestions, ...mtkQuestions], { onConflict: "id" })
      .select("id"),
    "Upsert Question"
  );

  const all4ClassIds = targetClassNames.map((n) => classRoomMap.get(n)!.id);
  const examPwbLiveId = deterministicUuid("exam:pwb:live");
  const examMtkLiveId = deterministicUuid("exam:mtk:live");
  const examPwbClosedId = deterministicUuid("exam:pwb:closed");

  assertNoError(
    await supabaseAdmin
      .from("Exam")
      .upsert(
        [
          {
            id: examPwbLiveId,
            title: "PTS Pemrograman Web & Mobile (Live)",
            subjectId: subjectMap.get("PWB")!.id,
            semesterId: sem1.id,
            classRoomIds: all4ClassIds,
            createdByTeacherId: guruBudi.staffId,
            durationMinutes: 60,
            startAt: daysOffsetIso(-1),
            endAt: daysOffsetIso(7),
            shuffleQuestions: false,
            showResultImmediately: true,
            status: ExamStatus.ONGOING,
          },
          {
            id: examMtkLiveId,
            title: "Kuis Matematika Terapan (Published)",
            subjectId: subjectMap.get("MTK")!.id,
            semesterId: sem1.id,
            classRoomIds: all4ClassIds,
            createdByTeacherId: guruRatna.staffId,
            durationMinutes: 45,
            startAt: daysOffsetIso(-1),
            endAt: daysOffsetIso(7),
            shuffleQuestions: true,
            showResultImmediately: false,
            status: ExamStatus.PUBLISHED,
          },
          {
            id: examPwbClosedId,
            title: "Ujian Harian 1 Pemrograman Web (Selesai)",
            subjectId: subjectMap.get("PWB")!.id,
            semesterId: sem1.id,
            classRoomIds: [
              classRoomMap.get("XI RPL 1")!.id,
              classRoomMap.get("XI DKV 1")!.id,
            ],
            createdByTeacherId: guruBudi.staffId,
            durationMinutes: 60,
            startAt: daysOffsetIso(-10),
            endAt: daysOffsetIso(-3),
            shuffleQuestions: false,
            showResultImmediately: true,
            status: ExamStatus.CLOSED,
          },
        ],
        { onConflict: "id" }
      )
      .select("id"),
    "Upsert Exam"
  );

  const examQuestionRows = [
    ...pwbQuestions.map((q, idx) => ({
      examId: examPwbLiveId,
      questionId: q.id,
      orderIndex: idx + 1,
      pointsOverride: null,
    })),
    ...mtkQuestions.map((q, idx) => ({
      examId: examMtkLiveId,
      questionId: q.id,
      orderIndex: idx + 1,
      pointsOverride: null,
    })),
    ...pwbQuestions.map((q, idx) => ({
      examId: examPwbClosedId,
      questionId: q.id,
      orderIndex: idx + 1,
      pointsOverride: null,
    })),
  ];

  assertNoError(
    await supabaseAdmin
      .from("ExamQuestion")
      .upsert(examQuestionRows, { onConflict: "examId,questionId" })
      .select("id"),
    "Upsert ExamQuestion"
  );

  // Seed ExamAttempts on the CLOSED exam: Naufal (GRADED) & Iqbal (SUBMITTED awaiting essay grading)
  const attemptNaufal = assertNoError(
    await supabaseAdmin
      .from("ExamAttempt")
      .upsert(
        {
          examId: examPwbClosedId,
          studentId: naufalStudent.id,
          startedAt: daysOffsetIso(-5),
          expiresAt: daysOffsetIso(-4),
          submittedAt: daysOffsetIso(-5),
          status: AttemptStatus.GRADED,
          totalScore: 95,
          tabSwitchCount: 0,
          fullscreenExitCount: 0,
        },
        { onConflict: "examId,studentId" }
      )
      .select("id")
      .single(),
    "Upsert ExamAttempt Naufal"
  );

  const attemptIqbal = assertNoError(
    await supabaseAdmin
      .from("ExamAttempt")
      .upsert(
        {
          examId: examPwbClosedId,
          studentId: iqbalStudent.id,
          startedAt: daysOffsetIso(-5),
          expiresAt: daysOffsetIso(-4),
          submittedAt: daysOffsetIso(-5),
          status: AttemptStatus.SUBMITTED,
          totalScore: 45,
          tabSwitchCount: 2,
          fullscreenExitCount: 1,
        },
        { onConflict: "examId,studentId" }
      )
      .select("id")
      .single(),
    "Upsert ExamAttempt Iqbal"
  );

  assertNoError(
    await supabaseAdmin
      .from("ExamAnswer")
      .upsert(
        [
          {
            attemptId: attemptNaufal.id,
            questionId: pwbQuestions[0]!.id,
            selectedOptionId: "b",
            essayText: null,
            isCorrect: true,
            scoreAwarded: 25,
          },
          {
            attemptId: attemptNaufal.id,
            questionId: pwbQuestions[1]!.id,
            selectedOptionId: "c",
            essayText: null,
            isCorrect: true,
            scoreAwarded: 25,
          },
          {
            attemptId: attemptNaufal.id,
            questionId: pwbQuestions[2]!.id,
            selectedOptionId: "true",
            essayText: null,
            isCorrect: true,
            scoreAwarded: 20,
          },
          {
            attemptId: attemptNaufal.id,
            questionId: pwbQuestions[3]!.id,
            selectedOptionId: null,
            essayText:
              "Session menyimpan state login di server/DB dengan cookie session ID, sedangkan JWT menyimpan klaim bertanda tangan di sisi klien secara stateless.",
            isCorrect: true,
            scoreAwarded: 25,
          },
          {
            attemptId: attemptIqbal.id,
            questionId: pwbQuestions[0]!.id,
            selectedOptionId: "b",
            essayText: null,
            isCorrect: true,
            scoreAwarded: 25,
          },
          {
            attemptId: attemptIqbal.id,
            questionId: pwbQuestions[1]!.id,
            selectedOptionId: "a",
            essayText: null,
            isCorrect: false,
            scoreAwarded: 0,
          },
          {
            attemptId: attemptIqbal.id,
            questionId: pwbQuestions[2]!.id,
            selectedOptionId: "true",
            essayText: null,
            isCorrect: true,
            scoreAwarded: 20,
          },
          {
            attemptId: attemptIqbal.id,
            questionId: pwbQuestions[3]!.id,
            selectedOptionId: null,
            essayText: "Session pakai cookie, JWT pakai token yang dikirim lewat header.",
            isCorrect: null,
            scoreAwarded: null,
          },
        ],
        { onConflict: "attemptId,questionId" }
      )
      .select("id"),
    "Upsert ExamAnswer"
  );

  // 16. Seed E-Journal (5 TeachingJournal entries across all 4 classes: VERIFIED and SUBMITTED)
  const journalsData = [
    {
      id: deterministicUuid("journal:xrpl1:1"),
      teachingAssignmentId: assignmentByKey.get("XRPL1-PWB")!,
      date: daysOffsetDate(-4),
      topic: "Pengenalan HTML5 Semantik & Flexbox",
      learningMethod: "Praktikum Lab",
      notes: "Seluruh siswa antusias mempraktikkan layout responsif.",
      absentCount: 0,
      status: JournalStatus.VERIFIED,
      verifiedByUserId: piketAhmad.userId,
      verifiedAt: daysOffsetIso(-3),
      verifierNotes: "Terverifikasi sesuai jadwal.",
    },
    {
      id: deterministicUuid("journal:xdkv1:1"),
      teachingAssignmentId: assignmentByKey.get("XDKV1-BING")!,
      date: daysOffsetDate(-3),
      topic: "Describing Visual Design Portfolios in English",
      learningMethod: "Diskusi & Presentasi",
      notes: "Siswa mempresentasikan moodboard masing-masing.",
      absentCount: 1,
      status: JournalStatus.VERIFIED,
      verifiedByUserId: piketAhmad.userId,
      verifiedAt: daysOffsetIso(-2),
      verifierNotes: "Sesuai RPP.",
    },
    {
      id: deterministicUuid("journal:xirpl1:1"),
      teachingAssignmentId: assignmentByKey.get("XIRPL1-PWB")!,
      date: daysOffsetDate(-2),
      topic: "REST API Design & Next.js Route Handlers",
      learningMethod: "Project-Based Learning",
      notes: "Implementasi endpoint CRUD dengan validasi Zod.",
      absentCount: 0,
      status: JournalStatus.VERIFIED,
      verifiedByUserId: piketAhmad.userId,
      verifiedAt: daysOffsetIso(-1),
      verifierNotes: "Baik.",
    },
    {
      id: deterministicUuid("journal:xirpl1:2"),
      teachingAssignmentId: assignmentByKey.get("XIRPL1-BASDAT")!,
      date: daysOffsetDate(-1),
      topic: "Normalisasi Basis Data & Indeks PostgreSQL",
      learningMethod: "Ceramah & Studi Kasus",
      notes: "Latihan perancangan skema relasional 3NF.",
      absentCount: 1,
      status: JournalStatus.SUBMITTED,
      verifiedByUserId: null,
      verifiedAt: null,
      verifierNotes: null,
    },
    {
      id: deterministicUuid("journal:xidkv1:1"),
      teachingAssignmentId: assignmentByKey.get("XIDKV1-PWB")!,
      date: daysOffsetDate(0),
      topic: "UI Prototyping dengan Tailwind CSS",
      learningMethod: "Praktikum Studio",
      notes: "Membangun landing page portofolio DKV.",
      absentCount: 0,
      status: JournalStatus.SUBMITTED,
      verifiedByUserId: null,
      verifiedAt: null,
      verifierNotes: null,
    },
  ];

  assertNoError(
    await supabaseAdmin
      .from("TeachingJournal")
      .upsert(journalsData, { onConflict: "id" })
      .select("id"),
    "Upsert TeachingJournal"
  );

  // 17. Seed E-Rapor (GradeComponent, StudentGrade, ReportCard)
  const eraporSubjects = ["MTK", "PWB", "BASDAT"] as const;
  const componentMap = new Map<string, string>();
  const gradeComponentRows: Array<{
    id: string;
    subjectId: string;
    semesterId: string;
    name: string;
    weightPercent: number;
  }> = [];

  for (const subCode of eraporSubjects) {
    const subId = subjectMap.get(subCode)!.id;
    const comps = [
      { key: `${subCode}:TUGAS`, name: "TUGAS", weightPercent: 30 },
      { key: `${subCode}:PTS_CBT`, name: "PTS_CBT", weightPercent: 30 },
      { key: `${subCode}:PAS_CBT`, name: "PAS_CBT", weightPercent: 40 },
    ];
    for (const c of comps) {
      const id = deterministicUuid(`grade-comp:${c.key}:sem1`);
      componentMap.set(c.key, id);
      gradeComponentRows.push({
        id,
        subjectId: subId,
        semesterId: sem1.id,
        name: c.name,
        weightPercent: c.weightPercent,
      });
    }
  }

  assertNoError(
    await supabaseAdmin
      .from("GradeComponent")
      .upsert(gradeComponentRows, { onConflict: "id" })
      .select("id"),
    "Upsert GradeComponent"
  );

  const studentGradeSpecs: Array<{
    nis: string;
    scores: Record<string, { TUGAS: number; PTS_CBT: number; PAS_CBT: number }>;
  }> = [
    {
      nis: "2026001",
      scores: {
        MTK: { TUGAS: 88, PTS_CBT: 85, PAS_CBT: 90 },
        PWB: { TUGAS: 92, PTS_CBT: 95, PAS_CBT: 94 },
        BASDAT: { TUGAS: 90, PTS_CBT: 88, PAS_CBT: 91 },
      },
    },
    {
      nis: "2026002",
      scores: {
        MTK: { TUGAS: 94, PTS_CBT: 92, PAS_CBT: 95 },
        PWB: { TUGAS: 95, PTS_CBT: 90, PAS_CBT: 93 },
        BASDAT: { TUGAS: 91, PTS_CBT: 89, PAS_CBT: 92 },
      },
    },
    {
      nis: "2026006",
      scores: {
        MTK: { TUGAS: 85, PTS_CBT: 84, PAS_CBT: 88 },
        PWB: { TUGAS: 89, PTS_CBT: 87, PAS_CBT: 90 },
        BASDAT: { TUGAS: 84, PTS_CBT: 82, PAS_CBT: 86 },
      },
    },
    {
      nis: "2026011",
      scores: {
        MTK: { TUGAS: 90, PTS_CBT: 88, PAS_CBT: 92 },
        PWB: { TUGAS: 93, PTS_CBT: 91, PAS_CBT: 94 },
        BASDAT: { TUGAS: 89, PTS_CBT: 90, PAS_CBT: 91 },
      },
    },
    {
      nis: "2026013",
      scores: {
        MTK: { TUGAS: 82, PTS_CBT: 80, PAS_CBT: 84 },
        PWB: { TUGAS: 86, PTS_CBT: 85, PAS_CBT: 88 },
        BASDAT: { TUGAS: 81, PTS_CBT: 79, PAS_CBT: 83 },
      },
    },
  ];

  const studentGradeRows: Array<{
    studentId: string;
    subjectId: string;
    semesterId: string;
    componentId: string;
    score: number;
    sourceExamId: string | null;
  }> = [];

  for (const sg of studentGradeSpecs) {
    const st = studentByNis.get(sg.nis)!;
    for (const subCode of eraporSubjects) {
      const subId = subjectMap.get(subCode)!.id;
      const sc = sg.scores[subCode]!;
      studentGradeRows.push(
        {
          studentId: st.id,
          subjectId: subId,
          semesterId: sem1.id,
          componentId: componentMap.get(`${subCode}:TUGAS`)!,
          score: sc.TUGAS,
          sourceExamId: null,
        },
        {
          studentId: st.id,
          subjectId: subId,
          semesterId: sem1.id,
          componentId: componentMap.get(`${subCode}:PTS_CBT`)!,
          score: sc.PTS_CBT,
          sourceExamId: subCode === "PWB" ? examPwbClosedId : null,
        },
        {
          studentId: st.id,
          subjectId: subId,
          semesterId: sem1.id,
          componentId: componentMap.get(`${subCode}:PAS_CBT`)!,
          score: sc.PAS_CBT,
          sourceExamId: null,
        }
      );
    }
  }

  assertNoError(
    await supabaseAdmin
      .from("StudentGrade")
      .upsert(studentGradeRows, { onConflict: "studentId,componentId" })
      .select("id"),
    "Upsert StudentGrade"
  );

  const reportCardRows = [
    {
      studentId: naufalStudent.id,
      semesterId: sem1.id,
      classRoomId: naufalStudent.classRoomId,
      averageScore: 90.4,
      attendanceSummary: { hadir: 10, sakit: 1, izin: 0, alpha: 0 },
      epoinSummary: { violationPoints: 5, achievementPoints: 45, netPoints: 40 },
      homeroomNotes: "Prestasi akademik dan keaktifan organisasi sangat baik. Pertahankan!",
      status: ReportCardStatus.PUBLISHED,
      publishedAt: daysOffsetIso(-1),
    },
    {
      studentId: studentByNis.get("2026002")!.id,
      semesterId: sem1.id,
      classRoomId: studentByNis.get("2026002")!.classRoomId,
      averageScore: 92.6,
      attendanceSummary: { hadir: 11, sakit: 0, izin: 0, alpha: 0 },
      epoinSummary: { violationPoints: 5, achievementPoints: 60, netPoints: 55 },
      homeroomNotes: "Siswa teladan dengan pencapaian olimpiade nasional.",
      status: ReportCardStatus.PUBLISHED,
      publishedAt: daysOffsetIso(-1),
    },
    {
      studentId: studentByNis.get("2026006")!.id,
      semesterId: sem1.id,
      classRoomId: studentByNis.get("2026006")!.classRoomId,
      averageScore: 86.2,
      attendanceSummary: { hadir: 9, sakit: 1, izin: 1, alpha: 0 },
      epoinSummary: { violationPoints: 0, achievementPoints: 60, netPoints: 60 },
      homeroomNotes: "Kreativitas desain sangat menonjol.",
      status: ReportCardStatus.PUBLISHED,
      publishedAt: daysOffsetIso(-1),
    },
    {
      studentId: studentByNis.get("2026011")!.id,
      semesterId: sem1.id,
      classRoomId: studentByNis.get("2026011")!.classRoomId,
      averageScore: 91.2,
      attendanceSummary: { hadir: 11, sakit: 0, izin: 0, alpha: 0 },
      epoinSummary: { violationPoints: 0, achievementPoints: 50, netPoints: 50 },
      homeroomNotes: "Konsisten unggul di kelas XI RPL 1.",
      status: ReportCardStatus.DRAFT,
      publishedAt: null,
    },
    {
      studentId: studentByNis.get("2026013")!.id,
      semesterId: sem1.id,
      classRoomId: studentByNis.get("2026013")!.classRoomId,
      averageScore: 83.4,
      attendanceSummary: { hadir: 10, sakit: 0, izin: 1, alpha: 0 },
      epoinSummary: { violationPoints: 0, achievementPoints: 30, netPoints: 30 },
      homeroomNotes: "Tingkatkan ketelitian pada mata pelajaran eksakta.",
      status: ReportCardStatus.DRAFT,
      publishedAt: null,
    },
  ];

  assertNoError(
    await supabaseAdmin
      .from("ReportCard")
      .upsert(reportCardRows, { onConflict: "studentId,semesterId" })
      .select("id"),
    "Upsert ReportCard"
  );

  // 18. Seed Buku Induk (StudentArchiveRecord snapshots)
  const archiveConfigs = [
    {
      nis: "2026001",
      averageScore: 90.4,
      reportStatus: ReportCardStatus.PUBLISHED,
      att: { hadir: 10, sakit: 1, izin: 0, alpha: 0 },
      epoin: { totalViolationPoints: 5, totalAchievementPoints: 45, netPoints: 40 },
    },
    {
      nis: "2026002",
      averageScore: 92.6,
      reportStatus: ReportCardStatus.PUBLISHED,
      att: { hadir: 11, sakit: 0, izin: 0, alpha: 0 },
      epoin: { totalViolationPoints: 5, totalAchievementPoints: 60, netPoints: 55 },
    },
    {
      nis: "2026006",
      averageScore: 86.2,
      reportStatus: ReportCardStatus.PUBLISHED,
      att: { hadir: 9, sakit: 1, izin: 1, alpha: 0 },
      epoin: { totalViolationPoints: 0, totalAchievementPoints: 60, netPoints: 60 },
    },
    {
      nis: "2026011",
      averageScore: 91.2,
      reportStatus: ReportCardStatus.DRAFT,
      att: { hadir: 11, sakit: 0, izin: 0, alpha: 0 },
      epoin: { totalViolationPoints: 0, totalAchievementPoints: 50, netPoints: 50 },
    },
  ];

  const archiveRows = archiveConfigs.map((cfg) => {
    const st = studentByNis.get(cfg.nis)!;
    const cls = classRoomMap.get(st.className)!;
    const majorCode = st.className.includes("DKV") ? "DKV" : "RPL";
    const majorInfo = majorMap.get(majorCode)!;
    return {
      studentId: st.id,
      nis: st.nis,
      nisn: st.nisn,
      fullName: st.fullName,
      bioSnapshot: {
        nis: st.nis,
        nisn: st.nisn,
        fullName: st.fullName,
        gender: st.gender,
        birthPlace: st.birthPlace,
        birthDate: st.birthDate,
        address: st.address,
        phone: st.phone,
        entryYear: st.entryYear,
        status: StudentStatus.ACTIVE,
        guardians: [st.guardian],
      },
      academicHistory: {
        enrollments: [
          {
            academicYear: academicYear.name,
            className: st.className,
            gradeLevel: cls.gradeLevel,
            majorCode,
            majorName: majorInfo.name,
            isActive: true,
          },
        ],
        reportCards: [
          {
            academicYear: academicYear.name,
            semester: sem1.name,
            className: st.className,
            averageScore: cfg.averageScore,
            status: cfg.reportStatus,
            attendanceSummary: cfg.att,
          },
        ],
      },
      epoinFinalSummary: {
        ...cfg.epoin,
        sanctionCases: [],
      },
      graduationYear: null,
      certificateNumber: null,
    };
  });

  assertNoError(
    await supabaseAdmin
      .from("StudentArchiveRecord")
      .upsert(archiveRows, { onConflict: "studentId" })
      .select("id"),
    "Upsert StudentArchiveRecord"
  );

  // 19. Seed Announcements, Notifications & AuditLogs
  const announcementsData = [
    {
      id: deterministicUuid("announcement:1"),
      title: "Selamat Datang di Portal EduCore SMK Nusantara Jakarta",
      body: "Seluruh civitas akademika SMK Nusantara Jakarta dapat mengakses layanan akademik, E-Poin, absensi, CBT, E-Jurnal, E-Rapor, dan E-Surat melalui portal terpadu ini.",
      targetRoles: [
        RoleCode.SISWA,
        RoleCode.GURU,
        RoleCode.STAF_TU,
        RoleCode.WAKIL_KEPALA_SEKOLAH,
        RoleCode.PEMBINA_ESKUL,
        RoleCode.ADMIN,
      ],
      isPinned: true,
      publishedAt: daysOffsetIso(-1),
      expiresAt: daysOffsetIso(14),
      createdByUserId: adminUser.id,
    },
    {
      id: deterministicUuid("announcement:2"),
      title: "Jadwal PTS Berbasis CBT Semester Ganjil",
      body: "Penilaian Tengah Semester (PTS) mata pelajaran Pemrograman Web dan Matematika telah dibuka di portal CBT. Pastikan koneksi stabil sebelum memulai ujian.",
      targetRoles: [RoleCode.SISWA, RoleCode.GURU],
      isPinned: true,
      publishedAt: daysOffsetIso(-1),
      expiresAt: daysOffsetIso(10),
      createdByUserId: stafTuSiti.userId,
    },
    {
      id: deterministicUuid("announcement:3"),
      title: "Verifikasi Jurnal Mengajar & Rekap Absensi Mingguan",
      body: "Bapak/Ibu Guru dimohon melengkapi jurnal mengajar harian dan guru piket melakukan verifikasi sebelum hari Jumat pukul 16.00 WIB.",
      targetRoles: [RoleCode.GURU, RoleCode.WAKIL_KEPALA_SEKOLAH, RoleCode.ADMIN],
      isPinned: false,
      publishedAt: daysOffsetIso(-2),
      expiresAt: daysOffsetIso(7),
      createdByUserId: piketAhmad.userId,
    },
  ];

  assertNoError(
    await supabaseAdmin
      .from("Announcement")
      .upsert(announcementsData, { onConflict: "id" })
      .select("id"),
    "Upsert Announcement"
  );

  const notificationsData = [
    {
      id: deterministicUuid("notif:naufal:1"),
      userId: naufalStudent.userId,
      module: ModuleCode.CBT,
      title: "Ujian CBT Baru Tersedia",
      message: "PTS Pemrograman Web & Mobile telah dibuka. Klik untuk mengerjakan.",
      actionUrl: "/cbt",
      isRead: false,
    },
    {
      id: deterministicUuid("notif:naufal:2"),
      userId: naufalStudent.userId,
      module: ModuleCode.ERAPOR,
      title: "E-Rapor Semester Ganjil Dipublikasikan",
      message: "Rapor Semester 1 Anda telah dipublikasikan dengan rata-rata 90.40.",
      actionUrl: "/erapor",
      isRead: false,
    },
    {
      id: deterministicUuid("notif:naufal:3"),
      userId: naufalStudent.userId,
      module: ModuleCode.EPOIN,
      title: "Poin Prestasi Disetujui (+30)",
      message: "Prestasi Juara Lomba Tingkat Provinsi/Kota telah disetujui.",
      actionUrl: "/epoin",
      isRead: true,
    },
    {
      id: deterministicUuid("notif:piket:1"),
      userId: piketAhmad.userId,
      module: ModuleCode.EPOIN,
      title: "5 Pengajuan E-Poin Menunggu Persetujuan",
      message: "Terdapat catatan poin baru yang membutuhkan verifikasi guru piket.",
      actionUrl: "/epoin",
      isRead: false,
    },
    {
      id: deterministicUuid("notif:guru-budi:1"),
      userId: guruBudi.userId,
      module: ModuleCode.CBT,
      title: "1 Jawaban Esai CBT Menunggu Penilaian",
      message: "Iqbal Maulana telah mengumpulkan ujian dan menunggu penilaian esai.",
      actionUrl: "/cbt",
      isRead: false,
    },
  ];

  assertNoError(
    await supabaseAdmin
      .from("Notification")
      .upsert(notificationsData, { onConflict: "id" })
      .select("id"),
    "Upsert Notification"
  );

  // AuditLog is append-only (UPDATE/DELETE trigger blocks updates), so only insert missing IDs.
  const auditLogsData = [
    {
      id: deterministicUuid("audit:seed:1"),
      actorUserId: adminUser.id,
      actorRole: RoleCode.ADMIN,
      module: ModuleCode.SETTINGS,
      action: "SEED_ACADEMIC_YEAR",
      entityType: "AcademicYear",
      entityId: academicYear.id,
      oldValues: null,
      newValues: { name: academicYear.name, isActive: true },
      ipAddress: "127.0.0.1",
    },
    {
      id: deterministicUuid("audit:seed:2"),
      actorUserId: stafTuSiti.userId,
      actorRole: RoleCode.STAF_TU,
      module: ModuleCode.ESURAT,
      action: "ISSUE_LETTER",
      entityType: "Letter",
      entityId: sp1LetterId,
      oldValues: null,
      newValues: { referenceNumber: "001/SP1/20260001/2026", categoryCode: "SP1" },
      ipAddress: "127.0.0.1",
    },
    {
      id: deterministicUuid("audit:seed:3"),
      actorUserId: guruBudi.userId,
      actorRole: RoleCode.GURU,
      module: ModuleCode.CBT,
      action: "PUBLISH_EXAM",
      entityType: "Exam",
      entityId: examPwbLiveId,
      oldValues: null,
      newValues: { title: "PTS Pemrograman Web & Mobile (Live)", status: ExamStatus.ONGOING },
      ipAddress: "127.0.0.1",
    },
  ];

  const existingAudits = assertNoError(
    await supabaseAdmin
      .from("AuditLog")
      .select("id")
      .in(
        "id",
        auditLogsData.map((a) => a.id)
      ),
    "Check existing AuditLog"
  );
  const existingAuditIds = new Set(existingAudits.map((a) => a.id));
  const missingAudits = auditLogsData.filter((a) => !existingAuditIds.has(a.id));
  if (missingAudits.length > 0) {
    assertNoError(
      await supabaseAdmin.from("AuditLog").insert(missingAudits).select("id"),
      "Insert AuditLog"
    );
  }

  const qrTokenData = [
    {
      id: deterministicUuid("qr-token:xrpl1-daily-sample"),
      token: "SMKNUSANTARA-QR-XRPL1-SAMPLE-2026",
      classRoomId: classRoomMap.get("X RPL 1")!.id,
      semesterId: sem1.id,
      scope: AttendanceScope.DAILY,
      teachingAssignmentId: null,
      createdByUserId: piketAhmad.userId,
      expiresAt: daysOffsetIso(1),
      isActive: true,
    },
  ];

  assertNoError(
    await supabaseAdmin
      .from("QrAttendanceToken")
      .upsert(qrTokenData, { onConflict: "token" })
      .select("id"),
    "Upsert QrAttendanceToken"
  );

  // 14. Seed Active DutyEvent + DutyEventAssignment for Guru Piket (Ahmad Fauzi)
  const wakasek = staffByUsername.get("197905122005011008")!;
  const ahmadPiket = staffByUsername.get("198207202009021004")!;
  const dutyEventId = deterministicUuid("duty-event:piket-ganjil-2026");

  assertNoError(
    await supabaseAdmin
      .from("DutyEvent")
      .upsert(
        {
          id: dutyEventId,
          title: "Piket Harian Semester Ganjil 2026/2027",
          area: "Gerbang Utama & Ruang Piket",
          startsAt: daysOffsetIso(-1),
          endsAt: daysOffsetIso(7),
          status: "ACTIVE",
          notes: "Jadwal piket verifikasi E-Poin dan absensi gerbang.",
          createdByUserId: wakasek.userId,
        },
        { onConflict: "id" }
      )
      .select("id"),
    "Upsert DutyEvent"
  );

  assertNoError(
    await supabaseAdmin
      .from("DutyEventAssignment")
      .upsert(
        {
          id: deterministicUuid("duty-assign:ahmad-piket"),
          dutyEventId,
          teacherId: ahmadPiket.staffId,
        },
        { onConflict: "dutyEventId,teacherId" }
      )
      .select("id"),
    "Upsert DutyEventAssignment"
  );

  console.log("Seed completed successfully:", {
    adminId: adminUser.id,
    academicYear: academicYear.name,
    rolesSeeded: Object.values(RoleCode).length,
    modulesSeeded: modules.length,
    permissionsSeeded: perms.length,
    rolePermissionsSeeded: rolePermRows.length,
    classRoomsSeeded: classRooms.length,
    teachersAndStaffSeeded: staffSpecs.length,
    subjectsSeeded: subjectsData.length,
    teachingAssignmentsSeeded: assignmentRows.length,
    studentsSeeded: studentSpecs.length,
    pointRecordsSeeded: pointRecordRows.length,
    pointAppealsSeeded: pointAppealsData.length,
    sanctionCasesSeeded: sanctionCases.length,
    attendanceSessionsSeeded: attendanceSessions.length,
    attendanceRecordsSeeded: attendanceRecordRows.length,
    qrTokensSeeded: qrTokenData.length,
    examsSeeded: 3,
    journalsSeeded: journalsData.length,
    reportCardsSeeded: reportCardRows.length,
    archiveRecordsSeeded: archiveRows.length,
    announcementsSeeded: announcementsData.length,
    notificationsSeeded: notificationsData.length,
  });
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
