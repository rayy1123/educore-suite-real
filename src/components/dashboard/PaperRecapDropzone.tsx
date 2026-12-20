"use client";

import React, { useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Sparkles,
  UploadCloud,
  X,
  AlertCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "@/components/ui/states";

interface RecapPreviewRow {
  rowNumber: number;
  valid: boolean;
  errors: string[];
  raw: Record<string, string>;
}

interface RecapDryRunResponse {
  dryRun: true;
  detectedType: "STUDENTS" | "ATTENDANCE" | "EPOIN";
  headers: string[];
  totalRows: number;
  validCount: number;
  errorCount: number;
  rows: RecapPreviewRow[];
}

interface RecapCommitResponse {
  dryRun: false;
  detectedType: "STUDENTS" | "ATTENDANCE" | "EPOIN";
  totalRows: number;
  processedCount: number;
}

const TYPE_LABEL: Record<RecapDryRunResponse["detectedType"], string> = {
  STUDENTS: "Data Siswa",
  ATTENDANCE: "Rekap Absensi",
  EPOIN: "Rekap E-Poin",
};

interface PaperRecapDropzoneProps {
  onSuccess?: () => void;
}

export function PaperRecapDropzone({ onSuccess }: PaperRecapDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [preview, setPreview] = useState<RecapDryRunResponse | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  async function runDryRun(file: File) {
    setSelectedFile(file);
    setPreview(null);
    setParseError(null);
    setIsParsing(true);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/v1/reports/recap-import?dryRun=true", {
        method: "POST",
        body: formData,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memproses file rekap");
      }
      setPreview(json.data as RecapDryRunResponse);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal membaca file rekap";
      setParseError(message);
      toast.error(message);
    } finally {
      setIsParsing(false);
    }
  }

  async function handleCommit() {
    if (!selectedFile || !preview || preview.errorCount > 0) return;
    setIsSubmitting(true);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await fetch("/api/v1/reports/recap-import?dryRun=false", {
        method: "POST",
        body: formData,
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json?.error?.message ?? "Gagal menyimpan rekap ke database",
        );
      }

      const data = json.data as RecapCommitResponse;
      toast.success(
        `Berhasil mengisi ${data.processedCount} baris ${TYPE_LABEL[data.detectedType]} ke database.`,
      );
      setSelectedFile(null);
      setPreview(null);
      setParseError(null);
      if (inputRef.current) inputRef.current.value = "";
      onSuccess?.();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal mengimpor data rekap";
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleReset() {
    setSelectedFile(null);
    setPreview(null);
    setParseError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  const previewHeaders = preview?.headers.slice(0, 5) ?? [];

  return (
    <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--accent)]" />
            <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
              Rekap Data by Paper / Drop File
            </h3>
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Seret & lepas file rekap (.csv / .xlsx) untuk deteksi otomatis
            Siswa, Absensi, atau E-Poin lalu isi ke database.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "students", label: "Template Siswa" },
              { key: "attendance", label: "Template Absensi" },
              { key: "epoin", label: "Template E-Poin" },
            ] as const
          ).map((tpl) => (
            <a
              key={tpl.key}
              href={`/api/v1/reports/recap-import?template=${tpl.key}`}
              download
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              <Download className="h-3 w-3" />
              {tpl.label}
            </a>
          ))}
        </div>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const droppedFile = e.dataTransfer.files?.[0];
          if (droppedFile) {
            void runDryRun(droppedFile);
          }
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={cn(
          "mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors",
          isDragging
            ? "border-[var(--accent)] bg-[var(--accent-soft)]/40"
            : "border-[var(--border-default)] bg-[var(--bg-subtle)]/40 hover:border-[var(--accent)]/60",
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.xlsx"
          className="hidden"
          onChange={(e) => {
            const picked = e.target.files?.[0];
            if (picked) void runDryRun(picked);
          }}
        />
        {isParsing ? (
          <>
            <Loader2 className="h-7 w-7 animate-spin text-[var(--accent)]" />
            <p className="mt-2 text-xs font-medium text-[var(--text-primary)]">
              Menganalisis struktur kolom & memvalidasi baris...
            </p>
          </>
        ) : (
          <>
            <UploadCloud className="h-7 w-7 text-[var(--accent)]" />
            <p className="mt-2 text-sm font-medium text-[var(--text-primary)]">
              {selectedFile
                ? selectedFile.name
                : "Lepaskan file CSV / XLSX di sini atau klik untuk memilih"}
            </p>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Mendukung auto-deteksi kolom Siswa, Absensi Harian, dan E-Poin
              (maks. 5 MB)
            </p>
          </>
        )}
      </div>

      {parseError && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-500">
          <span className="flex items-center gap-1.5">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {parseError}
          </span>
          <button
            type="button"
            onClick={handleReset}
            className="rounded p-1 hover:bg-red-500/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {preview && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-semibold text-[var(--accent)]">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                {TYPE_LABEL[preview.detectedType]}
              </span>
              <span className="text-[var(--text-secondary)]">
                Total: <strong className="text-[var(--text-primary)]">{preview.totalRows}</strong>
              </span>
              <span className="text-[#10B981]">
                Valid: <strong>{preview.validCount}</strong>
              </span>
              {preview.errorCount > 0 && (
                <span className="text-[#EF4444]">
                  Error: <strong>{preview.errorCount}</strong>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleReset}
                className="rounded-lg border border-[var(--border-default)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  isSubmitting ||
                  preview.validCount === 0 ||
                  preview.errorCount > 0
                }
                onClick={handleCommit}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmitting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                Isi Otomatis ke Database
              </button>
            </div>
          </div>

          <div className="max-h-64 overflow-auto rounded-lg border border-[var(--border-default)]">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[11px] uppercase text-[var(--text-secondary)]">
                <tr>
                  <th className="px-3 py-2">#</th>
                  {previewHeaders.map((h) => (
                    <th key={h} className="px-3 py-2">
                      {h}
                    </th>
                  ))}
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {preview.rows.slice(0, 25).map((row) => (
                  <tr key={row.rowNumber} className="hover:bg-[var(--bg-subtle)]/40">
                    <td className="px-3 py-2 font-mono text-[var(--text-secondary)]">
                      {row.rowNumber}
                    </td>
                    {previewHeaders.map((h) => {
                      const normKey = h
                        .trim()
                        .toLowerCase()
                        .replace(/[\s_-]+/g, "");
                      return (
                        <td
                          key={h}
                          className="max-w-[160px] truncate px-3 py-2 text-[var(--text-primary)]"
                        >
                          {row.raw[normKey] || "-"}
                        </td>
                      );
                    })}
                    <td className="px-3 py-2">
                      {row.valid ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-[#10B981]">
                          Valid
                        </span>
                      ) : (
                        <span className="text-[11px] text-[#EF4444]">
                          {row.errors.join("; ")}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
