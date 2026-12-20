"use client";

import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatRoleLabel, type ModuleCode, type RoleCode } from "@/lib/enums";
import {
  Building2,
  CalendarRange,
  CheckCircle2,
  History,
  Loader2,
  Lock,
  MapPin,
  Plus,
  Save,
} from "lucide-react";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { PageHeroHeader } from "@/components/layout/PageHeroHeader";
import {
  CardSkeleton,
  ErrorBanner,
  TableSkeleton,
  toast,
} from "@/components/ui/states";
import { cn } from "@/lib/utils";

interface SchoolSettingData {
  id: string;
  schoolName: string;
  npsn: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  principalName: string | null;
  principalNip: string | null;
  epoinResetPolicy: "RESET_ANNUAL" | "CARRY_OVER";
  defaultAccent: "indigo" | "emerald" | "sky" | "amber" | "rose";
  schoolLatitude?: number;
  schoolLongitude?: number;
  attendanceRadiusMeters?: number;
  requireFaceVerification?: boolean;
  requireGeofence?: boolean;
  attendanceDeadlineTime?: string;
  autoNotifyAbsentAfterDeadline?: boolean;
  selfCheckinOpenTime?: string;
  selfCheckinCloseTime?: string;
  enforceSelfCheckinWindow?: boolean;
}

interface SemesterItem {
  id: string;
  number: number;
  name: string;
  isActive: boolean;
}

interface AcademicYearItem {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
  semesters: SemesterItem[];
}

interface AuditLogItem {
  id: string;
  actorRole: RoleCode;
  actorName?: string;
  module: ModuleCode;
  action: string;
  entityType: string;
  entityId: string;
  ipAddress: string | null;
  createdAt: string;
  actorUser: { username: string; roleCode: RoleCode } | null;
}

