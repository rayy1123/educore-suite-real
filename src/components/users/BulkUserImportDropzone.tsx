"use client";

import React, { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "@/components/ui/states";
import { cn } from "@/lib/utils";
import type { RoleCode } from "@/lib/enums";

interface BulkPreviewRow {
  rowNumber: number;
  roleCode: RoleCode;
  roleLabel: string;
  username: string;
  fullName: string;
  email: string | null;
  className: string | null;
}

interface BulkImportResult {
  dryRun: boolean;
  totalRows: number;
  validCount: number;
  errorCount: number;
  insertedCount: number;
  summaryByRole: Record<RoleCode, number>;
  previewRows: BulkPreviewRow[];
  errors: Array<{ rowNumber: number; username: string; message: string }>;
}

const ROLE_DISPLAY: Record<RoleCode, string> = {
  SISWA: "Siswa / Siswi",
  GURU: "Guru",
  STAF_TU: "Tendik (Staf TU)",
  PEMBINA_ESKUL: "Pembina Eskul",
  WAKIL_KEPALA_SEKOLAH: "Wakil Kepala",
  ADMIN: "Kepala Sekolah / Admin",
};

export function BulkUserImportDropzone() {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<BulkImportResult | null>(null);

  const runImportMutation = useMutation({
    mutationFn: async ({ file, dryRun }: { file: File; dryRun: boolean }) => {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(`/api/v1/users/import?dryRun=${dryRun ? "true" : "false"}`, {
        method: "POST",
        body: formData,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memproses file Excel");
      }
      return json.data as BulkImportResult;
    },
    onSuccess: (data, vars) => {
      if (vars.dryRun) {
        setPreview(data);
        if (data.errorCount > 0) {
          toast.error(
            `Preview selesai (${data.errorCount} baris perlu diperbaiki)`,
          );
        } else {
          toast.success(
            `${data.validCount} akun valid siap diimpor ke database`,
          );
        }
      } else {
        toast.success(`${data.insertedCount} akun baru berhasil dibuat!`);
        setSelectedFile(null);
        setPreview(null);
        queryClient.invalidateQueries({ queryKey: ["users-list"] });
        queryClient.invalidateQueries({ queryKey: ["students-list"] });
        queryClient.invalidateQueries({ queryKey: ["teachers-list"] });
      }
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const handleFilePicked = (file: File | undefined | null) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      toast.error("Format harus .xlsx sesuai template resmi");
      return;
    }
    setSelectedFile(file);
    runImportMutation.mutate({ file, dryRun: true });
  };

  return (
    <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-xs">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              Impor Massal Akun Multi-Role via Excel (Drag & Drop)
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Buat akun <span className="font-semibold">Siswa, Siswi, Guru, Tendik (Staf TU), Pembina Eskul, Wakil Kepala Sekolah,</span> hingga <span className="font-semibold">Kepala Sekolah</span> sekaligus dalam 1 file `.xlsx` rapi.
            </p>
          </div>
        </div>
        <a
          href="/api/v1/users/import"
          download="template-bulk-akun-educore-nusantara.xlsx"
          className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
        >
          <Download className="h-3.5 w-3.5 text-[var(--accent)]" />
          Unduh Template Excel (.xlsx)
        </a>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFilePicked(e.dataTransfer.files?.[0]);
        }}
        onClick={() => inputRef.current?.click()}
        className={cn(
          "mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-colors",
          dragging
            ? "border-[var(--accent)] bg-[var(--accent-soft)]/40"
            : "border-[var(--border-default)] bg-[var(--bg-subtle)]/40 hover:border-[var(--accent)]",
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx"
          className="hidden"
          onChange={(e) => {
            handleFilePicked(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {runImportMutation.isPending ? (
          <Loader2 className="h-7 w-7 animate-spin text-[var(--accent)]" />
        ) : (
          <Upload className="h-7 w-7 text-[var(--accent)]" />
        )}
        <p className="mt-2 text-sm font-semibold text-[var(--text-primary)]">
          {selectedFile
            ? selectedFile.name
            : "Tarik & lepas file .xlsx di sini, atau klik untuk memilih file"}
        </p>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">
          Sistem akan memvalidasi role, username, kelas siswa, dan email terlebih dahulu (Dry-Run) sebelum menyimpan.
        </p>
      </div>

      {/* Preview Result */}
      {preview && (
        <div className="mt-4 space-y-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 font-semibold text-[var(--text-primary)]">
                Total Baris: {preview.totalRows}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Valid: {preview.validCount}
              </span>
              {preview.errorCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2.5 py-1 font-semibold text-red-700 dark:text-red-300">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Bermasalah: {preview.errorCount}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedFile(null);
                setPreview(null);
              }}
              className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Per-role counts */}
          <div className="flex flex-wrap gap-2">
            {(Object.keys(preview.summaryByRole) as RoleCode[])
              .filter((k) => preview.summaryByRole[k] > 0)
              .map((k) => (
                <span
                  key={k}
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)]"
                >
                  {ROLE_DISPLAY[k]}: <strong>{preview.summaryByRole[k]}</strong>
                </span>
              ))}
          </div>

          {preview.errors.length > 0 && (
            <div className="max-h-40 overflow-auto rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
              <p className="font-bold">Baris perlu diperbaiki sebelum impor:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {preview.errors.map((e, i) => (
                  <li key={`${e.rowNumber}-${i}`}>
                    Baris {e.rowNumber} ({e.username}): {e.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {preview.previewRows.length > 0 && (
            <div className="max-h-56 overflow-auto rounded-lg border border-[var(--border-default)]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--bg-subtle)] text-[11px] uppercase text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-3 py-2">Baris</th>
                    <th className="px-3 py-2">Peran</th>
                    <th className="px-3 py-2">Username</th>
                    <th className="px-3 py-2">Nama Lengkap</th>
                    <th className="px-3 py-2">Kelas / Email</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-default)]">
                  {preview.previewRows.map((r) => (
                    <tr key={`${r.rowNumber}-${r.username}`}>
                      <td className="px-3 py-2 font-mono">{r.rowNumber}</td>
                      <td className="px-3 py-2 font-semibold">{r.roleLabel}</td>
                      <td className="px-3 py-2 font-mono">{r.username}</td>
                      <td className="px-3 py-2">{r.fullName}</td>
                      <td className="px-3 py-2 text-[var(--text-secondary)]">
                        {r.className ? `${r.className} • ` : ""}
                        {r.email ?? "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={
                runImportMutation.isPending ||
                !selectedFile ||
                preview.validCount === 0 ||
                preview.errorCount > 0
              }
              onClick={() => {
                if (selectedFile) {
                  runImportMutation.mutate({ file: selectedFile, dryRun: false });
                }
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {runImportMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              Impor {preview.validCount} Akun Sekarang
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
