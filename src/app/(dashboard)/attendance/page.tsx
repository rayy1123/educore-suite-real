"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AttendanceScope, AttendanceStatus, RoleCode } from "@/lib/enums";
import {
  AlertTriangle,
  BookOpen,
  CalendarCheck,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Eye,
  Loader2,
  MapPin,
  QrCode,
  RefreshCw,
  ScanFace,
  ShieldAlert,
  Users,
  X,
} from "lucide-react";
import type { AbsenceDetailSummary } from "@/components/dashboard/types";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { PageHeroHeader } from "@/components/layout/PageHeroHeader";
import type { FacePose } from "@/lib/validators/attendance";

const FaceEnrollmentWizard = dynamic(
  () =>
    import("@/components/attendance/FaceEnrollmentWizard").then(
      (m) => m.FaceEnrollmentWizard,
    ),
  { ssr: false },
);

const VermukVerificationModal = dynamic(
  () =>
    import("@/components/attendance/VermukVerificationModal").then(
      (m) => m.VermukVerificationModal,
    ),
  { ssr: false },
);

const PermitWorkflowPanel = dynamic(
  () =>
    import("@/components/attendance/PermitWorkflowPanel").then(
      (m) => m.PermitWorkflowPanel,
    ),
  { ssr: false },
);
import { PdfDownloadButton } from "@/components/shared/PdfDownloadButton";
import {
  EmptyState,
  ErrorBanner,
  TableSkeleton,
  toast,
} from "@/components/ui/states";
import { cn } from "@/lib/utils";

type AttendanceTab =
  | "BULK"
  | "QR"
  | "PIKET"
  | "PERMIT"
  | "HISTORY"
  | "ANALYTICS"
  | "SUBJECT_MONTHLY";

const DAY_NAMES_ID = [
  "",
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
  "Minggu",
];

interface AttendanceScopeResponse {
  classRooms: Array<{
    id: string;
    name: string;
    gradeLevel: number;
    homeroomTeacherId?: string | null;
    major: { id: string; code: string; name: string } | null;
  }>;
  homeroomClassIds: string[];
  teachingAssignments: Array<{
    id: string;
    classRoomId: string;
    subjectId: string;
    subjectCode: string;
    subjectName: string;
    className: string;
    schedules: Array<{
      id: string;
      dayOfWeek: number;
      startTime: string;
      endTime: string;
      roomLabel: string | null;
    }>;
    isScheduledNow: boolean;
    isScheduledToday: boolean;
  }>;
  activeDutyEvent: {
    id: string;
    title: string;
    area: string;
    startsAt: string;
    endsAt: string;
  } | null;
  lateCategories: Array<{
    id: string;
    code: string;
    name: string;
    points: number;
  }>;
  currentClock: {
    isoDayOfWeek: number;
    hhmm: string;
    dateStr: string;
    isWeekend?: boolean;
  };
  selfCheckinWindow?: {
    openTime: string;
    closeTime: string;
    enforceWindow: boolean;
    isOpen: boolean;
    currentHhmm: string;
    isWeekend: boolean;
    reasonCode: string;
    reason: string;
  };
  geofence?: {
    schoolName: string;
    schoolLatitude: number;
    schoolLongitude: number;
    attendanceRadiusMeters: number;
    requireFaceVerification: boolean;
    requireGeofence: boolean;
  };
  studentClassName?: string | null;
}

interface SelfCheckinQueueItem {
  id: string;
  status: AttendanceStatus;
  notes: string | null;
  distanceMeters: number | null;
  faceVerifiedAt: string | null;
  facePoseRequested: FacePose | null;
  faceSimilarityScore: number | null;
  verificationMethod: string | null;
  updatedAt: string;
  student: { id: string; fullName: string; nis: string } | null;
  classRoomId: string | null;
  className: string;
}

interface SelfCheckinQueueResponse {
  date: string;
  routeRole: "LEADERSHIP" | "PIKET_AND_WALAS" | "PIKET" | "WALAS";
  records: SelfCheckinQueueItem[];
}

function computeClientHaversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

interface PiketLateRecordItem {
  id: string;
  pointsSnapshot: number;
  occurredAt: string;
  notes: string | null;
  student: {
    id: string;
    nis: string;
    fullName: string;
    enrollments?: Array<{ isActive: boolean; classRoom: { name: string } | null }>;
  } | null;
  category: { code: string; name: string } | null;
}

function extractQrToken(rawPayload: string): string {
  const trimmed = rawPayload.trim();
  if (!trimmed) return "";

  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const candidate =
        parsed.token ?? parsed.qrToken ?? parsed.code ?? parsed.value;
      if (typeof candidate === "string" && candidate.trim()) {
        return candidate.trim();
      }
    } catch {
      // Fall back to raw payload if not valid JSON
    }
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsedUrl = new URL(trimmed);
      const paramToken =
        parsedUrl.searchParams.get("token") ??
        parsedUrl.searchParams.get("code");
      if (paramToken && paramToken.trim()) {
        return paramToken.trim();
      }
      const segments = parsedUrl.pathname.split("/").filter(Boolean);
      const lastSegment = segments[segments.length - 1];
      if (
        lastSegment &&
        (lastSegment.startsWith("SMKNUSANTARA-QR-") ||
          lastSegment.startsWith("SMKN64-QR-"))
      ) {
        return lastSegment.trim();
      }
    } catch {
      // Fall back to raw payload if URL parsing fails
    }
  }

  return trimmed;
}

interface ActiveQrTokenItem {
  id: string;
  token: string;
  classRoomId: string;
  className: string;
  scope: AttendanceScope;
  expiresAt: string;
  createdAt?: string;
  scanCount?: number;
  qrDataUrl: string;
}

function formatCountdown(expiresAtIso: string, nowMs: number): string {
  const diffSec = Math.max(
    0,
    Math.floor((new Date(expiresAtIso).getTime() - nowMs) / 1000),
  );
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

interface AcademicStructure {
  classRooms: Array<{
    id: string;
    name: string;
    gradeLevel: number;
    major: { code: string; name: string };
  }>;
  semesters: Array<{
    id: string;
    number: number;
    name: string;
    isActive: boolean;
  }>;
}

interface ClassStudent {
  id: string;
  nis: string;
  fullName: string;
}

interface AttendanceSessionItem {
  id: string;
  scope: AttendanceScope;
  date: string;
  classRoom: { id: string; name: string };
  semester: { id: string; number: number; name: string };
  teachingAssignment: {
    id: string;
    subject: { code: string; name: string };
    teacher: { fullName: string };
  } | null;
  recordedByUser: {
    id: string;
    username: string;
    roleCode: RoleCode;
    displayName?: string;
  };
  records: Array<{
    id: string;
    studentId: string;
    status: AttendanceStatus;
    notes: string | null;
    distanceMeters?: number | null;
    facePhotoUrl?: string | null;
    faceVerifiedAt?: string | null;
    verificationMethod?: string | null;
    student: { id: string; nis: string; fullName: string };
  }>;
}

interface AttendanceCounts {
  hadir: number;
  izin: number;
  sakit: number;
  alpha: number;
  total: number;
  percentage: number;
}

interface MonthlySubjectAttendance extends AttendanceCounts {
  monthKey: string;
  monthLabel: string;
  subjectCode: string;
  subjectName: string;
}

interface AttendanceAnalyticsResponse {
  mode: "STUDENT" | "CLASS" | "SCHOOL";
  overall: AttendanceCounts;
  bySemester: {
    semester1: AttendanceCounts;
    semester2: AttendanceCounts;
  };
  monthlyBySubject?: MonthlySubjectAttendance[];
  absenceDetail?: AbsenceDetailSummary;
  students?: Array<
    AttendanceCounts & {
      studentId: string;
      nis: string;
      fullName: string;
    }
  >;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(json?.error?.message ?? "Permintaan gagal diproses");
  }
  return json.data as T;
}

const STATUS_OPTIONS: Array<{
  value: AttendanceStatus;
  label: string;
  activeClass: string;
}> = [
  {
    value: "HADIR",
    label: "Hadir",
    activeClass: "bg-[#10B981] text-white border-[#10B981]",
  },
  {
    value: "IZIN",
    label: "Izin",
    activeClass: "bg-[#0EA5E9] text-white border-[#0EA5E9]",
  },
  {
    value: "SAKIT",
    label: "Sakit",
    activeClass: "bg-[#F59E0B] text-white border-[#F59E0B]",
  },
  {
    value: "ALPHA",
    label: "Alpha",
    activeClass: "bg-[#EF4444] text-white border-[#EF4444]",
  },
];

function SemesterStatCard({
  title,
  stats,
}: {
  title: string;
  stats: AttendanceCounts;
}) {
  return (
    <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          {title}
        </h3>
        <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-mono text-xs font-bold text-[var(--accent)]">
          {stats.percentage}% Hadir
        </span>
      </div>
      <div className="mt-4 grid grid-cols-4 gap-2 text-center">
        <div className="rounded-lg bg-emerald-500/10 p-2.5">
          <p className="font-mono text-lg font-bold text-[#10B981]">
            {stats.hadir}
          </p>
          <p className="text-[11px] text-[var(--text-secondary)]">Hadir</p>
        </div>
        <div className="rounded-lg bg-sky-500/10 p-2.5">
          <p className="font-mono text-lg font-bold text-[#0EA5E9]">
            {stats.izin}
          </p>
          <p className="text-[11px] text-[var(--text-secondary)]">Izin</p>
        </div>
        <div className="rounded-lg bg-amber-500/10 p-2.5">
          <p className="font-mono text-lg font-bold text-[#F59E0B]">
            {stats.sakit}
          </p>
          <p className="text-[11px] text-[var(--text-secondary)]">Sakit</p>
        </div>
        <div className="rounded-lg bg-red-500/10 p-2.5">
          <p className="font-mono text-lg font-bold text-[#EF4444]">
            {stats.alpha}
          </p>
          <p className="text-[11px] text-[var(--text-secondary)]">Alpha</p>
        </div>
      </div>
    </div>
  );
}

