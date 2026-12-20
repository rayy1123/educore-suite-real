import { AppError } from "@/lib/api-response";
import { supabaseAdmin } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { toJakartaIsoDate } from "@/lib/utils";
import { computeBiometricSimilarity } from "@/lib/biometric/face-descriptor";
import { getGeminiQuotaSnapshot } from "@/modules/ai/orchestrator.service";
import { isGeminiQuotaFailure } from "@/modules/ai/provider";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";

const DEFAULT_SCHOOL_ID = "default";

export function assertServerMonitorAccess(auth: AuthenticatedContext): void {
  if (auth.roleCode !== "ADMIN") {
    throw new AppError(
      "FORBIDDEN",
      "Dashboard Akun Server & Audit Harian hanya dapat diakses oleh ADMIN atau akun server_ops.",
    );
  }
}

export interface FlowProbeItem {
  key: string;
  title: string;
  status: "PASS" | "WARN" | "FAIL";
  latencyMs: number;
  summary: string;
  details: Record<string, unknown>;
}

async function runSingleProbe(
  key: string,
  title: string,
  fn: () => Promise<{ status?: "PASS" | "WARN" | "FAIL"; summary: string; details: Record<string, unknown> }>,
): Promise<FlowProbeItem> {
  const startedAt = Date.now();
  try {
    const res = await fn();
    return {
      key,
      title,
      status: res.status ?? "PASS",
      latencyMs: Math.max(1, Date.now() - startedAt),
      summary: res.summary,
      details: res.details,
    };
  } catch (err) {
    return {
      key,
      title,
      status: "FAIL",
      latencyMs: Math.max(1, Date.now() - startedAt),
      summary: err instanceof Error ? err.message : "Probe gagal dijalankan",
      details: {},
    };
  }
}

async function countTableRows(table: string): Promise<number> {
  const res = await supabaseAdmin
    .from(table)
    .select("*", { count: "exact", head: true });
  if (res.error) throw res.error;
  return res.count ?? 0;
}

