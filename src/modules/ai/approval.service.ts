import crypto from "node:crypto";
import type { PoolClient } from "pg";
import { AppError } from "@/lib/api-response";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import type { ModuleCode, RoleCode } from "@/lib/enums";
import {
  aiApprovalIdSchema,
  type AiApprovalListQuery,
} from "@/lib/validators/ai";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import { triggerNotificationWebhook } from "@/modules/notifications/notification.service";

const DEFAULT_SCHOOL_ID = "default";
const DEFAULT_EXPIRES_IN_HOURS = 48;

export type AiApprovalActionType =
  | "SEND_NOTIFICATION"
  | "CREATE_ANNOUNCEMENT"
  | "CREATE_EJOURNAL"
  | "CREATE_SCHOOL_EVENT"
  | "CREATE_EPOIN_BATCH";

export interface RequestApprovalServiceInput {
  sessionId: string;
  taskId?: string | null;
  actionType: AiApprovalActionType;
  actionTitle: string;
  explanation: string;
  actionPayload: Record<string, unknown>;
  expiresInHours?: number;
}

export interface AiApprovalRow {
  id: string;
  schoolId: string;
  sessionId: string;
  taskId: string | null;
  requestedBy: string;
  approvedBy: string | null;
  actionType: string;
  actionTitle: string;
  explanation: string;
  actionPayload: Record<string, unknown>;
  payloadHash: string;
  status: string;
  rejectionReason: string | null;
  createdAt: string;
  approvedAt: string | null;
  executedAt: string | null;
  expiresAt: string;
}

function assertNotStudent(auth: AuthenticatedContext): void {
  if (auth.roleCode === "SISWA") {
    throw new AppError(
      "FORBIDDEN",
      "Siswa tidak memiliki akses ke EduCore AI",
    );
  }
}

export function assertCanApproveAiActions(auth: AuthenticatedContext): void {
  if (auth.roleCode !== "ADMIN" && auth.roleCode !== "WAKIL_KEPALA_SEKOLAH") {
    throw new AppError(
      "FORBIDDEN",
      "Hanya ADMIN atau WAKIL_KEPALA_SEKOLAH yang dapat menyetujui atau menolak tindakan EduCore AI",
    );
  }
}

function validateApprovalId(approvalId: string): string {
  const parsed = aiApprovalIdSchema.safeParse(approvalId);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Format ID persetujuan tidak valid", [
      {
        field: "id",
        message: parsed.error.issues[0]?.message ?? "Invalid UUID",
      },
    ]);
  }
  return parsed.data;
}

function canonicalizeJson(value: unknown): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) =>
      item === undefined ? null : canonicalizeJson(item),
    );
  }

  const record = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) {
    const prop = record[key];
    if (prop !== undefined) {
      sorted[key] = canonicalizeJson(prop);
    }
  }
  return sorted;
}

/**
 * Compute deterministic SHA-256 hash over canonical JSON of actionType + payload.
 * Used to detect any tampering between approval creation and execution.
 */
export function computeApprovalPayloadHash(
  actionType: string,
  payload: unknown,
): string {
  const canonical = JSON.stringify({
    actionType,
    payload: canonicalizeJson(payload),
  });
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

function unwrapRelation<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value ?? null;
}

async function resolveUserDisplayNames(
  userIds: string[],
): Promise<Map<string, string>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  const names = new Map<string, string>();
  if (uniqueIds.length === 0) {
    return names;
  }

  const { data: users, error } = await supabaseAdmin
    .from("User")
    .select("id, username, teacherStaff:TeacherStaff(fullName)")
    .in("id", uniqueIds);

  if (error || !users) {
    return names;
  }

  for (const row of users as Array<{
    id: string;
    username: string;
    teacherStaff?: { fullName?: string } | Array<{ fullName?: string }> | null;
  }>) {
    const teacher = unwrapRelation(row.teacherStaff);
    names.set(String(row.id), teacher?.fullName?.trim() || String(row.username));
  }

  return names;
}

