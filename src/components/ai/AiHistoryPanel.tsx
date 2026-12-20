"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import {
  EmptyState,
  ErrorBanner,
  TableSkeleton,
} from "@/components/ui/states";
import { cn } from "@/lib/utils";
import { useWorkspaceSession } from "@/components/layout/AppShell";
import type { AiAuditLogItem, AiOverviewData } from "./types";
import { fetchAiJson, fetchAiPaginated, formatAiDateTime } from "./utils";

const AUDIT_ACTION_FILTERS = [
  { value: "", label: "Semua Aktivitas" },
  { value: "SESSION_CREATED", label: "Sesi Dibuat" },
  { value: "SESSION_TURN_COMPLETED", label: "Giliran Selesai" },
  { value: "SESSION_CANCELLED", label: "Sesi Dibatalkan" },
  { value: "REQUEST_APPROVAL", label: "Pengajuan Persetujuan" },
  { value: "APPROVE_AND_EXECUTE", label: "Disetujui & Dieksekusi" },
  { value: "REJECT_APPROVAL", label: "Persetujuan Ditolak" },
  { value: "PROMPT_INJECTION_DETECTED", label: "Deteksi Prompt Injection" },
  { value: "PROVIDER_FALLBACK", label: "Fallback Provider" },
];

function getResultBadgeClass(result: string): string {
  const upper = result.toUpperCase();
  if (
    upper === "SUCCESS" ||
    upper === "COMPLETED" ||
    upper === "EXECUTED"
  ) {
    return "border-emerald-500/30 bg-emerald-500/15 text-[#10B981]";
  }
  if (
    upper === "PENDING" ||
    upper === "WAITING_APPROVAL" ||
    upper === "FALLBACK" ||
    upper === "SANITIZED"
  ) {
    return "border-amber-500/30 bg-amber-500/15 text-[#F59E0B]";
  }
  if (
    upper === "BLOCKED" ||
    upper === "FAILED" ||
    upper === "REJECTED" ||
    upper === "EXPIRED"
  ) {
    return "border-red-500/30 bg-red-500/15 text-[#EF4444]";
  }
  return "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]";
}

function summarizeAuditMeta(meta: Record<string, unknown> | undefined): string {
  if (!meta) return "-";
  const parts: string[] = [];
  if (typeof meta.providerMode === "string") {
    parts.push(`provider: ${meta.providerMode}`);
  }
  if (typeof meta.toolLogsCount === "number") {
    parts.push(`tools: ${meta.toolLogsCount}`);
  }
  if (typeof meta.actionTitle === "string") {
    parts.push(meta.actionTitle);
  }
  if (typeof meta.reason === "string") {
    parts.push(`alasan: ${meta.reason}`);
  }
  if (Array.isArray(meta.matchedPatterns) && meta.matchedPatterns.length > 0) {
    parts.push(`pola: ${meta.matchedPatterns.join(", ")}`);
  }
  return parts.join(" • ") || "-";
}

