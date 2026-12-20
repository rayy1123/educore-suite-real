"use client";

import React, { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { downloadPdfFile } from "@/lib/pdf-download";
import { toast } from "@/components/ui/states";
import { cn } from "@/lib/utils";

export interface PdfDownloadButtonProps {
  url: string;
  fallbackFilename: string;
  label?: string;
  variant?: "primary" | "outline" | "compact";
  className?: string;
  disabled?: boolean;
  title?: string;
}

export function PdfDownloadButton({
  url,
  fallbackFilename,
  label = "Unduh PDF",
  variant = "outline",
  className,
  disabled = false,
  title,
}: PdfDownloadButtonProps) {
  const [downloading, setDownloading] = useState(false);

  const handleClick = async () => {
    if (downloading || disabled) return;
    setDownloading(true);
    try {
      const result = await downloadPdfFile(url, fallbackFilename);
      toast.success("PDF berhasil diunduh", result.filename);
    } catch (err) {
      toast.error(
        "Gagal membuat PDF",
        err instanceof Error ? err.message : "Terjadi kesalahan saat mengunduh dokumen",
      );
    } finally {
      setDownloading(false);
    }
  };

  const baseClass =
    variant === "primary"
      ? "btn-primary text-xs"
      : variant === "compact"
        ? "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--glass-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)] backdrop-blur-sm transition-all hover:border-[var(--accent)] active:scale-[0.98] disabled:opacity-50"
        : "btn-secondary text-xs";

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled || downloading}
      title={title ?? label}
      className={cn(baseClass, className)}
    >
      {downloading ? (
        <Loader2
          className={cn(
            "animate-spin",
            variant === "compact" ? "h-3 w-3" : "h-4 w-4",
          )}
        />
      ) : (
        <Download
          className={variant === "compact" ? "h-3 w-3" : "h-4 w-4"}
        />
      )}
      <span>{downloading ? "Membuat PDF..." : label}</span>
    </button>
  );
}
