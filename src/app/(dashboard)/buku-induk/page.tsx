"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  Camera,
  Eye,
  Loader2,
  Search,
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

interface ArchiveRecordItem {
  id: string;
  studentId: string;
  nis: string;
  nisn: string | null;
  fullName: string;
  graduationYear: number | null;
  certificateNumber: string | null;
  archivedAt: string;
  bioSnapshot: {
    gender?: string;
    birthPlace?: string | null;
    birthDate?: string | null;
    address?: string | null;
    phone?: string | null;
    entryYear?: number;
    status?: string;
    guardians?: Array<{
      relation: string;
      fullName: string;
      phone: string;
    }>;
  };
  academicHistory: {
    enrollments?: Array<{
      academicYear: string;
      className: string;
      majorName: string;
    }>;
    reportCards?: Array<{
      academicYear: string;
      semester: string;
      className: string;
      averageScore: number;
      status: string;
    }>;
  };
  epoinFinalSummary: {
    totalViolationPoints?: number;
    totalAchievementPoints?: number;
    netPoints?: number;
    sanctionCases?: Array<{
      level: string;
      status: string;
      totalPointsAtTrigger: number;
    }>;
  };
  student: {
    id: string;
    nis: string;
    nisn: string | null;
    fullName: string;
    entryYear: number;
    status: string;
  };
}

interface StudentOption {
  id: string;
  nis: string;
  fullName: string;
}

