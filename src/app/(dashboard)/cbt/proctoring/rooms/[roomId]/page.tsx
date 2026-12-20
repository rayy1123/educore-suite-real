"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  ConnectionState as LiveKitConnectionState,
  RemoteParticipant,
  RemoteTrack,
  RemoteTrackPublication,
  Room,
  VideoQuality as LiveKitVideoQuality,
} from "livekit-client";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Flag,
  Loader2,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  Monitor,
  MonitorOff,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { ScreenShareTileVideo } from "@/components/cbt/ScreenShareTileVideo";
import {
  CardSkeleton,
  EmptyState,
  ErrorBanner,
  toast,
} from "@/components/ui/states";
import { cn } from "@/lib/utils";

type DisplayStatus =
  | "NOT_STARTED"
  | "IN_PROGRESS"
  | "DISCONNECTED"
  | "SUBMITTED"
  | "FLAGGED"
  | "EXPIRED";

type ScreenShareStatus =
  | "NOT_SHARING"
  | "SHARING"
  | "DECLINED"
  | "UNSUPPORTED"
  | "STOPPED";

type FilterStatus = "ALL" | DisplayStatus | "OFFLINE" | "NOT_SHARING";

interface MonitoringParticipant {
  studentId: string;
  seatNumber: number;
  participantNumber: string;
  nis: string;
  fullName: string;
  className: string;
  attemptId: string | null;
  examId: string | null;
  examTitle: string;
  totalQuestions: number;
  startedAt: string | null;
  expiresAt: string | null;
  submittedAt: string | null;
  remainingSeconds: number | null;
  workStatus: "NOT_STARTED" | "IN_PROGRESS" | "SUBMITTED" | "EXPIRED";
  connectionStatus: "OFFLINE" | "ONLINE" | "DISCONNECTED";
  displayStatus: DisplayStatus;
  flaggedForReview: boolean;
  flagReason: string | null;
  flaggedAt: string | null;
  flaggedByTeacherName: string | null;
  lastHeartbeatAt: string | null;
  lastActivityAt: string | null;
  screenShareStatus?: ScreenShareStatus;
  screenShareConsentAt?: string | null;
  screenShareUpdatedAt?: string | null;
  tabSwitchCount: number;
  fullscreenExitCount: number;
}

interface MonitoringSnapshot {
  serverNow: string;
  heartbeatTimeoutSeconds: number;
  room: {
    id: string;
    code: string;
    name: string;
    location: string | null;
    capacity: number;
    proctors: Array<{
      teacherId: string;
      isLeadProctor: boolean;
      fullName: string;
      nip: string;
    }>;
  };
  event: {
    id: string;
    title: string;
    status: "DRAFT" | "PUBLISHED" | "ONGOING" | "CLOSED" | "CANCELLED";
    startsAt: string;
    endsAt: string;
    exams: Array<{
      id: string;
      title: string;
      durationMinutes: number;
      subjectCode: string;
      subjectName: string;
    }>;
  };
  summary: {
    totalParticipants: number;
    notStarted: number;
    inProgress: number;
    online: number;
    offline?: number;
    disconnected: number;
    submitted: number;
    flagged: number;
    expired: number;
    sharing?: number;
    notSharing?: number;
  };
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  participants: MonitoringParticipant[];
}

interface ParticipantDetailPayload {
  serverNow: string;
  room: {
    id: string;
    code: string;
    name: string;
    eventId: string;
    eventTitle: string;
    eventStatus: string;
  };
  participant: MonitoringParticipant & {
    answeredCount: number;
  };
  logs: Array<{
    id: string;
    eventType: string;
    severity: string;
    detail: string | null;
    metadata: Record<string, unknown>;
    createdAt: string;
    actorName: string;
    actorRole: string;
  }>;
}

const DISPLAY_STATUS_META: Record<
  DisplayStatus,
  { label: string; cardCls: string; badgeCls: string }
> = {
  NOT_STARTED: {
    label: "Belum Mulai",
    cardCls: "border-slate-300/70 dark:border-slate-700 bg-[var(--bg-surface)]",
    badgeCls: "bg-slate-500/15 text-slate-700 dark:text-slate-300",
  },
  IN_PROGRESS: {
    label: "Mengerjakan",
    cardCls: "border-sky-500/40 bg-sky-500/[0.04]",
    badgeCls: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  },
  DISCONNECTED: {
    label: "Terputus",
    cardCls: "border-amber-500/60 bg-amber-500/[0.06]",
    badgeCls: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  },
  SUBMITTED: {
    label: "Dikumpulkan",
    cardCls: "border-emerald-500/50 bg-emerald-500/[0.05]",
    badgeCls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  },
  FLAGGED: {
    label: "Perlu Diperiksa",
    cardCls: "border-rose-500/70 bg-rose-500/[0.06]",
    badgeCls: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  },
  EXPIRED: {
    label: "Waktu Habis",
    cardCls: "border-orange-500/40 bg-orange-500/[0.04]",
    badgeCls: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  },
};

const WORK_STATUS_LABEL: Record<MonitoringParticipant["workStatus"], string> = {
  NOT_STARTED: "Belum Memulai Ujian",
  IN_PROGRESS: "Sedang Mengerjakan",
  SUBMITTED: "Sudah Mengumpulkan",
  EXPIRED: "Waktu Ujian Habis",
};

