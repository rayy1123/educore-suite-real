"use client";

import React from "react";
import Papa from "papaparse";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertCircle,
  CalendarRange,
  Database,
  Download,
  FileBarChart2,
  Info,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type {
  AiGeneratedReport,
  AiReportClassRow,
  AiReportDailyRow,
} from "./types";
import { formatAiDateTime } from "./utils";

interface ReportPreviewCardProps {
  report: AiGeneratedReport;
}

const REPORT_TYPE_LABEL: Record<AiGeneratedReport["report_type"], string> = {
  ATTENDANCE_REPORT: "Laporan Kehadiran Siswa",
  CLASS_COMPARISON_REPORT: "Perbandingan Kehadiran Antar Kelas",
  SCHOOL_SUMMARY: "Ringkasan Operasional Sekolah",
};

function asNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function getSummaryTiles(report: AiGeneratedReport): Array<{
  label: string;
  value: string;
  tone?: "success" | "warning" | "danger" | "default";
}> {
  const s = report.statistical_summary ?? {};

  if (report.report_type === "SCHOOL_SUMMARY") {
    const att = (s.attendance ?? {}) as Record<string, unknown>;
    return [
      {
        label: "Kehadiran Rata-Rata",
        value: `${asNumber(att.attendance_percentage)}%`,
        tone:
          asNumber(att.attendance_percentage) >= 90
            ? "success"
            : asNumber(att.attendance_percentage) > 0
              ? "warning"
              : "default",
      },
      {
        label: "Siswa Aktif",
        value: String(asNumber(s.active_students)),
      },
      {
        label: "Guru & Staf / Kelas",
        value: `${asNumber(s.active_teachers_staff)} / ${asNumber(s.total_classes)}`,
      },
      {
        label: "Anomali Terdeteksi",
        value: String(asNumber(s.anomaly_count)),
        tone: asNumber(s.anomaly_count) > 0 ? "warning" : "default",
      },
    ];
  }

  if (report.report_type === "CLASS_COMPARISON_REPORT") {
    return [
      {
        label: "Rata-Rata Kehadiran",
        value: `${asNumber(s.overall_attendance_percentage)}%`,
        tone:
          asNumber(s.overall_attendance_percentage) >= 90
            ? "success"
            : asNumber(s.overall_attendance_percentage) > 0
              ? "warning"
              : "default",
      },
      {
        label: "Total Kelas",
        value: String(asNumber(s.total_classes)),
      },
      {
        label: "Total Rekaman",
        value: String(asNumber(s.total_records)),
      },
      {
        label: "Alpha / Anomali",
        value: `${asNumber(s.absent_count)} / ${asNumber(s.anomaly_count)}`,
        tone:
          asNumber(s.absent_count) > 0 || asNumber(s.anomaly_count) > 0
            ? "warning"
            : "default",
      },
    ];
  }

  // ATTENDANCE_REPORT
  return [
    {
      label: "Persentase Kehadiran",
      value: `${asNumber(s.attendance_percentage)}%`,
      tone:
        asNumber(s.attendance_percentage) >= 90
          ? "success"
          : asNumber(s.attendance_percentage) > 0
            ? "warning"
            : "default",
    },
    {
      label: "Total Rekaman",
      value: String(asNumber(s.total_records)),
    },
    {
      label: "Hadir / Alpha",
      value: `${asNumber(s.present_count)} / ${asNumber(s.absent_count)}`,
    },
    {
      label: "Terlambat (PEL-01) / Anomali",
      value: `${asNumber(s.late_count)} / ${asNumber(s.anomaly_count)}`,
      tone: asNumber(s.anomaly_count) > 0 ? "warning" : "default",
    },
  ];
}

function getBarColor(pct: number): string {
  if (pct >= 90) return "#10B981";
  if (pct >= 75) return "#0EA5E9";
  if (pct > 0) return "#F59E0B";
  return "#94A3B8";
}

