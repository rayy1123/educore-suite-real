import { supabaseAdmin } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import { recordAuditLog } from "@/modules/auth/audit.service";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import type {
  CreateJournalInput,
  EjournalListQuery,
  VerifyJournalInput,
} from "@/lib/validators/ejournal";

export async function listJournals(
  auth: AuthenticatedContext,
  query: EjournalListQuery,
) {
  const {
    page,
    limit,
    teacherId,
    classRoomId,
    subjectId,
    status,
    dateFrom,
    dateTo,
    weekStart,
  } = query;

  let filterTeacherId: string | undefined;
  if (auth.roleCode === "GURU" || auth.roleCode === "PEMBINA_ESKUL") {
    if (!auth.teacherId) {
      return {
        items: [],
        meta: { page, limit, total: 0, totalPages: 0 },
      };
    }
    filterTeacherId = auth.teacherId;
  } else if (teacherId) {
    filterTeacherId = teacherId;
  }

  const hasAssignmentFilter = Boolean(
    filterTeacherId || classRoomId || subjectId,
  );
  const assignmentJoin = hasAssignmentFilter
    ? "teachingAssignment:TeachingAssignment!inner"
    : "teachingAssignment:TeachingAssignment";

  let q = supabaseAdmin
    .from("TeachingJournal")
    .select(
      `
      *,
      ${assignmentJoin}(
        *,
        teacher:TeacherStaff(id, nip, fullName),
        subject:Subject(id, code, name),
        classRoom:ClassRoom(id, name, gradeLevel),
        semester:Semester(id, name, number)
      ),
      verifiedByUser:User(id, username, roleCode)
    `,
      { count: "exact" },
    );

  if (filterTeacherId) {
    q = q.eq("teachingAssignment.teacherId", filterTeacherId);
  }
  if (classRoomId) {
    q = q.eq("teachingAssignment.classRoomId", classRoomId);
  }
  if (subjectId) {
    q = q.eq("teachingAssignment.subjectId", subjectId);
  }
  if (status) {
    q = q.eq("status", status);
  }

  if (weekStart) {
    const start = new Date(weekStart);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    q = q.gte("date", start.toISOString()).lte("date", end.toISOString());
  } else {
    if (dateFrom) {
      q = q.gte("date", new Date(dateFrom).toISOString());
    }
    if (dateTo) {
      q = q.lte("date", new Date(dateTo).toISOString());
    }
  }

  const skip = (page - 1) * limit;
  const { data, count, error } = await q
    .order("date", { ascending: false })
    .order("createdAt", { ascending: false })
    .range(skip, skip + limit - 1);

  if (error) {
    throw error;
  }

  const total = count ?? 0;
  return {
    items: data ?? [],
    meta: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function createJournal(
  auth: AuthenticatedContext,
  input: CreateJournalInput,
  ipAddress?: string | null,
) {
  const { data: assignment, error: assignErr } = await supabaseAdmin
    .from("TeachingAssignment")
    .select("id, teacherId")
    .eq("id", input.teachingAssignmentId)
    .maybeSingle();

  if (assignErr) {
    throw assignErr;
  }
  if (!assignment) {
    throw new AppError("NOT_FOUND", "Penugasan mengajar tidak ditemukan");
  }

  if (auth.roleCode === "GURU" || auth.roleCode === "PEMBINA_ESKUL") {
    if (!auth.teacherId) {
      throw new AppError("FORBIDDEN", "Profil guru tidak ditemukan");
    }
    if (assignment.teacherId !== auth.teacherId) {
      throw new AppError(
        "FORBIDDEN",
        "Anda tidak dapat membuat jurnal untuk guru lain",
      );
    }
  }

  const absentCount = input.absentStudentIds
    ? Math.max(input.absentCount, input.absentStudentIds.length)
    : input.absentCount;

  const { data: journal, error: createErr } = await supabaseAdmin
    .from("TeachingJournal")
    .insert({
      teachingAssignmentId: input.teachingAssignmentId,
      date: new Date(input.date).toISOString(),
      topic: input.topic,
      learningMethod: input.learningMethod,
      notes: input.notes ?? null,
      absentCount,
      attachmentUrl: input.attachmentUrl || null,
      status: "SUBMITTED",
    })
    .select(
      `
      *,
      teachingAssignment:TeachingAssignment(
        *,
        teacher:TeacherStaff(id, nip, fullName),
        subject:Subject(id, code, name),
        classRoom:ClassRoom(id, name, gradeLevel),
        semester:Semester(id, name, number)
      )
    `,
    )
    .single();

  if (createErr || !journal) {
    throw createErr ?? new Error("Failed to create teaching journal");
  }

  await recordAuditLog({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "EJOURNAL",
    action: "CREATE",
    entityType: "TeachingJournal",
    entityId: journal.id,
    newValues: {
      teachingAssignmentId: journal.teachingAssignmentId,
      date: input.date,
      topic: journal.topic,
      absentCount: journal.absentCount,
    },
    ipAddress,
  });

  return journal;
}

export async function verifyJournal(
  auth: AuthenticatedContext,
  journalId: string,
  input: VerifyJournalInput,
  ipAddress?: string | null,
) {
  const { data: existing, error: findErr } = await supabaseAdmin
    .from("TeachingJournal")
    .select("id, status, verifierNotes")
    .eq("id", journalId)
    .maybeSingle();

  if (findErr) {
    throw findErr;
  }
  if (!existing) {
    throw new AppError("NOT_FOUND", "Jurnal mengajar tidak ditemukan");
  }

  const { data: updated, error: updateErr } = await supabaseAdmin
    .from("TeachingJournal")
    .update({
      status: input.status,
      verifiedByUserId: auth.userId,
      verifiedAt: new Date().toISOString(),
      verifierNotes: input.verifierNotes ?? null,
    })
    .eq("id", journalId)
    .select(
      `
      *,
      teachingAssignment:TeachingAssignment(
        *,
        teacher:TeacherStaff(id, nip, fullName),
        subject:Subject(id, code, name),
        classRoom:ClassRoom(id, name, gradeLevel)
      ),
      verifiedByUser:User(id, username, roleCode)
    `,
    )
    .single();

  if (updateErr || !updated) {
    throw updateErr ?? new Error("Failed to verify teaching journal");
  }

  await recordAuditLog({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "EJOURNAL",
    action: "APPROVE",
    entityType: "TeachingJournal",
    entityId: updated.id,
    oldValues: {
      status: existing.status,
      verifierNotes: existing.verifierNotes,
    },
    newValues: {
      status: updated.status,
      verifierNotes: updated.verifierNotes,
    },
    ipAddress,
  });

  return updated;
}
