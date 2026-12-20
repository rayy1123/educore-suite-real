"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  CheckCircle2,
  Clock,
  FileText,
  Forward,
  Loader2,
  Send,
  Upload,
  XCircle,
} from "lucide-react";
import { EmptyState, ErrorBanner, toast } from "@/components/ui/states";
import { cn } from "@/lib/utils";
import type { RoleCode } from "@/lib/enums";

interface PermitItem {
  id: string;
  permitType: "SAKIT" | "IZIN" | "DISPENSASI";
  startDate: string;
  endDate: string;
  reason: string;
  attachmentUrl: string | null;
  status:
    | "SUBMITTED_TO_PIKET"
    | "FORWARDED_TO_WALAS"
    | "APPROVED"
    | "REJECTED";
  piketNotes: string | null;
  forwardedToWalasAt: string | null;
  walasNotes: string | null;
  resolvedAt: string | null;
  createdAt: string;
  student: { id: string; nis: string; fullName: string } | null;
  classRoom: { id: string; name: string } | null;
  piketTeacher: { id: string; fullName: string } | null;
  walasTeacher: { id: string; fullName: string } | null;
  canForwardAsPiket?: boolean;
  canResolveAsWalas?: boolean;
}

interface PermitWorkflowPanelProps {
  roleCode?: RoleCode;
  isActivePiket?: boolean;
}

const STATUS_BADGE: Record<
  PermitItem["status"],
  { label: string; className: string }
> = {
  SUBMITTED_TO_PIKET: {
    label: "Di Antrean Guru Piket",
    className: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  },
  FORWARDED_TO_WALAS: {
    label: "Diteruskan ke Wali Kelas",
    className: "bg-sky-500/15 text-sky-800 dark:text-sky-200",
  },
  APPROVED: {
    label: "Disetujui (Absensi Tercatat)",
    className: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
  },
  REJECTED: {
    label: "Ditolak",
    className: "bg-red-500/15 text-red-700 dark:text-red-300",
  },
};

