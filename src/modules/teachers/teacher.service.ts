import type { RoleCode } from "@/lib/enums";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import { hashPassword } from "@/modules/auth/password.service";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import type {
  AssignTeachingInput,
  CreateTeacherInput,
  TeacherListQuery,
  UpdateTeacherInput,
} from "@/lib/validators/teacher";

function emptyToNull(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

const STAFF_TO_ROLE: Record<string, RoleCode> = {
  TEACHER: "GURU",
  TU_STAFF: "STAF_TU",
  PIKET: "GURU",
  PEMBINA: "PEMBINA_ESKUL",
};

const TEACHER_SUMMARY_SELECT = `
  id,
  userId,
  nip,
  nuptk,
  fullName,
  staffType,
  phone,
  email,
  photoUrl,
  isActive,
  createdAt,
  updatedAt,
  user:User(id, username, email, roleCode, isActive),
  homeroomClasses:ClassRoom(id, name, gradeLevel, academicYearId),
  teachingAssignments:TeachingAssignment(
    id,
    subjectId,
    classRoomId,
    semesterId,
    subject:Subject(id, code, name),
    classRoom:ClassRoom(id, name, gradeLevel),
    semester:Semester(id, number, name)
  )
`;

function formatTeacherRow(row: Record<string, unknown>) {
  const userRel = Array.isArray(row.user)
    ? (row.user[0] ?? null)
    : (row.user ?? null);

  return {
    id: row.id as string,
    userId: row.userId as string,
    nip: (row.nip as string | null) ?? null,
    nuptk: (row.nuptk as string | null) ?? null,
    fullName: row.fullName as string,
    staffType: row.staffType as string,
    phone: (row.phone as string | null) ?? null,
    email: (row.email as string | null) ?? null,
    photoUrl: (row.photoUrl as string | null) ?? null,
    isActive: row.isActive as boolean,
    createdAt: row.createdAt as string,
    updatedAt: row.updatedAt as string,
    user: userRel,
    homeroomClasses: (row.homeroomClasses as unknown[]) ?? [],
    teachingAssignments: (row.teachingAssignments as unknown[]) ?? [],
  };
}

export async function listTeachers(
  auth: AuthenticatedContext,
  query: TeacherListQuery,
) {
  const { page, limit, search, staffType, isActive, sortBy, sortOrder } = query;

  if (auth.roleCode === "GURU" && !auth.teacherId) {
    return {
      items: [],
      meta: { page, limit, total: 0, totalPages: 1 },
    };
  }

  const skip = (page - 1) * limit;

  let teacherQuery = supabaseAdmin
    .from("TeacherStaff")
    .select(TEACHER_SUMMARY_SELECT, { count: "exact" })
    .is("deletedAt", null);

  if (auth.roleCode === "GURU" && auth.teacherId) {
    teacherQuery = teacherQuery.eq("id", auth.teacherId);
  }
  if (staffType) {
    teacherQuery = teacherQuery.eq("staffType", staffType);
  }
  if (isActive !== undefined) {
    teacherQuery = teacherQuery.eq("isActive", isActive === "true");
  }
  if (search) {
    teacherQuery = teacherQuery.or(
      `fullName.ilike.%${search}%,nip.ilike.%${search}%,nuptk.ilike.%${search}%,email.ilike.%${search}%`,
    );
  }

  const { data, count, error } = await teacherQuery
    .order(sortBy, { ascending: sortOrder === "asc" })
    .range(skip, skip + limit - 1);

  if (error) throw error;

  const total = count ?? 0;

  return {
    items: (data ?? []).map((row) =>
      formatTeacherRow(row as unknown as Record<string, unknown>),
    ),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function getTeacherById(
  auth: AuthenticatedContext,
  teacherId: string,
) {
  if (auth.roleCode === "GURU" && auth.teacherId !== teacherId) {
    throw new AppError(
      "FORBIDDEN",
      "Anda hanya diizinkan mengakses profil Anda sendiri",
    );
  }

  const { data: teacher, error } = await supabaseAdmin
    .from("TeacherStaff")
    .select(TEACHER_SUMMARY_SELECT)
    .eq("id", teacherId)
    .is("deletedAt", null)
    .maybeSingle();

  if (error) throw error;

  if (!teacher) {
    throw new AppError("NOT_FOUND", "Data guru/staf tidak ditemukan");
  }

  return formatTeacherRow(teacher as unknown as Record<string, unknown>);
}

export async function createTeacher(
  auth: AuthenticatedContext,
  input: CreateTeacherInput,
  ipAddress?: string | null,
) {
  const nip = emptyToNull(input.nip);
  const nuptk = emptyToNull(input.nuptk);
  const email = emptyToNull(input.email);
  const username = input.username.trim();

  if (nip || nuptk) {
    const orParts = [
      ...(nip ? [`nip.eq.${nip}`] : []),
      ...(nuptk ? [`nuptk.eq.${nuptk}`] : []),
    ];
    const { data: existingTeacher, error: dupTeaErr } = await supabaseAdmin
      .from("TeacherStaff")
      .select("nip, nuptk")
      .or(orParts.join(","))
      .limit(1)
      .maybeSingle();

    if (dupTeaErr) throw dupTeaErr;

    if (existingTeacher) {
      if (nip && existingTeacher.nip === nip) {
        throw new AppError("CONFLICT", "NIP sudah terdaftar", [
          { field: "nip", message: "NIP sudah digunakan" },
        ]);
      }
      throw new AppError("CONFLICT", "NUPTK sudah terdaftar", [
        { field: "nuptk", message: "NUPTK sudah digunakan" },
      ]);
    }
  }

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

  const passwordHash = await hashPassword(input.password);
  const roleCode: RoleCode = STAFF_TO_ROLE[input.staffType] ?? "GURU";

  const teacherId = await withPgTransaction(async (client) => {
    const userRes = await client.query<{ id: string }>(
      `INSERT INTO "User" ("username", "email", "passwordHash", "roleCode", "isActive")
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [username, email, passwordHash, roleCode, input.isActive],
    );
    const userId = userRes.rows[0]!.id;

    const teacherRes = await client.query<{
      id: string;
      nip: string | null;
      fullName: string;
      staffType: string;
    }>(
      `INSERT INTO "TeacherStaff" ("userId", "nip", "nuptk", "fullName", "staffType", "phone", "email", "isActive")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, nip, "fullName", "staffType"`,
      [
        userId,
        nip,
        nuptk,
        input.fullName,
        input.staffType,
        emptyToNull(input.phone),
        email,
        input.isActive,
      ],
    );
    const teacher = teacherRes.rows[0]!;

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'TEACHERS', 'CREATE', 'TeacherStaff', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        teacher.id,
        JSON.stringify({
          nip: teacher.nip,
          fullName: teacher.fullName,
          staffType: teacher.staffType,
          roleCode,
        }),
        ipAddress ?? null,
      ],
    );

    return teacher.id;
  });

  const { data: created, error: fetchErr } = await supabaseAdmin
    .from("TeacherStaff")
    .select(TEACHER_SUMMARY_SELECT)
    .eq("id", teacherId)
    .single();

  if (fetchErr || !created) {
    throw fetchErr ?? new Error("Failed to fetch created teacher");
  }

  return formatTeacherRow(created as unknown as Record<string, unknown>);
}

export async function updateTeacher(
  auth: AuthenticatedContext,
  teacherId: string,
  input: UpdateTeacherInput,
  ipAddress?: string | null,
) {
  const { data: existing, error: existingErr } = await supabaseAdmin
    .from("TeacherStaff")
    .select("id, userId, nip, nuptk, fullName, staffType, email, isActive")
    .eq("id", teacherId)
    .is("deletedAt", null)
    .maybeSingle();

  if (existingErr) throw existingErr;

  if (!existing) {
    throw new AppError("NOT_FOUND", "Data guru/staf tidak ditemukan");
  }

  const nextNip =
    input.nip !== undefined ? emptyToNull(input.nip) : existing.nip;
  const nextNuptk =
    input.nuptk !== undefined ? emptyToNull(input.nuptk) : existing.nuptk;
  const nextEmail =
    input.email !== undefined ? emptyToNull(input.email) : existing.email;

  if (nextNip && nextNip !== existing.nip) {
    const { data: dup, error: dupErr } = await supabaseAdmin
      .from("TeacherStaff")
      .select("id")
      .eq("nip", nextNip)
      .neq("id", teacherId)
      .limit(1)
      .maybeSingle();
    if (dupErr) throw dupErr;
    if (dup) {
      throw new AppError("CONFLICT", "NIP sudah digunakan", [
        { field: "nip", message: "NIP sudah terdaftar" },
      ]);
    }
  }

  if (nextNuptk && nextNuptk !== existing.nuptk) {
    const { data: dup, error: dupErr } = await supabaseAdmin
      .from("TeacherStaff")
      .select("id")
      .eq("nuptk", nextNuptk)
      .neq("id", teacherId)
      .limit(1)
      .maybeSingle();
    if (dupErr) throw dupErr;
    if (dup) {
      throw new AppError("CONFLICT", "NUPTK sudah digunakan", [
        { field: "nuptk", message: "NUPTK sudah terdaftar" },
      ]);
    }
  }

  if (nextEmail && nextEmail !== existing.email) {
    const { data: dupEmail, error: dupErr } = await supabaseAdmin
      .from("User")
      .select("id")
      .eq("email", nextEmail)
      .neq("id", existing.userId)
      .limit(1)
      .maybeSingle();
    if (dupErr) throw dupErr;
    if (dupEmail) {
      throw new AppError("CONFLICT", "Email sudah digunakan", [
        { field: "email", message: "Email sudah terdaftar" },
      ]);
    }
  }

  await withPgTransaction(async (client) => {
    const setClauses: string[] = [];
    const values: unknown[] = [];
    const addField = (col: string, val: unknown) => {
      values.push(val);
      setClauses.push(`"${col}" = $${values.length}`);
    };

    if (input.nip !== undefined) addField("nip", nextNip);
    if (input.nuptk !== undefined) addField("nuptk", nextNuptk);
    if (input.fullName !== undefined) addField("fullName", input.fullName);
    if (input.staffType !== undefined) addField("staffType", input.staffType);
    if (input.phone !== undefined) addField("phone", emptyToNull(input.phone));
    if (input.email !== undefined) addField("email", nextEmail);
    if (input.isActive !== undefined) addField("isActive", input.isActive);

    if (setClauses.length > 0) {
      values.push(teacherId);
      await client.query(
        `UPDATE "TeacherStaff" SET ${setClauses.join(", ")} WHERE id = $${values.length}`,
        values,
      );
    }

    if (input.isActive !== undefined || input.email !== undefined) {
      const userSet: string[] = [];
      const userVals: unknown[] = [];
      if (input.isActive !== undefined) {
        userVals.push(input.isActive);
        userSet.push(`"isActive" = $${userVals.length}`);
      }
      if (input.email !== undefined) {
        userVals.push(nextEmail);
        userSet.push(`"email" = $${userVals.length}`);
      }
      userVals.push(existing.userId);
      await client.query(
        `UPDATE "User" SET ${userSet.join(", ")} WHERE id = $${userVals.length}`,
        userVals,
      );
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "oldValues", "newValues", "ipAddress")
       VALUES ($1, $2, 'TEACHERS', 'UPDATE', 'TeacherStaff', $3, $4::jsonb, $5::jsonb, $6)`,
      [
        auth.userId,
        auth.roleCode,
        teacherId,
        JSON.stringify({
          nip: existing.nip,
          fullName: existing.fullName,
          staffType: existing.staffType,
          isActive: existing.isActive,
        }),
        JSON.stringify({
          ...(input.nip !== undefined ? { nip: nextNip } : {}),
          ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
          ...(input.staffType !== undefined ? { staffType: input.staffType } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        }),
        ipAddress ?? null,
      ],
    );
  });

  const { data: updated, error: fetchErr } = await supabaseAdmin
    .from("TeacherStaff")
    .select(TEACHER_SUMMARY_SELECT)
    .eq("id", teacherId)
    .single();

  if (fetchErr || !updated) {
    throw fetchErr ?? new Error("Failed to fetch updated teacher");
  }

  return formatTeacherRow(updated as unknown as Record<string, unknown>);
}

export async function softDeleteTeacher(
  auth: AuthenticatedContext,
  teacherId: string,
  ipAddress?: string | null,
) {
  const { data: existing, error: existingErr } = await supabaseAdmin
    .from("TeacherStaff")
    .select("id, userId, nip, fullName")
    .eq("id", teacherId)
    .is("deletedAt", null)
    .maybeSingle();

  if (existingErr) throw existingErr;

  if (!existing) {
    throw new AppError("NOT_FOUND", "Data guru/staf tidak ditemukan");
  }

  const now = new Date();

  await withPgTransaction(async (client) => {
    await client.query(
      `UPDATE "TeacherStaff" SET "isActive" = false, "deletedAt" = $1 WHERE id = $2`,
      [now, teacherId],
    );

    await client.query(
      `UPDATE "User" SET "isActive" = false, "deletedAt" = $1 WHERE id = $2`,
      [now, existing.userId],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "oldValues", "ipAddress")
       VALUES ($1, $2, 'TEACHERS', 'DELETE', 'TeacherStaff', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        teacherId,
        JSON.stringify({
          nip: existing.nip,
          fullName: existing.fullName,
        }),
        ipAddress ?? null,
      ],
    );
  });

  return { id: teacherId, deletedAt: now.toISOString() };
}

export async function assignTeaching(
  auth: AuthenticatedContext,
  teacherId: string,
  input: AssignTeachingInput,
  ipAddress?: string | null,
) {
  const { data: teacher, error: teacherErr } = await supabaseAdmin
    .from("TeacherStaff")
    .select("id, fullName")
    .eq("id", teacherId)
    .is("deletedAt", null)
    .maybeSingle();

  if (teacherErr) throw teacherErr;

  if (!teacher) {
    throw new AppError("NOT_FOUND", "Data guru/staf tidak ditemukan");
  }

  const hasTeaching =
    Boolean(input.subjectId) &&
    Boolean(input.classRoomId) &&
    Boolean(input.semesterId);

  if (hasTeaching) {
    const { data: existingAssignment, error: existErr } = await supabaseAdmin
      .from("TeachingAssignment")
      .select("id")
      .eq("teacherId", teacherId)
      .eq("subjectId", input.subjectId!)
      .eq("classRoomId", input.classRoomId!)
      .eq("semesterId", input.semesterId!)
      .maybeSingle();

    if (existErr) throw existErr;

    if (existingAssignment) {
      throw new AppError(
        "CONFLICT",
        "Penugasan mengajar untuk mata pelajaran, kelas, dan semester ini sudah ada",
      );
    }
  }

  if (input.homeroomClassRoomId) {
    const { data: targetClass, error: clsErr } = await supabaseAdmin
      .from("ClassRoom")
      .select("id")
      .eq("id", input.homeroomClassRoomId)
      .maybeSingle();

    if (clsErr) throw clsErr;
    if (!targetClass) {
      throw new AppError("NOT_FOUND", "Kelas wali kelas tidak ditemukan");
    }
  }

  const createdAssignmentId = await withPgTransaction(async (client) => {
    let assignmentId: string | null = null;

    if (hasTeaching) {
      const assignRes = await client.query<{ id: string }>(
        `INSERT INTO "TeachingAssignment" ("teacherId", "subjectId", "classRoomId", "semesterId")
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [teacherId, input.subjectId!, input.classRoomId!, input.semesterId!],
      );
      assignmentId = assignRes.rows[0]!.id;
    }

    if (input.homeroomClassRoomId !== undefined) {
      if (input.homeroomClassRoomId === null) {
        await client.query(
          `UPDATE "ClassRoom" SET "homeroomTeacherId" = NULL WHERE "homeroomTeacherId" = $1`,
          [teacherId],
        );
      } else {
        await client.query(
          `UPDATE "ClassRoom" SET "homeroomTeacherId" = $1 WHERE id = $2`,
          [teacherId, input.homeroomClassRoomId],
        );
      }
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'TEACHERS', 'ASSIGN_TEACHING', 'TeacherStaff', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        teacherId,
        JSON.stringify({
          subjectId: input.subjectId ?? null,
          classRoomId: input.classRoomId ?? null,
          semesterId: input.semesterId ?? null,
          homeroomClassRoomId: input.homeroomClassRoomId ?? null,
        }),
        ipAddress ?? null,
      ],
    );

    return assignmentId;
  });

  const [assignmentRes, teacherRes] = await Promise.all([
    createdAssignmentId
      ? supabaseAdmin
          .from("TeachingAssignment")
          .select(
            "id, subjectId, classRoomId, semesterId, subject:Subject(id, code, name), classRoom:ClassRoom(id, name, gradeLevel), semester:Semester(id, number, name)",
          )
          .eq("id", createdAssignmentId)
          .single()
      : Promise.resolve({ data: null, error: null }),
    supabaseAdmin
      .from("TeacherStaff")
      .select(TEACHER_SUMMARY_SELECT)
      .eq("id", teacherId)
      .single(),
  ]);

  if (assignmentRes.error) throw assignmentRes.error;
  if (teacherRes.error || !teacherRes.data) {
    throw teacherRes.error ?? new Error("Failed to fetch updated teacher");
  }

  return {
    assignment: assignmentRes.data,
    teacher: formatTeacherRow(
      teacherRes.data as unknown as Record<string, unknown>,
    ),
  };
}
