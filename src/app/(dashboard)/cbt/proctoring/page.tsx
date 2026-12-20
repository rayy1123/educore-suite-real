"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Loader2,
  MapPin,
  MonitorCheck,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  Wand2,
  X,
} from "lucide-react";
import type { ExamEventStatus, RoleCode } from "@/lib/enums";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { PageHeroHeader } from "@/components/layout/PageHeroHeader";
import { PdfDownloadButton } from "@/components/shared/PdfDownloadButton";
import {
  CardSkeleton,
  EmptyState,
  ErrorBanner,
  toast,
} from "@/components/ui/states";
import { cn } from "@/lib/utils";

interface ExamOption {
  id: string;
  title: string;
  durationMinutes: number;
  status: string;
  startAt: string;
  endAt: string;
  classRoomIds?: string[];
  subject?: { id: string; code: string; name: string } | null;
}

interface TeacherOption {
  id: string;
  nip: string | null;
  fullName: string;
  staffType: string;
  isActive: boolean;
}

interface StudentOption {
  id: string;
  nis: string;
  fullName: string;
  status: string;
  enrollments?: Array<{
    classRoomId: string;
    isActive: boolean;
    classRoom?: { id: string; name: string } | null;
  }>;
}

interface ProctorRoomItem {
  id: string;
  code: string;
  name: string;
  location: string | null;
  capacity: number;
  displayOrder: number;
  proctors?: Array<{
    id: string;
    teacherId: string;
    isLeadProctor: boolean;
    teacher?: { id: string; nip: string | null; fullName: string } | null;
  }>;
  students?: Array<{
    id: string;
    seatNumber: number;
    participantNumber: string;
    studentId: string;
    student?: { id: string; nis: string; fullName: string } | null;
  }>;
}

interface ExamEventItem {
  id: string;
  title: string;
  description: string | null;
  semesterId: string;
  startsAt: string;
  endsAt: string;
  defaultRoomCapacity: number;
  status: ExamEventStatus;
  semester?: { id: string; number: number; name: string } | null;
  academicYear?: { id: string; name: string } | null;
  eventExams?: Array<{
    id: string;
    examId: string;
    exam?: ExamOption | null;
  }>;
  rooms?: ProctorRoomItem[];
}

interface MyProctorAssignment {
  id: string;
  isLeadProctor: boolean;
  room: {
    id: string;
    code: string;
    name: string;
    location: string | null;
    capacity: number;
    students?: Array<{ id: string }>;
    event?: {
      id: string;
      title: string;
      status: ExamEventStatus;
      startsAt: string;
      endsAt: string;
    } | null;
  };
}

const EVENT_STATUS_META: Record<
  ExamEventStatus,
  { label: string; cls: string }
> = {
  DRAFT: {
    label: "Draft",
    cls: "bg-slate-500/15 text-slate-600 dark:text-slate-300",
  },
  PUBLISHED: {
    label: "Terpublikasi",
    cls: "bg-sky-500/15 text-sky-600 dark:text-sky-400",
  },
  ONGOING: {
    label: "Berlangsung",
    cls: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  },
  CLOSED: {
    label: "Ditutup",
    cls: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  },
  CANCELLED: {
    label: "Dibatalkan",
    cls: "bg-rose-500/15 text-rose-600 dark:text-rose-400",
  },
};

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(json?.error?.message ?? "Permintaan gagal");
  }
  return json.data as T;
}

async function fetchAllActiveStudents(): Promise<StudentOption[]> {
  const all: StudentOption[] = [];
  let page = 1;
  let totalPages = 1;
  while (page <= totalPages && page <= 20) {
    const res = await fetch(
      `/api/v1/students?status=ACTIVE&limit=100&page=${page}`,
      {
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      },
    );
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json?.error?.message ?? "Gagal memuat daftar siswa aktif");
    }
    const items = Array.isArray(json.data) ? (json.data as StudentOption[]) : [];
    all.push(...items);
    const metaTotalPages = Number(json?.meta?.totalPages ?? 1);
    totalPages =
      Number.isFinite(metaTotalPages) && metaTotalPages >= 1
        ? metaTotalPages
        : 1;
    page++;
  }
  return all;
}