export function ReportPreviewCard({ report }: ReportPreviewCardProps) {
  const tiles = getSummaryTiles(report);
  const classRows: AiReportClassRow[] = Array.isArray(report.details?.classes)
    ? report.details.classes
    : [];
  const dailyRows: AiReportDailyRow[] = Array.isArray(
    report.details?.daily_breakdown,
  )
    ? report.details.daily_breakdown
    : [];

  // Build chart data: prefer class comparison rows; fallback to highest/lowest or daily breakdown
  const fallbackSchoolClasses: AiReportClassRow[] = [];
  if (classRows.length === 0 && report.report_type === "SCHOOL_SUMMARY") {
    const high = report.details?.highest_attendance_class;
    const low = report.details?.lowest_attendance_class;
    if (high) fallbackSchoolClasses.push(high);
    if (low && low.classRoomId !== high?.classRoomId) {
      fallbackSchoolClasses.push(low);
    }
  }

  const chartClassSource =
    classRows.length > 0 ? classRows : fallbackSchoolClasses;
  const chartData =
    chartClassSource.length > 0
      ? chartClassSource.slice(0, 14).map((c) => ({
          label: c.className,
          percentage: c.attendance_percentage,
          totalRecords: c.total_records,
        }))
      : dailyRows.map((d) => ({
          label: d.date.slice(5),
          percentage: d.attendance_percentage,
          totalRecords: d.total_records,
        }));

  const handleExportCsv = () => {
    let csvRows: Array<Record<string, string | number>> = [];

    if (classRows.length > 0) {
      csvRows = classRows.map((row) => ({
        Kelas: row.className,
        Tingkat: row.gradeLevel,
        Jurusan: row.majorCode ?? "-",
        Siswa_Terdaftar: row.enrolledStudents,
        Total_Rekaman: row.total_records,
        Hadir: row.present_count,
        Izin: row.excused_count,
        Sakit: row.sick_count,
        Alpha: row.absent_count,
        Persentase_Kehadiran: row.attendance_percentage,
      }));
    } else if (dailyRows.length > 0) {
      csvRows = dailyRows.map((row) => ({
        Tanggal: row.date,
        Total_Rekaman: row.total_records,
        Hadir: row.present_count,
        Izin: row.excused_count,
        Sakit: row.sick_count,
        Alpha: row.absent_count,
        Persentase_Kehadiran: row.attendance_percentage,
      }));
    } else {
      csvRows = Object.entries(report.statistical_summary ?? {}).map(
        ([k, v]) => ({
          Metrik: k,
          Nilai: typeof v === "object" ? JSON.stringify(v) : String(v ?? "-"),
        }),
      );
    }

    const csvString = Papa.unparse(csvRows);
    const blob = new Blob([`\uFEFF${csvString}`], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const fileSlug = report.report_type.toLowerCase();
    link.href = url;
    link.setAttribute(
      "download",
      `educore-ai-${fileSlug}-${report.reporting_period.start_date}-${report.reporting_period.end_date}.csv`,
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <section
      aria-label={REPORT_TYPE_LABEL[report.report_type] ?? report.report_type}
      className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-xs sm:p-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-default)] pb-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent)]">
              <FileBarChart2 className="h-3.5 w-3.5" />
              {REPORT_TYPE_LABEL[report.report_type] ?? report.report_type}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)] tabular-nums">
              <CalendarRange className="h-3 w-3" />
              {report.reporting_period.start_date} s.d.{" "}
              {report.reporting_period.end_date}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1">
              <Database className="h-3.5 w-3.5" />
              Sumber: {(report.data_source ?? []).join(", ") || "-"}
            </span>
            <span className="font-mono text-[11px] tabular-nums">
              Dibuat: {formatAiDateTime(report.generated_at)}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]"
        >
          <Download className="h-3.5 w-3.5" />
          Export CSV
        </button>
      </div>

      {/* Statistical Summary Tiles */}
      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 px-3 py-2.5"
          >
            <p className="text-[11px] font-medium text-[var(--text-secondary)]">
              {tile.label}
            </p>
            <p
              className={cn(
                "mt-1 font-mono text-base font-bold tabular-nums sm:text-lg",
                tile.tone === "success" && "text-[#10B981]",
                tile.tone === "warning" && "text-[#F59E0B]",
                tile.tone === "danger" && "text-[#EF4444]",
                (!tile.tone || tile.tone === "default") &&
                  "text-[var(--text-primary)]",
              )}
            >
              {tile.value}
            </p>
          </div>
        ))}
      </div>

      {/* Recharts BarChart */}
      {chartData.length > 0 && (
        <div className="mt-5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)]/50 p-3.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-[var(--text-primary)]">
              {chartClassSource.length > 0
                ? "Grafik Persentase Kehadiran per Kelas (%)"
                : "Grafik Persentase Kehadiran Harian (%)"}
            </h4>
            <span className="font-mono text-[11px] text-[var(--text-secondary)]">
              0–100%
            </span>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 8, right: 12, left: -16, bottom: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="var(--border-default)"
                  vertical={false}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "var(--text-secondary)", fontSize: 11 }}
                  axisLine={{ stroke: "var(--border-default)" }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fill: "var(--text-secondary)", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value: number) => [`${value}%`, "Kehadiran"]}
                  contentStyle={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-default)",
                    borderRadius: "8px",
                    fontSize: "12px",
                    color: "var(--text-primary)",
                  }}
                />
                <Bar dataKey="percentage" radius={[6, 6, 0, 0]} maxBarSize={42}>
                  {chartData.map((entry) => (
                    <Cell
                      key={entry.label}
                      fill={getBarColor(entry.percentage)}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Class Breakdown Table (Desktop) + Mobile Cards */}
      {classRows.length > 0 && (
        <div className="mt-5">
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            Rincian per Kelas ({classRows.length})
          </h4>

          <div className="hidden overflow-x-auto rounded-xl border border-[var(--border-default)] md:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-[11px] uppercase text-[var(--text-secondary)]">
                <tr>
                  <th className="px-3 py-2.5">Kelas</th>
                  <th className="px-3 py-2.5">Jurusan</th>
                  <th className="px-3 py-2.5 text-right">Siswa</th>
                  <th className="px-3 py-2.5 text-right">Rekaman</th>
                  <th className="px-3 py-2.5 text-right">Hadir</th>
                  <th className="px-3 py-2.5 text-right">Izin</th>
                  <th className="px-3 py-2.5 text-right">Sakit</th>
                  <th className="px-3 py-2.5 text-right">Alpha</th>
                  <th className="px-3 py-2.5 text-right">Kehadiran</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {classRows.map((row) => (
                  <tr
                    key={row.classRoomId}
                    className="hover:bg-[var(--bg-subtle)]/30"
                  >
                    <td className="px-3 py-2.5 font-semibold text-[var(--text-primary)]">
                      {row.className}
                    </td>
                    <td className="px-3 py-2.5 text-[var(--text-secondary)]">
                      {row.majorCode ?? "-"}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {row.enrolledStudents}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {row.total_records}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[#10B981] tabular-nums">
                      {row.present_count}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[#F59E0B] tabular-nums">
                      {row.excused_count}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[#0EA5E9] tabular-nums">
                      {row.sick_count}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[#EF4444] tabular-nums">
                      {row.absent_count}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-[var(--text-primary)] tabular-nums">
                      {row.attendance_percentage}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-2 md:hidden">
            {classRows.map((row) => (
              <div
                key={row.classRoomId}
                className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/30 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {row.className}
                    </p>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {row.majorCode ?? "-"} • {row.enrolledStudents} siswa
                    </p>
                  </div>
                  <span className="font-mono text-sm font-bold text-[var(--text-primary)] tabular-nums">
                    {row.attendance_percentage}%
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-4 gap-1.5 font-mono text-[11px] tabular-nums">
                  <span className="rounded bg-[var(--bg-surface)] px-2 py-1 text-center text-[#10B981]">
                    H: {row.present_count}
                  </span>
                  <span className="rounded bg-[var(--bg-surface)] px-2 py-1 text-center text-[#F59E0B]">
                    I: {row.excused_count}
                  </span>
                  <span className="rounded bg-[var(--bg-surface)] px-2 py-1 text-center text-[#0EA5E9]">
                    S: {row.sick_count}
                  </span>
                  <span className="rounded bg-[var(--bg-surface)] px-2 py-1 text-center text-[#EF4444]">
                    A: {row.absent_count}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Observations & Data Limitations */}
      <div className="mt-5 grid grid-cols-1 gap-3 lg:grid-cols-2">
        {report.relevant_observations?.length > 0 && (
          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/30 p-3.5">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Info className="h-3.5 w-3.5 text-[var(--accent)]" />
              Observasi Terverifikasi
            </h4>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[var(--text-secondary)]">
              {report.relevant_observations.map((obs, idx) => (
                <li key={idx}>{obs}</li>
              ))}
            </ul>
          </div>
        )}

        {report.data_limitations?.length > 0 && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3.5">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-200">
              <AlertCircle className="h-3.5 w-3.5 text-[#F59E0B]" />
              Keterbatasan & Catatan Data
            </h4>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-amber-900/90 dark:text-amber-100/90">
              {report.data_limitations.map((lim, idx) => (
                <li key={idx}>{lim}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
