"use client";

import React, { useEffect } from "react";
import { create } from "zustand";
import {
  AlertCircle,
  CheckCircle2,
  Inbox,
  Info,
  RefreshCw,
  X,
  AlertTriangle,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ============================================================================
// 1. LOADING SKELETONS
// ============================================================================

export function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-lg bg-[var(--bg-subtle)] motion-safe:animate-pulse",
        className,
      )}
      {...props}
    />
  );
}

export function CardSkeleton() {
  return (
    <div className="glass-panel rounded-2xl p-5">
      <div className="flex items-center justify-between">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-8 w-8 rounded-lg" />
      </div>
      <Skeleton className="mt-4 h-8 w-20" />
      <Skeleton className="mt-2 h-3 w-36" />
    </div>
  );
}

export function TableSkeleton({
  rows = 5,
  columns = 5,
}: {
  rows?: number;
  columns?: number;
}) {
  return (
    <div className="glass-panel overflow-hidden rounded-2xl">
      <div className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-4 py-3">
        <div className="flex gap-4">
          {Array.from({ length: columns }).map((_, idx) => (
            <Skeleton key={idx} className="h-4 flex-1" />
          ))}
        </div>
      </div>
      <div className="divide-y divide-[var(--border-default)]">
        {Array.from({ length: rows }).map((_, rowIdx) => (
          <div key={rowIdx} className="flex items-center gap-4 px-4 py-3.5">
            {Array.from({ length: columns }).map((_, colIdx) => (
              <Skeleton
                key={colIdx}
                className={cn("h-4 flex-1", colIdx === 0 && "max-w-[160px]")}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// 2. EMPTY STATE
// ============================================================================

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "glass-panel flex flex-col items-center justify-center rounded-2xl border-dashed px-6 py-12 text-center",
        className,
      )}
    >
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/20">
        {icon ?? <Inbox className="h-7 w-7" />}
      </div>
      <h3 className="mt-4 text-base font-semibold text-[var(--text-primary)]">
        {title}
      </h3>
      {description && (
        <p className="mt-1 max-w-md text-sm text-[var(--text-secondary)]">
          {description}
        </p>
      )}
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="btn-primary mt-5"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

// ============================================================================
// 3. ERROR BANNER
// ============================================================================

export interface ErrorBannerProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorBanner({
  title = "Data belum bisa dimuat",
  message,
  onRetry,
  className,
}: ErrorBannerProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-700 dark:text-red-300 sm:flex-row sm:items-center sm:justify-between",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#EF4444]" />
        <div>
          <p className="text-sm font-semibold">{title}</p>
          <p className="text-sm opacity-90">{message}</p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-red-500/30 bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Coba lagi
        </button>
      )}
    </div>
  );
}

// ============================================================================
// 4. TOAST / SONNER NOTIFICATION SYSTEM (Top-Right, Auto-Dismiss 4s)
// ============================================================================

export type ToastVariant = "success" | "error" | "warning" | "info";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
  durationMs?: number;
  action?: ToastAction;
}

export interface ToastOptions {
  durationMs?: number;
  action?: ToastAction;
}

interface ToastStore {
  toasts: ToastItem[];
  addToast: (item: Omit<ToastItem, "id">) => string;
  removeToast: (id: string) => void;
}

export const useToastStore = create<ToastStore>((set) => ({
  toasts: [],
  addToast: (item) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((state) => ({ toasts: [...state.toasts, { ...item, id }] }));
    return id;
  },
  removeToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),
}));

export const toast = {
  success: (title: string, description?: string, opts?: ToastOptions) =>
    useToastStore.getState().addToast({ title, description, variant: "success", ...opts }),
  error: (title: string, description?: string, opts?: ToastOptions) =>
    useToastStore.getState().addToast({ title, description, variant: "error", ...opts }),
  warning: (title: string, description?: string, opts?: ToastOptions) =>
    useToastStore.getState().addToast({ title, description, variant: "warning", ...opts }),
  info: (title: string, description?: string, opts?: ToastOptions) =>
    useToastStore.getState().addToast({ title, description, variant: "info", ...opts }),
};

const VARIANT_CONFIG: Record<
  ToastVariant,
  { icon: React.ReactNode; borderClass: string }
> = {
  success: {
    icon: <CheckCircle2 className="h-5 w-5 text-[#10B981]" />,
    borderClass: "border-emerald-500/30",
  },
  error: {
    icon: <AlertCircle className="h-5 w-5 text-[#EF4444]" />,
    borderClass: "border-red-500/30",
  },
  warning: {
    icon: <AlertTriangle className="h-5 w-5 text-[#F59E0B]" />,
    borderClass: "border-amber-500/30",
  },
  info: {
    icon: <Info className="h-5 w-5 text-[#0EA5E9]" />,
    borderClass: "border-sky-500/30",
  },
};

function ToastCard({ item }: { item: ToastItem }) {
  const removeToast = useToastStore((s) => s.removeToast);
  const cfg = VARIANT_CONFIG[item.variant];
  const [leaving, setLeaving] = React.useState(false);

  const dismissWithAnim = React.useCallback(() => {
    setLeaving(true);
    setTimeout(() => {
      removeToast(item.id);
    }, 180);
  }, [item.id, removeToast]);

  useEffect(() => {
    const duration = item.durationMs ?? (item.action ? 6000 : 4000);
    const timer = setTimeout(() => {
      dismissWithAnim();
    }, duration);
    return () => clearTimeout(timer);
  }, [item.action, item.durationMs, dismissWithAnim]);

  return (
    <div
      role="status"
      className={cn(
        "glass-elevated pointer-events-auto flex w-80 max-w-[calc(100vw-2rem)] items-start gap-2.5 rounded-xl border p-3.5 shadow-lg sm:w-96",
        leaving ? "animate-blow-out" : "animate-blow-in",
        cfg.borderClass,
      )}
    >
      <div className="mt-0.5 shrink-0">{cfg.icon}</div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-[var(--text-primary)]">
          {item.title}
        </p>
        {item.description && (
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {item.description}
          </p>
        )}
      </div>
      {item.action && (
        <button
          type="button"
          onClick={() => {
            item.action?.onClick();
            dismissWithAnim();
          }}
          className="shrink-0 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-bold text-[var(--accent)] transition-transform hover:scale-[1.03] active:scale-95"
        >
          {item.action.label}
        </button>
      )}
      <button
        type="button"
        aria-label="Tutup notifikasi"
        onClick={dismissWithAnim}
        className="shrink-0 rounded-md p-1 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

export function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts);
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-[70] flex flex-col gap-2"
    >
      {toasts.map((item) => (
        <ToastCard key={item.id} item={item} />
      ))}
    </div>
  );
}
