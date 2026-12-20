"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Cpu,
  Database,
  Eye,
  Loader2,
  PlayCircle,
  RefreshCw,
  Server,
  ShieldAlert,
  Terminal,
  Users,
  Wand2,
  X,
  XCircle,
} from "lucide-react";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { PageHeroHeader } from "@/components/layout/PageHeroHeader";
import { SubscriptionConfigCard } from "@/components/server-monitor/SubscriptionConfigCard";
import {
  CardSkeleton,
  EmptyState,
  ErrorBanner,
  toast,
} from "@/components/ui/states";
import { cn } from "@/lib/utils";

type MonitorTab =
  | "PROBES"
  | "AI_GOVERNANCE"
  | "RISKY_QUERIES"
  | "AUDIT_LOGS"
  | "NOTIFICATIONS";

interface FlowProbeItem {
  key: string;
  title: string;
  status: "PASS" | "WARN" | "FAIL";
  latencyMs: number;
  summary: string;
  details: Record<string, unknown>;
}

interface ProbeResponseData {
  ranAt: string;
  summary: {
    total: number;
    passedCount: number;
    warnedCount: number;
    failedCount: number;
  };
  probes: FlowProbeItem[];
}

interface ServerMonitorOverviewData {
  serverStatus: {
    healthy: boolean;
    dbLatencyMs: number;
    environment: string;
    schoolName: string;
    attendanceWindow: {
      startTime: string;
      deadlineTime: string;
    };
    checkedAt: string;
  };
  serverAccount: {
    exists: boolean;
    id?: string;
    username: string;
    email?: string;
    roleCode?: string;
    isActive?: boolean;
    lastLoginAt?: string | null;
  };
  agentMode: {
    enabled: boolean;
    allowedRoles: string[];
  };
  gemini: {
    configured: boolean;
    modelName: string;
    dailyUsedTokens: number;
    dailyLimitTokens: number;
    usagePercent: number;
    approachingLimit: boolean;
    exhaustedToday: boolean;
    recentQuotaEvents: number;
    recentFallbackEvents: number;
    securityAlertsCount: number;
  };
  dailySummary: {
    dateWib: string;
    auditLogsTotalRecent: number;
    auditLogsToday: number;
    toolRunsTodayTotal: number;
    toolRunsTodayFailed: number;
    failedToolsRecentCount: number;
    riskyQueriesCount: number;
  };
  riskyQueries: Array<{
    id: string;
    userId: string;
    sessionId: string | null;
    actionType: string;
    riskLevel: string;
    actorUsername: string;
    actorRole: string;
    riskCategory: string;
    riskReason: string;
    promptPreview: string;
    createdAt: string;
  }>;
  workflowCoverage: {
    classes: number;
    classOfficers: number;
    faceProfiles: number;
    permits: number;
    monthlyMaterials: number;
    eraporTemplates: number;
    homeroomEvents: number;
    exams: number;
    ulanganHarian: number;
  };
  logs: {
    auditLogs: Array<{
      id: string;
      actorUserId: string | null;
      actorRole: string | null;
      module: string | null;
      action: string;
      entityType: string;
      entityId: string | null;
      ipAddress: string | null;
      newValues: Record<string, unknown> | null;
      createdAt: string;
    }>;
    aiAuditLogs: Array<{
      id: string;
      userId: string;
      sessionId: string | null;
      actionType: string;
      resourceType: string;
      result: string;
      metadata: Record<string, unknown> | null;
      createdAt: string;
    }>;
    failedToolLogs: Array<{
      id: string;
      sessionId: string;
      toolName: string;
      status: string;
      outputSummary: Record<string, unknown> | null;
      executionDurationMs: number;
      createdAt: string;
    }>;
  };
  serverNotifications: Array<{
    id: string;
    userId: string;
    module: string;
    title: string;
    message: string;
    isRead: boolean;
    actionUrl: string | null;
    createdAt: string;
  }>;
  aiGovernance?: {
    dashboardAccumulation: Array<{
      roleCode: string;
      activeUsersCount: number;
      sessionsCount: number;
      userPromptsCount: number;
      toolRunsCount: number;
      executedApprovalsCount: number;
    }>;
    accountUsageSummary: Array<{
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
    }>;
    recentSessionsAudit: Array<{
      sessionId: string;
      userId: string;
      username: string;
      displayName: string;
      roleCode: string;
      title: string;
      status: string;
      providerMode: string;
      hiddenFromUser?: boolean;
      messageCount: number;
      userPromptsCount: number;
      toolRunsCount: number;
      lastPromptPreview: string | null;
      updatedAt: string;
    }>;
  };
}

interface InspectedAiSessionDetail {
  session: {
    id: string;
    title: string;
    status: string;
    providerMode: string;
    updatedAt: string;
  };
  owner: {
    userId: string;
    username: string;
    displayName: string;
    roleCode: string;
  };
  messages: Array<{
    id: string;
    role: string;
    content: string;
    createdAt: string;
  }>;
  toolLogs: Array<{
    id: string;
    toolName: string;
    status: string;
    executionDurationMs: number;
  }>;
  approvals: Array<{
    id: string;
    actionType: string;
    actionTitle: string;
    status: string;
  }>;
}

