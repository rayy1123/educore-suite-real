"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Link2,
  Loader2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { EmptyState, toast } from "@/components/ui/states";

interface SubmissionAttachmentItem {
  id: string;
  kind: "PHOTO" | "PDF" | "FILE" | "LINK";
  title: string;
  url: string;
  mimeType?: string | null;
}

interface TeacherSubmissionItem {
  submissionId: string;
  taskId: string;
  taskTitle: string;
  className: string;
  subjectName: string;
  dueAt: string;
  taskStatus: "OPEN" | "CLOSED";
  studentId: string;
  studentNis: string;
  studentName: string;
  status: "SUBMITTED" | "LATE" | "REJECTED" | "GRADED";
  isLate: boolean;
  submittedAt: string;
  notes: string | null;
  attachments: SubmissionAttachmentItem[];
  score: number | null;
  teacherFeedback: string | null;
  gradedAt: string | null;
  canManage: boolean;
}

interface TeacherSubmissionsResponse {
  summary: {
    openTasksCount: number;
    pendingReviewCount: number;
    gradedCount: number;
    rejectedCount: number;
  };
  items: TeacherSubmissionItem[];
}

function renderAttachmentIcon(kindOrMime?: string | null) {
  const val = (kindOrMime ?? "").toLowerCase();
  if (val.includes("photo") || val.startsWith("image/")) {
    return <ImageIcon className="h-3.5 w-3.5 text-sky-500" />;
  }
  if (val.includes("sheet") || val.includes("excel") || val.includes("csv")) {
    return <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />;
  }
  if (val === "link") {
    return <Link2 className="h-3.5 w-3.5 text-[var(--accent)]" />;
  }
  return <FileText className="h-3.5 w-3.5 text-amber-600" />;
}

function formatWibShort(iso: string): string {
  try {
    return (
      new Intl.DateTimeFormat("id-ID", {
        timeZone: "Asia/Jakarta",
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso)) + " WIB"
    );
  } catch {
    return iso.slice(0, 16);
  }
}