export async function getServerMonitorOverview(auth: AuthenticatedContext) {
  assertServerMonitorAccess(auth);

  const pingStarted = Date.now();
  const profileRes = await supabaseAdmin
    .from("SchoolSetting")
    .select("id, schoolName, attendanceDeadlineTime, aiAgentModeEnabled, aiAgentAllowedRoles")
    .eq("id", DEFAULT_SCHOOL_ID)
    .maybeSingle();
  const dbLatencyMs = Math.max(1, Date.now() - pingStarted);

  const todayIso = toJakartaIsoDate(new Date());
  const todayStartWib = `${todayIso}T00:00:00+07:00`;

  const [
    geminiQuota,
    serverAccountRes,
    auditLogsRes,
    aiAuditLogsRes,
    failedToolLogsRes,
    allToolLogsTodayRes,
    serverNotificationsRes,
    classCount,
    officerCount,
    faceProfileCount,
    permitCount,
    materialCount,
    eraporTemplateCount,
    homeroomEventCount,
    examCount,
    ulanganHarianCount,
    aiSessionsAllRes,
    aiMessagesAllRes,
    aiToolLogsAllRes,
    aiApprovalsAllRes,
    staffUsersRes,
  ] = await Promise.all([
    getGeminiQuotaSnapshot(),
    supabaseAdmin
      .from("User")
      .select("id, username, email, roleCode, isActive, lastLoginAt, createdAt")
      .eq("username", "server_ops")
      .is("deletedAt", null)
      .maybeSingle(),
    supabaseAdmin
      .from("AuditLog")
      .select("id, actorUserId, actorRole, module, action, entityType, entityId, newValues, ipAddress, createdAt")
      .order("createdAt", { ascending: false })
      .limit(50),
    supabaseAdmin
      .from("AiAuditLog")
      .select("id, userId, sessionId, actionType, resourceType, result, metadata, createdAt")
      .order("createdAt", { ascending: false })
      .limit(80),
    supabaseAdmin
      .from("AiToolLog")
      .select("id, sessionId, toolName, status, outputSummary, executionDurationMs, createdAt")
      .in("status", ["FAILED", "TIMEOUT"])
      .order("createdAt", { ascending: false })
      .limit(25),
    supabaseAdmin
      .from("AiToolLog")
      .select("id, status, createdAt")
      .gte("createdAt", todayStartWib),
    supabaseAdmin
      .from("Notification")
      .select("id, userId, module, title, message, isRead, actionUrl, createdAt")
      .eq("module", "EDUCORE_AI")
      .order("createdAt", { ascending: false })
      .limit(30),
    countTableRows("ClassRoom"),
    countTableRows("ClassOfficer"),
    countTableRows("StudentFaceProfile"),
    countTableRows("AttendancePermitRequest"),
    countTableRows("MonthlyLearningMaterial"),
    countTableRows("EraporTemplate"),
    countTableRows("HomeroomAssignmentEvent"),
    countTableRows("Exam"),
    supabaseAdmin
      .from("Exam")
      .select("id", { count: "exact", head: true })
      .eq("examType", "ULANGAN_HARIAN")
      .is("deletedAt", null),
    supabaseAdmin
      .from("AiSession")
      .select("id, userId, title, status, providerMode, hiddenFromUser, createdAt, updatedAt")
      .eq("schoolId", DEFAULT_SCHOOL_ID)
      .order("updatedAt", { ascending: false })
      .limit(200),
    supabaseAdmin
      .from("AiMessage")
      .select("id, sessionId, role, content, createdAt")
      .order("createdAt", { ascending: false })
      .limit(1200),
    supabaseAdmin
      .from("AiToolLog")
      .select("id, sessionId, toolName, status, executionDurationMs, createdAt")
      .order("createdAt", { ascending: false })
      .limit(1000),
    supabaseAdmin
      .from("AiApproval")
      .select("id, sessionId, requestedBy, actionType, status, createdAt, executedAt")
      .eq("schoolId", DEFAULT_SCHOOL_ID)
      .order("createdAt", { ascending: false })
      .limit(500),
    supabaseAdmin
      .from("User")
      .select("id, username, roleCode, teacherStaff:TeacherStaff(fullName)")
      .neq("roleCode", "SISWA")
      .is("deletedAt", null),
  ]);

  const auditLogs = auditLogsRes.data ?? [];
  const aiAuditLogs = aiAuditLogsRes.data ?? [];
  const failedToolLogs = failedToolLogsRes.data ?? [];
  const toolLogsToday = allToolLogsTodayRes.data ?? [];

  const todayAuditCount = auditLogs.filter(
    (r) => String(r.createdAt ?? "") >= todayIso,
  ).length;
  const securityAlertsCount = aiAuditLogs.filter(
    (r) => r.actionType === "SECURITY_ALERT",
  ).length;
  const quotaAlertsCount = aiAuditLogs.filter(
    (r) =>
      r.actionType === "GEMINI_QUOTA_EXHAUSTED" ||
      r.actionType === "GEMINI_QUOTA_WARNING",
  ).length;
  const fallbackEventsCount = aiAuditLogs.filter(
    (r) => r.actionType === "PROVIDER_FALLBACK",
  ).length;
  const riskyQueries = aiAuditLogs
    .filter(
      (r) =>
        r.actionType === "RISKY_QUERY" ||
        r.actionType === "SECURITY_ALERT" ||
        r.actionType === "PROMPT_INJECTION_DETECTED",
    )
    .map((r) => {
      const meta = (r.metadata ?? {}) as Record<string, unknown>;
      return {
        id: String(r.id),
        userId: String(r.userId ?? ""),
        sessionId: (r.sessionId as string | null) ?? null,
        actionType: String(r.actionType),
        riskLevel:
          r.actionType === "SECURITY_ALERT" ||
          r.actionType === "PROMPT_INJECTION_DETECTED"
            ? "HIGH"
            : String(r.result ?? "LOW"),
        actorUsername: String(meta.actorUsername ?? "-"),
        actorRole: String(meta.actorRole ?? "-"),
        riskCategory: String(
          meta.riskCategory ??
            (Array.isArray(meta.matchedPatterns)
              ? meta.matchedPatterns.join(", ")
              : r.actionType),
        ),
        riskReason: String(meta.riskReason ?? ""),
        promptPreview: String(meta.promptPreview ?? "-"),
        createdAt: String(r.createdAt ?? ""),
      };
    });

  const toolRunsTodayTotal = toolLogsToday.length;
  const toolRunsTodayFailed = toolLogsToday.filter(
    (r) => r.status === "FAILED" || r.status === "TIMEOUT",
  ).length;

  const env = getEnv();
  const hasGeminiKey = Boolean(env.GEMINI_API_KEY?.trim());
  const configuredModel = hasGeminiKey ? "educore-ai-v1" : "educore-ai-local";

  // Build AI Governance: per-account usage, per-dashboard role accumulation & periodic chat audit
  const toArray = <T,>(val: unknown): T[] =>
    Array.isArray(val) ? (val as T[]) : val ? [val as T] : [];

  const userLookup = new Map<
    string,
    { username: string; displayName: string; roleCode: string }
  >();
  for (const u of toArray<{
    id: string;
    username: string;
    roleCode: string;
    teacherStaff?: { fullName?: string } | Array<{ fullName?: string }> | null;
  }>(staffUsersRes.data)) {
    const ts = Array.isArray(u.teacherStaff) ? u.teacherStaff[0] : u.teacherStaff;
    if (u.id) {
      userLookup.set(String(u.id), {
        username: String(u.username ?? "-"),
        displayName: ts?.fullName?.trim() || String(u.username ?? "-"),
        roleCode: String(u.roleCode ?? "-"),
      });
    }
  }

  const allAiSessions = toArray<{
    id: string;
    userId: string;
    title: string;
    status: string;
    providerMode: string;
    hiddenFromUser?: boolean;
    createdAt: string;
    updatedAt: string;
  }>(aiSessionsAllRes.data).filter((s) => Boolean(s?.id && s?.userId));
  const sessionOwnerMap = new Map<string, string>();
  for (const s of allAiSessions) {
    sessionOwnerMap.set(String(s.id), String(s.userId));
  }

  const msgBySession = new Map<
    string,
    { count: number; userPrompts: number; replies: number; lastPrompt: string | null }
  >();
  for (const m of toArray<{
    sessionId: string;
    role: string;
    content: string;
  }>(aiMessagesAllRes.data)) {
    if (!m?.sessionId) continue;
    const sid = String(m.sessionId);
    const entry = msgBySession.get(sid) ?? {
      count: 0,
      userPrompts: 0,
      replies: 0,
      lastPrompt: null,
    };
    entry.count += 1;
    if (m.role === "USER") {
      entry.userPrompts += 1;
      if (!entry.lastPrompt) {
        entry.lastPrompt = String(m.content ?? "").slice(0, 140);
      }
    } else if (m.role === "ASSISTANT") {
      entry.replies += 1;
    }
    msgBySession.set(sid, entry);
  }

  const toolBySession = new Map<string, { total: number; success: number }>();
  for (const t of toArray<{
    sessionId: string;
    status: string;
  }>(aiToolLogsAllRes.data)) {
    if (!t?.sessionId) continue;
    const sid = String(t.sessionId);
    const entry = toolBySession.get(sid) ?? { total: 0, success: 0 };
    entry.total += 1;
    if (t.status === "SUCCESS") entry.success += 1;
    toolBySession.set(sid, entry);
  }

  type AccountUsageRow = {
    userId: string;
    username: string;
    displayName: string;
    roleCode: string;
    sessionsCount: number;
    userPromptsCount: number;
    assistantRepliesCount: number;
    toolRunsCount: number;
    successfulToolRunsCount: number;
    approvalsRequestedCount: number;
    executedApprovalsCount: number;
    lastActiveAt: string | null;
  };
  const accountUsageMap = new Map<string, AccountUsageRow>();
  const ensureAccountRow = (uid: string): AccountUsageRow => {
    const existing = accountUsageMap.get(uid);
    if (existing) return existing;
    const meta = userLookup.get(uid) ?? {
      username: uid.slice(0, 8),
      displayName: uid.slice(0, 8),
      roleCode: "UNKNOWN",
    };
    const row: AccountUsageRow = {
      userId: uid,
      username: meta.username,
      displayName: meta.displayName,
      roleCode: meta.roleCode,
      sessionsCount: 0,
      userPromptsCount: 0,
      assistantRepliesCount: 0,
      toolRunsCount: 0,
      successfulToolRunsCount: 0,
      approvalsRequestedCount: 0,
      executedApprovalsCount: 0,
      lastActiveAt: null,
    };
    accountUsageMap.set(uid, row);
    return row;
  };

  for (const s of allAiSessions) {
    const row = ensureAccountRow(String(s.userId));
    row.sessionsCount += 1;
    const mStat = msgBySession.get(s.id);
    if (mStat) {
      row.userPromptsCount += mStat.userPrompts;
      row.assistantRepliesCount += mStat.replies;
    }
    const tStat = toolBySession.get(s.id);
    if (tStat) {
      row.toolRunsCount += tStat.total;
      row.successfulToolRunsCount += tStat.success;
    }
    if (!row.lastActiveAt || s.updatedAt > row.lastActiveAt) {
      row.lastActiveAt = s.updatedAt;
    }
  }

  for (const a of toArray<{
    requestedBy: string;
    status: string;
  }>(aiApprovalsAllRes.data)) {
    if (!a?.requestedBy) continue;
    const row = ensureAccountRow(String(a.requestedBy));
    row.approvalsRequestedCount += 1;
    if (a.status === "EXECUTED") {
      row.executedApprovalsCount += 1;
    }
  }

  const accountUsageSummary = Array.from(accountUsageMap.values()).sort(
    (a, b) =>
      b.userPromptsCount - a.userPromptsCount ||
      b.sessionsCount - a.sessionsCount,
  );

  const dashboardRoleMap = new Map<
    string,
    {
      roleCode: string;
      activeUsersCount: number;
      sessionsCount: number;
      userPromptsCount: number;
      toolRunsCount: number;
      executedApprovalsCount: number;
    }
  >();
  for (const acc of accountUsageSummary) {
    const d = dashboardRoleMap.get(acc.roleCode) ?? {
      roleCode: acc.roleCode,
      activeUsersCount: 0,
      sessionsCount: 0,
      userPromptsCount: 0,
      toolRunsCount: 0,
      executedApprovalsCount: 0,
    };
    d.activeUsersCount += 1;
    d.sessionsCount += acc.sessionsCount;
    d.userPromptsCount += acc.userPromptsCount;
    d.toolRunsCount += acc.toolRunsCount;
    d.executedApprovalsCount += acc.executedApprovalsCount;
    dashboardRoleMap.set(acc.roleCode, d);
  }
  const dashboardAccumulation = Array.from(dashboardRoleMap.values()).sort(
    (a, b) => b.userPromptsCount - a.userPromptsCount,
  );

  const recentSessionsAudit = allAiSessions.slice(0, 60).map((s) => {
    const meta = userLookup.get(String(s.userId));
    const mStat = msgBySession.get(s.id);
    const tStat = toolBySession.get(s.id);
    return {
      sessionId: s.id,
      userId: s.userId,
      username: meta?.username ?? s.userId.slice(0, 8),
      displayName: meta?.displayName ?? meta?.username ?? "-",
      roleCode: meta?.roleCode ?? "-",
      title: s.title,
      status: s.status,
      providerMode: s.providerMode,
      hiddenFromUser: Boolean(s.hiddenFromUser),
      messageCount: mStat?.count ?? 0,
      userPromptsCount: mStat?.userPrompts ?? 0,
      toolRunsCount: tStat?.total ?? 0,
      lastPromptPreview: mStat?.lastPrompt ?? null,
      updatedAt: s.updatedAt,
    };
  });

  return {
    serverStatus: {
      healthy: !profileRes.error,
      dbLatencyMs,
      environment: process.env.VERCEL_ENV || process.env.NODE_ENV || "development",
      schoolName: profileRes.data?.schoolName ?? "SMK Nusantara Jakarta",
      attendanceWindow: {
        startTime: "06:30",
        deadlineTime: profileRes.data?.attendanceDeadlineTime ?? "07:15",
      },
      checkedAt: new Date().toISOString(),
    },
    agentMode: {
      enabled: Boolean(profileRes.data?.aiAgentModeEnabled),
      allowedRoles: Array.isArray(profileRes.data?.aiAgentAllowedRoles)
        ? (profileRes.data?.aiAgentAllowedRoles as string[])
        : ["GURU", "WAKIL_KEPALA_SEKOLAH", "ADMIN"],
    },
    serverAccount: serverAccountRes.data
      ? {
          exists: true,
          ...serverAccountRes.data,
        }
      : {
          exists: false,
          username: "server_ops",
          email: "server-ops@educore.sch.id",
        },
    gemini: {
      configured: hasGeminiKey,
      modelName: configuredModel,
      ...geminiQuota,
      recentQuotaEvents: quotaAlertsCount,
      recentFallbackEvents: fallbackEventsCount,
      securityAlertsCount,
    },
    dailySummary: {
      dateWib: todayIso,
      auditLogsTotalRecent: auditLogs.length,
      auditLogsToday: todayAuditCount,
      toolRunsTodayTotal,
      toolRunsTodayFailed,
      failedToolsRecentCount: failedToolLogs.length,
      riskyQueriesCount: riskyQueries.length,
    },
    riskyQueries,
    workflowCoverage: {
      classes: classCount,
      classOfficers: officerCount,
      faceProfiles: faceProfileCount,
      permits: permitCount,
      monthlyMaterials: materialCount,
      eraporTemplates: eraporTemplateCount,
      homeroomEvents: homeroomEventCount,
      exams: examCount,
      ulanganHarian: ulanganHarianCount.count ?? 0,
    },
    logs: {
      auditLogs,
      aiAuditLogs,
      failedToolLogs,
    },
    serverNotifications: serverNotificationsRes.data ?? [],
    aiGovernance: {
      dashboardAccumulation,
      accountUsageSummary,
      recentSessionsAudit,
    },
  };
}

