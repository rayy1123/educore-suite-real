"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  ArrowRight,
  Award,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  Clock,
  Eye,
  FileSpreadsheet,
  GraduationCap,
  Loader2,
  MapPin,
  Megaphone,
  MonitorCheck,
  Pencil,
  Pin,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { formatRoleLabel } from "@/lib/enums";
import { cn } from "@/lib/utils";
import { EmptyState, toast } from "@/components/ui/states";
import { PaperRecapDropzone } from "./PaperRecapDropzone";
import { TeacherTaskGradingPanel } from "./TeacherTaskGradingPanel";
import { StaffBentoOverview, StaffBentoSideColumn } from "./StaffBentoOverview";
import type { StaffDashboardSummary } from "./types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

interface StaffDashboardProps {
  data: StaffDashboardSummary;
}

function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16);
  }
}

export function StaffDashboard({ data }: StaffDashboardProps) {
  const queryClient = useQueryClient();
  const [showAbsenceModal, setShowAbsenceModal] = useState(false);
  const [showAgendaModal, setShowAgendaModal] = useState(false);
  const [editingAgendaId, setEditingAgendaId] = useState<string | null>(null);
  const [agendaTitle, setAgendaTitle] = useState("");
  const [agendaType, setAgendaType] = useState("RAPAT_TEKNIS");
  const [agendaDate, setAgendaDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [agendaStart, setAgendaStart] = useState("13:00");
  const [agendaEnd, setAgendaEnd] = useState("14:30");
  const [agendaLocation, setAgendaLocation] = useState("Ruang Rapat SMK Nusantara Jakarta");
  const [agendaDescription, setAgendaDescription] = useState("");
  const [agendaStatus, setAgendaStatus] = useState<
    "SCHEDULED" | "ONGOING" | "COMPLETED" | "CANCELLED"
  >("SCHEDULED");

  const topAbsenceClass = data.absenceDetail?.byClass[0] ?? null;
  const absenceSummaryLine =
    data.absenceDetail && data.absenceDetail.totalIzinSakitAlpha > 0
      ? `${data.absenceDetail.totalIzinSakitAlpha} kasus Izin/Sakit/Alpha (7 hari terakhir)${topAbsenceClass ? ` • Terbanyak: ${topAbsenceClass.className} (${topAbsenceClass.total})` : ""}`
      : "0 kasus Izin/Sakit/Alpha (7 hari terakhir)";

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (showAgendaModal) {
        setShowAgendaModal(false);
        return;
      }
      if (showAbsenceModal) {
        setShowAbsenceModal(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showAgendaModal, showAbsenceModal]);

  const kpiCards = [
    {
      label: "Total Siswa Aktif",
      value: data.kpis.activeStudents.toLocaleString("id-ID"),
      sub: data.activeSemester
        ? `TA ${data.activeSemester.academicYearName}`
        : "Tahun Ajaran Aktif",
      icon: Users,
      tone: "text-[var(--accent)] bg-[var(--accent-soft)]",
      hasAbsenceDrilldown: false,
    },
    {
      label: "Kehadiran Hari Ini",
      value: `${data.kpis.todayAttendanceRate}%`,
      sub:
        data.kpis.todayTotalCount > 0
          ? `${data.kpis.todayPresentCount} / ${data.kpis.todayTotalCount} siswa hadir`
          : "Belum ada sesi absensi hari ini",
      icon: CalendarCheck,
      tone: "text-[#10B981] bg-emerald-500/15",
      hasAbsenceDrilldown: true,
    },
    {
      label: "E-Poin Menunggu Persetujuan",
      value: `${data.kpis.pendingEpoinApprovals}`,
      sub: "Perlu verifikasi piket / admin",
      icon: Clock,
      tone: "text-[#F59E0B] bg-amber-500/15",
      hasAbsenceDrilldown: false,
    },
    {
      label: "Ujian CBT Aktif",
      value: `${data.kpis.activeCbtExams}`,
      sub: "Berlangsung / terjadwal",
      icon: MonitorCheck,
      tone: "text-[#0EA5E9] bg-sky-500/15",
      hasAbsenceDrilldown: false,
    },
  ];

  const hasAttendanceData = data.attendanceOverview.some(
    (d) => d.hadir + d.izin + d.sakit + d.alpha > 0,
  );

  const canQueryDutyEvents =
    data.roleCode === "ADMIN" ||
    data.roleCode === "WAKIL_KEPALA_SEKOLAH" ||
    data.roleCode === "GURU";

  const { data: dutyEvents } = useQuery<Array<{
    id: string; title: string; area: string; startsAt: string; endsAt: string;
    status: string; assignments?: Array<{ teacherId: string; teacher?: { fullName: string } }>;
  }>>({
    queryKey: ["duty-events-dashboard", data.roleCode],
    enabled: canQueryDutyEvents,
    queryFn: async () => {
      const res = await fetch("/api/v1/settings/duty-events?status=ACTIVE");
      const json = await res.json();
      return res.ok && json.success ? json.data ?? [] : [];
    },
    staleTime: 30 * 1000,
    retry: false,
  });
  const isDutyManager = data.roleCode === "ADMIN" || data.roleCode === "WAKIL_KEPALA_SEKOLAH";
  const canGradeTasks =
    data.roleCode === "GURU" ||
    data.roleCode === "WAKIL_KEPALA_SEKOLAH" ||
    data.roleCode === "ADMIN";

  const { data: agendas } = useQuery<Array<{
    id: string;
    title: string;
    agendaType: string;
    description: string | null;
    meetingDate: string;
    startTime: string;
    endTime: string;
    location: string;
    targetRoles: string[];
    status: string;
    createdByName: string;
  }>>({
    queryKey: ["dashboard-school-agendas", data.roleCode],
    queryFn: async () => {
      const res = await fetch("/api/v1/agendas?limit=10");
      const json = await res.json();
      return res.ok && json.success ? json.data ?? [] : [];
    },
    staleTime: 30 * 1000,
    retry: false,
  });

  const { data: classOfficers } = useQuery<Array<{
    id: string;
    classRoomId: string;
    classRoomName: string;
    homeroomTeacherName: string | null;
    positionCode: string;
    positionTitle: string;
    studentName: string;
    studentNis: string;
  }>>({
    queryKey: ["dashboard-class-officers", data.roleCode],
    queryFn: async () => {
      const res = await fetch("/api/v1/classes/officers");
      const json = await res.json();
      return res.ok && json.success ? json.data ?? [] : [];
    },
    staleTime: 30 * 1000,
    retry: false,
  });

  const officersByClass = React.useMemo(() => {
    const grouped = new Map<
      string,
      {
        classRoomName: string;
        homeroomTeacherName: string | null;
        officers: Array<{
          id: string;
          positionCode: string;
          positionTitle: string;
          studentName: string;
          studentNis: string;
        }>;
      }
    >();
    for (const off of classOfficers ?? []) {
      let bucket = grouped.get(off.classRoomId);
      if (!bucket) {
        bucket = {
          classRoomName: off.classRoomName,
          homeroomTeacherName: off.homeroomTeacherName,
          officers: [],
        };
        grouped.set(off.classRoomId, bucket);
      }
      bucket.officers.push({
        id: off.id,
        positionCode: off.positionCode,
        positionTitle: off.positionTitle,
        studentName: off.studentName,
        studentNis: off.studentNis,
      });
    }
    return Array.from(grouped.values());
  }, [classOfficers]);

  const openCreateAgendaModal = () => {
    setEditingAgendaId(null);
    setAgendaTitle("");
    setAgendaType("RAPAT_TEKNIS");
    setAgendaDate(new Date().toISOString().slice(0, 10));
    setAgendaStart("13:00");
    setAgendaEnd("14:30");
    setAgendaLocation("Ruang Rapat SMK Nusantara Jakarta");
    setAgendaDescription("");
    setAgendaStatus("SCHEDULED");
    setShowAgendaModal(true);
  };

  const openEditAgendaModal = (ag: {
    id: string;
    title: string;
    agendaType: string;
    description: string | null;
    meetingDate: string;
    startTime: string;
    endTime: string;
    location: string;
    status: string;
  }) => {
    setEditingAgendaId(ag.id);
    setAgendaTitle(ag.title);
    setAgendaType(ag.agendaType);
    setAgendaDate(ag.meetingDate);
    setAgendaStart(ag.startTime);
    setAgendaEnd(ag.endTime);
    setAgendaLocation(ag.location);
    setAgendaDescription(ag.description ?? "");
    const nextStatus =
      ag.status === "ONGOING" || ag.status === "COMPLETED" || ag.status === "CANCELLED"
        ? ag.status
        : "SCHEDULED";
    setAgendaStatus(nextStatus);
    setShowAgendaModal(true);
  };

  const saveAgendaMutation = useMutation({
    mutationFn: async () => {
      const isEditing = Boolean(editingAgendaId);
      const url = isEditing ? `/api/v1/agendas/${editingAgendaId}` : "/api/v1/agendas";
      const res = await fetch(url, {
        method: isEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isEditing
            ? {
                title: agendaTitle,
                agendaType,
                description: agendaDescription.trim() || null,
                meetingDate: agendaDate,
                startTime: agendaStart,
                endTime: agendaEnd,
                location: agendaLocation,
                status: agendaStatus,
              }
            : {
                title: agendaTitle,
                agendaType,
                description: agendaDescription.trim() || null,
                meetingDate: agendaDate,
                startTime: agendaStart,
                endTime: agendaEnd,
                location: agendaLocation,
                targetRoles: ["GURU", "WAKIL_KEPALA_SEKOLAH", "STAF_TU", "ADMIN"],
              },
        ),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json?.error?.message ??
            (isEditing ? "Gagal memperbarui agenda rapat" : "Gagal membuat agenda rapat"),
        );
      }
      return { isEditing, data: json.data };
    },
    onSuccess: ({ isEditing }) => {
      toast.success(
        isEditing
          ? "Perubahan agenda teknis rapat berhasil disimpan"
          : "Agenda teknis rapat guru berhasil diterbitkan",
      );
      setShowAgendaModal(false);
      setEditingAgendaId(null);
      setAgendaTitle("");
      setAgendaDescription("");
      queryClient.invalidateQueries({ queryKey: ["dashboard-school-agendas"] });
      queryClient.invalidateQueries({ queryKey: ["notifications-list"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteAgendaMutation = useMutation({
    mutationFn: async (agendaId: string) => {
      const res = await fetch(`/api/v1/agendas/${agendaId}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal menghapus agenda rapat");
      }
      return json;
    },
    onSuccess: () => {
      toast.success("Agenda rapat berhasil dihapus");
      queryClient.invalidateQueries({ queryKey: ["dashboard-school-agendas"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const canSeeSecurityAlerts =
    data.roleCode === "ADMIN" ||
    data.roleCode === "WAKIL_KEPALA_SEKOLAH" ||
    Boolean(data.guruScope?.homeroomClassName);

  const securityAlertsQuery = useQuery<
    Array<{
      id: string;
      createdAt: string;
      metadata?: {
        actorUsername?: string;
        actorRole?: string;
        matchedPatterns?: string[];
        promptPreview?: string;
      };
    }>
  >({
    queryKey: ["dashboard-ai-security-alerts"],
    enabled: canSeeSecurityAlerts,
    queryFn: async () => {
      const res = await fetch("/api/v1/ai/security-alerts", { cache: "no-store" });
      if (!res.ok) return [];
      const json = await res.json();
      return json?.success ? json.data ?? [] : [];
    },
    refetchInterval: 60_000,
  });

  const teacherMaterialsQuery = useQuery<
    Array<{
      id: string;
      title: string;
      monthNumber: number;
      yearNumber: number;
      fileUrl: string;
      fileName: string;
      subject?: { code: string; name: string } | null;
      classRoom?: { name: string } | null;
    }>
  >({
    queryKey: ["dashboard-teacher-materials"],
    enabled: Boolean(data.guruScope),
    queryFn: async () => {
      const res = await fetch("/api/v1/erapor/materials", { cache: "no-store" });
      if (!res.ok) return [];
      const json = await res.json();
      return json?.success ? json.data ?? [] : [];
    },
  });

  const agentModeQuery = useQuery<{
    enabled: boolean;
    allowedForCurrentUser: boolean;
  }>({
    queryKey: ["staff-dashboard-agent-mode"],
    queryFn: async () => {
      try {
        const res = await fetch("/api/v1/server-monitor/agent-mode", {
          cache: "no-store",
        });
        if (!res.ok) return { enabled: false, allowedForCurrentUser: false };
        const json = await res.json();
        return json?.data ?? { enabled: false, allowedForCurrentUser: false };
      } catch {
        return { enabled: false, allowedForCurrentUser: false };
      }
    },
  });

  return (
    <div className="space-y-6">
      {/* Glass Bento Overview (Row 1: KPI kuning, Target Mengajar, Kelas aktif) */}
      <StaffBentoOverview data={data} />

      {/* Row 2: Antrean Penilaian Tugas + Progres & Agenda */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {(canGradeTasks || data.roleCode === "STAF_TU") && (
          <div className="xl:col-span-7">
            {canGradeTasks ? <TeacherTaskGradingPanel /> : <PaperRecapDropzone />}
          </div>
        )}
        <div
          className={
            canGradeTasks || data.roleCode === "STAF_TU" ? "xl:col-span-5" : "xl:col-span-12"
          }
        >
          <StaffBentoSideColumn data={data} agendas={agendas ?? []} />
        </div>
      </div>

      {agentModeQuery.data?.allowedForCurrentUser && (
        <section className="animate-blow-in flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-default)] border-l-4 border-l-emerald-500 bg-[var(--bg-surface)] px-4 py-3 shadow-2xs sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                  Agent Mode Aktif
                </span>
                <span className="text-xs font-bold text-[var(--text-primary)]">
                  Otomasi E-Jurnal &amp; Agenda Sekolah
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Susun E-Jurnal atau Event Sekolah langsung dari perintah teks, Voice Note, atau lampiran CSV.
              </p>
            </div>
          </div>
          <Link
            href="/ai"
            className="inline-flex shrink-0 items-center justify-center rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white transition-transform hover:bg-emerald-700 active:scale-95"
          >
            Buka EduCore AI
          </Link>
        </section>
      )}
      {canSeeSecurityAlerts && (securityAlertsQuery.data?.length ?? 0) > 0 && (
        <section className="rounded-2xl border border-red-500/35 bg-red-500/10 p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-red-700 dark:text-red-300">
              <ShieldAlert className="h-4 w-4" />
              <span>
                Alert Keamanan EduCore AI ({securityAlertsQuery.data!.length} insiden terbaru)
              </span>
            </div>
            <Link
              href="/ai"
              className="text-xs font-semibold text-red-700 underline dark:text-red-300"
            >
              Tinjau di EduCore AI →
            </Link>
          </div>
          <div className="mt-2 space-y-1.5">
            {securityAlertsQuery.data!.slice(0, 3).map((al) => (
              <div
                key={al.id}
                className="rounded-xl border border-red-500/20 bg-white/70 px-3 py-2 text-xs dark:bg-black/20"
              >
                <span className="font-semibold text-[var(--text-primary)]">
                  {al.metadata?.actorUsername ?? "User"} ({al.metadata?.actorRole ?? "-"})
                </span>{" "}
                <span className="text-[var(--text-secondary)]">
                  — {(al.metadata?.matchedPatterns ?? []).join(", ")}:{" "}
                  &ldquo;{al.metadata?.promptPreview ?? "-"}&rdquo;
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
      {(isDutyManager || dutyEvents?.length) ? (
        <section className="school-agenda rounded-[1.25rem] border px-5 py-5 sm:px-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold">Event piket</p>
              <h2 className="mt-1 text-xl font-bold">{isDutyManager ? "Pantau tugas yang sedang berjalan" : "Tugas saya hari ini"}</h2>
              <p className="mt-1 max-w-xl text-sm text-[var(--agenda-muted)]">Guru tetap menggunakan akun GURU. Akses piket mengikuti event aktif dan penugasan yang dibuat Wakil Kepala Sekolah.</p>
            </div>
            {isDutyManager && <Link href="/settings/duty-events" className="btn-primary">Atur event piket <ArrowRight className="size-4" /></Link>}
          </div>
          {dutyEvents?.length ? <div className="mt-4 grid gap-3 sm:grid-cols-2">{dutyEvents.slice(0, 4).map((event) => <Link key={event.id} href="/attendance?tab=PIKET" className="rounded-xl border border-[var(--agenda-rule)] bg-white/50 p-4 hover:bg-white/80 dark:bg-black/10 dark:hover:bg-black/20"><p className="font-semibold">{event.title}</p><p className="mt-1 text-sm text-[var(--agenda-muted)]">{event.area} · {formatShortDate(event.startsAt)}–{formatShortDate(event.endsAt)}</p><p className="mt-2 text-xs font-semibold text-[var(--accent)]">Buka tugas piket</p></Link>)}</div> : <p className="mt-4 text-sm text-[var(--agenda-muted)]">Belum ada event piket aktif.</p>}
        </section>
      ) : null}
      {/* Guru Mapel & Wali Kelas Scoped Banner */}
      {data.guruScope && (
        <section className="glass-panel rounded-2xl border-[var(--accent)]/30 p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent)]">
                  <GraduationCap className="h-3.5 w-3.5" />
                  Dashboard Guru Mapel & Wali Kelas
                </span>
                {data.guruScope.homeroomClassName && (
                  <span className="inline-flex items-center rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-[#10B981]">
                    Wali Kelas: {data.guruScope.homeroomClassName}
                  </span>
                )}
              </div>
              <h2 className="mt-2 font-display text-lg font-bold text-[var(--text-primary)]">
                {data.guruScope.teacherName}
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Otoritas terlingkup pada mata pelajaran dan kelas yang Anda ampu
              </p>
            </div>

            <div className="flex flex-wrap gap-3">
              <Link
                href="/erapor?tab=MATERIALS"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Materi Bulanan Excel ({teacherMaterialsQuery.data?.length ?? 0})
              </Link>
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3.5 py-2 text-center">
                <p className="font-mono text-lg font-bold text-[var(--text-primary)]">
                  {data.guruScope.assignedSubjects.length}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">Mapel</p>
              </div>
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3.5 py-2 text-center">
                <p className="font-mono text-lg font-bold text-[var(--text-primary)]">
                  {data.guruScope.assignedClasses.length}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">Kelas</p>
              </div>
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3.5 py-2 text-center">
                <p className="font-mono text-lg font-bold text-[var(--text-primary)]">
                  {data.guruScope.myJournalsCount}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">Jurnal</p>
              </div>
              <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3.5 py-2 text-center">
                <p className="font-mono text-lg font-bold text-[var(--text-primary)]">
                  {data.guruScope.myExamsCount}
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">Ujian CBT</p>
              </div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                <BookOpen className="h-3.5 w-3.5 text-[var(--accent)]" />
                Mata Pelajaran Diampu
              </p>
              <div className="flex flex-wrap gap-1.5">
                {data.guruScope.assignedSubjects.length === 0 ? (
                  <span className="text-xs text-[var(--text-secondary)]">
                    Belum ada penugasan mata pelajaran
                  </span>
                ) : (
                  data.guruScope.assignedSubjects.map((s) => (
                    <span
                      key={s.id}
                      className="rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs text-[var(--text-primary)]"
                    >
                      <span className="font-mono text-[11px] text-[var(--accent)]">
                        {s.code}
                      </span>{" "}
                      {s.name}
                    </span>
                  ))
                )}
              </div>
            </div>

            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
                <Users className="h-3.5 w-3.5 text-[var(--accent)]" />
                Kelas Terdaftar
              </p>
              <div className="flex flex-wrap gap-1.5">
                {data.guruScope.assignedClasses.length === 0 ? (
                  <span className="text-xs text-[var(--text-secondary)]">
                    Belum ada kelas terhubung
                  </span>
                ) : (
                  data.guruScope.assignedClasses.map((c) => (
                    <span
                      key={c.id}
                      className="rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--text-primary)]"
                    >
                      {c.name}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Weekly Teaching Schedule + Direct Subject Grading */}
          <div className="mt-5 border-t border-[var(--border-default)] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 font-display text-sm font-bold text-[var(--text-primary)]">
                  <CalendarDays className="h-4 w-4 text-[var(--accent)]" />
                  Jadwal Mengajar Minggu Ini
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Daftar mata pelajaran dan kelas yang Anda ajar minggu ini beserta pintasan input nilai.
                </p>
              </div>
              <Link
                href="/erapor?tab=GRADES"
                className="btn-secondary min-h-9 rounded-xl px-3 text-xs"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--accent)]" />
                Kelola Penilaian Mapel
              </Link>
            </div>

            {data.guruScope.weeklySchedule && data.guruScope.weeklySchedule.length > 0 ? (
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {data.guruScope.weeklySchedule.map((slot, idx) => (
                  <div
                    key={`${slot.assignmentId}-${slot.dayOfWeek}-${slot.startTime}-${idx}`}
                    className={cn(
                      "rounded-xl border p-3.5 transition-all",
                      slot.isToday
                        ? "border-[var(--accent)]/50 bg-[var(--accent-soft)]/50 ring-1 ring-[var(--accent)]/20"
                        : "border-[var(--border-default)] bg-[var(--bg-canvas)]/70",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            "rounded-md px-2 py-0.5 text-[11px] font-bold",
                            slot.isToday
                              ? "bg-[var(--accent)] text-white"
                              : "bg-[var(--bg-subtle)] text-[var(--text-primary)]",
                          )}
                        >
                          {slot.dayName}
                        </span>
                        {slot.isToday && (
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                            Hari Ini
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-xs font-semibold text-[var(--text-secondary)]">
                        {slot.startTime}–{slot.endTime} WIB
                      </span>
                    </div>

                    <p className="mt-2 truncate text-sm font-bold text-[var(--text-primary)]">
                      {slot.subjectName}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      Kelas <strong className="text-[var(--text-primary)]">{slot.className}</strong>
                      {slot.roomLabel ? ` • ${slot.roomLabel}` : ""}
                    </p>

                    <div className="mt-3 flex flex-wrap gap-2">
                      <Link
                        href={`/erapor?tab=GRADES&subjectId=${slot.subjectId}&classRoomId=${slot.classRoomId}`}
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[var(--accent-hover)]"
                      >
                        <FileSpreadsheet className="h-3 w-3" />
                        Input Nilai
                      </Link>
                      <Link
                        href="/attendance"
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
                      >
                        <CalendarCheck className="h-3 w-3 text-[var(--accent)]" />
                        Absensi
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            ) : data.guruScope.teachingAssignments && data.guruScope.teachingAssignments.length > 0 ? (
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {data.guruScope.teachingAssignments.map((ta) => (
                  <div
                    key={ta.assignmentId}
                    className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)]/70 p-3.5"
                  >
                    <span className="font-mono text-[11px] font-semibold text-[var(--accent)]">
                      {ta.subjectCode}
                    </span>
                    <p className="mt-0.5 truncate text-sm font-bold text-[var(--text-primary)]">
                      {ta.subjectName}
                    </p>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      Kelas <strong className="text-[var(--text-primary)]">{ta.className}</strong>
                    </p>
                    <div className="mt-3 flex gap-2">
                      <Link
                        href={`/erapor?tab=GRADES&subjectId=${ta.subjectId}&classRoomId=${ta.classRoomId}`}
                        className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[var(--accent-hover)]"
                      >
                        <FileSpreadsheet className="h-3 w-3" />
                        Input Nilai
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-[var(--text-secondary)]">
                Belum ada jadwal tatap muka terdaftar pada semester aktif.
              </p>
            )}
          </div>
        </section>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="glass-panel rounded-2xl p-5 transition-all hover:border-[var(--accent)]/40"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  {card.label}
                </span>
                <div
                  className={cn(
                    "flex h-8 w-8 items-center justify-center rounded-lg",
                    card.tone,
                  )}
                >
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 font-mono text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                {card.value}
              </p>
              <p className="mt-1 truncate text-xs text-[var(--text-secondary)]">
                {card.sub}
              </p>
              {card.hasAbsenceDrilldown && (
                <div className="mt-2.5 border-t border-[var(--border-default)] pt-2">
                  <p className="truncate text-[11px] text-[var(--text-secondary)]">
                    {absenceSummaryLine}
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowAbsenceModal(true)}
                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)] hover:underline"
                  >
                    <Eye className="h-3 w-3" />
                    Lihat Detail Kelas
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Middle 2-Column Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Attendance Chart */}
        <section className="glass-panel rounded-2xl p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                Tren Kehadiran 7 Hari Terakhir
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Distribusi status Hadir, Izin, Sakit, dan Alpha seluruh kelas
              </p>
            </div>
            <Link
              href="/attendance"
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline"
            >
              Lihat Absensi
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-4 h-72 w-full">
            {!hasAttendanceData ? (
              <EmptyState
                title="Belum ada data kehadiran"
                description="Data absensi 7 hari terakhir akan muncul setelah sesi absensi dicatat."
              />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.attendanceOverview}>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--border-default)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: "var(--text-secondary)", fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: "var(--text-secondary)", fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-default)",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Bar
                    dataKey="hadir"
                    name="Hadir"
                    stackId="att"
                    fill="#10B981"
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="izin"
                    name="Izin"
                    stackId="att"
                    fill="#F59E0B"
                  />
                  <Bar
                    dataKey="sakit"
                    name="Sakit"
                    stackId="att"
                    fill="#0EA5E9"
                  />
                  <Bar
                    dataKey="alpha"
                    name="Alpha"
                    stackId="att"
                    fill="#EF4444"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        {/* Pending E-Poin Approvals */}
        <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                Antrean Persetujuan E-Poin
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Catatan poin dari guru yang menunggu verifikasi
              </p>
            </div>
            <Link
              href="/epoin"
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline"
            >
              Kelola
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="mt-4 space-y-2.5">
            {data.pendingEpoinApprovals.length === 0 ? (
              <EmptyState
                title="Tidak ada antrean"
                description="Semua catatan E-Poin sudah diverifikasi."
              />
            ) : (
              data.pendingEpoinApprovals.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                      {item.studentName}
                    </p>
                    <p className="truncate text-xs text-[var(--text-secondary)]">
                      {item.categoryName} • oleh {item.recordedBy}
                    </p>
                    <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                      NIS {item.studentNis}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums",
                      item.type === "ACHIEVEMENT"
                        ? "bg-emerald-500/15 text-[#10B981]"
                        : "bg-red-500/15 text-[#EF4444]",
                    )}
                  >
                    {item.type === "ACHIEVEMENT"
                      ? `+${item.points}`
                      : `-${item.points}`}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Lower 2-Column Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Recent Activities */}
        <section className="glass-panel rounded-2xl p-5 lg:col-span-7">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[var(--accent)]" />
            <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
              {data.roleCode === "ADMIN" ? "Aktivitas Sistem Terbaru" : "Aktivitas Terbaru Anda"}
            </h3>
          </div>

          <div className="mt-4">
            {data.recentActivities.length === 0 ? (
              <EmptyState
                title="Belum ada aktivitas"
                description="Log aktivitas sistem terbaru akan tampil di sini."
              />
            ) : (
              <ul className="divide-y divide-[var(--border-default)]">
                {data.recentActivities.map((act) => (
                  <li
                    key={act.id}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                        {act.description}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                        <span>{act.actorName ?? act.actor}</span>
                        {act.actorRole && (
                          <span className="inline-flex rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                            {formatRoleLabel(act.actorRole)}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-[var(--text-secondary)]">
                      {formatShortDate(act.timestamp)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Pinned Announcements */}
        <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 lg:col-span-5">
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

      {/* Jadwal Teknis Rapat Guru & Informasi Ketua/Pengurus Kelas */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-[var(--accent)]" />
              <div>
                <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Jadwal Teknis Rapat & Agenda Guru
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Dikelola oleh Wakil Kepala Sekolah & Kepala Sekolah untuk jajaran guru/staf
                </p>
              </div>
            </div>
            {isDutyManager && (
              <button
                type="button"
                onClick={openCreateAgendaModal}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-foreground)] hover:opacity-90"
              >
                <Plus className="h-3.5 w-3.5" />
                Buat Agenda Rapat
              </button>
            )}
          </div>

          <div className="mt-4 space-y-2.5">
            {!agendas?.length ? (
              <EmptyState
                title="Belum ada agenda rapat"
                description="Jadwal rapat teknis atau briefing guru yang dibuat pimpinan sekolah akan tampil di sini."
              />
            ) : (
              agendas.slice(0, 5).map((ag) => (
                <div
                  key={ag.id}
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">
                        {ag.agendaType.replace(/_/g, " ")}
                      </span>
                      {ag.status && ag.status !== "SCHEDULED" && (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                          {ag.status}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs text-[var(--text-secondary)]">
                        {ag.meetingDate} • {ag.startTime}–{ag.endTime} WIB
                      </span>
                      {isDutyManager && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditAgendaModal(ag)}
                            aria-label={`Edit agenda ${ag.title}`}
                            title="Edit agenda"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={deleteAgendaMutation.isPending}
                            onClick={() => deleteAgendaMutation.mutate(ag.id)}
                            aria-label={`Hapus agenda ${ag.title}`}
                            title="Hapus agenda"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-red-500/40 hover:text-red-500 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <h4 className="mt-1.5 text-sm font-semibold text-[var(--text-primary)]">
                    {ag.title}
                  </h4>
                  {ag.description && (
                    <p className="mt-0.5 line-clamp-2 text-xs text-[var(--text-secondary)]">
                      {ag.description}
                    </p>
                  )}
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                    <MapPin className="h-3.5 w-3.5 text-[var(--accent)]" />
                    {ag.location} • Oleh {ag.createdByName}
                  </p>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Award className="h-4 w-4 text-[#10B981]" />
              <div>
                <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Informasi Ketua & Pengurus Kelas
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Ditetapkan oleh Wali Kelas untuk koordinasi guru mapel dan pimpinan sekolah
                </p>
              </div>
            </div>
            {(isDutyManager || Boolean(data.guruScope?.homeroomClassName)) && (
              <Link
                href="/classes"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline"
              >
                Kelola di Manajemen Kelas
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>

          <div className="mt-4 space-y-2.5">
            {officersByClass.length === 0 ? (
              <EmptyState
                title="Belum ada pengurus kelas tercatat"
                description="Wali kelas dapat menetapkan Ketua Kelas, Wakil, Sekretaris, dan Bendahara pada menu Manajemen Kelas."
              />
            ) : (
              officersByClass.slice(0, 6).map((cls) => (
                <div
                  key={cls.classRoomName}
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-display text-sm font-bold text-[var(--text-primary)]">
                      {cls.classRoomName}
                    </span>
                    {cls.homeroomTeacherName && (
                      <span className="text-xs text-[var(--text-secondary)]">
                        Wali: {cls.homeroomTeacherName}
                      </span>
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {cls.officers.map((off) => (
                      <span
                        key={off.id}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs",
                          off.positionCode === "KETUA_KELAS"
                            ? "border-emerald-500/40 bg-emerald-500/10 font-semibold text-emerald-700 dark:text-emerald-300"
                            : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)]",
                        )}
                      >
                        <span className="text-[10px] uppercase opacity-75">
                          {off.positionTitle}:
                        </span>
                        {off.studentName}
                      </span>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Admin Paper Recap Auto-Fill (Staf TU sudah tampil di bento baris kedua) */}
      {data.roleCode === "ADMIN" && <PaperRecapDropzone />}

      {/* Create School Meeting Agenda Modal */}
      {showAgendaModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Buat Jadwal Teknis Rapat Guru"
          onClick={() => setShowAgendaModal(false)}
        >
          <div
            className="glass-modal w-full max-w-lg rounded-2xl border border-[var(--border-default)] p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3">
              <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                {editingAgendaId
                  ? "Edit Jadwal Teknis Rapat / Agenda Guru"
                  : "Buat Jadwal Teknis Rapat / Agenda Guru"}
              </h3>
              <button
                type="button"
                aria-label="Tutup modal agenda rapat"
                onClick={() => {
                  setShowAgendaModal(false);
                  setEditingAgendaId(null);
                }}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveAgendaMutation.mutate();
              }}
              className="mt-4 space-y-3"
            >
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Judul Rapat / Agenda
                </label>
                <input
                  required
                  type="text"
                  value={agendaTitle}
                  onChange={(e) => setAgendaTitle(e.target.value)}
                  placeholder="Contoh: Rapat Teknis Pengawasan CBT Semester Ganjil"
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Jenis Agenda
                  </label>
                  <select
                    value={agendaType}
                    onChange={(e) => setAgendaType(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  >
                    <option value="RAPAT_TEKNIS">Rapat Teknis</option>
                    <option value="RAPAT_DINAS">Rapat Dinas</option>
                    <option value="BRIEFING">Briefing Pagi</option>
                    <option value="EVALUASI">Evaluasi Akademik</option>
                    <option value="LAINNYA">Lainnya</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Tanggal Rapat
                  </label>
                  <input
                    required
                    type="date"
                    value={agendaDate}
                    onChange={(e) => setAgendaDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Jam Mulai
                  </label>
                  <input
                    required
                    type="time"
                    value={agendaStart}
                    onChange={(e) => setAgendaStart(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Jam Selesai
                  </label>
                  <input
                    required
                    type="time"
                    value={agendaEnd}
                    onChange={(e) => setAgendaEnd(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Lokasi / Ruang
                </label>
                <input
                  required
                  type="text"
                  value={agendaLocation}
                  onChange={(e) => setAgendaLocation(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              {editingAgendaId && (
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Status Agenda
                  </label>
                  <select
                    value={agendaStatus}
                    onChange={(e) =>
                      setAgendaStatus(
                        e.target.value as
                          | "SCHEDULED"
                          | "ONGOING"
                          | "COMPLETED"
                          | "CANCELLED",
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  >
                    <option value="SCHEDULED">Terjadwal (Scheduled)</option>
                    <option value="ONGOING">Sedang Berlangsung (Ongoing)</option>
                    <option value="COMPLETED">Selesai (Completed)</option>
                    <option value="CANCELLED">Dibatalkan (Cancelled)</option>
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Catatan / Pokok Bahasan (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={agendaDescription}
                  onChange={(e) => setAgendaDescription(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAgendaModal(false);
                    setEditingAgendaId(null);
                  }}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm text-[var(--text-secondary)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saveAgendaMutation.isPending}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
                >
                  {saveAgendaMutation.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  {editingAgendaId ? "Simpan Perubahan" : "Terbitkan Agenda"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Absence Class Drill-Down Dialog */}
      {showAbsenceModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Detail Ketidakhadiran Per Kelas"
          onClick={() => setShowAbsenceModal(false)}
        >
          <div
            className="glass-modal max-h-[85vh] w-full max-w-3xl overflow-hidden rounded-2xl border border-[var(--border-default)] shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-default)] px-5 py-4">
              <div>
                <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Detail Kelas Terbanyak (Izin / Sakit / Alpha)
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Total 7 hari terakhir: {data.absenceDetail?.totalIzinSakitAlpha ?? 0} kasus (Izin:{" "}
                  {data.absenceDetail?.izinCount ?? 0} • Sakit:{" "}
                  {data.absenceDetail?.sakitCount ?? 0} • Alpha:{" "}
                  {data.absenceDetail?.alphaCount ?? 0})
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup detail kelas ketidakhadiran"
                onClick={() => setShowAbsenceModal(false)}
                className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[65vh] overflow-auto p-5">
              {!data.absenceDetail || data.absenceDetail.byClass.length === 0 ? (
                <EmptyState
                  title="Tidak ada ketidakhadiran"
                  description="Belum ada siswa dengan status Izin, Sakit, atau Alpha dalam 7 hari terakhir."
                />
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-[11px] uppercase text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2.5">#</th>
                      <th className="px-3 py-2.5">Kelas</th>
                      <th className="px-3 py-2.5 text-center">Izin</th>
                      <th className="px-3 py-2.5 text-center">Sakit</th>
                      <th className="px-3 py-2.5 text-center">Alpha</th>
                      <th className="px-3 py-2.5 text-center">Total</th>
                      <th className="px-3 py-2.5">Siswa Terdampak</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {data.absenceDetail.byClass.map((cls, idx) => (
                      <tr key={cls.classRoomId} className="align-top">
                        <td className="px-3 py-2.5 font-mono text-[var(--text-secondary)]">
                          {idx + 1}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-[var(--text-primary)]">
                          {cls.className}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono text-[#0EA5E9]">
                          {cls.izin}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono text-[#F59E0B]">
                          {cls.sakit}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono text-[#EF4444]">
                          {cls.alpha}
                        </td>
                        <td className="px-3 py-2.5 text-center font-mono font-bold text-[var(--text-primary)]">
                          {cls.total}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {cls.students.map((st, sIdx) => (
                              <span
                                key={`${cls.classRoomId}-${sIdx}`}
                                className={cn(
                                  "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium",
                                  st.status === "ALPHA"
                                    ? "bg-red-500/15 text-[#EF4444]"
                                    : st.status === "SAKIT"
                                      ? "bg-amber-500/15 text-[#F59E0B]"
                                      : "bg-sky-500/15 text-[#0EA5E9]",
                                )}
                              >
                                {st.fullName} ({st.status})
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
