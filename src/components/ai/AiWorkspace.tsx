"use client";

import React, { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bot,
  Brain,
  Calculator,
  CheckCircle2,
  ChevronDown,
  Clock,
  Database,
  Loader2,
  MessageSquare,
  Mic,
  PanelLeftOpen,
  Paperclip,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import {
  CardSkeleton,
  ErrorBanner,
  Skeleton,
  toast,
} from "@/components/ui/states";
import { cn } from "@/lib/utils";
import { TaskTimeline } from "./TaskTimeline";

const ReportPreviewCard = dynamic(
  () => import("./ReportPreviewCard").then((m) => m.ReportPreviewCard),
  { ssr: false },
);
import type {
  AiApprovalItem,
  AiCalculatedStats,
  AiMessageItem,
  AiOwnUsageSummary,
  AiReasoningStep,
  AiSessionDetailData,
  AiSessionItem,
  AiToolLogItem,
} from "./types";
import {
  APPROVAL_STATUS_META,
  SESSION_STATUS_META,
  fetchAiJson,
  fetchAiPaginated,
  formatAiDateTime,
  getProviderBadgeInfo,
} from "./utils";

interface AiWorkspaceProps {
  onOpenApprovals?: () => void;
  userId?: string;
  userName?: string;
  roleCode?: string;
  userRoleLabel?: string;
  ownUsage?: AiOwnUsageSummary;
}

type SessionViewTab = "CHAT" | "TIMELINE";

const SUGGESTED_PROMPTS: Array<{
  lang: "ID" | "EN";
  title: string;
  prompt: string;
}> = [
  {
    lang: "ID",
    title: "Analisis Absensi & Anomali + Draf Notifikasi",
    prompt:
      "Analisis absensi siswa selama satu minggu terakhir, identifikasi kelas dengan tingkat kehadiran terendah serta anomali data, lalu siapkan draf notifikasi untuk wali kelas.",
  },
  {
    lang: "ID",
    title: "Ringkasan E-Poin, Prestasi & Sanksi SP",
    prompt:
      "Tampilkan ringkasan E-Poin sekolah: siswa dengan sanksi SP aktif, pelanggaran terbaru, prestasi tertinggi, dan pengajuan banding yang menunggu tinjauan.",
  },
  {
    lang: "ID",
    title: "Daftar Kelas & Wali Kelas Aktif",
    prompt:
      "Siapa saja wali kelas beserta jumlah siswa aktif untuk semua kelas tahun ajaran ini?",
  },
  {
    lang: "ID",
    title: "Perbandingan Kehadiran Antar Kelas (30 Hari)",
    prompt:
      "Bandingkan persentase kehadiran antar semua kelas selama 30 hari terakhir dan buatkan laporan perbandingannya.",
  },
  {
    lang: "ID",
    title: "Ringkasan Operasional Sekolah Minggu Ini",
    prompt:
      "Buatkan ringkasan kondisi operasional sekolah minggu ini termasuk jumlah siswa aktif, guru, tingkat kehadiran, dan anomali.",
  },
  {
    lang: "EN",
    title: "Weekly Attendance & Anomaly Review (EN)",
    prompt:
      "Analyze student attendance for the past 7 days, identify attendance anomalies, and draft a follow-up notification for homeroom teachers.",
  },
];

const LIVE_REASONING_STAGES = [
  "Memahami maksud & konteks percakapan",
  "Memilih tool & memvalidasi otoritas RBAC",
  "Mengambil & menganalisis data terverifikasi",
  "Menyusun jawaban terstruktur",
] as const;

function formatReasoningDuration(durationMs?: number): string {
  if (typeof durationMs !== "number" || Number.isNaN(durationMs)) return "";
  if (durationMs < 1000) return `${Math.max(1, Math.round(durationMs))} ms`;
  return `${(durationMs / 1000).toFixed(2)} dtk`;
}

function AiThinkingCard() {
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => {
      setElapsedMs(Date.now() - started);
    }, 100);

    return () => clearInterval(timer);
  }, []);

  const activeStage =
    elapsedMs < 550 ? 0 : elapsedMs < 1250 ? 1 : elapsedMs < 2200 ? 2 : 3;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="EduCore AI sedang bernalar"
      className="flex items-start gap-3"
    >
      <div className="relative hidden h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] sm:flex">
        <span className="absolute inset-0 animate-ping rounded-xl bg-[var(--accent)]/25" />
        <Bot className="relative h-4 w-4" />
      </div>

      <div className="min-w-0 flex-1 space-y-3 rounded-2xl border border-[var(--accent)]/35 bg-gradient-to-br from-[var(--bg-surface)] via-[var(--bg-surface)] to-[var(--accent-soft)]/30 p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)]/80 pb-2.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
              <Brain className="h-3.5 w-3.5 animate-pulse" />
            </span>
            <span className="text-xs font-bold text-[var(--text-primary)]">
              EduCore AI sedang bernalar...
            </span>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--accent)]/25 bg-[var(--accent-soft)]/60 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent)] tabular-nums">
            <Clock className="h-3 w-3" />
            {(elapsedMs / 1000).toFixed(1)}s
          </span>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative shrink-0 overflow-hidden rounded-xl border border-[var(--accent)]/35 bg-slate-950/90 shadow-xs">
            <video
              src="/videos/educore-thinking.mp4"
              autoPlay
              muted
              loop
              playsInline
              className="h-24 w-40 object-cover sm:h-28 sm:w-48"
            />
            <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">
              Edu AI Berpikir...
            </span>
          </div>
          <ol className="flex-1 space-y-1.5" aria-label="Tahap penalaran aktif">
            {LIVE_REASONING_STAGES.map((stageLabel, idx) => {
              const isDone = idx < activeStage;
              const isCurrent = idx === activeStage;

              return (
                <li
                  key={stageLabel}
                  className={cn(
                    "flex items-center gap-2 text-xs transition-opacity duration-300",
                    isDone && "text-[var(--text-primary)]",
                    isCurrent && "font-semibold text-[var(--text-primary)]",
                    !isDone && !isCurrent && "text-[var(--text-secondary)] opacity-55",
                  )}
                >
                  {isDone ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#10B981]" />
                  ) : isCurrent ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent)]" />
                  ) : (
                    <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--border-default)]" />
                    </span>
                  )}
                  <span>{stageLabel}</span>
                </li>
              );
            })}
          </ol>
        </div>

        <div className="space-y-1.5 pt-1" aria-hidden="true">
          <div className="h-2.5 w-4/5 animate-pulse rounded-full bg-[var(--bg-subtle)]" />
          <div className="h-2.5 w-3/5 animate-pulse rounded-full bg-[var(--bg-subtle)]" />
          <div className="h-2.5 w-2/3 animate-pulse rounded-full bg-[var(--bg-subtle)]" />
        </div>
      </div>
    </div>
  );
}

