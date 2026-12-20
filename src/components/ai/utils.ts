import type { AiPaginationMeta, AiPaginatedResult } from "./types";

interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  meta?: AiPaginationMeta;
  error?: {
    code?: string;
    message?: string;
  };
}

/**
 * Fetches JSON from an EduCore API endpoint and unwraps the standard envelope.
 */
export async function fetchAiJson<T>(
  url: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(url, init);
  const json = (await res.json()) as ApiEnvelope<T>;
  if (!res.ok || !json.success) {
    throw new Error(json.error?.message ?? "Permintaan EduCore AI gagal");
  }
  return json.data as T;
}

/**
 * Fetches paginated JSON from an EduCore API endpoint, preserving `meta`.
 */
export async function fetchAiPaginated<T>(
  url: string,
  init?: RequestInit,
): Promise<AiPaginatedResult<T>> {
  const res = await fetch(url, init);
  const json = (await res.json()) as ApiEnvelope<T[]>;
  if (!res.ok || !json.success) {
    throw new Error(json.error?.message ?? "Permintaan EduCore AI gagal");
  }
  const items = Array.isArray(json.data) ? json.data : [];
  return {
    items,
    meta: json.meta ?? {
      page: 1,
      limit: items.length || 20,
      total: items.length,
      totalPages: 1,
    },
  };
}

export function formatAiDateTime(isoString: string | null | undefined): string {
  if (!isoString) return "-";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function getProviderBadgeInfo(providerMode: string | null | undefined) {
  const isGemini = providerMode === "gemini";
  return {
    isGemini,
    label: isGemini ? "EduCore-AI v1" : "EduCore-AI Local",
    shortLabel: isGemini ? "EduCore-AI v1" : "Local Planner",
    className: isGemini
      ? "border-emerald-500/30 bg-emerald-500/10 text-[#10B981]"
      : "border-sky-500/30 bg-sky-500/10 text-[#0EA5E9]",
  };
}

export const SESSION_STATUS_META: Record<
  string,
  { label: string; className: string }
> = {
  ACTIVE: {
    label: "Aktif",
    className: "border-sky-500/30 bg-sky-500/15 text-[#0EA5E9]",
  },
  WAITING_APPROVAL: {
    label: "Menunggu Persetujuan",
    className: "border-amber-500/30 bg-amber-500/15 text-[#F59E0B]",
  },
  COMPLETED: {
    label: "Selesai",
    className: "border-emerald-500/30 bg-emerald-500/15 text-[#10B981]",
  },
  FAILED: {
    label: "Gagal",
    className: "border-red-500/30 bg-red-500/15 text-[#EF4444]",
  },
  CANCELLED: {
    label: "Dibatalkan",
    className:
      "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
  },
};

export const APPROVAL_STATUS_META: Record<
  string,
  { label: string; className: string }
> = {
  PENDING: {
    label: "Menunggu",
    className: "border-amber-500/30 bg-amber-500/15 text-[#F59E0B]",
  },
  APPROVED: {
    label: "Disetujui",
    className: "border-sky-500/30 bg-sky-500/15 text-[#0EA5E9]",
  },
  EXECUTED: {
    label: "Dieksekusi",
    className: "border-emerald-500/30 bg-emerald-500/15 text-[#10B981]",
  },
  REJECTED: {
    label: "Ditolak",
    className: "border-red-500/30 bg-red-500/15 text-[#EF4444]",
  },
  EXPIRED: {
    label: "Kedaluwarsa",
    className:
      "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
  },
  FAILED: {
    label: "Gagal",
    className: "border-red-500/30 bg-red-500/15 text-[#EF4444]",
  },
};