const ALL_MODULES: ModuleCode[] = [
  "AUTH",
  "DASHBOARD",
  "STUDENTS",
  "TEACHERS",
  "EPOIN",
  "ATTENDANCE",
  "CBT",
  "EJOURNAL",
  "ERAPOR",
  "ESURAT",
  "BUKU_INDUK",
  "NOTIFICATIONS",
  "USERS_ROLES",
  "SETTINGS",
  "REPORTS",
] as unknown as ModuleCode[];

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const { data: sessionData, isLoading: loadingSession } = useWorkspaceSession();
  const roleCode = sessionData?.data?.roleCode ?? sessionData?.data?.user?.roleCode;
  const isAdmin = roleCode === "ADMIN";
  const canAccessSettings = roleCode === "ADMIN" || roleCode === "STAF_TU";

  const [activeTab, setActiveTab] = useState<"SCHOOL" | "ACADEMIC" | "AUDIT">(
    "SCHOOL",
  );

  // School form
  const [schoolName, setSchoolName] = useState("");
  const [npsn, setNpsn] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [principalName, setPrincipalName] = useState("");
  const [principalNip, setPrincipalNip] = useState("");
  const [epoinPolicy, setEpoinPolicy] = useState<"RESET_ANNUAL" | "CARRY_OVER">(
    "RESET_ANNUAL",
  );
  const [defaultAccent, setDefaultAccent] = useState<
    "indigo" | "emerald" | "sky" | "amber" | "rose"
  >("indigo");
  const [schoolLatitude, setSchoolLatitude] = useState<string>("-6.2868493");
  const [schoolLongitude, setSchoolLongitude] = useState<string>("106.8756049");
  const [attendanceRadiusMeters, setAttendanceRadiusMeters] =
    useState<number>(150);
  const [requireFaceVerification, setRequireFaceVerification] =
    useState<boolean>(true);
  const [requireGeofence, setRequireGeofence] = useState<boolean>(true);
  const [attendanceDeadlineTime, setAttendanceDeadlineTime] =
    useState<string>("07:15");
  const [autoNotifyAbsentAfterDeadline, setAutoNotifyAbsentAfterDeadline] =
    useState<boolean>(true);
  const [selfCheckinOpenTime, setSelfCheckinOpenTime] =
    useState<string>("06:30");
  const [selfCheckinCloseTime, setSelfCheckinCloseTime] =
    useState<string>("07:30");
  const [enforceSelfCheckinWindow, setEnforceSelfCheckinWindow] =
    useState<boolean>(true);

  // Academic year form
  const [newYearName, setNewYearName] = useState("");
  const [newYearStart, setNewYearStart] = useState("");
  const [newYearEnd, setNewYearEnd] = useState("");

  // Audit filters
  const [auditModule, setAuditModule] = useState("");
  const [auditPage, setAuditPage] = useState(1);

  const {
    data: schoolData,
    isLoading: loadingSchool,
    error: schoolError,
  } = useQuery<{ success: boolean; data: SchoolSettingData }>({
    queryKey: ["settings-school"],
    enabled: canAccessSettings,
    queryFn: async () => {
      const res = await fetch("/api/v1/settings/school");
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memuat profil sekolah");
      }
      return json;
    },
  });

  useEffect(() => {
    const d = schoolData?.data;
    if (d) {
      setSchoolName(d.schoolName ?? "");
      setNpsn(d.npsn ?? "");
      setAddress(d.address ?? "");
      setPhone(d.phone ?? "");
      setEmail(d.email ?? "");
      setPrincipalName(d.principalName ?? "");
      setPrincipalNip(d.principalNip ?? "");
      setEpoinPolicy(d.epoinResetPolicy ?? "RESET_ANNUAL");
      setDefaultAccent(d.defaultAccent ?? "indigo");
      setSchoolLatitude(String(d.schoolLatitude ?? -6.2868493));
      setSchoolLongitude(String(d.schoolLongitude ?? 106.8756049));
      setAttendanceRadiusMeters(d.attendanceRadiusMeters ?? 150);
      setRequireFaceVerification(d.requireFaceVerification ?? true);
      setRequireGeofence(d.requireGeofence ?? true);
      setAttendanceDeadlineTime(d.attendanceDeadlineTime ?? "07:15");
      setAutoNotifyAbsentAfterDeadline(d.autoNotifyAbsentAfterDeadline ?? true);
      setSelfCheckinOpenTime(d.selfCheckinOpenTime ?? "06:30");
      setSelfCheckinCloseTime(d.selfCheckinCloseTime ?? "07:30");
      setEnforceSelfCheckinWindow(d.enforceSelfCheckinWindow ?? true);
    }
  }, [schoolData]);

  const { data: yearsData, isLoading: loadingYears } = useQuery<{
    success: boolean;
    data: AcademicYearItem[];
  }>({
    queryKey: ["settings-academic-years"],
    enabled: canAccessSettings && activeTab === "ACADEMIC",
    queryFn: async () => {
      const res = await fetch("/api/v1/settings/academic-years");
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memuat tahun ajaran");
      }
      return json;
    },
  });

  const { data: auditData, isLoading: loadingAudit } = useQuery<{
    success: boolean;
    data: AuditLogItem[];
    meta: { page: number; totalPages: number; total: number };
  }>({
    queryKey: ["settings-audit-logs", auditModule, auditPage],
    enabled: isAdmin && activeTab === "AUDIT",
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(auditPage),
        limit: "20",
      });
      if (auditModule) params.set("module", auditModule);
      const res = await fetch(
        `/api/v1/settings/audit-logs?${params.toString()}`,
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memuat audit log");
      }
      return json;
    },
  });

  const saveSchoolMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/v1/settings/school", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          schoolName,
          npsn: npsn || null,
          address: address || null,
          phone: phone || null,
          email: email || null,
          principalName: principalName || null,
          principalNip: principalNip || null,
          epoinResetPolicy: epoinPolicy,
          defaultAccent,
          schoolLatitude: Number(schoolLatitude),
          schoolLongitude: Number(schoolLongitude),
          attendanceRadiusMeters: Number(attendanceRadiusMeters),
          requireFaceVerification,
          requireGeofence,
          attendanceDeadlineTime,
          autoNotifyAbsentAfterDeadline,
          selfCheckinOpenTime,
          selfCheckinCloseTime,
          enforceSelfCheckinWindow,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal menyimpan pengaturan");
      }
      return json;
    },
    onSuccess: () => {
      toast.success("Pengaturan sekolah berhasil disimpan");
      queryClient.invalidateQueries({ queryKey: ["settings-school"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const createYearMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/v1/settings/academic-years", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newYearName,
          startDate: new Date(newYearStart).toISOString(),
          endDate: new Date(newYearEnd).toISOString(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal membuat tahun ajaran");
      }
      return json;
    },
    onSuccess: () => {
      toast.success("Tahun ajaran berhasil dibuat");
      setNewYearName("");
      setNewYearStart("");
      setNewYearEnd("");
      queryClient.invalidateQueries({ queryKey: ["settings-academic-years"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const activateMutation = useMutation({
    mutationFn: async (payload: { yearId: string; semesterId?: string }) => {
      const res = await fetch(
        `/api/v1/settings/academic-years/${payload.yearId}/activate`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ semesterId: payload.semesterId }),
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal mengaktifkan semester");
      }
      return json;
    },
    onSuccess: () => {
      toast.success("Tahun ajaran & semester aktif diperbarui");
      queryClient.invalidateQueries({ queryKey: ["settings-academic-years"] });
      queryClient.invalidateQueries({ queryKey: ["auth-me"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <AppShell
      breadcrumbs={[
        { label: "Dashboard", href: "/" },
        { label: "Pengaturan Sistem" },
      ]}
    >
      <div className="mx-auto max-w-[96rem] space-y-6">
        <PageHeroHeader
          icon={Building2}
          eyebrow="Sistem & Konfigurasi"
          title="Pengaturan Sistem & Audit Log"
          description="Konfigurasi profil sekolah, geofence & verifikasi muka absensi, kebijakan E-Poin, tahun ajaran aktif, dan jejak audit sistem."
        />

        {loadingSession ? (
          <CardSkeleton />
        ) : roleCode && !canAccessSettings ? (
          <ErrorBanner
            title="Akses Terbatas"
            message="Pengaturan Sistem hanya dapat diakses oleh Administrator (kelola penuh) atau Staf TU (mode baca saja). Untuk mengelola Event Piket, buka menu Event Piket."
          />
        ) : (
          <>
            {!isAdmin && (
              <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-3 text-xs font-medium text-[var(--text-primary)]">
                <Lock className="h-4 w-4 shrink-0 text-[#D97706]" />
                <span>
                  Mode Baca Saja (Staf TU): Anda dapat meninjau konfigurasi sekolah dan tahun ajaran, namun perubahan hanya dapat dilakukan oleh Administrator.
                </span>
              </div>
            )}

        <div role="tablist" aria-label="Tab pengaturan sistem" className="flex flex-wrap gap-2 border-b border-[var(--border-default)] pb-3">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "SCHOOL"}
            onClick={() => setActiveTab("SCHOOL")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium",
              activeTab === "SCHOOL"
                ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]",
            )}
          >
            <Building2 className="h-4 w-4" />
            Profil Sekolah & E-Poin
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "ACADEMIC"}
            onClick={() => setActiveTab("ACADEMIC")}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium",
              activeTab === "ACADEMIC"
                ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]",
            )}
          >
            <CalendarRange className="h-4 w-4" />
            Tahun Ajaran & Semester
          </button>
          {isAdmin && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "AUDIT"}
              onClick={() => setActiveTab("AUDIT")}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium",
                activeTab === "AUDIT"
                  ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]",
              )}
            >
              <History className="h-4 w-4" />
              Audit Log (Read-Only)
            </button>
          )}
        </div>

        {activeTab === "SCHOOL" && (
          <>
            {schoolError && (
              <ErrorBanner message={(schoolError as Error).message} />
            )}
            {loadingSchool ? (
              <CardSkeleton />
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!isAdmin) return;
                  saveSchoolMutation.mutate();
                }}
                className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6"
              >
                <fieldset disabled={!isAdmin} className="space-y-4 disabled:opacity-85">
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Nama Sekolah
                    </label>
                    <input
                      required
                      value={schoolName}
                      onChange={(e) => setSchoolName(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      NPSN
                    </label>
                    <input
                      value={npsn}
                      onChange={(e) => setNpsn(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Nama Kepala Sekolah
                    </label>
                    <input
                      value={principalName}
                      onChange={(e) => setPrincipalName(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      NIP Kepala Sekolah
                    </label>
                    <input
                      value={principalNip}
                      onChange={(e) => setPrincipalNip(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Email Sekolah
                    </label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Telepon
                    </label>
                    <input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Alamat Lengkap
                    </label>
                    <textarea
                      rows={2}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Kebijakan Reset E-Poin
                    </label>
                    <select
                      value={epoinPolicy}
                      onChange={(e) =>
                        setEpoinPolicy(
                          e.target.value as "RESET_ANNUAL" | "CARRY_OVER",
                        )
                      }
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                    >
                      <option value="RESET_ANNUAL">
                        Reset Tahunan (Setiap Tahun Ajaran Baru)
                      </option>
                      <option value="CARRY_OVER">
                        Akumulasi Berkelanjutan (Carry Over)
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Tema Aksen Default
                    </label>
                    <select
                      value={defaultAccent}
                      onChange={(e) =>
                        setDefaultAccent(
                          e.target.value as
                            | "indigo"
                            | "emerald"
                            | "sky"
                            | "amber"
                            | "rose",
                        )
                      }
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                    >
                      <option value="indigo">Indigo</option>
                      <option value="emerald">Emerald</option>
                      <option value="sky">Sky</option>
                      <option value="amber">Amber</option>
                      <option value="rose">Rose</option>
                    </select>
                  </div>
                </div>

                {/* Geofence Radius & Vermuk Absensi */}
                <div className="mt-6 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
                        <MapPin className="h-4 w-4 text-[var(--accent)]" />
                        Geofence Area Sekolah & Verifikasi Muka (Vermuk)
                      </h4>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                        Membatasi absensi siswa agar hanya bisa dilakukan di dalam radius kampus SMK Nusantara Jakarta.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (!navigator.geolocation) {
                            toast.error("Browser tidak mendukung geolokasi");
                            return;
                          }
                          navigator.geolocation.getCurrentPosition(
                            (pos) => {
                              setSchoolLatitude(pos.coords.latitude.toFixed(7));
                              setSchoolLongitude(pos.coords.longitude.toFixed(7));
                              toast.success("Koordinat perangkat saat ini diterapkan");
                            },
                            (err) => {
                              toast.error(`Gagal mengambil lokasi: ${err.message}`);
                            },
                            { enableHighAccuracy: true, timeout: 10000 },
                          );
                        }}
                        className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                      >
                        Gunakan Lokasi Perangkat Saat Ini
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSchoolLatitude("-6.2868493");
                          setSchoolLongitude("106.8756049");
                          setAttendanceRadiusMeters(150);
                          toast.info("Koordinat direset ke SMK Nusantara Jakarta (150 m)");
                        }}
                        className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                      >
                        Reset ke Koordinat SMK Nusantara Jakarta
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 grid gap-4 md:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        Latitude Pusat Sekolah
                      </label>
                      <input
                        type="number"
                        step="0.0000001"
                        value={schoolLatitude}
                        onChange={(e) => setSchoolLatitude(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        Longitude Pusat Sekolah
                      </label>
                      <input
                        type="number"
                        step="0.0000001"
                        value={schoolLongitude}
                        onChange={(e) => setSchoolLongitude(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        Radius Diizinkan (Meter: 20–5000)
                      </label>
                      <input
                        type="number"
                        min={20}
                        max={5000}
                        value={attendanceRadiusMeters}
                        onChange={(e) =>
                          setAttendanceRadiusMeters(Number(e.target.value))
                        }
                        className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        Batas Jadwal Absen Harian (WIB)
                      </label>
                      <input
                        type="time"
                        value={attendanceDeadlineTime}
                        onChange={(e) => setAttendanceDeadlineTime(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        Jam Buka Absen Mandiri (WIB)
                      </label>
                      <input
                        type="time"
                        value={selfCheckinOpenTime}
                        onChange={(e) => setSelfCheckinOpenTime(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                        Jam Tutup Absen Mandiri (WIB)
                      </label>
                      <input
                        type="time"
                        value={selfCheckinCloseTime}
                        onChange={(e) => setSelfCheckinCloseTime(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                      />
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-6">
                    <label className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        checked={enforceSelfCheckinWindow}
                        onChange={(e) =>
                          setEnforceSelfCheckinWindow(e.target.checked)
                        }
                        className="h-4 w-4 rounded border-[var(--border-default)]"
                      />
                      Terapkan Jendela Waktu Absen Mandiri (Default 06:30–07:30 WIB)
                    </label>
                    <label className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        checked={requireGeofence}
                        onChange={(e) => setRequireGeofence(e.target.checked)}
                        className="h-4 w-4 rounded border-[var(--border-default)]"
                      />
                      Wajibkan Lokasi Dalam Radius Sekolah (GPS Geofence)
                    </label>
                    <label className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        checked={requireFaceVerification}
                        onChange={(e) =>
                          setRequireFaceVerification(e.target.checked)
                        }
                        className="h-4 w-4 rounded border-[var(--border-default)]"
                      />
                      Wajibkan Verifikasi Muka (Kamera Langsung / Vermuk)
                    </label>
                    <label className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        checked={autoNotifyAbsentAfterDeadline}
                        onChange={(e) =>
                          setAutoNotifyAbsentAfterDeadline(e.target.checked)
                        }
                        className="h-4 w-4 rounded border-[var(--border-default)]"
                      />
                      Notifikasi Otomatis Edu-Info Centre jika Melewati Batas Absen
                    </label>
                  </div>
                </div>

                </fieldset>

                {isAdmin && (
                  <div className="mt-6 flex justify-end">
                    <button
                      type="submit"
                      disabled={saveSchoolMutation.isPending}
                      className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
                    >
                      {saveSchoolMutation.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4" />
                      )}
                      Simpan Pengaturan
                    </button>
                  </div>
                )}
              </form>
            )}
          </>
        )}

        {activeTab === "ACADEMIC" && (
          <div className="space-y-6">
            {isAdmin && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createYearMutation.mutate();
              }}
              className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5"
            >
              <h3 className="mb-3 text-sm font-bold text-[var(--text-primary)]">
                Tambah Tahun Ajaran Baru
              </h3>
              <div className="grid gap-3 sm:grid-cols-4">
                <input
                  required
                  placeholder="2027/2028"
                  value={newYearName}
                  onChange={(e) => setNewYearName(e.target.value)}
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
                <input
                  required
                  type="date"
                  value={newYearStart}
                  onChange={(e) => setNewYearStart(e.target.value)}
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
                <input
                  required
                  type="date"
                  value={newYearEnd}
                  onChange={(e) => setNewYearEnd(e.target.value)}
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
                <button
                  type="submit"
                  disabled={createYearMutation.isPending}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  Tambah
                </button>
              </div>
            </form>
            )}

            {loadingYears ? (
              <CardSkeleton />
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {(yearsData?.data ?? []).map((yr) => (
                  <div
                    key={yr.id}
                    className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-lg font-bold text-[var(--text-primary)]">
                          Tahun Ajaran {yr.name}
                        </h4>
                        <p className="font-mono text-xs text-[var(--text-secondary)]">
                          {new Date(yr.startDate).toLocaleDateString("id-ID")} –{" "}
                          {new Date(yr.endDate).toLocaleDateString("id-ID")}
                        </p>
                      </div>
                      {yr.isActive && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Aktif
                        </span>
                      )}
                    </div>

                    <div className="mt-4 space-y-2">
                      {yr.semesters.map((sem) => (
                        <div
                          key={sem.id}
                          className="flex items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2"
                        >
                          <span className="text-xs font-medium text-[var(--text-primary)]">
                            Semester {sem.number} ({sem.name})
                          </span>
                          {sem.isActive ? (
                            <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                              Semester Aktif
                            </span>
                          ) : isAdmin ? (
                            <button
                              type="button"
                              disabled={activateMutation.isPending}
                              onClick={() =>
                                activateMutation.mutate({
                                  yearId: yr.id,
                                  semesterId: sem.id,
                                })
                              }
                              className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)]"
                            >
                              Aktifkan
                            </button>
                          ) : (
                            <span className="text-[11px] text-[var(--text-muted)]">
                              Tidak Aktif
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === "AUDIT" && isAdmin && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <select
                value={auditModule}
                onChange={(e) => {
                  setAuditModule(e.target.value);
                  setAuditPage(1);
                }}
                className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)]"
              >
                <option value="">Semua Modul</option>
                {ALL_MODULES.filter((m) => String(m) !== "AUTH").map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>

              <span className="font-mono text-xs text-[var(--text-secondary)]">
                Total: {auditData?.meta?.total ?? 0} entri (Immutable)
              </span>
            </div>

            {loadingAudit ? (
              <TableSkeleton rows={6} columns={5} />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/50">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Waktu</th>
                      <th className="px-4 py-3 font-semibold">Aktor</th>
                      <th className="px-4 py-3 font-semibold">Modul</th>
                      <th className="px-4 py-3 font-semibold">Aksi</th>
                      <th className="px-4 py-3 font-semibold">Entitas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {(auditData?.data ?? []).map((log) => (
                      <tr key={log.id} className="hover:bg-[var(--bg-subtle)]/40">
                        <td className="px-4 py-2.5 font-mono text-[11px] text-[var(--text-secondary)]">
                          {new Date(log.createdAt).toLocaleString("id-ID")}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {log.actorName ??
                                (log.actorRole === "ADMIN"
                                  ? "Administrator"
                                  : "System")}
                            </span>
                            <span className="inline-flex rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                              {formatRoleLabel(log.actorRole)}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono">{log.module}</td>
                        <td className="px-4 py-2.5 font-mono font-semibold text-[var(--accent)]">
                          {log.action}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-[var(--text-secondary)]">
                          {log.entityType}:{log.entityId.slice(0, 10)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {auditData?.meta && auditData.meta.totalPages > 1 && (
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={auditPage <= 1}
                  onClick={() => setAuditPage((p) => p - 1)}
                  className="rounded-lg border border-[var(--border-default)] px-3 py-1.5 text-xs disabled:opacity-40"
                >
                  Sebelumnya
                </button>
                <span className="px-2 py-1.5 font-mono text-xs text-[var(--text-secondary)]">
                  Hal {auditPage} / {auditData.meta.totalPages}
                </span>
                <button
                  type="button"
                  disabled={auditPage >= auditData.meta.totalPages}
                  onClick={() => setAuditPage((p) => p + 1)}
                  className="rounded-lg border border-[var(--border-default)] px-3 py-1.5 text-xs disabled:opacity-40"
                >
                  Berikutnya
                </button>
              </div>
            )}
          </div>
        )}
          </>
        )}
      </div>
    </AppShell>
  );
}
