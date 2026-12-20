"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarCheck,
  Check,
  ClipboardCheck,
  Flag,
  Flame,
  Megaphone,
  MonitorCheck,
  PenLine,
  QrCode,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { StaffDashboardSummary } from "./types";

export interface BentoAgendaItem {
  id: string;
  title: string;
  meetingDate: string;
  startTime: string;
  endTime: string;
  location: string;
  status: string;
}

interface StaffBentoOverviewProps {
  data: StaffDashboardSummary;
  agendas?: BentoAgendaItem[];
}

const WEEK_DAYS: Array<{ iso: number; short: string }> = [
  { iso: 1, short: "Sen" },
  { iso: 2, short: "Sel" },
  { iso: 3, short: "Rab" },
  { iso: 4, short: "Kam" },
  { iso: 5, short: "Jum" },
  { iso: 6, short: "Sab" },
];

function getJakartaNow(now: Date): { isoDay: number; hhmm: string; isoDate: string } {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekdayMap: Record<string, number> = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 7,
  };
  const hour = get("hour") === "24" ? "00" : get("hour");
  return {
    isoDay: weekdayMap[get("weekday")] ?? 1,
    hhmm: `${hour}:${get("minute")}`,
    isoDate: `${get("year")}-${get("month")}-${get("day")}`,
  };
}

function formatAgendaWhen(item: BentoAgendaItem, todayIso: string): string {
  if (item.meetingDate === todayIso) return `Hari Ini \u2022 ${item.startTime} WIB`;
  try {
    const label = new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      timeZone: "Asia/Jakarta",
    }).format(new Date(`${item.meetingDate}T00:00:00+07:00`));
    return `${label} \u2022 ${item.startTime} WIB`;
  } catch {
    return `${item.meetingDate} \u2022 ${item.startTime} WIB`;
  }
}

function formatRelativeShort(iso: string, now: Date): string {
  const diffMin = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60000));
  if (diffMin < 60) return `${Math.max(1, diffMin)} menit lalu`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  return `${Math.round(diffHr / 24)} hari lalu`;
}

function ProgressRing({ percent }: { percent: number }) {
  const radius = 30;
  const circumference = 2 * Math.PI * radius;
  const safe = Math.max(0, Math.min(100, percent));
  const offset = circumference - (safe / 100) * circumference;
  return (
    <div className="relative size-[76px] shrink-0">
      <svg viewBox="0 0 76 76" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="38" cy="38" r={radius} fill="none" strokeWidth="9" className="stroke-[var(--accent-soft)]" />
        <circle
          cx="38"
          cy="38"
          r={radius}
          fill="none"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="stroke-[var(--accent)] transition-[stroke-dashoffset] duration-700"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-display text-sm font-extrabold text-[var(--text-primary)]">
        {Math.round(safe)}%
      </span>
    </div>
  );
}

