import { AppError } from "@/lib/api-response";
import { supabaseAdmin } from "@/lib/db";
import {
  aiSessionIdSchema,
  type AiAuditListQuery,
  type AiSessionListQuery,
} from "@/lib/validators/ai";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import { getAiProvider } from "@/modules/ai/provider";

export interface AiSessionDetail {
  session: Record<string, unknown>;
  messages: Array<Record<string, unknown>>;
  tasks: Array<Record<string, unknown>>;
  toolLogs: Array<Record<string, unknown>>;
  approvals: Array<Record<string, unknown>>;
}

const DEFAULT_SCHOOL_ID = "default";

function assertNotStudent(auth: AuthenticatedContext): void {
  if (auth.roleCode === "SISWA") {
    throw new AppError("FORBIDDEN", "Siswa tidak memiliki akses ke EduCore AI");
  }
}

function validateSessionId(sessionId: string): string {
  const parsed = aiSessionIdSchema.safeParse(sessionId);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Format ID sesi tidak valid", [
      { field: "id", message: parsed.error.issues[0]?.message ?? "Invalid UUID" },
    ]);
  }
  return parsed.data;
}

async function recordAiAuditSafe(params: {
  userId: string;
  sessionId: string;
  actionType: string;
  resourceType: string;
  resourceId: string;
  result: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const { error } = await supabaseAdmin.from("AiAuditLog").insert({
    schoolId: DEFAULT_SCHOOL_ID,
    userId: params.userId,
    sessionId: params.sessionId,
    actionType: params.actionType,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    result: params.result,
    metadata: params.metadata ?? {},
  });
  if (error) {
    throw error;
  }
}

export async function listAiSessions(
  auth: AuthenticatedContext,
  query: AiSessionListQuery,
) {
  assertNotStudent(auth);

  const page = query.page;
  const limit = query.limit;
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  const canViewAll = auth.roleCode === "ADMIN" && query.scope === "all";

  let dbQuery = supabaseAdmin
    .from("AiSession")
    .select(
      "id, userId, schoolId, title, status, providerMode, hiddenFromUser, createdAt, updatedAt",
      { count: "exact" },
    )
    .eq("schoolId", DEFAULT_SCHOOL_ID)
    .order("updatedAt", { ascending: false })
    .order("createdAt", { ascending: false })
    .range(from, to);

  if (!canViewAll) {
    dbQuery = dbQuery.eq("userId", auth.userId).neq("hiddenFromUser", true);
  }
  if (query.status) {
    dbQuery = dbQuery.eq("status", query.status);
  }

  const { data, error, count } = await dbQuery;
  if (error) {
    throw error;
  }

  const total = count ?? (data?.length ?? 0);
  return {
    items: data ?? [],
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function createAiSession(
  auth: AuthenticatedContext,
  title?: string,
) {
  assertNotStudent(auth);

  const provider = getAiProvider();
  const cleanTitle = title?.trim();

  const { data: session, error } = await supabaseAdmin
    .from("AiSession")
    .insert({
      userId: auth.userId,
      schoolId: DEFAULT_SCHOOL_ID,
      title: cleanTitle && cleanTitle.length > 0 ? cleanTitle : "Sesi EduCore AI",
      status: "ACTIVE",
      providerMode: provider.providerMode,
    })
    .select(
      "id, userId, schoolId, title, status, providerMode, createdAt, updatedAt",
    )
    .single();

  if (error) {
    throw error;
  }

  await recordAiAuditSafe({
    userId: auth.userId,
    sessionId: session.id,
    actionType: "SESSION_CREATED",
    resourceType: "AiSession",
    resourceId: session.id,
    result: "SUCCESS",
    metadata: {
      providerMode: provider.providerMode,
      roleCode: auth.roleCode,
    },
  });

  return session;
}

export async function getAiSessionDetail(
  auth: AuthenticatedContext,
  sessionId: string,
) {
  assertNotStudent(auth);
  const validId = validateSessionId(sessionId);

  const { data: session, error } = await supabaseAdmin
    .from("AiSession")
    .select(
      "id, userId, schoolId, title, status, providerMode, createdAt, updatedAt",
    )
    .eq("id", validId)
    .eq("schoolId", DEFAULT_SCHOOL_ID)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (!session) {
    throw new AppError("NOT_FOUND", "Sesi EduCore AI tidak ditemukan");
  }

  if (session.userId !== auth.userId && auth.roleCode !== "ADMIN") {
    throw new AppError("FORBIDDEN", "Anda tidak memiliki akses ke sesi ini");
  }

  const [messagesRes, tasksRes, toolLogsRes, approvalsRes] = await Promise.all([
    supabaseAdmin
      .from("AiMessage")
      .select("id, sessionId, role, content, metadata, createdAt")
      .eq("sessionId", validId)
      .order("createdAt", { ascending: true }),
    supabaseAdmin
      .from("AiTask")
      .select(
        "id, sessionId, stepOrder, taskType, description, status, result, errorMessage, createdAt, completedAt",
      )
      .eq("sessionId", validId)
      .order("stepOrder", { ascending: true }),
    supabaseAdmin
      .from("AiToolLog")
      .select(
        "id, sessionId, taskId, toolName, inputParameters, outputSummary, status, executionDurationMs, createdAt",
      )
      .eq("sessionId", validId)
      .order("createdAt", { ascending: true }),
    supabaseAdmin
      .from("AiApproval")
      .select(
        "id, schoolId, sessionId, taskId, requestedBy, approvedBy, actionType, actionTitle, explanation, actionPayload, payloadHash, status, rejectionReason, createdAt, approvedAt, executedAt, expiresAt",
      )
      .eq("sessionId", validId)
      .eq("schoolId", DEFAULT_SCHOOL_ID)
      .order("createdAt", { ascending: true }),
  ]);

  if (messagesRes.error) throw messagesRes.error;
  if (tasksRes.error) throw tasksRes.error;
  if (toolLogsRes.error) throw toolLogsRes.error;
  if (approvalsRes.error) throw approvalsRes.error;

  return {
    session,
    messages: messagesRes.data ?? [],
    tasks: tasksRes.data ?? [],
    toolLogs: toolLogsRes.data ?? [],
    approvals: approvalsRes.data ?? [],
  };
}

export async function cancelOrDeleteAiSession(
  auth: AuthenticatedContext,
  sessionId: string,
) {
  assertNotStudent(auth);
  const validId = validateSessionId(sessionId);

  const { data: existing, error: fetchError } = await supabaseAdmin
    .from("AiSession")
    .select(
      "id, userId, schoolId, title, status, providerMode, createdAt, updatedAt",
    )
    .eq("id", validId)
    .eq("schoolId", DEFAULT_SCHOOL_ID)
    .maybeSingle();

  if (fetchError) {
    throw fetchError;
  }

  if (!existing) {
    throw new AppError("NOT_FOUND", "Sesi EduCore AI tidak ditemukan");
  }

  if (existing.userId !== auth.userId && auth.roleCode !== "ADMIN") {
    throw new AppError(
      "FORBIDDEN",
      "Anda tidak memiliki izin untuk membatalkan sesi ini",
    );
  }

  if (existing.status === "CANCELLED") {
    return existing;
  }

  const { data: updated, error: updateError } = await supabaseAdmin
    .from("AiSession")
    .update({ status: "CANCELLED" })
    .eq("id", validId)
    .eq("schoolId", DEFAULT_SCHOOL_ID)
    .select(
      "id, userId, schoolId, title, status, providerMode, createdAt, updatedAt",
    )
    .single();

  if (updateError) {
    throw updateError;
  }

  const { error: taskCancelError } = await supabaseAdmin
    .from("AiTask")
    .update({ status: "CANCELLED", completedAt: new Date().toISOString() })
    .eq("sessionId", validId)
    .in("status", ["PENDING", "RUNNING", "WAITING_APPROVAL"]);

  if (taskCancelError) {
    throw taskCancelError;
  }

  await recordAiAuditSafe({
    userId: auth.userId,
    sessionId: validId,
    actionType: "SESSION_CANCELLED",
    resourceType: "AiSession",
    resourceId: validId,
    result: "SUCCESS",
    metadata: {
      previousStatus: existing.status,
      roleCode: auth.roleCode,
    },
  });

  return updated;
}

export async function setAiSessionHiddenForUser(
  auth: AuthenticatedContext,
  sessionId: string,
  hiddenFromUser: boolean,
) {
  assertNotStudent(auth);
  const validId = validateSessionId(sessionId);

  const { data: existing, error: fetchError } = await supabaseAdmin
    .from("AiSession")
    .select(
      "id, userId, schoolId, title, status, providerMode, hiddenFromUser, createdAt, updatedAt",
    )
    .eq("id", validId)
    .eq("schoolId", DEFAULT_SCHOOL_ID)
    .maybeSingle();

  if (fetchError) {
    throw fetchError;
  }
  if (!existing) {
    throw new AppError("NOT_FOUND", "Sesi EduCore AI tidak ditemukan");
  }
  if (existing.userId !== auth.userId && auth.roleCode !== "ADMIN") {
    throw new AppError(
      "FORBIDDEN",
      "Anda tidak memiliki izin untuk mengubah tampilan sesi ini",
    );
  }

  const { data: updated, error: updateError } = await supabaseAdmin
    .from("AiSession")
    .update({ hiddenFromUser })
    .eq("id", validId)
    .eq("schoolId", DEFAULT_SCHOOL_ID)
    .select(
      "id, userId, schoolId, title, status, providerMode, hiddenFromUser, createdAt, updatedAt",
    )
    .single();

  if (updateError) {
    throw updateError;
  }

  await recordAiAuditSafe({
    userId: auth.userId,
    sessionId: validId,
    actionType: hiddenFromUser
      ? "SESSION_HIDDEN_BY_USER"
      : "SESSION_RESTORED_BY_USER",
    resourceType: "AiSession",
    resourceId: validId,
    result: "SUCCESS",
    metadata: {
      hiddenFromUser,
      roleCode: auth.roleCode,
    },
  });

  return updated;
}

export async function setManyAiSessionsHiddenForUser(
  auth: AuthenticatedContext,
  sessionIds: string[],
  hiddenFromUser: boolean,
) {
  assertNotStudent(auth);
  const validIds = sessionIds
    .map((id) => aiSessionIdSchema.safeParse(id))
    .filter((r) => r.success)
    .map((r) => r.data);

  if (validIds.length === 0) {
    return { updatedCount: 0, ids: [] as string[] };
  }

  let query = supabaseAdmin
    .from("AiSession")
    .update({ hiddenFromUser })
    .eq("schoolId", DEFAULT_SCHOOL_ID)
    .in("id", validIds);

  if (auth.roleCode !== "ADMIN") {
    query = query.eq("userId", auth.userId);
  }

  const { data, error } = await query.select("id");
  if (error) {
    throw error;
  }

  const updatedIds = (data ?? []).map((r: { id: string }) => String(r.id));
  if (updatedIds.length > 0) {
    await recordAiAuditSafe({
      userId: auth.userId,
      sessionId: updatedIds[0]!,
      actionType: hiddenFromUser
        ? "SESSIONS_BULK_HIDDEN_BY_USER"
        : "SESSIONS_BULK_RESTORED_BY_USER",
      resourceType: "AiSession",
      resourceId: updatedIds[0]!,
      result: "SUCCESS",
      metadata: {
        hiddenFromUser,
        count: updatedIds.length,
        updatedIds,
        roleCode: auth.roleCode,
      },
    });
  }

  return { updatedCount: updatedIds.length, ids: updatedIds };
}

function unwrapRelation<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value ?? null;
}

async function resolveAuditUserNames(
  userIds: string[],
): Promise<Map<string, { displayName: string; roleCode: string | null }>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  const map = new Map<string, { displayName: string; roleCode: string | null }>();
  if (uniqueIds.length === 0) {
    return map;
  }

  const { data, error } = await supabaseAdmin
    .from("User")
    .select("id, username, roleCode, teacherStaff:TeacherStaff(fullName)")
    .in("id", uniqueIds);

  if (error || !data) {
    return map;
  }

  for (const row of data as Array<{
    id: string;
    username: string;
    roleCode?: string | null;
    teacherStaff?: { fullName?: string } | Array<{ fullName?: string }> | null;
  }>) {
    const teacher = unwrapRelation(row.teacherStaff);
    map.set(String(row.id), {
      displayName: teacher?.fullName?.trim() || String(row.username),
      roleCode: row.roleCode ?? null,
    });
  }

  return map;
}

export async function getAiOverview(auth: AuthenticatedContext) {
  assertNotStudent(auth);

  const provider = getAiProvider();
  const isPrivileged =
    auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH";

  // Riwayat chat pribadi selalu terisolasi per akun (termasuk ADMIN di /ai);
  // audit lintas akun tersedia terpusat di Dashboard Server Ops (/server-monitor).
  const sessionsQuery = supabaseAdmin
    .from("AiSession")
    .select(
      "id, userId, schoolId, title, status, providerMode, hiddenFromUser, createdAt, updatedAt",
      { count: "exact" },
    )
    .eq("schoolId", DEFAULT_SCHOOL_ID)
    .eq("userId", auth.userId)
    .order("updatedAt", { ascending: false })
    .order("createdAt", { ascending: false })
    .limit(50);

  let pendingQuery = supabaseAdmin
    .from("AiApproval")
    .select("id", { count: "exact", head: true })
    .eq("schoolId", DEFAULT_SCHOOL_ID)
    .eq("status", "PENDING");
  if (!isPrivileged) {
    pendingQuery = pendingQuery.eq("requestedBy", auth.userId);
  }

  let executedQuery = supabaseAdmin
    .from("AiApproval")
    .select("id", { count: "exact", head: true })
    .eq("schoolId", DEFAULT_SCHOOL_ID)
    .eq("status", "EXECUTED");
  if (!isPrivileged) {
    executedQuery = executedQuery.eq("requestedBy", auth.userId);
  }

  let toolLogsQuery = supabaseAdmin
    .from("AiToolLog")
    .select("id, status, session:AiSession!inner(schoolId, userId)")
    .eq("session.schoolId", DEFAULT_SCHOOL_ID);
  if (!isPrivileged) {
    toolLogsQuery = toolLogsQuery.eq("session.userId", auth.userId);
  }

  const [sessionsRes, pendingRes, executedRes, toolLogsRes] = await Promise.all([
    sessionsQuery,
    pendingQuery,
    executedQuery,
    toolLogsQuery,
  ]);

  if (sessionsRes.error) throw sessionsRes.error;
  if (pendingRes.error) throw pendingRes.error;
  if (executedRes.error) throw executedRes.error;
  if (toolLogsRes.error) throw toolLogsRes.error;

  const ownSessions = (sessionsRes.data ?? []) as Array<{
    id: string;
    userId: string;
    schoolId: string;
    title: string;
    status: string;
    providerMode: string;
    hiddenFromUser?: boolean;
    createdAt: string;
    updatedAt: string;
  }>;
  const ownSessionIds = ownSessions.map((s) => s.id);

  let ownMessages: Array<{ role: string }> = [];
  let ownToolRows: Array<{ status: string }> = [];
  let ownPendingApprovals = 0;
  let ownExecutedApprovals = 0;

  if (ownSessionIds.length > 0) {
    const [ownMsgsRes, ownToolsRes, ownPendRes, ownExecRes] = await Promise.all([
      supabaseAdmin
        .from("AiMessage")
        .select("role")
        .in("sessionId", ownSessionIds),
      supabaseAdmin
        .from("AiToolLog")
        .select("id, status")
        .in("sessionId", ownSessionIds),
      supabaseAdmin
        .from("AiApproval")
        .select("id", { count: "exact", head: true })
        .eq("schoolId", DEFAULT_SCHOOL_ID)
        .eq("requestedBy", auth.userId)
        .eq("status", "PENDING"),
      supabaseAdmin
        .from("AiApproval")
        .select("id", { count: "exact", head: true })
        .eq("schoolId", DEFAULT_SCHOOL_ID)
        .eq("requestedBy", auth.userId)
        .eq("status", "EXECUTED"),
    ]);
    if (!ownMsgsRes.error && Array.isArray(ownMsgsRes.data)) {
      ownMessages = ownMsgsRes.data as Array<{ role: string }>;
    }
    if (!ownToolsRes.error && Array.isArray(ownToolsRes.data)) {
      ownToolRows = ownToolsRes.data as Array<{ status: string }>;
    }
    if (!ownPendRes.error) {
      ownPendingApprovals = ownPendRes.count ?? 0;
    }
    if (!ownExecRes.error) {
      ownExecutedApprovals = ownExecRes.count ?? 0;
    }
  }

  const ownToolTotal = ownToolRows.length;
  const ownToolSuccess = ownToolRows.filter((r) => r.status === "SUCCESS").length;
  const ownToolSuccessRate =
    ownToolTotal === 0
      ? 0
      : Math.round((ownToolSuccess / ownToolTotal) * 1000) / 10;

  const toolRows = (toolLogsRes.data ?? []) as Array<{ status: string }>;
  const totalToolRuns = toolRows.length;
  const successfulToolRuns = toolRows.filter(
    (r) => r.status === "SUCCESS",
  ).length;
  const toolSuccessRate =
    totalToolRuns === 0
      ? 0
      : Math.round((successfulToolRuns / totalToolRuns) * 1000) / 10;

  return {
    activeProviderMode: provider.providerMode,
    modelName:
      provider.providerMode === "gemini" ? "educore-ai-v1" : "educore-ai-local",
    recentSessions: ownSessions
      .filter((s) => s.hiddenFromUser !== true)
      .slice(0, 5),
    pendingApprovalsCount: pendingRes.count ?? 0,
    executedActionsCount: executedRes.count ?? 0,
    totalToolRuns,
    successfulToolRuns,
    toolSuccessRate,
    ownUsage: {
      userId: auth.userId,
      roleCode: auth.roleCode,
      totalSessions: sessionsRes.count ?? ownSessions.length,
      totalUserPrompts: ownMessages.filter((m) => m.role === "USER").length,
      totalAssistantReplies: ownMessages.filter((m) => m.role === "ASSISTANT").length,
      totalToolRuns: ownToolTotal,
      successfulToolRuns: ownToolSuccess,
      toolSuccessRate: ownToolSuccessRate,
      pendingApprovalsCount: ownPendingApprovals,
      executedActionsCount: ownExecutedApprovals,
    },
  };
}

export async function listAiAuditLogs(
  auth: AuthenticatedContext,
  query: AiAuditListQuery,
) {
  assertNotStudent(auth);

  const page = query.page;
  const limit = query.limit;
  const from = (page - 1) * limit;
  const to = from + limit - 1;

  const canViewSchoolWide =
    query.scope !== "own" &&
    (auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH");

  let dbQuery = supabaseAdmin
    .from("AiAuditLog")
    .select(
      "id, schoolId, userId, sessionId, actionType, resourceType, resourceId, result, metadata, createdAt",
      { count: "exact" },
    )
    .eq("schoolId", DEFAULT_SCHOOL_ID)
    .order("createdAt", { ascending: false })
    .range(from, to);

  if (!canViewSchoolWide) {
    dbQuery = dbQuery.eq("userId", auth.userId);
  }
  if (query.actionType) {
    dbQuery = dbQuery.eq("actionType", query.actionType);
  }
  if (query.sessionId) {
    dbQuery = dbQuery.eq("sessionId", query.sessionId);
  }

  const { data, error, count } = await dbQuery;
  if (error) {
    throw error;
  }

  const rows = (data ?? []) as Array<{
    id: string;
    schoolId: string;
    userId: string | null;
    sessionId: string | null;
    actionType: string;
    resourceType: string;
    resourceId: string;
    result: string;
    metadata: Record<string, unknown>;
    createdAt: string;
  }>;

  const userMap = await resolveAuditUserNames(
    rows.map((r) => r.userId).filter((id): id is string => Boolean(id)),
  );

  const items = rows.map((row) => {
    const userMeta = row.userId ? userMap.get(row.userId) : undefined;
    return {
      ...row,
      userDisplayName: userMeta?.displayName ?? null,
      userRoleCode: userMeta?.roleCode ?? null,
    };
  });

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