export async function getServerMonitorAiSessionDetail(
  auth: AuthenticatedContext,
  sessionId: string,
) {
  assertServerMonitorAccess(auth);
  const { data: session, error: sessErr } = await supabaseAdmin
    .from("AiSession")
    .select("id, userId, schoolId, title, status, providerMode, createdAt, updatedAt")
    .eq("id", sessionId)
    .maybeSingle();

  if (sessErr) throw sessErr;
  if (!session) {
    throw new AppError("NOT_FOUND", "Sesi EduCore AI tidak ditemukan");
  }

  const [userRes, messagesRes, toolLogsRes, approvalsRes] = await Promise.all([
    supabaseAdmin
      .from("User")
      .select("id, username, roleCode, teacherStaff:TeacherStaff(fullName)")
      .eq("id", session.userId)
      .maybeSingle(),
    supabaseAdmin
      .from("AiMessage")
      .select("id, role, content, createdAt")
      .eq("sessionId", sessionId)
      .order("createdAt", { ascending: true }),
    supabaseAdmin
      .from("AiToolLog")
      .select("id, toolName, status, executionDurationMs, createdAt")
      .eq("sessionId", sessionId)
      .order("createdAt", { ascending: true }),
    supabaseAdmin
      .from("AiApproval")
      .select("id, actionType, actionTitle, status, createdAt, executedAt")
      .eq("sessionId", sessionId)
      .order("createdAt", { ascending: true }),
  ]);

  if (messagesRes.error) throw messagesRes.error;
  if (toolLogsRes.error) throw toolLogsRes.error;
  if (approvalsRes.error) throw approvalsRes.error;

  const u = userRes.data as {
    id: string;
    username: string;
    roleCode: string;
    teacherStaff?: { fullName?: string } | Array<{ fullName?: string }> | null;
  } | null;
  const ts = u ? (Array.isArray(u.teacherStaff) ? u.teacherStaff[0] : u.teacherStaff) : null;

  return {
    session,
    owner: {
      userId: session.userId,
      username: u?.username ?? "-",
      displayName: ts?.fullName?.trim() || u?.username || "-",
      roleCode: u?.roleCode ?? "-",
    },
    messages: messagesRes.data ?? [],
    toolLogs: toolLogsRes.data ?? [],
    approvals: approvalsRes.data ?? [],
  };
}

