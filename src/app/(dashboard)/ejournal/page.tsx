"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { JournalStatus, RoleCode } from "@/lib/enums";
import {
  BookOpen,
  CheckCircle2,
  Clock,
  Filter,
  Loader2,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { PageHeroHeader } from "@/components/layout/PageHeroHeader";
import { PdfDownloadButton } from "@/components/shared/PdfDownloadButton";
import {
  EmptyState,
  ErrorBanner,
  TableSkeleton,
  toast,
} from "@/components/ui/states";
import { cn } from "@/lib/utils";

interface TeacherItem {
  id: string;
  nip: string;
  fullName: string;
  teachingAssignments?: Array<{
    id: string;
    subject: { id: string; code: string; name: string };
    classRoom: { id: string; name: string };
    semester: { id: string; name: string; isActive: boolean };
  }>;
}

interface JournalItem {
  id: string;
  date: string;
  topic: string;
  learningMethod: string;
  notes: string | null;
  absentCount: number;
  status: JournalStatus;
  verifierNotes: string | null;
  verifiedAt: string | null;
  teachingAssignment: {
    id: string;
    teacher: { id: string; nip: string; fullName: string };
    subject: { id: string; code: string; name: string };
    classRoom: { id: string; name: string; gradeLevel: number };
    semester: { id: string; name: string; number: number };
  };
  verifiedByUser?: { id: string; username: string; roleCode: RoleCode } | null;
}

const STATUS_BADGE: Record<JournalStatus, string> = {
  SUBMITTED: "bg-amber-500/10 text-amber-600 border-amber-500/20",
  VERIFIED: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
  REVISION_NEEDED: "bg-rose-500/10 text-rose-600 border-rose-500/20",
};

const STATUS_LABEL: Record<JournalStatus, string> = {
  SUBMITTED: "Menunggu Verifikasi",
  VERIFIED: "Terverifikasi",
  REVISION_NEEDED: "Perlu Revisi",
};

export default function EJournalPage() {
  const queryClient = useQueryClient();

  const [teacherFilter, setTeacherFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [weekStart, setWeekStart] = useState("");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [verifyTarget, setVerifyTarget] = useState<JournalItem | null>(null);

  const [formAssignmentId, setFormAssignmentId] = useState("");
  const [formDate, setFormDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [formTopic, setFormTopic] = useState("");
  const [formMethod, setFormMethod] = useState("Diskusi & Praktikum");
  const [formAbsentCount, setFormAbsentCount] = useState("0");
  const [formNotes, setFormNotes] = useState("");

  const [verifyStatus, setVerifyStatus] = useState<"VERIFIED" | "REVISION_NEEDED">(
    "VERIFIED",
  );
  const [verifyNotes, setVerifyNotes] = useState("");

  const { data: sessionData } = useWorkspaceSession();
  const currentRole = sessionData?.data?.roleCode;
  const currentTeacherId = sessionData?.data?.user?.teacherStaff?.id ?? null;

  const canCreate = useMemo(() => {
    return (
      currentRole === "GURU" ||
      currentRole === "PEMBINA_ESKUL" ||
      currentRole === "ADMIN"
    );
  }, [currentRole]);

  const canVerify = useMemo(() => {
    return (
      currentRole === "ADMIN" ||
      currentRole === "WAKIL_KEPALA_SEKOLAH"
    );
  }, [currentRole]);

  const canFilterAllTeachers = useMemo(() => {
    return (
      currentRole === "ADMIN" ||
      currentRole === "WAKIL_KEPALA_SEKOLAH" ||
      currentRole === "STAF_TU"
    );
  }, [currentRole]);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (verifyTarget) {
        setVerifyTarget(null);
        return;
      }
      if (showCreateModal) {
        setShowCreateModal(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [verifyTarget, showCreateModal]);

  const { data: teachersData } = useQuery<TeacherItem[]>({
    queryKey: ["teachers-for-ejournal", currentRole],
    enabled: canFilterAllTeachers,
    queryFn: async () => {
      const res = await fetch("/api/v1/teachers?limit=100");
      const json = await res.json();
      if (!json.success) return [];
      return json.data ?? [];
    },
  });

  const { data: myAssignments } = useQuery<
    Array<{
      id: string;
      subject: { code: string; name: string };
      classRoom: { name: string };
      semester: { name: string };
    }>
  >({
    queryKey: ["my-assignments", currentTeacherId ?? (currentRole === "ADMIN" ? "all" : null)],
    enabled: Boolean(canCreate && (currentTeacherId || currentRole === "ADMIN")),
    queryFn: async () => {
      const target = currentTeacherId ?? "all";
      const res = await fetch(`/api/v1/teachers/${target}/assignments`);
      const json = await res.json();
      if (!json.success) return [];
      return json.data ?? [];
    },
  });

  const journalsQuery = useQuery<{ items: JournalItem[] }>({
    queryKey: ["ejournal-list", teacherFilter, statusFilter, weekStart],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: "50" });
      if (teacherFilter) params.set("teacherId", teacherFilter);
      if (statusFilter) params.set("status", statusFilter);
      if (weekStart) params.set("weekStart", weekStart);
      const res = await fetch(`/api/v1/ejournal?${params.toString()}`);
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error?.message ?? "Gagal memuat jurnal");
      }
      return { items: json.data ?? [] };
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/v1/ejournal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          teachingAssignmentId: formAssignmentId,
          date: formDate,
          topic: formTopic,
          learningMethod: formMethod,
          absentCount: Number(formAbsentCount) || 0,
          notes: formNotes || null,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error?.message ?? "Gagal menyimpan jurnal");
      }
      return json.data;
    },
    onSuccess: () => {
      toast.success("Jurnal mengajar berhasil dikirim");
      setShowCreateModal(false);
      setFormTopic("");
      setFormNotes("");
      setFormAbsentCount("0");
      queryClient.invalidateQueries({ queryKey: ["ejournal-list"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const verifyMutation = useMutation({
    mutationFn: async () => {
      if (!verifyTarget) return;
      const res = await fetch(`/api/v1/ejournal/${verifyTarget.id}/verify`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: verifyStatus,
          verifierNotes: verifyNotes || null,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error?.message ?? "Gagal memverifikasi jurnal");
      }
      return json.data;
    },
    onSuccess: () => {
      toast.success("Status verifikasi jurnal diperbarui");
      setVerifyTarget(null);
      setVerifyNotes("");
      queryClient.invalidateQueries({ queryKey: ["ejournal-list"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const items = journalsQuery.data?.items ?? [];

  return (
    <AppShell breadcrumbs={[{ label: "Akademik & Kesiswaan" }, { label: "E-Jurnal" }]}>
      <div className="mx-auto max-w-[96rem] space-y-6">
        <PageHeroHeader
          icon={BookOpen}
          eyebrow="Kegiatan Belajar Mengajar"
          title="E-Jurnal Mengajar"
          description="Catatan kegiatan belajar mengajar harian, materi ajar, dan verifikasi supervisor."
          actions={
            <>
              <span data-tour="ejournal-pdf-btn" className="inline-flex">
                <PdfDownloadButton
                  url={`/api/v1/ejournal/pdf?${new URLSearchParams({
                    ...(teacherFilter ? { teacherId: teacherFilter } : {}),
                    ...(statusFilter ? { status: statusFilter } : {}),
                    ...(weekStart ? { weekStart } : {}),
                  }).toString()}`}
                  fallbackFilename="rekap-ejurnal.pdf"
                  label="Unduh Rekap PDF"
                />
              </span>
              {canCreate ? (
                <button
                  type="button"
                  data-tour="ejournal-create-btn"
                  onClick={() => setShowCreateModal(true)}
                  className="btn-primary"
                >
                  <Plus className="h-4 w-4" />
                  Buat Jurnal
                </button>
              ) : null}
            </>
          }
        />

        <div
          data-tour="ejournal-filters"
          className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 md:grid-cols-4"
        >
          {canFilterAllTeachers && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Guru Pengajar
              </label>
              <select
                value={teacherFilter}
                onChange={(e) => setTeacherFilter(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
              >
                <option value="">Semua Guru</option>
                {(teachersData ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Mulai Minggu (Week)
            </label>
            <input
              type="date"
              value={weekStart}
              onChange={(e) => setWeekStart(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Status Verifikasi
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
            >
              <option value="">Semua Status</option>
              <option value="SUBMITTED">Menunggu Verifikasi</option>
              <option value="VERIFIED">Terverifikasi</option>
              <option value="REVISION_NEEDED">Perlu Revisi</option>
            </select>
          </div>
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => {
                setTeacherFilter("");
                setStatusFilter("");
                setWeekStart("");
              }}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--border-default)] px-3 py-2 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <Filter className="h-4 w-4" />
              Reset Filter
            </button>
          </div>
        </div>

        {journalsQuery.isLoading ? (
          <TableSkeleton rows={5} columns={6} />
        ) : journalsQuery.isError ? (
          <ErrorBanner
            message={(journalsQuery.error as Error).message}
            onRetry={() => journalsQuery.refetch()}
          />
        ) : items.length === 0 ? (
          <EmptyState
            title="Belum ada jurnal mengajar"
            description="Jurnal pembelajaran yang dikirim guru akan tampil di sini."
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-xs font-semibold uppercase text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-4 py-3">Tanggal</th>
                    <th className="px-4 py-3">Guru & Mapel</th>
                    <th className="px-4 py-3">Kelas</th>
                    <th className="px-4 py-3">Topik & Metode</th>
                    <th className="px-4 py-3">Absen</th>
                    <th className="px-4 py-3">Status</th>
                    {canVerify ? <th className="px-4 py-3">Aksi</th> : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {items.map((row) => (
                    <tr
                      key={row.id}
                      className="hover:bg-[var(--bg-subtle)]/40 transition-colors"
                    >
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-[var(--text-primary)]">
                        {row.date.slice(0, 10)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[var(--text-primary)]">
                          {row.teachingAssignment.teacher.fullName}
                        </div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          {row.teachingAssignment.subject.code} —{" "}
                          {row.teachingAssignment.subject.name}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-[var(--text-primary)]">
                        {row.teachingAssignment.classRoom.name}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[var(--text-primary)]">
                          {row.topic}
                        </div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          Metode: {row.learningMethod}
                        </div>
                        {row.verifierNotes ? (
                          <div className="mt-1 text-xs italic text-rose-600">
                            Catatan: {row.verifierNotes}
                          </div>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-[var(--text-primary)]">
                        {row.absentCount} siswa
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium",
                            STATUS_BADGE[row.status],
                          )}
                        >
                          {row.status === "VERIFIED" ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : row.status === "REVISION_NEEDED" ? (
                            <RotateCcw className="h-3 w-3" />
                          ) : (
                            <Clock className="h-3 w-3" />
                          )}
                          {STATUS_LABEL[row.status]}
                        </span>
                      </td>
                      {canVerify ? (
                        <td className="whitespace-nowrap px-4 py-3">
                          <button
                            type="button"
                            onClick={() => {
                              setVerifyTarget(row);
                              setVerifyStatus("VERIFIED");
                              setVerifyNotes(row.verifierNotes ?? "");
                            }}
                            className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-500/20"
                          >
                            Verifikasi
                          </button>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Create Journal Modal */}
      {showCreateModal ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-ejournal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onClick={() => setShowCreateModal(false)}
        >
          <div
            className="glass-modal w-full max-w-lg rounded-2xl border border-[var(--border-default)] p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3">
              <h2
                id="create-ejournal-title"
                className="text-lg font-semibold text-[var(--text-primary)]"
              >
                Buat Jurnal Mengajar
              </h2>
              <button
                type="button"
                aria-label="Tutup modal buat jurnal"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
              className="mt-4 space-y-4"
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Penugasan Mengajar (Mapel & Kelas)
                </label>
                <select
                  required
                  value={formAssignmentId}
                  onChange={(e) => setFormAssignmentId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  <option value="">-- Pilih Penugasan --</option>
                  {(myAssignments ?? []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.classRoom.name} — {a.subject.name} ({a.semester.name})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    Tanggal
                  </label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    Jumlah Siswa Absen
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={formAbsentCount}
                    onChange={(e) => setFormAbsentCount(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Topik / Materi Pembelajaran
                </label>
                <input
                  type="text"
                  required
                  value={formTopic}
                  onChange={(e) => setFormTopic(e.target.value)}
                  placeholder="Contoh: Persamaan Kuadrat & Aplikasi"
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Metode Pembelajaran
                </label>
                <input
                  type="text"
                  required
                  value={formMethod}
                  onChange={(e) => setFormMethod(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Catatan Tambahan (Opsional)
                </label>
                <textarea
                  rows={3}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm text-[var(--text-secondary)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {createMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : null}
                  Simpan Jurnal
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Verify / Revision Modal */}
      {verifyTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="verify-ejournal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onClick={() => setVerifyTarget(null)}
        >
          <div
            className="glass-modal w-full max-w-md rounded-2xl border border-[var(--border-default)] p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3">
              <h2
                id="verify-ejournal-title"
                className="text-lg font-semibold text-[var(--text-primary)]"
              >
                Verifikasi Jurnal
              </h2>
              <button
                type="button"
                aria-label="Tutup modal verifikasi jurnal"
                onClick={() => setVerifyTarget(null)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              <div className="rounded-lg bg-[var(--bg-subtle)] p-3 text-xs">
                <p className="font-semibold text-[var(--text-primary)]">
                  {verifyTarget.teachingAssignment.teacher.fullName} —{" "}
                  {verifyTarget.teachingAssignment.classRoom.name}
                </p>
                <p className="mt-1 text-[var(--text-secondary)]">
                  Topik: {verifyTarget.topic}
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Keputusan Supervisor
                </label>
                <select
                  value={verifyStatus}
                  onChange={(e) =>
                    setVerifyStatus(
                      e.target.value as "VERIFIED" | "REVISION_NEEDED",
                    )
                  }
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  <option value="VERIFIED">VERIFIED (Terverifikasi)</option>
                  <option value="REVISION_NEEDED">
                    REVISION_NEEDED (Perlu Revisi)
                  </option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Catatan Supervisor{" "}
                  {verifyStatus === "REVISION_NEEDED" ? "(Wajib)" : "(Opsional)"}
                </label>
                <textarea
                  rows={3}
                  value={verifyNotes}
                  onChange={(e) => setVerifyNotes(e.target.value)}
                  placeholder="Masukkan catatan verifikasi atau instruksi revisi..."
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVerifyTarget(null)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm text-[var(--text-secondary)]"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={verifyMutation.isPending}
                  onClick={() => verifyMutation.mutate()}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {verifyMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : null}
                  Simpan Keputusan
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
