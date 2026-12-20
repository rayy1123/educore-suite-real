"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Loader2,
  Terminal,
  Wrench,
  XCircle,
} from "lucide-react";
import { EmptyState } from "@/components/ui/states";
import { cn } from "@/lib/utils";
import type { AiTaskItem, AiToolLogItem } from "./types";
import { formatAiDateTime } from "./utils";

interface TaskTimelineProps {
  tasks: AiTaskItem[];
  toolLogs: AiToolLogItem[];
}

const TASK_TYPE_LABELS: Record<string, string> = {
  UNDERSTAND_INTENT: "Memahami Maksud & Perencanaan",
  RETRIEVE_DATA: "Pengambilan Data Database",
  ANALYZE_DATA: "Analisis & Verifikasi Statistik",
  GENERATE_REPORT: "Penyusunan Laporan Terstruktur",
  PREPARE_APPROVAL: "Penyiapan Persetujuan Manusia",
};

const TASK_STATUS_CONFIG: Record<
  string,
  {
    label: string;
    badgeClass: string;
    dotClass: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  COMPLETED: {
    label: "Selesai",
    badgeClass: "border-emerald-500/30 bg-emerald-500/15 text-[#10B981]",
    dotClass: "bg-[#10B981]",
    icon: CheckCircle2,
  },
  WAITING_APPROVAL: {
    label: "Menunggu Persetujuan",
    badgeClass: "border-amber-500/30 bg-amber-500/15 text-[#F59E0B]",
    dotClass: "bg-[#F59E0B]",
    icon: Clock,
  },
  RUNNING: {
    label: "Sedang Berjalan",
    badgeClass: "border-sky-500/30 bg-sky-500/15 text-[#0EA5E9]",
    dotClass: "bg-[#0EA5E9]",
    icon: Loader2,
  },
  PARTIAL: {
    label: "Sebagian Berhasil",
    badgeClass: "border-amber-500/30 bg-amber-500/15 text-[#F59E0B]",
    dotClass: "bg-[#F59E0B]",
    icon: AlertTriangle,
  },
  FAILED: {
    label: "Gagal",
    badgeClass: "border-red-500/30 bg-red-500/15 text-[#EF4444]",
    dotClass: "bg-[#EF4444]",
    icon: XCircle,
  },
  CANCELLED: {
    label: "Dibatalkan",
    badgeClass:
      "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
    dotClass: "bg-slate-400",
    icon: XCircle,
  },
  PENDING: {
    label: "Antrean",
    badgeClass:
      "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
    dotClass: "bg-slate-400",
    icon: Clock,
  },
};

const TOOL_STATUS_BADGE: Record<string, string> = {
  SUCCESS: "border-emerald-500/30 bg-emerald-500/15 text-[#10B981]",
  FAILED: "border-red-500/30 bg-red-500/15 text-[#EF4444]",
  TIMEOUT: "border-amber-500/30 bg-amber-500/15 text-[#F59E0B]",
};

