"use client";

import React from "react";
import type { GuidanceTier } from "@/lib/enums";
import { Lightbulb, ShieldAlert, Award, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface EpoinGaugeCardProps {
  netScore: number;
  guidanceTier: GuidanceTier;
  dailyTip: string;
  studentName: string;
  classNameLabel: string | null;
}

const TIER_META: Record<
  GuidanceTier,
  {
    label: string;
    badgeClass: string;
    icon: React.ReactNode;
    description: string;
  }
> = {
  TELADAN: {
    label: "TELADAN",
    badgeClass:
      "bg-emerald-500/15 text-[#10B981] border border-emerald-500/30",
    icon: <Award className="h-3.5 w-3.5" />,
    description: "Skor >= +50 • Perilaku & prestasi sangat baik",
  },
  NORMAL: {
    label: "NORMAL",
    badgeClass:
      "bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/25",
    icon: <CheckCircle2 className="h-3.5 w-3.5" />,
    description: "Skor -19 s.d. +49 • Kondisi kedisiplinan stabil",
  },
  SP_1: {
    label: "SP 1",
    badgeClass: "bg-amber-500/15 text-[#F59E0B] border border-amber-500/30",
    icon: <ShieldAlert className="h-3.5 w-3.5" />,
    description: "Skor -39 s.d. -20 • Surat Peringatan Tahap 1",
  },
  SP_2: {
    label: "SP 2",
    badgeClass: "bg-red-500/15 text-[#EF4444] border border-red-500/30",
    icon: <ShieldAlert className="h-3.5 w-3.5" />,
    description: "Skor -69 s.d. -40 • Surat Peringatan Tahap 2",
  },
  SP_3: {
    label: "SP 3",
    badgeClass: "bg-red-600/20 text-[#EF4444] border border-red-600/40",
    icon: <ShieldAlert className="h-3.5 w-3.5" />,
    description: "Skor -100 s.d. -70 • Pembinaan Khusus",
  },
};

const GAUGE_TICKS = [
  { label: "-100", left: "0%", alignClass: "left-0 translate-x-0" },
  { label: "-70", left: "15%", alignClass: "-translate-x-1/2" },
  { label: "-40", left: "30%", alignClass: "-translate-x-1/2" },
  { label: "-20", left: "40%", alignClass: "-translate-x-1/2" },
  { label: "0", left: "50%", alignClass: "-translate-x-1/2" },
  { label: "+50", left: "75%", alignClass: "-translate-x-1/2" },
  { label: "+100", left: "100%", alignClass: "-translate-x-full" },
] as const;

export function EpoinGaugeCard({
  netScore,
  guidanceTier,
  dailyTip,
  studentName,
  classNameLabel,
}: EpoinGaugeCardProps) {
  const tier = TIER_META[guidanceTier];
  const clamped = Math.max(-100, Math.min(100, netScore));
  const markerPercent = ((clamped + 100) / 200) * 100;

  return (
    <section className="flex flex-col justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 sm:p-5">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-secondary)]">
              Status E-Poin Siswa
            </p>
            <h2 className="mt-1 font-display text-lg font-bold text-[var(--text-primary)]">
              {studentName}
              {classNameLabel && (
                <span className="ml-2 text-sm font-medium text-[var(--text-secondary)]">
                  • {classNameLabel}
                </span>
              )}
            </h2>
          </div>

          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold",
              tier.badgeClass,
            )}
          >
            {tier.icon}
            {tier.label}
          </span>
        </div>

        {/* Big Score + Tier Info */}
        <div className="mt-5 flex items-baseline gap-3">
          <span className="font-mono text-4xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
            {clamped > 0 ? `+${clamped}` : clamped}
          </span>
          <span className="text-xs text-[var(--text-secondary)]">
            / skala -100 s.d. +100 • {tier.description}
          </span>
        </div>

        {/* Segmented Horizontal Gauge */}
        <div className="mt-5">
          <div className="relative pt-2 pb-1">
            {/* Marker */}
            <div
              className="absolute top-0 z-10 -translate-x-1/2 transition-all duration-300"
              style={{ left: `${markerPercent}%` }}
              aria-label={`Posisi skor ${clamped}`}
            >
              <div className="h-5 w-1.5 rounded-full bg-[var(--text-primary)] ring-2 ring-[var(--bg-surface)]" />
            </div>

            {/* Segmented Bar (-100..-70:15%, -70..-40:15%, -40..-20:10%, -20..+50:35%, +50..+100:25%) */}
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
              <div
                className="h-full bg-[#EF4444]"
                style={{ width: "15%" }}
                title="SP 3 (-100 s.d. -70)"
              />
              <div
                className="h-full bg-[#F97316]"
                style={{ width: "15%" }}
                title="SP 2 (-69 s.d. -40)"
              />
              <div
                className="h-full bg-[#F59E0B]"
                style={{ width: "10%" }}
                title="SP 1 (-39 s.d. -20)"
              />
              <div
                className="h-full bg-slate-400/60 dark:bg-slate-600"
                style={{ width: "35%" }}
                title="NORMAL (-19 s.d. +49)"
              />
              <div
                className="h-full bg-[#10B981]"
                style={{ width: "25%" }}
                title="TELADAN (+50 s.d. +100)"
              />
            </div>
          </div>

          <div className="relative mt-1.5 h-4 w-full font-mono text-[10px] leading-none text-[var(--text-secondary)] tabular-nums sm:text-[11px]">
            {GAUGE_TICKS.map((tick) => (
              <span
                key={tick.label}
                className={cn("absolute top-0 whitespace-nowrap", tick.alignClass)}
                style={{ left: tick.left }}
              >
                {tick.label}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Daily Discipline Tip Banner */}
      <div className="mt-5 flex items-start gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 p-3.5">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
          <Lightbulb className="h-4 w-4" />
        </div>
        <div>
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            Tips Disiplin Hari Ini
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)]">
            {dailyTip}
          </p>
        </div>
      </div>
    </section>
  );
}
