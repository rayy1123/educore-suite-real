"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ExportStatus, ModuleCode } from "@/lib/enums";
import {
  BookmarkCheck,
  Download,
  FileBarChart,
  FileSpreadsheet,
  Loader2,
} from "lucide-react";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { PageHeroHeader } from "@/components/layout/PageHeroHeader";
import { PaperRecapDropzone } from "@/components/dashboard/PaperRecapDropzone";
import {
  EmptyState,
  ErrorBanner,
  TableSkeleton,
  toast,
} from "@/components/ui/states";
import { cn } from "@/lib/utils";

interface ExportJobItem {
  id: string;
  module: ModuleCode;
  format: string;
  status: ExportStatus;
  downloadUrl: string | null;
  errorMessage: string | null;
  completedAt: string | null;
  createdAt: string;
  requestedByUser: {
    username: string;
    roleCode: string;
  };
}

const EXPORT_MODULES = [
  { value: "EPOIN", label: "Laporan E-Poin (Prestasi & Pelanggaran)" },
  { value: "ATTENDANCE", label: "Rekap Absensi Digital" },
  { value: "CBT", label: "Hasil Ujian CBT" },
  { value: "ERAPOR", label: "Leger Nilai E-Rapor" },
  { value: "BUKU_INDUK", label: "Arsip Buku Induk Siswa" },
  { value: "STUDENTS", label: "Data Induk Siswa" },
] as const;

const REPORT_TEMPLATES: Array<{
  id: string;
  title: string;
  description: string;
  module: string;
  format: "XLSX" | "CSV";
}> = [
  {
    id: "tpl-attendance-weekly",
    title: "Template Rekap Absensi Kelas",
    description: "Ekspor langsung daftar kehadiran (Hadir, Izin, Sakit, Alpha) sesuai kelas & otoritas.",
    module: "ATTENDANCE",
    format: "XLSX",
  },
  {
    id: "tpl-epoin-discipline",
    title: "Template Audit E-Poin & Pelanggaran",
    description: "Laporan rincian prestasi, pelanggaran, dan status persetujuan poin siswa.",
    module: "EPOIN",
    format: "XLSX",
  },
  {
    id: "tpl-students-master",
    title: "Template Rekap Induk Siswa",
    description: "Rekap identitas dan penempatan rombel aktif siswa SMK Nusantara Jakarta.",
    module: "STUDENTS",
    format: "CSV",
  },
  {
    id: "tpl-erapor-grades",
    title: "Template Rekap Nilai E-Rapor",
    description: "Ringkasan nilai rapor dan status penerbitan per semester berjalan.",
    module: "ERAPOR",
    format: "XLSX",
  },
];

