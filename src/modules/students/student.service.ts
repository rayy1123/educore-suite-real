import crypto from "crypto";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import { hashPassword } from "@/modules/auth/password.service";
import {
  assertStudentAccess,
  getTeacherClassIds,
  type AuthenticatedContext,
} from "@/modules/auth/rbac.guard";
import {
  studentImportRowSchema,
  type CreateStudentInput,
  type StudentImportRowInput,
  type StudentListQuery,
  type UpdateStudentInput,
} from "@/lib/validators/student";

const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

function emptyToNull(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

const STUDENT_SUMMARY_SELECT = `
  id,
  userId,
  nis,
  nisn,
  fullName,
  gender,
  birthPlace,
  birthDate,
  address,
  phone,
  photoUrl,
  entryYear,
  status,
  createdAt,
  updatedAt,
  user:User(id, username, email, isActive),
  guardians:Guardian(id, relation, fullName, phone, email, occupation),
  enrollments:ClassEnrollment(
    id,
    classRoomId,
    academicYearId,
    isActive,
    createdAt,
    classRoom:ClassRoom(
      id,
      name,
      gradeLevel,
      major:Major(id, code, name)
    ),
    academicYear:AcademicYear(id, name)
  )
`;

interface RawEnrollment {
  id: string;
  classRoomId: string;
  academicYearId: string;
  isActive: boolean;
  createdAt?: string;
  classRoom: {
    id: string;
    name: string;
    gradeLevel: number;
    major: { id: string; code: string; name: string };
  };
  academicYear: { id: string; name: string };
}

function formatStudentRow(
  row: Record<string, unknown>,
  onlyActiveLatestEnrollment = true,
  redactGuardianPii = false,
) {
  const userRel = Array.isArray(row.user)
    ? (row.user[0] ?? null)
    : (row.user ?? null);
  const rawEnrollments = ((row.enrollments ?? []) as RawEnrollment[])
    .slice()
    .sort((a, b) =>
      String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")),
    );
  const filteredEnrollments = onlyActiveLatestEnrollment
    ? rawEnrollments.filter((e) => e.isActive).slice(0, 1)
    : rawEnrollments;

  return {
    id: row.id as string,
    userId: row.userId as string,
    nis: row.nis as string,
    nisn: (row.nisn as string | null) ?? null,
    fullName: row.fullName as string,
    gender: row.gender as string,
    birthPlace: redactGuardianPii ? null : ((row.birthPlace as string | null) ?? null),
    birthDate: redactGuardianPii ? null : ((row.birthDate as string | null) ?? null),
    address: redactGuardianPii ? null : ((row.address as string | null) ?? null),
    phone: redactGuardianPii ? null : ((row.phone as string | null) ?? null),
    photoUrl: (row.photoUrl as string | null) ?? null,
    entryYear: row.entryYear as number,
    status: row.status as string,
    createdAt: row.createdAt as string,
    updatedAt: row.updatedAt as string,
    user: userRel,
    guardians: redactGuardianPii ? [] : ((row.guardians as unknown[]) ?? []),
    enrollments: filteredEnrollments.map((e) => ({
      id: e.id,
      classRoomId: e.classRoomId,
      academicYearId: e.academicYearId,
      isActive: e.isActive,
      classRoom: e.classRoom,
      academicYear: e.academicYear,
    })),
  };
}

export async function listStudents(
  auth: AuthenticatedContext,
  query: StudentListQuery,
) {
  const { page, limit, search, classRoomId, majorId, status, sortBy, sortOrder } =
    query;

  if (auth.roleCode === "SISWA" && !auth.studentId) {
    return {
      items: [],
      meta: { page, limit, total: 0, totalPages: 1 },
    };
  }

  let teacherClassIds: string[] | null = null;
  if (auth.roleCode === "GURU") {
    teacherClassIds = await getTeacherClassIds(auth);
    if (teacherClassIds.length === 0) {
      return {
        items: [],
        meta: { page, limit, total: 0, totalPages: 1 },
      };
    }
    if (classRoomId && !teacherClassIds.includes(classRoomId)) {
      throw new AppError(
        "FORBIDDEN",
        "Anda hanya dapat mengakses data siswa pada kelas yang Anda ampu",
      );
    }
  }

  let enrollmentStudentIds: string[] | null = null;
  if (classRoomId || majorId || teacherClassIds) {
    let enrollQuery = supabaseAdmin
      .from("ClassEnrollment")
      .select("studentId, classRoom:ClassRoom!inner(majorId)")
      .eq("isActive", true);

    if (classRoomId) {
      enrollQuery = enrollQuery.eq("classRoomId", classRoomId);
    } else if (teacherClassIds) {
      enrollQuery = enrollQuery.in("classRoomId", teacherClassIds);
    }
    if (majorId) {
      enrollQuery = enrollQuery.eq("classRoom.majorId", majorId);
    }

    const { data: enrollRows, error: enrollErr } = await enrollQuery;
    if (enrollErr) throw enrollErr;

    enrollmentStudentIds = Array.from(
      new Set((enrollRows ?? []).map((r) => r.studentId as string)),
    );

    if (enrollmentStudentIds.length === 0) {
      return {
        items: [],
        meta: { page, limit, total: 0, totalPages: 1 },
      };
    }
  }

  const skip = (page - 1) * limit;

  let studentQuery = supabaseAdmin
    .from("Student")
    .select(STUDENT_SUMMARY_SELECT, { count: "exact" })
    .is("deletedAt", null);

  if (auth.roleCode === "SISWA" && auth.studentId) {
    studentQuery = studentQuery.eq("id", auth.studentId);
  }
  if (status) {
    studentQuery = studentQuery.eq("status", status);
  }
  if (search) {
    studentQuery = studentQuery.or(
      `fullName.ilike.%${search}%,nis.ilike.%${search}%,nisn.ilike.%${search}%`,
    );
  }
  if (enrollmentStudentIds) {
    studentQuery = studentQuery.in("id", enrollmentStudentIds);
  }

  const { data, count, error } = await studentQuery
    .order(sortBy, { ascending: sortOrder === "asc" })
    .range(skip, skip + limit - 1);

  if (error) throw error;

  const total = count ?? 0;
  const redactGuardianPii = auth.roleCode === "GURU" || auth.roleCode === "PEMBINA_ESKUL";

  return {
    items: (data ?? []).map((row) =>
      formatStudentRow(
        row as unknown as Record<string, unknown>,
        true,
        redactGuardianPii,
      ),
    ),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getStudentById(
  auth: AuthenticatedContext,
  studentId: string,
) {
  assertStudentAccess(auth, studentId);

  if (auth.roleCode === "GURU") {
    const teacherClassIds = await getTeacherClassIds(auth);
    if (teacherClassIds.length === 0) {
      throw new AppError("FORBIDDEN", "Anda tidak memiliki akses ke profil siswa ini");
    }
    const { data: activeEnr, error: enrErr } = await supabaseAdmin
      .from("ClassEnrollment")
      .select("id")
      .eq("studentId", studentId)
      .eq("isActive", true)
      .in("classRoomId", teacherClassIds)
      .limit(1)
      .maybeSingle();
    if (enrErr) throw enrErr;
    if (!activeEnr) {
      throw new AppError(
        "FORBIDDEN",
        "Anda hanya dapat mengakses siswa dari kelas yang Anda ampu",
      );
    }
  }

  const { data: student, error } = await supabaseAdmin
    .from("Student")
    .select(STUDENT_SUMMARY_SELECT)
    .eq("id", studentId)
    .is("deletedAt", null)
    .maybeSingle();

  if (error) throw error;

  if (!student) {
    throw new AppError("NOT_FOUND", "Data siswa tidak ditemukan");
  }

  const redactGuardianPii = auth.roleCode === "GURU" || auth.roleCode === "PEMBINA_ESKUL";
  return formatStudentRow(
    student as unknown as Record<string, unknown>,
    false,
    redactGuardianPii,
  );
}

export async function createStudent(
  auth: AuthenticatedContext,
  input: CreateStudentInput,
  ipAddress?: string | null,
) {
  const nisn = emptyToNull(input.nisn);
  const email = emptyToNull(input.email);
  const username = input.username?.trim() || input.nis;

  // Check duplicate NIS / NISN
  const { data: existingStudent, error: dupStuErr } = await supabaseAdmin
    .from("Student")
    .select("nis, nisn")
    .or(nisn ? `nis.eq.${input.nis},nisn.eq.${nisn}` : `nis.eq.${input.nis}`)
    .limit(1)
    .maybeSingle();

  if (dupStuErr) throw dupStuErr;

  if (existingStudent) {
    if (existingStudent.nis === input.nis) {
      throw new AppError("CONFLICT", "NIS sudah terdaftar", [
        { field: "nis", message: "NIS sudah digunakan" },
      ]);
    }
    throw new AppError("CONFLICT", "NISN sudah terdaftar", [
      { field: "nisn", message: "NISN sudah digunakan" },
    ]);
  }

  // Check duplicate User username / email
  const { data: existingUser, error: dupUserErr } = await supabaseAdmin
    .from("User")
    .select("username, email")
    .or(
      email
        ? `username.eq.${username},email.eq.${email}`
        : `username.eq.${username}`,
    )
    .limit(1)
    .maybeSingle();

  if (dupUserErr) throw dupUserErr;

  if (existingUser) {
    if (existingUser.username === username) {
      throw new AppError("CONFLICT", "Username sudah terdaftar", [
        { field: "username", message: "Username sudah digunakan" },
      ]);
    }
    throw new AppError("CONFLICT", "Email sudah terdaftar", [
      { field: "email", message: "Email sudah digunakan" },
    ]);
  }

  // Resolve academicYearId if classRoomId is provided
  let resolvedAcademicYearId = emptyToNull(input.academicYearId);
  if (input.classRoomId) {
    const { data: classRoom, error: clsErr } = await supabaseAdmin
      .from("ClassRoom")
      .select("id, academicYearId")
      .eq("id", input.classRoomId)
      .maybeSingle();

    if (clsErr) throw clsErr;
    if (!classRoom) {
      throw new AppError("NOT_FOUND", "Kelas tidak ditemukan", [
        { field: "classRoomId", message: "Kelas tidak valid" },
      ]);
    }
    resolvedAcademicYearId = resolvedAcademicYearId ?? classRoom.academicYearId;
  }

  const rawPassword =
    input.password ??
    (input.createAccount ? input.nis : crypto.randomBytes(16).toString("hex"));
  const passwordHash = await hashPassword(rawPassword);

  const studentId = await withPgTransaction(async (client) => {
    const userRes = await client.query<{ id: string }>(
      `INSERT INTO "User" ("username", "email", "passwordHash", "roleCode", "isActive")
       VALUES ($1, $2, $3, 'SISWA', $4)
       RETURNING id`,
      [username, email, passwordHash, input.createAccount],
    );
    const userId = userRes.rows[0]!.id;

    const studentRes = await client.query<{
      id: string;
      nis: string;
      fullName: string;
      entryYear: number;
      status: string;
    }>(
      `INSERT INTO "Student" ("userId", "nis", "nisn", "fullName", "gender", "birthPlace", "birthDate", "address", "phone", "entryYear", "status")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id, nis, "fullName", "entryYear", status`,
      [
        userId,
        input.nis,
        nisn,
        input.fullName,
        input.gender,
        emptyToNull(input.birthPlace),
        input.birthDate ? new Date(input.birthDate) : null,
        emptyToNull(input.address),
        emptyToNull(input.phone),
        input.entryYear,
        input.status,
      ],
    );
    const student = studentRes.rows[0]!;

    if (input.guardians && input.guardians.length > 0) {
      for (const g of input.guardians) {
        await client.query(
          `INSERT INTO "Guardian" ("studentId", "relation", "fullName", "phone", "email", "occupation")
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            student.id,
            g.relation,
            g.fullName,
            g.phone,
            emptyToNull(g.email),
            emptyToNull(g.occupation),
          ],
        );
      }
    }

    if (input.classRoomId && resolvedAcademicYearId) {
      await client.query(
        `INSERT INTO "ClassEnrollment" ("studentId", "classRoomId", "academicYearId", "isActive")
         VALUES ($1, $2, $3, true)`,
        [student.id, input.classRoomId, resolvedAcademicYearId],
      );
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'STUDENTS', 'CREATE', 'Student', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        student.id,
        JSON.stringify({
          nis: student.nis,
          fullName: student.fullName,
          entryYear: student.entryYear,
          status: student.status,
        }),
        ipAddress ?? null,
      ],
    );

    return student.id;
  });

  const { data: created, error: fetchErr } = await supabaseAdmin
    .from("Student")
    .select(STUDENT_SUMMARY_SELECT)
    .eq("id", studentId)
    .single();

  if (fetchErr || !created) {
    throw fetchErr ?? new Error("Failed to fetch created student");
  }

  return formatStudentRow(
    created as unknown as Record<string, unknown>,
    true,
  );
}

export async function updateStudent(
  auth: AuthenticatedContext,
  studentId: string,
  input: UpdateStudentInput,
  ipAddress?: string | null,
) {
  const { data: existing, error: existingErr } = await supabaseAdmin
    .from("Student")
    .select("id, nis, nisn, fullName, status, entryYear")
    .eq("id", studentId)
    .is("deletedAt", null)
    .maybeSingle();

  if (existingErr) throw existingErr;

  if (!existing) {
    throw new AppError("NOT_FOUND", "Data siswa tidak ditemukan");
  }

  const nextNis = input.nis ?? existing.nis;
  const nextNisn =
    input.nisn !== undefined ? emptyToNull(input.nisn) : existing.nisn;

  if (input.nis && input.nis !== existing.nis) {
    const { data: dupNis, error: dupErr } = await supabaseAdmin
      .from("Student")
      .select("id")
      .eq("nis", input.nis)
      .neq("id", studentId)
      .limit(1)
      .maybeSingle();

    if (dupErr) throw dupErr;
    if (dupNis) {
      throw new AppError("CONFLICT", "NIS sudah digunakan siswa lain", [
        { field: "nis", message: "NIS sudah terdaftar" },
      ]);
    }
  }

  if (nextNisn && nextNisn !== existing.nisn) {
    const { data: dupNisn, error: dupErr } = await supabaseAdmin
      .from("Student")
      .select("id")
      .eq("nisn", nextNisn)
      .neq("id", studentId)
      .limit(1)
      .maybeSingle();

    if (dupErr) throw dupErr;
    if (dupNisn) {
      throw new AppError("CONFLICT", "NISN sudah digunakan siswa lain", [
        { field: "nisn", message: "NISN sudah terdaftar" },
      ]);
    }
  }

  let resolvedAcademicYearId = emptyToNull(input.academicYearId);
  if (input.classRoomId) {
    const { data: classRoom, error: clsErr } = await supabaseAdmin
      .from("ClassRoom")
      .select("id, academicYearId")
      .eq("id", input.classRoomId)
      .maybeSingle();

    if (clsErr) throw clsErr;
    if (!classRoom) {
      throw new AppError("NOT_FOUND", "Kelas tidak ditemukan", [
        { field: "classRoomId", message: "Kelas tidak valid" },
      ]);
    }
    resolvedAcademicYearId = resolvedAcademicYearId ?? classRoom.academicYearId;
  }

  await withPgTransaction(async (client) => {
    const setClauses: string[] = [];
    const values: unknown[] = [];
    const addField = (col: string, val: unknown) => {
      values.push(val);
      setClauses.push(`"${col}" = $${values.length}`);
    };

    if (input.nis !== undefined) addField("nis", nextNis);
    if (input.nisn !== undefined) addField("nisn", nextNisn);
    if (input.fullName !== undefined) addField("fullName", input.fullName);
    if (input.gender !== undefined) addField("gender", input.gender);
    if (input.birthPlace !== undefined)
      addField("birthPlace", emptyToNull(input.birthPlace));
    if (input.birthDate !== undefined)
      addField("birthDate", input.birthDate ? new Date(input.birthDate) : null);
    if (input.address !== undefined)
      addField("address", emptyToNull(input.address));
    if (input.phone !== undefined) addField("phone", emptyToNull(input.phone));
    if (input.entryYear !== undefined) addField("entryYear", input.entryYear);
    if (input.status !== undefined) addField("status", input.status);

    if (setClauses.length > 0) {
      values.push(studentId);
      await client.query(
        `UPDATE "Student" SET ${setClauses.join(", ")} WHERE id = $${values.length}`,
        values,
      );
    }

    if (input.guardians !== undefined) {
      await client.query(`DELETE FROM "Guardian" WHERE "studentId" = $1`, [
        studentId,
      ]);
      for (const g of input.guardians) {
        await client.query(
          `INSERT INTO "Guardian" ("studentId", "relation", "fullName", "phone", "email", "occupation")
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            studentId,
            g.relation,
            g.fullName,
            g.phone,
            emptyToNull(g.email),
            emptyToNull(g.occupation),
          ],
        );
      }
    }

    if (input.classRoomId && resolvedAcademicYearId) {
      await client.query(
        `UPDATE "ClassEnrollment" SET "isActive" = false WHERE "studentId" = $1 AND "isActive" = true`,
        [studentId],
      );
      await client.query(
        `INSERT INTO "ClassEnrollment" ("studentId", "classRoomId", "academicYearId", "isActive")
         VALUES ($1, $2, $3, true)
         ON CONFLICT ("studentId", "academicYearId")
         DO UPDATE SET "classRoomId" = EXCLUDED."classRoomId", "isActive" = true`,
        [studentId, input.classRoomId, resolvedAcademicYearId],
      );
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "oldValues", "newValues", "ipAddress")
       VALUES ($1, $2, 'STUDENTS', 'UPDATE', 'Student', $3, $4::jsonb, $5::jsonb, $6)`,
      [
        auth.userId,
        auth.roleCode,
        studentId,
        JSON.stringify({
          nis: existing.nis,
          fullName: existing.fullName,
          status: existing.status,
        }),
        JSON.stringify({
          ...(input.nis !== undefined ? { nis: input.nis } : {}),
          ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.classRoomId !== undefined
            ? { classRoomId: input.classRoomId }
            : {}),
        }),
        ipAddress ?? null,
      ],
    );
  });

  const { data: updated, error: fetchErr } = await supabaseAdmin
    .from("Student")
    .select(STUDENT_SUMMARY_SELECT)
    .eq("id", studentId)
    .single();

  if (fetchErr || !updated) {
    throw fetchErr ?? new Error("Failed to fetch updated student");
  }

  return formatStudentRow(
    updated as unknown as Record<string, unknown>,
    true,
  );
}

export async function softDeleteStudent(
  auth: AuthenticatedContext,
  studentId: string,
  ipAddress?: string | null,
) {
  const { data: existing, error: existingErr } = await supabaseAdmin
    .from("Student")
    .select("id, userId, nis, fullName")
    .eq("id", studentId)
    .is("deletedAt", null)
    .maybeSingle();

  if (existingErr) throw existingErr;

  if (!existing) {
    throw new AppError("NOT_FOUND", "Data siswa tidak ditemukan");
  }

  const now = new Date();

  await withPgTransaction(async (client) => {
    await client.query(
      `UPDATE "Student" SET "deletedAt" = $1 WHERE id = $2`,
      [now, studentId],
    );

    await client.query(
      `UPDATE "User" SET "isActive" = false, "deletedAt" = $1 WHERE id = $2`,
      [now, existing.userId],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "oldValues", "ipAddress")
       VALUES ($1, $2, 'STUDENTS', 'DELETE', 'Student', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        studentId,
        JSON.stringify({
          nis: existing.nis,
          fullName: existing.fullName,
        }),
        ipAddress ?? null,
      ],
    );
  });

  return { id: studentId, deletedAt: now.toISOString() };
}

function normalizeRawImportRow(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const get = (...keys: string[]) => {
    for (const k of keys) {
      if (raw[k] !== undefined && raw[k] !== null && String(raw[k]).trim() !== "") {
        return String(raw[k]).trim();
      }
    }
    return undefined;
  };

  return {
    nis: get("nis", "NIS") ?? "",
    nisn: get("nisn", "NISN") ?? null,
    fullName: get("fullName", "full_name", "nama", "Nama", "Nama Lengkap") ?? "",
    gender: get("gender", "jenis_kelamin", "JK", "Gender") ?? "",
    birthPlace: get("birthPlace", "birth_place", "tempat_lahir") ?? null,
    birthDate: get("birthDate", "birth_date", "tanggal_lahir") ?? null,
    address: get("address", "alamat") ?? null,
    phone: get("phone", "telepon", "no_hp") ?? null,
    entryYear: get("entryYear", "entry_year", "tahun_masuk") ?? 2026,
    className: get("className", "class_name", "kelas", "Kelas") ?? null,
    guardianName: get("guardianName", "guardian_name", "nama_wali") ?? null,
    guardianPhone: get("guardianPhone", "guardian_phone", "telepon_wali") ?? null,
    guardianRelation:
      get("guardianRelation", "guardian_relation", "hubungan_wali") ?? "GUARDIAN",
  };
}

async function parseImportFile(
  file: File,
): Promise<Record<string, unknown>[]> {
  if (file.size === 0) {
    throw new AppError("VALIDATION_ERROR", "File import kosong");
  }
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Ukuran file melebihi batas maksimal 5 MB",
    );
  }

  const fileName = file.name.toLowerCase();

  if (fileName.endsWith(".csv")) {
    const text = await file.text();
    const parsed = Papa.parse<Record<string, unknown>>(text, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim(),
    });
    if (parsed.errors.length > 0 && parsed.data.length === 0) {
      throw new AppError("VALIDATION_ERROR", "Gagal membaca file CSV", [
        { message: parsed.errors[0]?.message ?? "Format CSV tidak valid" },
      ]);
    }
    return parsed.data;
  }

  if (fileName.endsWith(".xlsx")) {
    const buffer = await file.arrayBuffer();
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);
    const worksheet = workbook.worksheets[0];
    if (!worksheet) {
      throw new AppError("VALIDATION_ERROR", "Worksheet Excel tidak ditemukan");
    }

    const headers: string[] = [];
    const rows: Record<string, unknown>[] = [];

    worksheet.eachRow((row, rowNumber) => {
      const values = row.values as unknown[];
      if (rowNumber === 1) {
        for (let i = 1; i < values.length; i += 1) {
          headers[i] = String(values[i] ?? "").trim();
        }
        return;
      }

      const record: Record<string, unknown> = {};
      let hasValue = false;
      for (let i = 1; i < headers.length; i += 1) {
        const key = headers[i];
        if (!key) continue;
        const cellVal = values[i];
        if (cellVal !== undefined && cellVal !== null && String(cellVal).trim() !== "") {
          hasValue = true;
          record[key] =
            cellVal instanceof Date
              ? cellVal.toISOString().slice(0, 10)
              : String(cellVal).trim();
        }
      }
      if (hasValue) {
        rows.push(record);
      }
    });

    return rows;
  }

  throw new AppError(
    "VALIDATION_ERROR",
    "Format file tidak didukung. Gunakan .csv atau .xlsx",
  );
}

export interface ImportRowPreview {
  rowNumber: number;
  nis: string;
  fullName: string;
  valid: boolean;
  errors: string[];
  data?: StudentImportRowInput;
}

export async function importStudents(
  auth: AuthenticatedContext,
  file: File,
  dryRun: boolean,
  ipAddress?: string | null,
) {
  const rawRows = await parseImportFile(file);
  if (rawRows.length === 0) {
    throw new AppError("VALIDATION_ERROR", "Tidak ada baris data pada file");
  }

  const seenNis = new Set<string>();
  const parsedRows: ImportRowPreview[] = [];

  for (let i = 0; i < rawRows.length; i += 1) {
    const rowNumber = i + 2; // 1-based + header row
    const normalized = normalizeRawImportRow(rawRows[i] ?? {});
    const result = studentImportRowSchema.safeParse(normalized);

    if (!result.success) {
      parsedRows.push({
        rowNumber,
        nis: String(normalized.nis ?? ""),
        fullName: String(normalized.fullName ?? ""),
        valid: false,
        errors: result.error.issues.map(
          (issue) => `${issue.path.join(".") || "row"}: ${issue.message}`,
        ),
      });
      continue;
    }

    const rowErrors: string[] = [];
    if (seenNis.has(result.data.nis)) {
      rowErrors.push(`NIS ${result.data.nis} duplikat di dalam file`);
    }
    seenNis.add(result.data.nis);

    parsedRows.push({
      rowNumber,
      nis: result.data.nis,
      fullName: result.data.fullName,
      valid: rowErrors.length === 0,
      errors: rowErrors,
      data: result.data,
    });
  }

  // Check existing NIS in database
  const candidateNis = parsedRows
    .filter((r) => r.data)
    .map((r) => r.data!.nis);

  if (candidateNis.length > 0) {
    const { data: existingStudents, error: existErr } = await supabaseAdmin
      .from("Student")
      .select("nis")
      .in("nis", candidateNis);

    if (existErr) throw existErr;

    const existingSet = new Set((existingStudents ?? []).map((s) => s.nis));

    for (const row of parsedRows) {
      if (row.data && existingSet.has(row.data.nis)) {
        row.valid = false;
        row.errors.push(`NIS ${row.data.nis} sudah terdaftar di database`);
      }
    }
  }

  const validRows = parsedRows.filter((r) => r.valid && r.data);
  const errorCount = parsedRows.length - validRows.length;

  if (dryRun) {
    return {
      dryRun: true,
      totalRows: parsedRows.length,
      validCount: validRows.length,
      errorCount,
      rows: parsedRows.map((r) => ({
        rowNumber: r.rowNumber,
        nis: r.nis,
        fullName: r.fullName,
        valid: r.valid,
        errors: r.errors,
      })),
    };
  }

  if (errorCount > 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Import dibatalkan karena terdapat ${errorCount} baris tidak valid`,
      parsedRows
        .filter((r) => !r.valid)
        .slice(0, 10)
        .map((r) => ({
          field: `row_${r.rowNumber}`,
          message: r.errors.join("; "),
        })),
    );
  }

  // Resolve active academic year & classrooms for optional className matching
  const { data: activeYear, error: yearErr } = await supabaseAdmin
    .from("AcademicYear")
    .select("id")
    .eq("isActive", true)
    .limit(1)
    .maybeSingle();

  if (yearErr) throw yearErr;

  let classRooms: Array<{ id: string; name: string }> = [];
  if (activeYear) {
    const { data: clsData, error: clsErr } = await supabaseAdmin
      .from("ClassRoom")
      .select("id, name")
      .eq("academicYearId", activeYear.id);
    if (clsErr) throw clsErr;
    classRooms = clsData ?? [];
  }

  const classRoomMap = new Map(
    classRooms.map((c) => [c.name.trim().toUpperCase(), c.id]),
  );

  // Pre-hash passwords outside transaction
  const prepared = await Promise.all(
    validRows.map(async (r) => ({
      data: r.data!,
      passwordHash: await hashPassword(r.data!.nis),
    })),
  );

  const insertedCount = await withPgTransaction(async (client) => {
    let count = 0;
    for (const item of prepared) {
      const row = item.data;
      const userRes = await client.query<{ id: string }>(
        `INSERT INTO "User" ("username", "passwordHash", "roleCode", "isActive")
         VALUES ($1, $2, 'SISWA', true)
         RETURNING id`,
        [row.nis, item.passwordHash],
      );
      const userId = userRes.rows[0]!.id;

      const studentRes = await client.query<{ id: string }>(
        `INSERT INTO "Student" ("userId", "nis", "nisn", "fullName", "gender", "birthPlace", "birthDate", "address", "phone", "entryYear", "status")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'ACTIVE')
         RETURNING id`,
        [
          userId,
          row.nis,
          emptyToNull(row.nisn),
          row.fullName,
          row.gender,
          emptyToNull(row.birthPlace),
          row.birthDate ? new Date(row.birthDate) : null,
          emptyToNull(row.address),
          emptyToNull(row.phone),
          row.entryYear,
        ],
      );
      const studentId = studentRes.rows[0]!.id;

      if (row.guardianName && row.guardianPhone) {
        await client.query(
          `INSERT INTO "Guardian" ("studentId", "relation", "fullName", "phone")
           VALUES ($1, $2, $3, $4)`,
          [studentId, row.guardianRelation, row.guardianName, row.guardianPhone],
        );
      }

      if (row.className && activeYear) {
        const matchedClassId = classRoomMap.get(row.className.toUpperCase());
        if (matchedClassId) {
          await client.query(
            `INSERT INTO "ClassEnrollment" ("studentId", "classRoomId", "academicYearId", "isActive")
             VALUES ($1, $2, $3, true)`,
            [studentId, matchedClassId, activeYear.id],
          );
        }
      }

      count += 1;
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'STUDENTS', 'IMPORT', 'Student', 'bulk_import', $3::jsonb, $4)`,
      [
        auth.userId,
        auth.roleCode,
        JSON.stringify({
          fileName: file.name,
          insertedCount: count,
        }),
        ipAddress ?? null,
      ],
    );

    return count;
  });

  return {
    dryRun: false,
    totalRows: parsedRows.length,
    validCount: validRows.length,
    errorCount: 0,
    insertedCount,
  };
}