export function AiHistoryPanel() {
  const [actionType, setActionType] = useState("");
  const [page, setPage] = useState(1);
  const { data: sessionData } = useWorkspaceSession();
  const userId = sessionData?.data?.user?.id ?? "anon";

  const overviewQuery = useQuery({
    queryKey: ["ai-overview", userId],
    queryFn: () => fetchAiJson<AiOverviewData>("/api/v1/ai/overview"),
  });

  const auditQuery = useQuery({
    queryKey: ["ai-audit", userId, actionType, page],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: "25",
        scope: "own",
      });
      if (actionType) {
        params.set("actionType", actionType);
      }
      return fetchAiPaginated<AiAuditLogItem>(
        `/api/v1/ai/audit?${params.toString()}`,
      );
    },
  });

  const ownUsage = overviewQuery.data?.ownUsage;
  const items = auditQuery.data?.items ?? [];
  const meta = auditQuery.data?.meta;

  return (
    <div className="space-y-4">
      {ownUsage && (
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                Tinjauan &amp; Akumulasi Penggunaan AI Akun Anda
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Data berikut khusus menghitung aktivitas akun &amp; dashboard Anda sendiri (audit sekolah terpusat tercatat di Server Ops).
              </p>
            </div>
            <span className="rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-secondary)]">
              Dashboard: {ownUsage.roleCode}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3 py-2">
              <p className="text-[11px] text-[var(--text-secondary)]">Sesi Chat Pribadi</p>
              <p className="font-mono text-lg font-bold text-[var(--text-primary)] tabular-nums">
                {ownUsage.totalSessions}
              </p>
            </div>
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3 py-2">
              <p className="text-[11px] text-[var(--text-secondary)]">Prompt Terkirim</p>
              <p className="font-mono text-lg font-bold text-[var(--text-primary)] tabular-nums">
                {ownUsage.totalUserPrompts}
              </p>
            </div>
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3 py-2">
              <p className="text-[11px] text-[var(--text-secondary)]">Eksekusi Tool DB</p>
              <p className="font-mono text-lg font-bold text-[var(--text-primary)] tabular-nums">
                {ownUsage.totalToolRuns}{" "}
                <span className="text-[11px] font-normal text-emerald-600 dark:text-emerald-400">
                  ({ownUsage.toolSuccessRate}%)
                </span>
              </p>
            </div>
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3 py-2">
              <p className="text-[11px] text-[var(--text-secondary)]">Aksi Disetujui</p>
              <p className="font-mono text-lg font-bold text-[var(--text-primary)] tabular-nums">
                {ownUsage.executedActionsCount}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3">
        <div>
          <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
            Log Audit EduCore AI (Immutable)
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Jejak audit sesi, persetujuan manusia, fallback provider, dan proteksi keamanan.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="ai-audit-filter"
            className="text-xs font-medium text-[var(--text-secondary)]"
          >
            Filter Aksi:
          </label>
          <select
            id="ai-audit-filter"
            value={actionType}
            onChange={(e) => {
              setActionType(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          >
            {AUDIT_ACTION_FILTERS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Content */}
      {auditQuery.isLoading ? (
        <TableSkeleton rows={6} columns={5} />
      ) : auditQuery.error ? (
        <ErrorBanner
          title="Riwayat aktivitas AI gagal dimuat"
          message={auditQuery.error.message}
          onRetry={() => auditQuery.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<History className="h-6 w-6" />}
          title="Belum ada riwayat aktivitas AI"
          description="Aktivitas pembuatan sesi, eksekusi tool, dan keputusan persetujuan akan tercatat di sini secara permanen."
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] md:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-[11px] uppercase text-[var(--text-secondary)]">
                <tr>
                  <th className="px-4 py-3">Waktu</th>
                  <th className="px-4 py-3">Aktor</th>
                  <th className="px-4 py-3">Tipe Aksi</th>
                  <th className="px-4 py-3">Resource</th>
                  <th className="px-4 py-3">Hasil</th>
                  <th className="px-4 py-3">Ringkasan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {items.map((log) => (
                  <tr
                    key={log.id}
                    className="hover:bg-[var(--bg-subtle)]/30"
                  >
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
                      {formatAiDateTime(log.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[var(--text-primary)]">
                        {log.userDisplayName ?? log.userId ?? "Sistem"}
                      </p>
                      {log.userRoleCode && (
                        <p className="font-mono text-[10px] text-[var(--text-secondary)]">
                          {log.userRoleCode}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold text-[var(--text-primary)]">
                      {log.actionType}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-medium text-[var(--text-primary)]">
                        {log.resourceType}
                      </span>
                      <span
                        title={log.resourceId}
                        className="ml-1.5 font-mono text-[11px] text-[var(--text-secondary)]"
                      >
                        {log.resourceId.slice(0, 8)}…
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          "inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-semibold",
                          getResultBadgeClass(log.result),
                        )}
                      >
                        {log.result}
                      </span>
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 text-[var(--text-secondary)]">
                      {summarizeAuditMeta(log.metadata)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="space-y-2.5 md:hidden">
            {items.map((log) => (
              <div
                key={log.id}
                className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-bold text-[var(--text-primary)]">
                      {log.actionType}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      {log.userDisplayName ?? log.userId ?? "Sistem"}
                      {log.userRoleCode ? ` (${log.userRoleCode})` : ""}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                      getResultBadgeClass(log.result),
                    )}
                  >
                    {log.result}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                  <span>
                    {log.resourceType} •{" "}
                    <span className="font-mono">
                      {log.resourceId.slice(0, 8)}…
                    </span>
                  </span>
                  <span className="font-mono tabular-nums">
                    {formatAiDateTime(log.createdAt)}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-[var(--text-secondary)]">
                  {summarizeAuditMeta(log.metadata)}
                </p>
              </div>
            ))}
          </div>

          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-between pt-1 text-xs text-[var(--text-secondary)]">
              <span className="font-mono tabular-nums">
                Halaman {meta.page} dari {meta.totalPages} ({meta.total} log)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 font-medium text-[var(--text-primary)] disabled:opacity-50"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={page >= meta.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 font-medium text-[var(--text-primary)] disabled:opacity-50"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
