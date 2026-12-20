"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  Megaphone,
  ShieldCheck,
  Users,
  X,
  XCircle,
} from "lucide-react";
import type { RoleCode } from "@/lib/enums";
import {
  CardSkeleton,
  EmptyState,
  ErrorBanner,
  toast,
} from "@/components/ui/states";
import { cn } from "@/lib/utils";
import type { AiApprovalItem, AiApprovalRecipient } from "./types";
import {
  APPROVAL_STATUS_META,
  fetchAiJson,
  fetchAiPaginated,
  formatAiDateTime,
} from "./utils";

type ApprovalFilterTab = "PENDING" | "EXECUTED" | "REJECTED" | "ALL";

interface ApprovalCenterProps {
  roleCode?: RoleCode | string;
}

const APPROVAL_TABS: Array<{ key: ApprovalFilterTab; label: string }> = [
  { key: "PENDING", label: "Menunggu" },
  { key: "EXECUTED", label: "Dieksekusi" },
  { key: "REJECTED", label: "Ditolak" },
  { key: "ALL", label: "Semua" },
];

function extractPayloadSummary(item: AiApprovalItem): {
  title: string;
  body: string;
  targetRole: string | null;
  recipientCount: number | null;
  recipients: AiApprovalRecipient[];
} {
  const p = item.actionPayload ?? {};
  const title =
    typeof p.title === "string" && p.title.trim() ? p.title : item.actionTitle;
  const body =
    typeof p.message === "string" && p.message.trim()
      ? p.message
      : typeof p.body === "string" && p.body.trim()
        ? p.body
        : item.explanation;

  const targetRole =
    typeof p.target_role === "string"
      ? p.target_role
      : typeof p.targetRole === "string"
        ? p.targetRole
        : Array.isArray(p.targetRoles)
          ? p.targetRoles.join(", ")
          : Array.isArray(p.target_roles)
            ? p.target_roles.join(", ")
            : null;

  const rawRecipients = Array.isArray(p.recipients) ? p.recipients : [];
  const recipients: AiApprovalRecipient[] = rawRecipients.filter(
    (r): r is AiApprovalRecipient => Boolean(r && typeof r === "object"),
  );

  const recipientCount =
    typeof p.recipient_count === "number"
      ? p.recipient_count
      : recipients.length > 0
        ? recipients.length
        : null;

  return { title, body, targetRole, recipientCount, recipients };
}

