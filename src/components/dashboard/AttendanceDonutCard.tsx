"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { CalendarCheck2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SemesterAttendanceStats } from "./types";

interface AttendanceDonutCardProps {
  semester1: SemesterAttendanceStats;
  semester2: SemesterAttendanceStats;
  defaultSemester?: number;
}

const STATUS_ITEMS = [
  { key: "hadir" as const, label: "Hadir", color: "#10B981" },
  { key: "izin" as const, label: "Izin", color: "#F59E0B" },
  { key: "sakit" as const, label: "Sakit", color: "#0EA5E9" },
  { key: "alpha" as const, label: "Alpha", color: "#EF4444" },
];

export function AttendanceDonutCard({
  semester1,
  semester2,
  defaultSemester = 1,
}: AttendanceDonutCardProps) {
  const [selectedSemester, setSelectedSemester] = useState<1 | 2>(
    defaultSemester === 2 ? 2 : 1,
  );

  const activeStats = selectedSemester === 1 ? semester1 : semester2;

  const chartData = STATUS_ITEMS.map((item) => ({
    name: item.label,
    value: activeStats[item.key],
    color: item.color,
  })).filter((d) => d.value > 0);

  return (
    <section className="flex flex-col justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-secondary)]">
            Rekap Absensi Semester
          </p>
          <h2 className="mt-1 font-display text-lg font-bold text-[var(--text-primary)]">
            Kehadiran {selectedSemester === 1 ? "Semester 1" : "Semester 2"}
          </h2>
        </div>

        {/* Semester Toggle Pills */}
        <div
          role="tablist"
          aria-label="Pilih Semester"
          className="inline-flex rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedSemester === 1}
            onClick={() => setSelectedSemester(1)}
            className={cn(
              "rounded-md px-3 py-1 text-xs font-medium transition-colors",
              selectedSemester === 1
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
            )}
          >
            Semester 1
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={selectedSemester === 2}
            onClick={() => setSelectedSemester(2)}
            className={cn(
              "rounded-md px-3 py-1 text-xs font-medium transition-colors",
              selectedSemester === 2
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
            )}
          >
            Semester 2
          </button>
        </div>
      </div>

      {/* Chart + Breakdown */}
      <div className="mt-4 flex flex-col items-center gap-4 sm:mt-5 sm:flex-row sm:gap-5">
        <div className="relative flex h-36 w-36 shrink-0 items-center justify-center sm:h-44 sm:w-44">
          {activeStats.total === 0 ? (
            <div className="flex h-32 w-32 flex-col items-center justify-center rounded-full border-8 border-[var(--bg-subtle)] text-center sm:h-36 sm:w-36">
              <CalendarCheck2 className="h-5 w-5 text-[var(--text-secondary)]" />
              <span className="mt-1 font-mono text-sm font-bold text-[var(--text-primary)]">
                0%
              </span>
              <span className="text-[10px] text-[var(--text-secondary)]">
                Belum ada data
              </span>
            </div>
          ) : (
            <>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={chartData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius="68%"
                    outerRadius="92%"
                    paddingAngle={2}
                    strokeWidth={0}
                  >
                    {chartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value: number, name: string) => [
                      `${value} sesi`,
                      name,
                    ]}
                    contentStyle={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-default)",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-mono text-xl font-bold text-[var(--text-primary)] tabular-nums sm:text-2xl">
                  {activeStats.percentage}%
                </span>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Kehadiran
                </span>
              </div>
            </>
          )}
        </div>

        <div className="grid w-full flex-1 grid-cols-2 gap-2.5">
          {STATUS_ITEMS.map((item) => (
            <div
              key={item.key}
              className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3 py-2.5"
            >
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: item.color }}
                />
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  {item.label}
                </span>
              </div>
              <p className="mt-1 font-mono text-lg font-bold text-[var(--text-primary)] tabular-nums">
                {activeStats[item.key]}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
        <p className="text-xs text-[var(--text-secondary)]">
          Total sesi tercatat:{" "}
          <span className="font-mono font-semibold text-[var(--text-primary)] tabular-nums">
            {activeStats.total}
          </span>{" "}
          pertemuan
        </p>
        <Link
          href="/attendance"
          className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline"
        >
          Detail Absensi <span aria-hidden="true">→</span>
        </Link>
      </div>
    </section>
  );
}