const CONN_STATUS_LABEL: Record<MonitoringParticipant["connectionStatus"], string> =
  {
    ONLINE: "Terhubung (Online)",
    DISCONNECTED: "Koneksi Terputus",
    OFFLINE: "Tidak Aktif / Selesai",
  };

const SHARE_STATUS_LABEL: Record<ScreenShareStatus, string> = {
  SHARING: "Berbagi Layar Aktif",
  NOT_SHARING: "Belum Berbagi Layar",
  DECLINED: "Izin Ditolak",
  UNSUPPORTED: "Tidak Didukung",
  STOPPED: "Berbagi Layar Dihentikan",
};

interface SubscribedScreenTrack {
  track: RemoteTrack;
  publication: RemoteTrackPublication;
}

function getScreenPlaceholderText(p: MonitoringParticipant): string {
  const share = p.screenShareStatus ?? "NOT_SHARING";
  if (p.connectionStatus === "DISCONNECTED") return "Koneksi terputus";
  if (share === "DECLINED") return "Izin berbagi layar ditolak";
  if (share === "UNSUPPORTED") return "Perangkat tidak mendukung";
  if (share === "STOPPED") return "Berbagi layar dihentikan";
  return "Menunggu izin berbagi layar";
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(json?.error?.message ?? "Gagal memuat data monitoring");
  }
  return json.data as T;
}

