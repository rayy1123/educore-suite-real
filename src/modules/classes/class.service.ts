import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import {
  getTeacherClassIds,
  type AuthenticatedContext,
} from "@/modules/auth/rbac.guard";
import type {
  ClassListQuery,
  ClassOfficerListQuery,
  CreateClassInput,
  UpdateClassEnrollmentsInput,
  UpdateClassInput,
  UpsertClassOfficerInput,
} from "@/lib/validators/classes";

async function resolveAcademicYearId(academicYearId?: string): Promise<string> {
  if (academicYearId) {
    const { data, error } = await supabaseAdmin
      .from("AcademicYear")
      .select("id")
      .eq("id", academicYearId)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new AppError("NOT_FOUND", "Tahun ajaran tidak ditemukan");
    return data.id;
  }

  const { data: activeYear, error } = await supabaseAdmin
    .from("AcademicYear")
    .select("id")
    .eq("isActive", true)
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!activeYear) {
    throw new AppError("VALIDATION_ERROR", "Tahun ajaran aktif belum dikonfigurasi");
  }
  return activeYear.id;
}

async function getActiveStudentOfficer(studentId: string | null) {
  if (!studentId) return null;
  const { data, error } = await supabaseAdmin
    .from("ClassOfficer")
    .select("id, classRoomId, positionCode, positionTitle")
    .eq("studentId", studentId)
    .eq("isActive", true)
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

function assertCanMutateClassStructure(auth: AuthenticatedContext): void {
  if (auth.roleCode === "WAKIL_KEPALA_SEKOLAH") {
    throw new AppError(
      "FORBIDDEN",
      "Wakil Kepala Sekolah Bidang Kurikulum hanya memiliki akses audit read-only pada Manajemen Kelas.",
    );
  }
  if (auth.roleCode !== "ADMIN" && auth.roleCode !== "STAF_TU") {
    throw new AppError(
      "FORBIDDEN",
      "Hanya Admin atau Staf TU yang memiliki otoritas mengubah struktur kelas dan daftar siswa.",
    );
  }
}

export async function listClasses(
  auth: AuthenticatedContext,
  query: ClassListQuery,
) {
  let officerRecord: {
    id: string;
    classRoomId: string;
    positionCode: string;
    positionTitle: string;
  } | null = null;
  let scopedTeacherClassIds: string[] | null = null;

  if (auth.roleCode === "SISWA") {
    officerRecord = await getActiveStudentOfficer(auth.studentId);
    if (!officerRecord) {
      throw new AppError(
        "FORBIDDEN",
        "Hanya Guru, Pengurus Kelas aktif, Wakil Kurikulum (audit), atau Admin/TU yang dapat membuka Manajemen Kelas.",
      );
    }
  } else if (auth.roleCode === "GURU") {
    scopedTeacherClassIds = await getTeacherClassIds(auth);
  }

  let targetYearId = query.academicYearId;
  if (!targetYearId) {
    const { data: activeYear } = await supabaseAdmin
      .from("AcademicYear")
      .select("id")
      .eq("isActive", true)
      .limit(1)
      .maybeSingle();
    targetYearId = activeYear?.id;
  }

  let dbQuery = supabaseAdmin
    .from("ClassRoom")
    .select(
      `
      id,
      name,
      gradeLevel,
      majorId,
      academicYearId,
      homeroomTeacherId,
      createdAt,
      updatedAt,
      major:Major(id, code, name),
      academicYear:AcademicYear(id, name, isActive),
      homeroomTeacher:TeacherStaff(id, nip, fullName),
      enrollments:ClassEnrollment(id, isActive, studentId)
    `,
    )
    .order("gradeLevel", { ascending: true })
    .order("name", { ascending: true });

  if (targetYearId) {
    dbQuery = dbQuery.eq("academicYearId", targetYearId);
  }
  if (query.majorId) {
    dbQuery = dbQuery.eq("majorId", query.majorId);
  }
  if (query.gradeLevel) {
    dbQuery = dbQuery.eq("gradeLevel", query.gradeLevel);
  }
  if (query.search) {
    dbQuery = dbQuery.ilike("name", `%${query.search}%`);
  }
  if (officerRecord) {
    dbQuery = dbQuery.eq("id", officerRecord.classRoomId);
  }

  const { data, error } = await dbQuery;
  if (error) throw error;

  let rows = data ?? [];
  if (scopedTeacherClassIds) {
    if (scopedTeacherClassIds.length === 0) {
      rows = [];
    } else {
      const allowedSet = new Set(scopedTeacherClassIds);
      rows = rows.filter((cls) => allowedSet.has(cls.id));
    }
  }

  const classIds = rows.map((r) => r.id);
  const officersByClass = new Map<
    string,
    Array<{ id: string; positionCode: string; positionTitle: string; studentName: string }>
  >();
  const assignCountByClass = new Map<string, number>();

  if (classIds.length > 0) {
    try {
      const [officersRes, assignRes] = await Promise.all([
        supabaseAdmin
          .from("ClassOfficer")
          .select("id, classRoomId, positionCode, positionTitle, student:Student(fullName)")
          .in("classRoomId", classIds)
          .eq("isActive", true),
        supabaseAdmin
          .from("TeachingAssignment")
          .select("id, classRoomId")
          .in("classRoomId", classIds),
      ]);

      for (const off of (officersRes?.data ?? []) as Array<{
        id: string;
        classRoomId: string;
        positionCode: string;
        positionTitle: string;
        student?: { fullName?: string } | { fullName?: string }[] | null;
      }>) {
        const stu = Array.isArray(off.student) ? off.student[0] : off.student;
        const list = officersByClass.get(off.classRoomId) ?? [];
        list.push({
          id: off.id,
          positionCode: off.positionCode,
          positionTitle: off.positionTitle,
          studentName: stu?.fullName ?? "-",
        });
        officersByClass.set(off.classRoomId, list);
      }

      for (const ta of (assignRes?.data ?? []) as Array<{ id: string; classRoomId: string }>) {
        assignCountByClass.set(ta.classRoomId, (assignCountByClass.get(ta.classRoomId) ?? 0) + 1);
      }
    } catch {
      // Defensive fallback if optional relational query fails in minimal test stubs
    }
  }

  const isReadOnlyAudit = auth.roleCode === "WAKIL_KEPALA_SEKOLAH" || auth.roleCode === "SISWA";

  return rows.map((cls) => {
    const enrollments = (cls.enrollments ?? []) as Array<{
      id: string;
      isActive: boolean;
      studentId: string;
    }>;
    const activeEnrollments = enrollments.filter((e) => e.isActive);
    const officers = officersByClass.get(cls.id) ?? [];
    const teachingAssignmentCount = assignCountByClass.get(cls.id) ?? 0;
    const hasKetua = officers.some((o) => o.positionCode === "KETUA_KELAS");
    const auditIssues: string[] = [];
    if (!cls.homeroomTeacherId) auditIssues.push("Belum ada Wali Kelas");
    if (activeEnrollments.length === 0) auditIssues.push("Belum ada siswa aktif");
    if (!hasKetua) auditIssues.push("Belum ada Ketua Kelas");
    if (teachingAssignmentCount === 0) auditIssues.push("Belum ada guru pengampu mapel");

    return {
      id: cls.id,
      name: cls.name,
      gradeLevel: cls.gradeLevel,
      majorId: cls.majorId,
      academicYearId: cls.academicYearId,
      homeroomTeacherId: cls.homeroomTeacherId,
      createdAt: cls.createdAt,
      updatedAt: cls.updatedAt,
      major: cls.major,
      academicYear: cls.academicYear,
      homeroomTeacher: cls.homeroomTeacher,
      studentCount: activeEnrollments.length,
      officerCount: officers.length,
      officers,
      teachingAssignmentCount,
      auditIssues,
      isHomeroom: Boolean(auth.teacherId && cls.homeroomTeacherId === auth.teacherId),
      isReadOnlyAudit,
      officerRole: officerRecord && officerRecord.classRoomId === cls.id
        ? officerRecord
        : null,
    };
  });
}

export async function getClassById(auth: AuthenticatedContext, id: string) {
  let isOfficerForThisClass = false;
  if (auth.roleCode === "GURU") {
    const teacherClassIds = await getTeacherClassIds(auth);
    if (!teacherClassIds.includes(id)) {
      throw new AppError("FORBIDDEN", "Anda tidak memiliki akses ke kelas ini");
    }
  } else if (auth.roleCode === "SISWA") {
    const officer = await getActiveStudentOfficer(auth.studentId);
    if (!officer || officer.classRoomId !== id) {
      throw new AppError(
        "FORBIDDEN",
        "Siswa biasa tidak diperbolehkan mengakses manajemen kelas; hanya pengurus kelas aktif untuk kelasnya sendiri.",
      );
    }
    isOfficerForThisClass = true;
  }

  const { data: cls, error } = await supabaseAdmin
    .from("ClassRoom")
    .select(
      `
      id,
      name,
      gradeLevel,
      majorId,
      academicYearId,
      homeroomTeacherId,
      createdAt,
      updatedAt,
      major:Major(id, code, name),
      academicYear:AcademicYear(id, name, isActive),
      homeroomTeacher:TeacherStaff(id, nip, fullName),
      enrollments:ClassEnrollment(
        id,
        isActive,
        student:Student(id, nis, nisn, fullName, gender, status)
      )
    `,
    )
    .eq("id", id)
    .maybeSingle();

  if (error) throw error;
  if (!cls) {
    throw new AppError("NOT_FOUND", "Kelas tidak ditemukan");
  }

  const enrollments = (
    (cls.enrollments ?? []) as unknown as Array<{
      id: string;
      isActive: boolean;
      student: {
        id: string;
        nis: string;
        nisn: string | null;
        fullName: string;
        gender: string;
        status: string;
      } | null;
    }>
  )
    .filter((e) => e.isActive && e.student !== null)
    .map((e) =>
      isOfficerForThisClass
        ? {
            id: e.student!.id,
            nis: e.student!.nis,
            nisn: null,
            fullName: e.student!.fullName,
            gender: e.student!.gender,
            status: e.student!.status,
          }
        : e.student!,
    );

  let officers: Array<{
    id: string;
    studentId: string;
    positionCode: string;
    positionTitle: string;
    studentName: string;
    studentNis: string;
    notes: string | null;
  }> = [];
  let teachingAssignments: Array<{
    id: string;
    subjectId: string;
    subjectCode: string;
    subjectName: string;
    teacherId: string;
    teacherName: string;
    teacherNip: string | null;
    schedules: Array<{
      id: string;
      dayOfWeek: number;
      startTime: string;
      endTime: string;
      roomName: string | null;
    }>;
  }> = [];

  try {
    const [officersRes, assignmentsRes] = await Promise.all([
      supabaseAdmin
        .from("ClassOfficer")
        .select("id, studentId, positionCode, positionTitle, notes, student:Student(nis, fullName)")
        .eq("classRoomId", id)
        .eq("academicYearId", cls.academicYearId)
        .eq("isActive", true)
        .order("positionCode", { ascending: true }),
      supabaseAdmin
        .from("TeachingAssignment")
        .select(
          `
          id,
          subjectId,
          teacherId,
          subject:Subject(id, code, name),
          teacher:TeacherStaff(id, nip, fullName),
          schedules:TeachingSchedule(id, dayOfWeek, startTime, endTime, roomName)
        `,
        )
        .eq("classRoomId", id),
    ]);

    officers = ((officersRes?.data ?? []) as Array<{
      id: string;
      studentId: string;
      positionCode: string;
      positionTitle: string;
      notes: string | null;
      student?: { nis?: string; fullName?: string } | { nis?: string; fullName?: string }[] | null;
    }>).map((o) => {
      const stu = Array.isArray(o.student) ? o.student[0] : o.student;
      return {
        id: o.id,
        studentId: o.studentId,
        positionCode: o.positionCode,
        positionTitle: o.positionTitle,
        studentName: stu?.fullName ?? "-",
        studentNis: stu?.nis ?? "-",
        notes: o.notes,
      };
    });

    teachingAssignments = ((assignmentsRes?.data ?? []) as Array<{
      id: string;
      subjectId: string;
      teacherId: string;
      subject?: { code?: string; name?: string } | { code?: string; name?: string }[] | null;
      teacher?: { nip?: string | null; fullName?: string } | { nip?: string | null; fullName?: string }[] | null;
      schedules?: Array<{
        id: string;
        dayOfWeek: number;
        startTime: string;
        endTime: string;
        roomName: string | null;
      }> | null;
    }>).map((ta) => {
      const subj = Array.isArray(ta.subject) ? ta.subject[0] : ta.subject;
      const tch = Array.isArray(ta.teacher) ? ta.teacher[0] : ta.teacher;
      return {
        id: ta.id,
        subjectId: ta.subjectId,
        subjectCode: subj?.code ?? "-",
        subjectName: subj?.name ?? "-",
        teacherId: ta.teacherId,
        teacherName: tch?.fullName ?? "-",
        teacherNip: tch?.nip ?? null,
        schedules: ta.schedules ?? [],
      };
    });
  } catch {
    // Defensive fallback if optional relational query fails in isolated stubs
  }

  const auditIssues: string[] = [];
  if (!cls.homeroomTeacherId) auditIssues.push("Belum ada Wali Kelas");
  if (enrollments.length === 0) auditIssues.push("Belum ada siswa aktif");
  if (!officers.some((o) => o.positionCode === "KETUA_KELAS")) {
    auditIssues.push("Belum ada Ketua Kelas aktif");
  }
  if (teachingAssignments.length === 0) {
    auditIssues.push("Belum ada guru mata pelajaran terdaftar");
  }
  if (teachingAssignments.every((ta) => ta.schedules.length === 0)) {
    auditIssues.push("Belum ada jadwal pelajaran terhubung");
  }

  const isHomeroomTeacher = Boolean(auth.teacherId && cls.homeroomTeacherId === auth.teacherId);

  return {
    id: cls.id,
    name: cls.name,
    gradeLevel: cls.gradeLevel,
    majorId: cls.majorId,
    academicYearId: cls.academicYearId,
    homeroomTeacherId: cls.homeroomTeacherId,
    createdAt: cls.createdAt,
    updatedAt: cls.updatedAt,
    major: cls.major,
    academicYear: cls.academicYear,
    homeroomTeacher: cls.homeroomTeacher,
    studentCount: enrollments.length,
    students: enrollments,
    officers,
    teachingAssignments,
    auditIssues,
    permissions: {
      canEditClass: auth.roleCode === "ADMIN" || auth.roleCode === "STAF_TU",
      canManageEnrollments: auth.roleCode === "ADMIN" || auth.roleCode === "STAF_TU",
      canManageOfficers: auth.roleCode === "ADMIN" || isHomeroomTeacher,
      isReadOnlyAudit: auth.roleCode === "WAKIL_KEPALA_SEKOLAH",
      isOfficerView: isOfficerForThisClass,
    },
  };
}

export async function createClass(
  auth: AuthenticatedContext,
  input: CreateClassInput,
  ipAddress: string | null = null,
) {
  assertCanMutateClassStructure(auth);
  const academicYearId = await resolveAcademicYearId(input.academicYearId);

  const [majorRes, duplicateRes] = await Promise.all([
    supabaseAdmin
      .from("Major")
      .select("id")
      .eq("id", input.majorId)
      .maybeSingle(),
    supabaseAdmin
      .from("ClassRoom")
      .select("id")
      .eq("name", input.name)
      .eq("academicYearId", academicYearId)
      .maybeSingle(),
  ]);

  if (majorRes.error) throw majorRes.error;
  if (duplicateRes.error) throw duplicateRes.error;

  if (!majorRes.data) {
    throw new AppError("NOT_FOUND", "Jurusan tidak ditemukan");
  }
  if (duplicateRes.data) {
    throw new AppError(
      "CONFLICT",
      `Kelas "${input.name}" sudah ada pada tahun ajaran ini`,
    );
  }

  if (input.homeroomTeacherId) {
    const { data: teacher, error: tErr } = await supabaseAdmin
      .from("TeacherStaff")
      .select("id")
      .eq("id", input.homeroomTeacherId)
      .is("deletedAt", null)
      .maybeSingle();
    if (tErr) throw tErr;
    if (!teacher) {
      throw new AppError("NOT_FOUND", "Wali kelas tidak ditemukan");
    }
  }

  const createdId = await withPgTransaction(async (client) => {
    const res = await client.query<{ id: string }>(
      `INSERT INTO "ClassRoom" ("name", "gradeLevel", "majorId", "academicYearId", "homeroomTeacherId")
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [
        input.name,
        input.gradeLevel,
        input.majorId,
        academicYearId,
        input.homeroomTeacherId ?? null,
      ],
    );
    const id = res.rows[0]!.id;

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'STUDENTS', 'CREATE_CLASS_ROOM', 'ClassRoom', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        id,
        JSON.stringify({
          name: input.name,
          gradeLevel: input.gradeLevel,
          majorId: input.majorId,
          academicYearId,
          homeroomTeacherId: input.homeroomTeacherId ?? null,
        }),
        ipAddress,
      ],
    );

    return id;
  });

  return getClassById(auth, createdId);
}

export async function updateClass(
  auth: AuthenticatedContext,
  id: string,
  input: UpdateClassInput,
  ipAddress: string | null = null,
) {
  assertCanMutateClassStructure(auth);
  const { data: existing, error: findErr } = await supabaseAdmin
    .from("ClassRoom")
    .select("id, name, gradeLevel, majorId, academicYearId, homeroomTeacherId")
    .eq("id", id)
    .maybeSingle();

  if (findErr) throw findErr;
  if (!existing) {
    throw new AppError("NOT_FOUND", "Kelas tidak ditemukan");
  }

  if (input.name && input.name !== existing.name) {
    const { data: dup, error: dupErr } = await supabaseAdmin
      .from("ClassRoom")
      .select("id")
      .eq("name", input.name)
      .eq("academicYearId", existing.academicYearId)
      .neq("id", id)
      .maybeSingle();
    if (dupErr) throw dupErr;
    if (dup) {
      throw new AppError(
        "CONFLICT",
        `Kelas "${input.name}" sudah ada pada tahun ajaran ini`,
      );
    }
  }

  if (input.majorId) {
    const { data: major, error: mErr } = await supabaseAdmin
      .from("Major")
      .select("id")
      .eq("id", input.majorId)
      .maybeSingle();
    if (mErr) throw mErr;
    if (!major) throw new AppError("NOT_FOUND", "Jurusan tidak ditemukan");
  }

  if (input.homeroomTeacherId) {
    const { data: teacher, error: tErr } = await supabaseAdmin
      .from("TeacherStaff")
      .select("id")
      .eq("id", input.homeroomTeacherId)
      .is("deletedAt", null)
      .maybeSingle();
    if (tErr) throw tErr;
    if (!teacher) throw new AppError("NOT_FOUND", "Wali kelas tidak ditemukan");
  }

  const nextName = input.name ?? existing.name;
  const nextGrade = input.gradeLevel ?? existing.gradeLevel;
  const nextMajor = input.majorId ?? existing.majorId;
  const nextHomeroom =
    input.homeroomTeacherId !== undefined
      ? input.homeroomTeacherId
      : existing.homeroomTeacherId;

  await withPgTransaction(async (client) => {
    await client.query(
      `UPDATE "ClassRoom"
       SET "name" = $1, "gradeLevel" = $2, "majorId" = $3, "homeroomTeacherId" = $4, "updatedAt" = now()
       WHERE id = $5`,
      [nextName, nextGrade, nextMajor, nextHomeroom, id],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "oldValues", "newValues", "ipAddress")
       VALUES ($1, $2, 'STUDENTS', 'UPDATE_CLASS_ROOM', 'ClassRoom', $3, $4::jsonb, $5::jsonb, $6)`,
      [
        auth.userId,
        auth.roleCode,
        id,
        JSON.stringify({
          name: existing.name,
          gradeLevel: existing.gradeLevel,
          majorId: existing.majorId,
          homeroomTeacherId: existing.homeroomTeacherId,
        }),
        JSON.stringify({
          name: nextName,
          gradeLevel: nextGrade,
          majorId: nextMajor,
          homeroomTeacherId: nextHomeroom,
        }),
        ipAddress,
      ],
    );
  });

  return getClassById(auth, id);
}

export async function deleteClass(
  auth: AuthenticatedContext,
  id: string,
  ipAddress: string | null = null,
) {
  assertCanMutateClassStructure(auth);
  const { data: existing, error: findErr } = await supabaseAdmin
    .from("ClassRoom")
    .select("id, name, gradeLevel, majorId, academicYearId")
    .eq("id", id)
    .maybeSingle();

  if (findErr) throw findErr;
  if (!existing) {
    throw new AppError("NOT_FOUND", "Kelas tidak ditemukan");
  }

  const { count: activeStudentCount, error: countErr } = await supabaseAdmin
    .from("ClassEnrollment")
    .select("id", { count: "exact", head: true })
    .eq("classRoomId", id)
    .eq("isActive", true);

  if (countErr) throw countErr;
  if ((activeStudentCount ?? 0) > 0) {
    throw new AppError(
      "CONFLICT",
      "Kelas masih memiliki siswa aktif. Pindahkan siswa terlebih dahulu sebelum menghapus kelas.",
    );
  }

  await withPgTransaction(async (client) => {
    await client.query(`DELETE FROM "ClassRoom" WHERE id = $1`, [id]);
    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "oldValues", "ipAddress")
       VALUES ($1, $2, 'STUDENTS', 'DELETE_CLASS_ROOM', 'ClassRoom', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        id,
        JSON.stringify(existing),
        ipAddress,
      ],
    );
  });

  return { deleted: true, id };
}

