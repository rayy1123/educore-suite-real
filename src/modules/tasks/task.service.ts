import { z } from "zod";
import { AppError } from "@/lib/api-response";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import { dispatchNotification } from "@/modules/notifications/notification.service";
import type {
  CreateStudentTaskInput,
  GradeStudentSubmissionInput,
  SubmissionAttachmentItem,
  SubmitStudentTaskInput,
  TaskListQuery,
  TaskMaterialItem,
  TeacherSubmissionsQuery,
  UpdateStudentTaskInput,
} from "@/lib/validators/tasks";

const TASK_CREATOR_ROLES = new Set(["GURU", "WAKIL_KEPALA_SEKOLAH", "ADMIN"]);
const uuidSchema = z.string().uuid("Format ID tugas/pengumpulan tidak valid");

function assertValidUuid(value: string, label = "ID"): string {
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", `${label} tidak valid`);
  }
  return parsed.data;
}

function unwrapRelation<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

function assertTaskCreatorAuthority(auth: AuthenticatedContext) {
  if (!TASK_CREATOR_ROLES.has(auth.roleCode)) {
    throw new AppError(
      "FORBIDDEN",
      "Hanya Guru, Wakil Kepala Sekolah, atau Admin yang berhak membuat dan mengelola tugas siswa.",
    );
  }
}