export function TaskTimeline({ tasks, toolLogs }: TaskTimelineProps) {
  const [expandedLogs, setExpandedLogs] = useState<Record<string, boolean>>({});

  const toggleLog = (logId: string) => {
    setExpandedLogs((prev) => ({ ...prev, [logId]: !prev[logId] }));
  };

  if (tasks.length === 0 && toolLogs.length === 0) {
    return (
      <EmptyState
        icon={<Terminal className="h-6 w-6" />}
        title="Belum ada langkah eksekusi"
        description="Kirim prompt pada sesi ini untuk melihat alur kerja nyata (AiTask) dan log eksekusi tool database."
      />
    );
  }

  const sortedTasks = [...tasks].sort((a, b) => a.stepOrder - b.stepOrder);
  const logsByTask = new Map<string, AiToolLogItem[]>();
  const orphanLogs: AiToolLogItem[] = [];

  for (const log of toolLogs) {
    if (log.taskId) {
      const list = logsByTask.get(log.taskId) ?? [];
      list.push(log);
      logsByTask.set(log.taskId, list);
    } else {
      orphanLogs.push(log);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 px-4 py-2.5 text-xs text-[var(--text-secondary)]">
        <span>
          Total langkah terekam:{" "}
          <strong className="font-mono text-[var(--text-primary)] tabular-nums">
            {sortedTasks.length}
          </strong>
        </span>
        <span>
          Total eksekusi tool database:{" "}
          <strong className="font-mono text-[var(--text-primary)] tabular-nums">
            {toolLogs.length}
          </strong>
        </span>
      </div>

      <ol className="relative space-y-4 border-l-2 border-[var(--border-default)] pl-5 ml-2.5">
        {sortedTasks.map((task) => {
          const cfg = TASK_STATUS_CONFIG[task.status] ?? {
            label: task.status,
            badgeClass:
              "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
            dotClass: "bg-slate-400",
            icon: Clock,
          };
          const StatusIcon = cfg.icon;
          const taskLogs = logsByTask.get(task.id) ?? [];

          return (
            <li key={task.id} className="relative">
              <span
                aria-hidden="true"
                className={cn(
                  "absolute -left-[27px] top-4 flex h-3.5 w-3.5 items-center justify-center rounded-full ring-4 ring-[var(--bg-surface)]",
                  cfg.dotClass,
                )}
              />

              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[var(--accent)] tabular-nums">
                        #{task.stepOrder}
                      </span>
                      <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                        {task.taskType}
                      </span>
                    </div>
                    <h4 className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
                      {TASK_TYPE_LABELS[task.taskType] ?? task.taskType}
                    </h4>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      {task.description}
                    </p>
                  </div>

                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
                      cfg.badgeClass,
                    )}
                  >
                    <StatusIcon
                      className={cn(
                        "h-3.5 w-3.5",
                        task.status === "RUNNING" && "animate-spin",
                      )}
                    />
                    {cfg.label}
                  </span>
                </div>

                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
                  <span>Mulai: {formatAiDateTime(task.createdAt)}</span>
                  {task.completedAt && (
                    <span>Selesai: {formatAiDateTime(task.completedAt)}</span>
                  )}
                </div>

                {task.errorMessage && (
                  <div className="mt-2.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                    {task.errorMessage}
                  </div>
                )}

                {taskLogs.length > 0 && (
                  <div className="mt-3 space-y-2 border-t border-[var(--border-default)] pt-3">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                      <Wrench className="h-3.5 w-3.5" />
                      Log Eksekusi Tool ({taskLogs.length})
                    </p>
                    {taskLogs.map((log) => {
                      const isExpanded = Boolean(expandedLogs[log.id]);
                      const logBadge =
                        TOOL_STATUS_BADGE[log.status] ??
                        "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]";
                      return (
                        <div
                          key={log.id}
                          className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40"
                        >
                          <button
                            type="button"
                            onClick={() => toggleLog(log.id)}
                            aria-expanded={isExpanded}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--bg-subtle)]/70"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                              )}
                              <span className="truncate font-mono font-semibold text-[var(--text-primary)]">
                                {log.toolName}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <span className="font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
                                {log.executionDurationMs} ms
                              </span>
                              <span
                                className={cn(
                                  "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                                  logBadge,
                                )}
                              >
                                {log.status}
                              </span>
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="space-y-2 border-t border-[var(--border-default)] px-3 py-2.5 text-xs">
                              <div>
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                                  Parameter Input
                                </p>
                                <pre className="mt-1 max-h-40 overflow-auto rounded-md bg-[var(--bg-canvas)] p-2 font-mono text-[11px] text-[var(--text-primary)]">
                                  {JSON.stringify(log.inputParameters ?? {}, null, 2)}
                                </pre>
                              </div>
                              <div>
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                                  Ringkasan Output
                                </p>
                                <pre className="mt-1 max-h-52 overflow-auto rounded-md bg-[var(--bg-canvas)] p-2 font-mono text-[11px] text-[var(--text-primary)]">
                                  {JSON.stringify(log.outputSummary ?? {}, null, 2)}
                                </pre>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {orphanLogs.length > 0 && (
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
          <p className="text-xs font-semibold text-[var(--text-secondary)]">
            Log Tool Tambahan ({orphanLogs.length})
          </p>
          <div className="mt-2 space-y-2">
            {orphanLogs.map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 px-3 py-2 text-xs"
              >
                <span className="font-mono font-semibold text-[var(--text-primary)]">
                  {log.toolName}
                </span>
                <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                  {log.executionDurationMs} ms • {log.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