export async function runLiveSystemProbes(
  auth: AuthenticatedContext,
  options?: { checkGeminiLive?: boolean; ipAddress?: string | null },
) {
  assertServerMonitorAccess(auth);

  const probes: FlowProbeItem[] = await Promise.all([
    runSingleProbe(
      "db_core",
      "Database & Core School Telemetry",
      async () => {
        const [users, students, teachers] = await Promise.all([
          countTableRows("User"),
          countTableRows("Student"),
          countTableRows("TeacherStaff"),
        ]);
        return {
          status: users > 0 && students > 0 ? "PASS" : "WARN",
          summary: `Koneksi PostgreSQL aktif: ${users} akun, ${students} siswa, ${teachers} guru/staf.`,
          details: { users, students, teachers },
        };
      },
    ),
    runSingleProbe(
      "kasus_1_class",
      "Kasus 1: Manajemen Kelas & Pengurus Kelas",
      async () => {
        const [classes, officers, schedules] = await Promise.all([
          countTableRows("ClassRoom"),
          countTableRows("ClassOfficer"),
          countTableRows("TeachingSchedule"),
        ]);
        return {
          status: classes > 0 ? "PASS" : "WARN",
          summary: `Terhubung: ${classes} kelas, ${officers} pengurus kelas, ${schedules} slot jadwal mengajar.`,
          details: { classes, officers, schedules },
        };
      },
    ),
    runSingleProbe(
      "kasus_2_vermuk",
      "Kasus 2: Anti-Joki Vermuk & Geofence Radius",
      async () => {
        const [profileRes, faceProfiles] = await Promise.all([
          supabaseAdmin
            .from("SchoolSetting")
            .select("requireFaceVerification, requireGeofence, attendanceRadiusMeters")
            .eq("id", DEFAULT_SCHOOL_ID)
            .maybeSingle(),
          countTableRows("StudentFaceProfile"),
        ]);
        if (profileRes.error) throw profileRes.error;
        const sanitySimilarity = computeBiometricSimilarity([0.2, 0.2, 0.2], [0.2, 0.2, 0.2]);
        const sanityOk = sanitySimilarity !== null && sanitySimilarity >= 99;
        return {
          status: sanityOk ? "PASS" : "FAIL",
          summary: `Biometrik siap (${faceProfiles} profil wajah), radius GPS ${profileRes.data?.attendanceRadiusMeters ?? 250}m.`,
          details: {
            faceProfiles,
            requireFaceVerification: profileRes.data?.requireFaceVerification ?? true,
            requireGeofence: profileRes.data?.requireGeofence ?? true,
            descriptorSanityMatched: sanityOk,
            descriptorSanitySimilarity: sanitySimilarity,
          },
        };
      },
    ),
    runSingleProbe(
      "kasus_3_permit",
      "Kasus 3: Batas Absen & Surat Izin Berjenjang",
      async () => {
        const [permits, pendingRes] = await Promise.all([
          countTableRows("AttendancePermitRequest"),
          supabaseAdmin
            .from("AttendancePermitRequest")
            .select("id", { count: "exact", head: true })
            .in("status", ["SUBMITTED_TO_PIKET", "FORWARDED_TO_WALAS"]),
        ]);
        return {
          status: "PASS",
          summary: `Pipeline perizinan aktif: ${permits} total pengajuan (${pendingRes.count ?? 0} menunggu proses Piket/Walas).`,
          details: { totalPermits: permits, pendingQueue: pendingRes.count ?? 0 },
        };
      },
    ),
    runSingleProbe(
      "kasus_4_erapor",
      "Kasus 4: E-Rapor, Materi Bulanan, Stempel & Tanda Tangan",
      async () => {
        const [materials, notes, templates, signatures, homeroomEvents] =
          await Promise.all([
            countTableRows("MonthlyLearningMaterial"),
            countTableRows("SubjectReportNote"),
            countTableRows("EraporTemplate"),
            countTableRows("OfficialSignatureAsset"),
            countTableRows("HomeroomAssignmentEvent"),
          ]);
        return {
          status: "PASS",
          summary: `${materials} materi bulanan, ${notes} catatan mapel, ${templates} template rapor, ${signatures} aset TTD/stempel, ${homeroomEvents} event walas.`,
          details: { materials, notes, templates, signatures, homeroomEvents },
        };
      },
    ),
    runSingleProbe(
      "kasus_5_cbt",
      "Kasus 5: CBT, Ulangan Harian & Reset/Reopen Ujian",
      async () => {
        const [exams, attempts, proctoringEvents] = await Promise.all([
          countTableRows("Exam"),
          countTableRows("ExamAttempt"),
          countTableRows("ExamEvent"),
        ]);
        return {
          status: exams > 0 ? "PASS" : "WARN",
          summary: `CBT & Proctoring siap: ${exams} paket ujian, ${attempts} attempt peserta, ${proctoringEvents} event pengawasan.`,
          details: { exams, attempts, proctoringEvents },
        };
      },
    ),
    runSingleProbe(
      "kasus_6_ai",
      "Kasus 6: EduCore-AI v1, Security Guardrails & Kuota Token",
      async () => {
        const [quota, securityAlerts] = await Promise.all([
          getGeminiQuotaSnapshot(),
          supabaseAdmin
            .from("AiAuditLog")
            .select("id", { count: "exact", head: true })
            .eq("actionType", "SECURITY_ALERT"),
        ]);

        const env = getEnv();
        let liveGeminiStatus: string = "SKIPPED";
        let liveWarn = quota.approachingLimit || quota.exhaustedToday;

        if (options?.checkGeminiLive && env.GEMINI_API_KEY?.trim()) {
          const model = env.GEMINI_MODEL || "gemini-3.5-flash-lite";
          const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
          const controller = new AbortController();
          const t = setTimeout(() => controller.abort(), 10_000);
          try {
            const resp = await fetch(endpoint, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": env.GEMINI_API_KEY.trim(),
              },
              body: JSON.stringify({
                contents: [{ role: "user", parts: [{ text: "Balas hanya: OK" }] }],
                generationConfig: { temperature: 0, maxOutputTokens: 8 },
              }),
              signal: controller.signal,
            });
            if (resp.ok) {
              liveGeminiStatus = "LIVE_OK";
            } else {
              const txt = await resp.text();
              liveWarn = true;
              liveGeminiStatus = isGeminiQuotaFailure(resp.status, txt)
                ? "QUOTA_EXHAUSTED"
                : `HTTP_${resp.status}`;
            }
          } catch (e) {
            liveWarn = true;
            liveGeminiStatus = e instanceof Error ? e.message : "NETWORK_ERROR";
          } finally {
            clearTimeout(t);
          }
        }

        return {
          status: liveWarn ? "WARN" : "PASS",
          summary: `Kuota hari ini ${quota.dailyUsedTokens}/${quota.dailyLimitTokens} (${quota.usagePercent}%), ${securityAlerts.count ?? 0} security alert tercatat, ping EduCore-AI v1: ${liveGeminiStatus}.`,
          details: {
            ...quota,
            securityAlertsCount: securityAlerts.count ?? 0,
            liveEngineStatus: liveGeminiStatus,
          },
        };
      },
    ),
  ]);

  const passedCount = probes.filter((p) => p.status === "PASS").length;
  const warnedCount = probes.filter((p) => p.status === "WARN").length;
  const failedCount = probes.filter((p) => p.status === "FAIL").length;

  await supabaseAdmin.from("AuditLog").insert({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "SETTINGS",
    action: "SERVER_MONITOR_PROBE_RUN",
    entityType: "SystemHealth",
    entityId: "educore-suite",
    ipAddress: options?.ipAddress ?? null,
    newValues: {
      passedCount,
      warnedCount,
      failedCount,
      checkGeminiLive: Boolean(options?.checkGeminiLive),
    },
  });

  return {
    ranAt: new Date().toISOString(),
    summary: {
      total: probes.length,
      passedCount,
      warnedCount,
      failedCount,
    },
    probes,
  };
}