export function ApprovalCenter({ roleCode }: ApprovalCenterProps) {
  const queryClient = useQueryClient();
  const [filterTab, setFilterTab] = useState<ApprovalFilterTab>("PENDING");
  const [page, setPage] = useState(1);
  const [rejectingItem, setRejectingItem] = useState<AiApprovalItem | null>(
    null,
  );
  const [rejectionReason, setRejectionReason] = useState("");
  const [approvingId, setApprovingId] = useState<string | null>(null);

  const canApprove =
    roleCode === "ADMIN" || roleCode === "WAKIL_KEPALA_SEKOLAH";

  const approvalsQuery = useQuery({
    queryKey: ["ai-approvals", filterTab, page],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: "15",
      });
      if (filterTab !== "ALL") {
        params.set("status", filterTab);
      }
      return fetchAiPaginated<AiApprovalItem>(
        `/api/v1/ai/approvals?${params.toString()}`,
      );
    },
  });

  const invalidateRelated = () => {
    queryClient.invalidateQueries({ queryKey: ["ai-approvals"] });
    queryClient.invalidateQueries({ queryKey: ["ai-overview"] });
    queryClient.invalidateQueries({ queryKey: ["ai-sessions"] });
    queryClient.invalidateQueries({ queryKey: ["ai-session-detail"] });
    queryClient.invalidateQueries({ queryKey: ["ai-audit"] });
    queryClient.invalidateQueries({ queryKey: ["topbar-notifications"] });
  };

  const approveMutation = useMutation({
    mutationFn: async (approvalId: string) => {
      setApprovingId(approvalId);
      return fetchAiJson<{
        approval: AiApprovalItem;
        execution: Record<string, unknown>;
      }>(`/api/v1/ai/approvals/${approvalId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
    },
    onSuccess: (data) => {
      const sentCount = Number(data.execution?.notificationsSent ?? 0);
      toast.success(
        "Persetujuan Disetujui & Dieksekusi",
        sentCount > 0
          ? `${sentCount} notifikasi telah dikirimkan secara resmi.`
          : "Tindakan berhasil dieksekusi.",
      );
      invalidateRelated();
    },
    onError: (err: Error) => {
      toast.error("Gagal menyetujui tindakan", err.message);
    },
    onSettled: () => {
      setApprovingId(null);
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async (params: { id: string; reason?: string }) => {
      const payload =
        params.reason && params.reason.trim().length > 0
          ? { reason: params.reason.trim() }
          : {};
      return fetchAiJson<AiApprovalItem>(
        `/api/v1/ai/approvals/${params.id}/reject`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
    },
    onSuccess: () => {
      toast.success(
        "Permintaan Ditolak",
        "Tindakan tidak akan dikirim atau dijalankan.",
      );
      setRejectingItem(null);
      setRejectionReason("");
      invalidateRelated();
    },
    onError: (err: Error) => {
      toast.error("Gagal menolak permintaan", err.message);
    },
  });

  const items = approvalsQuery.data?.items ?? [];
  const meta = approvalsQuery.data?.meta;

  return (
    <div className="space-y-4">
      {!canApprove && (
        <div className="flex items-start gap-3 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-xs text-sky-900 dark:text-sky-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0EA5E9]" />
          <div>
            <p className="font-semibold">Kebijakan Otoritas Persetujuan AI</p>
            <p className="mt-0.5 opacity-90">
              Anda dapat memantau dan menerbitkan draf{" "}
              <span className="font-semibold">E-Jurnal, Agenda, atau E-Poin</span>{" "}
              yang Anda ajukan sendiri sesuai wewenang akun. Tindakan lintas modul lainnya tetap memerlukan persetujuan{" "}
              <span className="font-semibold">ADMIN</span> atau{" "}
              <span className="font-semibold">WAKIL_KEPALA_SEKOLAH</span>.
            </p>
          </div>
        </div>
      )}

      {/* Filter Tabs */}
      <div
        role="tablist"
        aria-label="Filter status persetujuan AI"
        className="flex flex-wrap gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-1.5"
      >
        {APPROVAL_TABS.map((tab) => {
          const isActive = filterTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => {
                setFilterTab(tab.key);
                setPage(1);
              }}
              className={cn(
                "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors",
                isActive
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Content */}
      {approvalsQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      ) : approvalsQuery.error ? (
        <ErrorBanner
          title="Daftar persetujuan gagal dimuat"
          message={approvalsQuery.error.message}
          onRetry={() => approvalsQuery.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="h-6 w-6" />}
          title="Belum ada permintaan persetujuan"
          description={
            filterTab === "PENDING"
              ? "Saat EduCore AI menyiapkan draf notifikasi atau pengumuman, permintaan persetujuan akan muncul di sini sebelum dikirim."
              : "Tidak ada data persetujuan pada filter status ini."
          }
        />
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const statusMeta = APPROVAL_STATUS_META[item.status] ?? {
              label: item.status,
              className:
                "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
            };
            const payload = extractPayloadSummary(item);
            const isSendingApprove =
              approveMutation.isPending && approvingId === item.id;
            const isAnnouncement = item.actionType === "CREATE_ANNOUNCEMENT";

            return (
              <article
                key={item.id}
                className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-xs sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                          statusMeta.className,
                        )}
                      >
                        {statusMeta.label}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                        {isAnnouncement ? (
                          <Megaphone className="h-3 w-3" />
                        ) : (
                          <Bell className="h-3 w-3" />
                        )}
                        {item.actionType}
                      </span>
                    </div>

                    <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                      {item.actionTitle}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Diajukan oleh{" "}
                      <span className="font-semibold text-[var(--text-primary)]">
                        {item.requestedByName ?? item.requestedBy}
                      </span>
                      {item.approvedByName && (
                        <>
                          {" "}
                          • Diputuskan oleh{" "}
                          <span className="font-semibold text-[var(--text-primary)]">
                            {item.approvedByName}
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  {(canApprove ||
                    ((item.actionType === "CREATE_EJOURNAL" ||
                      item.actionType === "CREATE_SCHOOL_EVENT" ||
                      item.actionType === "CREATE_EPOIN_BATCH") &&
                      (roleCode === "GURU" || roleCode === "PEMBINA_ESKUL"))) &&
                    item.status === "PENDING" && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={approveMutation.isPending}
                        onClick={() => approveMutation.mutate(item.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#10B981] px-3.5 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isSendingApprove ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        {!canApprove && item.actionType === "CREATE_EJOURNAL"
                          ? "Terbitkan E-Jurnal"
                          : !canApprove && item.actionType === "CREATE_SCHOOL_EVENT"
                            ? "Terbitkan Agenda"
                            : !canApprove && item.actionType === "CREATE_EPOIN_BATCH"
                              ? "Terbitkan E-Poin"
                              : "Setujui & Jalankan"}
                      </button>

                      <button
                        type="button"
                        disabled={approveMutation.isPending}
                        onClick={() => {
                          setRejectingItem(item);
                          setRejectionReason("");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-semibold text-[#EF4444] transition-colors hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Tolak
                      </button>
                    </div>
                  )}
                </div>

                {/* Explanation & Payload Summary */}
                <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                      Penjelasan AI
                    </p>
                    <p className="mt-1 text-xs text-[var(--text-primary)]">
                      {item.explanation}
                    </p>
                  </div>

                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                        Ringkasan Payload &amp; Penerima
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {payload.targetRole && (
                          <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-primary)]">
                            Target: {payload.targetRole}
                          </span>
                        )}
                        {payload.recipientCount !== null && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent)]">
                            <Users className="h-3 w-3" />
                            {payload.recipientCount} penerima
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="mt-1.5 text-xs font-semibold text-[var(--text-primary)]">
                      {payload.title}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      {payload.body}
                    </p>

                    {payload.recipients.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {payload.recipients.slice(0, 5).map((r, idx) => (
                          <span
                            key={r.userId ?? idx}
                            className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]"
                          >
                            {r.label ?? r.userId ?? r.roleCode ?? "Penerima"}
                          </span>
                        ))}
                        {payload.recipients.length > 5 && (
                          <span className="rounded-md bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                            +{payload.recipients.length - 5} lainnya
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {item.rejectionReason && (
                  <div className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                    <span className="font-semibold">Alasan Penolakan:</span>{" "}
                    {item.rejectionReason}
                  </div>
                )}

                {/* Timestamps */}
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--border-default)] pt-2.5 font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    Dibuat: {formatAiDateTime(item.createdAt)}
                  </span>
                  <span>Kedaluwarsa: {formatAiDateTime(item.expiresAt)}</span>
                  {item.approvedAt && (
                    <span>Diputuskan: {formatAiDateTime(item.approvedAt)}</span>
                  )}
                  {item.executedAt && (
                    <span className="text-[#10B981]">
                      Dieksekusi: {formatAiDateTime(item.executedAt)}
                    </span>
                  )}
                </div>
              </article>
            );
          })}

          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs text-[var(--text-secondary)]">
              <span className="font-mono tabular-nums">
                Halaman {meta.page} dari {meta.totalPages} ({meta.total} item)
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
        </div>
      )}

      {/* Reject Confirmation Modal */}
      {rejectingItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reject-modal-title"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)] p-6 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <h2
                id="reject-modal-title"
                className="font-display text-lg font-bold text-[var(--text-primary)]"
              >
                Tolak Tindakan AI
              </h2>
              <button
                type="button"
                aria-label="Tutup dialog"
                onClick={() => setRejectingItem(null)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mt-2 text-xs text-[var(--text-secondary)]">
              Anda akan menolak permintaan:{" "}
              <strong className="text-[var(--text-primary)]">
                {rejectingItem.actionTitle}
              </strong>
              . Notifikasi atau pengumuman tidak akan dikirimkan.
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                rejectMutation.mutate({
                  id: rejectingItem.id,
                  reason: rejectionReason,
                });
              }}
              className="mt-4 space-y-4"
            >
              <div>
                <label
                  htmlFor="ai-rejection-reason"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Alasan Penolakan (Opsional)
                </label>
                <textarea
                  id="ai-rejection-reason"
                  rows={3}
                  maxLength={1000}
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder="Contoh: Konten notifikasi perlu disesuaikan terlebih dahulu oleh wali kelas."
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectingItem(null)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={rejectMutation.isPending}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#EF4444] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
                >
                  {rejectMutation.isPending && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Konfirmasi Tolak
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
