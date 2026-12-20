import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import { dispatchNotification } from "@/modules/notifications/notification.service";
import type {
  AgendaListQuery,
  CreateAgendaInput,
  UpdateAgendaInput,
} from "@/lib/validators/agendas";

function assertAgendaManager(auth: AuthenticatedContext) {
  if (auth.roleCode !== "ADMIN" && auth.roleCode !== "WAKIL_KEPALA_SEKOLAH") {
    throw new AppError(
      "FORBIDDEN",
      "Hanya Wakil Kepala Sekolah dan Kepala Sekolah/Admin yang dapat mengatur jadwal rapat & agenda",
    );
  }
}

export async function listSchoolAgendas(
  auth: AuthenticatedContext,
  query: AgendaListQuery,
) {
  if (auth.roleCode === "SISWA") {
    throw new AppError(
      "FORBIDDEN",
      "Agenda teknis rapat guru dan staf tidak tersedia untuk peran Siswa",
    );
  }

  let dbQuery = supabaseAdmin
    .from("SchoolMeetingAgenda")
    .select(
      `
      id,
      title,
      agendaType,
      description,
      meetingDate,
      startTime,
      endTime,
      location,
      targetRoles,
      status,
      createdByUserId,
      createdAt,
      createdByUser:User(id, username, roleCode, teacherStaff:TeacherStaff(fullName))
    `,
    )
    .order("meetingDate", { ascending: true })
    .order("startTime", { ascending: true })
    .limit(query.limit);

  if (query.status) {
    dbQuery = dbQuery.eq("status", query.status);
  } else {
    dbQuery = dbQuery.neq("status", "CANCELLED");
  }

  const { data, error } = await dbQuery;
  if (error) throw error;

  const isLeader =
    auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH";

  return (data ?? [])
    .filter((row) => {
      if (isLeader) return true;
      const roles = (row.targetRoles as string[] | null) ?? [];
      return roles.length === 0 || roles.includes(auth.roleCode);
    })
    .map((row) => {
      const creator = row.createdByUser as unknown as {
        username: string;
        roleCode: string;
        teacherStaff?: { fullName: string } | Array<{ fullName: string }> | null;
      } | null;
      const staff = Array.isArray(creator?.teacherStaff)
        ? (creator?.teacherStaff[0] ?? null)
        : (creator?.teacherStaff ?? null);

      return {
        id: row.id,
        title: row.title,
        agendaType: row.agendaType,
        description: row.description,
        meetingDate: String(row.meetingDate).slice(0, 10),
        startTime: row.startTime,
        endTime: row.endTime,
        location: row.location,
        targetRoles: (row.targetRoles as string[] | null) ?? [],
        status: row.status,
        createdByName:
          staff?.fullName ??
          (creator?.roleCode === "ADMIN" ? "Kepala Sekolah / Admin" : creator?.username ?? "Pimpinan"),
        createdAt: new Date(row.createdAt).toISOString(),
      };
    });
}