async function triggerBlobFileDownload(url: string, fallbackName: string): Promise<void> {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) {
    let message = "Gagal mengunduh berkas laporan";
    try {
      const json = await res.json();
      message = json?.error?.message ?? message;
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }

  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const match = /filename\*?=(?:UTF-8''|")?([^";\n]+)"?/i.exec(disposition);
  const filename = match?.[1]
    ? decodeURIComponent(match[1].replace(/"/g, ""))
    : fallbackName;

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export default function ReportsPage() {
  const queryClient = useQueryClient();
  const { data: sessionData } = useWorkspaceSession();
  const roleCode = sessionData?.data?.user?.roleCode;
  const allowedModules = sessionData?.data?.allowedModules;
  const canImportPaperRecap = roleCode === "ADMIN" || roleCode === "STAF_TU";

  const visibleExportModules = React.useMemo(() => {
    if (!allowedModules || allowedModules.length === 0) return EXPORT_MODULES;
    const set = new Set<string>(allowedModules);
    const filtered = EXPORT_MODULES.filter((m) => set.has(m.value));
    return filtered.length > 0 ? filtered : EXPORT_MODULES;
  }, [allowedModules]);

  const visibleTemplates = React.useMemo(() => {
    if (!allowedModules || allowedModules.length === 0) return REPORT_TEMPLATES;
    const set = new Set<string>(allowedModules);
    const filtered = REPORT_TEMPLATES.filter((t) => set.has(t.module));
    return filtered.length > 0 ? filtered : REPORT_TEMPLATES;
  }, [allowedModules]);

  const [selectedModule, setSelectedModule] = useState<string>("EPOIN");

  React.useEffect(() => {
    if (
      visibleExportModules.length > 0 &&
      !visibleExportModules.some((m) => m.value === selectedModule)
    ) {
      setSelectedModule(visibleExportModules[0]!.value);
    }
  }, [visibleExportModules, selectedModule]);
  const [selectedFormat, setSelectedFormat] = useState<"CSV" | "XLSX">("XLSX");
  const [downloadingJobId, setDownloadingJobId] = useState<string | null>(null);

  const {
    data: jobsData,
    isLoading,
    error,
    refetch,
  } = useQuery<{ success: boolean; data: ExportJobItem[] }>({
    queryKey: ["reports-jobs"],
    queryFn: async () => {
      const res = await fetch("/api/v1/reports/jobs?limit=30");
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memuat riwayat ekspor");
      }
      return json;
    },
  });

  const exportMutation = useMutation({
    mutationFn: async (override?: { module?: string; format?: "CSV" | "XLSX" }) => {
      const mod = override?.module ?? selectedModule;
      const fmt = override?.format ?? selectedFormat;
      const res = await fetch("/api/v1/reports/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          module: mod,
          format: fmt,
          filters: {},
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal mengekspor laporan");
      }
      return {
        ...json,
        _module: mod,
        _format: fmt,
      };
    },
    onSuccess: async (json) => {
      const mod = json._module ?? selectedModule;
      const fmt = (json._format ?? selectedFormat).toLowerCase();
      toast.success(
        `Laporan ${mod} (${fmt.toUpperCase()}) berhasil dibuat dan sedang diunduh`,
      );
      queryClient.invalidateQueries({ queryKey: ["reports-jobs"] });
      if (json?.data?.downloadUrl) {
        try {
          await triggerBlobFileDownload(
            json.data.downloadUrl,
            `laporan-${mod.toLowerCase()}.${fmt}`,
          );
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Gagal mengunduh file");
        }
      }
    },
    onError: (err: Error) => toast.error(err.message),
  });

  async function handleDownloadJob(job: ExportJobItem) {
    if (!job.downloadUrl) return;
    setDownloadingJobId(job.id);
    try {
      await triggerBlobFileDownload(
        job.downloadUrl,
        `laporan-${job.module.toLowerCase()}-${job.id.slice(0, 8)}.${job.format.toLowerCase()}`,
      );
      toast.success("Berkas laporan berhasil diunduh");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengunduh berkas");
    } finally {
      setDownloadingJobId(null);
    }
  }

  const jobs = jobsData?.data ?? [];

  return (
    <AppShell
      breadcrumbs={[
        { label: "Dashboard", href: "/" },
        { label: "Laporan & Ekspor" },
      ]}
    >
      <div className="mx-auto max-w-[96rem] space-y-6">
        <PageHeroHeader
          icon={FileBarChart}
          eyebrow="Sistem & Pelaporan"
          title="Pusat Laporan & Ekspor Data"
          description="Buat laporan CSV atau XLSX dengan cakupan data sesuai hak akses role Anda."
          accentTone="emerald"
        />

        {/* Preset Report Templates */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <BookmarkCheck className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Template Laporan Siap Pakai
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {visibleTemplates.map((tpl) => (
              <div
                key={tpl.id}
                className="flex flex-col justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent)]">
                      {tpl.module}
                    </span>
                    <span className="font-mono text-[11px] font-medium text-[var(--text-secondary)]">
                      {tpl.format}
                    </span>
                  </div>
                  <h3 className="mt-2 text-sm font-semibold text-[var(--text-primary)]">
                    {tpl.title}
                  </h3>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">
                    {tpl.description}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={exportMutation.isPending}
                  onClick={() => {
                    setSelectedModule(tpl.module);
                    setSelectedFormat(tpl.format);
                    exportMutation.mutate({ module: tpl.module, format: tpl.format });
                  }}
                  className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Ekspor Langsung
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Export Builder */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            exportMutation.mutate(undefined);
          }}
          className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6"
        >
          <div className="mb-4 flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-[var(--accent)]" />
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Buat Ekspor Baru
            </h2>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Modul Data
              </label>
              <select
                value={selectedModule}
                onChange={(e) => setSelectedModule(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
              >
                {visibleExportModules.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Format File
              </label>
              <div className="flex gap-2">
                {(["XLSX", "CSV"] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setSelectedFormat(fmt)}
                    className={cn(
                      "flex-1 rounded-lg border px-3 py-2 font-mono text-xs font-semibold transition-colors",
                      selectedFormat === fmt
                        ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                        : "border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]",
                    )}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-5 flex justify-end">
            <button
              type="submit"
              disabled={exportMutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-foreground)] hover:opacity-90 disabled:opacity-50"
            >
              {exportMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileBarChart className="h-4 w-4" />
              )}
              Generate & Unduh Laporan
            </button>
          </div>
        </form>

        {canImportPaperRecap && (
          <PaperRecapDropzone
            onSuccess={() => {
              queryClient.invalidateQueries({ queryKey: ["reports-jobs"] });
            }}
          />
        )}

        {/* Job History */}
        <div className="space-y-3">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            Riwayat Ekspor
          </h2>

          {error && (
            <ErrorBanner
              message={(error as Error).message}
              onRetry={() => refetch()}
            />
          )}

          {isLoading ? (
            <TableSkeleton rows={5} columns={5} />
          ) : jobs.length === 0 ? (
            <EmptyState
              icon={<FileBarChart className="h-6 w-6" />}
              title="Belum ada riwayat ekspor"
              description="Laporan yang Anda generate akan tercatat dan dapat diunduh ulang di sini."
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/50">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Waktu</th>
                    <th className="px-4 py-3 font-semibold">Modul</th>
                    <th className="px-4 py-3 font-semibold">Format</th>
                    <th className="px-4 py-3 font-semibold">Pemohon</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 text-right font-semibold">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {jobs.map((job) => (
                    <tr
                      key={job.id}
                      className="hover:bg-[var(--bg-subtle)]/40"
                    >
                      <td className="px-4 py-3 font-mono text-[11px] text-[var(--text-secondary)]">
                        {new Date(job.createdAt).toLocaleString("id-ID")}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-[var(--text-primary)]">
                        {job.module}
                      </td>
                      <td className="px-4 py-3 font-mono">{job.format}</td>
                      <td className="px-4 py-3">
                        {job.requestedByUser.username} (
                        {job.requestedByUser.roleCode})
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                            job.status === "COMPLETED"
                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                              : job.status === "FAILED"
                                ? "bg-red-500/15 text-red-600 dark:text-red-400"
                                : "bg-amber-500/15 text-amber-600 dark:text-amber-400",
                          )}
                        >
                          {job.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {job.status === "COMPLETED" && job.downloadUrl && (
                          <button
                            type="button"
                            disabled={downloadingJobId === job.id}
                            onClick={() => void handleDownloadJob(job)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                          >
                            {downloadingJobId === job.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Download className="h-3.5 w-3.5" />
                            )}
                            Unduh
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