function ReasoningAccordion({
  steps,
  durationMs,
  toolLogsCount,
  toolLogs,
}: {
  steps: AiReasoningStep[];
  durationMs?: number;
  toolLogsCount?: number;
  toolLogs?: AiToolLogItem[];
}) {
  const [open, setOpen] = useState(false);

  if (steps.length === 0) return null;

  const durationText = formatReasoningDuration(durationMs);

  return (
    <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)]/70">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-[var(--bg-subtle)]/60"
      >
        <span className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-[var(--accent-soft)] text-[var(--accent)]">
            <Brain className="h-3 w-3" />
          </span>
          Proses Penalaran
        </span>
        <span className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
          <span>
            {steps.length} langkah
            {durationText ? ` • ${durationText}` : ""}
          </span>
          <ChevronDown
            className={cn(
              "h-3.5 w-3.5 transition-transform duration-200",
              open && "rotate-180",
            )}
          />
        </span>
      </button>

      {open && (
        <div className="space-y-2 border-t border-[var(--border-default)] px-3 py-2.5">
          <ol className="space-y-2">
            {steps.map((item, idx) => {
              const isWarn = item.status === "warn";

              return (
                <li key={idx} className="flex items-start gap-2 text-xs">
                  {isWarn ? (
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#10B981]" />
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--text-primary)]">
                      {item.step}
                    </p>
                    <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      {item.detail}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>

          {(typeof toolLogsCount === "number" && toolLogsCount > 0) ||
          (toolLogs && toolLogs.length > 0) ? (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-default)]/70 pt-2 text-[11px] text-[var(--text-secondary)]">
              <Terminal className="h-3 w-3 text-[var(--accent)]" />
              <span className="font-semibold">Ringkasan alat:</span>
              {toolLogs && toolLogs.length > 0 ? (
                toolLogs.map((log) => (
                  <span
                    key={log.id}
                    className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-primary)]"
                  >
                    {log.toolName} ({log.executionDurationMs} ms)
                  </span>
                ))
              ) : (
                <span>{toolLogsCount} pemanggilan tool database terverifikasi</span>
              )}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function CalculatedStatsGrid({ stats }: { stats: AiCalculatedStats }) {
  const tiles: Array<{ label: string; value: string }> = [];

  if (stats.attendanceSummary) {
    const a = stats.attendanceSummary;
    tiles.push({
      label: "Tingkat Kehadiran",
      value: `${a.attendance_percentage ?? 0}%`,
    });
    tiles.push({
      label: "Total Rekaman",
      value: String(a.total_records ?? 0),
    });
    tiles.push({
      label: "Alpha / Terlambat",
      value: `${a.absent_count ?? 0} / ${a.late_count ?? 0}`,
    });
  }

  if (stats.classComparison) {
    const c = stats.classComparison;
    tiles.push({
      label: "Kelas Dibandingkan",
      value: String(c.total_classes ?? 0),
    });
    if (c.highest_attendance_class?.className) {
      tiles.push({
        label: "Tertinggi",
        value: `${c.highest_attendance_class.className} (${c.highest_attendance_class.attendance_percentage ?? 0}%)`,
      });
    }
    if (c.lowest_attendance_class?.className) {
      tiles.push({
        label: "Terendah",
        value: `${c.lowest_attendance_class.className} (${c.lowest_attendance_class.attendance_percentage ?? 0}%)`,
      });
    }
  }

  if (stats.anomalies) {
    tiles.push({
      label: "Indikasi Anomali",
      value: String(stats.anomalies.total_anomalies ?? 0),
    });
  }

  if (stats.epoinOverview) {
    const ep = stats.epoinOverview;
    tiles.push({
      label: "Poin Disetujui",
      value: String(ep.total_approved_records ?? 0),
    });
    tiles.push({
      label: "Antrean E-Poin / Banding",
      value: `${ep.pending_records_count ?? 0} / ${ep.pending_appeals_count ?? 0}`,
    });
    tiles.push({
      label: "Sanksi SP Aktif",
      value: String(ep.active_sanctions_count ?? 0),
    });
  }

  if (stats.classesSummary) {
    const cs = stats.classesSummary;
    tiles.push({
      label: "Total Kelas",
      value: String(cs.total_classes ?? 0),
    });
    tiles.push({
      label: "Total Siswa Terdaftar",
      value: String(cs.total_enrolled_students ?? 0),
    });
  }

  if (tiles.length === 0) return null;

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {tiles.map((tile) => (
        <div
          key={tile.label}
          className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)]/70 px-3 py-2"
        >
          <p className="text-[11px] text-[var(--text-secondary)]">
            {tile.label}
          </p>
          <p className="mt-0.5 font-mono text-xs font-bold text-[var(--text-primary)] tabular-nums sm:text-sm">
            {tile.value}
          </p>
        </div>
      ))}
    </div>
  );
}

export function AiWorkspace({
  userId,
  userName,
  roleCode,
  userRoleLabel,
  ownUsage,
}: AiWorkspaceProps) {
  const queryClient = useQueryClient();
  const userScopeKey = userId ?? "default";
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    null,
  );

  useEffect(() => {
    setSelectedSessionId(null);
  }, [userScopeKey]);
  const [sessionViewTab, setSessionViewTab] = useState<SessionViewTab>("CHAT");
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [promptInput, setPromptInput] = useState("");
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [sendErrorMessage, setSendErrorMessage] = useState<string | null>(null);
  const [swipedSessionId, setSwipedSessionId] = useState<string | null>(null);
  const [removingSessionIds, setRemovingSessionIds] = useState<string[]>([]);
  const [dismissingApprovalIds, setDismissingApprovalIds] = useState<string[]>([]);
  const pointerSwipeRef = useRef<{ id: string; startX: number; moved: boolean } | null>(null);
  const [agentModeActive, setAgentModeActive] = useState(false);
  const [showDataDrawer, setShowDataDrawer] = useState(false);
  const [attachedData, setAttachedData] = useState("");
  const [isRecordingVn, setIsRecordingVn] = useState(false);
  const [vnSeconds, setVnSeconds] = useState(0);
  const [vnTranscribing, setVnTranscribing] = useState(false);

  const threadEndRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);
  const speechHadTranscriptRef = useRef<boolean>(false);
  const vnTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const agentModeQuery = useQuery<{
    enabled: boolean;
    allowedRoles: string[];
    allowedForCurrentUser: boolean;
  }>({
    queryKey: ["ai-agent-mode"],
    queryFn: async () => {
      try {
        const res = await fetch("/api/v1/server-monitor/agent-mode");
        if (!res.ok) {
          return {
            enabled: false,
            allowedRoles: [],
            allowedForCurrentUser: false,
          };
        }
        const json = await res.json();
        return (
          json?.data ?? {
            enabled: false,
            allowedRoles: [],
            allowedForCurrentUser: false,
          }
        );
      } catch {
        return {
          enabled: false,
          allowedRoles: [],
          allowedForCurrentUser: false,
        };
      }
    },
    refetchInterval: 30_000,
  });

  const canUseAgentMode = Boolean(agentModeQuery.data?.allowedForCurrentUser);

  useEffect(() => {
    if (!canUseAgentMode && agentModeActive) {
      setAgentModeActive(false);
    }
  }, [canUseAgentMode, agentModeActive]);

  useEffect(() => {
    return () => {
      if (vnTimerRef.current) clearInterval(vnTimerRef.current);
      speechRecRef.current?.stop();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const sessionsQuery = useQuery({
    queryKey: ["ai-sessions", userScopeKey],
    queryFn: () =>
      fetchAiPaginated<AiSessionItem>("/api/v1/ai/sessions?limit=30"),
  });

  const pendingApprovalsQuery = useQuery<AiApprovalItem[]>({
    queryKey: ["ai-approvals", "pending", userScopeKey],
    queryFn: async () => {
      try {
        const res = await fetch("/api/v1/ai/approvals?status=PENDING&limit=10");
        if (!res.ok) return [];
        const json = await res.json();
        return Array.isArray(json?.data) ? (json.data as AiApprovalItem[]) : [];
      } catch {
        return [];
      }
    },
    refetchInterval: 20_000,
  });

  const sessions = (sessionsQuery.data?.items ?? []).filter(
    (s) => !removingSessionIds.includes(s.id),
  );
  const activeSessionId =
    selectedSessionId ??
    sessions.find((s) => s.status !== "CANCELLED")?.id ??
    sessions[0]?.id ??
    null;

  const detailQuery = useQuery({
    queryKey: ["ai-session-detail", userScopeKey, activeSessionId],
    queryFn: () =>
      fetchAiJson<AiSessionDetailData>(
        `/api/v1/ai/sessions/${activeSessionId}`,
      ),
    enabled: Boolean(activeSessionId),
  });

  const activeSession = detailQuery.data?.session ??
    sessions.find((s) => s.id === activeSessionId) ??
    null;

  const messages = detailQuery.data?.messages ?? [];
  const tasks = detailQuery.data?.tasks ?? [];
  const toolLogs = detailQuery.data?.toolLogs ?? [];
  const sessionApprovals = detailQuery.data?.approvals ?? [];

  useEffect(() => {
    if (sessionViewTab === "CHAT" && (messages.length > 0 || pendingPrompt)) {
      threadEndRef.current?.scrollIntoView?.({ behavior: "smooth" });
    }
  }, [messages.length, pendingPrompt, sessionViewTab]);

  const invalidateWorkspace = (sessionId?: string | null) => {
    queryClient.invalidateQueries({ queryKey: ["ai-sessions"] });
    queryClient.invalidateQueries({ queryKey: ["ai-overview"] });
    queryClient.invalidateQueries({ queryKey: ["ai-approvals"] });
    queryClient.invalidateQueries({ queryKey: ["ai-audit"] });
    if (sessionId) {
      queryClient.invalidateQueries({
        queryKey: ["ai-session-detail", userScopeKey, sessionId],
      });
    }
  };

  const createSessionMutation = useMutation({
    mutationFn: () =>
      fetchAiJson<AiSessionItem>("/api/v1/ai/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    onSuccess: (created) => {
      setSelectedSessionId(created.id);
      setSessionViewTab("CHAT");
      setMobileDrawerOpen(false);
      setSendErrorMessage(null);
      setLastFailedPrompt(null);
      invalidateWorkspace(created.id);
    },
    onError: (err: Error) => {
      toast.error("Gagal membuat sesi AI", err.message);
    },
  });

  const restoreSessionMutation = useMutation({
    mutationFn: (sessionId: string) =>
      fetchAiJson<AiSessionItem>(`/api/v1/ai/sessions/${sessionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hiddenFromUser: false }),
      }),
    onSuccess: (restored) => {
      setRemovingSessionIds((prev) => prev.filter((id) => id !== restored.id));
      setSelectedSessionId(restored.id);
      toast.success("Riwayat chat dipulihkan", `"${restored.title}" dikembalikan ke daftar Anda.`);
      invalidateWorkspace(restored.id);
    },
    onError: (err: Error) => {
      toast.error("Gagal memulihkan riwayat", err.message);
    },
  });

  const hideSessionMutation = useMutation({
    mutationFn: (sess: AiSessionItem) =>
      fetchAiJson<AiSessionItem>(`/api/v1/ai/sessions/${sess.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hiddenFromUser: true }),
      }),
    onSuccess: (_hidden, sess) => {
      setSwipedSessionId(null);
      if (activeSessionId === sess.id) {
        setSelectedSessionId(null);
      }
      invalidateWorkspace(sess.id);
      toast.info(
        "Riwayat chat dihapus",
        `"${sess.title}" dihapus dari layar Anda.`,
        {
          durationMs: 7000,
          action: {
            label: "Urungkan",
            onClick: () => restoreSessionMutation.mutate(sess.id),
          },
        },
      );
    },
    onError: (err: Error, sess) => {
      setRemovingSessionIds((prev) => prev.filter((id) => id !== sess.id));
      toast.error("Gagal menghapus riwayat chat", err.message);
    },
  });

  const triggerInstantHideSession = (sess: AiSessionItem) => {
    setSwipedSessionId(null);
    setRemovingSessionIds((prev) => (prev.includes(sess.id) ? prev : [...prev, sess.id]));
    setTimeout(() => {
      hideSessionMutation.mutate(sess);
    }, 160);
  };

  const bulkRestoreSessionsMutation = useMutation({
    mutationFn: (sessionIds: string[]) =>
      fetchAiJson<{ updatedCount: number }>("/api/v1/ai/sessions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionIds, hiddenFromUser: false }),
      }),
    onSuccess: (res, sessionIds) => {
      setRemovingSessionIds((prev) =>
        prev.filter((id) => !sessionIds.includes(id)),
      );
      toast.success(
        "Riwayat chat dipulihkan",
        `${res.updatedCount} sesi dikembalikan ke layar Anda.`,
      );
      invalidateWorkspace(activeSessionId);
    },
    onError: (err: Error) => {
      toast.error("Gagal memulihkan semua riwayat", err.message);
    },
  });

  const bulkHideSessionsMutation = useMutation({
    mutationFn: (sessionIds: string[]) =>
      fetchAiJson<{ updatedCount: number }>("/api/v1/ai/sessions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionIds, hiddenFromUser: true }),
      }),
    onSuccess: (res, sessionIds) => {
      setSwipedSessionId(null);
      setSelectedSessionId(null);
      invalidateWorkspace(null);
      toast.info(
        "Riwayat chat dibersihkan",
        `${res.updatedCount} percakapan dihapus dari layar (tetap tercatat di Server Ops).`,
        {
          durationMs: 7000,
          action: {
            label: "Urungkan",
            onClick: () => bulkRestoreSessionsMutation.mutate(sessionIds),
          },
        },
      );
    },
    onError: (err: Error, sessionIds) => {
      setRemovingSessionIds((prev) =>
        prev.filter((id) => !sessionIds.includes(id)),
      );
      toast.error("Gagal membersihkan riwayat", err.message);
    },
  });

  const triggerBulkClearSessions = () => {
    const ids = sessions.map((s) => s.id);
    if (ids.length === 0) return;
    setRemovingSessionIds((prev) => Array.from(new Set([...prev, ...ids])));
    setTimeout(() => {
      bulkHideSessionsMutation.mutate(ids);
    }, 170);
  };

  const [actingApprovalId, setActingApprovalId] = useState<string | null>(null);

  const inlineApproveMutation = useMutation({
    mutationFn: async (approvalId: string) => {
      setActingApprovalId(approvalId);
      return fetchAiJson(`/api/v1/ai/approvals/${approvalId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
    },
    onSuccess: (_res, approvalId) => {
      setDismissingApprovalIds((prev) =>
        prev.includes(approvalId) ? prev : [...prev, approvalId],
      );
      toast.success(
        "Akses diizinkan & dijalankan",
        "Tindakan diterapkan & tercatat di log audit Server Ops.",
      );
      setTimeout(() => {
        setDismissingApprovalIds((prev) => prev.filter((id) => id !== approvalId));
        invalidateWorkspace(activeSessionId);
      }, 190);
    },
    onError: (err: Error) => {
      toast.error("Gagal mengeksekusi tindakan", err.message);
    },
    onSettled: () => setActingApprovalId(null),
  });

  const inlineRejectMutation = useMutation({
    mutationFn: async (approvalId: string) => {
      setActingApprovalId(approvalId);
      return fetchAiJson(`/api/v1/ai/approvals/${approvalId}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: "Ditolak dari notifikasi permintaan akses di kolom chat",
        }),
      });
    },
    onSuccess: (_res, approvalId) => {
      setDismissingApprovalIds((prev) =>
        prev.includes(approvalId) ? prev : [...prev, approvalId],
      );
      toast.info("Permintaan akses ditolak");
      setTimeout(() => {
        setDismissingApprovalIds((prev) => prev.filter((id) => id !== approvalId));
        invalidateWorkspace(activeSessionId);
      }, 190);
    },
    onError: (err: Error) => {
      toast.error("Gagal membatalkan tindakan", err.message);
    },
    onSettled: () => setActingApprovalId(null),
  });

  const sendPromptMutation = useMutation({
    mutationFn: async (params: {
      prompt: string;
      targetSessionId?: string | null;
      agentMode?: boolean;
      attachedData?: string;
    }) => {
      let targetId = params.targetSessionId;
      if (!targetId) {
        const created = await fetchAiJson<AiSessionItem>("/api/v1/ai/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        targetId = created.id;
        setSelectedSessionId(created.id);
      }

      const bodyPayload: Record<string, unknown> = { prompt: params.prompt };
      if (params.agentMode) {
        bodyPayload.agentMode = true;
      }
      if (params.attachedData && params.attachedData.trim().length > 0) {
        bodyPayload.attachedData = params.attachedData.trim();
      }

      const detail = await fetchAiJson<AiSessionDetailData>(
        `/api/v1/ai/sessions/${targetId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(bodyPayload),
        },
      );
      return detail;
    },
    onSuccess: (detail) => {
      setSendErrorMessage(null);
      setLastFailedPrompt(null);
      setSelectedSessionId(detail.session.id);
      queryClient.setQueryData(
        ["ai-session-detail", userScopeKey, detail.session.id],
        detail,
      );
      invalidateWorkspace(detail.session.id);
    },
    onError: (err: Error, variables) => {
      setSendErrorMessage(err.message);
      setLastFailedPrompt(variables.prompt);
      toast.error("Gagal memproses pesan AI", err.message);
    },
    onSettled: () => {
      setPendingPrompt(null);
    },
  });

  const handleSend = (rawPrompt?: string) => {
    const trimmed = (rawPrompt ?? promptInput).trim();
    if (!trimmed || sendPromptMutation.isPending) return;

    const targetId =
      activeSession && activeSession.status !== "CANCELLED"
        ? activeSession.id
        : null;

    if (!rawPrompt) {
      setPromptInput("");
    }
    const dataToAttach = agentModeActive ? attachedData.trim() : "";
    setPendingPrompt(trimmed);
    setSendErrorMessage(null);
    sendPromptMutation.mutate({
      prompt: trimmed,
      targetSessionId: targetId,
      ...(agentModeActive ? { agentMode: true } : {}),
      ...(dataToAttach ? { attachedData: dataToAttach } : {}),
    });
  };

  const stopVoiceNote = () => {
    setIsRecordingVn(false);
    if (vnTimerRef.current) {
      clearInterval(vnTimerRef.current);
      vnTimerRef.current = null;
    }
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // Ignore stop race
      }
      speechRecRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
  };

  const startVoiceNote = async () => {
    if (isRecordingVn) {
      stopVoiceNote();
      return;
    }
    if (typeof window === "undefined") return;

    speechHadTranscriptRef.current = false;
    setVnSeconds(0);
    setIsRecordingVn(true);
    vnTimerRef.current = setInterval(() => {
      setVnSeconds((prev) => prev + 1);
    }, 1000);

    // 1. Live Web Speech API dictation (instant Indonesian preview if supported)
    type SpeechRecCtor = new () => {
      lang: string;
      continuous: boolean;
      interimResults: boolean;
      onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void) | null;
      onerror: (() => void) | null;
      start: () => void;
      stop: () => void;
    };
    const w = window as unknown as {
      SpeechRecognition?: SpeechRecCtor;
      webkitSpeechRecognition?: SpeechRecCtor;
    };
    const RecCtor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (RecCtor) {
      try {
        const rec = new RecCtor();
        rec.lang = "id-ID";
        rec.continuous = true;
        rec.interimResults = true;
        const baseText = promptInput.trim();
        rec.onresult = (ev) => {
          const collected: string[] = [];
          for (let i = 0; i < ev.results.length; i++) {
            const chunk = ev.results[i]?.[0]?.transcript ?? "";
            if (chunk) collected.push(chunk);
          }
          const combined = collected.join(" ").trim();
          if (combined) {
            speechHadTranscriptRef.current = true;
            setPromptInput(baseText ? `${baseText} ${combined}` : combined);
          }
        };
        rec.onerror = () => {
          // Audio recorder fallback continues seamlessly
        };
        rec.start();
        speechRecRef.current = rec;
      } catch {
        speechRecRef.current = null;
      }
    }

    // 2. MediaRecorder fallback / Gemini Audio Transcription when Web Speech returns nothing
    if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        audioChunksRef.current = [];
        const recorder = new MediaRecorder(stream);
        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            audioChunksRef.current.push(e.data);
          }
        };
        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          if (speechHadTranscriptRef.current || audioChunksRef.current.length === 0) {
            return;
          }
          const blob = new Blob(audioChunksRef.current, {
            type: recorder.mimeType || "audio/webm",
          });
          setVnTranscribing(true);
          try {
            const dataUrl = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result ?? ""));
              reader.onerror = () => reject(new Error("Gagal membaca audio VN"));
              reader.readAsDataURL(blob);
            });
            const res = await fetch("/api/v1/ai/voice-transcribe", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                audioBase64: dataUrl,
                mimeType: blob.type || "audio/webm",
                locale: "id",
              }),
            });
            const json = await res.json();
            if (!res.ok || !json.success) {
              throw new Error(json.error?.message ?? "Gagal transkripsi VN");
            }
            const tText = String(json.data?.transcript ?? "").trim();
            if (tText) {
              setPromptInput((prev) => (prev.trim() ? `${prev.trim()} ${tText}` : tText));
            }
          } catch (err) {
            toast.error(
              "Voice Note gagal ditranskripsi",
              err instanceof Error ? err.message : "Periksa izin mikrofon",
            );
          } finally {
            setVnTranscribing(false);
          }
        };
        recorder.start();
        mediaRecorderRef.current = recorder;
      } catch {
        if (!speechRecRef.current) {
          stopVoiceNote();
          toast.error(
            "Mikrofon tidak diizinkan",
            "Aktifkan izin mikrofon browser untuk menggunakan fitur Voice Note (VN).",
          );
        }
      }
    } else if (!speechRecRef.current) {
      stopVoiceNote();
      toast.error(
        "Voice Note tidak didukung browser ini",
        "Gunakan Chrome/Edge terbaru dengan akses mikrofon aktif.",
      );
    }
  };

  const handleDataFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      setAttachedData(txt.slice(0, 7500));
      toast.success("Data dilampirkan untuk Agent Mode", `${file.name} siap diproses AI.`);
    } catch {
      toast.error("Gagal membaca file lampiran", "Gunakan file teks/CSV (.txt, .csv, .json).");
    } finally {
      e.target.value = "";
    }
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col">
      <div className="border-b border-[var(--border-default)] p-3">
        <button
          type="button"
          onClick={() => createSessionMutation.mutate()}
          disabled={createSessionMutation.isPending}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-3.5 py-2.5 text-xs font-bold text-[var(--accent-foreground)] shadow-xs transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-60"
        >
          {createSessionMutation.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          Chat Baru
        </button>
        <div className="mt-2.5 flex items-center justify-between gap-2 px-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            Riwayat Chat Anda
          </p>
          {sessions.length > 1 ? (
            <button
              type="button"
              disabled={bulkHideSessionsMutation.isPending}
              onClick={triggerBulkClearSessions}
              className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-red-600 transition-colors hover:bg-red-500/10 dark:text-red-400"
              title="Hapus semua riwayat di layar (dapat diurungkan)"
            >
              Bersihkan
            </button>
          ) : (
            <span className="text-[10px] text-[var(--text-secondary)]">
              Geser kiri hapus
            </span>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {sessionsQuery.isLoading ? (
          <div className="space-y-2 p-1">
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
          </div>
        ) : sessionsQuery.error ? (
          <ErrorBanner
            title="Daftar sesi gagal dimuat"
            message={sessionsQuery.error.message}
            onRetry={() => sessionsQuery.refetch()}
          />
        ) : sessions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border-default)] p-3.5 text-center text-xs text-[var(--text-secondary)]">
            Belum ada riwayat chat di layar ini. Klik <strong>Chat Baru</strong> atau pilih perintah di kanan.
          </div>
        ) : (
          sessions.map((sess) => {
            const isSelected = sess.id === activeSessionId;
            const isSwiped = swipedSessionId === sess.id;
            const isLeaving = removingSessionIds.includes(sess.id);
            const statusMeta = SESSION_STATUS_META[sess.status] ?? {
              label: sess.status,
              className:
                "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
            };

            return (
              <div
                key={sess.id}
                onPointerDown={(e) => {
                  pointerSwipeRef.current = {
                    id: sess.id,
                    startX: e.clientX,
                    moved: false,
                  };
                }}
                onPointerMove={(e) => {
                  const activeSwipe = pointerSwipeRef.current;
                  if (!activeSwipe || activeSwipe.id !== sess.id) return;
                  const dx = e.clientX - activeSwipe.startX;
                  if (dx < -28) {
                    activeSwipe.moved = true;
                    setSwipedSessionId(sess.id);
                  } else if (dx > 20 && isSwiped) {
                    activeSwipe.moved = true;
                    setSwipedSessionId(null);
                  }
                }}
                onPointerUp={(e) => {
                  const activeSwipe = pointerSwipeRef.current;
                  if (activeSwipe && activeSwipe.id === sess.id) {
                    const dx = e.clientX - activeSwipe.startX;
                    if (dx <= -95) {
                      triggerInstantHideSession(sess);
                    }
                  }
                  pointerSwipeRef.current = null;
                }}
                className={cn(
                  "group relative overflow-hidden rounded-xl border transition-colors touch-pan-y",
                  isLeaving && "animate-blow-out pointer-events-none",
                  isSelected
                    ? "border-[var(--accent)]/60 bg-[var(--accent-soft)]/70"
                    : "border-transparent hover:border-[var(--border-default)] hover:bg-[var(--bg-subtle)]",
                )}
              >
                {/* Red swipe-reveal trash background */}
                <div
                  className={cn(
                    "flex items-center justify-between gap-1.5 px-2.5 py-2 transition-transform duration-200 ease-out",
                    isSwiped && "-translate-x-10",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (pointerSwipeRef.current?.moved) return;
                      if (isSwiped) {
                        setSwipedSessionId(null);
                        return;
                      }
                      setSelectedSessionId(sess.id);
                      setMobileDrawerOpen(false);
                      setSendErrorMessage(null);
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {sess.title}
                    </p>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[var(--text-secondary)]">
                      <span
                        className={cn(
                          "rounded-full border px-1.5 py-0 text-[9px] font-semibold",
                          statusMeta.className,
                        )}
                      >
                        {statusMeta.label}
                      </span>
                      <span className="truncate font-mono tabular-nums">
                        {formatAiDateTime(sess.updatedAt)}
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    aria-label={`Hapus riwayat sesi ${sess.title}`}
                    title="Hapus dari layar (dapat diurungkan)"
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerInstantHideSession(sess);
                    }}
                    className={cn(
                      "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#EF4444] text-white shadow-2xs transition-all duration-150 hover:bg-red-600 active:scale-90",
                      isSwiped
                        ? "opacity-100 translate-x-10"
                        : "opacity-0 group-hover:opacity-100 focus:opacity-100",
                    )}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Compact User & Usage Accumulation Footer (terinspirasi sidebar kiri bersih) */}
      <div className="border-t border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-2.5">
        {ownUsage && (
          <div className="mb-2 rounded-xl border border-[var(--accent)]/25 bg-[var(--accent-soft)]/50 px-2.5 py-2">
            <div className="flex items-center justify-between gap-1 text-[10px] font-bold text-[var(--accent)]">
              <span>Pemakaian Akun Anda</span>
              <span className="font-mono tabular-nums">{ownUsage.toolSuccessRate}% tool</span>
            </div>
            <p className="mt-0.5 font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
              {ownUsage.totalSessions} sesi • {ownUsage.totalUserPrompts} prompt • {ownUsage.totalToolRuns} tool
            </p>
          </div>
        )}
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
              {userName ?? "Akun EduCore"}
            </p>
            <p className="flex items-center gap-1 truncate text-[10px] text-[var(--text-secondary)]">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {userRoleLabel ?? "Online"}
            </p>
          </div>
          <span className="shrink-0 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[9px] font-bold text-[var(--text-secondary)]">
            v1
          </span>
        </div>
      </div>
    </div>
  );

  const approvalById = new Map<string, AiApprovalItem>();
  for (const appr of sessionApprovals) {
    approvalById.set(appr.id, appr);
  }
  const executedSessionApprovals = sessionApprovals.filter(
    (a) => a.status === "EXECUTED",
  );

  const renderAssistantMessage = (msg: AiMessageItem, isLastAssistant: boolean) => {
    const meta = msg.metadata ?? {};
    const verifiedFacts = Array.isArray(meta.verifiedFacts)
      ? meta.verifiedFacts
      : [];
    const calculatedStats = meta.calculatedStats ?? null;
    const interpretation =
      typeof meta.interpretation === "string" && meta.interpretation.trim()
        ? meta.interpretation
        : msg.content;
    const reports = Array.isArray(meta.reports) ? meta.reports : [];
    const pendingList = Array.isArray(meta.pendingApprovals)
      ? meta.pendingApprovals
      : [];
    const executedMetaList = Array.isArray(meta.executedActions)
      ? meta.executedActions
      : [];
    const reasoningSteps = Array.isArray(meta.reasoningSteps)
      ? meta.reasoningSteps
      : [];
    const reasoningDurationMs =
      typeof meta.reasoningDurationMs === "number"
        ? meta.reasoningDurationMs
        : undefined;

    // Show executed approvals linked to this session on the latest assistant message if metadata.executedActions was empty at creation time
    const executedFromApprovals =
      isLastAssistant && executedMetaList.length === 0
        ? executedSessionApprovals
        : [];

    const normalize = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
    const joinedFacts = normalize(verifiedFacts.join(" "));
    const showVerifiedFacts =
      verifiedFacts.length > 0 &&
      joinedFacts !== normalize(interpretation);

    return (
      <div className="flex items-start gap-3">
        <div className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] sm:flex">
          <Bot className="h-4 w-4" />
        </div>

        <div className="min-w-0 flex-1 space-y-3 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-xs">
          {/* Header metadata */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] pb-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-[var(--text-primary)]">
                EduCore AI
              </span>
              {meta.providerMode && (
                <span
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                    getProviderBadgeInfo(meta.providerMode).className,
                  )}
                >
                  {getProviderBadgeInfo(meta.providerMode).shortLabel}
                </span>
              )}
              {typeof meta.toolLogsCount === "number" && (
                <span className="font-mono text-[10px] text-[var(--text-secondary)] tabular-nums">
                  {meta.toolLogsCount} tool dijalankan
                </span>
              )}
            </div>
            <span className="font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
              {formatAiDateTime(msg.createdAt)}
            </span>
          </div>

          {meta.injectionBlocked && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
              <span>
                Permintaan diblokir oleh kebijakan keamanan prompt injection &amp;
                RBAC EduCore AI.
              </span>
            </div>
          )}

          {meta.quotaExhausted && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                Kuota token EduCore-AI v1 telah habis — notifikasi darurat telah
                dikirim ke akun Server &amp; Admin. Layanan AI ditutup sementara.
              </span>
            </div>
          )}

          {/* Live EduAI Celebration / Security Mascot Clip on latest or flagged answer */}
          {(isLastAssistant || meta.injectionBlocked || meta.quotaExhausted) && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 p-2.5">
              <video
                data-testid="ai-mascot-video"
                src={
                  meta.injectionBlocked || meta.quotaExhausted
                    ? "/videos/educore-alert.mp4"
                    : "/videos/educore-thinking.mp4"
                }
                autoPlay
                loop
                muted
                playsInline
                className="h-20 w-36 shrink-0 rounded-lg border border-[var(--border-default)] bg-slate-950 object-cover shadow-xs"
              />
              <div className="min-w-0 flex-1 text-xs">
                <p className="font-bold text-[var(--text-primary)]">
                  {meta.injectionBlocked
                    ? "Peringatan Keamanan: Permintaan Ditolak & Dilaporkan ke Wali Kelas + Admin"
                    : meta.quotaExhausted
                      ? "EduCore AI Ditutup Sementara — Kuota Token Habis"
                      : "EduCore AI Menemukan Jawaban"}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {meta.injectionBlocked
                    ? "Sistem keamanan aktif mencatat upaya pengabaian kebijakan ke AI Security Alert."
                    : meta.quotaExhausted
                      ? "Notifikasi gangguan kuota telah dikirim ke Akun Server (/server-monitor) & Admin."
                      : typeof meta.toolLogsCount === "number" && meta.toolLogsCount > 0
                        ? "Hasil di bawah disusun dari data terverifikasi database EduCore Suite."
                        : "Panduan & jawaban operasional langsung dari EduCore AI SMK Nusantara Jakarta."}
                </p>
              </div>
            </div>
          )}

          {/* Collapsible Proses Penalaran */}
          {reasoningSteps.length > 0 && (
            <ReasoningAccordion
              steps={reasoningSteps}
              durationMs={reasoningDurationMs}
              toolLogsCount={meta.toolLogsCount}
              toolLogs={isLastAssistant ? toolLogs : undefined}
            />
          )}

          {/* 1. Fakta Database Terverifikasi */}
          {showVerifiedFacts && (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[#10B981]">
                <Database className="h-3.5 w-3.5" />
                Fakta Database Terverifikasi
              </p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-[var(--text-primary)]">
                {verifiedFacts.map((fact, idx) => (
                  <li key={idx}>{fact}</li>
                ))}
              </ul>
            </div>
          )}

          {/* 2. Statistik Terhitung */}
          {calculatedStats && (
            <div className="space-y-1.5">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                <Calculator className="h-3.5 w-3.5 text-[var(--accent)]" />
                Statistik Terhitung
              </p>
              <CalculatedStatsGrid stats={calculatedStats} />
            </div>
          )}

          {/* 3. Interpretasi AI */}
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
              Interpretasi AI
            </p>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-primary)]">
              {interpretation}
            </p>
          </div>

          {/* 4. Laporan Terstruktur */}
          {reports.length > 0 && (
            <div className="space-y-3 pt-1">
              {reports.map((rep, idx) => (
                <ReportPreviewCard key={idx} report={rep} />
              ))}
            </div>
          )}

          {/* 5. Menunggu Persetujuan / Permintaan Akses */}
          {pendingList.length > 0 && (
            <div className="animate-blow-in rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-200">
                  <Clock className="h-3.5 w-3.5 text-[#F59E0B]" />
                  Menunggu Izin Eksekusi EduCore AI
                </p>
              </div>

              <div className="mt-2 space-y-2">
                {pendingList.map((appr) => {
                  const live = approvalById.get(appr.id);
                  const liveStatus = live?.status ?? appr.status;
                  const statusMeta = APPROVAL_STATUS_META[liveStatus] ?? {
                    label: liveStatus,
                    className:
                      "border-amber-500/30 bg-amber-500/15 text-[#F59E0B]",
                  };
                  const isBusy =
                    (inlineApproveMutation.isPending ||
                      inlineRejectMutation.isPending) &&
                    actingApprovalId === appr.id;
                  return (
                    <div
                      key={appr.id}
                      className="flex flex-col gap-2.5 rounded-lg border border-amber-500/20 bg-[var(--bg-surface)] px-3 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-[var(--text-primary)]">
                            {appr.actionTitle}
                          </span>
                          <span
                            className={cn(
                              "shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                              statusMeta.className,
                            )}
                          >
                            {statusMeta.label}
                          </span>
                        </div>
                        {appr.explanation && (
                          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                            {appr.explanation}
                          </p>
                        )}
                      </div>

                      {liveStatus === "PENDING" && (
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={
                              inlineApproveMutation.isPending ||
                              inlineRejectMutation.isPending
                            }
                            onClick={() => inlineApproveMutation.mutate(appr.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-xs transition-colors hover:bg-emerald-700 disabled:opacity-60"
                          >
                            {isBusy && inlineApproveMutation.isPending ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <CheckCircle2 className="h-3 w-3" />
                            )}
                            {appr.actionType === "CREATE_EJOURNAL"
                              ? "Terbitkan"
                              : appr.actionType === "CREATE_EPOIN_BATCH"
                                ? "Setujui & Masukkan Poin"
                                : "Setujui & Jalankan"}
                          </button>
                          <button
                            type="button"
                            disabled={
                              inlineApproveMutation.isPending ||
                              inlineRejectMutation.isPending
                            }
                            onClick={() => inlineRejectMutation.mutate(appr.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-500/35 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-red-600 transition-colors hover:bg-red-500/20 disabled:opacity-60 dark:text-red-300"
                          >
                            <X className="h-3 w-3" />
                            Tolak
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 6. Aksi Dieksekusi */}
          {(executedMetaList.length > 0 || executedFromApprovals.length > 0) && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[#10B981]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Aksi Dieksekusi
              </p>
              <div className="mt-2 space-y-1.5">
                {executedMetaList.map((act, idx) => (
                  <div
                    key={act.id ?? idx}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--bg-surface)] px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-[var(--text-primary)]">
                      {act.actionTitle ?? act.actionType ?? "Tindakan AI"}
                    </span>
                    {act.executedAt && (
                      <span className="font-mono text-[11px] text-[#10B981] tabular-nums">
                        {formatAiDateTime(act.executedAt)}
                      </span>
                    )}
                  </div>
                ))}
                {executedFromApprovals.map((act) => (
                  <div
                    key={act.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--bg-surface)] px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-[var(--text-primary)]">
                      {act.actionTitle}
                    </span>
                    <span className="font-mono text-[11px] text-[#10B981] tabular-nums">
                      Dieksekusi {formatAiDateTime(act.executedAt)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Quick TaskTimeline link */}
          {isLastAssistant && tasks.length > 0 && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setSessionViewTab("TIMELINE")}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] hover:underline"
              >
                <Terminal className="h-3.5 w-3.5" />
                Lihat Timeline Eksekusi ({tasks.length} langkah •{" "}
                {toolLogs.length} tool) →
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  const lastAssistantId = [...messages]
    .reverse()
    .find((m) => m.role === "ASSISTANT")?.id;

  return (
    <div className="flex h-[calc(100vh-11rem)] min-h-[540px] max-h-[820px] flex-col overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xs md:flex-row">
      {/* Desktop Conversation Sidebar */}
      <aside className="hidden h-full w-64 shrink-0 overflow-hidden border-r border-[var(--border-default)] bg-[var(--bg-canvas)]/35 md:flex md:flex-col">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer Sheet */}
      {mobileDrawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Daftar Sesi EduCore AI"
          className="fixed inset-0 z-50 flex md:hidden"
        >
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative z-10 flex h-full w-[min(20rem,calc(100vw-3rem))] flex-col bg-[var(--bg-surface)] shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--border-default)] px-3.5 py-2.5">
              <span className="font-display text-sm font-bold text-[var(--text-primary)]">
                EduCore AI
              </span>
              <button
                type="button"
                aria-label="Tutup daftar sesi"
                onClick={() => setMobileDrawerOpen(false)}
                className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1">{renderSidebarContent()}</div>
          </div>
        </div>
      )}

      {/* Main Conversation Panel */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Session Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] md:hidden"
            >
              <PanelLeftOpen className="h-3.5 w-3.5" />
              Sesi
            </button>
            <div className="min-w-0">
              <h2 className="truncate font-display text-sm font-bold text-[var(--text-primary)] sm:text-base">
                {activeSession ? activeSession.title : "Asisten EduCore AI"}
              </h2>
              {activeSession && (
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                  <span
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                      (SESSION_STATUS_META[activeSession.status] ?? {
                        className:
                          "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
                      }).className,
                    )}
                  >
                    {(
                      SESSION_STATUS_META[activeSession.status] ?? {
                        label: activeSession.status,
                      }
                    ).label}
                  </span>
                  <span>•</span>
                  <span>
                    {getProviderBadgeInfo(activeSession.providerMode).label}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Toggle Percakapan / Timeline Tugas */}
          <div
            role="tablist"
            aria-label="Tampilan sesi AI"
            className="inline-flex rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={sessionViewTab === "CHAT"}
              onClick={() => setSessionViewTab("CHAT")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors",
                sessionViewTab === "CHAT"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
              )}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Percakapan
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sessionViewTab === "TIMELINE"}
              onClick={() => setSessionViewTab("TIMELINE")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors",
                sessionViewTab === "TIMELINE"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
              )}
            >
              <Terminal className="h-3.5 w-3.5" />
              Timeline
              {tasks.length > 0 && (
                <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-0.2 font-mono text-[10px] text-[var(--accent)] tabular-nums">
                  {tasks.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Thread or Timeline Body */}
        <div className="flex-1 overflow-y-auto bg-[var(--bg-canvas)]/40 p-4 sm:p-5">
          {activeSessionId && detailQuery.isLoading ? (
            <div className="space-y-3">
              <CardSkeleton />
              <CardSkeleton />
            </div>
          ) : activeSessionId && detailQuery.error ? (
            <ErrorBanner
              title="Detail sesi gagal dimuat"
              message={detailQuery.error.message}
              onRetry={() => detailQuery.refetch()}
            />
          ) : sessionViewTab === "TIMELINE" ? (
            <TaskTimeline tasks={tasks} toolLogs={toolLogs} />
          ) : messages.length === 0 && !sendPromptMutation.isPending ? (
            <div className="animate-blow-in mx-auto flex h-full max-w-2xl flex-col items-center justify-center py-4 text-center">
              <div className="mb-3 flex size-11 items-center justify-center rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--accent)]">
                <Bot className="h-5 w-5" />
              </div>
              <h3 className="font-display text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
                Halo, {userName ? userName.split(" ")[0] : "Rekan EduCore"}.
              </h3>
              <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)] sm:text-sm">
                Pilih perintah operasional di bawah atau ketik instruksi langsung untuk analisis absensi, E-Poin, jadwal, maupun Agent Mode.
              </p>

              <div className="mt-5 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                {SUGGESTED_PROMPTS.map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={sendPromptMutation.isPending}
                    onClick={() => handleSend(item.prompt)}
                    title={item.prompt}
                    className="flex items-center justify-between gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-left text-xs font-semibold text-[var(--text-primary)] transition-all hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/35 active:scale-[0.99] disabled:opacity-60"
                  >
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      <span className="truncate">{item.title}</span>
                    </span>
                    <span className="shrink-0 rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                      {item.lang}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {messages.map((msg) => {
                if (msg.role === "USER") {
                  return (
                    <div key={msg.id} className="animate-blow-in flex justify-end">
                      <div className="max-w-2xl rounded-2xl rounded-tr-sm bg-[var(--accent)] px-4 py-3 text-sm text-[var(--accent-foreground)] shadow-xs">
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                        {msg.metadata?.injectionFlagged && (
                          <p className="mt-1.5 flex items-center gap-1 text-[11px] opacity-90">
                            <AlertTriangle className="h-3 w-3" />
                            Bagian instruksi tidak aman disanitasi sebelum
                            diproses.
                          </p>
                        )}
                        <p className="mt-1 text-right font-mono text-[10px] opacity-80 tabular-nums">
                          {formatAiDateTime(msg.createdAt)}
                        </p>
                      </div>
                    </div>
                  );
                }

                return (
                  <React.Fragment key={msg.id}>
                    {renderAssistantMessage(msg, msg.id === lastAssistantId)}
                  </React.Fragment>
                );
              })}

              {sendPromptMutation.isPending && (
                <>
                  {pendingPrompt && (
                    <div className="flex justify-end">
                      <div className="max-w-2xl rounded-2xl rounded-tr-sm bg-[var(--accent)] px-4 py-3 text-sm text-[var(--accent-foreground)] shadow-xs">
                        <p className="whitespace-pre-wrap">{pendingPrompt}</p>
                      </div>
                    </div>
                  )}
                  <AiThinkingCard />
                </>
              )}

              <div ref={threadEndRef} />
            </div>
          )}
        </div>

        {/* Inline Permintaan Akses Notification Above Chat Composer (khusus sesi aktif & belum kedaluwarsa) */}
        {(() => {
          const isPrivApprover =
            roleCode === "ADMIN" || roleCode === "WAKIL_KEPALA_SEKOLAH";
          const nowMs = Date.now();
          const actionablePending = (pendingApprovalsQuery.data ?? []).filter(
            (appr) => {
              if (appr.status !== "PENDING") return false;
              if (appr.expiresAt && new Date(appr.expiresAt).getTime() <= nowMs) {
                return false;
              }
              const isOwnPermitted =
                appr.requestedBy === userId &&
                (appr.actionType === "CREATE_EJOURNAL" ||
                  appr.actionType === "CREATE_SCHOOL_EVENT" ||
                  appr.actionType === "CREATE_EPOIN_BATCH");
              const isForCurrentSession = activeSessionId
                ? appr.sessionId === activeSessionId
                : true;
              if (isPrivApprover) {
                return isForCurrentSession || (!activeSessionId && appr.requestedBy !== userId);
              }
              return isForCurrentSession && isOwnPermitted;
            },
          );
          if (actionablePending.length === 0) return null;

          const getAccessQuestion = (actionType: string) => {
            if (actionType === "CREATE_EJOURNAL") {
              return "Izinkan EduCore AI membuat & menerbitkan E-Jurnal mengajar?";
            }
            if (actionType === "CREATE_EPOIN_BATCH") {
              return "Izinkan EduCore AI mencatat perubahan E-Poin siswa?";
            }
            if (actionType === "CREATE_SCHOOL_EVENT") {
              return "Izinkan EduCore AI menjadwalkan Agenda / Event Sekolah?";
            }
            if (actionType === "CREATE_ANNOUNCEMENT") {
              return "Izinkan EduCore AI menerbitkan pengumuman resmi sekolah?";
            }
            return "Izinkan EduCore AI menjalankan tindakan operasional berikut?";
          };

          const currentAppr = actionablePending[0]!;
          const isDismissing = dismissingApprovalIds.includes(currentAppr.id);
          const isBusy = actingApprovalId === currentAppr.id;

          return (
            <div className="border-t border-amber-500/30 bg-amber-500/8 px-3 py-2 sm:px-4">
              <div
                key={currentAppr.id}
                className={cn(
                  "flex flex-col justify-between gap-2 rounded-xl border border-amber-500/35 bg-[var(--bg-surface)] px-3 py-2 shadow-2xs sm:flex-row sm:items-center",
                  isDismissing ? "animate-blow-out" : "animate-blow-in",
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                      <ShieldAlert className="h-3 w-3" />
                      Permintaan Akses EduCore AI
                      {actionablePending.length > 1
                        ? ` (1/${actionablePending.length})`
                        : ""}
                    </span>
                    <span className="text-xs font-bold text-[var(--text-primary)]">
                      {getAccessQuestion(currentAppr.actionType)}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
                    {currentAppr.actionTitle}
                    {currentAppr.requestedByName
                      ? ` • Diajukan oleh ${currentAppr.requestedByName}`
                      : ""}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={
                      inlineApproveMutation.isPending ||
                      inlineRejectMutation.isPending
                    }
                    onClick={() => inlineApproveMutation.mutate(currentAppr.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white transition-transform hover:bg-emerald-700 active:scale-95 disabled:opacity-60"
                  >
                    {isBusy && inlineApproveMutation.isPending ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3 w-3" />
                    )}
                    Izinkan &amp; Jalankan
                  </button>
                  <button
                    type="button"
                    disabled={
                      inlineApproveMutation.isPending ||
                      inlineRejectMutation.isPending
                    }
                    onClick={() => inlineRejectMutation.mutate(currentAppr.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-500/35 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-red-600 transition-transform hover:bg-red-500/20 active:scale-95 disabled:opacity-60 dark:text-red-300"
                  >
                    <X className="h-3 w-3" />
                    Tolak
                  </button>
                  {actionablePending.length > 1 && (
                    <button
                      type="button"
                      disabled={inlineRejectMutation.isPending}
                      onClick={() => {
                        for (const item of actionablePending) {
                          inlineRejectMutation.mutate(item.id);
                        }
                      }}
                      className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-1.5 text-[10px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      Tolak Semua
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Composer Row: Input Pill (Kiri/Tengah) + Agent Companion Terpisah Tanpa Placeholder Box (Kanan) */}
        <div className="border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 sm:px-4">
          {sendErrorMessage && (
            <ErrorBanner
              className="mb-2"
              title="Permintaan EduCore AI gagal"
              message={sendErrorMessage}
              onRetry={
                lastFailedPrompt
                  ? () => handleSend(lastFailedPrompt)
                  : undefined
              }
            />
          )}

          {activeSession?.status === "CANCELLED" && (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs text-[var(--text-secondary)]">
              <span>
                Sesi ini sudah dibatalkan. Buat sesi baru atau kirim pesan untuk
                memulai sesi baru otomatis.
              </span>
              <button
                type="button"
                onClick={() => createSessionMutation.mutate()}
                className="font-semibold text-[var(--accent)] hover:underline"
              >
                + Sesi Baru
              </button>
            </div>
          )}

          {(canUseAgentMode || isRecordingVn || vnTranscribing) && (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {canUseAgentMode && (
                  <button
                    type="button"
                    onClick={() => setAgentModeActive((prev) => !prev)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-all",
                      agentModeActive
                        ? "border-emerald-500 bg-emerald-500/15 text-emerald-700 shadow-2xs dark:text-emerald-300"
                        : "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:border-emerald-500/60",
                    )}
                  >
                    <Wand2 className="h-3 w-3" />
                    {agentModeActive ? "Agent Mode: AKTIF" : "Agent Mode"}
                  </button>
                )}

                {agentModeActive && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowDataDrawer((prev) => !prev)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                        showDataDrawer || attachedData.trim().length > 0
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
                      )}
                    >
                      <Paperclip className="h-3 w-3" />
                      {attachedData.trim()
                        ? `Terlampir (${attachedData.trim().length})`
                        : "Lampirkan Data"}
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)]"
                    >
                      <Upload className="h-3 w-3" />
                      .CSV / .TXT
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".txt,.csv,.json,.md"
                      onChange={handleDataFileSelected}
                      className="hidden"
                    />
                  </>
                )}
              </div>

              {isRecordingVn && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/10 px-2.5 py-0.5 font-mono text-[11px] font-bold text-rose-600 dark:text-rose-300">
                  <span className="h-2 w-2 animate-ping rounded-full bg-rose-500" />
                  Merekam VN {String(Math.floor(vnSeconds / 60)).padStart(2, "0")}:
                  {String(vnSeconds % 60).padStart(2, "0")}
                </span>
              )}
              {vnTranscribing && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Mentranskripsi VN...
                </span>
              )}
            </div>
          )}

          {agentModeActive && showDataDrawer && (
            <div className="mb-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-2.5">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  Data Masukan Agent Mode (Tempel jadwal rapat, CSV event, atau catatan materi E-Jurnal)
                </span>
                {attachedData && (
                  <button
                    type="button"
                    onClick={() => setAttachedData("")}
                    className="text-[11px] font-semibold text-red-600 hover:underline"
                  >
                    Bersihkan
                  </button>
                )}
              </div>
              <textarea
                rows={2}
                value={attachedData}
                onChange={(e) => setAttachedData(e.target.value)}
                placeholder="Contoh: Tanggal 2026-12-16, 09:00-11:00, Rapat Evaluasi E-Rapor Semester Ganjil, Ruang Guru, Target: GURU, WAKIL_KEPALA_SEKOLAH"
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] outline-none focus:border-emerald-500"
              />
            </div>
          )}

          {(() => {
            const lastAssist = [...messages].reverse().find((m) => m.role === "ASSISTANT");
            const isAlertCond = Boolean(
              sendErrorMessage ||
                lastAssist?.metadata?.injectionBlocked ||
                lastAssist?.metadata?.quotaExhausted,
            );
            const composerCondition = isAlertCond
              ? "ALERT"
              : isRecordingVn || vnTranscribing
                ? "RECORDING"
                : sendPromptMutation.isPending
                  ? "THINKING"
                  : agentModeActive
                    ? "AGENT"
                    : "IDLE";
            const videoSrc =
              composerCondition === "ALERT"
                ? "/videos/educore-alert.mp4"
                : composerCondition === "AGENT"
                  ? "/videos/educore-onboarding.mp4"
                  : "/videos/educore-thinking.mp4";
            const badgeText =
              composerCondition === "ALERT"
                ? "Waspada"
                : composerCondition === "RECORDING"
                  ? "VN Aktif"
                  : composerCondition === "THINKING"
                    ? "Proses"
                    : composerCondition === "AGENT"
                      ? "Agent"
                      : "Siap";
            const ringClass =
              composerCondition === "ALERT"
                ? "border-red-500 ring-2 ring-red-500/35"
                : composerCondition === "RECORDING"
                  ? "border-rose-500 ring-2 ring-rose-500/35"
                  : composerCondition === "THINKING"
                    ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/40"
                    : composerCondition === "AGENT"
                      ? "border-emerald-500 ring-2 ring-emerald-500/35"
                      : "border-[var(--border-default)]";

            return (
              <div className="flex items-center gap-2.5">
                <div className="flex min-w-0 flex-1 items-center gap-2 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-2.5 py-1.5 transition-colors focus-within:border-[var(--accent)] focus-within:bg-[var(--bg-surface)]">
                  <textarea
                    rows={1}
                    value={promptInput}
                    onChange={(e) => setPromptInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        const native = e.nativeEvent as KeyboardEvent;
                        if (!native.isComposing) {
                          e.preventDefault();
                          handleSend();
                        }
                      }
                    }}
                    disabled={sendPromptMutation.isPending}
                    placeholder={
                      agentModeActive
                        ? "Berikan perintah Agent Mode (mis. 'Buatkan E-Jurnal kelas XI RPL 1 hari ini')..."
                        : "Tulis perintah analisis absensi, data siswa/guru, E-Poin, atau gunakan VN..."
                    }
                    className="max-h-28 min-h-[40px] w-full flex-1 resize-none bg-transparent px-1.5 py-2 text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)] disabled:cursor-not-allowed disabled:opacity-60"
                  />

                  <div className="flex shrink-0 items-center gap-1.5">
                    {/* Voice Note Button */}
                    <button
                      type="button"
                      onClick={startVoiceNote}
                      disabled={sendPromptMutation.isPending || vnTranscribing}
                      aria-label={isRecordingVn ? "Hentikan Voice Note" : "Rekam Voice Note (VN)"}
                      title={isRecordingVn ? "Hentikan Voice Note" : "Kirim Voice Note (VN)"}
                      className={cn(
                        "inline-flex h-9 items-center justify-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition-all active:scale-95 disabled:opacity-50",
                        isRecordingVn
                          ? "border-rose-500 bg-rose-500 text-white shadow-sm"
                          : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)]",
                      )}
                    >
                      {isRecordingVn ? (
                        <>
                          <Square className="h-3 w-3 fill-current" />
                          Stop
                        </>
                      ) : (
                        <>
                          <Mic className="h-3.5 w-3.5 text-[var(--accent)]" />
                          VN
                        </>
                      )}
                    </button>

                    {/* Send Button */}
                    <button
                      type="button"
                      disabled={
                        sendPromptMutation.isPending || promptInput.trim().length === 0
                      }
                      onClick={() => handleSend()}
                      className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-foreground)] transition-transform hover:bg-[var(--accent-hover)] active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {sendPromptMutation.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      Kirim
                    </button>
                  </div>
                </div>

                {/* Agent Companion di kanan luar kolom input — tanpa placeholder/kotak bingkai */}
                <div
                  className={cn(
                    "relative h-11 w-11 shrink-0 overflow-hidden rounded-full transition-transform duration-200",
                    composerCondition === "THINKING" && "scale-105",
                    ringClass,
                  )}
                  title={`EduCore AI: ${badgeText}`}
                >
                  <video
                    key={videoSrc}
                    data-testid="ai-composer-mascot-video"
                    src={videoSrc}
                    autoPlay
                    loop
                    muted
                    playsInline
                    className="h-full w-full scale-[1.45] object-cover"
                  />
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