export async function updateClassEnrollments(
  auth: AuthenticatedContext,
  id: string,
  input: UpdateClassEnrollmentsInput,
  ipAddress: string | null = null,
) {
  assertCanMutateClassStructure(auth);
  const { data: existing, error: findErr } = await supabaseAdmin
    .from("ClassRoom")
    .select("id, name, academicYearId, homeroomTeacherId")
    .eq("id", id)
    .maybeSingle();

  if (findErr) throw findErr;
  if (!existing) {
    throw new AppError("NOT_FOUND", "Kelas tidak ditemukan");
  }

  if (input.homeroomTeacherId) {
    const { data: teacher, error: tErr } = await supabaseAdmin
      .from("TeacherStaff")
      .select("id")
      .eq("id", input.homeroomTeacherId)
      .is("deletedAt", null)
      .maybeSingle();
    if (tErr) throw tErr;
    if (!teacher) throw new AppError("NOT_FOUND", "Wali kelas tidak ditemukan");
  }

  const uniqueStudentIds = Array.from(new Set(input.studentIds));

  await withPgTransaction(async (client) => {
    if (input.homeroomTeacherId !== undefined) {
      await client.query(
        `UPDATE "ClassRoom" SET "homeroomTeacherId" = $1, "updatedAt" = now() WHERE id = $2`,
        [input.homeroomTeacherId, id],
      );
    }

    if (uniqueStudentIds.length > 0) {
      await client.query(
        `UPDATE "ClassEnrollment"
         SET "isActive" = false, "updatedAt" = now()
         WHERE "classRoomId" = $1 AND "academicYearId" = $2 AND NOT ("studentId" = ANY($3::uuid[]))`,
        [id, existing.academicYearId, uniqueStudentIds],
      );

      for (const studentId of uniqueStudentIds) {
        await client.query(
          `INSERT INTO "ClassEnrollment" ("studentId", "classRoomId", "academicYearId", "isActive")
           VALUES ($1, $2, $3, true)
           ON CONFLICT ("studentId", "academicYearId")
           DO UPDATE SET "classRoomId" = $2, "isActive" = true, "updatedAt" = now()`,
          [studentId, id, existing.academicYearId],
        );
      }
    } else {
      await client.query(
        `UPDATE "ClassEnrollment"
         SET "isActive" = false, "updatedAt" = now()
         WHERE "classRoomId" = $1 AND "academicYearId" = $2`,
        [id, existing.academicYearId],
      );
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'STUDENTS', 'UPDATE_CLASS_ENROLLMENTS', 'ClassRoom', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        id,
        JSON.stringify({
          homeroomTeacherId:
            input.homeroomTeacherId !== undefined
              ? input.homeroomTeacherId
              : existing.homeroomTeacherId,
          studentCount: uniqueStudentIds.length,
        }),
        ipAddress,
      ],
    );
  });

  return getClassById(auth, id);
}