function formatDateTimeId(iso?: string | null): string {
  if (!iso) return "-";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      dateStyle: "short",
      timeStyle: "medium",
      timeZone: "Asia/Jakarta",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default function ServerMonitorPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<MonitorTab>("PROBES");
  const [checkGeminiLive, setCheckGeminiLive] = useState<boolean>(true);
  const [logFilter, setLogFilter] = useState<"ALL" | "ERRORS_ONLY" | "AI_ONLY">(
    "ALL",
  );
  const [latestProbes, setLatestProbes] = useState<ProbeResponseData | null>(
    null,
  );
  const [roleAuditFilter, setRoleAuditFilter] = useState<string>("ALL");
  const [inspectedSessionId, setInspectedSessionId] = useState<string | null>(
    null,
  );

  const { data: meRes, isLoading: isSessionLoading } = useWorkspaceSession();
  const user = meRes?.data?.user;
  const isAdmin = user?.roleCode === "ADMIN";

  const inspectedSessionQuery = useQuery<InspectedAiSessionDetail>({
    queryKey: ["server-monitor-ai-session-detail", inspectedSessionId],
    enabled: Boolean(isAdmin && inspectedSessionId),
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/server-monitor/ai-sessions/${inspectedSessionId}`,
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message ?? "Gagal memuat transkrip sesi AI");
      }
      return json.data as InspectedAiSessionDetail;
    },
  });

  const overviewQuery = useQuery<ServerMonitorOverviewData>({
    queryKey: ["server-monitor-overview"],
    enabled: !isSessionLoading && isAdmin,
    refetchInterval: 15_000,
    queryFn: async () => {
      const res = await fetch("/api/v1/server-monitor/overview");
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message ?? "Gagal memuat data monitor server.",
        );
      }
      return json.data as ServerMonitorOverviewData;
    },
  });

  const probeMutation = useMutation<ProbeResponseData>({
    mutationFn: async () => {
      const res = await fetch("/api/v1/server-monitor/probe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkGeminiLive }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message ?? "Gagal menjalankan probe server.");
      }
      return json.data as ProbeResponseData;
    },
    onSuccess: (data) => {
      setLatestProbes(data);
      queryClient.invalidateQueries({ queryKey: ["server-monitor-overview"] });
      toast.success(
        "Probe sistem selesai",
        `${data.summary.passedCount}/${data.summary.total} PASS, ${data.summary.warnedCount} WARN, ${data.summary.failedCount} FAIL.`,
      );
    },
    onError: (err) => {
      toast.error(
        "Gagal menjalankan probe sistem",
        err instanceof Error ? err.message : "Terjadi kesalahan",
      );
    },
  });

  const toggleAgentMutation = useMutation({
    mutationFn: async (nextEnabled: boolean) => {
      const res = await fetch("/api/v1/server-monitor/agent-mode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message ?? "Gagal mengubah status EduCore AI Agent Mode",
        );
      }
      return json.data as { enabled: boolean; allowedRoles: string[] };
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["server-monitor-overview"] });
      queryClient.invalidateQueries({ queryKey: ["ai-agent-mode"] });
      toast.success(
        updated.enabled
          ? "EduCore AI Agent Mode DIAKTIFKAN"
          : "EduCore AI Agent Mode DINONAKTIFKAN",
        updated.enabled
          ? "Dashboard guru & pimpinan kini dapat mengaktifkan mode penulisan E-Jurnal & Event otomatis."
          : "Fitur Agent Mode disembunyikan/dikunci dari dashboard guru.",
      );
    },
    onError: (err) => {
      toast.error(
        "Gagal menyimpan pengaturan Agent Mode",
        err instanceof Error ? err.message : "Terjadi kesalahan",
      );
    },
  });

  const ov = overviewQuery.data;

  const filteredAiAudit = (ov?.logs.aiAuditLogs ?? []).filter((row) => {
    if (logFilter === "ERRORS_ONLY") {
      return (
        row.actionType === "SECURITY_ALERT" ||
        row.actionType === "GEMINI_QUOTA_EXHAUSTED" ||
        row.actionType === "GEMINI_QUOTA_WARNING" ||
        row.actionType === "PROVIDER_FALLBACK" ||
        row.result === "FAILED"
      );
    }
    return true;
  });

  const filteredSystemAudit =
    logFilter === "AI_ONLY"
      ? []
      : (ov?.logs.auditLogs ?? []).filter((row) => {
          if (logFilter === "ERRORS_ONLY") {
            return /REJECTED|FAILED|REOPEN|DENIED|ERROR|SECURITY|QUOTA/i.test(
              row.action,
            );
          }
          return true;
        });

  return (
    <AppShell>
      <div className="space-y-5">
        <PageHeroHeader
          eyebrow="Akun Server & Telemetry"
          title="Monitor Server, Logs Error & Testing Alur"
          description="Pusat observabilitas harian untuk memantau kuota token EduCore-AI v1, notifikasi darurat akun server (server_ops), log audit & error harian, serta verifikasi live seluruh alur Kasus 1–6."
          icon={Server}
          actions={
            isAdmin ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => overviewQuery.refetch()}
                  disabled={overviewQuery.isFetching}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
                >
                  <RefreshCw
                    className={cn(
                      "h-3.5 w-3.5",
                      overviewQuery.isFetching && "animate-spin",
                    )}
                  />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => probeMutation.mutate()}
                  disabled={probeMutation.isPending}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-foreground)] shadow-sm hover:opacity-95 disabled:opacity-60"
                >
                  {probeMutation.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <PlayCircle className="h-3.5 w-3.5" />
                  )}
                  Jalankan Probe Live (Alur 1–6)
                </button>
              </div>
            ) : undefined
          }
        />

        {isSessionLoading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
        ) : !isAdmin ? (
          <ErrorBanner
            title="Akses Khusus Admin / Akun Server"
            message="Halaman Monitor Server & Audit Harian hanya tersedia untuk akun ADMIN dan server_ops."
          />
        ) : overviewQuery.error ? (
          <ErrorBanner
            title="Gagal memuat telemetry server"
            message={overviewQuery.error.message}
            onRetry={() => overviewQuery.refetch()}
          />
        ) : overviewQuery.isLoading || !ov ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
        ) : (
          <>
            {/* KPI Status Strip */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="glass-panel rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">
                    Status Server &amp; DB
                  </span>
                  <Database className="h-4 w-4 text-emerald-500" />
                </div>
                <p className="mt-2 font-display text-xl font-bold text-[var(--text-primary)]">
                  {ov.serverStatus.healthy ? "ONLINE" : "DEGRADED"}
                </p>
                <p className="mt-1 font-mono text-[11px] text-[var(--text-secondary)]">
                  Ping PostgreSQL: {ov.serverStatus.dbLatencyMs} ms •{" "}
                  {ov.serverStatus.environment}
                </p>
              </div>

              <div className="glass-panel rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">
                    Akun Server ({ov.serverAccount.username})
                  </span>
                  <Cpu className="h-4 w-4 text-[var(--accent)]" />
                </div>
                <p className="mt-2 font-display text-xl font-bold text-[var(--text-primary)]">
                  {ov.serverAccount.exists && ov.serverAccount.isActive !== false
                    ? "SIAP AKTIF"
                    : "BELUM TERDAFTAR"}
                </p>
                <p className="mt-1 truncate text-[11px] text-[var(--text-secondary)]">
                  {ov.serverAccount.email ?? "server-ops@educore.sch.id"} •{" "}
                  {ov.serverNotifications.filter((n) => !n.isRead).length} notif
                  baru
                </p>
              </div>

              <div
                className={cn(
                  "glass-panel rounded-2xl p-4",
                  ov.gemini.exhaustedToday
                    ? "border-red-500/40 bg-red-500/5"
                    : ov.gemini.approachingLimit
                      ? "border-amber-500/40 bg-amber-500/5"
                      : "",
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">
                    Kuota Token EduCore-AI v1
                  </span>
                  <Activity
                    className={cn(
                      "h-4 w-4",
                      ov.gemini.exhaustedToday
                        ? "text-red-500"
                        : ov.gemini.approachingLimit
                          ? "text-amber-500"
                          : "text-emerald-500",
                    )}
                  />
                </div>
                <p className="mt-2 font-display text-xl font-bold text-[var(--text-primary)] tabular-nums">
                  {ov.gemini.usagePercent}% terpakai
                </p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                  <div
                    className={cn(
                      "h-full transition-all",
                      ov.gemini.exhaustedToday
                        ? "bg-red-500"
                        : ov.gemini.approachingLimit
                          ? "bg-amber-500"
                          : "bg-emerald-500",
                    )}
                    style={{ width: `${Math.max(4, ov.gemini.usagePercent)}%` }}
                  />
                </div>
                <p className="mt-1.5 font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
                  {ov.gemini.dailyUsedTokens.toLocaleString("id-ID")} /{" "}
                  {ov.gemini.dailyLimitTokens.toLocaleString("id-ID")} •{" "}
                  {ov.gemini.modelName}
                </p>
              </div>

              <div className="glass-panel rounded-2xl p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">
                    Audit &amp; Error Harian ({ov.dailySummary.dateWib})
                  </span>
                  <ShieldAlert className="h-4 w-4 text-amber-500" />
                </div>
                <p className="mt-2 font-display text-xl font-bold text-[var(--text-primary)] tabular-nums">
                  {ov.dailySummary.failedToolsRecentCount +
                    ov.gemini.recentQuotaEvents +
                    ov.gemini.securityAlertsCount}{" "}
                  insiden
                </p>
                <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                  {ov.dailySummary.auditLogsToday} audit hari ini •{" "}
                  {ov.gemini.securityAlertsCount} alert keamanan AI
                </p>
              </div>
            </div>

            {/* Quota Warning / Exhausted Live Banner */}
            {(ov.gemini.exhaustedToday || ov.gemini.approachingLimit) && (
              <div
                className={cn(
                  "flex items-start gap-3 rounded-2xl border p-4",
                  ov.gemini.exhaustedToday
                    ? "border-red-500/40 bg-red-500/10 text-red-900 dark:text-red-200"
                    : "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200",
                )}
              >
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
                <div className="text-xs">
                  <p className="font-bold">
                    {ov.gemini.exhaustedToday
                    ? "DARURAT: Kuota Token EduCore-AI v1 Habis — Layanan Ditutup Sementara"
                    : "PERINGATAN: Pemakaian Token EduCore-AI v1 Mendekati Batas Harian (>= 80%)"}
                  </p>
                  <p className="mt-1 opacity-90">
                    Sistem otomatis mengirim notifikasi ke akun{" "}
                    <code>server_ops</code> dan Admin, serta menampilkan pesan
                    penutupan resmi kepada pengguna sampai kuota diperbarui.
                  </p>
                </div>
              </div>
            )}

            {/* Developer Exclusive Control: EduCore AI Agent Mode */}
            <div className="glass-panel flex flex-col justify-between gap-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                    <Wand2 className="h-3.5 w-3.5" />
                    Kontrol Developer — Fitur Eksklusif
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[10px] font-bold",
                      ov.agentMode?.enabled
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-500/20 text-[var(--text-secondary)]",
                    )}
                  >
                    {ov.agentMode?.enabled ? "AGENT MODE ON" : "AGENT MODE OFF"}
                  </span>
                </div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  EduCore AI Agent Mode (Dashboard Guru &amp; Pimpinan)
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Mengizinkan AI mengambil alih penyusunan Event/Agenda Sekolah &amp; E-Jurnal mengajar dari perintah teks, Voice Note (VN), atau lampiran data. Role aktif:{" "}
                  <span className="font-mono font-semibold text-[var(--text-primary)]">
                    {(ov.agentMode?.allowedRoles ?? ["GURU", "WAKIL_KEPALA_SEKOLAH", "ADMIN"]).join(", ")}
                  </span>
                </p>
              </div>
              <button
                type="button"
                disabled={toggleAgentMutation.isPending}
                onClick={() =>
                  toggleAgentMutation.mutate(!ov.agentMode?.enabled)
                }
                className={cn(
                  "inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold shadow-sm transition-colors disabled:opacity-60",
                  ov.agentMode?.enabled
                    ? "bg-rose-600 text-white hover:bg-rose-700"
                    : "bg-emerald-600 text-white hover:bg-emerald-700",
                )}
              >
                {toggleAgentMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5" />
                )}
                {ov.agentMode?.enabled
                  ? "Matikan Agent Mode"
                  : "Nyalakan Agent Mode"}
              </button>
            </div>

            {/* Tab Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Bagian Monitor Server"
                className="inline-flex flex-wrap gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-1"
              >
                {(
                  [
                    {
                      id: "PROBES" as const,
                      label: "Testing & Flow Aplikasi (Kasus 1–6)",
                      icon: PlayCircle,
                    },
                    {
                      id: "AI_GOVERNANCE" as const,
                      label: `Audit Riwayat & Akumulasi AI (${ov.aiGovernance?.recentSessionsAudit.length ?? 0})`,
                      icon: Users,
                    },
                    {
                      id: "RISKY_QUERIES" as const,
                      label: `Daftar Pertanyaan Riskan (${ov.riskyQueries?.length ?? 0})`,
                      icon: AlertTriangle,
                    },
                    {
                      id: "AUDIT_LOGS" as const,
                      label: "Logs Error & Audit Harian",
                      icon: Terminal,
                    },
                    {
                      id: "NOTIFICATIONS" as const,
                      label: `Notifikasi Akun Server (${ov.serverNotifications.length})`,
                      icon: BellRing,
                    },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === t.id}
                      onClick={() => setActiveTab(t.id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all",
                        activeTab === t.id
                          ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              {activeTab === "PROBES" && (
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={checkGeminiLive}
                    onChange={(e) => setCheckGeminiLive(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
                  />
                  Sertakan ping EduCore-AI v1 live saat probe
                </label>
              )}
            </div>

            {/* TAB 1: Live Workflow Probes & Testing Center */}
            {activeTab === "PROBES" && (
              <div className="space-y-4">
                <div className="glass-panel rounded-2xl p-4">
                  <h2 className="text-sm font-bold text-[var(--text-primary)]">
                    Ringkasan Cakupan Data Alur Aplikasi (Live DB)
                  </h2>
                  <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                    {[
                      { label: "Kelas & Rombel", val: ov.workflowCoverage.classes },
                      { label: "Pengurus Kelas", val: ov.workflowCoverage.classOfficers },
                      { label: "Profil Vermuk 3-Pose", val: ov.workflowCoverage.faceProfiles },
                      { label: "Surat Izin Berjenjang", val: ov.workflowCoverage.permits },
                      { label: "Materi Bulanan", val: ov.workflowCoverage.monthlyMaterials },
                      { label: "Template E-Rapor", val: ov.workflowCoverage.eraporTemplates },
                      { label: "Event Wali Kelas", val: ov.workflowCoverage.homeroomEvents },
                      { label: "Total Paket CBT", val: ov.workflowCoverage.exams },
                      { label: "Ulangan Harian Guru", val: ov.workflowCoverage.ulanganHarian },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3 py-2.5"
                      >
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          {stat.label}
                        </p>
                        <p className="mt-0.5 font-display text-lg font-bold text-[var(--text-primary)] tabular-nums">
                          {stat.val}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {latestProbes ? (
                  <div className="glass-panel space-y-3 rounded-2xl p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-[var(--text-primary)]">
                          Hasil Pengujian Probe Alur Live
                        </h3>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Dijalankan pada {formatDateTimeId(latestProbes.ranAt)} •{" "}
                          {latestProbes.summary.passedCount}/
                          {latestProbes.summary.total} PASS
                        </p>
                      </div>
                    </div>

                    <div className="divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
                      {latestProbes.probes.map((probe) => (
                        <div
                          key={probe.key}
                          className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2">
                              {probe.status === "PASS" ? (
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                              ) : probe.status === "WARN" ? (
                                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
                              ) : (
                                <XCircle className="h-4 w-4 shrink-0 text-red-500" />
                              )}
                              <span className="text-xs font-bold text-[var(--text-primary)]">
                                {probe.title}
                              </span>
                            </div>
                            <p className="text-xs text-[var(--text-secondary)]">
                              {probe.summary}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span
                              className={cn(
                                "rounded-full px-2.5 py-0.5 text-[10px] font-bold",
                                probe.status === "PASS"
                                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                  : probe.status === "WARN"
                                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                    : "bg-red-500/15 text-red-700 dark:text-red-300",
                              )}
                            >
                              {probe.status}
                            </span>
                            <span className="font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
                              {probe.latencyMs} ms
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <EmptyState
                    icon={<PlayCircle className="h-6 w-6" />}
                    title="Belum ada hasil probe pada sesi ini"
                    description="Klik tombol 'Jalankan Probe Live (Alur 1–6)' di kanan atas untuk menguji konektivitas database, biometrik Vermuk, izin berjenjang, E-Rapor, CBT, dan EduCore-AI v1."
                    actionLabel="Jalankan Probe Sekarang"
                    onAction={() => probeMutation.mutate()}
                  />
                )}
              </div>
            )}

            {/* TAB 1B: Audit Riwayat Chat & Akumulasi Penggunaan AI per Dashboard/Akun */}
            {activeTab === "AI_GOVERNANCE" && (
              <div className="space-y-4">
                <SubscriptionConfigCard />
                {/* Akumulasi per Dashboard Role */}
                <div className="glass-panel rounded-2xl p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">
                        Akumulasi Penggunaan AI per Dashboard (Peran Akun)
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Setiap akun memiliki riwayat percakapan privat di halamannya masing-masing, sementara seluruh pemakaian terakumulasi di sini untuk audit berkala server-ops.
                      </p>
                    </div>
                  </div>
                  {(ov.aiGovernance?.dashboardAccumulation.length ?? 0) === 0 ? (
                    <p className="mt-3 text-xs text-[var(--text-secondary)]">
                      Belum ada aktivitas EduCore AI yang tercatat.
                    </p>
                  ) : (
                    <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      {ov.aiGovernance?.dashboardAccumulation.map((d) => (
                        <div
                          key={d.roleCode}
                          className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--accent)]">
                              {d.roleCode}
                            </span>
                            <span className="text-[11px] text-[var(--text-secondary)]">
                              {d.activeUsersCount} akun
                            </span>
                          </div>
                          <p className="mt-2 font-display text-lg font-bold text-[var(--text-primary)] tabular-nums">
                            {d.userPromptsCount} prompt
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
                            {d.sessionsCount} sesi • {d.toolRunsCount} tool •{" "}
                            {d.executedApprovalsCount} eksekusi
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Akumulasi Penggunaan per Akun */}
                <div className="glass-panel rounded-2xl p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      Tinjauan Penggunaan &amp; Akumulasi per Akun (
                      {ov.aiGovernance?.accountUsageSummary.length ?? 0})
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {["ALL", "ADMIN", "WAKIL_KEPALA_SEKOLAH", "GURU", "STAF_TU", "PEMBINA_ESKUL"].map(
                        (r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setRoleAuditFilter(r)}
                            className={cn(
                              "rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                              roleAuditFilter === r
                                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]",
                            )}
                          >
                            {r === "ALL" ? "Semua Role" : r}
                          </button>
                        ),
                      )}
                    </div>
                  </div>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border-default)] text-[var(--text-secondary)]">
                          <th className="py-2 pr-3 font-semibold">Akun Pengguna</th>
                          <th className="py-2 pr-3 font-semibold">Dashboard / Role</th>
                          <th className="py-2 pr-3 font-semibold">Sesi</th>
                          <th className="py-2 pr-3 font-semibold">Prompt</th>
                          <th className="py-2 pr-3 font-semibold">Tool DB</th>
                          <th className="py-2 pr-3 font-semibold">Eksekusi Disetujui</th>
                          <th className="py-2 font-semibold">Aktif Terakhir</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-default)]/70">
                        {(ov.aiGovernance?.accountUsageSummary ?? [])
                          .filter(
                            (acc) =>
                              roleAuditFilter === "ALL" ||
                              acc.roleCode === roleAuditFilter,
                          )
                          .map((acc) => (
                            <tr key={acc.userId}>
                              <td className="py-2 pr-3">
                                <p className="font-semibold text-[var(--text-primary)]">
                                  {acc.displayName}
                                </p>
                                <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                                  @{acc.username}
                                </p>
                              </td>
                              <td className="py-2 pr-3 font-mono text-[11px] text-[var(--text-secondary)]">
                                {acc.roleCode}
                              </td>
                              <td className="py-2 pr-3 font-mono font-bold text-[var(--text-primary)] tabular-nums">
                                {acc.sessionsCount}
                              </td>
                              <td className="py-2 pr-3 font-mono font-bold text-[var(--accent)] tabular-nums">
                                {acc.userPromptsCount}
                              </td>
                              <td className="py-2 pr-3 font-mono text-[var(--text-primary)] tabular-nums">
                                {acc.successfulToolRunsCount}/{acc.toolRunsCount}
                              </td>
                              <td className="py-2 pr-3 font-mono text-[var(--text-primary)] tabular-nums">
                                {acc.executedApprovalsCount}/{acc.approvalsRequestedCount}
                              </td>
                              <td className="py-2 font-mono text-[11px] whitespace-nowrap text-[var(--text-secondary)]">
                                {formatDateTimeId(acc.lastActiveAt)}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Audit Berkala Riwayat Chat Lintas Akun */}
                <div className="glass-panel rounded-2xl p-4">
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    Audit Berkala Riwayat Percakapan Lintas Akun
                  </h3>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border-default)] text-[var(--text-secondary)]">
                          <th className="py-2 pr-3 font-semibold">Waktu (WIB)</th>
                          <th className="py-2 pr-3 font-semibold">Pemilik Akun</th>
                          <th className="py-2 pr-3 font-semibold">Sesi &amp; Prompt Terakhir</th>
                          <th className="py-2 pr-3 font-semibold">Aktivitas</th>
                          <th className="py-2 font-semibold">Audit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-default)]/70">
                        {(ov.aiGovernance?.recentSessionsAudit ?? [])
                          .filter(
                            (s) =>
                              roleAuditFilter === "ALL" ||
                              s.roleCode === roleAuditFilter,
                          )
                          .map((sess) => (
                            <tr key={sess.sessionId}>
                              <td className="py-2.5 pr-3 font-mono text-[11px] whitespace-nowrap text-[var(--text-secondary)]">
                                {formatDateTimeId(sess.updatedAt)}
                              </td>
                              <td className="py-2.5 pr-3 whitespace-nowrap">
                                <span className="font-semibold text-[var(--text-primary)]">
                                  {sess.displayName}
                                </span>
                                <span className="ml-1.5 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                                  {sess.roleCode}
                                </span>
                              </td>
                              <td className="py-2.5 pr-3">
                                <p className="font-semibold text-[var(--text-primary)]">
                                  {sess.title}
                                  {sess.hiddenFromUser && (
                                    <span className="ml-2 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                                      Dihapus dr layar akun
                                    </span>
                                  )}
                                </p>
                                {sess.lastPromptPreview && (
                                  <p className="mt-0.5 line-clamp-1 text-[11px] text-[var(--text-secondary)]">
                                    &ldquo;{sess.lastPromptPreview}&rdquo;
                                  </p>
                                )}
                              </td>
                              <td className="py-2.5 pr-3 font-mono text-[11px] whitespace-nowrap text-[var(--text-secondary)] tabular-nums">
                                {sess.userPromptsCount} prompt • {sess.toolRunsCount} tool
                              </td>
                              <td className="py-2.5">
                                <button
                                  type="button"
                                  onClick={() => setInspectedSessionId(sess.sessionId)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] hover:border-[var(--accent)]"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  Inspeksi
                                </button>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: Logs Error & Audit Harian */}
            {activeTab === "AUDIT_LOGS" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { id: "ALL" as const, label: "Semua Log Terbaru" },
                      {
                        id: "ERRORS_ONLY" as const,
                        label: "Hanya Error / Security / Kuota",
                      },
                      { id: "AI_ONLY" as const, label: "Khusus Audit AI" },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setLogFilter(f.id)}
                      className={cn(
                        "rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                        logFilter === f.id
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]",
                      )}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {/* Failed / Timed-out AI Tool Calls */}
                <div className="glass-panel rounded-2xl p-4">
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    Error Eksekusi Tool AI ({ov.logs.failedToolLogs.length})
                  </h3>
                  {ov.logs.failedToolLogs.length === 0 ? (
                    <p className="mt-2 text-xs text-[var(--text-secondary)]">
                      Tidak ada eksekusi tool AI yang gagal atau timeout terbaru.
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {ov.logs.failedToolLogs.map((row) => (
                        <div
                          key={row.id}
                          className="rounded-xl border border-red-500/25 bg-red-500/5 p-3 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono font-bold text-red-700 dark:text-red-300">
                              {row.toolName} • {row.status}
                            </span>
                            <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                              {formatDateTimeId(row.createdAt)} ({row.executionDurationMs}ms)
                            </span>
                          </div>
                          <p className="mt-1 font-mono text-[11px] text-[var(--text-secondary)]">
                            {JSON.stringify(row.outputSummary ?? {})}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* AI Audit Logs */}
                <div className="glass-panel rounded-2xl p-4">
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    Log Audit EduCore AI &amp; Kuota Token ({filteredAiAudit.length})
                  </h3>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border-default)] text-[var(--text-secondary)]">
                          <th className="py-2 pr-3 font-semibold">Waktu (WIB)</th>
                          <th className="py-2 pr-3 font-semibold">Aksi</th>
                          <th className="py-2 pr-3 font-semibold">Hasil</th>
                          <th className="py-2 font-semibold">Ringkasan Detail</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-default)]/70">
                        {filteredAiAudit.map((row) => (
                          <tr key={row.id}>
                            <td className="py-2 pr-3 font-mono text-[11px] whitespace-nowrap text-[var(--text-secondary)]">
                              {formatDateTimeId(row.createdAt)}
                            </td>
                            <td className="py-2 pr-3 font-mono font-semibold text-[var(--text-primary)]">
                              {row.actionType}
                            </td>
                            <td className="py-2 pr-3">
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5 text-[10px] font-bold",
                                  /EXHAUSTED|BLOCKED|FAIL/i.test(row.result)
                                    ? "bg-red-500/15 text-red-700 dark:text-red-300"
                                    : /WARN|FALLBACK/i.test(row.result)
                                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                      : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
                                )}
                              >
                                {row.result}
                              </span>
                            </td>
                            <td className="py-2 font-mono text-[11px] text-[var(--text-secondary)]">
                              {JSON.stringify(row.metadata ?? {}).slice(0, 140)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* System AuditLog */}
                {filteredSystemAudit.length > 0 && (
                  <div className="glass-panel rounded-2xl p-4">
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      Log Audit Operasional Sistem ({filteredSystemAudit.length})
                    </h3>
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[var(--border-default)] text-[var(--text-secondary)]">
                            <th className="py-2 pr-3 font-semibold">Waktu (WIB)</th>
                            <th className="py-2 pr-3 font-semibold">Role</th>
                            <th className="py-2 pr-3 font-semibold">Aksi</th>
                            <th className="py-2 pr-3 font-semibold">Entitas</th>
                            <th className="py-2 font-semibold">Detail</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-default)]/70">
                          {filteredSystemAudit.map((row) => (
                            <tr key={row.id}>
                              <td className="py-2 pr-3 font-mono text-[11px] whitespace-nowrap text-[var(--text-secondary)]">
                                {formatDateTimeId(row.createdAt)}
                              </td>
                              <td className="py-2 pr-3 font-mono text-[11px] text-[var(--text-secondary)]">
                                {row.actorRole ?? "-"}
                              </td>
                              <td className="py-2 pr-3 font-mono font-semibold text-[var(--text-primary)]">
                                {row.action}
                              </td>
                              <td className="py-2 pr-3 text-[var(--text-secondary)]">
                                {row.entityType}
                              </td>
                              <td className="py-2 font-mono text-[11px] text-[var(--text-secondary)]">
                                {JSON.stringify(row.newValues ?? {}).slice(0, 120)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2B: Daftar Pertanyaan Riskan (Admin & Guru) */}
            {activeTab === "RISKY_QUERIES" && (
              <div className="glass-panel rounded-2xl p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      Daftar Pertanyaan Riskan ({ov.riskyQueries?.length ?? 0})
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Pertanyaan di luar konteks sekolah, topik sensitif, atau pengecohan oleh akun Admin &amp; Guru tetap dicatat otomatis untuk audit keamanan tanpa membatasi diskusi umum yang sah.
                    </p>
                  </div>
                </div>

                {(ov.riskyQueries?.length ?? 0) === 0 ? (
                  <p className="mt-2 text-xs text-[var(--text-secondary)]">
                    Belum ada pertanyaan yang masuk kategori riskan atau di luar domain sekolah.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border-default)] text-[var(--text-secondary)]">
                          <th className="py-2 pr-3 font-semibold">Waktu (WIB)</th>
                          <th className="py-2 pr-3 font-semibold">Akun &amp; Peran</th>
                          <th className="py-2 pr-3 font-semibold">Risiko &amp; Kategori</th>
                          <th className="py-2 font-semibold">Pertanyaan / Prompt</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-default)]/70">
                        {(ov.riskyQueries ?? []).map((rq) => (
                          <tr key={rq.id}>
                            <td className="py-2.5 pr-3 font-mono text-[11px] whitespace-nowrap text-[var(--text-secondary)]">
                              {formatDateTimeId(rq.createdAt)}
                            </td>
                            <td className="py-2.5 pr-3 whitespace-nowrap">
                              <span className="font-semibold text-[var(--text-primary)]">
                                {rq.actorUsername}
                              </span>
                              <span className="ml-1.5 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                                {rq.actorRole}
                              </span>
                            </td>
                            <td className="py-2.5 pr-3">
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5 text-[10px] font-bold",
                                  rq.riskLevel === "HIGH"
                                    ? "bg-red-500/15 text-red-700 dark:text-red-300"
                                    : rq.riskLevel === "MEDIUM"
                                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                      : "bg-sky-500/15 text-sky-700 dark:text-sky-300",
                                )}
                              >
                                {rq.riskLevel}
                              </span>
                              <span className="ml-1.5 font-mono text-[11px] text-[var(--text-secondary)]">
                                {rq.riskCategory}
                              </span>
                            </td>
                            <td className="py-2.5 text-[var(--text-primary)]">
                              <p className="font-medium">&ldquo;{rq.promptPreview}&rdquo;</p>
                              {rq.riskReason && (
                                <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                                  {rq.riskReason}
                                </p>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: Notifikasi & Peringatan Akun Server */}
            {activeTab === "NOTIFICATIONS" && (
              <div className="glass-panel rounded-2xl p-4">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Riwayat Notifikasi Akun Server &amp; Keamanan AI
                </h3>
                {ov.serverNotifications.length === 0 ? (
                  <p className="mt-3 text-xs text-[var(--text-secondary)]">
                    Belum ada notifikasi peringatan kuota atau keamanan untuk akun server.
                  </p>
                ) : (
                  <div className="mt-3 space-y-2.5">
                    {ov.serverNotifications.map((n) => (
                      <div
                        key={n.id}
                        className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-[var(--text-primary)]">
                            {n.title}
                          </span>
                          <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                            {formatDateTimeId(n.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1 text-[var(--text-secondary)]">
                          {n.message}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            {/* Modal Inspeksi Transkrip Audit Sesi AI */}
            {inspectedSessionId && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Inspeksi Transkrip Audit Sesi AI"
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
              >
                <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xl">
                  <div className="flex items-center justify-between border-b border-[var(--border-default)] px-5 py-3.5">
                    <div>
                      <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                        Inspeksi Audit Riwayat Chat AI (Server Ops)
                      </h3>
                      {inspectedSessionQuery.data && (
                        <p className="text-xs text-[var(--text-secondary)]">
                          Pemilik: {inspectedSessionQuery.data.owner.displayName} (@
                          {inspectedSessionQuery.data.owner.username} •{" "}
                          {inspectedSessionQuery.data.owner.roleCode})
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label="Tutup inspeksi audit"
                      onClick={() => setInspectedSessionId(null)}
                      className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="flex-1 space-y-3 overflow-y-auto p-5 text-xs">
                    {inspectedSessionQuery.isLoading ? (
                      <CardSkeleton />
                    ) : inspectedSessionQuery.error ? (
                      <ErrorBanner
                        title="Gagal memuat transkrip"
                        message={inspectedSessionQuery.error.message}
                      />
                    ) : (
                      inspectedSessionQuery.data?.messages.map((m) => (
                        <div
                          key={m.id}
                          className={cn(
                            "rounded-xl border p-3",
                            m.role === "USER"
                              ? "border-[var(--accent)]/30 bg-[var(--accent-soft)]/40"
                              : "border-[var(--border-default)] bg-[var(--bg-subtle)]/50",
                          )}
                        >
                          <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-[var(--text-secondary)]">
                            <span className="font-bold">
                              {m.role === "USER" ? "PROMPT PENGGUNA" : "RESPON EDUCORE AI"}
                            </span>
                            <span>{formatDateTimeId(m.createdAt)}</span>
                          </div>
                          <p className="whitespace-pre-wrap text-[var(--text-primary)]">
                            {m.content}
                          </p>
                        </div>
                      ))
                    )}
                    {inspectedSessionQuery.data &&
                      inspectedSessionQuery.data.messages.length === 0 && (
                        <p className="text-[var(--text-secondary)]">
                          Sesi ini belum memiliki pesan percakapan.
                        </p>
                      )}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