export async function requestApproval(
  auth: AuthenticatedContext,
  input: RequestApprovalServiceInput,
): Promise<AiApprovalRow> {
  assertNotStudent(auth);

  const hours = input.expiresInHours ?? DEFAULT_EXPIRES_IN_HOURS;
  const expiresAt = new Date(Date.now() + hours * 3600 * 1000).toISOString();
  const payloadHash = computeApprovalPayloadHash(
    input.actionType,
    input.actionPayload,
  );

  const { data: approval, error } = await supabaseAdmin
    .from("AiApproval")
    .insert({
      schoolId: DEFAULT_SCHOOL_ID,
      sessionId: input.sessionId,
      taskId: input.taskId ?? null,
      requestedBy: auth.userId,
      actionType: input.actionType,
      actionTitle: input.actionTitle.trim(),
      explanation: input.explanation.trim(),
      actionPayload: input.actionPayload,
      payloadHash,
      status: "PENDING",
      expiresAt,
    })
    .select(
      "id, schoolId, sessionId, taskId, requestedBy, approvedBy, actionType, actionTitle, explanation, actionPayload, payloadHash, status, rejectionReason, createdAt, approvedAt, executedAt, expiresAt",
    )
    .single();

  if (error || !approval) {
    throw error ?? new Error("Gagal membuat permintaan persetujuan AI");
  }

  const { error: auditErr } = await supabaseAdmin.from("AiAuditLog").insert({
    schoolId: DEFAULT_SCHOOL_ID,
    userId: auth.userId,
    sessionId: input.sessionId,
    actionType: "REQUEST_APPROVAL",
    resourceType: "AiApproval",
    resourceId: String(approval.id),
    result: "PENDING",
    metadata: {
      approvalActionType: input.actionType,
      actionTitle: input.actionTitle.trim(),
      payloadHash,
      taskId: input.taskId ?? null,
      expiresAt,
    },
  });

  if (auditErr) {
    throw auditErr;
  }

  return approval as unknown as AiApprovalRow;
}