export default function BukuIndukPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [entryYear, setEntryYear] = useState("");
  const [graduationYear, setGraduationYear] = useState("");

  const [selectedArchive, setSelectedArchive] =
    useState<ArchiveRecordItem | null>(null);
  const [showSnapshotModal, setShowSnapshotModal] = useState(false);
  const [snapStudentId, setSnapStudentId] = useState("");
  const [snapGradYear, setSnapGradYear] = useState("");
  const [snapCertNo, setSnapCertNo] = useState("");
  const [snapshotConfirmOpen, setSnapshotConfirmOpen] = useState(false);

  const { data: sessionData } = useWorkspaceSession();
  const roleCode = sessionData?.data?.roleCode ?? sessionData?.data?.user?.roleCode;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (snapshotConfirmOpen) {
        setSnapshotConfirmOpen(false);
        return;
      }
      if (showSnapshotModal) {
        setShowSnapshotModal(false);
        return;
      }
      if (selectedArchive) {
        setSelectedArchive(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [snapshotConfirmOpen, showSnapshotModal, selectedArchive]);

  const canCreate = useMemo(() => {
    return roleCode === "ADMIN" || roleCode === "STAF_TU";
  }, [roleCode]);

  const archivesQuery = useQuery<ArchiveRecordItem[]>({
    queryKey: ["buku-induk-list", search, entryYear, graduationYear],
    queryFn: async () => {
      const params = new URLSearchParams({ limit: "50" });
      if (search) params.set("search", search);
      if (entryYear) params.set("entryYear", entryYear);
      if (graduationYear) params.set("graduationYear", graduationYear);
      const res = await fetch(`/api/v1/buku-induk?${params.toString()}`);
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error?.message ?? "Gagal memuat Buku Induk");
      }
      return json.data ?? [];
    },
  });

  const studentsQuery = useQuery<StudentOption[]>({
    queryKey: ["students-for-buku-induk"],
    enabled: canCreate && showSnapshotModal,
    queryFn: async () => {
      const res = await fetch("/api/v1/students?limit=100");
      const json = await res.json();
      if (!json.success) return [];
      return json.data ?? [];
    },
  });

  const snapshotMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/v1/buku-induk/${snapStudentId}/snapshot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          graduationYear: snapGradYear ? Number(snapGradYear) : null,
          certificateNumber: snapCertNo || null,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error?.message ?? "Gagal membuat snapshot");
      }
      return json.data;
    },
    onSuccess: () => {
      setSnapshotConfirmOpen(false);
      toast.success("Snapshot Buku Induk berhasil dibuat");
      setShowSnapshotModal(false);
      setSnapStudentId("");
      setSnapGradYear("");
      setSnapCertNo("");
      queryClient.invalidateQueries({ queryKey: ["buku-induk-list"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const archives = archivesQuery.data ?? [];

  return (
    <AppShell breadcrumbs={[{ label: "Administrasi & Sekolah" }, { label: "Buku Induk" }]}>
      <div className="mx-auto max-w-[96rem] space-y-6">
        <PageHeroHeader
          icon={Archive}
          eyebrow="Arsip Akademik"
          title="Buku Induk Siswa"
          description="Arsip historis untuk melihat perjalanan siswa secara utuh dan terstruktur."
          actions={
            canCreate ? (
              <button
                type="button"
                data-tour="buku-induk-snapshot-btn"
                onClick={() => setShowSnapshotModal(true)}
                className="btn-primary"
              >
                <Camera className="h-4 w-4" />
                Generate Snapshot Arsip
              </button>
            ) : undefined
          }
        />

        <div
          data-tour="buku-induk-filters"
          className="glass-panel grid grid-cols-1 gap-3 rounded-2xl p-4 md:grid-cols-4"
        >
          <div className="relative md:col-span-2">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--text-secondary)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari NIS, NISN, atau Nama Siswa..."
              className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <input
            type="number"
            value={entryYear}
            onChange={(e) => setEntryYear(e.target.value)}
            placeholder="Tahun Masuk (mis. 2024)"
            className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
          />
          <input
            type="number"
            value={graduationYear}
            onChange={(e) => setGraduationYear(e.target.value)}
            placeholder="Tahun Lulus (mis. 2027)"
            className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
          />
        </div>

        {archivesQuery.isLoading ? (
          <TableSkeleton rows={5} columns={5} />
        ) : archivesQuery.isError ? (
          <ErrorBanner
            message={(archivesQuery.error as Error).message}
            onRetry={() => archivesQuery.refetch()}
          />
        ) : archives.length === 0 ? (
          <EmptyState
            title="Belum ada arsip Buku Induk"
            description="Generate snapshot arsip untuk menyimpan data longitudinal siswa."
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-xs font-semibold uppercase text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-4 py-3">NIS / NISN</th>
                    <th className="px-4 py-3">Nama Lengkap</th>
                    <th className="px-4 py-3">Tahun Masuk / Lulus</th>
                    <th className="px-4 py-3">No. Ijazah / Sertifikat</th>
                    <th className="px-4 py-3">Diarsipkan</th>
                    <th className="px-4 py-3">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {archives.map((rec) => (
                    <tr key={rec.id} className="hover:bg-[var(--bg-subtle)]/40">
                      <td className="px-4 py-3">
                        <div className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                          {rec.nis}
                        </div>
                        {rec.nisn ? (
                          <div className="font-mono text-xs text-[var(--text-secondary)]">
                            NISN: {rec.nisn}
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                        {rec.fullName}
                      </td>
                      <td className="px-4 py-3 text-[var(--text-secondary)]">
                        Masuk: {rec.student.entryYear}
                        {rec.graduationYear
                          ? ` • Lulus: ${rec.graduationYear}`
                          : ""}
                      </td>
                      <td className="px-4 py-3 text-[var(--text-secondary)]">
                        {rec.certificateNumber || "-"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-[var(--text-secondary)]">
                        {rec.archivedAt.slice(0, 10)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedArchive(rec)}
                            className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-500/20"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Lihat Arsip
                          </button>
                          <PdfDownloadButton
                            url={`/api/v1/buku-induk/${rec.studentId}/pdf`}
                            fallbackFilename={`buku-induk-${rec.nis}.pdf`}
                            label="PDF"
                            variant="compact"
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Snapshot Generator Modal */}
      {showSnapshotModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3">
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                Generate Snapshot Buku Induk
              </h2>
              <button
                type="button"
                onClick={() => setShowSnapshotModal(false)}
                className="rounded-lg p-1 text-[var(--text-secondary)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSnapshotConfirmOpen(true);
              }}
              className="mt-4 space-y-4"
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Pilih Siswa
                </label>
                <select
                  required
                  value={snapStudentId}
                  onChange={(e) => setSnapStudentId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                >
                  <option value="">-- Pilih Siswa --</option>
                  {(studentsQuery.data ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} ({s.nis})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Tahun Lulus (Opsional)
                </label>
                <input
                  type="number"
                  value={snapGradYear}
                  onChange={(e) => setSnapGradYear(e.target.value)}
                  placeholder="2027"
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Nomor Ijazah / SKL (Opsional)
                </label>
                <input
                  type="text"
                  value={snapCertNo}
                  onChange={(e) => setSnapCertNo(e.target.value)}
                  placeholder="DN-01/Mk/2027/001"
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSnapshotModal(false)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={snapshotMutation.isPending}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
                >
                  {snapshotMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : null}
                  Tinjau & buat snapshot
                </button>
              </div>
            </form>
            {snapshotConfirmOpen && (
              <div role="alertdialog" aria-modal="true" aria-labelledby="snapshot-confirm-title" className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
                <div className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-xl">
                  <h2 id="snapshot-confirm-title" className="text-xl font-bold text-[var(--text-primary)]">Buat ulang snapshot?</h2>
                  <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">Snapshot menyimpan keadaan data siswa saat ini dan akan menggantikan arsip siswa yang sudah ada. Gunakan setelah data akademik diperiksa.</p>
                  <div className="mt-6 flex justify-end gap-2">
                    <button type="button" onClick={() => setSnapshotConfirmOpen(false)} className="min-h-11 rounded-lg border border-[var(--border-default)] px-4 text-sm font-medium">Periksa lagi</button>
                    <button type="button" disabled={snapshotMutation.isPending} onClick={() => snapshotMutation.mutate()} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white disabled:opacity-60">
                      {snapshotMutation.isPending && <Loader2 className="size-4 motion-safe:animate-spin" />} Buat snapshot
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Detail Drawer */}
      {selectedArchive ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="buku-induk-drawer-title"
          className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs"
          onClick={() => setSelectedArchive(null)}
        >
          <div
            className="glass-modal h-full w-full max-w-xl overflow-y-auto border-l border-[var(--border-default)] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-4">
              <div>
                <h2
                  id="buku-induk-drawer-title"
                  className="text-lg font-bold text-[var(--text-primary)]"
                >
                  {selectedArchive.fullName}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  NIS: {selectedArchive.nis}{" "}
                  {selectedArchive.nisn ? `• NISN: ${selectedArchive.nisn}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <PdfDownloadButton
                  url={`/api/v1/buku-induk/${selectedArchive.studentId}/pdf`}
                  fallbackFilename={`buku-induk-${selectedArchive.nis}.pdf`}
                  label="Unduh PDF"
                  variant="compact"
                />
                <button
                  type="button"
                  aria-label="Tutup detail arsip"
                  onClick={() => setSelectedArchive(null)}
                  className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="mt-5 space-y-5 text-sm">
              <details open className="rounded-xl border border-[var(--border-default)] p-4">
                <summary className="mb-2 cursor-pointer list-none text-sm font-semibold text-[var(--text-primary)] [&::-webkit-details-marker]:hidden">Biodata & Wali</summary>
                <div className="space-y-1 text-xs">
                  <p>Alamat: {selectedArchive.bioSnapshot.address || "-"}</p>
                  <p>Telepon: {selectedArchive.bioSnapshot.phone || "-"}</p>
                  <p>
                    Tahun Masuk: {selectedArchive.bioSnapshot.entryYear ?? "-"}
                  </p>
                </div>
                {(selectedArchive.bioSnapshot.guardians ?? []).length > 0 ? (
                  <div className="mt-3 space-y-1 border-t border-[var(--border-default)] pt-2 text-xs">
                    <p className="font-semibold">Wali Siswa:</p>
                    {selectedArchive.bioSnapshot.guardians?.map((g, i) => (
                      <p key={i}>
                        {g.relation}: {g.fullName} ({g.phone})
                      </p>
                    ))}
                  </div>
                ) : null}
              </details>

              <details open className="rounded-xl border border-[var(--border-default)] p-4">
                <summary className="mb-2 cursor-pointer list-none text-sm font-semibold text-[var(--text-primary)] [&::-webkit-details-marker]:hidden">Riwayat Akademik & E-Rapor</summary>
                {(selectedArchive.academicHistory.reportCards ?? []).length ===
                0 ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Belum ada riwayat E-Rapor.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {selectedArchive.academicHistory.reportCards?.map((rc, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-xs"
                      >
                        <div>
                          <div className="font-semibold">
                            {rc.className} — {rc.semester}
                          </div>
                          <div className="text-[var(--text-secondary)]">
                            {rc.academicYear} ({rc.status})
                          </div>
                        </div>
                        <span className="font-bold text-indigo-600">
                          {Number(rc.averageScore).toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </details>

              <details open className="rounded-xl border border-[var(--border-default)] p-4">
                <summary className="mb-2 cursor-pointer list-none text-sm font-semibold text-[var(--text-primary)] [&::-webkit-details-marker]:hidden">Ringkasan Akhir E-Poin</summary>
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-lg bg-rose-500/10 p-2">
                    <div className="text-[var(--text-secondary)]">Pelanggaran</div>
                    <div className="font-bold text-rose-600">
                      {selectedArchive.epoinFinalSummary.totalViolationPoints ?? 0}
                    </div>
                  </div>
                  <div className="rounded-lg bg-emerald-500/10 p-2">
                    <div className="text-[var(--text-secondary)]">Prestasi</div>
                    <div className="font-bold text-emerald-600">
                      {selectedArchive.epoinFinalSummary.totalAchievementPoints ?? 0}
                    </div>
                  </div>
                  <div className="rounded-lg bg-indigo-500/10 p-2">
                    <div className="text-[var(--text-secondary)]">Poin Bersih</div>
                    <div className="font-bold text-indigo-600">
                      {selectedArchive.epoinFinalSummary.netPoints ?? 0}
                    </div>
                  </div>
                </div>
              </details>
            </div>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