export function TeacherTaskGradingPanel() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<
    "PENDING" | "GRADED" | "REJECTED" | "ALL"
  >("ALL");
  const [drafts, setDrafts] = useState<
    Record<string, { score: string; feedback: string }>
  >({});

  const submissionsQuery = useQuery<TeacherSubmissionsResponse>({
    queryKey: ["teacher-dashboard-submissions", statusFilter],
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/tasks/submissions?status=${statusFilter}&limit=12`,
        { cache: "no-store" },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json?.error?.message ?? "Gagal memuat daftar pengumpulan tugas siswa",
        );
      }
      const payload = json.data as TeacherSubmissionsResponse;
      setDrafts((prev) => {
        const next = { ...prev };
        for (const item of payload.items) {
          if (!next[item.submissionId]) {
            next[item.submissionId] = {
              score:
                item.score !== null && item.score !== undefined
                  ? String(item.score)
                  : "",
              feedback: item.teacherFeedback ?? "",
            };
          }
        }
        return next;
      });
      return payload;
    },
    staleTime: 20_000,
  });

  const reviewMutation = useMutation({
    mutationFn: async (vars: {
      taskId: string;
      submissionId: string;
      decision: "GRADED" | "REJECTED";
      score?: number | null;
      teacherFeedback: string;
    }) => {
      const res = await fetch(
        `/api/v1/tasks/${vars.taskId}/submissions/${vars.submissionId}/grade`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision: vars.decision,
            ...(vars.decision === "GRADED" ? { score: vars.score } : { score: null }),
            teacherFeedback: vars.teacherFeedback.trim() || null,
          }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json?.error?.message ?? "Gagal menyimpan pemeriksaan tugas siswa",
        );
      }
      return { decision: vars.decision, data: json.data };
    },
    onSuccess: ({ decision }) => {
      toast.success(
        decision === "REJECTED"
          ? "Tugas ditolak dan siswa diberitahu untuk memperbaiki."
          : "Nilai tugas berhasil diatur & disimpan.",
      );
      queryClient.invalidateQueries({ queryKey: ["teacher-dashboard-submissions"] });
      queryClient.invalidateQueries({ queryKey: ["student-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["student-task-detail"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const summary = submissionsQuery.data?.summary ?? {
    openTasksCount: 0,
    pendingReviewCount: 0,
    gradedCount: 0,
    rejectedCount: 0,
  };
  const items = submissionsQuery.data?.items ?? [];

  return (
    <section className="bento-card" aria-label="Antrean penilaian tugas">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <ClipboardCheck className="h-4 w-4" />
          </div>
          <div>
            <h3 className="font-display text-base font-extrabold text-[var(--text-primary)]">
              Antrean Penilaian Tugas
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              {summary.pendingReviewCount} pengumpulan menunggu nilai • Klik skor cepat atau isi manual, tolak bila perlu revisi.
            </p>
          </div>
        </div>

        <Link href="/tasks" className="bento-chip hover:opacity-85">
          Lihat Semua ({summary.openTasksCount} tugas aktif)
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Filter Pills */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {(
          [
            { key: "ALL", label: "Semua Pengumpulan" },
            {
              key: "PENDING",
              label: `Menunggu Nilai (${summary.pendingReviewCount})`,
            },
            {
              key: "GRADED",
              label: `Sudah Dinilai (${summary.gradedCount})`,
            },
            {
              key: "REJECTED",
              label: `Ditolak / Revisi (${summary.rejectedCount})`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusFilter(tab.key)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
              statusFilter === tab.key
                ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                : "border-[var(--border-default)] bg-[var(--bg-surface-solid)] text-[var(--text-secondary)] hover:border-[var(--accent)]/40 hover:text-[var(--text-primary)]",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Submissions List */}
      <div className="mt-4 space-y-3">
        {submissionsQuery.isLoading ? (
          <div className="flex items-center gap-2 py-4 text-xs text-[var(--text-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            Memuat pengumpulan tugas siswa...
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            title="Belum ada pengumpulan tugas pada filter ini"
            description="Jika siswa mengumpulkan jawaban pada modul Tugas Siswa, daftar pemeriksaan dan pengaturan nilai akan langsung muncul di sini."
          />
        ) : (
          items.map((item) => {
            const draft = drafts[item.submissionId] ?? {
              score:
                item.score !== null && item.score !== undefined
                  ? String(item.score)
                  : "",
              feedback: item.teacherFeedback ?? "",
            };

            return (
              <div
                key={item.submissionId}
                className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)]/75 p-4 transition-shadow hover:shadow-md"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">
                        {item.className}
                      </span>
                      <span className="rounded-full border border-[var(--border-default)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                        {item.subjectName}
                      </span>
                      <span className="text-xs font-bold text-[var(--text-primary)]">
                        {item.taskTitle}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
                      {item.studentName}{" "}
                      <span className="font-mono text-xs text-[var(--text-secondary)]">
                        (NIS: {item.studentNis})
                      </span>
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Dikumpulkan: {formatWibShort(item.submittedAt)}
                    </p>
                  </div>

                  <span
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                      item.status === "GRADED"
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : item.status === "REJECTED"
                          ? "bg-red-500/15 text-red-600 dark:text-red-400"
                          : item.isLate
                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            : "bg-sky-500/15 text-sky-700 dark:text-sky-300",
                    )}
                  >
                    {item.status === "GRADED"
                      ? `Dinilai (${item.score}/100)`
                      : item.status === "REJECTED"
                        ? "Ditolak (Perlu Revisi)"
                        : item.isLate
                          ? "Terlambat (Menunggu Nilai)"
                          : "Tepat Waktu (Menunggu Nilai)"}
                  </span>
                </div>

                {item.notes && (
                  <p className="mt-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3 py-2 text-xs text-[var(--text-secondary)]">
                    Catatan murid: {item.notes}
                  </p>
                )}

                {item.attachments.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {item.attachments.map((att) => (
                      <a
                        key={att.id}
                        href={att.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]"
                      >
                        {renderAttachmentIcon(
                          att.kind === "LINK" ? "LINK" : att.mimeType ?? att.kind,
                        )}
                        <span>{att.title}</span>
                        <ExternalLink className="h-3 w-3 opacity-60" />
                      </a>
                    ))}
                  </div>
                )}

                {item.canManage && (
                  <div className="mt-3 space-y-2 border-t border-[var(--border-default)] pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1.5" role="group" aria-label={`Skor cepat ${item.studentName}`}>
                      {["85", "90", "95"].map((quick) => (
                        <button
                          key={quick}
                          type="button"
                          onClick={() =>
                            setDrafts((prev) => ({
                              ...prev,
                              [item.submissionId]: { ...draft, score: quick },
                            }))
                          }
                          aria-pressed={draft.score === quick}
                          className={cn(
                            "h-8 min-w-11 rounded-full border px-3 text-xs font-bold tabular-nums transition-colors",
                            draft.score === quick
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                              : "border-[var(--border-default)] bg-[var(--bg-surface-solid)] text-[var(--text-primary)] hover:border-[var(--accent)]/50",
                          )}
                        >
                          {quick}
                        </button>
                      ))}
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      aria-label={`Nilai ${item.studentName}`}
                      placeholder="Nilai (0-100)"
                      value={draft.score}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [item.submissionId]: {
                            ...draft,
                            score: e.target.value,
                          },
                        }))
                      }
                      className="h-8 w-24 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)]"
                    />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      aria-label={`Catatan atau alasan penolakan ${item.studentName}`}
                      placeholder="Catatan nilai / alasan penolakan tugas..."
                      value={draft.feedback}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [item.submissionId]: {
                            ...draft,
                            feedback: e.target.value,
                          },
                        }))
                      }
                      className="h-9 min-w-[200px] flex-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-3.5 text-xs text-[var(--text-primary)]"
                    />
                    <button
                      type="button"
                      disabled={reviewMutation.isPending}
                      onClick={() => {
                        const numericScore = Number(draft.score);
                        if (
                          draft.score.trim() === "" ||
                          Number.isNaN(numericScore) ||
                          numericScore < 0 ||
                          numericScore > 100
                        ) {
                          toast.error("Masukkan nilai antara 0 hingga 100 terlebih dahulu.");
                          return;
                        }
                        reviewMutation.mutate({
                          taskId: item.taskId,
                          submissionId: item.submissionId,
                          decision: "GRADED",
                          score: numericScore,
                          teacherFeedback: draft.feedback,
                        });
                      }}
                      className="btn-primary min-h-9 px-3 py-1.5 text-xs"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {item.status === "GRADED" ? "Perbarui Nilai" : "Simpan Nilai"}
                    </button>
                    <button
                      type="button"
                      disabled={reviewMutation.isPending}
                      onClick={() => {
                        if (draft.feedback.trim().length < 3) {
                          toast.error(
                            "Isi alasan penolakan / catatan perbaikan (minimal 3 karakter).",
                          );
                          return;
                        }
                        reviewMutation.mutate({
                          taskId: item.taskId,
                          submissionId: item.submissionId,
                          decision: "REJECTED",
                          teacherFeedback: draft.feedback,
                        });
                      }}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-red-500/12 px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-500/20 disabled:opacity-50 dark:text-red-300"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      Tolak
                    </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