export default function ExamProctoringPage() {
  const queryClient = useQueryClient();
  const { data: meRes, isLoading: meLoading } = useWorkspaceSession();
  const roleCode: RoleCode | undefined = meRes?.data?.user?.roleCode;

  const isManager =
    roleCode === "ADMIN" || roleCode === "WAKIL_KEPALA_SEKOLAH";
  const isGuru = roleCode === "GURU";
  const isAuthorized = isManager || isGuru;

  const [selectedEventId, setSelectedEventId] = useState<string>("");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showRoomModal, setShowRoomModal] = useState(false);
  const [rosterRoom, setRosterRoom] = useState<ProctorRoomItem | null>(null);

  // Create Event Form
  const [eventTitle, setEventTitle] = useState("");
  const [eventDesc, setEventDesc] = useState("");
  const [eventStartsAt, setEventStartsAt] = useState(() =>
    new Date(Date.now() + 86_400_000).toISOString().slice(0, 16),
  );
  const [eventEndsAt, setEventEndsAt] = useState(() =>
    new Date(Date.now() + 86_400_000 + 7_200_000).toISOString().slice(0, 16),
  );
  const [defaultCap, setDefaultCap] = useState(36);
  const [selectedExamIds, setSelectedExamIds] = useState<string[]>([]);

  // Create Room Form
  const [roomCode, setRoomCode] = useState("");
  const [roomName, setRoomName] = useState("");
  const [roomLocation, setRoomLocation] = useState("");
  const [roomCapacity, setRoomCapacity] = useState(36);
  const [roomProctorIds, setRoomProctorIds] = useState<string[]>([]);

  // Auto-allocate form
  const [allocStrategy, setAllocStrategy] = useState<
    "CLASS_GROUPED" | "ALPHABETICAL"
  >("CLASS_GROUPED");
  const [allocProctorIds, setAllocProctorIds] = useState<string[]>([]);

  // Roster modal state
  const [rosterStudentIds, setRosterStudentIds] = useState<string[]>([]);
  const [rosterProctorIds, setRosterProctorIds] = useState<string[]>([]);
  const [isTabVisible, setIsTabVisible] = useState(true);

  useEffect(() => {
    const syncVis = () =>
      setIsTabVisible(document.visibilityState === "visible");
    syncVis();
    document.addEventListener("visibilitychange", syncVis);
    return () => document.removeEventListener("visibilitychange", syncVis);
  }, []);

  // Guru room detail state
  const [selectedGuruRoomId, setSelectedGuruRoomId] = useState<string>("");

  const eventsQuery = useQuery({
    queryKey: ["cbt-proctoring-events"],
    queryFn: () => apiJson<ExamEventItem[]>("/api/v1/cbt/proctoring/events"),
    enabled: !meLoading && isAuthorized,
  });

  const activeEventId =
    selectedEventId || eventsQuery.data?.[0]?.id || "";

  const eventDetailQuery = useQuery({
    queryKey: ["cbt-proctoring-event", activeEventId],
    queryFn: () =>
      apiJson<ExamEventItem>(`/api/v1/cbt/proctoring/events/${activeEventId}`),
    enabled: Boolean(activeEventId) && isManager,
  });

  const myRoomsQuery = useQuery({
    queryKey: ["cbt-proctoring-my-rooms"],
    queryFn: () =>
      apiJson<MyProctorAssignment[]>("/api/v1/cbt/proctoring/my-rooms"),
    enabled: !meLoading && isGuru,
  });

  const activeGuruRoomId =
    selectedGuruRoomId || myRoomsQuery.data?.[0]?.room?.id || "";

  const guruRoomDetailQuery = useQuery({
    queryKey: ["cbt-proctoring-room", activeGuruRoomId],
    queryFn: () =>
      apiJson<
        ProctorRoomItem & {
          event?: {
            id: string;
            title: string;
            status: ExamEventStatus;
            startsAt: string;
            endsAt: string;
          };
        }
      >(`/api/v1/cbt/proctoring/rooms/${activeGuruRoomId}`),
    enabled: isGuru && Boolean(activeGuruRoomId),
  });

  const examsQuery = useQuery({
    queryKey: ["cbt-exams-for-proctoring"],
    queryFn: () => apiJson<ExamOption[]>("/api/v1/cbt/exams?limit=100"),
    enabled: !meLoading && isManager,
  });

  const teachersQuery = useQuery({
    queryKey: ["proctoring-teachers"],
    queryFn: () =>
      apiJson<TeacherOption[]>(
        "/api/v1/teachers?staffType=TEACHER&isActive=true&limit=100",
      ),
    enabled: !meLoading && isManager,
  });

  const studentsQuery = useQuery({
    queryKey: ["proctoring-students"],
    queryFn: fetchAllActiveStudents,
    enabled: !meLoading && isManager,
  });

  interface MonitoringRoomSummary {
    roomId: string;
    code: string;
    name: string;
    capacity: number;
    eventId: string;
    eventTitle: string;
    eventStatus: ExamEventStatus;
    startsAt: string;
    endsAt: string;
    summary: {
      totalParticipants: number;
      started: number;
      notStarted: number;
      inProgress: number;
      online: number;
      disconnected: number;
      submitted: number;
      flagged: number;
      expired: number;
    };
  }

  interface MonitoringSummaryPayload {
    serverNow: string;
    rooms: MonitoringRoomSummary[];
    totals: {
      rooms: number;
      totalParticipants: number;
      notStarted: number;
      inProgress: number;
      online: number;
      disconnected: number;
      submitted: number;
      flagged: number;
      expired: number;
    };
  }

  const monitoringSummaryQuery = useQuery({
    queryKey: ["cbt-proctoring-monitoring-summary"],
    queryFn: () =>
      apiJson<MonitoringSummaryPayload>(
        "/api/v1/cbt/proctoring/monitoring/summary",
      ),
    enabled: !meLoading && isAuthorized,
    refetchInterval: isTabVisible ? 10_000 : false,
    refetchIntervalInBackground: false,
  });

  const roomSummaryById = useMemo(() => {
    const map = new Map<string, MonitoringRoomSummary>();
    for (const r of monitoringSummaryQuery.data?.rooms ?? []) {
      map.set(r.roomId, r);
    }
    return map;
  }, [monitoringSummaryQuery.data]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["cbt-proctoring-events"] });
    if (activeEventId) {
      void queryClient.invalidateQueries({
        queryKey: ["cbt-proctoring-event", activeEventId],
      });
    }
  };

  const createEventMutation = useMutation({
    mutationFn: () =>
      apiJson<ExamEventItem>("/api/v1/cbt/proctoring/events", {
        method: "POST",
        body: JSON.stringify({
          title: eventTitle.trim(),
          description: eventDesc.trim() || null,
          startsAt: new Date(eventStartsAt).toISOString(),
          endsAt: new Date(eventEndsAt).toISOString(),
          defaultRoomCapacity: Number(defaultCap),
          examIds: selectedExamIds,
          status: "DRAFT",
        }),
      }),
    onSuccess: (created) => {
      toast.success("Event ujian berhasil dibuat");
      setShowCreateModal(false);
      setEventTitle("");
      setEventDesc("");
      setSelectedExamIds([]);
      setSelectedEventId(created.id);
      invalidateAll();
    },
    onError: (err: Error) => toast.error("Gagal membuat event", err.message),
  });

  const statusMutation = useMutation({
    mutationFn: (nextStatus: ExamEventStatus) =>
      apiJson<ExamEventItem>(
        `/api/v1/cbt/proctoring/events/${activeEventId}`,
        {
          method: "PATCH",
          body: JSON.stringify({ status: nextStatus }),
        },
      ),
    onSuccess: (updated) => {
      toast.success(
        "Status event diperbarui",
        EVENT_STATUS_META[updated.status].label,
      );
      invalidateAll();
    },
    onError: (err: Error) =>
      toast.error("Gagal mengubah status event", err.message),
  });

  const createRoomMutation = useMutation({
    mutationFn: () =>
      apiJson(`/api/v1/cbt/proctoring/events/${activeEventId}/rooms`, {
        method: "POST",
        body: JSON.stringify({
          code: roomCode.trim(),
          name: roomName.trim(),
          location: roomLocation.trim() || null,
          capacity: Number(roomCapacity),
          proctorTeacherIds: roomProctorIds,
        }),
      }),
    onSuccess: () => {
      toast.success("Ruang ujian ditambahkan");
      setShowRoomModal(false);
      setRoomCode("");
      setRoomName("");
      setRoomLocation("");
      setRoomProctorIds([]);
      invalidateAll();
    },
    onError: (err: Error) => toast.error("Gagal membuat ruang", err.message),
  });

  const deleteRoomMutation = useMutation({
    mutationFn: (roomId: string) =>
      apiJson(`/api/v1/cbt/proctoring/rooms/${roomId}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      toast.success("Ruang ujian dihapus");
      invalidateAll();
    },
    onError: (err: Error) => toast.error("Gagal menghapus ruang", err.message),
  });

  const autoAllocateMutation = useMutation({
    mutationFn: () =>
      apiJson(`/api/v1/cbt/proctoring/events/${activeEventId}/auto-allocate`, {
        method: "POST",
        body: JSON.stringify({
          strategy: allocStrategy,
          createMissingRooms: true,
          proctorTeacherIds: allocProctorIds,
          replaceExisting: true,
        }),
      }),
    onSuccess: () => {
      toast.success("Peserta dan pengawas berhasil dialokasikan");
      invalidateAll();
    },
    onError: (err: Error) =>
      toast.error("Auto-alokasi gagal", err.message),
  });

  const saveRosterMutation = useMutation({
    mutationFn: () =>
      apiJson(`/api/v1/cbt/proctoring/rooms/${rosterRoom!.id}/roster`, {
        method: "PUT",
        body: JSON.stringify({
          studentIds: rosterStudentIds,
          proctorTeacherIds: rosterProctorIds,
        }),
      }),
    onSuccess: () => {
      toast.success("Daftar peserta & pengawas ruang diperbarui");
      setRosterRoom(null);
      invalidateAll();
    },
    onError: (err: Error) =>
      toast.error("Gagal menyimpan roster ruang", err.message),
  });

  const activeEvent = eventDetailQuery.data;

  // Filter eligible students based on classRoomIds of exams linked to activeEvent
  const eligibleStudents = useMemo(() => {
    if (!activeEvent || !studentsQuery.data) return [];
    const allowedClasses = new Set(
      (activeEvent.eventExams ?? []).flatMap(
        (ee) => ee.exam?.classRoomIds ?? [],
      ),
    );
    if (allowedClasses.size === 0) return [];
    return studentsQuery.data.filter((s) =>
      (s.enrollments ?? []).some(
        (e) => e.isActive && allowedClasses.has(e.classRoomId),
      ),
    );
  }, [activeEvent, studentsQuery.data]);

  // Track students assigned to OTHER rooms in the same event so UI clearly marks them
  const studentOtherRoomMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!activeEvent || !rosterRoom) return map;
    for (const r of activeEvent.rooms ?? []) {
      if (r.id === rosterRoom.id) continue;
      for (const s of r.students ?? []) {
        map.set(s.studentId, r.name);
      }
    }
    return map;
  }, [activeEvent, rosterRoom]);

  const openRosterModal = (room: ProctorRoomItem) => {
    setRosterRoom(room);
    setRosterStudentIds((room.students ?? []).map((s) => s.studentId));
    setRosterProctorIds((room.proctors ?? []).map((p) => p.teacherId));
  };

  const canEditActiveEvent =
    activeEvent?.status === "DRAFT" || activeEvent?.status === "PUBLISHED";

  return (
    <AppShell
      breadcrumbs={[
        { label: "Akademik & Kesiswaan" },
        { label: "CBT / Ujian", href: "/cbt" },
        { label: "Ruang & Pengawas" },
      ]}
    >
      <div className="mx-auto max-w-[96rem] space-y-6">
        <PageHeroHeader
          icon={ShieldCheck}
          eyebrow="EduCore Exam Proctoring"
          title={
            isGuru
              ? "Ruang Pengawasan Ujian Saya"
              : "Manajemen Ruang & Pengawas Ujian"
          }
          description={
            isGuru
              ? "Daftar ruang ujian yang ditugaskan kepada Anda beserta peserta dan jadwal pengawasan."
              : "Atur event ujian CBT, pembagian ruang (maks. 36 siswa/ruang), penempatan peserta per kelas, dan jadwal guru pengawas tanpa bentrok."
          }
          accentTone="sky"
          actions={
            <>
              <Link href="/cbt" className="btn-secondary text-xs">
                <ArrowLeft className="h-3.5 w-3.5" />
                Kembali ke CBT
              </Link>
              {isManager && (
                <button
                  type="button"
                  onClick={() => setShowCreateModal(true)}
                  className="btn-primary"
                >
                  <Plus className="h-4 w-4" />
                  Buat Event Ujian
                </button>
              )}
            </>
          }
        />

        {!meLoading && !isAuthorized ? (
          <ErrorBanner
            title="Akses Terbatas"
            message="Halaman ini hanya tersedia bagi Wakil Kepala Sekolah Bidang Kurikulum, Admin, dan Guru Pengawas."
          />
        ) : null}

        {/* GURU VIEW: ONLY ASSIGNED ROOMS */}
        {isGuru && (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-4">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Penugasan Ruang Aktif / Terjadwal
              </h2>
              {myRoomsQuery.isLoading ? (
                <CardSkeleton />
              ) : (myRoomsQuery.data?.length ?? 0) === 0 ? (
                <EmptyState
                  icon={<ShieldCheck className="h-7 w-7" />}
                  title="Belum Ada Penugasan Ruang"
                  description="Anda belum ditugaskan sebagai pengawas pada event ujian yang terpublikasi atau sedang berlangsung."
                />
              ) : (
                myRoomsQuery.data?.map((asg) => {
                  const active = asg.room.id === activeGuruRoomId;
                  const ev = asg.room.event;
                  return (
                    <button
                      key={asg.id}
                      type="button"
                      onClick={() => setSelectedGuruRoomId(asg.room.id)}
                      className={cn(
                        "w-full rounded-xl border p-4 text-left transition",
                        active
                          ? "border-[var(--accent)] bg-[var(--accent-soft)]/50"
                          : "border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]",
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-[var(--accent)]">
                          {asg.room.code}
                        </span>
                        {ev && (
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                              EVENT_STATUS_META[ev.status].cls,
                            )}
                          >
                            {EVENT_STATUS_META[ev.status].label}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 font-semibold text-[var(--text-primary)]">
                        {asg.room.name}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        {ev?.title ?? "-"} • {asg.room.students?.length ?? 0} /{" "}
                        {asg.room.capacity} siswa
                      </p>
                    </button>
                  );
                })
              )}
            </div>

            <div className="lg:col-span-8">
              {guruRoomDetailQuery.isLoading && activeGuruRoomId ? (
                <CardSkeleton />
              ) : guruRoomDetailQuery.data ? (
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-default)] pb-4">
                    <div>
                      <h3 className="font-display text-lg font-bold text-[var(--text-primary)]">
                        {guruRoomDetailQuery.data.code} —{" "}
                        {guruRoomDetailQuery.data.name}
                      </h3>
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        Event: {guruRoomDetailQuery.data.event?.title ?? "-"} •{" "}
                        {guruRoomDetailQuery.data.event?.startsAt
                          ? formatDateTime(guruRoomDetailQuery.data.event.startsAt)
                          : "-"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/cbt/proctoring/rooms/${guruRoomDetailQuery.data.id}`}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)]"
                      >
                        <MonitorCheck className="h-4 w-4" />
                        Buka Monitoring Ruang 6×6
                      </Link>
                      {guruRoomDetailQuery.data.event?.id ? (
                        <PdfDownloadButton
                          url={`/api/v1/cbt/proctoring/events/${guruRoomDetailQuery.data.event.id}/schedule/pdf`}
                          fallbackFilename="jadwal-pengawas-ruang.pdf"
                          label="Unduh Daftar Ruang (PDF)"
                        />
                      ) : null}
                    </div>
                  </div>

                  {roomSummaryById.get(guruRoomDetailQuery.data.id) ? (
                    <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                      {(() => {
                        const s = roomSummaryById.get(
                          guruRoomDetailQuery.data.id,
                        )!.summary;
                        return (
                          <>
                            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-2.5">
                              <p className="text-[11px] text-[var(--text-secondary)]">
                                Sudah Mulai
                              </p>
                              <p className="font-mono text-base font-bold text-[var(--text-primary)]">
                                {s.started}/{s.totalParticipants}
                              </p>
                            </div>
                            <div className="rounded-lg border border-sky-500/20 bg-sky-500/10 p-2.5">
                              <p className="text-[11px] text-sky-600 dark:text-sky-400">
                                Mengerjakan
                              </p>
                              <p className="font-mono text-base font-bold text-sky-700 dark:text-sky-300">
                                {s.inProgress}
                              </p>
                            </div>
                            <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-2.5">
                              <p className="text-[11px] text-amber-700 dark:text-amber-300">
                                Terputus
                              </p>
                              <p className="font-mono text-base font-bold text-amber-700 dark:text-amber-300">
                                {s.disconnected}
                              </p>
                            </div>
                            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-2.5">
                              <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                                Selesai
                              </p>
                              <p className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-300">
                                {s.submitted}
                              </p>
                            </div>
                            <div className="rounded-lg border border-rose-500/20 bg-rose-500/10 p-2.5">
                              <p className="text-[11px] text-rose-700 dark:text-rose-300">
                                Perlu Diperiksa
                              </p>
                              <p className="font-mono text-base font-bold text-rose-700 dark:text-rose-300">
                                {s.flagged}
                              </p>
                            </div>
                          </>
                        );
                      })()}
                    </div>
                  ) : null}

                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)] text-xs uppercase text-[var(--text-secondary)]">
                        <tr>
                          <th className="px-3 py-2">Kursi</th>
                          <th className="px-3 py-2">No. Peserta</th>
                          <th className="px-3 py-2">NIS</th>
                          <th className="px-3 py-2">Nama Siswa</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-default)]">
                        {(guruRoomDetailQuery.data.students ?? []).length === 0 ? (
                          <tr>
                            <td
                              colSpan={4}
                              className="px-3 py-6 text-center text-xs text-[var(--text-secondary)]"
                            >
                              Belum ada peserta pada ruang ini.
                            </td>
                          </tr>
                        ) : (
                          guruRoomDetailQuery.data.students?.map((s) => (
                            <tr key={s.id}>
                              <td className="px-3 py-2 font-mono text-xs">
                                {s.seatNumber}
                              </td>
                              <td className="px-3 py-2 font-mono text-xs font-semibold">
                                {s.participantNumber}
                              </td>
                              <td className="px-3 py-2 font-mono text-xs">
                                {s.student?.nis ?? "-"}
                              </td>
                              <td className="px-3 py-2 font-medium text-[var(--text-primary)]">
                                {s.student?.fullName ?? "-"}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        )}

        {/* MANAGER VIEW: WAKIL KEPALA SEKOLAH & ADMIN */}
        {isManager && monitoringSummaryQuery.data && monitoringSummaryQuery.data.totals.rooms > 0 && (
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <Activity className="h-4 w-4 text-[var(--accent)]" />
                Ringkasan Monitoring Lintas Ruang Aktif / Terjadwal
              </div>
              <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                {monitoringSummaryQuery.data.totals.rooms} ruang •{" "}
                {monitoringSummaryQuery.data.totals.totalParticipants} peserta
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-6">
              <div className="rounded-lg bg-[var(--bg-subtle)] px-3 py-2">
                <p className="text-[11px] text-[var(--text-secondary)]">Belum Mulai</p>
                <p className="font-mono text-sm font-bold text-[var(--text-primary)]">
                  {monitoringSummaryQuery.data.totals.notStarted}
                </p>
              </div>
              <div className="rounded-lg bg-sky-500/10 px-3 py-2">
                <p className="text-[11px] text-sky-700 dark:text-sky-300">Mengerjakan</p>
                <p className="font-mono text-sm font-bold text-sky-700 dark:text-sky-300">
                  {monitoringSummaryQuery.data.totals.inProgress}
                </p>
              </div>
              <div className="rounded-lg bg-emerald-500/10 px-3 py-2">
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300">Online</p>
                <p className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-300">
                  {monitoringSummaryQuery.data.totals.online}
                </p>
              </div>
              <div className="rounded-lg bg-amber-500/10 px-3 py-2">
                <p className="text-[11px] text-amber-700 dark:text-amber-300">Terputus</p>
                <p className="font-mono text-sm font-bold text-amber-700 dark:text-amber-300">
                  {monitoringSummaryQuery.data.totals.disconnected}
                </p>
              </div>
              <div className="rounded-lg bg-indigo-500/10 px-3 py-2">
                <p className="text-[11px] text-indigo-700 dark:text-indigo-300">Dikumpulkan</p>
                <p className="font-mono text-sm font-bold text-indigo-700 dark:text-indigo-300">
                  {monitoringSummaryQuery.data.totals.submitted}
                </p>
              </div>
              <div className="rounded-lg bg-rose-500/10 px-3 py-2">
                <p className="text-[11px] text-rose-700 dark:text-rose-300">Perlu Diperiksa</p>
                <p className="font-mono text-sm font-bold text-rose-700 dark:text-rose-300">
                  {monitoringSummaryQuery.data.totals.flagged}
                </p>
              </div>
            </div>
          </div>
        )}

        {isManager && (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Left Sidebar: Event List */}
            <div className="space-y-3 lg:col-span-4">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Daftar Event Ujian ({eventsQuery.data?.length ?? 0})
              </h2>
              {eventsQuery.isLoading ? (
                <CardSkeleton />
              ) : eventsQuery.isError ? (
                <ErrorBanner
                  message={(eventsQuery.error as Error).message}
                  onRetry={() => eventsQuery.refetch()}
                />
              ) : (eventsQuery.data?.length ?? 0) === 0 ? (
                <EmptyState
                  icon={<CalendarClock className="h-7 w-7" />}
                  title="Belum Ada Event Ujian"
                  description="Buat event ujian baru lalu pilih ujian CBT untuk membagi ruang dan guru pengawas."
                />
              ) : (
                eventsQuery.data?.map((ev) => {
                  const selected = ev.id === activeEventId;
                  const meta = EVENT_STATUS_META[ev.status];
                  const totalStudents = (ev.rooms ?? []).reduce(
                    (sum, r) => sum + (r.students?.length ?? 0),
                    0,
                  );
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => setSelectedEventId(ev.id)}
                      className={cn(
                        "w-full rounded-xl border p-4 text-left transition",
                        selected
                          ? "border-[var(--accent)] bg-[var(--accent-soft)]/40 shadow-xs"
                          : "border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold text-[var(--text-primary)]">
                          {ev.title}
                        </p>
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                            meta.cls,
                          )}
                        >
                          {meta.label}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        {formatDateTime(ev.startsAt)} –{" "}
                        {formatDateTime(ev.endsAt)}
                      </p>
                      <div className="mt-2 flex items-center gap-3 text-[11px] font-medium text-[var(--text-secondary)]">
                        <span>{ev.rooms?.length ?? 0} ruang</span>
                        <span>•</span>
                        <span>{totalStudents} peserta</span>
                        <span>•</span>
                        <span>{ev.eventExams?.length ?? 0} ujian CBT</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Right Workspace: Selected Event Details */}
            <div className="space-y-5 lg:col-span-8">
              {eventDetailQuery.isLoading && activeEventId ? (
                <CardSkeleton />
              ) : activeEvent ? (
                <>
                  {/* Event Header & Controls */}
                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
                            {activeEvent.title}
                          </h2>
                          <span
                            className={cn(
                              "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                              EVENT_STATUS_META[activeEvent.status].cls,
                            )}
                          >
                            {EVENT_STATUS_META[activeEvent.status].label}
                          </span>
                        </div>
                        {activeEvent.description && (
                          <p className="mt-1 text-sm text-[var(--text-secondary)]">
                            {activeEvent.description}
                          </p>
                        )}
                        <p className="mt-2 text-xs text-[var(--text-secondary)]">
                          Jadwal: {formatDateTime(activeEvent.startsAt)} s.d.{" "}
                          {formatDateTime(activeEvent.endsAt)} • Kapasitas
                          default: {activeEvent.defaultRoomCapacity} siswa/ruang
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <PdfDownloadButton
                          url={`/api/v1/cbt/proctoring/events/${activeEvent.id}/schedule/pdf`}
                          fallbackFilename={`jadwal-pengawas-${activeEvent.id.slice(0, 8)}.pdf`}
                          label="Export PDF Jadwal"
                        />
                        {activeEvent.status === "DRAFT" && (
                          <button
                            type="button"
                            disabled={statusMutation.isPending}
                            onClick={() => statusMutation.mutate("PUBLISHED")}
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            Publikasikan
                          </button>
                        )}
                        {activeEvent.status === "PUBLISHED" && (
                          <>
                            <button
                              type="button"
                              disabled={statusMutation.isPending}
                              onClick={() => statusMutation.mutate("DRAFT")}
                              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--border-default)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                            >
                              Kembalikan ke Draft
                            </button>
                            <button
                              type="button"
                              disabled={statusMutation.isPending}
                              onClick={() => statusMutation.mutate("ONGOING")}
                              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                            >
                              Mulai Berlangsung
                            </button>
                          </>
                        )}
                        {activeEvent.status === "ONGOING" && (
                          <button
                            type="button"
                            disabled={statusMutation.isPending}
                            onClick={() => statusMutation.mutate("CLOSED")}
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-800"
                          >
                            Tutup Event Ujian
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Linked CBT Exams + Eligible Student Count */}
                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--border-default)] pt-3">
                      <span className="text-xs font-semibold text-[var(--text-secondary)]">
                        Ujian CBT Terkait:
                      </span>
                      {(activeEvent.eventExams ?? []).map((ee) => (
                        <span
                          key={ee.id}
                          className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)]"
                        >
                          {ee.exam?.title ?? ee.examId} (
                          {ee.exam?.subject?.code ?? "-"})
                        </span>
                      ))}
                      <span className="ml-auto font-mono text-xs text-[var(--text-secondary)]">
                        Peserta eligible dari kelas: {eligibleStudents.length}{" "}
                        siswa
                      </span>
                    </div>
                  </div>

                  {/* Auto Allocation Panel */}
                  {canEditActiveEvent && (
                    <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Sparkles className="h-4 w-4 text-[var(--accent)]" />
                          <h3 className="text-sm font-bold text-[var(--text-primary)]">
                            Generate Ruang, Peserta &amp; Pengawas Otomatis
                          </h3>
                        </div>
                        <button
                          type="button"
                          disabled={autoAllocateMutation.isPending}
                          onClick={() => autoAllocateMutation.mutate()}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                        >
                          {autoAllocateMutation.isPending ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Wand2 className="h-3.5 w-3.5" />
                          )}
                          Generate Alokasi Otomatis
                        </button>
                      </div>

                      <div className="mt-4 grid gap-4 md:grid-cols-2">
                        <div>
                          <label
                            htmlFor="alloc-strategy"
                            className="block text-xs font-semibold text-[var(--text-secondary)]"
                          >
                            Strategi Pengurutan Peserta
                          </label>
                          <select
                            id="alloc-strategy"
                            value={allocStrategy}
                            onChange={(e) =>
                              setAllocStrategy(
                                e.target.value as "CLASS_GROUPED" | "ALPHABETICAL",
                              )
                            }
                            className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                          >
                            <option value="CLASS_GROUPED">
                              Kelompokkan per Kelas &amp; Nama (Abjad)
                            </option>
                            <option value="ALPHABETICAL">
                              Campur Semua Kelas Urut Abjad
                            </option>
                          </select>
                        </div>

                        <div>
                          <span className="block text-xs font-semibold text-[var(--text-secondary)]">
                            Kandidat Guru Pengawas ({allocProctorIds.length}{" "}
                            dipilih)
                          </span>
                          <div className="mt-1 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-2">
                            {(teachersQuery.data ?? []).map((t) => {
                              const picked = allocProctorIds.includes(t.id);
                              return (
                                <button
                                  key={t.id}
                                  type="button"
                                  onClick={() =>
                                    setAllocProctorIds((prev) =>
                                      picked
                                        ? prev.filter((id) => id !== t.id)
                                        : [...prev, t.id],
                                    )
                                  }
                                  className={cn(
                                    "rounded-md border px-2 py-1 text-[11px] font-medium transition",
                                    picked
                                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                      : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]",
                                  )}
                                >
                                  {t.fullName}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Rooms Grid */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-[var(--text-primary)]">
                        Daftar Ruang Ujian ({activeEvent.rooms?.length ?? 0})
                      </h3>
                      {canEditActiveEvent && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextNum = (activeEvent.rooms?.length ?? 0) + 1;
                            setRoomCode(`R-${String(nextNum).padStart(2, "0")}`);
                            setRoomName(
                              `Ruang Ujian ${String(nextNum).padStart(2, "0")}`,
                            );
                            setRoomCapacity(activeEvent.defaultRoomCapacity);
                            setShowRoomModal(true);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Tambah Ruang Manual
                        </button>
                      )}
                    </div>

                    {(activeEvent.rooms?.length ?? 0) === 0 ? (
                      <EmptyState
                        icon={<MapPin className="h-7 w-7" />}
                        title="Belum Ada Ruang Ujian"
                        description="Klik 'Generate Alokasi Otomatis' atau tambahkan ruang secara manual."
                      />
                    ) : (
                      <div className="grid gap-4 md:grid-cols-2">
                        {activeEvent.rooms?.map((room) => {
                          const count = room.students?.length ?? 0;
                          const proctorList = (room.proctors ?? [])
                            .map((p) => p.teacher?.fullName)
                            .filter(Boolean)
                            .join(", ");

                          return (
                            <div
                              key={room.id}
                              className="flex flex-col justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
                            >
                              <div>
                                <div className="flex items-start justify-between gap-2">
                                  <div>
                                    <span className="font-mono text-xs font-bold text-[var(--accent)]">
                                      {room.code}
                                    </span>
                                    <h4 className="font-semibold text-[var(--text-primary)]">
                                      {room.name}
                                    </h4>
                                    {room.location && (
                                      <p className="text-xs text-[var(--text-secondary)]">
                                        Lokasi: {room.location}
                                      </p>
                                    )}
                                  </div>
                                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                                    <Users className="h-3 w-3" />
                                    {count}/{room.capacity}
                                  </span>
                                </div>

                                <div className="mt-3 flex items-start gap-1.5 text-xs text-[var(--text-secondary)]">
                                  <UserCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                                  <span>
                                    Pengawas:{" "}
                                    <strong className="text-[var(--text-primary)]">
                                      {proctorList || "Belum ditetapkan"}
                                    </strong>
                                  </span>
                                </div>

                                {roomSummaryById.get(room.id) && (
                                  <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] font-medium">
                                    <span className="rounded bg-sky-500/10 px-2 py-0.5 text-sky-700 dark:text-sky-300">
                                      Aktif: {roomSummaryById.get(room.id)!.summary.inProgress}
                                    </span>
                                    <span className="rounded bg-amber-500/10 px-2 py-0.5 text-amber-700 dark:text-amber-300">
                                      Putus: {roomSummaryById.get(room.id)!.summary.disconnected}
                                    </span>
                                    <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-emerald-700 dark:text-emerald-300">
                                      Selesai: {roomSummaryById.get(room.id)!.summary.submitted}
                                    </span>
                                  </div>
                                )}
                              </div>

                              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] pt-3">
                                {activeEvent.status !== "DRAFT" &&
                                activeEvent.status !== "CANCELLED" ? (
                                  <Link
                                    href={`/cbt/proctoring/rooms/${room.id}`}
                                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1.5 text-xs font-semibold text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)]"
                                  >
                                    <MonitorCheck className="h-3.5 w-3.5" />
                                    Monitor 6×6
                                  </Link>
                                ) : (
                                  <span />
                                )}
                                {canEditActiveEvent && (
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => openRosterModal(room)}
                                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)]"
                                    >
                                      <Users className="h-3.5 w-3.5" />
                                      Atur Peserta &amp; Pengawas
                                    </button>
                                    <button
                                      type="button"
                                      disabled={deleteRoomMutation.isPending}
                                      onClick={() => {
                                        if (
                                          window.confirm(
                                            `Hapus ruang ${room.name}?`,
                                          )
                                        ) {
                                          deleteRoomMutation.mutate(room.id);
                                        }
                                      }}
                                      aria-label={`Hapus ruang ${room.name}`}
                                      className="rounded-lg border border-[var(--border-default)] p-1.5 text-rose-500 hover:bg-rose-500/10"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        )}
      </div>

      {/* Modal: Create ExamEvent */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)] p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                Buat Event Pengawasan Ujian
              </h2>
              <button
                type="button"
                aria-label="Tutup modal event"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              className="mt-4 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                createEventMutation.mutate();
              }}
            >
              <div>
                <label
                  htmlFor="ev-title"
                  className="block text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Judul Event Ujian
                </label>
                <input
                  id="ev-title"
                  type="text"
                  required
                  value={eventTitle}
                  onChange={(e) => setEventTitle(e.target.value)}
                  placeholder="Contoh: PTS Ganjil Matematika & PBO 2026"
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>

              <div>
                <label
                  htmlFor="ev-desc"
                  className="block text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Catatan / Deskripsi (Opsional)
                </label>
                <input
                  id="ev-desc"
                  type="text"
                  value={eventDesc}
                  onChange={(e) => setEventDesc(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="ev-start"
                    className="block text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Waktu Mulai
                  </label>
                  <input
                    id="ev-start"
                    type="datetime-local"
                    required
                    value={eventStartsAt}
                    onChange={(e) => setEventStartsAt(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="ev-end"
                    className="block text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Waktu Selesai
                  </label>
                  <input
                    id="ev-end"
                    type="datetime-local"
                    required
                    value={eventEndsAt}
                    onChange={(e) => setEventEndsAt(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="ev-cap"
                  className="block text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Kapasitas Default per Ruang
                </label>
                <input
                  id="ev-cap"
                  type="number"
                  min={1}
                  max={100}
                  required
                  value={defaultCap}
                  onChange={(e) => setDefaultCap(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-[var(--text-secondary)]">
                  Pilih Ujian CBT Terkait ({selectedExamIds.length} dipilih)
                </span>
                <div className="mt-1 max-h-40 space-y-1.5 overflow-y-auto rounded-lg border border-[var(--border-default)] p-2.5">
                  {(examsQuery.data ?? []).map((ex) => {
                    const checked = selectedExamIds.includes(ex.id);
                    return (
                      <button
                        key={ex.id}
                        type="button"
                        onClick={() =>
                          setSelectedExamIds((prev) =>
                            checked
                              ? prev.filter((id) => id !== ex.id)
                              : [...prev, ex.id],
                          )
                        }
                        className={cn(
                          "flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition",
                          checked
                            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "border-[var(--border-default)] text-[var(--text-primary)]",
                        )}
                      >
                        <span className="font-medium">
                          {ex.title} ({ex.subject?.name ?? "-"})
                        </span>
                        <span className="font-mono text-[10px]">
                          {ex.status}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-xs font-medium text-[var(--text-primary)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    createEventMutation.isPending ||
                    selectedExamIds.length === 0
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
                >
                  {createEventMutation.isPending && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Simpan Event Draft
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Create Room */}
      {showRoomModal && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)] p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                Tambah Ruang Ujian
              </h2>
              <button
                type="button"
                aria-label="Tutup modal ruang"
                onClick={() => setShowRoomModal(false)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                createRoomMutation.mutate();
              }}
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="rm-code"
                    className="block text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Kode Ruang
                  </label>
                  <input
                    id="rm-code"
                    type="text"
                    required
                    value={roomCode}
                    onChange={(e) => setRoomCode(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="rm-cap"
                    className="block text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    Kapasitas
                  </label>
                  <input
                    id="rm-cap"
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={roomCapacity}
                    onChange={(e) => setRoomCapacity(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="rm-name"
                  className="block text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Nama Ruang
                </label>
                <input
                  id="rm-name"
                  type="text"
                  required
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label
                  htmlFor="rm-loc"
                  className="block text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Lokasi / Gedung (Opsional)
                </label>
                <input
                  id="rm-loc"
                  type="text"
                  value={roomLocation}
                  onChange={(e) => setRoomLocation(e.target.value)}
                  placeholder="Contoh: Lantai 2 Lab Komputer"
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <span className="block text-xs font-semibold text-[var(--text-secondary)]">
                  Guru Pengawas Awal (Opsional)
                </span>
                <div className="mt-1 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-[var(--border-default)] p-2">
                  {(teachersQuery.data ?? []).map((t) => {
                    const checked = roomProctorIds.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() =>
                          setRoomProctorIds((prev) =>
                            checked
                              ? prev.filter((id) => id !== t.id)
                              : [...prev, t.id],
                          )
                        }
                        className={cn(
                          "rounded-md border px-2 py-1 text-[11px] font-medium",
                          checked
                            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "border-[var(--border-default)] text-[var(--text-secondary)]",
                        )}
                      >
                        {t.fullName}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowRoomModal(false)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-xs font-medium"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={createRoomMutation.isPending}
                  className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-foreground)]"
                >
                  Simpan Ruang
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Room Roster (Students & Proctors) */}
      {rosterRoom && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                  Atur Peserta &amp; Pengawas — {rosterRoom.code}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Terpilih: {rosterStudentIds.length} / {rosterRoom.capacity}{" "}
                  kursi • {rosterProctorIds.length} pengawas
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup pengaturan roster"
                onClick={() => setRosterRoom(null)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <span className="block text-xs font-semibold text-[var(--text-primary)]">
                  Guru Pengawas Ruang
                </span>
                <div className="mt-1.5 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-[var(--border-default)] p-2.5">
                  {(teachersQuery.data ?? []).map((t) => {
                    const checked = rosterProctorIds.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() =>
                          setRosterProctorIds((prev) =>
                            checked
                              ? prev.filter((id) => id !== t.id)
                              : [...prev, t.id],
                          )
                        }
                        className={cn(
                          "rounded-md border px-2.5 py-1 text-xs font-medium",
                          checked
                            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "border-[var(--border-default)] text-[var(--text-secondary)]",
                        )}
                      >
                        {t.fullName}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="block text-xs font-semibold text-[var(--text-primary)]">
                  Peserta Eligible ({eligibleStudents.length} siswa dari kelas
                  terkait ujian)
                </span>
                <div className="mt-1.5 grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto rounded-lg border border-[var(--border-default)] p-2.5 sm:grid-cols-2">
                  {eligibleStudents.map((s) => {
                    const checked = rosterStudentIds.includes(s.id);
                    const otherRoom = studentOtherRoomMap.get(s.id);
                    const clsName =
                      s.enrollments?.find((e) => e.isActive)?.classRoom?.name ??
                      "-";
                    const disabled =
                      Boolean(otherRoom) ||
                      (!checked &&
                        rosterStudentIds.length >= rosterRoom.capacity);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        disabled={disabled}
                        onClick={() =>
                          setRosterStudentIds((prev) =>
                            checked
                              ? prev.filter((id) => id !== s.id)
                              : [...prev, s.id],
                          )
                        }
                        className={cn(
                          "flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-xs transition",
                          checked
                            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "border-[var(--border-default)] text-[var(--text-primary)]",
                          disabled && "cursor-not-allowed opacity-45",
                        )}
                      >
                        <span className="truncate font-medium">
                          {s.fullName} ({clsName})
                        </span>
                        {otherRoom && (
                          <span className="ml-1 shrink-0 text-[10px] text-amber-600">
                            di {otherRoom}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRosterRoom(null)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-xs font-medium"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={saveRosterMutation.isPending}
                  onClick={() => saveRosterMutation.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
                >
                  {saveRosterMutation.isPending && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Simpan Penempatan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