export default function AttendancePage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<AttendanceTab>("BULK");

  // Bulk marking state
  const [scope, setScope] = useState<AttendanceScope>("SUBJECT");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedAssignmentId, setSelectedAssignmentId] = useState("");
  const [sessionDate, setSessionDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [statusMap, setStatusMap] = useState<Record<string, AttendanceStatus>>(
    {},
  );
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});
  const [confirmBulkSave, setConfirmBulkSave] = useState(false);

  // History filters
  const [historyDate, setHistoryDate] = useState("");
  const [historyClassId, setHistoryClassId] = useState("");
  const [historyScope, setHistoryScope] = useState<"" | AttendanceScope>("");

  // Analytics filter
  const [analyticsClassId, setAnalyticsClassId] = useState("");
  const [showAbsenceDetailModal, setShowAbsenceDetailModal] = useState(false);
  const [subjectMonthFilter, setSubjectMonthFilter] = useState("");
  const [subjectCodeFilter, setSubjectCodeFilter] = useState("");

  // QR Attendance state (staff & student)
  const [qrClassId, setQrClassId] = useState("");
  const [qrScope, setQrScope] = useState<AttendanceScope>("SUBJECT");
  const [qrAssignmentId, setQrAssignmentId] = useState("");
  const [qrExpiryMinutes, setQrExpiryMinutes] = useState(15);

  // Event Guru Piket (Keterlambatan & E-Poin) state
  const [piketStudentSearch, setPiketStudentSearch] = useState("");
  const [piketStudentId, setPiketStudentId] = useState("");
  const [piketCategoryId, setPiketCategoryId] = useState("");
  const [piketArrivalTime, setPiketArrivalTime] = useState(() => {
    const wib = new Date(Date.now() + 7 * 60 * 60 * 1000);
    return `${String(wib.getUTCHours()).padStart(2, "0")}:${String(wib.getUTCMinutes()).padStart(2, "0")}`;
  });
  const [piketDate, setPiketDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [piketNotes, setPiketNotes] = useState("");
  const [scanTokenInput, setScanTokenInput] = useState("");
  const [cameraActive, setCameraActive] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Student Vermuk + GPS Geofence state
  const [geoCoords, setGeoCoords] = useState<{
    latitude: number;
    longitude: number;
    accuracy?: number;
  } | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [vermukModalOpen, setVermukModalOpen] = useState(false);
  const [vermukPhotoBase64, setVermukPhotoBase64] = useState<string | null>(null);
  const [vermukPoseRequested, setVermukPoseRequested] = useState<FacePose>("FRONT");
  const [vermukChallengeToken, setVermukChallengeToken] = useState<string | null>(null);
  const [vermukLivenessScore, setVermukLivenessScore] = useState<number | null>(null);
  const [vermukDescriptor, setVermukDescriptor] = useState<number[] | null>(null);
  const [vermukFaceInfo, setVermukFaceInfo] = useState<string | null>(null);
  const [vermukPreviewUrl, setVermukPreviewUrl] = useState<{
    url: string;
    name: string;
    meta: string;
  } | null>(null);

  const { data: session } = useWorkspaceSession();
  const roleCode = session?.data?.roleCode;
  const isSiswa = roleCode === "SISWA";
  const canSubmitBulk =
    roleCode === "GURU" || roleCode === "WAKIL_KEPALA_SEKOLAH" || roleCode === "ADMIN";

  useEffect(() => {
    if (typeof window !== "undefined") {
      const urlTab = new URLSearchParams(window.location.search).get("tab");
      if (urlTab === "PERMIT") {
        setActiveTab("PERMIT");
        return;
      }
    }
    if (roleCode && !canSubmitBulk && activeTab === "BULK") {
      setActiveTab(isSiswa ? "ANALYTICS" : "HISTORY");
    }
  }, [roleCode, canSubmitBulk, isSiswa, activeTab]);

  const structureQuery = useQuery({
    queryKey: ["academics-structure"],
    queryFn: () => fetchJson<AcademicStructure>("/api/v1/academics/structure"),
  });

  const scopeQuery = useQuery({
    queryKey: ["attendance-scope", roleCode],
    enabled: Boolean(roleCode),
    queryFn: () => fetchJson<AttendanceScopeResponse>("/api/v1/attendance/scope"),
  });

  const geofenceConfig = scopeQuery.data?.geofence ?? {
    schoolName: "SMK Nusantara Jakarta",
    schoolLatitude: -6.2868493,
    schoolLongitude: 106.8756049,
    attendanceRadiusMeters: 150,
    requireFaceVerification: true,
    requireGeofence: true,
  };

  const clientDistanceMeters = useMemo(() => {
    if (!geoCoords) return null;
    return computeClientHaversineMeters(
      geoCoords.latitude,
      geoCoords.longitude,
      geofenceConfig.schoolLatitude,
      geofenceConfig.schoolLongitude,
    );
  }, [geoCoords, geofenceConfig.schoolLatitude, geofenceConfig.schoolLongitude]);

  const isInsideRadius =
    clientDistanceMeters !== null &&
    clientDistanceMeters <= geofenceConfig.attendanceRadiusMeters;

  const canUsePiket = Boolean(
    scopeQuery.data?.activeDutyEvent ||
      roleCode === "ADMIN" ||
      roleCode === "WAKIL_KEPALA_SEKOLAH",
  );
  const isHomeroomTeacher = (scopeQuery.data?.homeroomClassIds?.length ?? 0) > 0;
  const canViewSelfCheckinQueue = canUsePiket || isHomeroomTeacher;

  const selfCheckinQueueQuery = useQuery({
    queryKey: ["attendance-self-checkin-queue"],
    enabled: canViewSelfCheckinQueue && (activeTab === "PIKET" || activeTab === "BULK"),
    refetchInterval:
      canViewSelfCheckinQueue && (activeTab === "PIKET" || activeTab === "BULK")
        ? 15000
        : false,
    queryFn: () =>
      fetchJson<SelfCheckinQueueResponse>("/api/v1/attendance/self-checkin"),
  });

  const availableClassRooms = useMemo(() => {
    if (roleCode === "GURU") {
      return scopeQuery.data?.classRooms ?? [];
    }
    return scopeQuery.data?.classRooms ?? structureQuery.data?.classRooms ?? [];
  }, [roleCode, scopeQuery.data?.classRooms, structureQuery.data?.classRooms]);

  const bulkAssignments = useMemo(() => {
    const all = scopeQuery.data?.teachingAssignments ?? [];
    if (!selectedClassId) return all;
    return all.filter((a) => a.classRoomId === selectedClassId);
  }, [scopeQuery.data?.teachingAssignments, selectedClassId]);

  const qrAssignments = useMemo(() => {
    const all = scopeQuery.data?.teachingAssignments ?? [];
    if (!qrClassId) return all;
    return all.filter((a) => a.classRoomId === qrClassId);
  }, [scopeQuery.data?.teachingAssignments, qrClassId]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") === "PIKET" && canUsePiket) {
      setActiveTab("PIKET");
    }
  }, [canUsePiket]);

  const adminScopeInitializedRef = useRef(false);

  useEffect(() => {
    if (
      !adminScopeInitializedRef.current &&
      (roleCode === "ADMIN" || roleCode === "WAKIL_KEPALA_SEKOLAH")
    ) {
      adminScopeInitializedRef.current = true;
      setScope("DAILY");
      setQrScope("DAILY");
    }
  }, [roleCode]);

  useEffect(() => {
    const scheduledNow = scopeQuery.data?.teachingAssignments.find(
      (a) => a.isScheduledNow,
    );
    const firstClass =
      scheduledNow?.classRoomId ?? availableClassRooms[0]?.id ?? "";
    if (firstClass && !selectedClassId) {
      setSelectedClassId(firstClass);
    }
    if (firstClass && !qrClassId) {
      setQrClassId(firstClass);
    }
  }, [availableClassRooms, scopeQuery.data?.teachingAssignments, selectedClassId, qrClassId]);

  useEffect(() => {
    if (bulkAssignments.length === 0) {
      setSelectedAssignmentId("");
      return;
    }
    if (!bulkAssignments.some((a) => a.id === selectedAssignmentId)) {
      const preferred =
        bulkAssignments.find((a) => a.isScheduledNow) ??
        bulkAssignments.find((a) => a.isScheduledToday) ??
        bulkAssignments[0];
      setSelectedAssignmentId(preferred?.id ?? "");
    }
  }, [bulkAssignments, selectedAssignmentId]);

  useEffect(() => {
    if (qrAssignments.length === 0) {
      setQrAssignmentId("");
      return;
    }
    if (!qrAssignments.some((a) => a.id === qrAssignmentId)) {
      const preferred =
        qrAssignments.find((a) => a.isScheduledNow) ??
        qrAssignments.find((a) => a.isScheduledToday) ??
        qrAssignments[0];
      setQrAssignmentId(preferred?.id ?? "");
    }
  }, [qrAssignments, qrAssignmentId]);

  useEffect(() => {
    if (!piketCategoryId && scopeQuery.data?.lateCategories[0]?.id) {
      setPiketCategoryId(scopeQuery.data.lateCategories[0].id);
    }
  }, [piketCategoryId, scopeQuery.data?.lateCategories]);

  useEffect(() => {
    if (activeTab !== "QR") return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activeTab]);

  const classStudentsQuery = useQuery({
    queryKey: ["attendance-class-students", selectedClassId],
    enabled: Boolean(canSubmitBulk && selectedClassId),
    queryFn: () =>
      fetchJson<ClassStudent[]>(
        `/api/v1/students?classRoomId=${encodeURIComponent(selectedClassId)}&status=ACTIVE&limit=100`,
      ),
  });

  // Pre-fill all enrolled students with HADIR when class students load
  useEffect(() => {
    const list = classStudentsQuery.data;
    if (!list) return;
    const initialStatus: Record<string, AttendanceStatus> = {};
    for (const st of list) {
      initialStatus[st.id] = "HADIR";
    }
    setStatusMap(initialStatus);
    setNotesMap({});
  }, [classStudentsQuery.data]);

  const sessionsQuery = useQuery({
    queryKey: [
      "attendance-sessions",
      historyDate,
      historyClassId,
      historyScope,
    ],
    queryFn: () => {
      const params = new URLSearchParams({ limit: "30" });
      if (historyDate) params.set("date", historyDate);
      if (historyClassId) params.set("classRoomId", historyClassId);
      if (historyScope) params.set("scope", historyScope);
      return fetchJson<AttendanceSessionItem[]>(
        `/api/v1/attendance/sessions?${params.toString()}`,
      );
    },
  });

  const analyticsQuery = useQuery({
    queryKey: ["attendance-analytics", analyticsClassId, isSiswa],
    enabled: Boolean(roleCode),
    queryFn: () => {
      const params = new URLSearchParams();
      if (!isSiswa && analyticsClassId) {
        params.set("classRoomId", analyticsClassId);
      }
      return fetchJson<AttendanceAnalyticsResponse>(
        `/api/v1/attendance/analytics?${params.toString()}`,
      );
    },
  });

  const submitBulkMutation = useMutation({
    mutationFn: () => {
      const students = classStudentsQuery.data ?? [];
      return fetchJson<{
        session: { id: string };
        summary: AttendanceCounts;
      }>("/api/v1/attendance/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope,
          classRoomId: selectedClassId,
          date: sessionDate,
          teachingAssignmentId:
            scope === "SUBJECT" && selectedAssignmentId
              ? selectedAssignmentId
              : null,
          records: students.map((st) => ({
            studentId: st.id,
            status: statusMap[st.id] ?? "HADIR",
            notes: notesMap[st.id]?.trim() || null,
          })),
        }),
      });
    },
    onSuccess: (data) => {
      toast.success(
        "Absensi berhasil disimpan",
        `Hadir: ${data.summary.hadir}, Izin: ${data.summary.izin}, Sakit: ${data.summary.sakit}, Alpha: ${data.summary.alpha}`,
      );
      queryClient.invalidateQueries({ queryKey: ["attendance-sessions"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-analytics"] });
    },
    onError: (err: Error) => {
      toast.error("Gagal menyimpan absensi", err.message);
    },
  });

  const bulkSummary = useMemo(() => {
    const counts = { HADIR: 0, IZIN: 0, SAKIT: 0, ALPHA: 0 };
    for (const st of classStudentsQuery.data ?? []) {
      const s = statusMap[st.id] ?? "HADIR";
      counts[s] += 1;
    }
    return counts;
  }, [classStudentsQuery.data, statusMap]);

  const bulkStudentCount = classStudentsQuery.data?.length ?? 0;
  const markedCount = Object.keys(statusMap).length;
  const hasUnmarkedStudents = bulkStudentCount > 0 && markedCount < bulkStudentCount;

  const activeQrQuery = useQuery({
    queryKey: ["attendance-qr-active"],
    enabled: Boolean(canSubmitBulk && activeTab === "QR"),
    refetchInterval: activeTab === "QR" ? 5000 : false,
    queryFn: () => fetchJson<ActiveQrTokenItem[]>("/api/v1/attendance/qr"),
  });

  const createQrMutation = useMutation({
    mutationFn: () =>
      fetchJson<ActiveQrTokenItem>("/api/v1/attendance/qr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classRoomId: qrClassId,
          scope: qrScope,
          teachingAssignmentId:
            qrScope === "SUBJECT" && qrAssignmentId ? qrAssignmentId : null,
          expiresInMinutes: qrExpiryMinutes,
        }),
      }),
    onSuccess: (created) => {
      const scopeLabel = created.scope === "DAILY" ? "Harian" : "Mata Pelajaran";
      toast.success(
        "QR Absensi dibuat",
        `Token aktif untuk ${created.className} (${scopeLabel})`,
      );
      queryClient.setQueryData<ActiveQrTokenItem[]>(
        ["attendance-qr-active"],
        (prev) => [
          {
            ...created,
            createdAt: created.createdAt ?? new Date().toISOString(),
            scanCount: created.scanCount ?? 0,
          },
          ...(prev ?? []).filter((item) => item.id !== created.id),
        ],
      );
      void queryClient.invalidateQueries({ queryKey: ["attendance-qr-active"] });
    },
    onError: (err: Error) => {
      toast.error("Gagal membuat QR absensi", err.message);
    },
  });

  const scanQrMutation = useMutation({
    mutationFn: (tokenValue: string) =>
      fetchJson<{
        className: string;
        scope: AttendanceScope;
        date: string;
        status: AttendanceStatus;
        distanceMeters?: number | null;
      }>("/api/v1/attendance/qr/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: tokenValue,
          ...(geoCoords
            ? {
                latitude: geoCoords.latitude,
                longitude: geoCoords.longitude,
                accuracyMeters: geoCoords.accuracy,
              }
            : {}),
          ...(vermukPhotoBase64
            ? {
                facePhotoBase64: vermukPhotoBase64,
                facePoseRequested: vermukPoseRequested,
                ...(vermukDescriptor ? { faceDescriptor: vermukDescriptor } : {}),
                ...(vermukChallengeToken ? { faceChallengeToken: vermukChallengeToken } : {}),
                ...(vermukLivenessScore !== null ? { livenessScore: vermukLivenessScore } : {}),
              }
            : {}),
        }),
      }),
    onSuccess: (res) => {
      toast.success(
        "Check-in QR berhasil!",
        `Status HADIR tercatat untuk ${res.className} (${res.date})${res.distanceMeters != null ? ` • ${res.distanceMeters} m` : ""}`,
      );
      setScanTokenInput("");
      setCameraActive(false);
      queryClient.invalidateQueries({ queryKey: ["attendance-sessions"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-analytics"] });
    },
    onError: (err: Error) => {
      toast.error("Check-in QR gagal", err.message);
    },
  });

  const selfCheckinMutation = useMutation({
    mutationFn: () => {
      if (!geoCoords) {
        throw new Error("Lokasi GPS wajib diambil terlebih dahulu");
      }
      if (!vermukPhotoBase64) {
        throw new Error("Foto Verifikasi Muka wajib diambil terlebih dahulu");
      }
      return fetchJson<{
        className: string;
        date: string;
        distanceMeters?: number | null;
      }>("/api/v1/attendance/self-checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          latitude: geoCoords.latitude,
          longitude: geoCoords.longitude,
          accuracyMeters: geoCoords.accuracy,
          facePhotoBase64: vermukPhotoBase64,
          facePoseRequested: vermukPoseRequested,
          ...(vermukDescriptor ? { faceDescriptor: vermukDescriptor } : {}),
          ...(vermukChallengeToken ? { faceChallengeToken: vermukChallengeToken } : {}),
          ...(vermukLivenessScore !== null ? { livenessScore: vermukLivenessScore } : {}),
        }),
      });
    },
    onSuccess: (res) => {
      toast.success(
        "Absensi Vermuk & Radius berhasil!",
        `Status HADIR tercatat untuk ${res.className} (${res.date})${res.distanceMeters != null ? ` • ${res.distanceMeters} m dari sekolah` : ""}`,
      );
      queryClient.invalidateQueries({ queryKey: ["attendance-sessions"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-analytics"] });
    },
    onError: (err: Error) => {
      toast.error("Absensi Vermuk gagal", err.message);
    },
  });

  const requestStudentGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeoError("Browser tidak mendukung layanan lokasi GPS.");
      return;
    }
    setGeoLoading(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoCoords({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
        });
        setGeoLoading(false);
      },
      (err) => {
        setGeoLoading(false);
        const msg =
          err.code === 1
            ? "Izin lokasi GPS ditolak. Aktifkan izin lokasi di browser Anda untuk absen di area sekolah."
            : `Gagal membaca koordinat GPS: ${err.message}`;
        setGeoError(msg);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 },
    );
  };

  useEffect(() => {
    if (!cameraActive) return;
    let cancelled = false;
    let hasScanned = false;
    let stream: MediaStream | null = null;
    let rafId = 0;

    function stopTracks() {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    }

    async function startCameraScan() {
      try {
        if (
          typeof window === "undefined" ||
          typeof navigator === "undefined" ||
          !navigator.mediaDevices?.getUserMedia
        ) {
          toast.error(
            "Kamera QR tidak tersedia",
            "Browser atau konteks saat ini tidak mendukung akses kamera. Silakan masukkan token secara manual.",
          );
          setCameraActive(false);
          return;
        }

        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "environment" },
          });
        } catch (primaryErr) {
          // Fallback for devices without a rear camera matching exact constraints
          if (
            primaryErr instanceof DOMException &&
            (primaryErr.name === "OverconstrainedError" ||
              primaryErr.name === "NotFoundError")
          ) {
            stream = await navigator.mediaDevices.getUserMedia({
              video: true,
            });
          } else {
            throw primaryErr;
          }
        }

        if (cancelled) {
          stopTracks();
          return;
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const { default: decodeQr } = await import("jsqr");

        const tick = () => {
          if (cancelled || hasScanned) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;

          if (
            video &&
            canvas &&
            video.readyState >= video.HAVE_ENOUGH_DATA &&
            video.videoWidth > 0 &&
            video.videoHeight > 0
          ) {
            if (
              canvas.width !== video.videoWidth ||
              canvas.height !== video.videoHeight
            ) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
            }
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imageData = ctx.getImageData(
                0,
                0,
                canvas.width,
                canvas.height,
              );
              const decoded = decodeQr(
                imageData.data,
                imageData.width,
                imageData.height,
                { inversionAttempts: "attemptBoth" },
              );
              if (decoded?.data) {
                const token = extractQrToken(decoded.data);
                if (token) {
                  hasScanned = true;
                  stopTracks();
                  setScanTokenInput(token);
                  setCameraActive(false);
                  scanQrMutation.mutate(token);
                  return;
                }
              }
            }
          }

          rafId = window.requestAnimationFrame(tick);
        };

        rafId = window.requestAnimationFrame(tick);
      } catch (err) {
        stopTracks();
        toast.error(
          "Gagal membuka kamera",
          err instanceof Error ? err.message : "Periksa izin kamera browser.",
        );
        setCameraActive(false);
      }
    }

    void startCameraScan();

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      stopTracks();
    };
  }, [cameraActive]); // eslint-disable-line react-hooks/exhaustive-deps

  const monthlyBySubject = useMemo(
    () => analyticsQuery.data?.monthlyBySubject ?? [],
    [analyticsQuery.data?.monthlyBySubject],
  );

  const availableSubjectMonths = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of monthlyBySubject) {
      if (!map.has(item.monthKey)) {
        map.set(item.monthKey, item.monthLabel);
      }
    }
    return Array.from(map.entries()).map(([monthKey, monthLabel]) => ({
      monthKey,
      monthLabel,
    }));
  }, [monthlyBySubject]);

  const availableSubjects = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of monthlyBySubject) {
      if (!map.has(item.subjectCode)) {
        map.set(item.subjectCode, item.subjectName);
      }
    }
    return Array.from(map.entries())
      .map(([subjectCode, subjectName]) => ({ subjectCode, subjectName }))
      .sort((a, b) => a.subjectName.localeCompare(b.subjectName));
  }, [monthlyBySubject]);

  const filteredMonthlySubjects = useMemo(
    () =>
      monthlyBySubject.filter((item) => {
        if (subjectMonthFilter && item.monthKey !== subjectMonthFilter) {
          return false;
        }
        if (subjectCodeFilter && item.subjectCode !== subjectCodeFilter) {
          return false;
        }
        return true;
      }),
    [monthlyBySubject, subjectMonthFilter, subjectCodeFilter],
  );

  const piketStudentsQuery = useQuery({
    queryKey: ["attendance-piket-students", piketStudentSearch],
    enabled: Boolean(canUsePiket && activeTab === "PIKET"),
    queryFn: () => {
      const params = new URLSearchParams();
      if (piketStudentSearch.trim()) params.set("search", piketStudentSearch.trim());
      return fetchJson<
        Array<{
          id: string;
          nis: string;
          fullName: string;
          className: string;
        }>
      >(`/api/v1/attendance/piket-students?${params.toString()}`);
    },
  });

  const piketLateListQuery = useQuery({
    queryKey: ["attendance-piket-late"],
    enabled: Boolean(canUsePiket && activeTab === "PIKET"),
    queryFn: () =>
      fetchJson<PiketLateRecordItem[]>("/api/v1/attendance/piket-late"),
  });

  const recordPiketLateMutation = useMutation({
    mutationFn: () =>
      fetchJson<{
        studentName: string;
        className: string;
        pointsDeducted: number;
      }>("/api/v1/attendance/piket-late", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: piketStudentId,
          categoryId: piketCategoryId || undefined,
          arrivalTime: piketArrivalTime,
          date: piketDate,
          notes: piketNotes.trim() || null,
        }),
      }),
    onSuccess: (res) => {
      toast.success(
        "Keterlambatan & E-Poin Piket tercatat",
        `${res.studentName} (${res.className}) — Pelanggaran -${res.pointsDeducted} poin.`,
      );
      setPiketStudentId("");
      setPiketNotes("");
      queryClient.invalidateQueries({ queryKey: ["attendance-piket-late"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-sessions"] });
      queryClient.invalidateQueries({ queryKey: ["attendance-analytics"] });
    },
    onError: (err: Error) => {
      toast.error("Gagal mencatat keterlambatan piket", err.message);
    },
  });

  const tabs: Array<{ id: AttendanceTab; label: string }> = [
    ...(canSubmitBulk
      ? [
          { id: "BULK" as const, label: "Absensi Kelas & Jadwal" },
          { id: "QR" as const, label: "QR Absensi Kelas" },
        ]
      : []),
    ...(canUsePiket
      ? [{ id: "PIKET" as const, label: "Piket Keterlambatan & E-Poin" }]
      : []),
    { id: "PERMIT", label: "Surat Izin & Edu-Info" },
    { id: "HISTORY", label: isSiswa ? "Riwayat Kehadiran" : "Riwayat Sesi & Piket" },
    { id: "ANALYTICS", label: "Rekap Semester" },
    { id: "SUBJECT_MONTHLY", label: "Rekap Mapel per Bulan" },
  ];

  return (
    <AppShell
      breadcrumbs={[
        { label: "Akademik & Kesiswaan" },
        { label: "Absensi Digital" },
      ]}
    >
      <div className="mx-auto max-w-[96rem] space-y-6">
        <PageHeroHeader
          icon={CalendarCheck}
          eyebrow="Kehadiran & Verifikasi Area"
          title="Absensi Digital"
          description="Catat kehadiran dengan verifikasi muka (Vermuk), radius kampus SMK Nusantara Jakarta, QR kelas, dan rekap semester."
          accentTone="emerald"
          actions={
            <PdfDownloadButton
              url="/api/v1/attendance/pdf"
              fallbackFilename="rekap-absensi.pdf"
              label="Unduh Rekap Absensi (PDF)"
            />
          }
        />

        {/* Student Vermuk + Radius Geofence Check-in Card */}
        {isSiswa && (
          <div className="glass-panel space-y-4 rounded-2xl p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                  <ScanFace className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    Absen QR Kelas &amp; Verifikasi Muka (Vermuk + Radius Sekolah)
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {scopeQuery.data?.studentClassName
                      ? `Kelas ${scopeQuery.data.studentClassName} • `
                      : ""}
                    Wajib berada di dalam radius{" "}
                    <span className="font-semibold text-[var(--text-primary)]">
                      {geofenceConfig.attendanceRadiusMeters} meter
                    </span>{" "}
                    dari {geofenceConfig.schoolName} serta mengambil selfie kamera langsung.
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-1 text-xs font-semibold text-[var(--text-primary)]">
                <MapPin className="h-3.5 w-3.5 text-[var(--accent)]" />
                Radius Area: {geofenceConfig.attendanceRadiusMeters} m
              </span>
            </div>

            {/* 3-Pose Training Enrollment (Depan, Samping Kiri, Samping Kanan) -> Redirects to Pop-up Verification */}
            <FaceEnrollmentWizard
              compact
              onEnrolled={() => {
                setVermukModalOpen(true);
              }}
            />

            {/* Step 1 & Step 2 Grid */}
            <div className="grid gap-4 md:grid-cols-2">
              {/* Step 1: GPS Radius */}
              <div
                data-tour="attendance-gps-card"
                className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                    Langkah 1 • Lokasi GPS Sekolah
                  </span>
                  {clientDistanceMeters !== null && (
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                        isInsideRadius
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : "bg-red-500/15 text-red-700 dark:text-red-300",
                      )}
                    >
                      {isInsideRadius ? "Di Dalam Area" : "Di Luar Radius"}
                    </span>
                  )}
                </div>

                <div className="mt-3 space-y-2">
                  {geoCoords ? (
                    <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 text-xs">
                      <p className="font-semibold text-[var(--text-primary)]">
                        Jarak ke pusat sekolah:{" "}
                        <span className="font-mono">
                          {clientDistanceMeters} meter
                        </span>
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                        {geoCoords.latitude.toFixed(6)}, {geoCoords.longitude.toFixed(6)}
                        {geoCoords.accuracy ? ` (±${geoCoords.accuracy} m)` : ""}
                      </p>
                      {!isInsideRadius && geofenceConfig.requireGeofence && (
                        <p className="mt-1.5 text-[11px] font-medium text-red-600 dark:text-red-400">
                          Anda berada di luar radius {geofenceConfig.attendanceRadiusMeters} m. Absensi hanya diizinkan di area {geofenceConfig.schoolName}.
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-[var(--text-secondary)]">
                      Tekan tombol di bawah untuk memverifikasi lokasi perangkat Anda terhadap area {geofenceConfig.schoolName}.
                    </p>
                  )}

                  {geoError && (
                    <p className="rounded-lg bg-red-500/10 p-2 text-xs text-red-600 dark:text-red-400">
                      {geoError}
                    </p>
                  )}

                  <button
                    type="button"
                    disabled={geoLoading}
                    onClick={requestStudentGps}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-50"
                  >
                    {geoLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    {geoCoords ? "Perbarui Lokasi GPS" : "Ambil Lokasi GPS Sekarang"}
                  </button>
                </div>
              </div>

              {/* Step 2: Vermuk Kamera (Pop-up Verification Modal with Live Red/Green Sync) */}
              <div
                data-tour="attendance-vermuk-card"
                className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">
                    Langkah 2 • Pop-up Verifikasi Muka (Vermuk)
                  </span>
                  {vermukPhotoBase64 && (
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                      Selfie Tersinkronisasi
                    </span>
                  )}
                </div>

                <div className="mt-3 space-y-2.5">
                  {vermukPhotoBase64 ? (
                    <div className="flex items-center gap-3 rounded-lg border border-emerald-500/30 bg-[var(--bg-surface)] p-2.5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={vermukPhotoBase64}
                        alt="Pratinjau Verifikasi Muka"
                        className="h-16 w-16 rounded-lg object-cover"
                      />
                      <div className="flex-1 text-xs">
                        <p className="font-semibold text-[var(--text-primary)]">
                          {vermukFaceInfo ?? "Verifikasi muka siap"}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setVermukPhotoBase64(null);
                            setVermukModalOpen(true);
                          }}
                          className="mt-1 inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
                        >
                          <RefreshCw className="h-3 w-3" />
                          Verifikasi Ulang di Pop-up
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-xs text-[var(--text-secondary)]">
                        Setelah training 3 pose selesai, sistem mengalihkan Anda ke pop-up verifikasi muka dengan garis panduan <span className="font-semibold text-red-500">Merah</span> / <span className="font-semibold text-emerald-500">Hijau</span> real-time.
                      </p>
                      <button
                        type="button"
                        onClick={() => setVermukModalOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        Buka Pop-up Verifikasi Muka
                      </button>
                    </div>
                  )}
                </div>

                <VermukVerificationModal
                  open={vermukModalOpen}
                  onClose={() => setVermukModalOpen(false)}
                  initialPose={vermukPoseRequested}
                  initialChallengeToken={vermukChallengeToken}
                  onVerified={(payload) => {
                    setVermukPhotoBase64(payload.photoBase64);
                    setVermukDescriptor(payload.descriptor);
                    setVermukLivenessScore(payload.livenessScore);
                    setVermukPoseRequested(payload.poseRequested);
                    setVermukChallengeToken(payload.challengeToken);
                    setVermukFaceInfo(payload.faceBadge);
                  }}
                />
              </div>
            </div>

            {/* Step 3: Self Check-in Window Diagnostic & Submit */}
            {(() => {
              const win = scopeQuery.data?.selfCheckinWindow;
              const isWeekend =
                Boolean(scopeQuery.data?.currentClock?.isWeekend) ||
                (scopeQuery.data?.currentClock?.isoDayOfWeek ?? 1) >= 6;
              const isWindowOpen = win ? win.isOpen : !isWeekend;
              const gpsOk = !geofenceConfig.requireGeofence || (Boolean(geoCoords) && isInsideRadius);
              const vermukOk = !geofenceConfig.requireFaceVerification || Boolean(vermukPhotoBase64);
              const openLabel = win?.openTime ?? "06:30";
              const closeLabel = win?.closeTime ?? "07:30";

              return (
                <div className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-[var(--accent)]" />
                      <span className="text-xs font-bold text-[var(--text-primary)]">
                        Jadwal Absen Harian Mandiri: {openLabel} – {closeLabel} WIB (Durasi 1 Jam)
                      </span>
                    </div>
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                        isWindowOpen
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : "bg-red-500/15 text-red-700 dark:text-red-300",
                      )}
                    >
                      {isWindowOpen
                        ? `Aktif • Jam Server ${win?.currentHhmm ?? scopeQuery.data?.currentClock?.hhmm ?? "-"} WIB`
                        : `Ditutup • Jam Server ${win?.currentHhmm ?? scopeQuery.data?.currentClock?.hhmm ?? "-"} WIB`}
                    </span>
                  </div>

                  {!isWindowOpen && (
                    <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
                      <div>
                        <p className="font-semibold">
                          Absen Harian Mandiri Tidak Dapat Dikirim Saat Ini
                        </p>
                        <p className="mt-0.5">
                          {win?.reason ??
                            `Absen harian mandiri hanya dibuka pukul ${openLabel}–${closeLabel} WIB pada hari Senin–Jumat.`}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Checklist diagnosa syarat absen mandiri */}
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium",
                        isWindowOpen
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
                      )}
                    >
                      1. Waktu {openLabel}–{closeLabel} WIB:{" "}
                      {isWindowOpen ? "Terpenuhi" : "Di Luar Jam"}
                    </span>
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium",
                        gpsOk
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
                      )}
                    >
                      2. GPS Radius {geofenceConfig.attendanceRadiusMeters}m:{" "}
                      {gpsOk ? "Dalam Area" : geoCoords ? "Di Luar Radius" : "Belum Diambil"}
                    </span>
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium",
                        vermukOk
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
                      )}
                    >
                      3. Verifikasi Muka Pop-up: {vermukOk ? "Siap" : "Belum Foto"}
                    </span>
                  </div>

                  <div className="flex flex-col gap-3 pt-1 lg:flex-row lg:items-center lg:justify-between">
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Setelah absen mandiri berhasil, data hadir langsung diteruskan ke{" "}
                      <span className="font-semibold text-[var(--text-primary)]">
                        Guru Piket Aktif &amp; Wali Kelas
                      </span>
                      .
                    </p>
                    <button
                      type="button"
                      data-tour="attendance-self-checkin-btn"
                      disabled={
                        selfCheckinMutation.isPending ||
                        !isWindowOpen ||
                        !gpsOk ||
                        !vermukOk
                      }
                      onClick={() => selfCheckinMutation.mutate()}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {selfCheckinMutation.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                      Absen Hadir Mandiri Sekarang
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* Optional QR Token / Scanner */}
            <div
              data-tour="attendance-qr-student"
              className="border-t border-[var(--border-default)] pt-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <QrCode className="h-4 w-4 text-[var(--accent)]" />
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    Atau Scan / Masukkan Token QR Mapel & Kelas
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setCameraActive((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)]"
                >
                  {cameraActive ? (
                    <>
                      <X className="h-3.5 w-3.5" />
                      Tutup Scanner QR
                    </>
                  ) : (
                    <>
                      <Camera className="h-3.5 w-3.5" />
                      Scan QR Kamera
                    </>
                  )}
                </button>
              </div>

              {cameraActive && (
                <div className="mt-3 overflow-hidden rounded-lg border border-[var(--border-default)] bg-black">
                  <video
                    ref={videoRef}
                    className="mx-auto max-h-64 w-full object-contain"
                    muted
                    playsInline
                  />
                  <canvas ref={canvasRef} className="hidden" aria-hidden="true" />
                </div>
              )}

              <form
                className="mt-3 flex flex-col gap-2 sm:flex-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  const extracted = extractQrToken(scanTokenInput);
                  if (extracted) {
                    scanQrMutation.mutate(extracted);
                  }
                }}
              >
                <input
                  type="text"
                  value={scanTokenInput}
                  onChange={(e) => setScanTokenInput(e.target.value)}
                  placeholder="Tempel token QR dari guru/piket, contoh: SMKNUSANTARA-QR-..."
                  className="flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 font-mono text-sm text-[var(--text-primary)]"
                />
                <button
                  type="submit"
                  disabled={
                    scanQrMutation.isPending ||
                    !scanTokenInput.trim() ||
                    (geofenceConfig.requireGeofence && (!geoCoords || !isInsideRadius)) ||
                    (geofenceConfig.requireFaceVerification && !vermukPhotoBase64)
                  }
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {scanQrMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  Check-in QR + Vermuk
                </button>
              </form>
            </div>
          </div>
        )}
        {/* Tabs */}
         <div
           role="tablist"
           data-tour="attendance-tabs"
           aria-label="Bagian absensi"
           className="flex flex-wrap gap-1.5 border-b border-[var(--border-default)] pb-1.5"
         >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                 "min-h-11 shrink-0 rounded-t-lg border-b-2 px-3.5 py-2 text-sm font-medium transition-colors",
                activeTab === tab.id
                   ? "border-[var(--accent)] text-[var(--accent)]"
                   : "border-transparent text-[var(--text-secondary)] hover:border-[var(--border-default)] hover:text-[var(--text-primary)]",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* TAB 2: QR Absensi Kelas (Staff/Teacher) */}
        {activeTab === "QR" && canSubmitBulk && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 md:grid-cols-5">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Kelas Diampu
                </label>
                <select
                  value={qrClassId}
                  onChange={(e) => setQrClassId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  {availableClassRooms.length === 0 ? (
                    <option value="">Tidak ada kelas diampu</option>
                  ) : (
                    availableClassRooms.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Jenis Sesi
                </label>
                <select
                  value={qrScope}
                  onChange={(e) => setQrScope(e.target.value as AttendanceScope)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  <option value="SUBJECT">Mata Pelajaran</option>
                  <option value="DAILY">Harian (Wali Kelas / Pimpinan)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Mata Pelajaran & Jadwal
                </label>
                <select
                  disabled={qrScope !== "SUBJECT"}
                  value={qrAssignmentId}
                  onChange={(e) => setQrAssignmentId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] disabled:opacity-50"
                >
                  {qrScope !== "SUBJECT" ? (
                    <option value="">Sesi Harian</option>
                  ) : qrAssignments.length === 0 ? (
                    <option value="">Tidak ada mapel di kelas ini</option>
                  ) : (
                    qrAssignments.map((a) => {
                      const slot = a.schedules[0];
                      const slotText = slot
                        ? ` (${DAY_NAMES_ID[slot.dayOfWeek] ?? ""} ${slot.startTime}-${slot.endTime})`
                        : "";
                      return (
                        <option key={a.id} value={a.id}>
                          {a.subjectName}
                          {slotText}
                          {a.isScheduledNow ? " ★ Jam Aktif" : ""}
                        </option>
                      );
                    })
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Masa Berlaku (Menit)
                </label>
                <input
                  type="number"
                  min={5}
                  max={120}
                  value={qrExpiryMinutes}
                  onChange={(e) =>
                    setQrExpiryMinutes(
                      Math.min(120, Math.max(5, Number(e.target.value) || 15)),
                    )
                  }
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  data-tour="attendance-qr-create-btn"
                  disabled={
                    createQrMutation.isPending ||
                    !qrClassId ||
                    (qrScope === "SUBJECT" && !qrAssignmentId)
                  }
                  onClick={() => createQrMutation.mutate()}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {createQrMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <QrCode className="h-4 w-4" />
                  )}
                  Buat QR Absensi
                </button>
              </div>
            </div>

            {activeQrQuery.isLoading ? (
              <TableSkeleton rows={3} columns={3} />
            ) : activeQrQuery.isError ? (
              <ErrorBanner
                message={activeQrQuery.error.message}
                onRetry={() => activeQrQuery.refetch()}
              />
            ) : !activeQrQuery.data?.length ? (
              <EmptyState
                icon={<QrCode className="h-6 w-6" />}
                title="Belum ada QR Absensi aktif"
                description="Pilih kelas dan buat QR Absensi baru agar siswa dapat melakukan check-in mandiri."
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {activeQrQuery.data.map((qr) => (
                  <div
                    key={qr.id}
                    className="flex flex-col justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-semibold text-[var(--text-primary)]">
                          {qr.className}
                        </h3>
                        <span className="mt-1 inline-block rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
                          {qr.scope === "DAILY" ? "Harian" : "Mata Pelajaran"}
                        </span>
                      </div>
                      <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 font-mono text-xs font-semibold text-[#10B981]">
                        {qr.scanCount ?? 0} Hadir
                      </span>
                    </div>

                    <div className="my-4 flex justify-center rounded-lg bg-white p-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={qr.qrDataUrl}
                        alt={`QR Absensi ${qr.className}`}
                        className="h-44 w-44"
                      />
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2">
                        <code className="truncate font-mono text-xs text-[var(--text-primary)]">
                          {qr.token}
                        </code>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(qr.token);
                            toast.success("Token disalin", qr.token);
                          }}
                          className="shrink-0 rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                          title="Salin token"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                        <span>Sisa waktu</span>
                        <span className="font-mono font-semibold text-[var(--text-primary)]">
                          {formatCountdown(qr.expiresAt, nowMs)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 1: Bulk Class Marking */}
        {activeTab === "BULK" && canSubmitBulk && (
          <div className="space-y-5">
            {canViewSelfCheckinQueue && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">
                      Data Masuk Absen Harian Mandiri (Piket &amp; Wali Kelas)
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Kehadiran mandiri siswa (06:30–07:30 WIB) otomatis diteruskan lebih dulu ke Guru Piket dan Wali Kelas terkait.
                    </p>
                  </div>
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                    {selfCheckinQueueQuery.data?.records.length ?? 0} siswa masuk hari ini
                  </span>
                </div>
                {selfCheckinQueueQuery.data?.records?.length ? (
                  <ul className="mt-3 grid gap-2 md:grid-cols-2 lg:grid-cols-3">
                    {selfCheckinQueueQuery.data.records.slice(0, 6).map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-[var(--text-primary)]">
                            {item.student?.fullName ?? "-"}
                          </p>
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            {item.className} • NIS {item.student?.nis ?? "-"}
                          </p>
                        </div>
                        <div className="text-right font-mono text-[11px]">
                          <span className="block font-bold text-emerald-600 dark:text-emerald-400">
                            {item.status}
                          </span>
                          <span className="text-[var(--text-secondary)]">
                            {item.distanceMeters !== null ? `${item.distanceMeters}m` : "Vermuk"}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-[var(--text-secondary)]">
                    Belum ada siswa yang mengirim absen harian mandiri hari ini.
                  </p>
                )}
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 md:grid-cols-5">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Jenis Sesi
                </label>
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value as AttendanceScope)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  <option value="SUBJECT">Mata Pelajaran</option>
                  <option value="DAILY">Harian (Wali Kelas / Pimpinan)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Kelas Diampu
                </label>
                <select
                  value={selectedClassId}
                  onChange={(e) => setSelectedClassId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  {availableClassRooms.length === 0 ? (
                    <option value="">Tidak ada kelas diampu</option>
                  ) : (
                    availableClassRooms.map((cls) => (
                      <option key={cls.id} value={cls.id}>
                        {cls.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Mapel & Jadwal Mengajar
                </label>
                <select
                  disabled={scope !== "SUBJECT"}
                  value={selectedAssignmentId}
                  onChange={(e) => setSelectedAssignmentId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] disabled:opacity-50"
                >
                  {scope !== "SUBJECT" ? (
                    <option value="">Presensi Harian Kelas</option>
                  ) : bulkAssignments.length === 0 ? (
                    <option value="">Tidak ada mapel diampu di kelas ini</option>
                  ) : (
                    bulkAssignments.map((a) => {
                      const slot = a.schedules[0];
                      const slotText = slot
                        ? ` (${DAY_NAMES_ID[slot.dayOfWeek] ?? ""} ${slot.startTime}-${slot.endTime})`
                        : "";
                      return (
                        <option key={a.id} value={a.id}>
                          {a.subjectName}
                          {slotText}
                          {a.isScheduledNow ? " ★ Jam Aktif" : ""}
                        </option>
                      );
                    })
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Tanggal
                </label>
                <input
                  type="date"
                  value={sessionDate}
                  onChange={(e) => setSessionDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  data-tour="attendance-bulk-save-btn"
                  disabled={
                    submitBulkMutation.isPending ||
                    !classStudentsQuery.data?.length ||
                    (scope === "SUBJECT" && !selectedAssignmentId)
                  }
                   onClick={() => setConfirmBulkSave(true)}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {submitBulkMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                   Tinjau & simpan
                 </button>
               </div>
             </div>

             {scopeQuery.data && roleCode === "GURU" && (
               <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--accent)]/25 bg-[var(--accent-soft)]/50 px-4 py-2.5 text-xs">
                 <div className="flex items-center gap-2 text-[var(--text-primary)]">
                   <Clock className="h-4 w-4 text-[var(--accent)]" />
                   <span>
                     Waktu WIB: <strong>{DAY_NAMES_ID[scopeQuery.data.currentClock.isoDayOfWeek]} {scopeQuery.data.currentClock.hhmm}</strong>
                     {" • "}Menampilkan hanya {availableClassRooms.length} kelas yang Anda ampu.
                   </span>
                 </div>
                 {bulkAssignments.some((a) => a.isScheduledNow) && (
                   <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                     Jadwal Mengajar Sedang Berlangsung
                   </span>
                 )}
               </div>
             )}

             {confirmBulkSave && (
               <div role="alertdialog" aria-label="Konfirmasi penyimpanan absensi" className="flex flex-col gap-3 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)] p-4 sm:flex-row sm:items-center sm:justify-between">
                 <div>
                   <p className="font-semibold text-[var(--text-primary)]">Simpan absensi {availableClassRooms.find((item) => item.id === selectedClassId)?.name ?? "kelas"}?</p>
                   <p className="mt-1 text-sm text-[var(--text-secondary)]">{bulkStudentCount} siswa · Hadir {bulkSummary.HADIR} · Izin {bulkSummary.IZIN} · Sakit {bulkSummary.SAKIT} · Alpha {bulkSummary.ALPHA}</p>
                   {hasUnmarkedStudents && <p className="mt-1 text-sm font-medium text-amber-700 dark:text-amber-300">Sebagian siswa belum memiliki status. Periksa daftar sebelum menyimpan.</p>}
                 </div>
                 <div className="flex shrink-0 gap-2">
                   <button type="button" onClick={() => setConfirmBulkSave(false)} className="min-h-11 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-primary)]">Kembali</button>
                   <button type="button" disabled={submitBulkMutation.isPending} onClick={() => { setConfirmBulkSave(false); submitBulkMutation.mutate(); }} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-foreground)] disabled:opacity-50">
                     {submitBulkMutation.isPending && <Loader2 className="size-4 motion-safe:animate-spin" />}
                     Konfirmasi simpan
                   </button>
                 </div>
               </div>
             )}

            {/* Live Bulk Summary */}
            <div className="flex flex-wrap gap-3 text-xs font-medium">
              <span className="rounded-lg bg-emerald-500/10 px-3 py-1.5 text-[#10B981]">
                Hadir: {bulkSummary.HADIR}
              </span>
              <span className="rounded-lg bg-sky-500/10 px-3 py-1.5 text-[#0EA5E9]">
                Izin: {bulkSummary.IZIN}
              </span>
              <span className="rounded-lg bg-amber-500/10 px-3 py-1.5 text-[#F59E0B]">
                Sakit: {bulkSummary.SAKIT}
              </span>
              <span className="rounded-lg bg-red-500/10 px-3 py-1.5 text-[#EF4444]">
                Alpha: {bulkSummary.ALPHA}
              </span>
            </div>

            {classStudentsQuery.isLoading ? (
              <TableSkeleton rows={6} columns={4} />
            ) : classStudentsQuery.isError ? (
              <ErrorBanner
                message={classStudentsQuery.error.message}
                onRetry={() => classStudentsQuery.refetch()}
              />
            ) : !classStudentsQuery.data?.length ? (
              <EmptyState
                icon={<Users className="h-6 w-6" />}
                title="Belum ada siswa aktif di kelas ini"
                description="Pilih kelas lain atau tambahkan siswa ke rombongan belajar."
              />
            ) : (
              <>
                <div className="space-y-3 md:hidden">
                  {classStudentsQuery.data.map((st) => {
                    const currentStatus = statusMap[st.id] ?? "HADIR";
                    return (
                      <div
                        key={st.id}
                        className="space-y-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5"
                      >
                        <div>
                          <p className="text-sm font-semibold text-[var(--text-primary)]">
                            {st.fullName}
                          </p>
                          <p className="font-mono text-xs text-[var(--text-secondary)]">
                            NIS: {st.nis}
                          </p>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {STATUS_OPTIONS.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() =>
                                setStatusMap((prev) => ({
                                  ...prev,
                                  [st.id]: opt.value,
                                }))
                              }
                              className={cn(
                                "min-h-9 rounded-md border px-2 py-1 text-xs font-semibold transition-colors",
                                currentStatus === opt.value
                                  ? opt.activeClass
                                  : "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
                              )}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        <input
                          type="text"
                          value={notesMap[st.id] ?? ""}
                          onChange={(e) =>
                            setNotesMap((prev) => ({
                              ...prev,
                              [st.id]: e.target.value,
                            }))
                          }
                          placeholder="Keterangan opsional..."
                          className="w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="hidden overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] md:block">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-xs uppercase text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-4 py-3">NIS</th>
                      <th className="px-4 py-3">Nama Siswa</th>
                      <th className="px-4 py-3">Status Kehadiran</th>
                      <th className="px-4 py-3">Catatan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {classStudentsQuery.data.map((st) => {
                      const currentStatus = statusMap[st.id] ?? "HADIR";
                      return (
                        <tr key={st.id} className="hover:bg-[var(--bg-subtle)]/40">
                          <td className="px-4 py-3 font-mono text-xs text-[var(--text-secondary)]">
                            {st.nis}
                          </td>
                          <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                            {st.fullName}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap gap-1.5">
                              {STATUS_OPTIONS.map((opt) => (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() =>
                                    setStatusMap((prev) => ({
                                      ...prev,
                                      [st.id]: opt.value,
                                    }))
                                  }
                                  className={cn(
                                    "rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors",
                                    currentStatus === opt.value
                                      ? opt.activeClass
                                      : "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                                  )}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <input
                              type="text"
                              value={notesMap[st.id] ?? ""}
                              onChange={(e) =>
                                setNotesMap((prev) => ({
                                  ...prev,
                                  [st.id]: e.target.value,
                                }))
                              }
                              placeholder="Keterangan opsional..."
                              className="w-full min-w-[160px] rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs text-[var(--text-primary)]"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB PIKET: Event Guru Piket (Keterlambatan & E-Poin Only) */}
        {activeTab === "PIKET" && canUsePiket && (
          <div className="space-y-6">
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <ShieldAlert className="h-5 w-5 text-amber-600 dark:text-amber-400" />
                  <div>
                    <h2 className="text-sm font-bold text-[var(--text-primary)]">
                      {scopeQuery.data?.activeDutyEvent
                        ? `Event Piket Aktif: ${scopeQuery.data.activeDutyEvent.title} (${scopeQuery.data.activeDutyEvent.area})`
                        : "Mode Guru Piket & Pimpinan Sekolah"}
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Wewenang Guru Piket berfokus pada pencatatan keterlambatan siswa dan poin pelanggaran E-Poin tanpa membuka absensi kelas lain yang tidak diampu.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                recordPiketLateMutation.mutate();
              }}
              className="grid grid-cols-1 gap-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 md:grid-cols-2"
            >
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Cari & Pilih Siswa Terlambat
                </label>
                <input
                  type="text"
                  value={piketStudentSearch}
                  onChange={(e) => setPiketStudentSearch(e.target.value)}
                  placeholder="Ketik nama atau NIS siswa..."
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
                <select
                  required
                  value={piketStudentId}
                  onChange={(e) => setPiketStudentId(e.target.value)}
                  className="mt-2 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  <option value="">-- Pilih Siswa --</option>
                  {(piketStudentsQuery.data ?? []).map((stu) => (
                    <option key={stu.id} value={stu.id}>
                      {stu.fullName} ({stu.nis} • {stu.className})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Kategori E-Poin Keterlambatan
                </label>
                <select
                  value={piketCategoryId}
                  onChange={(e) => setPiketCategoryId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  {(scopeQuery.data?.lateCategories ?? []).map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      [{cat.code}] {cat.name} (-{cat.points} poin)
                    </option>
                  ))}
                </select>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)]">
                      Tanggal
                    </label>
                    <input
                      type="date"
                      required
                      value={piketDate}
                      onChange={(e) => setPiketDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)]">
                      Jam Kedatangan (WIB)
                    </label>
                    <input
                      type="time"
                      required
                      value={piketArrivalTime}
                      onChange={(e) => setPiketArrivalTime(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                    />
                  </div>
                </div>
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Alasan / Catatan Keterlambatan (Opsional)
                </label>
                <input
                  type="text"
                  value={piketNotes}
                  onChange={(e) => setPiketNotes(e.target.value)}
                  placeholder="Contoh: Terlambat masuk gerbang 20 menit karena ban bocor"
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>

              <div className="md:col-span-2 flex justify-end">
                <button
                  type="submit"
                  disabled={recordPiketLateMutation.isPending || !piketStudentId}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-foreground)] hover:opacity-90 disabled:opacity-50"
                >
                  {recordPiketLateMutation.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Catat Keterlambatan & Beri E-Poin
                </button>
              </div>
            </form>

            <div className="rounded-xl border border-emerald-500/30 bg-[var(--bg-surface)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    Antrean Absen Harian Mandiri Siswa (Masuk ke Guru Piket &amp; Wali Kelas)
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Siswa yang melakukan absen mandiri via Vermuk &amp; GPS (jendela 06:30–07:30 WIB) tercatat di sini untuk verifikasi awal Piket &amp; Wali Kelas.
                  </p>
                </div>
                <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  {selfCheckinQueueQuery.data?.records.length ?? 0} hadir mandiri
                </span>
              </div>
              <div className="mt-3 space-y-2">
                {selfCheckinQueueQuery.isLoading ? (
                  <TableSkeleton rows={2} columns={4} />
                ) : !selfCheckinQueueQuery.data?.records.length ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Belum ada data absen harian mandiri yang masuk hari ini.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--border-default)]">
                    {selfCheckinQueueQuery.data.records.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-[var(--text-primary)]">
                            {item.student?.fullName ?? "-"}{" "}
                            <span className="font-normal text-[var(--text-secondary)]">
                              ({item.student?.nis ?? "-"} • {item.className})
                            </span>
                          </p>
                          <p className="text-[var(--text-secondary)]">
                            {item.notes ?? "Absen Mandiri Vermuk + GPS"}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 font-mono">
                          {item.faceSimilarityScore !== null && (
                            <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-bold text-indigo-600 dark:text-indigo-300">
                              Skor {item.faceSimilarityScore}%
                            </span>
                          )}
                          <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                            {item.status}
                          </span>
                          <span className="text-[var(--text-secondary)]">
                            {new Date(item.updatedAt).toLocaleTimeString("id-ID", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}{" "}
                            WIB
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Riwayat Keterlambatan Piket Terbaru
              </h3>
              <div className="mt-3 space-y-2">
                {piketLateListQuery.isLoading ? (
                  <TableSkeleton rows={3} columns={4} />
                ) : !piketLateListQuery.data?.length ? (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Belum ada catatan keterlambatan piket.
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--border-default)]">
                    {piketLateListQuery.data.map((item) => {
                      const clsName =
                        item.student?.enrollments?.find((en) => en.isActive)?.classRoom?.name ?? "-";
                      return (
                        <li
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                        >
                          <div>
                            <p className="font-semibold text-[var(--text-primary)]">
                              {item.student?.fullName ?? "-"}{" "}
                              <span className="font-normal text-[var(--text-secondary)]">
                                ({item.student?.nis ?? "-"} • {clsName})
                              </span>
                            </p>
                            <p className="text-[var(--text-secondary)]">
                              {item.notes ?? item.category?.name ?? "-"}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="rounded-full bg-red-500/15 px-2.5 py-0.5 font-mono font-bold text-[#EF4444]">
                              -{item.pointsSnapshot}
                            </span>
                            <span className="font-mono text-[var(--text-secondary)]">
                              {new Date(item.occurredAt).toLocaleDateString("id-ID")}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === "PERMIT" && (
          <PermitWorkflowPanel
            roleCode={roleCode}
            isActivePiket={Boolean(scopeQuery.data?.activeDutyEvent)}
          />
        )}

        {/* TAB 2: Riwayat Sesi & Piket */}
        {activeTab === "HISTORY" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
              <input
                type="date"
                value={historyDate}
                onChange={(e) => setHistoryDate(e.target.value)}
                className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
              />
              {!isSiswa && (
                <select
                  value={historyClassId}
                  onChange={(e) => setHistoryClassId(e.target.value)}
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  <option value="">{roleCode === "GURU" ? "Semua Kelas Diampu" : "Semua Kelas"}</option>
                  {availableClassRooms.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name}
                    </option>
                  ))}
                </select>
              )}
              <select
                value={historyScope}
                onChange={(e) =>
                  setHistoryScope(e.target.value as "" | AttendanceScope)
                }
                className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
              >
                <option value="">Semua Jenis</option>
                <option value="DAILY">Harian</option>
                <option value="SUBJECT">Mata Pelajaran</option>
              </select>
            </div>

            {sessionsQuery.isLoading ? (
              <TableSkeleton rows={5} columns={5} />
            ) : sessionsQuery.isError ? (
              <ErrorBanner
                message={(sessionsQuery.error as Error).message}
                onRetry={() => sessionsQuery.refetch()}
              />
            ) : !sessionsQuery.data?.length ? (
              <EmptyState
                icon={<CalendarCheck className="h-6 w-6" />}
                title="Belum ada riwayat sesi absensi"
                description="Sesi absensi yang telah disimpan akan tampil di sini."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-xs uppercase text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-4 py-3">Tanggal</th>
                      <th className="px-4 py-3">Kelas</th>
                      <th className="px-4 py-3">Jenis</th>
                      <th className="px-4 py-3">Ringkasan</th>
                      <th className="px-4 py-3">Pencatat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {sessionsQuery.data.map((sess) => {
                      const h = sess.records.filter(
                        (r) => r.status === "HADIR",
                      ).length;
                      const i = sess.records.filter(
                        (r) => r.status === "IZIN",
                      ).length;
                      const s = sess.records.filter(
                        (r) => r.status === "SAKIT",
                      ).length;
                      const a = sess.records.filter(
                        (r) => r.status === "ALPHA",
                      ).length;

                      return (
                        <tr key={sess.id} className="hover:bg-[var(--bg-subtle)]/40">
                          <td className="px-4 py-3 font-mono text-xs text-[var(--text-primary)]">
                            {new Date(sess.date).toLocaleDateString("id-ID", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                            })}
                          </td>
                          <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                            {sess.classRoom.name}
                          </td>
                          <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                            {sess.scope === "DAILY"
                              ? "Harian"
                              : sess.teachingAssignment
                                ? sess.teachingAssignment.subject.name
                                : "Mata Pelajaran"}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs">
                            {isSiswa ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-[var(--text-primary)]">
                                  {sess.records[0]?.status ?? "-"}
                                  {sess.records[0]?.notes
                                    ? ` (${sess.records[0].notes})`
                                    : ""}
                                </span>
                                {sess.records[0]?.facePhotoUrl && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setVermukPreviewUrl({
                                        url: sess.records[0]!.facePhotoUrl!,
                                        name: sess.records[0]!.student.fullName,
                                        meta: `${sess.classRoom.name} • ${sess.records[0]?.distanceMeters ?? "-"} m`,
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:underline"
                                  >
                                    <Eye className="h-3 w-3" />
                                    Bukti Vermuk
                                  </button>
                                )}
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[var(--text-secondary)]">
                                  H:{h} • I:{i} • S:{s} • A:{a}
                                </span>
                                {sess.records.some((r) => r.facePhotoUrl) && (
                                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                    {sess.records.filter((r) => r.facePhotoUrl).length} Vermuk
                                  </span>
                                )}
                                {sess.records
                                  .filter((r) => Boolean(r.facePhotoUrl))
                                  .slice(0, 3)
                                  .map((r) => (
                                    <button
                                      key={r.id}
                                      type="button"
                                      onClick={() =>
                                        setVermukPreviewUrl({
                                          url: r.facePhotoUrl!,
                                          name: r.student.fullName,
                                          meta: `${sess.classRoom.name} • ${r.distanceMeters ?? "-"} m`,
                                        })
                                      }
                                      className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] px-1.5 py-0.5 text-[10px] text-[var(--accent)] hover:bg-[var(--bg-subtle)]"
                                    >
                                      <Eye className="h-2.5 w-2.5" />
                                      {r.student.fullName.split(" ")[0]}
                                    </button>
                                  ))}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                            {sess.recordedByUser.displayName ?? sess.recordedByUser.username}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Rekap Semester */}
        {activeTab === "ANALYTICS" && (
          <div className="space-y-6">
            {!isSiswa && (
              <div className="flex items-center gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  Filter Kelas:
                </label>
                <select
                  value={analyticsClassId}
                  onChange={(e) => setAnalyticsClassId(e.target.value)}
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  <option value="">{roleCode === "GURU" ? "Semua Kelas Diampu" : "Semua Kelas"}</option>
                  {availableClassRooms.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {analyticsQuery.isLoading ? (
              <TableSkeleton rows={4} columns={4} />
            ) : analyticsQuery.isError ? (
              <ErrorBanner
                message={(analyticsQuery.error as Error).message}
                onRetry={() => analyticsQuery.refetch()}
              />
            ) : analyticsQuery.data ? (
              <>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <SemesterStatCard
                    title="Semester 1 (Ganjil)"
                    stats={analyticsQuery.data.bySemester.semester1}
                  />
                  <SemesterStatCard
                    title="Semester 2 (Genap)"
                    stats={analyticsQuery.data.bySemester.semester2}
                  />
                </div>

                {!isSiswa && analyticsQuery.data.absenceDetail && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                    <div>
                      <p className="text-xs font-medium text-[var(--text-secondary)]">
                        Ringkasan Ketidakhadiran (Izin / Sakit / Alpha)
                      </p>
                      <p className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
                        {analyticsQuery.data.absenceDetail.totalIzinSakitAlpha}{" "}
                        Izin/Sakit/Alpha
                        {analyticsQuery.data.absenceDetail.byClass[0]
                          ? ` • Terbanyak: ${analyticsQuery.data.absenceDetail.byClass[0].className} (${analyticsQuery.data.absenceDetail.byClass[0].total})`
                          : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAbsenceDetailModal(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white transition-colors"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Lihat Detail Kelas
                    </button>
                  </div>
                )}

                {analyticsQuery.data.students &&
                  analyticsQuery.data.students.length > 0 && (
                    <div className="overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-xs uppercase text-[var(--text-secondary)]">
                          <tr>
                            <th className="px-4 py-3">NIS</th>
                            <th className="px-4 py-3">Nama Siswa</th>
                            <th className="px-4 py-3 text-center">Hadir</th>
                            <th className="px-4 py-3 text-center">Izin</th>
                            <th className="px-4 py-3 text-center">Sakit</th>
                            <th className="px-4 py-3 text-center">Alpha</th>
                            <th className="px-4 py-3 text-right">Persentase</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-default)]">
                          {analyticsQuery.data.students.map((st) => (
                            <tr
                              key={st.studentId}
                              className="hover:bg-[var(--bg-subtle)]/40"
                            >
                              <td className="px-4 py-3 font-mono text-xs text-[var(--text-secondary)]">
                                {st.nis}
                              </td>
                              <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                                {st.fullName}
                              </td>
                              <td className="px-4 py-3 text-center font-mono text-[#10B981]">
                                {st.hadir}
                              </td>
                              <td className="px-4 py-3 text-center font-mono text-[#0EA5E9]">
                                {st.izin}
                              </td>
                              <td className="px-4 py-3 text-center font-mono text-[#F59E0B]">
                                {st.sakit}
                              </td>
                              <td className="px-4 py-3 text-center font-mono text-[#EF4444]">
                                {st.alpha}
                              </td>
                              <td className="px-4 py-3 text-right font-mono font-bold text-[var(--text-primary)]">
                                {st.percentage}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                {analyticsQuery.data.overall.total === 0 && (
                  <EmptyState
                    icon={<ClipboardCheck className="h-6 w-6" />}
                    title="Belum ada data kehadiran"
                    description="Statistik kehadiran semester akan muncul setelah sesi absensi dicatat."
                  />
                )}
              </>
            ) : null}
          </div>
        )}

        {/* TAB 4: Rekap Mapel per Bulan */}
        {activeTab === "SUBJECT_MONTHLY" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
              {!isSiswa && (
                <select
                  aria-label="Filter Kelas Mapel"
                  value={analyticsClassId}
                  onChange={(e) => setAnalyticsClassId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] sm:w-auto"
                >
                  <option value="">{roleCode === "GURU" ? "Semua Kelas Diampu" : "Semua Kelas"}</option>
                  {availableClassRooms.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name}
                    </option>
                  ))}
                </select>
              )}
              <select
                aria-label="Filter Bulan"
                value={subjectMonthFilter}
                onChange={(e) => setSubjectMonthFilter(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] sm:w-auto"
              >
                <option value="">Semua Bulan</option>
                {availableSubjectMonths.map((m) => (
                  <option key={m.monthKey} value={m.monthKey}>
                    {m.monthLabel}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter Mata Pelajaran"
                value={subjectCodeFilter}
                onChange={(e) => setSubjectCodeFilter(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] sm:w-auto"
              >
                <option value="">Semua Mata Pelajaran</option>
                {availableSubjects.map((sub) => (
                  <option key={sub.subjectCode} value={sub.subjectCode}>
                    {sub.subjectName} ({sub.subjectCode})
                  </option>
                ))}
              </select>
            </div>

            {analyticsQuery.isLoading ? (
              <TableSkeleton rows={4} columns={6} />
            ) : analyticsQuery.isError ? (
              <ErrorBanner
                message={(analyticsQuery.error as Error).message}
                onRetry={() => analyticsQuery.refetch()}
              />
            ) : filteredMonthlySubjects.length === 0 ? (
              <EmptyState
                icon={<BookOpen className="h-6 w-6" />}
                title="Belum ada rekap absensi per mata pelajaran"
                description="Rekap bulanan akan muncul setelah sesi absensi bertipe Mata Pelajaran dicatat."
              />
            ) : (
              <>
                {/* Mobile Card View */}
                <div className="space-y-3 md:hidden">
                  {filteredMonthlySubjects.map((row) => (
                    <div
                      key={`${row.monthKey}-${row.subjectCode}`}
                      className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2 border-b border-[var(--border-default)] pb-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-[var(--text-secondary)]">
                            {row.monthLabel}
                          </p>
                          <p className="mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
                            {row.subjectName}
                          </p>
                          <span className="mt-1 inline-block rounded bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">
                            {row.subjectCode}
                          </span>
                        </div>
                        <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2.5 py-1 font-mono text-xs font-bold text-[var(--accent)]">
                          {row.percentage}%
                        </span>
                      </div>

                      <div className="grid grid-cols-5 gap-1.5 text-center">
                        <div className="rounded-lg bg-emerald-500/10 p-2">
                          <p className="font-mono text-sm font-bold text-[#10B981]">
                            {row.hadir}
                          </p>
                          <p className="text-[10px] text-[var(--text-secondary)]">
                            Hadir
                          </p>
                        </div>
                        <div className="rounded-lg bg-sky-500/10 p-2">
                          <p className="font-mono text-sm font-bold text-[#0EA5E9]">
                            {row.izin}
                          </p>
                          <p className="text-[10px] text-[var(--text-secondary)]">
                            Izin
                          </p>
                        </div>
                        <div className="rounded-lg bg-amber-500/10 p-2">
                          <p className="font-mono text-sm font-bold text-[#F59E0B]">
                            {row.sakit}
                          </p>
                          <p className="text-[10px] text-[var(--text-secondary)]">
                            Sakit
                          </p>
                        </div>
                        <div className="rounded-lg bg-red-500/10 p-2">
                          <p className="font-mono text-sm font-bold text-[#EF4444]">
                            {row.alpha}
                          </p>
                          <p className="text-[10px] text-[var(--text-secondary)]">
                            Alpha
                          </p>
                        </div>
                        <div className="rounded-lg bg-[var(--bg-subtle)] p-2">
                          <p className="font-mono text-sm font-bold text-[var(--text-primary)]">
                            {row.total}
                          </p>
                          <p className="text-[10px] text-[var(--text-secondary)]">
                            Total
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table View */}
                <div className="hidden overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] md:block">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-xs uppercase text-[var(--text-secondary)]">
                      <tr>
                        <th className="px-4 py-3">Bulan</th>
                        <th className="px-4 py-3">Kode</th>
                        <th className="px-4 py-3">Mata Pelajaran</th>
                        <th className="px-4 py-3 text-center">Hadir</th>
                        <th className="px-4 py-3 text-center">Izin</th>
                        <th className="px-4 py-3 text-center">Sakit</th>
                        <th className="px-4 py-3 text-center">Alpha</th>
                        <th className="px-4 py-3 text-center">Total</th>
                        <th className="px-4 py-3 text-right">Persentase</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-default)]">
                      {filteredMonthlySubjects.map((row) => (
                        <tr
                          key={`${row.monthKey}-${row.subjectCode}`}
                          className="hover:bg-[var(--bg-subtle)]/40"
                        >
                          <td className="px-4 py-3 text-xs font-medium text-[var(--text-secondary)]">
                            {row.monthLabel}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-[var(--text-secondary)]">
                            {row.subjectCode}
                          </td>
                          <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                            {row.subjectName}
                          </td>
                          <td className="px-4 py-3 text-center font-mono text-[#10B981]">
                            {row.hadir}
                          </td>
                          <td className="px-4 py-3 text-center font-mono text-[#0EA5E9]">
                            {row.izin}
                          </td>
                          <td className="px-4 py-3 text-center font-mono text-[#F59E0B]">
                            {row.sakit}
                          </td>
                          <td className="px-4 py-3 text-center font-mono text-[#EF4444]">
                            {row.alpha}
                          </td>
                          <td className="px-4 py-3 text-center font-mono text-[var(--text-primary)]">
                            {row.total}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-[var(--text-primary)]">
                            {row.percentage}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {showAbsenceDetailModal && analyticsQuery.data?.absenceDetail && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Detail Ketidakhadiran Per Kelas"
          >
            <div className="max-h-[85vh] w-full max-w-3xl overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xl">
              <div className="flex items-center justify-between border-b border-[var(--border-default)] px-5 py-4">
                <div>
                  <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
                    Detail Kelas Terbanyak (Izin / Sakit / Alpha)
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Total: {analyticsQuery.data.absenceDetail.totalIzinSakitAlpha} kasus (Izin:{" "}
                    {analyticsQuery.data.absenceDetail.izinCount} • Sakit:{" "}
                    {analyticsQuery.data.absenceDetail.sakitCount} • Alpha:{" "}
                    {analyticsQuery.data.absenceDetail.alphaCount})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAbsenceDetailModal(false)}
                  className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="max-h-[65vh] overflow-auto p-5">
                {analyticsQuery.data.absenceDetail.byClass.length === 0 ? (
                  <EmptyState
                    title="Tidak ada ketidakhadiran"
                    description="Belum ada siswa dengan status Izin, Sakit, atau Alpha."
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
                      {analyticsQuery.data.absenceDetail.byClass.map((cls, idx) => (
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

        {vermukPreviewUrl && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
            <div className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-xl">
              <div className="flex items-center justify-between gap-2 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    Bukti Verifikasi Muka — {vermukPreviewUrl.name}
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {vermukPreviewUrl.meta}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setVermukPreviewUrl(null)}
                  className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={vermukPreviewUrl.url}
                alt={`Bukti Vermuk ${vermukPreviewUrl.name}`}
                className="max-h-[60vh] w-full rounded-xl border border-[var(--border-default)] object-contain"
              />
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
