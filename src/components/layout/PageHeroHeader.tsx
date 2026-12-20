"use client";

import React from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface PageHeroHeaderProps {
  icon: LucideIcon;
  eyebrow?: string;
  title: string;
  description?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  accentTone?: "accent" | "emerald" | "sky" | "amber" | "rose";
  className?: string;
}

const TONE_CLASSES: Record<
  NonNullable<PageHeroHeaderProps["accentTone"]>,
  string
> = {
  accent:
    "bg-[var(--accent)] text-[var(--accent-foreground)] shadow-[0_12px_24px_-12px_var(--accent-glow)]",
  emerald:
    "bg-emerald-600 text-white shadow-[0_12px_24px_-12px_rgba(5,150,105,0.6)]",
  sky: "bg-sky-600 text-white shadow-[0_12px_24px_-12px_rgba(2,132,199,0.6)]",
  amber:
    "bg-[var(--bento-yellow)] text-[var(--bento-yellow-ink)] shadow-[0_12px_24px_-12px_rgba(202,138,4,0.7)]",
  rose: "bg-rose-600 text-white shadow-[0_12px_24px_-12px_rgba(225,29,72,0.6)]",
};

export function PageHeroHeader({
  icon: Icon,
  eyebrow,
  title,
  description,
  badge,
  actions,
  accentTone = "accent",
  className,
}: PageHeroHeaderProps) {
  return (
    <header className={cn("bento-card px-4 py-4 sm:px-5", className)}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3.5">
          <div
            className={cn(
              "flex size-12 shrink-0 items-center justify-center rounded-2xl transition-transform duration-150",
              TONE_CLASSES[accentTone],
            )}
            aria-hidden="true"
          >
            <Icon className="h-5 w-5" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-xl font-extrabold tracking-tight text-[var(--text-primary)] sm:text-2xl">
                {title}
              </h1>
              {eyebrow && <span className="bento-chip text-[11px]">{eyebrow}</span>}
              {badge}
            </div>
            {description && (
              <p className="mt-0.5 max-w-2xl truncate text-xs text-[var(--text-secondary)] sm:text-sm sm:whitespace-normal">
                {description}
              </p>
            )}
          </div>
        </div>

        {actions && (
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            {actions}
          </div>
        )}
      </div>
    </header>
  );
}