function formatTimeShort(iso?: string | null): string {
  if (!iso) return "-";
  return new Date(iso).toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatRelativeSeconds(iso: string | null, serverNowIso: string): string {
  if (!iso) return "Belum ada aktivitas";
  const diffSec = Math.max(
    0,
    Math.floor((Date.parse(serverNowIso) - Date.parse(iso)) / 1000),
  );
  if (diffSec < 10) return "Baru saja";
  if (diffSec < 60) return `${diffSec} dtk lalu`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} mnt lalu`;
  return formatTimeShort(iso);
}

function formatRemaining(seconds: number | null): string {
  if (seconds === null) return "-";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function ProctorRoomMonitoringPage() {
  const params = useParams<{ roomId: string }>();
  const roomId = params?.roomId ?? "";
  const queryClient = useQueryClient();
  const { data: meRes, isLoading: meLoading } = useWorkspaceSession();
  const user = meRes?.data?.user;

  const [statusFilter, setStatusFilter] = useState<FilterStatus>("ALL");
  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);
  const [projectorMode, setProjectorMode] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(
    null,
  );
  const [noteText, setNoteText] = useState("");
  const [flagReasonText, setFlagReasonText] = useState("");
  const [isTabVisible, setIsTabVisible] = useState(true);
  const [isOnline, setIsOnline] = useState(true);
  const [focusStudentId, setFocusStudentId] = useState<string | null>(null);
  const [mediaMode, setMediaMode] = useState<
    | "IDLE"
    | "STATUS_ONLY"
    | "ERROR"
    | "CONNECTING"
    | "CONNECTED"
    | "RECONNECTING"
    | "NO_PROCTOR_ASSIGNMENT"
  >("IDLE");
  const [tracksByStudentId, setTracksByStudentId] = useState<
    Record<string, SubscribedScreenTrack>
  >({});
  const lkRoomRef = useRef<Room | null>(null);
  const videoQualityEnumRef = useRef<{
    HIGH: LiveKitVideoQuality;
    LOW: LiveKitVideoQuality;
  } | null>(null);

  useEffect(() => {
    const syncVisibility = () => {
      setIsTabVisible(document.visibilityState === "visible");
    };
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    syncVisibility();
    setIsOnline(navigator.onLine);

    document.addEventListener("visibilitychange", syncVisibility);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      document.removeEventListener("visibilitychange", syncVisibility);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const canRoleMonitor =
    user?.roleCode === "ADMIN" ||
    user?.roleCode === "WAKIL_KEPALA_SEKOLAH" ||
    user?.roleCode === "GURU";

  const snapshotQuery = useQuery({
    queryKey: [
      "proctor-room-monitoring",
      roomId,
      page,
      statusFilter,
      searchInput.trim(),
    ],
    queryFn: () => {
      const sp = new URLSearchParams({
        page: String(page),
        limit: "36",
        status: statusFilter,
      });
      if (searchInput.trim()) {
        sp.set("search", searchInput.trim());
      }
      return apiJson<MonitoringSnapshot>(
        `/api/v1/cbt/proctoring/rooms/${roomId}/monitoring?${sp.toString()}`,
      );
    },
    enabled: Boolean(roomId) && !meLoading && canRoleMonitor,
    refetchInterval: (query) => {
      const evStatus = query.state.data?.event?.status;
      if (
        isTabVisible &&
        isOnline &&
        (evStatus === "PUBLISHED" || evStatus === "ONGOING")
      ) {
        return 5000;
      }
      return false;
    },
    refetchIntervalInBackground: false,
  });

  const detailQuery = useQuery({
    queryKey: ["proctor-participant-detail", roomId, selectedStudentId],
    queryFn: () =>
      apiJson<ParticipantDetailPayload>(
        `/api/v1/cbt/proctoring/rooms/${roomId}/participants/${selectedStudentId}`,
      ),
    enabled: Boolean(roomId) && Boolean(selectedStudentId) && canRoleMonitor,
    refetchInterval:
      isTabVisible &&
      isOnline &&
      Boolean(selectedStudentId) &&
      (snapshotQuery.data?.event.status === "PUBLISHED" ||
        snapshotQuery.data?.event.status === "ONGOING")
        ? 5000
        : false,
    refetchIntervalInBackground: false,
  });

  const invalidateMonitoring = () => {
    void queryClient.invalidateQueries({
      queryKey: ["proctor-room-monitoring", roomId],
    });
    if (selectedStudentId) {
      void queryClient.invalidateQueries({
        queryKey: ["proctor-participant-detail", roomId, selectedStudentId],
      });
    }
  };

  const addNoteMutation = useMutation({
    mutationFn: () =>
      apiJson<ParticipantDetailPayload>(
        `/api/v1/cbt/proctoring/rooms/${roomId}/participants/${selectedStudentId}/notes`,
        {
          method: "POST",
          body: JSON.stringify({ note: noteText.trim() }),
        },
      ),
    onSuccess: () => {
      toast.success("Catatan pengawas berhasil disimpan");
      setNoteText("");
      invalidateMonitoring();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const flagMutation = useMutation({
    mutationFn: (payload: { flagged: boolean; reason?: string }) =>
      apiJson<ParticipantDetailPayload>(
        `/api/v1/cbt/proctoring/rooms/${roomId}/participants/${selectedStudentId}/flag`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    onSuccess: (_data, vars) => {
      toast.success(
        vars.flagged
          ? "Peserta ditandai untuk diperiksa"
          : "Penandaan tinjauan peserta dicabut",
      );
      if (!vars.flagged) setFlagReasonText("");
      invalidateMonitoring();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const snapshot = snapshotQuery.data;
  const pollingActive =
    isTabVisible &&
    isOnline &&
    (snapshot?.event.status === "PUBLISHED" ||
      snapshot?.event.status === "ONGOING");

  const currentTeacherId = user?.teacherStaff?.id ?? null;
  const isAssignedProctor = Boolean(
    currentTeacherId &&
      snapshot?.room.proctors.some((p) => p.teacherId === currentTeacherId),
  );

  const reportProctorStreamEvent = useCallback(
    async (
      event: "PROCTOR_OPENED_STREAM" | "PROCTOR_CLOSED_STREAM",
      studentId: string,
    ) => {
      try {
        await fetch(`/api/v1/cbt/proctoring/rooms/${roomId}/media-events`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ event, studentId }),
        });
      } catch {
        // Non-blocking audit telemetry
      }
    },
    [roomId],
  );

  const openFocusMode = useCallback(
    (studentId: string) => {
      setFocusStudentId(studentId);
      if (isAssignedProctor) {
        void reportProctorStreamEvent("PROCTOR_OPENED_STREAM", studentId);
      }
    },
    [isAssignedProctor, reportProctorStreamEvent],
  );

  const closeFocusMode = useCallback(() => {
    if (focusStudentId && isAssignedProctor) {
      void reportProctorStreamEvent("PROCTOR_CLOSED_STREAM", focusStudentId);
    }
    setFocusStudentId(null);
  }, [focusStudentId, isAssignedProctor, reportProctorStreamEvent]);

  // Connect LiveKit subscriber room only when authorized proctor & active event
  useEffect(() => {
    if (!snapshot || !roomId) return;
    const isEventActive =
      snapshot.event.status === "ONGOING" ||
      snapshot.event.status === "PUBLISHED";
    if (!isEventActive) {
      setMediaMode("IDLE");
      setTracksByStudentId({});
      if (lkRoomRef.current) {
        void lkRoomRef.current.disconnect();
        lkRoomRef.current = null;
      }
      return;
    }

    if (!isAssignedProctor) {
      setMediaMode("NO_PROCTOR_ASSIGNMENT");
      return;
    }

    let cancelled = false;

    async function connectLiveKitSubscriber() {
      try {
        setMediaMode("CONNECTING");
        const tokenRes = await fetch(
          `/api/v1/cbt/proctoring/rooms/${roomId}/media-token`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          },
        );
        const tokenJson = await tokenRes.json();
        if (cancelled) return;

        if (!tokenRes.ok || !tokenJson.success) {
          setMediaMode("STATUS_ONLY");
          return;
        }

        const payload = tokenJson.data as {
          configured: boolean;
          url: string | null;
          token: string | null;
        };

        if (!payload.configured || !payload.url || !payload.token) {
          setMediaMode("STATUS_ONLY");
          return;
        }

        const { ConnectionState, Room, RoomEvent, Track, VideoQuality } =
          await import("livekit-client");
        if (cancelled) return;
        videoQualityEnumRef.current = VideoQuality;

        const lkRoom = new Room({
          adaptiveStream: true,
          dynacast: true,
        });
        lkRoomRef.current = lkRoom;

        const parseStudentId = (participant: RemoteParticipant): string | null => {
          if (!participant.identity.startsWith("student:")) return null;
          return participant.identity.slice("student:".length);
        };

        lkRoom.on(
          RoomEvent.ConnectionStateChanged,
          (state: LiveKitConnectionState) => {
            if (cancelled) return;
            if (state === ConnectionState.Connected) setMediaMode("CONNECTED");
            else if (
              state === ConnectionState.Reconnecting ||
              state === ConnectionState.SignalReconnecting
            ) {
              setMediaMode("RECONNECTING");
            } else if (state === ConnectionState.Connecting) {
              setMediaMode("CONNECTING");
            } else {
              setMediaMode("IDLE");
            }
          },
        );

        lkRoom.on(
          RoomEvent.TrackSubscribed,
          (
            track: RemoteTrack,
            publication: RemoteTrackPublication,
            participant: RemoteParticipant,
          ) => {
            if (
              cancelled ||
              track.kind !== Track.Kind.Video ||
              publication.source !== Track.Source.ScreenShare
            ) {
              return;
            }
            const sid = parseStudentId(participant);
            if (!sid) return;
            // Grid uses LOW quality by default; focused student gets HIGH
            publication.setVideoQuality(VideoQuality.LOW);
            setTracksByStudentId((prev) => ({
              ...prev,
              [sid]: { track, publication },
            }));
          },
        );

        lkRoom.on(
          RoomEvent.TrackUnsubscribed,
          (
            _track: RemoteTrack,
            publication: RemoteTrackPublication,
            participant: RemoteParticipant,
          ) => {
            if (publication.source !== Track.Source.ScreenShare) return;
            const sid = parseStudentId(participant);
            if (!sid) return;
            setTracksByStudentId((prev) => {
              const next = { ...prev };
              delete next[sid];
              return next;
            });
          },
        );

        lkRoom.on(
          RoomEvent.ParticipantDisconnected,
          (participant: RemoteParticipant) => {
            const sid = parseStudentId(participant);
            if (!sid) return;
            setTracksByStudentId((prev) => {
              const next = { ...prev };
              delete next[sid];
              return next;
            });
          },
        );

        await lkRoom.connect(payload.url, payload.token);
        if (!cancelled) {
          setMediaMode("CONNECTED");
        }
      } catch {
        if (!cancelled) {
          setMediaMode("ERROR");
        }
      }
    }

    void connectLiveKitSubscriber();

    return () => {
      cancelled = true;
      setTracksByStudentId({});
      if (lkRoomRef.current) {
        void lkRoomRef.current.disconnect();
        lkRoomRef.current = null;
      }
    };
  }, [snapshot?.event.id, snapshot?.event.status, isAssignedProctor, roomId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Adaptive quality switch: raise quality for focused student, keep grid tiles LOW
  useEffect(() => {
    const vq = videoQualityEnumRef.current;
    if (!vq) return;
    for (const [sid, entry] of Object.entries(tracksByStudentId)) {
      try {
        entry.publication.setVideoQuality(
          focusStudentId === sid ? vq.HIGH : vq.LOW,
        );
      } catch {
        // ignore track quality errors on transient disconnect
      }
    }
  }, [focusStudentId, tracksByStudentId]);

  const statusChips: Array<{
    key: FilterStatus;
    label: string;
    count: number;
  }> = snapshot
    ? [
        {
          key: "ALL",
          label: "Semua",
          count: snapshot.summary.totalParticipants,
        },
        {
          key: "NOT_STARTED",
          label: "Belum Mulai",
          count: snapshot.summary.notStarted,
        },
        {
          key: "IN_PROGRESS",
          label: "Mengerjakan",
          count: snapshot.summary.inProgress,
        },
        {
          key: "DISCONNECTED",
          label: "Terputus",
          count: snapshot.summary.disconnected,
        },
        {
          key: "OFFLINE",
          label: "Offline",
          count:
            snapshot.summary.offline ??
            Math.max(0, snapshot.summary.totalParticipants - snapshot.summary.online),
        },
        {
          key: "NOT_SHARING",
          label: "Tidak Berbagi Layar",
          count:
            snapshot.summary.notSharing ??
            Math.max(
              0,
              snapshot.summary.totalParticipants - (snapshot.summary.sharing ?? 0),
            ),
        },
        {
          key: "SUBMITTED",
          label: "Dikumpulkan",
          count: snapshot.summary.submitted,
        },
        {
          key: "FLAGGED",
          label: "Perlu Diperiksa",
          count: snapshot.summary.flagged,
        },
        {
          key: "EXPIRED",
          label: "Waktu Habis",
          count: snapshot.summary.expired,
        },
      ]
    : [];

  return (
    <AppShell
      breadcrumbs={[
        { label: "Akademik & Kesiswaan" },
        { label: "CBT / Ujian", href: "/cbt" },
        { label: "Ruang & Pengawas", href: "/cbt/proctoring" },
        {
          label: snapshot
            ? `${snapshot.room.code} — ${snapshot.room.name}`
            : "Monitoring Ruang",
        },
      ]}
    >
      <div
        className={cn(
          "space-y-5",
          projectorMode &&
            "fixed inset-0 z-50 overflow-y-auto educore-canvas-bg p-6 text-[15px] md:p-8",
        )}
      >
        {/* Top Bar */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/cbt/proctoring"
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Kembali ke Ruang &amp; Pengawas
              </Link>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                <ShieldCheck className="h-3 w-3" />
                Grid Pengawasan 6 × 6
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                  pollingActive
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : "bg-slate-500/15 text-slate-600 dark:text-slate-300",
                )}
              >
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    pollingActive
                      ? "animate-pulse bg-emerald-500"
                      : "bg-slate-400",
                  )}
                />
                {pollingActive
                  ? "Live Polling 5 dtk"
                  : !isTabVisible
                    ? "Dijeda (tab tidak aktif)"
                    : !isOnline
                      ? "Offline"
                      : "Sesi Tidak Aktif"}
              </span>
            </div>

            <h1 className="mt-2 font-display text-2xl font-bold text-[var(--text-primary)]">
              {snapshot
                ? `${snapshot.room.code} — ${snapshot.room.name}`
                : "Monitoring Ruang Ujian"}
            </h1>
            {snapshot && (
              <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
                {snapshot.event.title} • Kapasitas {snapshot.summary.totalParticipants}
                /{snapshot.room.capacity} siswa • Pengawas:{" "}
                {snapshot.room.proctors.map((p) => p.fullName).join(", ") || "-"}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setProjectorMode((v) => !v)}
              className={cn(
                "inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition",
                projectorMode
                  ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                  : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]",
              )}
            >
              <Monitor className="h-3.5 w-3.5" />
              {projectorMode ? "Mode Proyektor: Aktif" : "Mode Proyektor"}
            </button>
            <button
              type="button"
              onClick={() => void snapshotQuery.refetch()}
              disabled={snapshotQuery.isFetching}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            >
              <RefreshCw
                className={cn(
                  "h-3.5 w-3.5",
                  snapshotQuery.isFetching && "animate-spin",
                )}
              />
              Segarkan
            </button>
          </div>
        </div>

        {/* Access / Load Error Guard */}
        {!meLoading && !canRoleMonitor ? (
          <ErrorBanner
            title="Akses Terbatas"
            message="Halaman monitoring ruang hanya dapat diakses oleh Guru Pengawas yang ditugaskan, Wakil Kepala Sekolah, dan Admin."
          />
        ) : snapshotQuery.isError ? (
          <ErrorBanner
            title="Gagal Memuat Ruang Monitoring"
            message={
              snapshotQuery.error instanceof Error
                ? snapshotQuery.error.message
                : "Anda tidak memiliki izin mengakses ruang ujian ini."
            }
          />
        ) : null}

        {snapshot && (
          <>
            {/* Notice clarifying fair proctoring policy & LiveKit media status */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs text-[var(--text-secondary)]">
              <span>
                  {mediaMode === "CONNECTED"
                  ? "LiveKit SFU terhubung (Adaptive Stream: pratinjau grid resolusi rendah, mode fokus resolusi tinggi)."
                  : mediaMode === "CONNECTING"
                    ? "Menghubungkan ke LiveKit SFU..."
                    : mediaMode === "RECONNECTING"
                      ? "Menyambungkan ulang ke LiveKit SFU..."
                      : mediaMode === "NO_PROCTOR_ASSIGNMENT"
                        ? "Mode manajemen: tampilan video layar peserta hanya dibuka untuk guru pengawas yang ditugaskan."
                        : mediaMode === "STATUS_ONLY"
                          ? "LiveKit SFU belum dikonfigurasi — grid berjalan dalam mode status & telemetri."
                          : mediaMode === "ERROR"
                            ? "Koneksi ke LiveKit SFU gagal — grid tetap berjalan dalam mode status & telemetri."
                            : "Status koneksi dipisahkan dari status pengerjaan. Koneksi terputus tidak otomatis dianggap pelanggaran."}
              </span>
              <span className="font-mono text-[11px]">
                Waktu Server: {formatTimeShort(snapshot.serverNow)} • Batas Heartbeat:{" "}
                {snapshot.heartbeatTimeoutSeconds} dtk
              </span>
            </div>

            {/* Filters + Search */}
            <div className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter status peserta">
                  {statusChips.map((chip) => {
                    const active = statusFilter === chip.key;
                    return (
                      <button
                        key={chip.key}
                        type="button"
                        onClick={() => {
                          setStatusFilter(chip.key);
                          setPage(1);
                        }}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition",
                          active
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-foreground)]"
                            : "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                        )}
                      >
                        <span>{chip.label}</span>
                        <span className="font-mono text-[11px] opacity-85">
                          ({chip.count})
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="relative w-full sm:w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
                  <input
                    type="search"
                    aria-label="Cari peserta ruang ujian"
                    value={searchInput}
                    onChange={(e) => {
                      setSearchInput(e.target.value);
                      setPage(1);
                    }}
                    placeholder="Cari nama siswa, NIS, no. peserta..."
                    className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* 6 x 6 Grid (max 36 tiles/page) */}
            {snapshotQuery.isLoading ? (
              <CardSkeleton />
            ) : snapshot.participants.length === 0 ? (
              <EmptyState
                icon={<ShieldAlert className="h-7 w-7" />}
                title="Tidak Ada Peserta Cocok"
                description="Tidak ada peserta pada ruang ini yang sesuai dengan filter atau pencarian saat ini."
              />
            ) : (
              <div
                data-testid="proctoring-grid-6x6"
                className={cn(
                  "grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6",
                  projectorMode && "grid-cols-3 gap-4 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-6",
                )}
              >
                {snapshot.participants.map((p) => {
                  const meta = DISPLAY_STATUS_META[p.displayStatus];
                  return (
                    <button
                      key={p.studentId}
                      type="button"
                      onClick={() => {
                        setSelectedStudentId(p.studentId);
                        setNoteText("");
                        setFlagReasonText(p.flagReason ?? "");
                      }}
                      className={cn(
                        "group flex flex-col justify-between rounded-xl border p-3 text-left transition hover:-translate-y-0.5 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-[var(--accent)]",
                        meta.cardCls,
                        projectorMode && "p-4 border-2",
                      )}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={cn(
                              "font-mono font-bold text-[var(--text-primary)]",
                              projectorMode ? "text-base" : "text-xs",
                            )}
                          >
                            #{p.participantNumber}
                          </span>
                          <div className="flex items-center gap-1">
                            {p.flaggedForReview && (
                              <span
                                title="Ditandai untuk tinjauan"
                                className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400"
                              >
                                <Flag className="h-3 w-3" />
                              </span>
                            )}
                            {p.connectionStatus === "ONLINE" ? (
                              <Wifi
                                aria-label="Koneksi online"
                                className="h-3.5 w-3.5 text-emerald-500"
                              />
                            ) : p.connectionStatus === "DISCONNECTED" ? (
                              <WifiOff
                                aria-label="Koneksi terputus"
                                className="h-3.5 w-3.5 text-amber-500"
                              />
                            ) : null}
                          </div>
                        </div>

                        <p
                          className={cn(
                            "mt-1.5 line-clamp-2 font-semibold text-[var(--text-primary)]",
                            projectorMode ? "text-base" : "text-xs",
                          )}
                        >
                          {p.fullName}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                          {p.className} • {p.nis}
                        </p>
                      </div>

                      <div className="mt-2 aspect-video w-full overflow-hidden rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/70">
                        {tracksByStudentId[p.studentId] ? (
                          <ScreenShareTileVideo
                            track={tracksByStudentId[p.studentId]!.track}
                            label={`Layar ${p.fullName}`}
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center px-2 text-center text-[10px] text-[var(--text-secondary)]">
                            {p.screenShareStatus === "SHARING" ? (
                              <span>Berbagi layar aktif</span>
                            ) : (
                              <span>{getScreenPlaceholderText(p)}</span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="mt-2.5 space-y-1.5">
                        <span
                          className={cn(
                            "inline-block w-full truncate rounded-md px-2 py-0.5 text-center font-semibold",
                            projectorMode ? "text-xs py-1" : "text-[11px]",
                            meta.badgeCls,
                          )}
                        >
                          {meta.label}
                        </span>

                        <div className="flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
                          <span className="truncate">
                            {formatRelativeSeconds(
                              p.lastActivityAt,
                              snapshot.serverNow,
                            )}
                          </span>
                          {(p.tabSwitchCount > 0 || p.fullscreenExitCount > 0) && (
                            <span
                              title="Pindah tab / keluar layar penuh"
                              className="font-mono font-semibold text-amber-600 dark:text-amber-400"
                            >
                              {p.tabSwitchCount}T/{p.fullscreenExitCount}F
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Pagination when >36 students */}
            {snapshot.pagination.totalPages > 1 && (
              <div className="flex items-center justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs">
                <span className="text-[var(--text-secondary)]">
                  Menampilkan halaman {snapshot.pagination.page} dari{" "}
                  {snapshot.pagination.totalPages} ({snapshot.pagination.total}{" "}
                  peserta)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-[var(--border-default)] px-3 py-1 font-medium disabled:opacity-40"
                  >
                    Sebelumnya
                  </button>
                  <button
                    type="button"
                    disabled={page >= snapshot.pagination.totalPages}
                    onClick={() =>
                      setPage((p) =>
                        Math.min(snapshot.pagination.totalPages, p + 1),
                      )
                    }
                    className="rounded-lg border border-[var(--border-default)] px-3 py-1 font-medium disabled:opacity-40"
                  >
                    Berikutnya
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Participant Detail Drawer / Modal */}
      {selectedStudentId && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50"
          role="dialog"
          aria-modal="true"
          aria-label="Detail Peserta Ujian"
        >
          <div className="h-full w-full max-w-xl overflow-y-auto border-l border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-2xl">
            <div className="flex items-start justify-between border-b border-[var(--border-default)] pb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--accent)]">
                  Detail Pengawasan Peserta
                </p>
                <h2 className="mt-0.5 font-display text-xl font-bold text-[var(--text-primary)]">
                  {detailQuery.data?.participant.fullName ?? "Memuat..."}
                </h2>
                {detailQuery.data && (
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                    Kursi #{detailQuery.data.participant.participantNumber} •
                    NIS {detailQuery.data.participant.nis} •{" "}
                    {detailQuery.data.participant.className}
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="Tutup detail peserta"
                onClick={() => setSelectedStudentId(null)}
                className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {detailQuery.isLoading ? (
              <div className="mt-6">
                <CardSkeleton />
              </div>
            ) : detailQuery.isError ? (
              <div className="mt-4">
                <ErrorBanner
                  title="Gagal Memuat Detail"
                  message={
                    detailQuery.error instanceof Error
                      ? detailQuery.error.message
                      : "Terjadi kesalahan"
                  }
                />
              </div>
            ) : detailQuery.data ? (
              <div className="mt-5 space-y-5">
                {/* Screen Share Preview + Focus Mode trigger */}
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      Status Berbagi Layar:{" "}
                      <span className="text-[var(--accent)]">
                        {
                          SHARE_STATUS_LABEL[
                            detailQuery.data.participant.screenShareStatus ??
                              "NOT_SHARING"
                          ]
                        }
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        openFocusMode(detailQuery.data.participant.studentId)
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)]"
                    >
                      <Maximize2 className="h-3 w-3" />
                      Perbesar Layar (Mode Fokus)
                    </button>
                  </div>
                  <div className="aspect-video w-full overflow-hidden rounded-lg border border-[var(--border-default)] bg-slate-950/90">
                    {tracksByStudentId[
                      detailQuery.data.participant.studentId
                    ] ? (
                      <ScreenShareTileVideo
                        track={
                          tracksByStudentId[
                            detailQuery.data.participant.studentId
                          ]!.track
                        }
                        label={`Layar ${detailQuery.data.participant.fullName}`}
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-xs text-slate-300">
                        <MonitorOff className="h-5 w-5 opacity-70" />
                        <span>
                          {getScreenPlaceholderText(
                            detailQuery.data.participant,
                          )}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Identity & Session Telemetry */}
                <div className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-4 text-xs">
                  <div>
                    <span className="text-[var(--text-secondary)]">
                      Nama Ujian
                    </span>
                    <p className="mt-0.5 font-semibold text-[var(--text-primary)]">
                      {detailQuery.data.participant.examTitle}
                    </p>
                  </div>
                  <div>
                    <span className="text-[var(--text-secondary)]">
                      Progres Soal
                    </span>
                    <p className="mt-0.5 font-mono font-semibold text-[var(--text-primary)]">
                      {detailQuery.data.participant.answeredCount} /{" "}
                      {detailQuery.data.participant.totalQuestions} terjawab
                    </p>
                  </div>
                  <div>
                    <span className="text-[var(--text-secondary)]">
                      Status Pengerjaan
                    </span>
                    <p className="mt-0.5 font-semibold text-[var(--text-primary)]">
                      {
                        WORK_STATUS_LABEL[
                          detailQuery.data.participant.workStatus
                        ]
                      }
                    </p>
                  </div>
                  <div>
                    <span className="text-[var(--text-secondary)]">
                      Status Koneksi
                    </span>
                    <p className="mt-0.5 font-semibold text-[var(--text-primary)]">
                      {
                        CONN_STATUS_LABEL[
                          detailQuery.data.participant.connectionStatus
                        ]
                      }
                    </p>
                  </div>
                  <div>
                    <span className="text-[var(--text-secondary)]">
                      Waktu Mulai / Kumpul
                    </span>
                    <p className="mt-0.5 font-mono text-[var(--text-primary)]">
                      {formatTimeShort(detailQuery.data.participant.startedAt)} /{" "}
                      {formatTimeShort(detailQuery.data.participant.submittedAt)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[var(--text-secondary)]">
                      Sisa Waktu / Heartbeat
                    </span>
                    <p className="mt-0.5 font-mono text-[var(--text-primary)]">
                      {formatRemaining(
                        detailQuery.data.participant.remainingSeconds,
                      )}{" "}
                      •{" "}
                      {formatTimeShort(
                        detailQuery.data.participant.lastHeartbeatAt,
                      )}
                    </p>
                  </div>
                  <div>
                    <span className="text-[var(--text-secondary)]">
                      Perpindahan Tab
                    </span>
                    <p className="mt-0.5 font-mono font-bold text-amber-600 dark:text-amber-400">
                      {detailQuery.data.participant.tabSwitchCount} kali
                    </p>
                  </div>
                  <div>
                    <span className="text-[var(--text-secondary)]">
                      Keluar Layar Penuh
                    </span>
                    <p className="mt-0.5 font-mono font-bold text-amber-600 dark:text-amber-400">
                      {detailQuery.data.participant.fullscreenExitCount} kali
                    </p>
                  </div>
                </div>

                {/* Flag Management */}
                <div className="rounded-xl border border-[var(--border-default)] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-1.5 text-sm font-bold text-[var(--text-primary)]">
                      <Flag className="h-4 w-4 text-rose-500" />
                      Tandai Aktivitas untuk Diperiksa
                    </h3>
                    {detailQuery.data.participant.flaggedForReview && (
                      <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                        Sedang Ditandai
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                    Penandaan hanya menandai perlunya verifikasi pengawas/pimpinan sekolah dan bukan keputusan kecurangan otomatis.
                  </p>

                  {detailQuery.data.participant.flaggedForReview && (
                    <div className="mt-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs">
                      <p className="font-semibold text-rose-700 dark:text-rose-300">
                        Alasan: {detailQuery.data.participant.flagReason ?? "-"}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                        Oleh:{" "}
                        {detailQuery.data.participant.flaggedByTeacherName ??
                          "Pengawas"}{" "}
                        •{" "}
                        {formatTimeShort(
                          detailQuery.data.participant.flaggedAt,
                        )}
                      </p>
                    </div>
                  )}

                  <div className="mt-3 space-y-2">
                    <label
                      htmlFor="flag-reason-input"
                      className="block text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      Alasan / Keterangan Penandaan
                    </label>
                    <input
                      id="flag-reason-input"
                      type="text"
                      value={flagReasonText}
                      onChange={(e) => setFlagReasonText(e.target.value)}
                      placeholder="Contoh: Sering berpindah tab dan perlu verifikasi pengawas"
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={
                          flagMutation.isPending ||
                          flagReasonText.trim().length < 3
                        }
                        onClick={() =>
                          flagMutation.mutate({
                            flagged: true,
                            reason: flagReasonText.trim(),
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        {flagMutation.isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        )}
                        Tandai Perlu Diperiksa
                      </button>

                      {detailQuery.data.participant.flaggedForReview && (
                        <button
                          type="button"
                          disabled={flagMutation.isPending}
                          onClick={() =>
                            flagMutation.mutate({
                              flagged: false,
                              reason:
                                flagReasonText.trim() ||
                                "Selesai diperiksa oleh pengawas",
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                          Cabut Penandaan
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Proctor Notes */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (noteText.trim().length < 2) return;
                    addNoteMutation.mutate();
                  }}
                  className="rounded-xl border border-[var(--border-default)] p-4"
                >
                  <label
                    htmlFor="proctor-note-input"
                    className="flex items-center gap-1.5 text-sm font-bold text-[var(--text-primary)]"
                  >
                    <MessageSquarePlus className="h-4 w-4 text-[var(--accent)]" />
                    Tambah Catatan Pengawas
                  </label>
                  <textarea
                    id="proctor-note-input"
                    rows={3}
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder="Catat kondisi perangkat, kendala jaringan, atau verifikasi pengawas..."
                    className="mt-2 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]"
                  />
                  <div className="mt-2 flex justify-end">
                    <button
                      type="submit"
                      disabled={
                        addNoteMutation.isPending || noteText.trim().length < 2
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
                    >
                      {addNoteMutation.isPending && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      Simpan Catatan
                    </button>
                  </div>
                </form>

                {/* Activity & Flag History */}
                <div className="space-y-2.5">
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-[var(--text-primary)]">
                    <Clock className="h-4 w-4 text-[var(--text-secondary)]" />
                    Riwayat Aktivitas &amp; Catatan ({detailQuery.data.logs.length})
                  </h3>

                  {detailQuery.data.logs.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-[var(--border-default)] px-3 py-4 text-center text-xs text-[var(--text-secondary)]">
                      Belum ada catatan kejadian untuk peserta ini.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {detailQuery.data.logs.map((log) => (
                        <div
                          key={log.id}
                          className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 px-3 py-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-bold text-[var(--accent)]">
                              {log.eventType}
                            </span>
                            <span className="font-mono text-[10px] text-[var(--text-secondary)]">
                              {formatTimeShort(log.createdAt)}
                            </span>
                          </div>
                          {log.detail && (
                            <p className="mt-1 text-[var(--text-primary)]">
                              {log.detail}
                            </p>
                          )}
                          <p className="mt-0.5 text-[10px] text-[var(--text-secondary)]">
                            Oleh: {log.actorName} ({log.actorRole})
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Focus Mode Dialog (High-resolution view for a single student) */}
      {focusStudentId && snapshot && (
        <div
          className="fixed inset-0 z-[60] flex flex-col bg-slate-950/95 p-4 text-white sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Mode Fokus Layar Peserta"
        >
          {(() => {
            const focused = snapshot.participants.find(
              (p) => p.studentId === focusStudentId,
            );
            const liveTrack = tracksByStudentId[focusStudentId]?.track;
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                  <div>
                    <span className="font-mono text-xs text-sky-400">
                      Mode Fokus Pengawasan • Kualitas Adaptif Tinggi
                    </span>
                    <h2 className="text-lg font-bold">
                      #{focused?.participantNumber ?? "-"}{" "}
                      {focused?.fullName ?? "Peserta"} ({focused?.className ?? "-"})
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={closeFocusMode}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-700"
                  >
                    <Minimize2 className="h-4 w-4" />
                    Kembali ke Grid
                  </button>
                </div>

                <div className="mt-4 flex-1 overflow-hidden rounded-xl border border-slate-800 bg-black">
                  {liveTrack ? (
                    <ScreenShareTileVideo
                      track={liveTrack}
                      className="h-full w-full object-contain"
                      label={`Layar fokus ${focused?.fullName ?? "peserta"}`}
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-sm text-slate-300">
                      <MonitorOff className="h-8 w-8 opacity-75" />
                      <p>
                        {focused
                          ? getScreenPlaceholderText(focused)
                          : "Stream layar belum aktif"}
                      </p>
                      <p className="text-xs text-slate-400">
                        {mediaMode === "STATUS_ONLY"
                          ? "Server media LiveKit SFU belum dikonfigurasi pada environment ini."
                          : "Menunggu peserta membagikan layar melalui browser."}
                      </p>
                    </div>
                  )}
                </div>
              </>
            );
          })()}
        </div>
      )}
    </AppShell>
  );
}