export async function createSchoolAgenda(
  auth: AuthenticatedContext,
  input: CreateAgendaInput,
  ipAddress: string | null = null,
) {
  assertAgendaManager(auth);

  // Never target SISWA for staff technical meeting agendas
  const sanitizedRoles = input.targetRoles.filter((r) => r !== "SISWA");
  if (sanitizedRoles.length === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Agenda rapat teknis harus ditujukan ke peran guru, staf, atau pimpinan",
    );
  }

  const created = await withPgTransaction(async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO "SchoolMeetingAgenda"
       (title, "agendaType", description, "meetingDate", "startTime", "endTime", location, "targetRoles", "createdByUserId")
       VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8::"RoleCode"[], $9)
       RETURNING id`,
      [
        input.title,
        input.agendaType,
        input.description ?? null,
        input.meetingDate.slice(0, 10),
        input.startTime,
        input.endTime,
        input.location,
        sanitizedRoles,
        auth.userId,
      ],
    );

    const agendaId = rows[0]!.id;
    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", module, action, "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'SETTINGS', 'CREATE', 'SchoolMeetingAgenda', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        agendaId,
        JSON.stringify({ ...input, targetRoles: sanitizedRoles }),
        ipAddress,
      ],
    );

    return agendaId;
  });

  const { data: recipients } = await supabaseAdmin
    .from("User")
    .select("id")
    .in("roleCode", sanitizedRoles)
    .eq("isActive", true)
    .is("deletedAt", null);

  if (recipients && recipients.length > 0) {
    await dispatchNotification({
      userIds: recipients.map((u) => u.id),
      module: "NOTIFICATIONS",
      title: `Agenda Rapat: ${input.title}`,
      message: `${input.meetingDate.slice(0, 10)} (${input.startTime}–${input.endTime}) di ${input.location}`,
      actionUrl: "/",
    });
  }

  return { id: created };
}

export async function updateSchoolAgenda(
  auth: AuthenticatedContext,
  id: string,
  input: UpdateAgendaInput,
  ipAddress: string | null = null,
) {
  assertAgendaManager(auth);

  return withPgTransaction(async (client) => {
    const { rows } = await client.query<{
      id: string;
      title: string;
      agendaType: string;
      description: string | null;
      meetingDate: string;
      startTime: string;
      endTime: string;
      location: string;
      targetRoles: string[];
      status: string;
    }>(`SELECT * FROM "SchoolMeetingAgenda" WHERE id = $1 FOR UPDATE`, [id]);

    if (!rows[0]) {
      throw new AppError("NOT_FOUND", "Agenda rapat tidak ditemukan");
    }

    const curr = rows[0];
    const nextStart = input.startTime ?? curr.startTime;
    const nextEnd = input.endTime ?? curr.endTime;
    if (nextEnd <= nextStart) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Jam selesai harus lebih akhir dari jam mulai",
      );
    }

    const nextRoles = input.targetRoles
      ? input.targetRoles.filter((r) => r !== "SISWA")
      : null;
    if (nextRoles && nextRoles.length === 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Agenda rapat teknis harus ditujukan ke peran guru, staf, atau pimpinan",
      );
    }

    const nextMeetingDate = input.meetingDate
      ? input.meetingDate.slice(0, 10)
      : curr.meetingDate && (curr.meetingDate as unknown) instanceof Date
        ? (curr.meetingDate as unknown as Date).toISOString().slice(0, 10)
        : String(curr.meetingDate).slice(0, 10);

    const { rows: updatedRows } = await client.query(
      `UPDATE "SchoolMeetingAgenda"
       SET title = $2,
           "agendaType" = $3,
           description = $4,
           "meetingDate" = $5::date,
           "startTime" = $6,
           "endTime" = $7,
           location = $8,
           "targetRoles" = COALESCE($9::"RoleCode"[], "targetRoles"),
           status = $10
       WHERE id = $1
       RETURNING *`,
      [
        id,
        input.title ?? curr.title,
        input.agendaType ?? curr.agendaType,
        input.description !== undefined ? input.description : curr.description,
        nextMeetingDate,
        nextStart,
        nextEnd,
        input.location ?? curr.location,
        nextRoles,
        input.status ?? curr.status,
      ],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", module, action, "entityType", "entityId", "oldValues", "newValues", "ipAddress")
       VALUES ($1, $2, 'SETTINGS', 'UPDATE', 'SchoolMeetingAgenda', $3, $4::jsonb, $5::jsonb, $6)`,
      [
        auth.userId,
        auth.roleCode,
        id,
        JSON.stringify(curr),
        JSON.stringify(input),
        ipAddress,
      ],
    );

    return updatedRows[0];
  });
}

export async function deleteSchoolAgenda(
  auth: AuthenticatedContext,
  id: string,
  ipAddress: string | null = null,
) {
  assertAgendaManager(auth);

  return withPgTransaction(async (client) => {
    const { rows } = await client.query<{ id: string; title: string }>(
      `DELETE FROM "SchoolMeetingAgenda" WHERE id = $1 RETURNING id, title`,
      [id],
    );
    if (!rows[0]) {
      throw new AppError("NOT_FOUND", "Agenda rapat tidak ditemukan");
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", module, action, "entityType", "entityId", "oldValues", "ipAddress")
       VALUES ($1, $2, 'SETTINGS', 'DELETE', 'SchoolMeetingAgenda', $3, $4::jsonb, $5)`,
      [auth.userId, auth.roleCode, id, JSON.stringify(rows[0]), ipAddress],
    );

    return rows[0];
  });
}
