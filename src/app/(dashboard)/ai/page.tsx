"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Bot, History, Sparkles, Wand2 } from "lucide-react";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { CardSkeleton, ErrorBanner } from "@/components/ui/states";
import { AiOverviewStrip } from "@/components/ai/AiOverviewStrip";
import { AiWorkspace } from "@/components/ai/AiWorkspace";
import { AiHistoryPanel } from "@/components/ai/AiHistoryPanel";
import type { AiOverviewData, AiSessionItem } from "@/components/ai/types";
import { fetchAiJson, fetchAiPaginated } from "@/components/ai/utils";
import { formatRoleLabel } from "@/lib/enums";
import { cn } from "@/lib/utils";

type AiTopTab = "ASSISTANT" | "HISTORY";

export default function EduCoreAiPage() {
  const [activeTab, setActiveTab] = useState<AiTopTab>("ASSISTANT");
  const [showCompactStats, setShowCompactStats] = useState(false);
  const { data: meResponse, isLoading: isSessionLoading } =
    useWorkspaceSession();

  const sessionUser = meResponse?.data?.user;
  const allowedModules = meResponse?.data?.allowedModules;
  const roleCode = sessionUser?.roleCode;
  const userId = sessionUser?.id ?? "anon";
  const displayName =
    sessionUser?.teacherStaff?.fullName ??
    sessionUser?.student?.fullName ??
    sessionUser?.username ??
    "Rekan EduCore";

  const isRestrictedStudent =
    roleCode === "SISWA" ||
    (Array.isArray(allowedModules) && !allowedModules.includes("EDUCORE_AI"));

  const canQueryAi = !isSessionLoading && Boolean(sessionUser) && !isRestrictedStudent;

  const overviewQuery = useQuery({
    queryKey: ["ai-overview", userId],
    queryFn: () => fetchAiJson<AiOverviewData>("/api/v1/ai/overview"),
    enabled: canQueryAi,
    refetchInterval: 30_000,
  });

  const sessionsCountQuery = useQuery({
    queryKey: ["ai-sessions", userId],
    queryFn: () =>
      fetchAiPaginated<AiSessionItem>("/api/v1/ai/sessions?limit=30"),
    enabled: canQueryAi,
  });

  const agentModeQuery = useQuery<{
    enabled: boolean;
    allowedForCurrentUser: boolean;
  }>({
    queryKey: ["ai-agent-mode", userId],
    queryFn: async () => {
      try {
        const res = await fetch("/api/v1/server-monitor/agent-mode");
        if (!res.ok) return { enabled: false, allowedForCurrentUser: false };
        const json = await res.json();
        return json?.data ?? { enabled: false, allowedForCurrentUser: false };
      } catch {
        return { enabled: false, allowedForCurrentUser: false };
      }
    },
    enabled: canQueryAi,
    refetchInterval: 30_000,
  });

  const ownUsage = overviewQuery.data?.ownUsage;

  return (
    <AppShell breadcrumbs={[{ label: "EduCore AI" }]}>
      <div className="mx-auto max-w-7xl space-y-3">
        {/* Sharp Element-Driven Header (tanpa hero banner) */}
        <header className="bento-card flex flex-wrap items-center justify-between gap-2.5 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex size-10 items-center justify-center rounded-2xl bg-[var(--accent)] text-[var(--accent-foreground)] shadow-[0_12px_24px_-12px_var(--accent-glow)]">
              <Bot className="h-4 w-4" />
            </div>
            <h1 className="font-display text-lg font-extrabold tracking-tight text-[var(--text-primary)] sm:text-xl">
              EduCore AI
            </h1>
            <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
              <Sparkles className="h-3 w-3 text-[var(--accent)]" />
              EduCore-AI v1
            </span>
            {agentModeQuery.data?.allowedForCurrentUser && (
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                <Wand2 className="h-3 w-3" />
                Agent Mode
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canQueryAi && ownUsage && (
              <button
                type="button"
                onClick={() => setShowCompactStats((prev) => !prev)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] font-semibold transition-colors",
                  showCompactStats
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                )}
                title="Klik untuk melihat ringkasan metrik AI akun Anda"
              >
                <BarChart3 className="h-3.5 w-3.5" />
                {ownUsage.totalSessions} sesi • {ownUsage.totalUserPrompts} prompt
              </button>
            )}

            {!isSessionLoading && !isRestrictedStudent && (
              <div
                role="tablist"
                aria-label="Navigasi ruang kerja EduCore AI"
                className="flex flex-wrap gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "ASSISTANT"}
                  onClick={() => setActiveTab("ASSISTANT")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                    activeTab === "ASSISTANT"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                  )}
                >
                  <Bot className="h-3.5 w-3.5" />
                  Asisten AI
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "HISTORY"}
                  onClick={() => setActiveTab("HISTORY")}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                    activeTab === "HISTORY"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                  )}
                >
                  <History className="h-3.5 w-3.5" />
                  Riwayat Aktivitas
                </button>
              </div>
            )}
          </div>
        </header>

        {isSessionLoading ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
        ) : isRestrictedStudent ? (
          <ErrorBanner
            title="Akses Terbatas"
            message="Akses Terbatas — Modul EduCore AI hanya untuk pimpinan, guru, dan staf sekolah."
          />
        ) : (
          <>
            {showCompactStats && (
              <div className="animate-blow-in">
                <AiOverviewStrip
                  overview={overviewQuery.data}
                  totalSessionsCount={sessionsCountQuery.data?.meta.total}
                  isLoading={overviewQuery.isLoading}
                  error={overviewQuery.error}
                  onRetry={() => overviewQuery.refetch()}
                />
              </div>
            )}

            {activeTab === "ASSISTANT" && (
              <AiWorkspace
                userId={userId}
                userName={displayName}
                roleCode={roleCode}
                userRoleLabel={roleCode ? formatRoleLabel(roleCode) : undefined}
                ownUsage={ownUsage}
              />
            )}

            {activeTab === "HISTORY" && <AiHistoryPanel />}
          </>
        )}
      </div>
    </AppShell>
  );
}
