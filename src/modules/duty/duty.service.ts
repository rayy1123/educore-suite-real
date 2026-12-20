import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import type { CreateDutyEventInput, DutyEventListQuery, UpdateDutyEventInput } from "@/lib/validators/duty-events";

function assertManager(auth: AuthenticatedContext) {
  if (auth.roleCode !== "ADMIN" && auth.roleCode !== "WAKIL_KEPALA_SEKOLAH") {
    throw new AppError("FORBIDDEN", "Hanya Wakil Kepala Sekolah atau Admin yang dapat mengatur event piket");
  }
}

async function assertTeachers(teacherIds: string[]) {
  const { data, error } = await supabaseAdmin
    .from("TeacherStaff")
    .select("id, user:User!inner(roleCode, isActive, deletedAt)")
    .in("id", teacherIds)
    .is("deletedAt", null)
    .eq("isActive", true)
    .eq("user.roleCode", "GURU")
    .eq("user.isActive", true)
    .is("user.deletedAt", null);
  if (error) throw error;
  const valid = new Set((data ?? []).map((teacher) => teacher.id));
  if (valid.size !== new Set(teacherIds).size || teacherIds.some((id) => !valid.has(id))) {
    throw new AppError("VALIDATION_ERROR", "Satu atau lebih guru tidak aktif atau tidak ditemukan");
  }
}

export async function listDutyEvents(auth: AuthenticatedContext, query: DutyEventListQuery) {
  if (!["GURU", "ADMIN", "WAKIL_KEPALA_SEKOLAH"].includes(auth.roleCode)) {
    throw new AppError("FORBIDDEN", "Tidak memiliki akses penjadwalan piket");
  }
  const teacherId = auth.roleCode === "GURU"
    ? auth.teacherId ?? "__no_teacher__"
    : query.teacherId;
  let request = supabaseAdmin.from("DutyEvent").select(`*, assignments:DutyEventAssignment(id, teacherId, teacher:TeacherStaff(id, fullName, nip))`).order("startsAt", { ascending: true });
  if (query.status) request = request.eq("status", query.status);
  if (query.from) request = request.gte("startsAt", query.from);
  if (query.to) request = request.lte("endsAt", query.to);
  const { data, error } = await request;
  if (error) throw error;
  const events = (data ?? []).filter((event) => !teacherId || event.assignments?.some((assignment: { teacherId: string }) => assignment.teacherId === teacherId));
  return events;
}

export async function getActiveDutyAssignment(auth: AuthenticatedContext) {
  if (auth.roleCode !== "GURU" || !auth.teacherId) return null;
  const now = new Date().toISOString();
  const { data, error } = await supabaseAdmin
    .from("DutyEventAssignment")
    .select("id, teacherId, dutyEvent:DutyEvent!inner(id, title, area, startsAt, endsAt, status, notes)")
    .eq("teacherId", auth.teacherId)
    .eq("dutyEvent.status", "ACTIVE")
    .lte("dutyEvent.startsAt", now)
    .gt("dutyEvent.endsAt", now)
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function requireActiveDutyAssignment(auth: AuthenticatedContext) {
  if (auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH") return null;
  const assignment = await getActiveDutyAssignment(auth);
  if (!assignment) throw new AppError("FORBIDDEN", "Tidak ada event piket aktif untuk akun ini");
  return assignment;
}

export async function createDutyEvent(auth: AuthenticatedContext, input: CreateDutyEventInput) {
  assertManager(auth);
  await assertTeachers(input.teacherIds);
  return withPgTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO "DutyEvent" (title, area, "startsAt", "endsAt", status, notes, "createdByUserId") VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [input.title, input.area, input.startsAt, input.endsAt, input.status, input.notes ?? null, auth.userId],
    );
    const event = rows[0];
    await client.query(`INSERT INTO "DutyEventAssignment" ("dutyEventId", "teacherId") SELECT $1, unnest($2::uuid[])`, [event.id, [...new Set(input.teacherIds)]]);
    await client.query(`INSERT INTO "AuditLog" ("actorUserId", "actorRole", module, action, "entityType", "entityId", "newValues") VALUES ($1,$2,'SETTINGS','CREATE','DutyEvent',$3,$4::jsonb)`, [auth.userId, auth.roleCode, event.id, JSON.stringify(input)]);
    return event;
  });
}

export async function updateDutyEvent(auth: AuthenticatedContext, id: string, input: UpdateDutyEventInput) {
  assertManager(auth);
  if (input.teacherIds) await assertTeachers(input.teacherIds);
  return withPgTransaction(async (client) => {
    const { rows } = await client.query(`SELECT * FROM "DutyEvent" WHERE id=$1 FOR UPDATE`, [id]);
    if (!rows[0]) throw new AppError("NOT_FOUND", "Event piket tidak ditemukan");
    const next = { ...rows[0], ...input };
    if (new Date(next.endsAt) <= new Date(next.startsAt)) throw new AppError("VALIDATION_ERROR", "Waktu selesai harus setelah waktu mulai");
    const result = await client.query(`UPDATE "DutyEvent" SET title=$2, area=$3, "startsAt"=$4, "endsAt"=$5, status=$6, notes=$7 WHERE id=$1 RETURNING *`, [id, next.title, next.area, next.startsAt, next.endsAt, next.status, next.notes]);
    if (input.teacherIds) {
      await client.query(`DELETE FROM "DutyEventAssignment" WHERE "dutyEventId"=$1`, [id]);
      await client.query(`INSERT INTO "DutyEventAssignment" ("dutyEventId", "teacherId") SELECT $1, unnest($2::uuid[])`, [id, [...new Set(input.teacherIds)]]);
    }
    await client.query(`INSERT INTO "AuditLog" ("actorUserId", "actorRole", module, action, "entityType", "entityId", "oldValues", "newValues") VALUES ($1,$2,'SETTINGS','UPDATE','DutyEvent',$3,$4::jsonb,$5::jsonb)`, [auth.userId, auth.roleCode, id, JSON.stringify(rows[0]), JSON.stringify(input)]);
    return result.rows[0];
  });
}
