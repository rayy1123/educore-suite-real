"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  BookOpenCheck,
  Calendar,
  CalendarCheck2,
  Megaphone,
  Pin,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/ui/states";
import { EpoinGaugeCard } from "./EpoinGaugeCard";
import { AttendanceDonutCard } from "./AttendanceDonutCard";
import { StudentReactiveGuidance } from "./StudentReactiveGuidance";
import type { StudentDashboardSummary } from "./types";

interface StudentDashboardProps {
  data: StudentDashboardSummary;
}

type ActivityFilter = "ALL" | "ACHIEVEMENT" | "VIOLATION" | "ATTENDANCE";
type CategoryTab = "ACHIEVEMENT" | "VIOLATION";

function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

export function StudentDashboard({ data }: StudentDashboardProps) {
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("ALL");
  const [categoryTab, setCategoryTab] = useState<CategoryTab>("ACHIEVEMENT");

  const filteredActivities = useMemo(() => {
    if (activityFilter === "ALL") return data.recentActivities;
    return data.recentActivities.filter((item) => item.kind === activityFilter);
  }, [data.recentActivities, activityFilter]);

  const activeCategories =
    categoryTab === "ACHIEVEMENT"
      ? data.pointCategories.achievements
      : data.pointCategories.violations;

  const activeAttendance =
    data.activeSemester?.number === 2
      ? data.attendanceBySemester.semester2
      : data.attendanceBySemester.semester1;

  const kpiCards: Array<{
    label: string;
    value: string;
    sub: string;
    icon: typeof TrendingUp;
    tone: string;
    href?: string;
  }> = [
    {
      label: "Prestasi (+)",
      value: `+${data.epoin.achievementTotal}`,
      sub: "Total poin disetujui",
      icon: TrendingUp,
      tone: "text-[#10B981] bg-emerald-500/15",
    },
    {
      label: "Pelanggaran (-)",
      value: `-${data.epoin.violationTotal}`,
      sub: "Total poin pelanggaran",
      icon: TrendingDown,
      tone: "text-[#EF4444] bg-red-500/15",
    },
    {
      label: "Kehadiran Semester",
      value: `${activeAttendance.percentage}%`,
      sub: `${activeAttendance.total} sesi tercatat`,
      icon: CalendarCheck2,
      tone: "text-[var(--accent)] bg-[var(--accent-soft)]",
    },
    {
      label: "Ujian CBT",
      value: `${data.upcomingExams.length}`,
      sub:
        data.upcomingExams[0]?.title ??
        "Tidak ada ujian terjadwal",
      icon: BookOpenCheck,
      tone: "text-[#0EA5E9] bg-sky-500/15",
      href: "/cbt",
    },
  ];

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Hero Status Row */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 xl:grid-cols-2">
        <EpoinGaugeCard
          netScore={data.epoin.netScore}
          guidanceTier={data.epoin.guidanceTier}
          dailyTip={data.epoin.dailyTip}
          studentName={data.student.fullName}
          classNameLabel={data.student.className}
        />
        <AttendanceDonutCard
          semester1={data.attendanceBySemester.semester1}
          semester2={data.attendanceBySemester.semester2}
          defaultSemester={data.activeSemester?.number ?? 1}
        />
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          const cardBody = (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  {card.label}
                </span>
                <div
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                    card.tone,
                  )}
                >
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-2.5 font-mono text-xl font-bold text-[var(--text-primary)] tabular-nums sm:mt-3 sm:text-2xl">
                {card.value}
              </p>
              <p className="mt-1 truncate text-xs text-[var(--text-secondary)]">
                {card.sub}
              </p>
            </>
          );

          if (card.href) {
            return (
              <Link
                key={card.label}
                href={card.href}
                className="glass-panel block rounded-2xl p-3.5 transition-all hover:-translate-y-0.5 hover:border-[var(--accent)] sm:p-5"
              >
                {cardBody}
              </Link>
            );
          }

          return (
            <div
              key={card.label}
              className="glass-panel rounded-2xl p-3.5 sm:p-5"
            >
              {cardBody}
            </div>
          );
        })}
      </div>

      {/* Reactive Guidance & "Where to do what" Directory */}
      <StudentReactiveGuidance data={data} />

      {/* Lower 2-Column Grid */}
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-12">
        {/* Left: Filterable Recent Activity Feed */}
        <section className="glass-panel rounded-2xl p-4 sm:p-5 lg:col-span-7">
          <div className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Aktivitas Terbaru
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Riwayat poin prestasi, pelanggaran, dan absensi terbaru
                </p>
              </div>
              <Link
                href="/epoin"
                className="shrink-0 text-xs font-semibold text-[var(--accent)] hover:underline"
              >
                Lihat Semua <span aria-hidden="true">→</span>
              </Link>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { key: "ALL", label: "Semua" },
                  { key: "ACHIEVEMENT", label: "Prestasi" },
                  { key: "VIOLATION", label: "Pelanggaran" },
                  { key: "ATTENDANCE", label: "Absensi" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActivityFilter(tab.key)}
                  className={cn(
                    "rounded-full px-3 py-1 text-xs font-medium transition-colors",
                    activityFilter === tab.key
                      ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                      : "bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4">
            {filteredActivities.length === 0 ? (
              <EmptyState
                title="Belum ada aktivitas"
                description="Belum ada catatan aktivitas untuk filter yang dipilih."
              />
            ) : (
              <ul className="divide-y divide-[var(--border-default)]">
                {filteredActivities.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={cn(
                          "mt-1 h-2.5 w-2.5 shrink-0 rounded-full",
                          item.kind === "ACHIEVEMENT" && "bg-[#10B981]",
                          item.kind === "VIOLATION" && "bg-[#EF4444]",
                          item.kind === "ATTENDANCE" && "bg-[#0EA5E9]",
                        )}
                      />
                      <div>
                        <p className="text-sm font-medium text-[var(--text-primary)]">
                          {item.title}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {item.subtitle}
                        </p>
                        <p className="mt-1 flex items-center gap-1 font-mono text-[11px] text-[var(--text-secondary)]">
                          <Calendar className="h-3 w-3" />
                          {formatShortDate(item.timestamp)}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      {typeof item.points === "number" ? (
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums",
                            item.points >= 0
                              ? "bg-emerald-500/15 text-[#10B981]"
                              : "bg-red-500/15 text-[#EF4444]",
                          )}
                        >
                          {item.points > 0 ? `+${item.points}` : item.points}
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
                          {item.status}
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Right: Category Browser + Pinned Announcements */}
        <div className="space-y-4 sm:space-y-6 lg:col-span-5">
          {/* Category Browser */}
          <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Kategori Poin
                </h3>
                <Link
                  href="/epoin"
                  className="text-xs font-semibold text-[var(--accent)] hover:underline"
                >
                  Lihat Semua <span aria-hidden="true">→</span>
                </Link>
              </div>
              <div className="inline-flex rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-1">
                <button
                  type="button"
                  onClick={() => setCategoryTab("ACHIEVEMENT")}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    categoryTab === "ACHIEVEMENT"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)]",
                  )}
                >
                  Prestasi
                </button>
                <button
                  type="button"
                  onClick={() => setCategoryTab("VIOLATION")}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                    categoryTab === "VIOLATION"
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                      : "text-[var(--text-secondary)]",
                  )}
                >
                  Pelanggaran
                </button>
              </div>
            </div>

            <div className="mt-4 max-h-64 space-y-2 overflow-y-auto pr-1">
              {activeCategories.length === 0 ? (
                <EmptyState
                  title="Belum ada kategori"
                  description="Katalog kategori poin belum tersedia."
                />
              ) : (
                activeCategories.map((cat) => (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                        {cat.name}
                      </p>
                      <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                        {cat.code}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums",
                        cat.type === "ACHIEVEMENT"
                          ? "bg-emerald-500/15 text-[#10B981]"
                          : "bg-red-500/15 text-[#EF4444]",
                      )}
                    >
                      {cat.type === "ACHIEVEMENT"
                        ? `+${cat.points}`
                        : `-${cat.points}`}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Pinned Announcements */}
          <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                Pengumuman Sekolah
              </h3>
            </div>

            <div className="mt-4 space-y-3">
              {data.announcements.length === 0 ? (
                <EmptyState
                  title="Tidak ada pengumuman"
                  description="Belum ada pengumuman aktif saat ini."
                />
              ) : (
                data.announcements.map((ann) => (
                  <article
                    key={ann.id}
                    className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                        {ann.title}
                      </h4>
                      {ann.isPinned && (
                        <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      )}
                    </div>
                    <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {ann.body}
                    </p>
                    <p className="mt-2 font-mono text-[11px] text-[var(--text-secondary)]">
                      {formatShortDate(ann.publishedAt)}
                    </p>
                  </article>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