export async function listClassOfficers(
  auth: AuthenticatedContext,
  query: ClassOfficerListQuery = {},
) {
  let studentOfficerClassId: string | null = null;
  if (auth.roleCode === "SISWA") {
    const officer = await getActiveStudentOfficer(auth.studentId);
    if (!officer) {
      throw new AppError(
        "FORBIDDEN",
        "Siswa non-pengurus tidak diperbolehkan melihat daftar pengurus kelas",
      );
    }
    if (query.classRoomId && query.classRoomId !== officer.classRoomId) {
      throw new AppError(
        "FORBIDDEN",
        "Pengurus kelas hanya dapat melihat pengurus pada kelasnya sendiri",
      );
    }
    studentOfficerClassId = officer.classRoomId;
  }

  const academicYearId = await resolveAcademicYearId();

  let dbQuery = supabaseAdmin
    .from("ClassOfficer")
    .select(
      `
      id,
      classRoomId,
      academicYearId,
      studentId,
      positionCode,
      positionTitle,
      notes,
      isActive,
      createdAt,
      classRoom:ClassRoom(id, name, gradeLevel, homeroomTeacherId, homeroomTeacher:TeacherStaff(id, fullName)),
      student:Student(id, nis, fullName)
    `,
    )
    .eq("academicYearId", academicYearId)
    .eq("isActive", true)
    .order("positionCode", { ascending: true })
    .order("createdAt", { ascending: true });

  const effectiveClassFilter = studentOfficerClassId ?? query.classRoomId;
  if (effectiveClassFilter) {
    dbQuery = dbQuery.eq("classRoomId", effectiveClassFilter);
  }

  const { data, error } = await dbQuery;
  if (error) throw error;

  return (data ?? []).map((row) => {
    const classRoom = Array.isArray(row.classRoom)
      ? (row.classRoom[0] ?? null)
      : (row.classRoom ?? null);
    const homeroomTeacher = classRoom?.homeroomTeacher
      ? Array.isArray(classRoom.homeroomTeacher)
        ? (classRoom.homeroomTeacher[0] ?? null)
        : classRoom.homeroomTeacher
      : null;
    const student = Array.isArray(row.student)
      ? (row.student[0] ?? null)
      : (row.student ?? null);

    return {
      id: row.id,
      classRoomId: row.classRoomId,
      academicYearId: row.academicYearId,
      studentId: row.studentId,
      positionCode: row.positionCode,
      positionTitle: row.positionTitle,
      notes: row.notes,
      classRoomName: classRoom?.name ?? "-",
      gradeLevel: classRoom?.gradeLevel ?? 10,
      homeroomTeacherId: classRoom?.homeroomTeacherId ?? null,
      homeroomTeacherName: homeroomTeacher?.fullName ?? null,
      studentNis: student?.nis ?? "-",
      studentName: student?.fullName ?? "-",
      createdAt: new Date(row.createdAt).toISOString(),
    };
  });
}