export async function listApprovals(
  auth: AuthenticatedContext,
  query: AiApprovalListQuery,
) {
  assertNotStudent(auth);

  const page = query.page;
  const limit = query.limit;
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  const canViewAll =
    auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH";

  let dbQuery = supabaseAdmin
    .from("AiApproval")
    .select(
      "id, schoolId, sessionId, taskId, requestedBy, approvedBy, actionType, actionTitle, explanation, actionPayload, payloadHash, status, rejectionReason, createdAt, approvedAt, executedAt, expiresAt",
      { count: "exact" },
    )
    .eq("schoolId", DEFAULT_SCHOOL_ID)
    .order("createdAt", { ascending: false })
    .range(from, to);

  if (!canViewAll) {
    dbQuery = dbQuery.eq("requestedBy", auth.userId);
  }
  if (query.status) {
    dbQuery = dbQuery.eq("status", query.status);
  }
  if (query.sessionId) {
    dbQuery = dbQuery.eq("sessionId", query.sessionId);
  }

  const { data, error, count } = await dbQuery;
  if (error) {
    throw error;
  }

  const rows = (data ?? []) as unknown as AiApprovalRow[];
  const userIds: string[] = [];
  for (const row of rows) {
    if (row.requestedBy) userIds.push(row.requestedBy);
    if (row.approvedBy) userIds.push(row.approvedBy);
  }

  const nameMap = await resolveUserDisplayNames(userIds);

  const items = rows.map((row) => ({
    ...row,
    requestedByName: nameMap.get(row.requestedBy) ?? null,
    approvedByName: row.approvedBy ? (nameMap.get(row.approvedBy) ?? null) : null,
  }));

  const total = count ?? items.length;
  return {
    items,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

interface NotificationDispatchEffect {
  module: ModuleCode;
  title: string;
  message: string;
  userIds: string[];
  actionUrl?: string | null;
}

async function resolveNotificationRecipientsInTx(
  client: PoolClient,
  payload: Record<string, unknown>,
): Promise<string[]> {
  const ids = new Set<string>();

  if (Array.isArray(payload.recipients)) {
    for (const item of payload.recipients) {
      if (
        item &&
        typeof item === "object" &&
        typeof (item as { userId?: unknown }).userId === "string"
      ) {
        const uid = (item as { userId: string }).userId.trim();
        if (uid) ids.add(uid);
      }
    }
  }

  const rawTargetUserIds = Array.isArray(payload.target_user_ids)
    ? payload.target_user_ids
    : Array.isArray(payload.targetUserIds)
      ? payload.targetUserIds
      : [];
  for (const uid of rawTargetUserIds) {
    if (typeof uid === "string" && uid.trim()) {
      ids.add(uid.trim());
    }
  }

  if (ids.size > 0) {
    return Array.from(ids);
  }

  const targetClassIds = Array.isArray(payload.target_class_ids)
    ? payload.target_class_ids.filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0,
      )
    : [];

  if (targetClassIds.length > 0) {
    const classRes = await client.query<{ userId: string | null }>(
      `SELECT ts."userId"
       FROM "ClassRoom" c
       JOIN "TeacherStaff" ts ON ts."id" = c."homeroomTeacherId"
       JOIN "User" u ON u."id" = ts."userId"
       WHERE c."id" = ANY($1::uuid[])
         AND u."isActive" = true
         AND u."deletedAt" IS NULL`,
      [targetClassIds],
    );
    for (const r of classRes.rows) {
      if (r.userId) ids.add(r.userId);
    }
  }

  const targetRole =
    typeof payload.target_role === "string"
      ? payload.target_role
      : typeof payload.targetRole === "string"
        ? payload.targetRole
        : null;

  if (targetRole) {
    const roleRes = await client.query<{ id: string }>(
      `SELECT "id"
       FROM "User"
       WHERE "roleCode" = $1::"RoleCode"
         AND "isActive" = true
         AND "deletedAt" IS NULL`,
      [targetRole],
    );
    for (const r of roleRes.rows) {
      if (r.id) ids.add(r.id);
    }
  }

  return Array.from(ids);
}

async function insertNotificationsInTx(
  client: PoolClient,
  params: {
    userIds: string[];
    module: ModuleCode;
    title: string;
    message: string;
    actionUrl?: string | null;
  },
): Promise<number> {
  const uniqueUserIds = Array.from(new Set(params.userIds));
  if (uniqueUserIds.length === 0) {
    return 0;
  }

  const valuesSql: string[] = [];
  const args: unknown[] = [];
  let idx = 1;

  for (const userId of uniqueUserIds) {
    valuesSql.push(`($${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++})`);
    args.push(
      userId,
      params.module,
      params.title,
      params.message,
      params.actionUrl ?? null,
    );
  }

  const insertRes = await client.query<{ id: string }>(
    `INSERT INTO "Notification" ("userId", "module", "title", "message", "actionUrl")
     VALUES ${valuesSql.join(", ")}
     RETURNING "id"`,
    args,
  );

  return insertRes.rowCount ?? insertRes.rows.length ?? uniqueUserIds.length;
}

async function executeApprovedPayloadInTx(
  client: PoolClient,
  auth: AuthenticatedContext,
  row: AiApprovalRow,
): Promise<{
  summary: Record<string, unknown>;
  webhookEffect: NotificationDispatchEffect | null;
}> {
  const payload = row.actionPayload ?? {};

  if (row.actionType === "SEND_NOTIFICATION") {
    const title =
      typeof payload.title === "string" && payload.title.trim().length > 0
        ? payload.title.trim()
        : row.actionTitle;
    const message =
      typeof payload.message === "string" && payload.message.trim().length > 0
        ? payload.message.trim()
        : row.explanation;
    const actionUrl =
      typeof payload.actionUrl === "string" ? payload.actionUrl : "/notifications";

    const recipientIds = await resolveNotificationRecipientsInTx(client, payload);
    if (recipientIds.length === 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Tidak ditemukan penerima aktif untuk notifikasi yang disetujui",
      );
    }

    const insertedCount = await insertNotificationsInTx(client, {
      userIds: recipientIds,
      module: "EDUCORE_AI",
      title,
      message,
      actionUrl,
    });

    return {
      summary: {
        actionType: "SEND_NOTIFICATION",
        notificationsSent: insertedCount,
        recipientUserIds: recipientIds,
        title,
      },
      webhookEffect: {
        module: "EDUCORE_AI",
        title,
        message,
        userIds: recipientIds,
        actionUrl,
      },
    };
  }

  if (row.actionType === "CREATE_ANNOUNCEMENT") {
    const title =
      typeof payload.title === "string" && payload.title.trim().length > 0
        ? payload.title.trim()
        : row.actionTitle;
    const body =
      typeof payload.body === "string" && payload.body.trim().length > 0
        ? payload.body.trim()
        : typeof payload.message === "string" && payload.message.trim().length > 0
          ? payload.message.trim()
          : row.explanation;
    const targetRoles: RoleCode[] =
      Array.isArray(payload.targetRoles) && payload.targetRoles.length > 0
        ? (payload.targetRoles as RoleCode[])
        : Array.isArray(payload.target_roles) && payload.target_roles.length > 0
          ? (payload.target_roles as RoleCode[])
          : ["GURU"];
    const isPinned = Boolean(payload.isPinned);
    const expiresAt =
      typeof payload.expiresAt === "string" ? payload.expiresAt : null;

    const annRes = await client.query<{ id: string }>(
      `INSERT INTO "Announcement" ("title", "body", "targetRoles", "isPinned", "expiresAt", "createdByUserId")
       VALUES ($1, $2, $3::"RoleCode"[], $4, $5, $6)
       RETURNING "id"`,
      [title, body, targetRoles, isPinned, expiresAt, auth.userId],
    );
    const announcementId = annRes.rows[0]?.id ?? row.id;

    const usersRes = await client.query<{ id: string }>(
      `SELECT "id"
       FROM "User"
       WHERE "roleCode" = ANY($1::"RoleCode"[])
         AND "isActive" = true
         AND "deletedAt" IS NULL`,
      [targetRoles],
    );
    const recipientIds = usersRes.rows.map((u) => u.id);
    const notifTitle = `Pengumuman: ${title}`;
    const notifMsg = body.length > 160 ? `${body.slice(0, 157)}...` : body;

    let notificationsSent = 0;
    if (recipientIds.length > 0) {
      notificationsSent = await insertNotificationsInTx(client, {
        userIds: recipientIds,
        module: "NOTIFICATIONS",
        title: notifTitle,
        message: notifMsg,
        actionUrl: "/notifications",
      });
    }

    return {
      summary: {
        actionType: "CREATE_ANNOUNCEMENT",
        announcementId,
        targetRoles,
        notificationsSent,
      },
      webhookEffect:
        recipientIds.length > 0
          ? {
              module: "NOTIFICATIONS",
              title: notifTitle,
              message: notifMsg,
              userIds: recipientIds,
              actionUrl: "/notifications",
            }
          : null,
    };
  }

  if (row.actionType === "CREATE_EJOURNAL") {
    const teachingAssignmentId = String(payload.teachingAssignmentId ?? "");
    const dateStr = String(payload.date ?? "").slice(0, 10);
    const topic = String(payload.topic ?? "").trim();
    const learningMethod = String(
      payload.learningMethod ?? "Tatap Muka / Praktik",
    ).trim();
    const notes =
      typeof payload.notes === "string" && payload.notes.trim().length > 0
        ? payload.notes.trim()
        : null;
    const absentCount = Math.max(0, Number(payload.absentCount ?? 0) || 0);

    if (!teachingAssignmentId || !dateStr || topic.length < 2) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Payload pembuatan E-Jurnal tidak lengkap",
      );
    }

    const assignRes = await client.query<{ id: string; teacherId: string }>(
      `SELECT "id", "teacherId" FROM "TeachingAssignment" WHERE "id" = $1`,
      [teachingAssignmentId],
    );
    const assignment = assignRes.rows[0];
    if (!assignment) {
      throw new AppError("NOT_FOUND", "Penugasan mengajar tidak ditemukan");
    }

    if (
      (auth.roleCode === "GURU" || auth.roleCode === "PEMBINA_ESKUL") &&
      auth.teacherId &&
      assignment.teacherId !== auth.teacherId
    ) {
      throw new AppError(
        "FORBIDDEN",
        "Anda hanya dapat menerbitkan E-Jurnal untuk penugasan mengajar Anda sendiri",
      );
    }

    const journalRes = await client.query<{ id: string }>(
      `INSERT INTO "TeachingJournal"
       ("teachingAssignmentId", "date", "topic", "learningMethod", "notes", "absentCount", "status")
       VALUES ($1, $2::timestamptz, $3, $4, $5, $6, 'SUBMITTED')
       RETURNING "id"`,
      [
        teachingAssignmentId,
        new Date(`${dateStr}T07:00:00+07:00`).toISOString(),
        topic,
        learningMethod,
        notes,
        absentCount,
      ],
    );
    const journalId = journalRes.rows[0]?.id ?? row.id;

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues")
       VALUES ($1, $2, 'EJOURNAL', 'CREATE', 'TeachingJournal', $3, $4::jsonb)`,
      [
        auth.userId,
        auth.roleCode,
        journalId,
        JSON.stringify({
          source: "EDUCORE_AI_AGENT",
          teachingAssignmentId,
          date: dateStr,
          topic,
          absentCount,
        }),
      ],
    );

    return {
      summary: {
        actionType: "CREATE_EJOURNAL",
        journalId,
        teachingAssignmentId,
        date: dateStr,
        topic,
      },
      webhookEffect: null,
    };
  }

  if (row.actionType === "CREATE_SCHOOL_EVENT") {
    const title =
      typeof payload.title === "string" && payload.title.trim().length > 0
        ? payload.title.trim()
        : row.actionTitle;
    const agendaTypeRaw = String(payload.agendaType ?? "RAPAT_TEKNIS");
    const allowedAgendaTypes = new Set([
      "RAPAT_TEKNIS",
      "RAPAT_DINAS",
      "BRIEFING",
      "EVALUASI",
      "LAINNYA",
    ]);
    const agendaType = allowedAgendaTypes.has(agendaTypeRaw)
      ? agendaTypeRaw
      : "RAPAT_TEKNIS";
    const meetingDate = String(payload.meetingDate ?? "").slice(0, 10);
    const startTime = String(payload.startTime ?? "08:00");
    const endTime = String(payload.endTime ?? "10:00");
    const location = String(payload.location ?? "SMK Nusantara Jakarta").trim();
    const description =
      typeof payload.description === "string" &&
      payload.description.trim().length > 0
        ? payload.description.trim()
        : null;
    const targetRolesRaw = Array.isArray(payload.targetRoles)
      ? payload.targetRoles.map((r) => String(r))
      : ["GURU", "WAKIL_KEPALA_SEKOLAH"];
    const sanitizedRoles = targetRolesRaw.filter((r) => r !== "SISWA");
    const finalRoles =
      sanitizedRoles.length > 0
        ? sanitizedRoles
        : ["GURU", "WAKIL_KEPALA_SEKOLAH"];

    if (!meetingDate || endTime <= startTime) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Tanggal atau rentang waktu event sekolah tidak valid",
      );
    }

    const agendaRes = await client.query<{ id: string }>(
      `INSERT INTO "SchoolMeetingAgenda"
       ("title", "agendaType", "description", "meetingDate", "startTime", "endTime", "location", "targetRoles", "createdByUserId")
       VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8::"RoleCode"[], $9)
       RETURNING "id"`,
      [
        title,
        agendaType,
        description,
        meetingDate,
        startTime,
        endTime,
        location,
        finalRoles,
        auth.userId,
      ],
    );
    const agendaId = agendaRes.rows[0]?.id ?? row.id;

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues")
       VALUES ($1, $2, 'SETTINGS', 'CREATE', 'SchoolMeetingAgenda', $3, $4::jsonb)`,
      [
        auth.userId,
        auth.roleCode,
        agendaId,
        JSON.stringify({
          source: "EDUCORE_AI_AGENT",
          title,
          agendaType,
          meetingDate,
          startTime,
          endTime,
          location,
          targetRoles: finalRoles,
        }),
      ],
    );

    const usersRes = await client.query<{ id: string }>(
      `SELECT "id"
       FROM "User"
       WHERE "roleCode" = ANY($1::"RoleCode"[])
         AND "isActive" = true
         AND "deletedAt" IS NULL`,
      [finalRoles],
    );
    const recipientIds = usersRes.rows.map((u) => u.id);
    const notifTitle = `Event & Agenda Baru (AI Agent): ${title}`;
    const notifMsg = `${meetingDate} (${startTime}–${endTime} WIB) di ${location}.`;

    let notificationsSent = 0;
    if (recipientIds.length > 0) {
      notificationsSent = await insertNotificationsInTx(client, {
        userIds: recipientIds,
        module: "EDUCORE_AI",
        title: notifTitle,
        message: notifMsg,
        actionUrl: "/",
      });
    }

    return {
      summary: {
        actionType: "CREATE_SCHOOL_EVENT",
        agendaId,
        title,
        meetingDate,
        startTime,
        endTime,
        location,
        notificationsSent,
      },
      webhookEffect:
        recipientIds.length > 0
          ? {
              module: "EDUCORE_AI",
              title: notifTitle,
              message: notifMsg,
              userIds: recipientIds,
              actionUrl: "/",
            }
          : null,
    };
  }

  if (row.actionType === "CREATE_EPOIN_BATCH") {
    const studentIds = Array.isArray(payload.studentIds)
      ? payload.studentIds.map((id) => String(id)).filter(Boolean)
      : [];
    const categoryId = String(payload.categoryId ?? "");
    const academicYearId = String(payload.academicYearId ?? "");
    const semesterId = String(payload.semesterId ?? "");
    const pointType =
      String(payload.pointType) === "VIOLATION" ? "VIOLATION" : "ACHIEVEMENT";
    const points = Number(payload.points ?? 0);
    const reason = String(payload.reason ?? row.explanation).trim();

    if (studentIds.length === 0 || !categoryId || !academicYearId || !semesterId) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Payload persetujuan E-Poin batch tidak lengkap",
      );
    }

    const insertedIds: string[] = [];
    for (const stuId of studentIds) {
      const recRes = await client.query<{ id: string }>(
        `INSERT INTO "PointRecord"
         ("studentId", "categoryId", "academicYearId", "semesterId", "type", "pointsSnapshot", "notes", "recordedByUserId", "status", "approvedByUserId", "approvedAt")
         VALUES ($1, $2, $3, $4, $5::"PointType", $6, $7, $8, 'APPROVED', $9, NOW())
         RETURNING "id"`,
        [
          stuId,
          categoryId,
          academicYearId,
          semesterId,
          pointType,
          points,
          `[EduCore-AI] Diminta oleh ${String(payload.requestedByUsername ?? auth.username)} (${String(payload.requestedByRole ?? auth.roleCode)}): ${reason}`,
          row.requestedBy,
          auth.userId,
        ],
      );
      if (recRes.rows[0]?.id) {
        insertedIds.push(recRes.rows[0].id);
      }
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues")
       VALUES ($1, $2, 'EPOIN', 'CREATE', 'PointRecordBatch', $3, $4::jsonb)`,
      [
        auth.userId,
        auth.roleCode,
        row.id,
        JSON.stringify({
          source: "EDUCORE_AI",
          requestedBy: payload.requestedByUsername,
          requestedByRole: payload.requestedByRole,
          className: payload.className ?? null,
          studentCount: insertedIds.length,
          points,
          pointType,
          reason,
        }),
      ],
    );

    const stuUserRes = await client.query<{ userId: string }>(
      `SELECT "userId" FROM "Student" WHERE "id" = ANY($1::uuid[]) AND "userId" IS NOT NULL`,
      [studentIds],
    );
    const stuUserIds = stuUserRes.rows.map((r) => r.userId).filter(Boolean);
    if (stuUserIds.length > 0) {
      const sign = pointType === "ACHIEVEMENT" ? "+" : "-";
      await insertNotificationsInTx(client, {
        userIds: stuUserIds,
        module: "EPOIN",
        title: "Catatan E-Poin Baru dari Guru",
        message: `${String(payload.requestedByUsername ?? auth.username)} mencatat ${sign}${points} poin (${reason}). Jika tidak relevan, Anda dapat mengajukan banding melalui menu E-Poin untuk ditinjau Wakabid Kesiswaan.`,
        actionUrl: "/epoin",
      });
    }

    return {
      summary: {
        actionType: "CREATE_EPOIN_BATCH",
        insertedCount: insertedIds.length,
        className: payload.className ?? null,
        points,
        reason,
      },
      webhookEffect: null,
    };
  }

  throw new AppError(
    "VALIDATION_ERROR",
    `Jenis tindakan persetujuan tidak didukung: ${row.actionType}`,
  );
}

async function syncSessionCompletionInTx(
  client: PoolClient,
  sessionId: string,
  excludeApprovalId: string,
): Promise<void> {
  const pendingRes = await client.query<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt
     FROM "AiApproval"
     WHERE "sessionId" = $1
       AND "status" = 'PENDING'
       AND "id" <> $2`,
    [sessionId, excludeApprovalId],
  );
  const remaining = pendingRes.rows[0]?.cnt ?? 0;
  if (remaining === 0) {
    await client.query(
      `UPDATE "AiSession"
       SET "status" = 'COMPLETED'
       WHERE "id" = $1 AND "status" = 'WAITING_APPROVAL'`,
      [sessionId],
    );
  }
}

