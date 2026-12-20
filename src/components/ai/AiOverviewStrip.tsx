"use client";

import React from "react";
import {
  Activity,
  Bot,
  CheckCircle2,
  Clock,
  Cpu,
  MessageSquare,
  Sparkles,
} from "lucide-react";
import { CardSkeleton, ErrorBanner } from "@/components/ui/states";
import { cn } from "@/lib/utils";
import type { AiOverviewData } from "./types";
import { getProviderBadgeInfo } from "./utils";

interface AiOverviewStripProps {
  overview?: AiOverviewData;
  totalSessionsCount?: number;
  isLoading: boolean;
  error?: Error | null;
  onRetry?: () => void;
  onOpenApprovals?: () => void;
}

export function AiOverviewStrip({
  overview,
  totalSessionsCount,
  isLoading,
  error,
  onRetry,
  onOpenApprovals,
}: AiOverviewStripProps) {
  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <CardSkeleton />
        <CardSkeleton />
        <CardSkeleton />
        <CardSkeleton />
      </div>
    );
  }

  if (error) {
    return (
      <ErrorBanner
        title="Ringkasan EduCore AI gagal dimuat"
        message={error.message}
        onRetry={onRetry}
      />
    );
  }

  if (!overview) {
    return null;
  }

  const provider = getProviderBadgeInfo(overview.activeProviderMode);
  const sessionTotal = totalSessionsCount ?? overview.recentSessions.length;

  return (
    <section aria-label="Ringkasan operasional EduCore AI" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
          <Bot className="h-4 w-4 text-[var(--accent)]" />
          <span>Mode Perencana Aktif:</span>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-semibold",
              provider.className,
            )}
          >
            {provider.isGemini ? (
              <Sparkles className="h-3 w-3" />
            ) : (
              <Cpu className="h-3 w-3" />
            )}
            {provider.label}
          </span>
          <span className="hidden font-mono text-[11px] text-[var(--text-secondary)] sm:inline">
            (
            {/gemini/i.test(overview.modelName)
              ? "educore-ai-v1"
              : overview.modelName}
            )
          </span>
        </div>
        <p className="text-xs text-[var(--text-secondary)]">
          {provider.isGemini
            ? "Tool calling aktif dengan validasi RBAC & persetujuan manusia."
            : "Mode lokal deterministik aktif — seluruh query tetap dieksekusi ke PostgreSQL secara real-time."}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Total Sesi AI
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
              <MessageSquare className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {sessionTotal}
          </p>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Sesi percakapan & analisis
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenApprovals}
          disabled={!onOpenApprovals}
          className={cn(
            "rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-left transition-colors",
            onOpenApprovals &&
              "hover:border-[var(--accent)] hover:bg-[var(--bg-subtle)]/30",
          )}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Menunggu Persetujuan
            </span>
            <span
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-lg",
                overview.pendingApprovalsCount > 0
                  ? "bg-amber-500/15 text-[#F59E0B]"
                  : "bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
              )}
            >
              <Clock className="h-4 w-4" />
            </span>
          </div>
          <p
            className={cn(
              "mt-2 font-mono text-2xl font-bold tabular-nums",
              overview.pendingApprovalsCount > 0
                ? "text-[#F59E0B]"
                : "text-[var(--text-primary)]",
            )}
          >
            {overview.pendingApprovalsCount}
          </p>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {overview.pendingApprovalsCount > 0
              ? "Klik untuk meninjau di Pusat Persetujuan"
              : "Tidak ada antrean tertunda"}
          </p>
        </button>

        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Aksi Dieksekusi
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-[#10B981]">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {overview.executedActionsCount}
          </p>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Disetujui & dijalankan pimpinan
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Tingkat Keberhasilan Tool
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/15 text-[#0EA5E9]">
              <Activity className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
            {overview.toolSuccessRate}%
          </p>
          <p className="mt-0.5 font-mono text-xs text-[var(--text-secondary)] tabular-nums">
            {overview.successfulToolRuns}/{overview.totalToolRuns} eksekusi tool
          </p>
        </div>
      </div>
    </section>
  );
}