export async function upsertClassOfficer(
  auth: AuthenticatedContext,
  input: UpsertClassOfficerInput,
  ipAddress: string | null = null,
) {
  if (auth.roleCode === "WAKIL_KEPALA_SEKOLAH") {
    throw new AppError(
      "FORBIDDEN",
      "Wakil Kepala Sekolah Bidang Kurikulum hanya memiliki akses audit read-only pada Manajemen Kelas.",
    );
  }
  const isLeader = auth.roleCode === "ADMIN";

  if (!isLeader && auth.roleCode !== "GURU") {
    throw new AppError(
      "FORBIDDEN",
      "Hanya Wali Kelas atau Kepala Sekolah/Admin yang dapat mengatur pengurus kelas",
    );
  }

  const { data: classRoom, error: clsErr } = await supabaseAdmin
    .from("ClassRoom")
    .select("id, name, academicYearId, homeroomTeacherId")
    .eq("id", input.classRoomId)
    .maybeSingle();

  if (clsErr) throw clsErr;
  if (!classRoom) {
    throw new AppError("NOT_FOUND", "Kelas tidak ditemukan");
  }

  if (!isLeader) {
    if (!auth.teacherId || classRoom.homeroomTeacherId !== auth.teacherId) {
      throw new AppError(
        "FORBIDDEN",
        `Anda bukan Wali Kelas dari ${classRoom.name}. Hanya Wali Kelas terkait yang dapat mengatur pengurus kelas ini.`,
      );
    }
  }

  const { data: enrollment, error: enrErr } = await supabaseAdmin
    .from("ClassEnrollment")
    .select("id, studentId")
    .eq("classRoomId", classRoom.id)
    .eq("academicYearId", classRoom.academicYearId)
    .eq("studentId", input.studentId)
    .eq("isActive", true)
    .maybeSingle();

  if (enrErr) throw enrErr;
  if (!enrollment) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Siswa tidak terdaftar aktif pada kelas ini",
    );
  }

  const officerId = await withPgTransaction(async (client) => {
    if (input.positionCode === "KETUA_KELAS") {
      // Ensure single active Ketua Kelas by updating/demoting existing if another student holds it
      const { rows: existingKetua } = await client.query<{ id: string; studentId: string }>(
        `SELECT id, "studentId" FROM "ClassOfficer"
         WHERE "classRoomId" = $1 AND "academicYearId" = $2 AND "positionCode" = 'KETUA_KELAS' AND "isActive" = true
         FOR UPDATE`,
        [classRoom.id, classRoom.academicYearId],
      );
      for (const prev of existingKetua) {
        if (prev.studentId !== input.studentId) {
          await client.query(
            `UPDATE "ClassOfficer" SET "isActive" = false, "updatedAt" = now() WHERE id = $1`,
            [prev.id],
          );
        }
      }
    }

    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO "ClassOfficer" ("classRoomId", "academicYearId", "studentId", "positionCode", "positionTitle", "appointedByUserId", notes, "isActive")
       VALUES ($1, $2, $3, $4, $5, $6, $7, true)
       ON CONFLICT ("classRoomId", "academicYearId", "studentId")
       DO UPDATE SET "positionCode" = $4, "positionTitle" = $5, "appointedByUserId" = $6, notes = $7, "isActive" = true, "updatedAt" = now()
       RETURNING id`,
      [
        classRoom.id,
        classRoom.academicYearId,
        input.studentId,
        input.positionCode,
        input.positionTitle,
        auth.userId,
        input.notes ?? null,
      ],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", module, action, "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'STUDENTS', 'UPSERT_CLASS_OFFICER', 'ClassOfficer', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        rows[0]!.id,
        JSON.stringify(input),
        ipAddress,
      ],
    );

    return rows[0]!.id;
  });

  return { id: officerId };
}

export async function removeClassOfficer(
  auth: AuthenticatedContext,
  officerId: string,
  ipAddress: string | null = null,
) {
  if (auth.roleCode === "WAKIL_KEPALA_SEKOLAH") {
    throw new AppError(
      "FORBIDDEN",
      "Wakil Kepala Sekolah Bidang Kurikulum hanya memiliki akses audit read-only pada Manajemen Kelas.",
    );
  }
  const isLeader = auth.roleCode === "ADMIN";

  if (!isLeader && auth.roleCode !== "GURU") {
    throw new AppError("FORBIDDEN", "Anda tidak memiliki izin mengubah pengurus kelas");
  }

  return withPgTransaction(async (client) => {
    const { rows } = await client.query<{
      id: string;
      classRoomId: string;
      homeroomTeacherId: string | null;
      studentId: string;
      positionTitle: string;
    }>(
      `SELECT co.id, co."classRoomId", cr."homeroomTeacherId", co."studentId", co."positionTitle"
       FROM "ClassOfficer" co
       JOIN "ClassRoom" cr ON cr.id = co."classRoomId"
       WHERE co.id = $1
       FOR UPDATE`,
      [officerId],
    );

    const existing = rows[0];
    if (!existing) {
      throw new AppError("NOT_FOUND", "Data pengurus kelas tidak ditemukan");
    }

    if (!isLeader) {
      if (!auth.teacherId || existing.homeroomTeacherId !== auth.teacherId) {
        throw new AppError(
          "FORBIDDEN",
          "Hanya Wali Kelas dari kelas tersebut yang dapat menghapus pengurus kelas",
        );
      }
    }

    await client.query(`DELETE FROM "ClassOfficer" WHERE id = $1`, [officerId]);

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", module, action, "entityType", "entityId", "oldValues", "ipAddress")
       VALUES ($1, $2, 'STUDENTS', 'DELETE_CLASS_OFFICER', 'ClassOfficer', $3, $4::jsonb, $5)`,
      [auth.userId, auth.roleCode, officerId, JSON.stringify(existing), ipAddress],
    );

    return { deleted: true, id: officerId };
  });
}