export async function approveAndExecuteAction(
  auth: AuthenticatedContext,
  approvalId: string,
  ipAddress?: string | null,
) {
  assertNotStudent(auth);
  if (
    auth.roleCode !== "ADMIN" &&
    auth.roleCode !== "WAKIL_KEPALA_SEKOLAH" &&
    auth.roleCode !== "GURU" &&
    auth.roleCode !== "PEMBINA_ESKUL"
  ) {
    assertCanApproveAiActions(auth);
  }
  const validId = validateApprovalId(approvalId);

  const txOutcome = await withPgTransaction(async (client) => {
    const lockRes = await client.query<AiApprovalRow>(
      `SELECT "id", "schoolId", "sessionId", "taskId", "requestedBy", "approvedBy",
              "actionType", "actionTitle", "explanation", "actionPayload", "payloadHash",
              "status", "rejectionReason", "createdAt", "approvedAt", "executedAt", "expiresAt"
       FROM "AiApproval"
       WHERE "id" = $1
       FOR UPDATE`,
      [validId],
    );

    const row = lockRes?.rows?.[0];
    if (!row) {
      if (auth.roleCode !== "ADMIN" && auth.roleCode !== "WAKIL_KEPALA_SEKOLAH") {
        assertCanApproveAiActions(auth);
      }
      throw new AppError("NOT_FOUND", "Permintaan persetujuan tidak ditemukan");
    }

    const isAgentPromptSender =
      (row.actionType === "CREATE_EJOURNAL" ||
        row.actionType === "CREATE_SCHOOL_EVENT" ||
        row.actionType === "CREATE_EPOIN_BATCH") &&
      row.requestedBy === auth.userId &&
      (auth.roleCode === "GURU" || auth.roleCode === "PEMBINA_ESKUL");
    if (!isAgentPromptSender) {
      assertCanApproveAiActions(auth);
    }

    if (row.schoolId !== DEFAULT_SCHOOL_ID) {
      throw new AppError(
        "FORBIDDEN",
        "Permintaan persetujuan tidak berada pada sekolah aktif",
      );
    }

    if (row.status === "EXECUTED" || row.executedAt !== null) {
      throw new AppError(
        "CONFLICT",
        "Persetujuan ini sudah dieksekusi sebelumnya",
      );
    }
    if (row.status === "REJECTED") {
      throw new AppError(
        "CONFLICT",
        "Persetujuan ini sudah ditolak dan tidak dapat dieksekusi",
      );
    }
    if (row.status === "EXPIRED") {
      throw new AppError(
        "CONFLICT",
        "Persetujuan ini sudah kedaluwarsa",
      );
    }
    if (row.status !== "PENDING" && row.status !== "APPROVED") {
      throw new AppError(
        "CONFLICT",
        `Status persetujuan (${row.status}) tidak dapat dieksekusi`,
      );
    }

    if (new Date(row.expiresAt).getTime() <= Date.now()) {
      await client.query(
        `UPDATE "AiApproval"
         SET "status" = 'EXPIRED'
         WHERE "id" = $1`,
        [validId],
      );
      if (row.taskId) {
        await client.query(
          `UPDATE "AiTask"
           SET "status" = 'CANCELLED', "completedAt" = NOW(), "errorMessage" = 'Approval expired'
           WHERE "id" = $1`,
          [row.taskId],
        );
      }
      await syncSessionCompletionInTx(client, row.sessionId, validId);
      await client.query(
        `INSERT INTO "AiAuditLog" ("schoolId", "userId", "sessionId", "actionType", "resourceType", "resourceId", "result", "metadata")
         VALUES ($1, $2, $3, 'APPROVAL_EXPIRED', 'AiApproval', $4, 'EXPIRED', $5::jsonb)`,
        [
          DEFAULT_SCHOOL_ID,
          auth.userId,
          row.sessionId,
          validId,
          JSON.stringify({ expiresAt: row.expiresAt }),
        ],
      );
      return { expired: true as const };
    }

    const expectedHash = computeApprovalPayloadHash(
      row.actionType,
      row.actionPayload,
    );
    if (expectedHash !== row.payloadHash) {
      throw new AppError(
        "CONFLICT",
        "Integritas payload persetujuan tidak valid (hash tidak cocok)",
      );
    }

    if (row.status === "PENDING") {
      const approveRes = await client.query<AiApprovalRow>(
        `UPDATE "AiApproval"
         SET "status" = 'APPROVED', "approvedBy" = $2, "approvedAt" = NOW()
         WHERE "id" = $1 AND "status" = 'PENDING' AND "executedAt" IS NULL
         RETURNING *`,
        [validId, auth.userId],
      );
      if ((approveRes.rowCount ?? approveRes.rows.length) === 0) {
        throw new AppError(
          "CONFLICT",
          "Permintaan persetujuan sudah diproses oleh pengguna lain",
        );
      }
    }

    const { summary, webhookEffect } = await executeApprovedPayloadInTx(
      client,
      auth,
      row,
    );

    const execRes = await client.query<AiApprovalRow>(
      `UPDATE "AiApproval"
       SET "status" = 'EXECUTED',
           "approvedBy" = COALESCE("approvedBy", $2),
           "approvedAt" = COALESCE("approvedAt", NOW()),
           "executedAt" = NOW()
       WHERE "id" = $1 AND "executedAt" IS NULL
       RETURNING *`,
      [validId, auth.userId],
    );

    const executedApproval = execRes.rows[0];
    if (!executedApproval) {
      throw new AppError(
        "CONFLICT",
        "Tindakan persetujuan ini sudah dieksekusi secara bersamaan",
      );
    }

    if (row.taskId) {
      await client.query(
        `UPDATE "AiTask"
         SET "status" = 'COMPLETED',
             "completedAt" = NOW(),
             "result" = COALESCE("result", '{}'::jsonb) || $2::jsonb
         WHERE "id" = $1`,
        [
          row.taskId,
          JSON.stringify({
            approvalId: validId,
            approvalStatus: "EXECUTED",
            execution: summary,
          }),
        ],
      );
    }

    await syncSessionCompletionInTx(client, row.sessionId, validId);

    await client.query(
      `INSERT INTO "AiAuditLog" ("schoolId", "userId", "sessionId", "actionType", "resourceType", "resourceId", "result", "metadata")
       VALUES ($1, $2, $3, 'APPROVE_AND_EXECUTE', 'AiApproval', $4, 'EXECUTED', $5::jsonb)`,
      [
        DEFAULT_SCHOOL_ID,
        auth.userId,
        row.sessionId,
        validId,
        JSON.stringify({
          actionType: row.actionType,
          actorUsername: auth.username,
          actorRole: auth.roleCode,
          promptSenderAccountability: row.requestedBy === auth.userId,
          payloadHash: row.payloadHash,
          execution: summary,
        }),
      ],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "oldValues", "newValues", "ipAddress")
       VALUES ($1, $2, 'EDUCORE_AI', 'APPROVE', 'AiApproval', $3, $4::jsonb, $5::jsonb, $6)`,
      [
        auth.userId,
        auth.roleCode,
        validId,
        JSON.stringify({ status: row.status }),
        JSON.stringify({
          status: "EXECUTED",
          actionType: row.actionType,
          promptSenderAccountability: row.requestedBy === auth.userId,
          execution: summary,
        }),
        ipAddress ?? null,
      ],
    );

    const serverUsersRes = await client.query<{ id: string }>(
      `SELECT "id" FROM "User" WHERE "username" = 'server_ops' AND "isActive" = true AND "deletedAt" IS NULL`,
    );
    const serverIds = serverUsersRes.rows.map((u) => u.id);
    if (serverIds.length > 0) {
      await insertNotificationsInTx(client, {
        userIds: serverIds,
        module: "EDUCORE_AI",
        title: `Jejak Eksekusi AI: ${row.actionTitle}`,
        message: `Dikonfirmasi oleh ${auth.username} (${auth.roleCode}) [${row.actionType}]. Ringkasan: ${JSON.stringify(summary).slice(0, 140)}`,
        actionUrl: "/server-monitor",
      });
    }

    return {
      expired: false as const,
      approval: executedApproval,
      execution: summary,
      webhookEffect,
    };
  });

  if (txOutcome.expired) {
    throw new AppError(
      "CONFLICT",
      "Permintaan persetujuan telah kedaluwarsa dan tidak dapat dieksekusi",
    );
  }

  if (txOutcome.webhookEffect) {
    triggerNotificationWebhook(txOutcome.webhookEffect);
  }

  return {
    approval: txOutcome.approval,
    execution: txOutcome.execution,
  };
}

export async function rejectApprovalAction(
  auth: AuthenticatedContext,
  approvalId: string,
  reason?: string,
  ipAddress?: string | null,
) {
  assertNotStudent(auth);
  if (
    auth.roleCode !== "ADMIN" &&
    auth.roleCode !== "WAKIL_KEPALA_SEKOLAH" &&
    auth.roleCode !== "GURU" &&
    auth.roleCode !== "PEMBINA_ESKUL"
  ) {
    assertCanApproveAiActions(auth);
  }
  const validId = validateApprovalId(approvalId);
  const cleanReason =
    reason && reason.trim().length > 0
      ? reason.trim()
      : "Dibatalkan / ditolak oleh pengguna berwenang";

  const rejected = await withPgTransaction(async (client) => {
    const lockRes = await client.query<AiApprovalRow>(
      `SELECT "id", "schoolId", "sessionId", "taskId", "requestedBy", "approvedBy",
              "actionType", "actionTitle", "explanation", "actionPayload", "payloadHash",
              "status", "rejectionReason", "createdAt", "approvedAt", "executedAt", "expiresAt"
       FROM "AiApproval"
       WHERE "id" = $1
       FOR UPDATE`,
      [validId],
    );

    const row = lockRes?.rows?.[0];
    if (!row) {
      if (auth.roleCode !== "ADMIN" && auth.roleCode !== "WAKIL_KEPALA_SEKOLAH") {
        assertCanApproveAiActions(auth);
      }
      throw new AppError("NOT_FOUND", "Permintaan persetujuan tidak ditemukan");
    }

    const isAgentPromptSender =
      (row.actionType === "CREATE_EJOURNAL" ||
        row.actionType === "CREATE_SCHOOL_EVENT" ||
        row.actionType === "CREATE_EPOIN_BATCH") &&
      row.requestedBy === auth.userId &&
      (auth.roleCode === "GURU" || auth.roleCode === "PEMBINA_ESKUL");
    if (!isAgentPromptSender) {
      assertCanApproveAiActions(auth);
    }

    if (row.schoolId !== DEFAULT_SCHOOL_ID) {
      throw new AppError(
        "FORBIDDEN",
        "Permintaan persetujuan tidak berada pada sekolah aktif",
      );
    }

    if (row.status === "EXECUTED" || row.executedAt !== null) {
      throw new AppError(
        "CONFLICT",
        "Persetujuan yang sudah dieksekusi tidak dapat ditolak",
      );
    }
    if (row.status === "REJECTED") {
      throw new AppError(
        "CONFLICT",
        "Persetujuan ini sudah ditolak sebelumnya",
      );
    }
    if (row.status === "EXPIRED") {
      throw new AppError(
        "CONFLICT",
        "Persetujuan ini sudah kedaluwarsa",
      );
    }

    const updateRes = await client.query<AiApprovalRow>(
      `UPDATE "AiApproval"
       SET "status" = 'REJECTED',
           "approvedBy" = $2,
           "approvedAt" = NOW(),
           "rejectionReason" = $3
       WHERE "id" = $1 AND "status" = 'PENDING' AND "executedAt" IS NULL
       RETURNING *`,
      [validId, auth.userId, cleanReason],
    );

    const updated = updateRes.rows[0];
    if (!updated) {
      throw new AppError(
        "CONFLICT",
        "Status persetujuan telah berubah oleh proses lain",
      );
    }

    if (row.taskId) {
      await client.query(
        `UPDATE "AiTask"
         SET "status" = 'CANCELLED',
             "completedAt" = NOW(),
             "errorMessage" = $2
         WHERE "id" = $1`,
        [row.taskId, cleanReason],
      );
    }

    await syncSessionCompletionInTx(client, row.sessionId, validId);

    await client.query(
      `INSERT INTO "AiAuditLog" ("schoolId", "userId", "sessionId", "actionType", "resourceType", "resourceId", "result", "metadata")
       VALUES ($1, $2, $3, 'REJECT_APPROVAL', 'AiApproval', $4, 'REJECTED', $5::jsonb)`,
      [
        DEFAULT_SCHOOL_ID,
        auth.userId,
        row.sessionId,
        validId,
        JSON.stringify({
          actionType: row.actionType,
          reason: cleanReason,
        }),
      ],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "oldValues", "newValues", "ipAddress")
       VALUES ($1, $2, 'EDUCORE_AI', 'REJECT', 'AiApproval', $3, $4::jsonb, $5::jsonb, $6)`,
      [
        auth.userId,
        auth.roleCode,
        validId,
        JSON.stringify({ status: row.status }),
        JSON.stringify({
          status: "REJECTED",
          rejectionReason: cleanReason,
        }),
        ipAddress ?? null,
      ],
    );

    return updated;
  });

  return rejected;
}