export async function getTasksMetadata(auth: AuthenticatedContext) {
  if (auth.roleCode === "SISWA") {
    if (!auth.studentId) {
      throw new AppError("FORBIDDEN", "Profil siswa tidak ditemukan");
    }
    const { data: enrollments, error } = await supabaseAdmin
      .from("ClassEnrollment")
      .select("classRoomId, classRoom:ClassRoom(id, name, gradeLevel)")
      .eq("studentId", auth.studentId)
      .eq("isActive", true);
    if (error) throw error;

    const myClasses = (enrollments ?? [])
      .map((e) => unwrapRelation(e.classRoom as unknown as { id: string; name: string; gradeLevel: number } | null))
      .filter((c): c is { id: string; name: string; gradeLevel: number } => Boolean(c));

    return {
      canCreate: false,
      classRooms: myClasses,
      subjects: [] as Array<{ id: string; code: string; name: string }>,
      myTeachingAssignments: [] as Array<{
        id: string;
        classRoomId: string;
        subjectId: string;
        className: string;
        subjectName: string;
      }>,
    };
  }

  assertTaskCreatorAuthority(auth);

  const [classesRes, subjectsRes, assignRes] = await Promise.all([
    supabaseAdmin
      .from("ClassRoom")
      .select("id, name, gradeLevel, academicYear:AcademicYear(isActive)")
      .order("name", { ascending: true }),
    supabaseAdmin
      .from("Subject")
      .select("id, code, name")
      .order("name", { ascending: true }),
    auth.teacherId
      ? supabaseAdmin
          .from("TeachingAssignment")
          .select(
            "id, classRoomId, subjectId, classRoom:ClassRoom(name), subject:Subject(name)",
          )
          .eq("teacherId", auth.teacherId)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (classesRes.error) throw classesRes.error;
  if (subjectsRes.error) throw subjectsRes.error;
  if (assignRes.error) throw assignRes.error;

  const activeClasses = (classesRes.data ?? []).filter((c) => {
    const ay = unwrapRelation(
      c.academicYear as unknown as { isActive?: boolean } | null,
    );
    return ay ? ay.isActive !== false : true;
  });

  const classList = (activeClasses.length > 0 ? activeClasses : (classesRes.data ?? [])).map(
    (c) => ({
      id: c.id,
      name: c.name,
      gradeLevel: c.gradeLevel,
    }),
  );

  const myTeachingAssignments = (assignRes.data ?? []).map((a) => {
    const cls = unwrapRelation(a.classRoom as unknown as { name?: string } | null);
    const subj = unwrapRelation(a.subject as unknown as { name?: string } | null);
    return {
      id: a.id,
      classRoomId: a.classRoomId,
      subjectId: a.subjectId,
      className: cls?.name ?? "-",
      subjectName: subj?.name ?? "-",
    };
  });

  return {
    canCreate: true,
    classRooms: classList,
    subjects: subjectsRes.data ?? [],
    myTeachingAssignments,
  };
}

export async function listStudentTasks(
  auth: AuthenticatedContext,
  query: TaskListQuery,
) {
  let studentClassIds: string[] | null = null;

  if (auth.roleCode === "SISWA") {
    if (!auth.studentId) {
      throw new AppError("FORBIDDEN", "Profil siswa tidak ditemukan");
    }
    const { data: enrollments, error: enrollErr } = await supabaseAdmin
      .from("ClassEnrollment")
      .select("classRoomId")
      .eq("studentId", auth.studentId)
      .eq("isActive", true);
    if (enrollErr) throw enrollErr;

    studentClassIds = (enrollments ?? []).map((e) => e.classRoomId);
    if (studentClassIds.length === 0) {
      return [];
    }
  } else {
    assertTaskCreatorAuthority(auth);
  }

  let dbQuery = supabaseAdmin
    .from("StudentTask")
    .select(
      `
      id,
      title,
      description,
      classRoomId,
      subjectId,
      teacherId,
      createdByUserId,
      dueAt,
      allowLateSubmission,
      status,
      materials,
      createdAt,
      updatedAt,
      classRoom:ClassRoom(id, name, gradeLevel),
      subject:Subject(id, code, name),
      teacher:TeacherStaff(id, fullName, nip),
      createdByUser:User(id, username, roleCode)
    `,
    )
    .eq("schoolId", "default")
    .order("dueAt", { ascending: true })
    .order("createdAt", { ascending: false })
    .limit(query.limit);

  if (studentClassIds) {
    dbQuery = dbQuery.in("classRoomId", studentClassIds);
  } else if (query.classRoomId) {
    dbQuery = dbQuery.eq("classRoomId", query.classRoomId);
  }
  if (query.subjectId) {
    dbQuery = dbQuery.eq("subjectId", query.subjectId);
  }
  if (query.status) {
    dbQuery = dbQuery.eq("status", query.status);
  }

  const { data: tasks, error } = await dbQuery;
  if (error) throw error;

  const taskRows = tasks ?? [];
  if (taskRows.length === 0) {
    return [];
  }

  const taskIds = taskRows.map((t) => t.id);

  if (auth.roleCode === "SISWA" && auth.studentId) {
    const { data: mySubs, error: subErr } = await supabaseAdmin
      .from("StudentTaskSubmission")
      .select(
        "id, taskId, notes, attachments, submittedAt, isLate, status, score, teacherFeedback, gradedAt",
      )
      .eq("studentId", auth.studentId)
      .in("taskId", taskIds);
    if (subErr) throw subErr;

    const mySubByTask = new Map(
      (mySubs ?? []).map((s) => [s.taskId, s]),
    );

    return taskRows.map((t) => {
      const cls = unwrapRelation(t.classRoom as unknown as { id: string; name: string } | null);
      const subj = unwrapRelation(t.subject as unknown as { id: string; code: string; name: string } | null);
      const teacher = unwrapRelation(t.teacher as unknown as { id: string; fullName: string } | null);
      const user = unwrapRelation(t.createdByUser as unknown as { username: string; roleCode: string } | null);
      const sub = mySubByTask.get(t.id) ?? null;

      return {
        id: t.id,
        title: t.title,
        description: t.description,
        classRoomId: t.classRoomId,
        className: cls?.name ?? "-",
        subjectId: t.subjectId,
        subjectName: subj?.name ?? "Umum / Lintas Mapel",
        teacherName: teacher?.fullName ?? (user?.roleCode === "ADMIN" ? "Administrator" : user?.username ?? "Guru"),
        createdByUserId: t.createdByUserId,
        dueAt: new Date(t.dueAt).toISOString(),
        allowLateSubmission: Boolean(t.allowLateSubmission),
        status: t.status,
        materials: (Array.isArray(t.materials) ? t.materials : []) as TaskMaterialItem[],
        createdAt: new Date(t.createdAt).toISOString(),
        canManage: false,
        mySubmission: sub
          ? {
              id: sub.id,
              notes: sub.notes,
              attachments: (Array.isArray(sub.attachments) ? sub.attachments : []) as SubmissionAttachmentItem[],
              submittedAt: new Date(sub.submittedAt).toISOString(),
              isLate: Boolean(sub.isLate),
              status: sub.status,
              score: sub.score !== null && sub.score !== undefined ? Number(sub.score) : null,
              teacherFeedback: sub.teacherFeedback,
              gradedAt: sub.gradedAt ? new Date(sub.gradedAt).toISOString() : null,
            }
          : null,
        stats: null,
      };
    });
  }

  // Staff / Teacher / Admin view: gather submission & active enrollment counts
  const distinctClassIds = Array.from(new Set(taskRows.map((t) => t.classRoomId)));
  const [subsRes, enrollRes] = await Promise.all([
    supabaseAdmin
      .from("StudentTaskSubmission")
      .select("id, taskId, status, isLate")
      .in("taskId", taskIds),
    supabaseAdmin
      .from("ClassEnrollment")
      .select("classRoomId, studentId")
      .in("classRoomId", distinctClassIds)
      .eq("isActive", true),
  ]);

  if (subsRes.error) throw subsRes.error;
  if (enrollRes.error) throw enrollRes.error;

  const enrolledByClass = new Map<string, number>();
  for (const e of enrollRes.data ?? []) {
    enrolledByClass.set(
      e.classRoomId,
      (enrolledByClass.get(e.classRoomId) ?? 0) + 1,
    );
  }

  const statsByTask = new Map<
    string,
    {
      submittedCount: number;
      lateCount: number;
      gradedCount: number;
      rejectedCount: number;
      pendingReviewCount: number;
    }
  >();
  for (const s of subsRes.data ?? []) {
    if (s.status === "DRAFT") continue;
    const cur = statsByTask.get(s.taskId) ?? {
      submittedCount: 0,
      lateCount: 0,
      gradedCount: 0,
      rejectedCount: 0,
      pendingReviewCount: 0,
    };
    cur.submittedCount += 1;
    if (s.isLate) cur.lateCount += 1;
    if (s.status === "GRADED") cur.gradedCount += 1;
    else if (s.status === "REJECTED") cur.rejectedCount += 1;
    else cur.pendingReviewCount += 1;
    statsByTask.set(s.taskId, cur);
  }

  const isLeader =
    auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH";

  return taskRows.map((t) => {
    const cls = unwrapRelation(t.classRoom as unknown as { id: string; name: string } | null);
    const subj = unwrapRelation(t.subject as unknown as { id: string; code: string; name: string } | null);
    const teacher = unwrapRelation(t.teacher as unknown as { id: string; fullName: string } | null);
    const user = unwrapRelation(t.createdByUser as unknown as { username: string; roleCode: string } | null);
    const taskStats = statsByTask.get(t.id) ?? {
      submittedCount: 0,
      lateCount: 0,
      gradedCount: 0,
      rejectedCount: 0,
      pendingReviewCount: 0,
    };
    const isTaskOwner =
      isLeader ||
      t.createdByUserId === auth.userId ||
      Boolean(auth.teacherId && t.teacherId === auth.teacherId);

    return {
      id: t.id,
      title: t.title,
      description: t.description,
      classRoomId: t.classRoomId,
      className: cls?.name ?? "-",
      subjectId: t.subjectId,
      subjectName: subj?.name ?? "Umum / Lintas Mapel",
      teacherName:
        teacher?.fullName ??
        (user?.roleCode === "ADMIN" ? "Administrator" : user?.username ?? "Guru"),
      createdByUserId: t.createdByUserId,
      dueAt: new Date(t.dueAt).toISOString(),
      allowLateSubmission: Boolean(t.allowLateSubmission),
      status: t.status,
      materials: (Array.isArray(t.materials) ? t.materials : []) as TaskMaterialItem[],
      createdAt: new Date(t.createdAt).toISOString(),
      canManage: isTaskOwner,
      mySubmission: null,
      stats: {
        totalStudents: enrolledByClass.get(t.classRoomId) ?? 0,
        ...taskStats,
      },
    };
  });
}

export async function getStudentTaskDetail(
  auth: AuthenticatedContext,
  taskId: string,
) {
  assertValidUuid(taskId, "ID tugas");
  const { data: task, error } = await supabaseAdmin
    .from("StudentTask")
    .select(
      `
      id,
      title,
      description,
      classRoomId,
      subjectId,
      teacherId,
      createdByUserId,
      dueAt,
      allowLateSubmission,
      status,
      materials,
      createdAt,
      classRoom:ClassRoom(id, name, gradeLevel),
      subject:Subject(id, code, name),
      teacher:TeacherStaff(id, fullName, nip),
      createdByUser:User(id, username, roleCode)
    `,
    )
    .eq("id", taskId)
    .eq("schoolId", "default")
    .maybeSingle();

  if (error) throw error;
  if (!task) {
    throw new AppError("NOT_FOUND", "Tugas siswa tidak ditemukan");
  }

  const cls = unwrapRelation(task.classRoom as unknown as { id: string; name: string } | null);
  const subj = unwrapRelation(task.subject as unknown as { id: string; code: string; name: string } | null);
  const teacher = unwrapRelation(task.teacher as unknown as { id: string; fullName: string } | null);
  const user = unwrapRelation(task.createdByUser as unknown as { username: string; roleCode: string } | null);

  if (auth.roleCode === "SISWA") {
    if (!auth.studentId) {
      throw new AppError("FORBIDDEN", "Profil siswa tidak ditemukan");
    }
    const { data: enrolled } = await supabaseAdmin
      .from("ClassEnrollment")
      .select("id")
      .eq("studentId", auth.studentId)
      .eq("classRoomId", task.classRoomId)
      .eq("isActive", true)
      .maybeSingle();

    if (!enrolled) {
      throw new AppError(
        "FORBIDDEN",
        "Anda tidak terdaftar di kelas tujuan tugas ini.",
      );
    }

    const { data: mySub } = await supabaseAdmin
      .from("StudentTaskSubmission")
      .select(
        "id, notes, attachments, submittedAt, isLate, status, score, teacherFeedback, gradedAt",
      )
      .eq("taskId", taskId)
      .eq("studentId", auth.studentId)
      .maybeSingle();

    return {
      task: {
        id: task.id,
        title: task.title,
        description: task.description,
        classRoomId: task.classRoomId,
        className: cls?.name ?? "-",
        subjectId: task.subjectId,
        subjectName: subj?.name ?? "Umum / Lintas Mapel",
        teacherName:
          teacher?.fullName ??
          (user?.roleCode === "ADMIN" ? "Administrator" : user?.username ?? "Guru"),
        createdByUserId: task.createdByUserId,
        dueAt: new Date(task.dueAt).toISOString(),
        allowLateSubmission: Boolean(task.allowLateSubmission),
        status: task.status,
        materials: (Array.isArray(task.materials) ? task.materials : []) as TaskMaterialItem[],
        canManage: false,
      },
      mySubmission: mySub
        ? {
            id: mySub.id,
            notes: mySub.notes,
            attachments: (Array.isArray(mySub.attachments) ? mySub.attachments : []) as SubmissionAttachmentItem[],
            submittedAt: new Date(mySub.submittedAt).toISOString(),
            isLate: Boolean(mySub.isLate),
            status: mySub.status,
            score: mySub.score !== null && mySub.score !== undefined ? Number(mySub.score) : null,
            teacherFeedback: mySub.teacherFeedback,
            gradedAt: mySub.gradedAt ? new Date(mySub.gradedAt).toISOString() : null,
          }
        : null,
      submissions: null,
    };
  }

  assertTaskCreatorAuthority(auth);

  const [enrollRes, subsRes] = await Promise.all([
    supabaseAdmin
      .from("ClassEnrollment")
      .select("studentId, student:Student(id, nis, fullName)")
      .eq("classRoomId", task.classRoomId)
      .eq("isActive", true),
    supabaseAdmin
      .from("StudentTaskSubmission")
      .select(
        "id, studentId, notes, attachments, submittedAt, isLate, status, score, teacherFeedback, gradedAt",
      )
      .eq("taskId", taskId),
  ]);

  if (enrollRes.error) throw enrollRes.error;
  if (subsRes.error) throw subsRes.error;

  const subByStudent = new Map(
    (subsRes.data ?? []).map((s) => [s.studentId, s]),
  );

  const roster = (enrollRes.data ?? [])
    .map((e) => {
      const stu = unwrapRelation(
        e.student as unknown as { id: string; nis: string; fullName: string } | null,
      );
      if (!stu) return null;
      const rawSub = subByStudent.get(stu.id);
      const sub = rawSub && rawSub.status !== "DRAFT" ? rawSub : null;
      return {
        studentId: stu.id,
        nis: stu.nis,
        fullName: stu.fullName,
        submission: sub
          ? {
              id: sub.id,
              notes: sub.notes,
              attachments: (Array.isArray(sub.attachments) ? sub.attachments : []) as SubmissionAttachmentItem[],
              submittedAt: new Date(sub.submittedAt).toISOString(),
              isLate: Boolean(sub.isLate),
              status: sub.status,
              score: sub.score !== null && sub.score !== undefined ? Number(sub.score) : null,
              teacherFeedback: sub.teacherFeedback,
              gradedAt: sub.gradedAt ? new Date(sub.gradedAt).toISOString() : null,
            }
          : null,
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .sort((a, b) => a.fullName.localeCompare(b.fullName, "id"));

  const isLeader =
    auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH";

  return {
    task: {
      id: task.id,
      title: task.title,
      description: task.description,
      classRoomId: task.classRoomId,
      className: cls?.name ?? "-",
      subjectId: task.subjectId,
      subjectName: subj?.name ?? "Umum / Lintas Mapel",
      teacherName:
        teacher?.fullName ??
        (user?.roleCode === "ADMIN" ? "Administrator" : user?.username ?? "Guru"),
      createdByUserId: task.createdByUserId,
      dueAt: new Date(task.dueAt).toISOString(),
      allowLateSubmission: Boolean(task.allowLateSubmission),
      status: task.status,
      materials: (Array.isArray(task.materials) ? task.materials : []) as TaskMaterialItem[],
      canManage:
        isLeader ||
        task.createdByUserId === auth.userId ||
        Boolean(auth.teacherId && task.teacherId === auth.teacherId),
    },
    mySubmission: null,
    submissions: roster,
  };
}

export async function createStudentTask(
  auth: AuthenticatedContext,
  input: CreateStudentTaskInput,
  ipAddress: string | null = null,
) {
  assertTaskCreatorAuthority(auth);

  const [clsRes, subjRes] = await Promise.all([
    supabaseAdmin
      .from("ClassRoom")
      .select("id, name")
      .eq("id", input.classRoomId)
      .maybeSingle(),
    input.subjectId
      ? supabaseAdmin
          .from("Subject")
          .select("id, name")
          .eq("id", input.subjectId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (clsRes.error) throw clsRes.error;
  if (!clsRes.data) {
    throw new AppError("NOT_FOUND", "Kelas tujuan tidak ditemukan");
  }
  if (subjRes.error) throw subjRes.error;
  if (input.subjectId && !subjRes.data) {
    throw new AppError("NOT_FOUND", "Mata pelajaran tidak ditemukan");
  }

  const dueIso = new Date(input.dueAt).toISOString();

  const created = await withPgTransaction(async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO "StudentTask"
       ("title", "description", "classRoomId", "subjectId", "teacherId", "createdByUserId", "dueAt", "allowLateSubmission", "materials")
       VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8, $9::jsonb)
       RETURNING id`,
      [
        input.title,
        input.description?.trim() || null,
        input.classRoomId,
        input.subjectId ?? null,
        auth.teacherId ?? null,
        auth.userId,
        dueIso,
        input.allowLateSubmission,
        JSON.stringify(input.materials ?? []),
      ],
    );

    const taskId = rows[0]!.id;
    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'CBT', 'CREATE', 'StudentTask', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        taskId,
        JSON.stringify({
          title: input.title,
          classRoomId: input.classRoomId,
          subjectId: input.subjectId ?? null,
          dueAt: dueIso,
          materialsCount: input.materials.length,
        }),
        ipAddress,
      ],
    );

    return taskId;
  });

  // Notify enrolled active students in target class
  const { data: enrollments } = await supabaseAdmin
    .from("ClassEnrollment")
    .select("student:Student(userId)")
    .eq("classRoomId", input.classRoomId)
    .eq("isActive", true);

  const studentUserIds = (enrollments ?? [])
    .map((e) => unwrapRelation(e.student as unknown as { userId?: string | null } | null)?.userId)
    .filter((uid): uid is string => Boolean(uid));

  if (studentUserIds.length > 0) {
    const dueLabel = new Date(dueIso).toLocaleString("id-ID", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    await dispatchNotification({
      userIds: studentUserIds,
      module: "CBT",
      title: `Tugas Baru (${clsRes.data.name}): ${input.title}`,
      message: `Tenggat pengumpulan: ${dueLabel} WIB.${input.materials.length > 0 ? ` Tersedia ${input.materials.length} materi/tautan lampiran.` : ""}`,
      actionUrl: "/tasks",
    });
  }

  return { id: created };
}

export async function updateStudentTask(
  auth: AuthenticatedContext,
  taskId: string,
  input: UpdateStudentTaskInput,
  ipAddress: string | null = null,
) {
  assertTaskCreatorAuthority(auth);
  assertValidUuid(taskId, "ID tugas");

  const updated = await withPgTransaction(async (client) => {
    const { rows } = await client.query<{
      id: string;
      title: string;
      description: string | null;
      classRoomId: string;
      subjectId: string | null;
      createdByUserId: string;
      dueAt: Date | string;
      allowLateSubmission: boolean;
      status: string;
      materials: TaskMaterialItem[];
    }>(`SELECT * FROM "StudentTask" WHERE id = $1 FOR UPDATE`, [taskId]);

    const curr = rows[0];
    if (!curr) {
      throw new AppError("NOT_FOUND", "Tugas siswa tidak ditemukan");
    }

    const isLeader =
      auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH";
    if (!isLeader && curr.createdByUserId !== auth.userId) {
      throw new AppError(
        "FORBIDDEN",
        "Anda hanya dapat mengubah tugas yang Anda buat sendiri.",
      );
    }

    const nextDueIso = input.dueAt
      ? new Date(input.dueAt).toISOString()
      : curr.dueAt instanceof Date
        ? curr.dueAt.toISOString()
        : new Date(String(curr.dueAt)).toISOString();

    const { rows: updatedRows } = await client.query(
      `UPDATE "StudentTask"
       SET "title" = $2,
           "description" = $3,
           "classRoomId" = $4,
           "subjectId" = $5,
           "dueAt" = $6::timestamptz,
           "allowLateSubmission" = $7,
           "status" = $8,
           "materials" = $9::jsonb
       WHERE id = $1
       RETURNING id, title, status, "dueAt"`,
      [
        taskId,
        input.title ?? curr.title,
        input.description !== undefined ? input.description : curr.description,
        input.classRoomId ?? curr.classRoomId,
        input.subjectId !== undefined ? input.subjectId : curr.subjectId,
        nextDueIso,
        input.allowLateSubmission ?? curr.allowLateSubmission,
        input.status ?? curr.status,
        JSON.stringify(input.materials ?? curr.materials ?? []),
      ],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'CBT', 'UPDATE', 'StudentTask', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        taskId,
        JSON.stringify(input),
        ipAddress,
      ],
    );

    return updatedRows[0];
  });

  return updated;
}

export async function deleteStudentTask(
  auth: AuthenticatedContext,
  taskId: string,
  ipAddress: string | null = null,
) {
  assertTaskCreatorAuthority(auth);
  assertValidUuid(taskId, "ID tugas");

  return withPgTransaction(async (client) => {
    const { rows } = await client.query<{
      id: string;
      title: string;
      createdByUserId: string;
    }>(
      `SELECT id, title, "createdByUserId" FROM "StudentTask" WHERE id = $1 FOR UPDATE`,
      [taskId],
    );
    const curr = rows[0];
    if (!curr) {
      throw new AppError("NOT_FOUND", "Tugas siswa tidak ditemukan");
    }

    const isLeader =
      auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH";
    if (!isLeader && curr.createdByUserId !== auth.userId) {
      throw new AppError(
        "FORBIDDEN",
        "Anda hanya dapat menghapus tugas yang Anda buat sendiri.",
      );
    }

    await client.query(`DELETE FROM "StudentTask" WHERE id = $1`, [taskId]);

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "oldValues", "ipAddress")
       VALUES ($1, $2, 'CBT', 'DELETE', 'StudentTask', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        taskId,
        JSON.stringify({ id: curr.id, title: curr.title }),
        ipAddress,
      ],
    );

    return { id: curr.id };
  });
}

export async function submitStudentTask(
  auth: AuthenticatedContext,
  taskId: string,
  input: SubmitStudentTaskInput,
  ipAddress: string | null = null,
) {
  if (auth.roleCode !== "SISWA" || !auth.studentId) {
    throw new AppError(
      "FORBIDDEN",
      "Hanya akun siswa yang dapat mengumpulkan tugas.",
    );
  }
  assertValidUuid(taskId, "ID tugas");

  const { data: task, error: taskErr } = await supabaseAdmin
    .from("StudentTask")
    .select("id, title, classRoomId, dueAt, allowLateSubmission, status, createdByUserId")
    .eq("id", taskId)
    .eq("schoolId", "default")
    .maybeSingle();

  if (taskErr) throw taskErr;
  if (!task) {
    throw new AppError("NOT_FOUND", "Tugas siswa tidak ditemukan");
  }
  if (task.status !== "OPEN") {
    throw new AppError(
      "CONFLICT",
      "Tugas ini sudah ditutup oleh guru dan tidak lagi menerima pengumpulan.",
    );
  }

  const { data: enrolled, error: enrollErr } = await supabaseAdmin
    .from("ClassEnrollment")
    .select("id")
    .eq("studentId", auth.studentId)
    .eq("classRoomId", task.classRoomId)
    .eq("isActive", true)
    .maybeSingle();

  if (enrollErr) throw enrollErr;
  if (!enrolled) {
    throw new AppError(
      "FORBIDDEN",
      "Anda tidak terdaftar pada kelas tujuan tugas ini.",
    );
  }

  const now = new Date();
  const isLate = now.getTime() > new Date(task.dueAt).getTime();
  if (isLate && !task.allowLateSubmission) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Tenggat waktu tugas sudah terlewati dan pengumpulan terlambat dinonaktifkan oleh guru.",
    );
  }

  const submissionStatus = isLate ? "LATE" : "SUBMITTED";

  const saved = await withPgTransaction(async (client) => {
    const existingRes = await client.query<{ id: string; status: string }>(
      `SELECT id, status FROM "StudentTaskSubmission"
       WHERE "taskId" = $1 AND "studentId" = $2
       FOR UPDATE`,
      [taskId, auth.studentId],
    );
    if (existingRes.rows[0]?.status === "GRADED") {
      throw new AppError(
        "CONFLICT",
        "Tugas ini sudah dinilai oleh guru dan tidak dapat diubah lagi.",
      );
    }

    const { rows } = await client.query<{
      id: string;
      status: string;
      isLate: boolean;
      submittedAt: Date;
    }>(
      `INSERT INTO "StudentTaskSubmission"
       ("taskId", "studentId", "notes", "attachments", "submittedAt", "isLate", "status")
       VALUES ($1, $2, $3, $4::jsonb, now(), $5, $6)
       ON CONFLICT ("taskId", "studentId")
       DO UPDATE SET
         "notes" = $3,
         "attachments" = $4::jsonb,
         "submittedAt" = now(),
         "isLate" = $5,
         "status" = $6,
         "score" = NULL,
         "teacherFeedback" = NULL,
         "gradedByUserId" = NULL,
         "gradedAt" = NULL,
         "updatedAt" = now()
       RETURNING id, status, "isLate", "submittedAt"`,
      [
        taskId,
        auth.studentId,
        input.notes?.trim() || null,
        JSON.stringify(input.attachments ?? []),
        isLate,
        submissionStatus,
      ],
    );

    const row = rows[0]!;
    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'CBT', 'SUBMIT_TASK', 'StudentTaskSubmission', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        row.id,
        JSON.stringify({
          taskId,
          studentId: auth.studentId,
          attachmentsCount: input.attachments.length,
          isLate,
        }),
        ipAddress,
      ],
    );

    return row;
  });

  if (task.createdByUserId) {
    await dispatchNotification({
      userIds: [task.createdByUserId],
      module: "CBT",
      title: `Pengumpulan Tugas: ${task.title}`,
      message: `${auth.username} mengumpulkan jawaban (${input.attachments.length} lampiran)${isLate ? " [Terlambat]" : ""}.`,
      actionUrl: "/tasks",
    });
  }

  return {
    id: saved.id,
    status: saved.status,
    isLate: saved.isLate,
    submittedAt: saved.submittedAt.toISOString(),
  };
}

export async function unsubmitStudentTask(
  auth: AuthenticatedContext,
  taskId: string,
  ipAddress: string | null = null,
) {
  if (auth.roleCode !== "SISWA" || !auth.studentId) {
    throw new AppError(
      "FORBIDDEN",
      "Hanya akun siswa yang dapat membatalkan pengumpulan tugas.",
    );
  }
  assertValidUuid(taskId, "ID tugas");

  return withPgTransaction(async (client) => {
    const taskRes = await client.query<{
      id: string;
      title: string;
      status: string;
    }>(
      `SELECT id, title, status FROM "StudentTask" WHERE id = $1 AND "schoolId" = 'default' FOR UPDATE`,
      [taskId],
    );
    const task = taskRes.rows[0];
    if (!task) {
      throw new AppError("NOT_FOUND", "Tugas siswa tidak ditemukan");
    }
    if (task.status !== "OPEN") {
      throw new AppError(
        "CONFLICT",
        "Tugas sudah ditutup oleh guru dan tidak dapat dibatalkan.",
      );
    }

    const subRes = await client.query<{
      id: string;
      status: string;
    }>(
      `SELECT id, status FROM "StudentTaskSubmission"
       WHERE "taskId" = $1 AND "studentId" = $2
       FOR UPDATE`,
      [taskId, auth.studentId],
    );
    const sub = subRes.rows[0];
    if (!sub) {
      throw new AppError("NOT_FOUND", "Anda belum mengumpulkan jawaban pada tugas ini.");
    }
    if (sub.status === "GRADED") {
      throw new AppError(
        "CONFLICT",
        "Pengumpulan yang sudah dinilai guru tidak dapat dibatalkan.",
      );
    }

    await client.query(
      `UPDATE "StudentTaskSubmission"
       SET "status" = 'DRAFT',
           "score" = NULL,
           "teacherFeedback" = NULL,
           "gradedByUserId" = NULL,
           "gradedAt" = NULL,
           "updatedAt" = now()
       WHERE id = $1`,
      [sub.id],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "oldValues", "newValues", "ipAddress")
       VALUES ($1, $2, 'CBT', 'UNSUBMIT_TASK', 'StudentTaskSubmission', $3, $4::jsonb, $5::jsonb, $6)`,
      [
        auth.userId,
        auth.roleCode,
        sub.id,
        JSON.stringify({ taskId, previousStatus: sub.status }),
        JSON.stringify({ status: "DRAFT" }),
        ipAddress,
      ],
    );

    return {
      id: sub.id,
      status: "DRAFT" as const,
      taskTitle: task.title,
    };
  });
}

export async function gradeStudentSubmission(
  auth: AuthenticatedContext,
  taskId: string,
  submissionId: string,
  input: GradeStudentSubmissionInput,
  ipAddress: string | null = null,
) {
  assertTaskCreatorAuthority(auth);
  assertValidUuid(taskId, "ID tugas");
  assertValidUuid(submissionId, "ID pengumpulan tugas");

  const decision = input.decision ?? "GRADED";
  const feedback = input.teacherFeedback?.trim() || null;

  const result = await withPgTransaction(async (client) => {
    const taskRes = await client.query<{
      id: string;
      title: string;
      createdByUserId: string;
      teacherId: string | null;
    }>(
      `SELECT id, title, "createdByUserId", "teacherId" FROM "StudentTask" WHERE id = $1 FOR UPDATE`,
      [taskId],
    );
    const task = taskRes.rows[0];
    if (!task) {
      throw new AppError("NOT_FOUND", "Tugas siswa tidak ditemukan");
    }

    const isLeader =
      auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH";
    const isOwner =
      isLeader ||
      task.createdByUserId === auth.userId ||
      Boolean(auth.teacherId && task.teacherId === auth.teacherId);

    if (!isOwner) {
      throw new AppError(
        "FORBIDDEN",
        "Hanya guru pembuat tugas atau pimpinan sekolah yang dapat memeriksa pengumpulan ini.",
      );
    }

    const subRes = await client.query<{
      id: string;
      studentId: string;
      status: string;
      studentUserId: string | null;
    }>(
      `SELECT sub.id, sub."studentId", sub.status, stu."userId" AS "studentUserId"
       FROM "StudentTaskSubmission" sub
       JOIN "Student" stu ON stu.id = sub."studentId"
       WHERE sub.id = $1 AND sub."taskId" = $2
       FOR UPDATE OF sub`,
      [submissionId, taskId],
    );
    const sub = subRes.rows[0];
    if (!sub) {
      throw new AppError("NOT_FOUND", "Pengumpulan tugas siswa tidak ditemukan");
    }
    if (sub.status === "DRAFT") {
      throw new AppError(
        "CONFLICT",
        "Siswa membatalkan pengiriman untuk mengecek ulang jawaban dan belum mengirimkannya kembali.",
      );
    }

    const nextScore = decision === "GRADED" ? (input.score ?? 0) : null;

    await client.query(
      `UPDATE "StudentTaskSubmission"
       SET "score" = $2,
           "teacherFeedback" = $3,
           "status" = $4,
           "gradedByUserId" = $5,
           "gradedAt" = now()
       WHERE id = $1`,
      [submissionId, nextScore, feedback, decision, auth.userId],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'CBT', $3, 'StudentTaskSubmission', $4, $5::jsonb, $6)`,
      [
        auth.userId,
        auth.roleCode,
        decision === "REJECTED" ? "REJECT_TASK" : "GRADE_TASK",
        submissionId,
        JSON.stringify({
          taskId,
          decision,
          score: nextScore,
          teacherFeedback: feedback,
        }),
        ipAddress,
      ],
    );

    return {
      id: submissionId,
      taskTitle: task.title,
      studentUserId: sub.studentUserId,
      score: nextScore,
      status: decision,
    };
  });

  if (result.studentUserId) {
    if (decision === "REJECTED") {
      await dispatchNotification({
        userIds: [result.studentUserId],
        module: "CBT",
        title: `Tugas Ditolak / Perlu Revisi: ${result.taskTitle}`,
        message: `Catatan guru: ${feedback ?? "Periksa kembali jawaban Anda."}. Silakan perbarui dan kirim ulang pada menu Tugas Siswa.`,
        actionUrl: "/tasks",
      });
    } else {
      await dispatchNotification({
        userIds: [result.studentUserId],
        module: "CBT",
        title: `Tugas Dinilai: ${result.taskTitle}`,
        message: `Nilai Anda: ${result.score}/100.${feedback ? ` Catatan guru: ${feedback}` : ""}`,
        actionUrl: "/tasks",
      });
    }
  }

  return {
    id: result.id,
    score: result.score,
    status: result.status,
    teacherFeedback: feedback,
  };
}

export async function listTeacherDashboardSubmissions(
  auth: AuthenticatedContext,
  query: TeacherSubmissionsQuery,
) {
  assertTaskCreatorAuthority(auth);

  const isLeader =
    auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH";

  let taskQuery = supabaseAdmin
    .from("StudentTask")
    .select(
      `
      id,
      title,
      classRoomId,
      subjectId,
      teacherId,
      createdByUserId,
      dueAt,
      status,
      classRoom:ClassRoom(id, name),
      subject:Subject(id, name)
    `,
    )
    .eq("schoolId", "default")
    .order("dueAt", { ascending: false })
    .limit(100);

  if (query.taskId) {
    taskQuery = taskQuery.eq("id", query.taskId);
  }
  if (!isLeader) {
    if (auth.teacherId) {
      taskQuery = taskQuery.or(
        `createdByUserId.eq.${auth.userId},teacherId.eq.${auth.teacherId}`,
      );
    } else {
      taskQuery = taskQuery.eq("createdByUserId", auth.userId);
    }
  }

  const { data: tasks, error: tasksErr } = await taskQuery;
  if (tasksErr) throw tasksErr;

  const taskRows = tasks ?? [];
  if (taskRows.length === 0) {
    return {
      summary: {
        openTasksCount: 0,
        pendingReviewCount: 0,
        gradedCount: 0,
        rejectedCount: 0,
      },
      items: [],
    };
  }

  const taskById = new Map(taskRows.map((t) => [t.id, t]));
  const taskIds = taskRows.map((t) => t.id);

  const { data: subs, error: subsErr } = await supabaseAdmin
    .from("StudentTaskSubmission")
    .select(
      `
      id,
      taskId,
      studentId,
      notes,
      attachments,
      submittedAt,
      isLate,
      status,
      score,
      teacherFeedback,
      gradedAt,
      student:Student(id, nis, fullName)
    `,
    )
    .in("taskId", taskIds)
    .neq("status", "DRAFT")
    .order("submittedAt", { ascending: false })
    .limit(200);

  if (subsErr) throw subsErr;

  const allSubs = subs ?? [];
  const pendingReviewCount = allSubs.filter(
    (s) => s.status === "SUBMITTED" || s.status === "LATE",
  ).length;
  const gradedCount = allSubs.filter((s) => s.status === "GRADED").length;
  const rejectedCount = allSubs.filter((s) => s.status === "REJECTED").length;
  const openTasksCount = taskRows.filter((t) => t.status === "OPEN").length;

  const filteredSubs = allSubs.filter((s) => {
    if (query.status === "PENDING") {
      return s.status === "SUBMITTED" || s.status === "LATE";
    }
    if (query.status === "GRADED") return s.status === "GRADED";
    if (query.status === "REJECTED") return s.status === "REJECTED";
    return true;
  });

  // Sort pending items first, then most recent submission
  const rankStatus = (status: string) => {
    if (status === "SUBMITTED" || status === "LATE") return 0;
    if (status === "REJECTED") return 1;
    return 2;
  };

  filteredSubs.sort((a, b) => {
    const rDiff = rankStatus(a.status) - rankStatus(b.status);
    if (rDiff !== 0) return rDiff;
    return new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime();
  });

  const items = filteredSubs.slice(0, query.limit).map((s) => {
    const t = taskById.get(s.taskId);
    const cls = unwrapRelation(t?.classRoom as unknown as { name?: string } | null);
    const subj = unwrapRelation(t?.subject as unknown as { name?: string } | null);
    const stu = unwrapRelation(
      s.student as unknown as { id: string; nis: string; fullName: string } | null,
    );

    return {
      submissionId: s.id,
      taskId: s.taskId,
      taskTitle: t?.title ?? "-",
      className: cls?.name ?? "-",
      subjectName: subj?.name ?? "Umum / Lintas Mapel",
      dueAt: t ? new Date(t.dueAt).toISOString() : new Date().toISOString(),
      taskStatus: (t?.status ?? "OPEN") as "OPEN" | "CLOSED",
      studentId: stu?.id ?? s.studentId,
      studentNis: stu?.nis ?? "-",
      studentName: stu?.fullName ?? "Siswa",
      status: s.status as "SUBMITTED" | "LATE" | "REJECTED" | "GRADED",
      isLate: Boolean(s.isLate),
      submittedAt: new Date(s.submittedAt).toISOString(),
      notes: s.notes,
      attachments: (Array.isArray(s.attachments)
        ? s.attachments
        : []) as SubmissionAttachmentItem[],
      score: s.score !== null && s.score !== undefined ? Number(s.score) : null,
      teacherFeedback: s.teacherFeedback,
      gradedAt: s.gradedAt ? new Date(s.gradedAt).toISOString() : null,
      canManage:
        isLeader ||
        Boolean(t && (t.createdByUserId === auth.userId || (auth.teacherId && t.teacherId === auth.teacherId))),
    };
  });

  return {
    summary: {
      openTasksCount,
      pendingReviewCount,
      gradedCount,
      rejectedCount,
    },
    items,
  };
}