export async function getAiAgentModeConfig(roleCode?: string) {
  try {
    const { data } = await supabaseAdmin
      .from("SchoolSetting")
      .select("aiAgentModeEnabled, aiAgentAllowedRoles")
      .eq("id", DEFAULT_SCHOOL_ID)
      .maybeSingle();
    const enabled = Boolean(data?.aiAgentModeEnabled);
    const allowedRoles = Array.isArray(data?.aiAgentAllowedRoles)
      ? (data.aiAgentAllowedRoles as string[])
      : ["GURU", "WAKIL_KEPALA_SEKOLAH", "ADMIN"];
    const allowedForCurrentUser = Boolean(
      enabled && roleCode && allowedRoles.includes(roleCode) && roleCode !== "SISWA",
    );
    return { enabled, allowedRoles, allowedForCurrentUser };
  } catch {
    return {
      enabled: false,
      allowedRoles: ["GURU", "WAKIL_KEPALA_SEKOLAH", "ADMIN"],
      allowedForCurrentUser: false,
    };
  }
}

export async function updateAiAgentModeSetting(
  auth: AuthenticatedContext,
  input: { enabled: boolean; allowedRoles?: string[] },
  ipAddress?: string | null,
) {
  assertServerMonitorAccess(auth);
  const sanitizedRoles = (
    input.allowedRoles && input.allowedRoles.length > 0
      ? input.allowedRoles
      : ["GURU", "WAKIL_KEPALA_SEKOLAH", "ADMIN"]
  ).filter((r) => r !== "SISWA");

  const { data, error } = await supabaseAdmin
    .from("SchoolSetting")
    .update({
      aiAgentModeEnabled: input.enabled,
      aiAgentAllowedRoles:
        sanitizedRoles.length > 0
          ? sanitizedRoles
          : ["GURU", "WAKIL_KEPALA_SEKOLAH", "ADMIN"],
    })
    .eq("id", DEFAULT_SCHOOL_ID)
    .select("aiAgentModeEnabled, aiAgentAllowedRoles")
    .single();

  if (error || !data) {
    throw error ?? new Error("Gagal memperbarui pengaturan EduCore AI Agent Mode");
  }

  await supabaseAdmin.from("AuditLog").insert({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "SETTINGS",
    action: "AI_AGENT_MODE_TOGGLE",
    entityType: "SchoolSetting",
    entityId: DEFAULT_SCHOOL_ID,
    ipAddress: ipAddress ?? null,
    newValues: {
      enabled: Boolean(data.aiAgentModeEnabled),
      allowedRoles: data.aiAgentAllowedRoles,
    },
  });

  return {
    enabled: Boolean(data.aiAgentModeEnabled),
    allowedRoles: (data.aiAgentAllowedRoles as string[]) ?? [
      "GURU",
      "WAKIL_KEPALA_SEKOLAH",
      "ADMIN",
    ],
  };
}