export function StaffBentoOverview({ data }: StaffBentoOverviewProps) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const guru = data.guruScope ?? null;
  const jkt = now ? getJakartaNow(now) : null;
  const todayIso = guru?.todayIsoDayOfWeek ?? jkt?.isoDay ?? 1;
  const schedule = useMemo(() => guru?.weeklySchedule ?? [], [guru]);

  const countByDay = useMemo(() => {
    const map = new Map<number, number>();
    for (const slot of schedule) {
      map.set(slot.dayOfWeek, (map.get(slot.dayOfWeek) ?? 0) + 1);
    }
    return map;
  }, [schedule]);

  const todaySlots = useMemo(
    () =>
      schedule
        .filter((s) => s.dayOfWeek === todayIso)
        .sort((a, b) => a.startTime.localeCompare(b.startTime)),
    [schedule, todayIso],
  );

  const focusSlot = useMemo(() => {
    if (schedule.length === 0) return null;
    const nowHhmm = jkt?.hhmm ?? "00:00";
    const ongoing = todaySlots.find((s) => s.startTime <= nowHhmm && nowHhmm < s.endTime);
    if (ongoing) return { slot: ongoing, label: "Berlangsung" };
    const nextToday = todaySlots.find((s) => s.startTime > nowHhmm);
    if (nextToday) return { slot: nextToday, label: "Berikutnya" };
    const sorted = [...schedule].sort(
      (a, b) => a.dayOfWeek - b.dayOfWeek || a.startTime.localeCompare(b.startTime),
    );
    const laterThisWeek = sorted.find((s) => s.dayOfWeek > todayIso);
    if (laterThisWeek) return { slot: laterThisWeek, label: laterThisWeek.dayName };
    const nextWeek = sorted[0];
    return nextWeek ? { slot: nextWeek, label: `${nextWeek.dayName} depan` } : null;
  }, [schedule, todaySlots, todayIso, jkt?.hhmm]);

  const hasAttendance = data.kpis.todayTotalCount > 0;

  const isTu = data.roleCode === "STAF_TU";
  const quickLinks = isTu
    ? [
        { href: "/esurat", label: "Terbitkan Surat", icon: PenLine },
        { href: "/students", label: "Data Siswa", icon: Users },
      ]
    : [
        { href: "/cbt/proctoring", label: "Ruang Ujian", icon: MonitorCheck },
        { href: "/attendance", label: "Absensi", icon: CalendarCheck },
      ];

  return (
    <div className="space-y-4">
      {/* Row 1: Yellow KPI + Weekly Target + Accent Class Tile */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-12">
        <section className="bento-tile-yellow flex flex-col justify-between xl:col-span-3" aria-label="Kehadiran hari ini">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-display text-4xl font-extrabold tracking-tight tabular-nums">
                {hasAttendance ? `${data.kpis.todayAttendanceRate}%` : "\u2014"}
              </p>
              <p className="mt-1 text-sm font-bold">Kehadiran Hari Ini</p>
            </div>
            <span className="flex size-10 items-center justify-center rounded-full bg-white/85 shadow-sm">
              <Flame className="h-5 w-5 text-[var(--bento-yellow-ink)]" />
            </span>
          </div>
          <p className="mt-5 border-t border-black/10 pt-2.5 text-xs font-semibold">
            {hasAttendance
              ? `${data.kpis.todayPresentCount.toLocaleString("id-ID")} / ${data.kpis.todayTotalCount.toLocaleString("id-ID")} siswa hadir`
              : "Belum ada sesi absensi tercatat hari ini"}
          </p>
        </section>

        {guru ? (
          <section className="bento-card xl:col-span-5" aria-label="Target mengajar minggu ini">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-display text-sm font-extrabold text-[var(--text-primary)]">
                <span className="flex size-8 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                  <Flag className="h-4 w-4" />
                </span>
                Target Mengajar
              </h2>
              <div className="flex items-center gap-2 text-[11px] font-semibold text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1">
                  <CalendarCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
                  {todaySlots.length} sesi hari ini
                </span>
                <span className="inline-flex items-center gap-1">
                  <ClipboardCheck className="h-3.5 w-3.5 text-emerald-600" />
                  {schedule.length} sesi/minggu
                </span>
              </div>
            </div>

            <ol className="mt-4 grid grid-cols-6 gap-1.5" aria-label="Sesi mengajar per hari">
              {WEEK_DAYS.map((day) => {
                const count = countByDay.get(day.iso) ?? 0;
                const isPast = day.iso < todayIso;
                const isToday = day.iso === todayIso;
                return (
                  <li key={day.iso} className="flex flex-col items-center gap-1.5">
                    <span
                      className={cn(
                        "flex size-10 items-center justify-center rounded-full text-xs font-bold transition-all",
                        isToday
                          ? "bg-[var(--accent)] text-white ring-4 ring-[var(--accent-soft)]"
                          : isPast && count > 0
                            ? "bg-emerald-600 text-white"
                            : count > 0
                              ? "border border-[var(--border-default)] bg-[var(--bg-surface-solid)] text-[var(--text-secondary)]"
                              : "border border-dashed border-[var(--border-default)] text-[var(--text-secondary)]",
                      )}
                      title={`${day.short}: ${count} sesi`}
                    >
                      {isToday ? count : isPast && count > 0 ? <Check className="h-4 w-4" /> : count > 0 ? count : "-"}
                    </span>
                    <span
                      className={cn(
                        "text-[11px] font-semibold",
                        isToday ? "text-[var(--accent)]" : "text-[var(--text-secondary)]",
                      )}
                    >
                      {day.short}
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        ) : (
          <section className="bento-card xl:col-span-5" aria-label="Ringkasan operasional">
            <h2 className="flex items-center gap-2 font-display text-sm font-extrabold text-[var(--text-primary)]">
              <span className="flex size-8 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <Flag className="h-4 w-4" />
              </span>
              Ringkasan Operasional
            </h2>
            <div className="mt-4 grid grid-cols-3 gap-2.5">
              {[
                { label: "Siswa Aktif", value: data.kpis.activeStudents.toLocaleString("id-ID") },
                { label: "E-Poin Menunggu", value: String(data.kpis.pendingEpoinApprovals) },
                { label: "CBT Aktif", value: String(data.kpis.activeCbtExams) },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)]/70 p-3 text-center"
                >
                  <p className="font-display text-xl font-extrabold tabular-nums text-[var(--text-primary)]">
                    {item.value}
                  </p>
                  <p className="mt-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">{item.label}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="bento-tile-accent flex flex-col justify-between md:col-span-2 xl:col-span-4" aria-label="Kelas atau tindakan utama">
          {guru ? (
            focusSlot ? (
              <>
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold text-white/85">
                    <span className="truncate">
                      {focusSlot.slot.startTime}–{focusSlot.slot.endTime} WIB
                      {focusSlot.slot.roomLabel ? ` \u2022 ${focusSlot.slot.roomLabel}` : ""}
                    </span>
                    <span className="shrink-0 rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold text-white">
                      {focusSlot.label}
                    </span>
                  </div>
                  <p className="mt-2 line-clamp-2 font-display text-xl font-extrabold leading-snug">
                    {focusSlot.slot.subjectName} — {focusSlot.slot.className}
                  </p>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <Link
                    href="/attendance"
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-white px-3 text-xs font-bold text-[var(--accent)] transition-transform hover:-translate-y-0.5"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    Absensi QR
                  </Link>
                  <Link
                    href={`/erapor?tab=GRADES&subjectId=${focusSlot.slot.subjectId}&classRoomId=${focusSlot.slot.classRoomId}`}
                    className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-black/20 px-3 text-xs font-bold text-white ring-1 ring-white/25 transition-transform hover:-translate-y-0.5"
                  >
                    <PenLine className="h-3.5 w-3.5" />
                    Input Nilai
                  </Link>
                </div>
              </>
            ) : (
              <div>
                <p className="text-xs font-semibold text-white/85">Jadwal Mengajar</p>
                <p className="mt-2 font-display text-lg font-extrabold">
                  Belum ada jadwal tatap muka pada semester aktif.
                </p>
              </div>
            )
          ) : (
            <>
              <div>
                <p className="text-xs font-semibold text-white/85">Tindakan Cepat</p>
                <p className="mt-2 font-display text-xl font-extrabold leading-snug">
                  {data.activeSemester
                    ? `Semester ${data.activeSemester.name} \u2022 TA ${data.activeSemester.academicYearName}`
                    : "Kelola operasional sekolah"}
                </p>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                {quickLinks.map(({ href, label, icon: Icon }, idx) => (
                  <Link
                    key={href}
                    href={href}
                    className={cn(
                      "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-bold transition-transform hover:-translate-y-0.5",
                      idx === 0
                        ? "bg-white text-[var(--accent)]"
                        : "bg-black/20 text-white ring-1 ring-white/25",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </Link>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

export function StaffBentoSideColumn({ data, agendas = [] }: StaffBentoOverviewProps) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
  }, []);
  const todayIso = now ? getJakartaNow(now).isoDate : "";

  const taskSummaryQuery = useQuery<{
    openTasksCount: number;
    pendingReviewCount: number;
    gradedCount: number;
    rejectedCount: number;
  }>({
    queryKey: ["bento-task-summary"],
    queryFn: async () => {
      const res = await fetch("/api/v1/tasks/submissions?status=ALL&limit=1", {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        return { openTasksCount: 0, pendingReviewCount: 0, gradedCount: 0, rejectedCount: 0 };
      }
      return json.data.summary;
    },
    staleTime: 20_000,
    enabled: data.roleCode !== "STAF_TU" && data.roleCode !== "PEMBINA_ESKUL",
  });
  const summary = taskSummaryQuery.data;
  const reviewedTotal =
    (summary?.gradedCount ?? 0) + (summary?.pendingReviewCount ?? 0) + (summary?.rejectedCount ?? 0);
  const gradingPercent = reviewedTotal > 0 ? ((summary?.gradedCount ?? 0) / reviewedTotal) * 100 : 0;
  const showTaskRing = data.roleCode !== "STAF_TU" && data.roleCode !== "PEMBINA_ESKUL";

  const upcomingAgendas = agendas
    .filter((a) => a.status !== "CANCELLED" && a.status !== "COMPLETED")
    .slice(0, 2);
  const latestAnnouncement = data.announcements[0] ?? null;

  return (
    <div className="space-y-4">
      {showTaskRing && (
        <section className="bento-card flex items-center gap-4" aria-label="Progres penilaian tugas">
          <ProgressRing percent={gradingPercent} />
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-sm font-extrabold text-[var(--text-primary)]">
              Progres Penilaian Tugas
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              {summary?.gradedCount ?? 0}/{reviewedTotal} pengumpulan dinilai
              {data.guruScope ? ` \u2022 ${data.guruScope.myJournalsCount} E-Jurnal` : ""}
            </p>
            <p className="mt-0.5 text-xs font-semibold text-[var(--accent)]">
              {data.kpis.pendingEpoinApprovals} E-Poin menunggu
            </p>
          </div>
          <Link href="/erapor" className="btn-secondary min-h-9 shrink-0 px-3.5 text-xs">
            E-Rapor
          </Link>
        </section>
      )}

      <section className="bento-card" aria-label="Agenda dan info sekolah">
        <h2 className="font-display text-sm font-extrabold text-[var(--text-primary)]">
          Agenda &amp; Info Sekolah
        </h2>
        <div className="mt-3 space-y-2.5">
          {upcomingAgendas.length === 0 && !latestAnnouncement ? (
            <p className="rounded-2xl border border-dashed border-[var(--border-default)] px-3.5 py-4 text-center text-xs text-[var(--text-secondary)]">
              Belum ada agenda rapat maupun pengumuman terbaru.
            </p>
          ) : null}
          {upcomingAgendas.map((ag) => (
            <div
              key={ag.id}
              className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)]/75 px-3.5 py-3"
            >
              <p className="text-[11px] font-bold text-[var(--accent)]">
                {formatAgendaWhen(ag, todayIso)} • {ag.location}
              </p>
              <p className="mt-0.5 line-clamp-2 text-sm font-semibold text-[var(--text-primary)]">{ag.title}</p>
            </div>
          ))}
          {latestAnnouncement && (
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)]/75 px-3.5 py-3">
              <p className="flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                <Megaphone className="h-3 w-3" />
                Pengumuman{now ? ` \u2022 ${formatRelativeShort(latestAnnouncement.publishedAt, now)}` : ""}
              </p>
              <p className="mt-0.5 line-clamp-2 text-sm font-semibold text-[var(--text-primary)]">
                {latestAnnouncement.title}
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