export function PermitWorkflowPanel({
  roleCode,
  isActivePiket = false,
}: PermitWorkflowPanelProps) {
  const queryClient = useQueryClient();
  const isSiswa = roleCode === "SISWA";
  const canTriggerDeadline =
    roleCode === "ADMIN" ||
    roleCode === "WAKIL_KEPALA_SEKOLAH" ||
    isActivePiket;

  const [permitType, setPermitType] = useState<"SAKIT" | "IZIN" | "DISPENSASI">(
    "SAKIT",
  );
  const [startDate, setStartDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [endDate, setEndDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [reason, setReason] = useState("");
  const [attachmentBase64, setAttachmentBase64] = useState<string | null>(null);
  const [attachmentName, setAttachmentName] = useState<string | null>(null);
  const [piketNotesById, setPiketNotesById] = useState<Record<string, string>>(
    {},
  );
  const [walasNotesById, setWalasNotesById] = useState<Record<string, string>>(
    {},
  );

  const permitsQuery = useQuery<PermitItem[]>({
    queryKey: ["attendance-permits"],
    queryFn: async () => {
      const res = await fetch("/api/v1/attendance/permits", {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memuat surat izin");
      }
      return json.data as PermitItem[];
    },
  });

  const submitMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/v1/attendance/permits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          permitType,
          startDate,
          endDate,
          reason,
          ...(attachmentBase64
            ? { attachmentBase64, attachmentName }
            : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal mengirim surat");
      }
      return json.data;
    },
    onSuccess: () => {
      toast.success(
        "Surat terkirim ke Guru Piket!",
        "Guru Piket menerima notifikasi untuk verifikasi dan meneruskan ke Wali Kelas.",
      );
      setReason("");
      setAttachmentBase64(null);
      setAttachmentName(null);
      queryClient.invalidateQueries({ queryKey: ["attendance-permits"] });
    },
    onError: (err: Error) => toast.error("Pengajuan gagal", err.message),
  });

  const forwardMutation = useMutation({
    mutationFn: async ({ id, piketNotes }: { id: string; piketNotes?: string }) => {
      const res = await fetch(`/api/v1/attendance/permits/${id}/forward`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ piketNotes: piketNotes?.trim() || null }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal meneruskan surat");
      }
      return json.data;
    },
    onSuccess: () => {
      toast.success(
        "Diteruskan ke Wali Kelas!",
        "Wali Kelas menerima notifikasi untuk persetujuan akhir absensi.",
      );
      queryClient.invalidateQueries({ queryKey: ["attendance-permits"] });
    },
    onError: (err: Error) => toast.error("Gagal meneruskan", err.message),
  });

  const resolveMutation = useMutation({
    mutationFn: async ({
      id,
      decision,
      walasNotes,
    }: {
      id: string;
      decision: "APPROVED" | "REJECTED";
      walasNotes?: string;
    }) => {
      const res = await fetch(`/api/v1/attendance/permits/${id}/resolve`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          walasNotes: walasNotes?.trim() || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memproses keputusan");
      }
      return json.data;
    },
    onSuccess: (_data, vars) => {
      toast.success(
        vars.decision === "APPROVED"
          ? "Surat Disetujui & Absensi Tercatat!"
          : "Surat Ditolak",
      );
      queryClient.invalidateQueries({ queryKey: ["attendance-permits"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-sessions"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-analytics"] });
    },
    onError: (err: Error) => toast.error("Keputusan gagal", err.message),
  });

  const deadlineMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/v1/internal/cron/attendance-deadline", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceNotify: true }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal mengirim pengingat");
      }
      return json.data as { notifiedCount?: number; targetDate?: string; deadlineTime?: string };
    },
    onSuccess: (data) => {
      toast.success(
        "Pengingat Edu-Info Centre Terkirim",
        `${data.notifiedCount ?? 0} siswa yang belum absen hari ini (${data.targetDate ?? ""}) mendapat notifikasi pengisian surat.`,
      );
    },
    onError: (err: Error) => toast.error("Pengingat gagal", err.message),
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error("File terlalu besar", "Maksimal ukuran lampiran 2 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setAttachmentBase64(String(reader.result ?? ""));
      setAttachmentName(file.name);
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--accent)]">
            Edu-Info Centre • Alur Berjenjang
          </p>
          <h2 className="mt-1 font-display text-lg font-bold text-[var(--text-primary)]">
            Surat Keterangan Sakit, Izin & Dispensasi
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Siswa melengkapi surat ketika berhalangan / melewati batas jadwal absen →{" "}
            <strong>Guru Piket</strong> memverifikasi →{" "}
            <strong>Wali Kelas</strong> menyetujui & mencatat absensi resmi.
          </p>
        </div>

        {canTriggerDeadline && (
          <button
            type="button"
            disabled={deadlineMutation.isPending}
            onClick={() => deadlineMutation.mutate()}
            className="inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-500/25 disabled:opacity-50 dark:text-amber-200"
          >
            {deadlineMutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <BellRing className="h-3.5 w-3.5" />
            )}
            Cek Batas Jadwal & Notifikasi Edu-Info
          </button>
        )}
      </div>

      {/* Student Submit Form */}
      {isSiswa && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitMutation.mutate();
          }}
          className="glass-panel space-y-4 rounded-2xl p-5"
        >
          <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
            Ajukan Surat Keterangan / Dispensasi
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="permit-type"
                className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]"
              >
                Jenis Keterangan
              </label>
              <select
                id="permit-type"
                value={permitType}
                onChange={(e) =>
                  setPermitType(
                    e.target.value as "SAKIT" | "IZIN" | "DISPENSASI",
                  )
                }
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
              >
                <option value="SAKIT">Sakit (SAKIT)</option>
                <option value="IZIN">Izin Keluarga / Keperluan (IZIN)</option>
                <option value="DISPENSASI">Dispensasi Tugas / Lomba (DISPENSASI)</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="permit-start"
                className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]"
              >
                Tanggal Mulai
              </label>
              <input
                id="permit-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                required
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label
                htmlFor="permit-end"
                className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]"
              >
                Tanggal Selesai
              </label>
              <input
                id="permit-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                required
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="permit-reason"
              className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]"
            >
              Alasan / Keterangan Resmi
            </label>
            <textarea
              id="permit-reason"
              rows={3}
              required
              minLength={5}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Contoh: Sakit demam disertai surat dokter / Mengikuti lomba LKS DKI Jakarta..."
              className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--accent)]">
              <Upload className="h-3.5 w-3.5" />
              <span>
                {attachmentName
                  ? `Lampiran: ${attachmentName}`
                  : "Unggah Bukti Surat Dokter / Orang Tua / Tugas (JPG/PNG/PDF, opsional)"}
              </span>
              <input
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.pdf"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            <button
              type="submit"
              disabled={submitMutation.isPending || reason.trim().length < 5}
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-foreground)] hover:opacity-90 disabled:opacity-50"
            >
              {submitMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Kirim ke Guru Piket
            </button>
          </div>
        </form>
      )}

      {/* List / Approval Queue */}
      <div className="glass-panel rounded-2xl p-5">
        <h3 className="mb-4 font-display text-sm font-bold text-[var(--text-primary)]">
          {isSiswa
            ? "Riwayat Pengajuan Surat Anda"
            : "Antrean Verifikasi Surat Siswa (Guru Piket → Wali Kelas)"}
        </h3>

        {permitsQuery.isLoading ? (
          <div className="py-6 text-center text-xs text-[var(--text-secondary)]">
            Memuat data surat izin...
          </div>
        ) : permitsQuery.isError ? (
          <ErrorBanner
            message={permitsQuery.error.message}
            onRetry={() => permitsQuery.refetch()}
          />
        ) : !permitsQuery.data?.length ? (
          <EmptyState
            icon={<FileText className="h-6 w-6" />}
            title="Belum ada pengajuan surat"
            description="Surat Sakit, Izin, atau Dispensasi yang diajukan siswa akan tampil berurutan di sini."
          />
        ) : (
          <div className="space-y-3">
            {permitsQuery.data.map((item) => {
              const badge = STATUS_BADGE[item.status];
              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--accent)]">
                          {item.permitType}
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                            badge.className,
                          )}
                        >
                          {badge.label}
                        </span>
                        <span className="font-mono text-xs text-[var(--text-secondary)]">
                          {item.startDate} s.d. {item.endDate}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm font-semibold text-[var(--text-primary)]">
                        {item.student?.fullName ?? "-"} ({item.student?.nis ?? "-"}) •{" "}
                        {item.classRoom?.name ?? "-"}
                      </p>
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        {item.reason}
                      </p>
                      {item.piketNotes && (
                        <p className="mt-1 text-xs text-sky-700 dark:text-sky-300">
                          Catatan Guru Piket ({item.piketTeacher?.fullName ?? "Piket"}):{" "}
                          {item.piketNotes}
                        </p>
                      )}
                      {item.walasNotes && (
                        <p className="mt-0.5 text-xs text-emerald-700 dark:text-emerald-300">
                          Catatan Wali Kelas ({item.walasTeacher?.fullName ?? "Walas"}):{" "}
                          {item.walasNotes}
                        </p>
                      )}
                    </div>

                    {item.attachmentUrl && (
                      <a
                        href={item.attachmentUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)]"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Lihat Lampiran
                      </a>
                    )}
                  </div>

                  {/* Piket Forward Control */}
                  {item.canForwardAsPiket && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border-default)] pt-3">
                      <input
                        type="text"
                        value={piketNotesById[item.id] ?? ""}
                        onChange={(e) =>
                          setPiketNotesById((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                        placeholder="Catatan verifikasi Guru Piket (opsional)..."
                        className="min-w-[220px] flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={forwardMutation.isPending}
                        onClick={() =>
                          forwardMutation.mutate({
                            id: item.id,
                            piketNotes: piketNotesById[item.id],
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                      >
                        <Forward className="h-3.5 w-3.5" />
                        Teruskan ke Wali Kelas
                      </button>
                    </div>
                  )}

                  {/* Walas Resolve Control */}
                  {item.canResolveAsWalas && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border-default)] pt-3">
                      <input
                        type="text"
                        value={walasNotesById[item.id] ?? ""}
                        onChange={(e) =>
                          setWalasNotesById((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                        placeholder="Catatan Wali Kelas..."
                        className="min-w-[200px] flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={resolveMutation.isPending}
                        onClick={() =>
                          resolveMutation.mutate({
                            id: item.id,
                            decision: "APPROVED",
                            walasNotes: walasNotesById[item.id],
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Setujui & Catat Absensi
                      </button>
                      <button
                        type="button"
                        disabled={resolveMutation.isPending}
                        onClick={() =>
                          resolveMutation.mutate({
                            id: item.id,
                            decision: "REJECTED",
                            walasNotes: walasNotesById[item.id],
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-500/20 disabled:opacity-50 dark:text-red-300"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Tolak
                      </button>
                    </div>
                  )}

                  {/* Audit Timeline hint */}
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      Dikirim {new Date(item.createdAt).toLocaleString("id-ID")}
                    </span>
                    {item.forwardedToWalasAt && (
                      <span>
                        • Diteruskan Piket{" "}
                        {new Date(item.forwardedToWalasAt).toLocaleString("id-ID")}
                      </span>
                    )}
                    {item.resolvedAt && (
                      <span>
                        • Diputuskan Walas{" "}
                        {new Date(item.resolvedAt).toLocaleString("id-ID")}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
