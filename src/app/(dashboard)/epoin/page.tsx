"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  ApprovalStatus,
  GuidanceTier,
  PointType,
  RoleCode,
  SanctionStatus,
} from "@/lib/enums";
import {
  Award,
  CheckCircle2,
  ClipboardList,
  Clock,
  Loader2,
  Plus,
  Scale,
  Search,
  ShieldAlert,
  Trophy,
  UserCheck,
  X,
  XCircle,
} from "lucide-react";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { PageHeroHeader } from "@/components/layout/PageHeroHeader";
import { EpoinGaugeCard } from "@/components/dashboard/EpoinGaugeCard";
import { PdfDownloadButton } from "@/components/shared/PdfDownloadButton";
import {
  EmptyState,
  ErrorBanner,
  TableSkeleton,
  toast,
} from "@/components/ui/states";
import { cn } from "@/lib/utils";

type EpoinTab =
  | "LEDGER"
  | "APPROVALS"
  | "APPEALS"
  | "SANCTIONS"
  | "CATEGORIES"
  | "LEADERBOARD";

interface PointAppealItem {
  id: string;
  pointRecordId: string;
  studentId: string;
  studentName: string;
  studentNis: string;
  className: string | null;
  categoryCode: string;
  categoryName: string;
  pointType?: PointType;
  points: number;
  occurredAt: string;
  recordStatus: ApprovalStatus;
  reason: string;
  evidenceUrl: string | null;
  status: ApprovalStatus;
  reviewNotes: string | null;
  reviewedAt: string | null;
  reviewedByUsername: string | null;
  reviewedByUser?: {
    id: string;
    username: string;
    roleCode?: RoleCode;
    displayName: string;
  } | null;
  createdAt: string;
}

interface PointCategoryItem {
  id: string;
  code: string;
  name: string;
  type: PointType;
  points: number;
  description: string | null;
  isActive: boolean;
}

interface PointRecordItem {
  id: string;
  studentId: string;
  type: PointType;
  pointsSnapshot: number;
  occurredAt: string;
  notes: string | null;
  evidenceUrl: string | null;
  status: ApprovalStatus;
  student: {
    id: string;
    nis: string;
    fullName: string;
    enrollments: Array<{ classRoom: { id: string; name: string } }>;
  };
  category: {
    id: string;
    code: string;
    name: string;
    type: PointType;
    points: number;
  };
  recordedByUser: {
    id: string;
    username: string;
    roleCode: RoleCode;
    displayName?: string;
  };
  approvedByUser: {
    id: string;
    username: string;
    roleCode?: RoleCode;
    displayName?: string;
  } | null;
}

interface StudentEpoinSummary {
  student: {
    id: string;
    nis: string;
    fullName: string;
    className: string | null;
  };
  netScore: number;
  achievementTotal: number;
  violationTotal: number;
  guidanceTier: GuidanceTier;
  activeSanctions: Array<{
    id: string;
    tier: GuidanceTier;
    netScoreAtTrigger: number;
    status: SanctionStatus;
    guidanceNotes: string | null;
    createdAt: string;
  }>;
}

interface SanctionCaseItem {
  id: string;
  studentId: string;
  tier: GuidanceTier;
  netScoreAtTrigger: number;
  status: SanctionStatus;
  guidanceNotes: string | null;
  letterId: string | null;
  createdAt: string;
  student: {
    id: string;
    nis: string;
    fullName: string;
    enrollments: Array<{ classRoom: { id: string; name: string } }>;
  };
  handlerUser: { id: string; username: string } | null;
}

interface LeaderboardEntry {
  rank: number;
  studentId: string;
  fullName: string;
  className: string | null;
  achievementPoints: number;
}

interface StudentSearchResult {
  id: string;
  nis: string;
  fullName: string;
  enrollments: Array<{ classRoom: { name: string } }>;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = await res.json();
  if (!res.ok || !json.success) {
    throw new Error(json?.error?.message ?? "Permintaan gagal diproses");
  }
  return json.data as T;
}

const STATUS_BADGE: Record<ApprovalStatus, { label: string; className: string }> = {
  PENDING: {
    label: "Menunggu",
    className: "bg-amber-500/15 text-[#F59E0B] border-amber-500/30",
  },
  APPROVED: {
    label: "Disetujui",
    className: "bg-emerald-500/15 text-[#10B981] border-emerald-500/30",
  },
  REJECTED: {
    label: "Ditolak",
    className: "bg-red-500/15 text-[#EF4444] border-red-500/30",
  },
};

const SANCTION_STATUS_BADGE: Record<
  SanctionStatus,
  { label: string; className: string }
> = {
  OPEN: {
    label: "Terbuka",
    className: "bg-red-500/15 text-[#EF4444] border-red-500/30",
  },
  IN_GUIDANCE: {
    label: "Dalam Pembinaan",
    className: "bg-amber-500/15 text-[#F59E0B] border-amber-500/30",
  },
  RESOLVED: {
    label: "Selesai",
    className: "bg-emerald-500/15 text-[#10B981] border-emerald-500/30",
  },
};

export default function EpoinPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<EpoinTab>("LEDGER");
  const [searchLedger, setSearchLedger] = useState("");
  const [filterType, setFilterType] = useState<"" | PointType>("");
  const [filterStatus, setFilterStatus] = useState<"" | ApprovalStatus>("");
  const [reviewingRecordId, setReviewingRecordId] = useState<string | null>(null);
  const [categoryTypeFilter, setCategoryTypeFilter] = useState<"" | PointType>("");
  const [inspectedStudentId, setInspectedStudentId] = useState<string | null>(null);
  const [inspectSearchQuery, setInspectSearchQuery] = useState("");

  // Modal: + Catat Poin
  const [isRecordModalOpen, setIsRecordModalOpen] = useState(false);
  const [studentQuery, setStudentQuery] = useState("");
  const [selectedStudent, setSelectedStudent] = useState<StudentSearchResult | null>(
    null,
  );
  const [selectedCategoryId, setSelectedCategoryId] = useState("");
  const [occurredAt, setOccurredAt] = useState(() =>
    new Date().toISOString().slice(0, 16),
  );
  const [recordNotes, setRecordNotes] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");

  // Modal: Update Sanction
  const [editingSanction, setEditingSanction] = useState<SanctionCaseItem | null>(
    null,
  );
  const [sanctionStatus, setSanctionStatus] = useState<SanctionStatus>("IN_GUIDANCE");
  const [sanctionNotes, setSanctionNotes] = useState("");

  // Modal: + Tambah Kategori
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [catCode, setCatCode] = useState("");
  const [catName, setCatName] = useState("");
  const [catType, setCatType] = useState<PointType>("ACHIEVEMENT");
  const [catPoints, setCatPoints] = useState("10");
  const [catDescription, setCatDescription] = useState("");

  // Modal: Ajukan Banding (SISWA)
  const [appealingRecord, setAppealingRecord] = useState<PointRecordItem | null>(
    null,
  );
  const [appealReason, setAppealReason] = useState("");
  const [appealEvidenceUrl, setAppealEvidenceUrl] = useState("");

  // Modal: Review Banding (Wakil Kepala Sekolah / ADMIN)
  const [reviewingAppeal, setReviewingAppeal] =
    useState<PointAppealItem | null>(null);
  const [reviewDecision, setReviewDecision] = useState<"APPROVED" | "REJECTED">(
    "APPROVED",
  );
  const [reviewNotes, setReviewNotes] = useState("");

  const { data: session } = useWorkspaceSession();
  const roleCode = session?.data?.roleCode;
  const studentId = session?.data?.user.student?.id;
  const isSiswa = roleCode === "SISWA";
  const canCreateRecord =
    roleCode === "GURU" ||
    roleCode === "WAKIL_KEPALA_SEKOLAH" ||
    roleCode === "PEMBINA_ESKUL" ||
    roleCode === "ADMIN";
  const canApprove = session?.data?.permissions.some((permission) => permission.module === "EPOIN" && permission.action === "APPROVE") ?? false;
  const canReviewAppeals = roleCode === "WAKIL_KEPALA_SEKOLAH" || roleCode === "ADMIN";
  const canManageCategories = roleCode === "WAKIL_KEPALA_SEKOLAH" || roleCode === "ADMIN";

  const summaryTargetStudentId = isSiswa ? studentId : inspectedStudentId;

  const studentSummaryQuery = useQuery({
    queryKey: ["epoin-student-summary", summaryTargetStudentId],
    enabled: Boolean(summaryTargetStudentId),
    queryFn: () =>
      fetchJson<StudentEpoinSummary>(
        `/api/v1/epoin/students/${summaryTargetStudentId}/summary`,
      ),
  });

  const inspectStudentSearchQuery = useQuery({
    queryKey: ["epoin-inspect-student-search", inspectSearchQuery],
    enabled: !isSiswa && inspectSearchQuery.trim().length >= 2,
    queryFn: () =>
      fetchJson<StudentSearchResult[]>(
        `/api/v1/students?search=${encodeURIComponent(inspectSearchQuery.trim())}&status=ACTIVE&limit=8`,
      ),
  });

  const categoriesQuery = useQuery({
    queryKey: ["epoin-categories"],
    queryFn: () => fetchJson<PointCategoryItem[]>("/api/v1/epoin/categories"),
  });

  const recordsQuery = useQuery({
    queryKey: ["epoin-records", searchLedger, filterType, filterStatus],
    queryFn: () => {
      const params = new URLSearchParams({ limit: "50" });
      if (searchLedger.trim()) params.set("search", searchLedger.trim());
      if (filterType) params.set("type", filterType);
      if (filterStatus) params.set("status", filterStatus);
      return fetchJson<PointRecordItem[]>(
        `/api/v1/epoin/records?${params.toString()}`,
      );
    },
  });

  const pendingApprovalsQuery = useQuery({
    queryKey: ["epoin-pending-approvals"],
    enabled: activeTab === "APPROVALS" || canApprove,
    queryFn: () =>
      fetchJson<PointRecordItem[]>(
        "/api/v1/epoin/records?status=PENDING&limit=50",
      ),
  });

  const sanctionsQuery = useQuery({
    queryKey: ["epoin-sanctions"],
    enabled: activeTab === "SANCTIONS",
    queryFn: () =>
      fetchJson<SanctionCaseItem[]>("/api/v1/epoin/sanctions?limit=50"),
  });

  const leaderboardQuery = useQuery({
    queryKey: ["epoin-leaderboard"],
    enabled: activeTab === "LEADERBOARD" && !isSiswa,
    queryFn: () =>
      fetchJson<LeaderboardEntry[]>("/api/v1/epoin/leaderboard?limit=20"),
  });

  const appealsQuery = useQuery({
    queryKey: ["epoin-appeals"],
    enabled: Boolean(isSiswa || canReviewAppeals),
    queryFn: () => fetchJson<PointAppealItem[]>("/api/v1/epoin/appeals"),
  });

  const studentSearchQuery = useQuery({
    queryKey: ["epoin-student-search", studentQuery],
    enabled: isRecordModalOpen && canCreateRecord && studentQuery.trim().length >= 2,
    queryFn: () =>
      fetchJson<StudentSearchResult[]>(
        `/api/v1/students?search=${encodeURIComponent(studentQuery.trim())}&status=ACTIVE&limit=10`,
      ),
  });

  const createRecordMutation = useMutation({
    mutationFn: (payload: {
      studentId: string;
      categoryId: string;
      occurredAt?: string;
      notes?: string | null;
      evidenceUrl?: string | null;
    }) =>
      fetchJson<{
        record: PointRecordItem;
        sanctionTriggered: { id: string; tier: GuidanceTier } | null;
      }>("/api/v1/epoin/records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    onSuccess: (data) => {
      toast.success(
        "Poin berhasil dicatat",
        data.sanctionTriggered
          ? `Eskalasi sanksi otomatis: ${data.sanctionTriggered.tier.replace("_", " ")}`
          : data.record.status === "PENDING"
            ? "Menunggu persetujuan Guru Piket"
            : "Langsung disetujui",
      );
      setIsRecordModalOpen(false);
      setSelectedStudent(null);
      setStudentQuery("");
      setSelectedCategoryId("");
      setRecordNotes("");
      setEvidenceUrl("");
      queryClient.invalidateQueries({ queryKey: ["epoin-records"] });
      queryClient.invalidateQueries({ queryKey: ["epoin-pending-approvals"] });
      queryClient.invalidateQueries({ queryKey: ["epoin-sanctions"] });
      queryClient.invalidateQueries({ queryKey: ["epoin-leaderboard"] });
      queryClient.invalidateQueries({ queryKey: ["epoin-student-summary"] });
    },
    onError: (err: Error) => {
      toast.error("Gagal mencatat poin", err.message);
    },
  });

  const approveMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "APPROVED" | "REJECTED" }) =>
      fetchJson<{
        record: PointRecordItem;
        sanctionTriggered: { id: string; tier: GuidanceTier } | null;
      }>(`/api/v1/epoin/records/${id}/approve`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      }),
    onSuccess: (data) => {
      setReviewingRecordId(null);
      toast.success(
        data.record.status === "APPROVED"
          ? "Catatan poin disetujui"
          : "Catatan poin ditolak",
        data.sanctionTriggered
          ? `Siswa masuk kategori ${data.sanctionTriggered.tier.replace("_", " ")}`
          : undefined,
      );
      queryClient.invalidateQueries({ queryKey: ["epoin-records"] });
      queryClient.invalidateQueries({ queryKey: ["epoin-pending-approvals"] });
      queryClient.invalidateQueries({ queryKey: ["epoin-sanctions"] });
      queryClient.invalidateQueries({ queryKey: ["epoin-leaderboard"] });
      queryClient.invalidateQueries({ queryKey: ["epoin-student-summary"] });
    },
    onError: (err: Error) => {
      toast.error("Gagal memproses persetujuan", err.message);
    },
  });

  const updateSanctionMutation = useMutation({
    mutationFn: ({
      id,
      status,
      guidanceNotes,
    }: {
      id: string;
      status: SanctionStatus;
      guidanceNotes: string;
    }) =>
      fetchJson(`/api/v1/epoin/sanctions/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, guidanceNotes: guidanceNotes || null }),
      }),
    onSuccess: () => {
      toast.success("Kasus sanksi diperbarui");
      setEditingSanction(null);
      queryClient.invalidateQueries({ queryKey: ["epoin-sanctions"] });
    },
    onError: (err: Error) => {
      toast.error("Gagal memperbarui sanksi", err.message);
    },
  });

  const createCategoryMutation = useMutation({
    mutationFn: (payload: {
      code: string;
      name: string;
      type: PointType;
      points: number;
      description?: string | null;
    }) =>
      fetchJson("/api/v1/epoin/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast.success("Kategori poin disimpan");
      setIsCategoryModalOpen(false);
      setCatCode("");
      setCatName("");
      setCatPoints("10");
      setCatDescription("");
      queryClient.invalidateQueries({ queryKey: ["epoin-categories"] });
    },
    onError: (err: Error) => {
      toast.error("Gagal menyimpan kategori", err.message);
    },
  });

  const selectableCategories = useMemo(() => {
    const all = (categoriesQuery.data ?? []).filter((c) => c.isActive);
    if (roleCode === "PEMBINA_ESKUL") {
      return all.filter((c) => c.type === "ACHIEVEMENT");
    }
    return all;
  }, [categoriesQuery.data, roleCode]);

  const filteredCategories = useMemo(() => {
    const all = categoriesQuery.data ?? [];
    if (!categoryTypeFilter) return all;
    return all.filter((c) => c.type === categoryTypeFilter);
  }, [categoriesQuery.data, categoryTypeFilter]);

  const pendingCount = pendingApprovalsQuery.data?.length ?? 0;
  const pendingAppealsCount = (appealsQuery.data ?? []).filter(
    (a) => a.status === "PENDING",
  ).length;
  const pendingAppealRecordIds = useMemo(
    () =>
      new Set(
        (appealsQuery.data ?? [])
          .filter((a) => a.status === "PENDING")
          .map((a) => a.pointRecordId),
      ),
    [appealsQuery.data],
  );

  const createAppealMutation = useMutation({
    mutationFn: (payload: {
      pointRecordId: string;
      reason: string;
      evidenceUrl?: string | null;
    }) =>
      fetchJson<PointAppealItem>("/api/v1/epoin/appeals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      toast.success(
        "Banding berhasil diajukan",
        "Pengajuan banding akan ditinjau oleh Guru Piket.",
      );
      setAppealingRecord(null);
      setAppealReason("");
      setAppealEvidenceUrl("");
      queryClient.invalidateQueries({ queryKey: ["epoin-appeals"] });
    },
    onError: (err: Error) => {
      toast.error("Gagal mengajukan banding", err.message);
    },
  });

  const reviewAppealMutation = useMutation({
    mutationFn: ({
      id,
      status,
      notes,
    }: {
      id: string;
      status: "APPROVED" | "REJECTED";
      notes?: string | null;
    }) =>
      fetchJson<{ appeal: PointAppealItem }>(
        `/api/v1/epoin/appeals/${id}/review`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status, reviewNotes: notes || null }),
        },
      ),
    onSuccess: (_data, vars) => {
      toast.success(
        vars.status === "APPROVED"
          ? "Banding diterima & poin dibatalkan"
          : "Banding ditolak",
      );
      setReviewingAppeal(null);
      setReviewNotes("");
      queryClient.invalidateQueries({ queryKey: ["epoin-appeals"] });
      queryClient.invalidateQueries({ queryKey: ["epoin-records"] });
      queryClient.invalidateQueries({ queryKey: ["epoin-sanctions"] });
      queryClient.invalidateQueries({ queryKey: ["epoin-student-summary"] });
    },
    onError: (err: Error) => {
      toast.error("Gagal memproses banding", err.message);
    },
  });

  const tabs: Array<{ id: EpoinTab; label: string; badge?: number }> = [
    { id: "LEDGER", label: "Riwayat Poin" },
    ...(canApprove
      ? [
          {
            id: "APPROVALS" as const,
            label: "Antrean Persetujuan",
            badge: pendingCount,
          },
        ]
      : []),
    ...(canReviewAppeals
      ? [
          {
            id: "APPEALS" as const,
            label: "Antrean Banding",
            badge: pendingAppealsCount,
          },
        ]
      : []),
    ...(isSiswa
      ? [{ id: "APPEALS" as const, label: "Riwayat Banding" }]
      : []),
    { id: "SANCTIONS", label: "Kasus Sanksi (SP)" },
    { id: "CATEGORIES", label: "Kategori Poin" },
    ...(!isSiswa ? [{ id: "LEADERBOARD" as const, label: "Leaderboard" }] : []),
  ];

  function handleSubmitRecord(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedStudent) {
      toast.error("Pilih siswa terlebih dahulu");
      return;
    }
    if (!selectedCategoryId) {
      toast.error("Pilih kategori poin");
      return;
    }
    createRecordMutation.mutate({
      studentId: selectedStudent.id,
      categoryId: selectedCategoryId,
      occurredAt: occurredAt ? new Date(occurredAt).toISOString() : undefined,
      notes: recordNotes.trim() || null,
      evidenceUrl: evidenceUrl.trim() || null,
    });
  }

  return (
    <AppShell
      breadcrumbs={[
        { label: "Akademik & Kesiswaan" },
        { label: "E-Poin" },
      ]}
    >
      <div className="mx-auto max-w-[96rem] space-y-6">
        <PageHeroHeader
          icon={Award}
          eyebrow="Kedisiplinan & Karakter"
          title="E-Poin"
          description={
            isSiswa
              ? "Lihat riwayat poin dan ajukan banding jika ada catatan pelanggaran yang keliru."
              : "Catat prestasi dan pelanggaran siswa, lalu pantau tindak lanjutnya."
          }
          accentTone="amber"
          actions={
            canCreateRecord ? (
              <button
                type="button"
                data-tour="epoin-create-btn"
                onClick={() => setIsRecordModalOpen(true)}
                className="btn-primary"
              >
                <Plus className="h-4 w-4" />
                Catat Poin
              </button>
            ) : undefined
          }
        />
        {/* Tabs */}
        <div
          data-tour="epoin-tabs"
          className="flex flex-wrap gap-2 border-b border-[var(--border-default)] pb-3"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                  "inline-flex min-h-11 items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors",
                activeTab === tab.id
                  ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                  : "bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-default)] hover:text-[var(--text-primary)]",
              )}
            >
              {tab.label}
              {tab.badge !== undefined && tab.badge > 0 && (
                <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold text-white">
                  {tab.badge}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* TAB 1: Ringkasan & Ledger */}
        {activeTab === "LEDGER" && (
          <div className="space-y-6">
            {!isSiswa && inspectedStudentId && studentSummaryQuery.isLoading && (
              <div className="flex items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3 text-sm text-[var(--text-secondary)]">
                <Loader2 className="h-4 w-4 animate-spin" />
                Memuat ringkasan E-Poin siswa...
              </div>
            )}

            {(isSiswa || Boolean(inspectedStudentId)) && studentSummaryQuery.data && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <div className="lg:col-span-2">
                  <EpoinGaugeCard
                    netScore={studentSummaryQuery.data.netScore}
                    guidanceTier={studentSummaryQuery.data.guidanceTier}
                    dailyTip="Kumpulkan poin prestasi melalui kegiatan akademik maupun ekstrakurikuler untuk menjaga status Teladan."
                    studentName={studentSummaryQuery.data.student.fullName}
                    classNameLabel={studentSummaryQuery.data.student.className}
                  />
                </div>
                <div className="flex flex-col justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-secondary)]">
                        Rincian Poin Disetujui
                      </p>
                      {!isSiswa && (
                        <button
                          type="button"
                          onClick={() => setInspectedStudentId(null)}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--border-default)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                        >
                          <X className="h-3 w-3" />
                          Tutup
                        </button>
                      )}
                    </div>
                    <div className="mt-4 space-y-3">
                      <div className="flex items-center justify-between rounded-lg bg-emerald-500/10 px-3.5 py-2.5">
                        <span className="text-sm font-medium text-[#10B981]">
                          Total Prestasi
                        </span>
                        <span className="font-mono text-lg font-bold text-[#10B981]">
                          +{studentSummaryQuery.data.achievementTotal}
                        </span>
                      </div>
                      <div className="flex items-center justify-between rounded-lg bg-red-500/10 px-3.5 py-2.5">
                        <span className="text-sm font-medium text-[#EF4444]">
                          Total Pelanggaran
                        </span>
                        <span className="font-mono text-lg font-bold text-[#EF4444]">
                          -{studentSummaryQuery.data.violationTotal}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="mt-4 space-y-3">
                    <p className="text-xs text-[var(--text-secondary)]">
                      Kasus SP Aktif:{" "}
                      <span className="font-semibold text-[var(--text-primary)]">
                        {studentSummaryQuery.data.activeSanctions.length}
                      </span>
                    </p>
                    <PdfDownloadButton
                      url={`/api/v1/epoin/students/${studentSummaryQuery.data.student.id}/pdf`}
                      fallbackFilename={`rapor-poin-${studentSummaryQuery.data.student.nis}.pdf`}
                      label="Cetak Rapor Poin (PDF)"
                      variant="primary"
                      className="w-full"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Filter Bar */}
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
              <div className="relative w-full min-w-0 sm:min-w-[200px] sm:flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
                <input
                  type="text"
                  value={searchLedger}
                  onChange={(e) => setSearchLedger(e.target.value)}
                  placeholder={
                    isSiswa
                      ? "Cari kategori atau keterangan poin Anda..."
                      : "Cari nama siswa, NIS, atau kategori..."
                  }
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] py-2 pr-3 pl-9 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              {!isSiswa && (
                <div className="relative w-full min-w-0 sm:w-auto sm:min-w-[220px]">
                  <UserCheck className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]" />
                  <input
                    type="text"
                    value={inspectSearchQuery}
                    onChange={(e) => setInspectSearchQuery(e.target.value)}
                    placeholder="Inspeksi rapor siswa (nama/NIS)..."
                    aria-label="Inspeksi rapor siswa"
                    className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] py-2 pr-3 pl-9 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  />
                  {inspectStudentSearchQuery.data &&
                    inspectStudentSearchQuery.data.length > 0 && (
                      <div className="absolute right-0 left-0 z-20 mt-1 max-h-52 overflow-y-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-lg divide-y divide-[var(--border-default)]">
                        {inspectStudentSearchQuery.data.map((stu) => (
                          <button
                            key={stu.id}
                            type="button"
                            onClick={() => {
                              setInspectedStudentId(stu.id);
                              setInspectSearchQuery("");
                            }}
                            className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-[var(--bg-subtle)]"
                          >
                            <span className="font-medium text-[var(--text-primary)]">
                              {stu.fullName}
                            </span>
                            <span className="text-[var(--text-secondary)]">
                              {stu.nis} • {stu.enrollments[0]?.classRoom.name ?? "-"}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                </div>
              )}
              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value as "" | PointType)}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] sm:w-auto"
              >
                <option value="">Semua Jenis</option>
                <option value="ACHIEVEMENT">Prestasi</option>
                <option value="VIOLATION">Pelanggaran</option>
              </select>
              <select
                value={filterStatus}
                onChange={(e) =>
                  setFilterStatus(e.target.value as "" | ApprovalStatus)
                }
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] sm:w-auto"
              >
                <option value="">Semua Status</option>
                <option value="APPROVED">Disetujui</option>
                <option value="PENDING">Menunggu</option>
                <option value="REJECTED">Ditolak</option>
              </select>
            </div>

            {/* Ledger Table */}
            {recordsQuery.isLoading ? (
              <TableSkeleton rows={6} columns={6} />
            ) : recordsQuery.isError ? (
              <ErrorBanner
                message={(recordsQuery.error as Error).message}
                onRetry={() => recordsQuery.refetch()}
              />
            ) : !recordsQuery.data?.length ? (
              <EmptyState
                icon={<ClipboardList className="h-6 w-6" />}
                title="Belum ada catatan E-Poin"
                description="Catatan prestasi dan pelanggaran siswa akan muncul di sini."
              />
            ) : (
              <>
                {/* Mobile Card View */}
                <div className="space-y-3 md:hidden">
                  {recordsQuery.data.map((rec) => {
                    const badge = STATUS_BADGE[rec.status];
                    const className =
                      rec.student.enrollments[0]?.classRoom.name ?? "-";
                    const canAppealThis =
                      isSiswa &&
                      rec.status === "APPROVED" &&
                      !pendingAppealRecordIds.has(rec.id);
                    const hasPendingAppeal =
                      isSiswa && pendingAppealRecordIds.has(rec.id);
                    const formattedDate = new Date(
                      rec.occurredAt,
                    ).toLocaleDateString("id-ID", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    });

                    return (
                      <div
                        key={rec.id}
                        className="space-y-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2 border-b border-[var(--border-default)] pb-2.5">
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-[var(--text-primary)]">
                              {rec.category.name}
                            </p>
                            {!isSiswa ? (
                              <button
                                type="button"
                                onClick={() => setInspectedStudentId(rec.student.id)}
                                className="mt-0.5 text-left text-xs font-medium text-[var(--accent)] hover:underline"
                              >
                                {rec.student.fullName} ({rec.student.nis} • {className})
                              </button>
                            ) : (
                              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                                {formattedDate}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <span
                              className={cn(
                                "font-mono text-base font-bold",
                                rec.type === "ACHIEVEMENT"
                                  ? "text-[#10B981]"
                                  : "text-[#EF4444]",
                              )}
                            >
                              {rec.type === "ACHIEVEMENT" ? "+" : "-"}
                              {rec.pointsSnapshot}
                            </span>
                            <span
                              className={cn(
                                "inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium",
                                badge.className,
                              )}
                            >
                              {badge.label}
                            </span>
                          </div>
                        </div>

                        <dl className="space-y-1.5 text-xs">
                          {!isSiswa && (
                            <div className="flex items-center justify-between gap-2">
                              <dt className="text-[var(--text-secondary)]">Tanggal</dt>
                              <dd className="font-mono text-[var(--text-primary)]">
                                {formattedDate}
                              </dd>
                            </div>
                          )}
                          <div className="flex items-center justify-between gap-2">
                            <dt className="text-[var(--text-secondary)]">Pencatat</dt>
                            <dd className="text-right text-[var(--text-primary)]">
                              {rec.recordedByUser.displayName ??
                                rec.recordedByUser.username}
                            </dd>
                          </div>
                          {rec.notes && (
                            <div className="flex items-start justify-between gap-2">
                              <dt className="shrink-0 text-[var(--text-secondary)]">
                                Catatan
                              </dt>
                              <dd className="text-right text-[var(--text-primary)]">
                                {rec.notes}
                              </dd>
                            </div>
                          )}
                        </dl>

                        {isSiswa && (canAppealThis || hasPendingAppeal) && (
                          <div className="pt-1">
                            {canAppealThis ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setAppealingRecord(rec);
                                  setAppealReason("");
                                  setAppealEvidenceUrl("");
                                }}
                                className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)]"
                              >
                                <Scale className="h-3.5 w-3.5" />
                                Ajukan Banding
                              </button>
                            ) : (
                              <div className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-amber-500/10 px-3 py-2 text-xs font-medium text-[#F59E0B]">
                                Banding Diproses
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Ledger Table */}
                <div className="hidden overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] md:block">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-xs uppercase text-[var(--text-secondary)]">
                      <tr>
                        <th className="px-4 py-3">Tanggal</th>
                        <th className="px-4 py-3">Siswa</th>
                        <th className="px-4 py-3">Kategori</th>
                        <th className="px-4 py-3">Poin</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Pencatat</th>
                        {isSiswa && <th className="px-4 py-3 text-right">Aksi</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-default)]">
                      {recordsQuery.data.map((rec) => {
                        const badge = STATUS_BADGE[rec.status];
                        const className =
                          rec.student.enrollments[0]?.classRoom.name ?? "-";
                        const canAppealThis =
                          isSiswa &&
                          rec.status === "APPROVED" &&
                          !pendingAppealRecordIds.has(rec.id);
                        const hasPendingAppeal =
                          isSiswa && pendingAppealRecordIds.has(rec.id);
                        return (
                          <tr key={rec.id} className="hover:bg-[var(--bg-subtle)]/40">
                            <td className="px-4 py-3 font-mono text-xs text-[var(--text-secondary)]">
                              {new Date(rec.occurredAt).toLocaleDateString("id-ID", {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              })}
                            </td>
                            <td className="px-4 py-3">
                              {!isSiswa ? (
                                <button
                                  type="button"
                                  onClick={() => setInspectedStudentId(rec.student.id)}
                                  title="Lihat ringkasan & cetak Rapor Poin (PDF)"
                                  className="text-left font-medium text-[var(--text-primary)] hover:text-[var(--accent)] hover:underline"
                                >
                                  {rec.student.fullName}
                                </button>
                              ) : (
                                <p className="font-medium text-[var(--text-primary)]">
                                  {rec.student.fullName}
                                </p>
                              )}
                              <p className="text-xs text-[var(--text-secondary)]">
                                {rec.student.nis} • {className}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-[var(--text-primary)]">
                                {rec.category.name}
                              </p>
                              {rec.notes && (
                                <p className="text-xs text-[var(--text-secondary)] line-clamp-1">
                                  {rec.notes}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3 font-mono font-bold">
                              <span
                                className={
                                  rec.type === "ACHIEVEMENT"
                                    ? "text-[#10B981]"
                                    : "text-[#EF4444]"
                                }
                              >
                                {rec.type === "ACHIEVEMENT" ? "+" : "-"}
                                {rec.pointsSnapshot}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={cn(
                                  "inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium",
                                  badge.className,
                                )}
                              >
                                {badge.label}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                              {rec.recordedByUser.displayName ?? rec.recordedByUser.username}
                            </td>
                            {isSiswa && (
                              <td className="px-4 py-3 text-right">
                                {canAppealThis ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAppealingRecord(rec);
                                      setAppealReason("");
                                      setAppealEvidenceUrl("");
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent)]"
                                  >
                                    <Scale className="h-3.5 w-3.5" />
                                    Ajukan Banding
                                  </button>
                                ) : hasPendingAppeal ? (
                                  <span className="text-xs font-medium text-[#F59E0B]">
                                    Banding Diproses
                                  </span>
                                ) : (
                                  <span className="text-xs text-[var(--text-muted)]">
                                    -
                                  </span>
                                )}
                              </td>
                            )}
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

        {/* TAB 2b: Banding E-Poin (SISWA & WAKIL_KEPALA_SEKOLAH Bidang Kesiswaan / ADMIN) */}
        {activeTab === "APPEALS" && (isSiswa || canReviewAppeals) && (
          <div>
            {appealsQuery.isLoading ? (
              <TableSkeleton rows={5} columns={5} />
            ) : appealsQuery.isError ? (
              <ErrorBanner
                message={appealsQuery.error.message}
                onRetry={() => appealsQuery.refetch()}
              />
            ) : !appealsQuery.data?.length ? (
              <EmptyState
                icon={<Scale className="h-6 w-6" />}
                title="Belum ada pengajuan banding"
                description={
                  isSiswa
                    ? "Anda dapat mengajukan banding pada catatan poin yang dirasa tidak relevan di tab Riwayat Poin."
                    : "Belum ada siswa yang mengajukan banding E-Poin."
                }
              />
            ) : (
              <div className="space-y-3">
                {appealsQuery.data.map((appeal) => {
                  const badge = STATUS_BADGE[appeal.status];
                  const isAchievement = appeal.pointType === "ACHIEVEMENT";
                  return (
                    <div
                      key={appeal.id}
                      className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">
                            {appeal.studentName}
                          </span>
                          <span className="text-xs text-[var(--text-secondary)]">
                            ({appeal.studentNis}
                            {appeal.className ? ` • ${appeal.className}` : ""})
                          </span>
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 font-mono text-xs font-bold",
                              isAchievement
                                ? "bg-emerald-500/15 text-[#10B981]"
                                : "bg-red-500/15 text-[#EF4444]",
                            )}
                          >
                            {isAchievement ? "+" : "-"}
                            {appeal.points}
                          </span>
                          <span
                            className={cn(
                              "inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium",
                              badge.className,
                            )}
                          >
                            {badge.label}
                          </span>
                        </div>
                        <p className="text-sm font-medium text-[var(--text-primary)]">
                          {appeal.categoryName}
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Alasan Banding: {appeal.reason}
                        </p>
                        {appeal.reviewNotes && (
                          <p className="text-xs text-[var(--text-primary)]">
                            Catatan Peninjau ({appeal.reviewedByUser?.displayName ?? appeal.reviewedByUsername ?? "Petugas"}):{" "}
                            {appeal.reviewNotes}
                          </p>
                        )}
                        <p className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                          <Clock className="h-3 w-3" />
                          Diajukan{" "}
                          {new Date(appeal.createdAt).toLocaleDateString("id-ID", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </p>
                      </div>
                      {canReviewAppeals && appeal.status === "PENDING" && (
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setReviewingAppeal(appeal);
                              setReviewDecision("REJECTED");
                              setReviewNotes("");
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-[#EF4444] hover:bg-red-500/20"
                          >
                            <XCircle className="h-4 w-4" />
                            Tolak Banding
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setReviewingAppeal(appeal);
                              setReviewDecision("APPROVED");
                              setReviewNotes("");
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#10B981] px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-600"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            Terima Banding (Batalkan Poin)
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Antrean Persetujuan */}
        {activeTab === "APPROVALS" && canApprove && (
          <section aria-labelledby="approval-heading" className="space-y-4">
            <div className="school-agenda rounded-xl border px-5 py-4">
              <h2 id="approval-heading" className="text-lg font-bold">Catatan yang perlu ditinjau</h2>
              <p className="mt-1 max-w-prose text-sm text-[var(--agenda-muted)]">Cocokkan nama siswa, tanggal kejadian, dan kategori poin sebelum mengambil keputusan.</p>
            </div>
            {pendingApprovalsQuery.isLoading ? (
              <TableSkeleton rows={5} columns={5} />
            ) : pendingApprovalsQuery.isError && !pendingApprovalsQuery.data ? (
              <ErrorBanner title="Antrean belum bisa dimuat" message={pendingApprovalsQuery.error.message} onRetry={() => void pendingApprovalsQuery.refetch()} />
            ) : !pendingApprovalsQuery.data?.length ? (
              <EmptyState
                icon={<CheckCircle2 className="h-6 w-6" />}
                title="Antrean persetujuan kosong"
                description="Semua catatan poin dari Guru dan Pembina Eskul telah diproses."
              />
            ) : (
              <ul className="divide-y divide-[var(--border-default)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
                {pendingApprovalsQuery.data.map((item) => (
                  <li
                    key={item.id}
                    className="p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[var(--text-primary)]">
                          {item.student.fullName}
                        </span>
                        <span className="text-xs text-[var(--text-secondary)]">
                          ({item.student.nis})
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 font-mono text-xs font-bold",
                            item.type === "ACHIEVEMENT"
                              ? "bg-emerald-500/15 text-[#10B981]"
                              : "bg-red-500/15 text-[#EF4444]",
                          )}
                        >
                          {item.type === "ACHIEVEMENT" ? "+" : "−"}{item.pointsSnapshot} poin
                        </span>
                      </div>
                      <p className="text-sm text-[var(--text-primary)]">
                        {item.category.name}
                      </p>
                      {item.notes && (
                        <p className="text-xs text-[var(--text-secondary)]">
                          Catatan: {item.notes}
                        </p>
                      )}
                      <p className="flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                        <Clock className="h-3.5 w-3.5" />
                        Dicatat oleh {item.recordedByUser.displayName ?? item.recordedByUser.username} pada{" "}
                        {new Date(item.occurredAt).toLocaleDateString("id-ID")}
                      </p>
                    </div>
                    <button type="button" aria-expanded={reviewingRecordId === item.id} disabled={approveMutation.isPending} onClick={() => { approveMutation.reset(); setReviewingRecordId(reviewingRecordId === item.id ? null : item.id); }} className="min-h-11 rounded-lg border border-[var(--border-default)] px-3 text-sm font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-50">
                      {reviewingRecordId === item.id ? "Tutup tinjauan" : "Tinjau catatan"}
                    </button>
                    </div>
                    {reviewingRecordId === item.id && (
                    <div className="mt-4 space-y-3 rounded-lg bg-[var(--bg-subtle)] p-4">
                      <p className="text-sm text-[var(--text-secondary)]">Jika disetujui, poin ini masuk ke perhitungan skor siswa.{item.type === "VIOLATION" ? " Jika skor melewati ambang SP, catatan ini dapat memicu tindak lanjut pembinaan." : ""} Catatan yang ditolak tidak dihitung.</p>
                      {approveMutation.isError && <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{approveMutation.error.message}</p>}
                      {approveMutation.isPending && <p role="status" className="text-sm">Menyimpan keputusan…</p>}
                      <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={approveMutation.isPending}
                        onClick={() =>
                          approveMutation.mutate({ id: item.id, status: "REJECTED" })
                        }
                         className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-red-500/30 px-3 text-sm font-semibold text-red-700 hover:bg-red-500/10 disabled:opacity-50 dark:text-red-300"
                      >
                        <XCircle className="h-4 w-4" />
                         Tolak catatan
                      </button>
                      <button
                        type="button"
                        disabled={approveMutation.isPending}
                        onClick={() =>
                          approveMutation.mutate({ id: item.id, status: "APPROVED" })
                        }
                         className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                         Setujui catatan
                      </button>
                      </div>
                    </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* TAB 3: Kasus Sanksi (SP) */}
        {activeTab === "SANCTIONS" && (
          <div>
            {sanctionsQuery.isLoading ? (
              <TableSkeleton rows={5} columns={5} />
            ) : !sanctionsQuery.data?.length ? (
              <EmptyState
                icon={<ShieldAlert className="h-6 w-6" />}
                title="Tidak ada kasus sanksi (SP)"
                description="Kasus sanksi otomatis dibuat saat skor E-Poin siswa masuk rentang SP 1, SP 2, atau SP 3."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-xs uppercase text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-4 py-3">Siswa</th>
                      <th className="px-4 py-3">Tingkat SP</th>
                      <th className="px-4 py-3">Skor Pemicu</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Catatan Pembinaan</th>
                      {canApprove && <th className="px-4 py-3 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {sanctionsQuery.data.map((sc) => {
                      const badge = SANCTION_STATUS_BADGE[sc.status];
                      const className =
                        sc.student.enrollments[0]?.classRoom.name ?? "-";
                      return (
                        <tr key={sc.id} className="hover:bg-[var(--bg-subtle)]/40">
                          <td className="px-4 py-3">
                            <p className="font-medium text-[var(--text-primary)]">
                              {sc.student.fullName}
                            </p>
                            <p className="text-xs text-[var(--text-secondary)]">
                              {sc.student.nis} • {className}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <span className="inline-flex rounded-full bg-red-500/15 px-2.5 py-0.5 text-xs font-bold text-[#EF4444]">
                              {sc.tier.replace("_", " ")}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono font-semibold text-[#EF4444]">
                            {sc.netScoreAtTrigger}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={cn(
                                "inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium",
                                badge.className,
                              )}
                            >
                              {badge.label}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-[var(--text-secondary)] max-w-xs">
                            {sc.guidanceNotes ?? "-"}
                          </td>
                          {canApprove && (
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingSanction(sc);
                                  setSanctionStatus(sc.status);
                                  setSanctionNotes(sc.guidanceNotes ?? "");
                                }}
                                className="rounded-lg border border-[var(--border-default)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                              >
                                Kelola
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: Kategori Poin */}
        {activeTab === "CATEGORIES" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-2">
                {(["", "ACHIEVEMENT", "VIOLATION"] as const).map((t) => (
                  <button
                    key={t || "ALL"}
                    type="button"
                    onClick={() => setCategoryTypeFilter(t)}
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-xs font-medium border",
                      categoryTypeFilter === t
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]",
                    )}
                  >
                    {t === ""
                      ? "Semua"
                      : t === "ACHIEVEMENT"
                        ? "Prestasi"
                        : "Pelanggaran"}
                  </button>
                ))}
              </div>
              {canManageCategories && (
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Kategori
                </button>
              )}
            </div>

            {categoriesQuery.isLoading ? (
              <TableSkeleton rows={6} columns={4} />
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {filteredCategories.map((cat) => (
                  <div
                    key={cat.id}
                    className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs text-[var(--text-secondary)]">
                          {cat.code}
                        </span>
                        <h3 className="mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
                          {cat.name}
                        </h3>
                      </div>
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-0.5 font-mono text-xs font-bold",
                          cat.type === "ACHIEVEMENT"
                            ? "bg-emerald-500/15 text-[#10B981]"
                            : "bg-red-500/15 text-[#EF4444]",
                        )}
                      >
                        {cat.type === "ACHIEVEMENT" ? "+" : "-"}
                        {cat.points}
                      </span>
                    </div>
                    {cat.description && (
                      <p className="mt-2 text-xs text-[var(--text-secondary)]">
                        {cat.description}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 5: Leaderboard */}
        {activeTab === "LEADERBOARD" && !isSiswa && (
          <div>
            {leaderboardQuery.isLoading ? (
              <TableSkeleton rows={5} columns={4} />
            ) : !leaderboardQuery.data?.length ? (
              <EmptyState
                icon={<Trophy className="h-6 w-6" />}
                title="Belum ada data leaderboard"
                description="Siswa dengan poin prestasi yang disetujui akan tampil di peringkat ini."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-xs uppercase text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-4 py-3 w-20">Peringkat</th>
                      <th className="px-4 py-3">Nama Siswa</th>
                      <th className="px-4 py-3">Kelas</th>
                      <th className="px-4 py-3 text-right">Poin Prestasi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {leaderboardQuery.data.map((entry) => (
                      <tr
                        key={entry.studentId}
                        className="hover:bg-[var(--bg-subtle)]/40"
                      >
                        <td className="px-4 py-3 font-mono font-bold text-[var(--text-primary)]">
                          #{entry.rank}
                        </td>
                        <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                          <span className="inline-flex items-center gap-2">
                            {entry.rank <= 3 && (
                              <Award className="h-4 w-4 text-amber-500" />
                            )}
                            {entry.fullName}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-[var(--text-secondary)]">
                          {entry.className ?? "-"}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-[#10B981]">
                          +{entry.achievementPoints}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal: + Catat Poin */}
      {isRecordModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                Catat Poin Siswa
              </h2>
              <button
                type="button"
                onClick={() => setIsRecordModalOpen(false)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitRecord} className="mt-4 space-y-4">
              {/* Student Picker */}
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Cari Siswa (NIS atau Nama)
                </label>
                {selectedStudent ? (
                  <div className="mt-1 flex items-center justify-between rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-2 text-sm">
                    <div>
                      <span className="font-semibold text-[var(--text-primary)]">
                        {selectedStudent.fullName}
                      </span>
                      <span className="ml-2 text-xs text-[var(--text-secondary)]">
                        ({selectedStudent.nis})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedStudent(null)}
                      className="text-xs font-medium text-[var(--accent)] hover:underline"
                    >
                      Ganti
                    </button>
                  </div>
                ) : (
                  <div className="mt-1 space-y-1">
                    <input
                      type="text"
                      value={studentQuery}
                      onChange={(e) => setStudentQuery(e.target.value)}
                      placeholder="Ketik minimal 2 huruf..."
                      className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                    />
                    {studentSearchQuery.data &&
                      studentSearchQuery.data.length > 0 && (
                        <div className="max-h-40 overflow-y-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] divide-y divide-[var(--border-default)]">
                          {studentSearchQuery.data.map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => {
                                setSelectedStudent(s);
                                setStudentQuery("");
                              }}
                              className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-[var(--bg-subtle)]"
                            >
                              <span className="font-medium text-[var(--text-primary)]">
                                {s.fullName}
                              </span>
                              <span className="text-xs text-[var(--text-secondary)]">
                                {s.nis} • {s.enrollments[0]?.classRoom.name ?? "-"}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                  </div>
                )}
              </div>

              {/* Category */}
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Kategori Poin
                </label>
                <select
                  value={selectedCategoryId}
                  onChange={(e) => setSelectedCategoryId(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  <option value="">-- Pilih Kategori --</option>
                  {selectableCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      [{cat.type === "ACHIEVEMENT" ? `+${cat.points}` : `-${cat.points}`}]{" "}
                      {cat.name} ({cat.code})
                    </option>
                  ))}
                </select>
              </div>

              {/* OccurredAt */}
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Waktu Kejadian
                </label>
                <input
                  type="datetime-local"
                  value={occurredAt}
                  onChange={(e) => setOccurredAt(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Catatan (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={recordNotes}
                  onChange={(e) => setRecordNotes(e.target.value)}
                  placeholder="Keterangan tambahan..."
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>

              {/* Evidence URL */}
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  URL Bukti Foto/Dokumen (Opsional)
                </label>
                <input
                  type="text"
                  value={evidenceUrl}
                  onChange={(e) => setEvidenceUrl(e.target.value)}
                  placeholder="https://... atau /api/v1/files/..."
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsRecordModalOpen(false)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm font-medium text-[var(--text-secondary)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={createRecordMutation.isPending}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {createRecordMutation.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Simpan Catatan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Kelola Sanksi */}
      {editingSanction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-xl">
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              Kelola Kasus {editingSanction.tier.replace("_", " ")}
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {editingSanction.student.fullName} ({editingSanction.student.nis})
            </p>
            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Status Pembinaan
                </label>
                <select
                  value={sanctionStatus}
                  onChange={(e) =>
                    setSanctionStatus(e.target.value as SanctionStatus)
                  }
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  <option value="OPEN">Terbuka (OPEN)</option>
                  <option value="IN_GUIDANCE">Dalam Pembinaan (IN_GUIDANCE)</option>
                  <option value="RESOLVED">Selesai (RESOLVED)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Catatan Pembinaan
                </label>
                <textarea
                  rows={3}
                  value={sanctionNotes}
                  onChange={(e) => setSanctionNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingSanction(null)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm text-[var(--text-secondary)]"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={updateSanctionMutation.isPending}
                  onClick={() =>
                    updateSanctionMutation.mutate({
                      id: editingSanction.id,
                      status: sanctionStatus,
                      guidanceNotes: sanctionNotes,
                    })
                  }
                  className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-foreground)]"
                >
                  Simpan Perubahan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: + Tambah Kategori */}
      {isCategoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-xl">
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              Tambah / Perbarui Kategori Poin
            </h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createCategoryMutation.mutate({
                  code: catCode.trim(),
                  name: catName.trim(),
                  type: catType,
                  points: Number(catPoints),
                  description: catDescription.trim() || null,
                });
              }}
              className="mt-4 space-y-3"
            >
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Kode Kategori
                </label>
                <input
                  required
                  value={catCode}
                  onChange={(e) => setCatCode(e.target.value)}
                  placeholder="Misal: ACH-01"
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Nama Kategori
                </label>
                <input
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="Juara Lomba Akademik"
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Jenis
                  </label>
                  <select
                    value={catType}
                    onChange={(e) => setCatType(e.target.value as PointType)}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                  >
                    <option value="ACHIEVEMENT">Prestasi</option>
                    <option value="VIOLATION">Pelanggaran</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    Bobot Poin (1-100)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={catPoints}
                    onChange={(e) => setCatPoints(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Deskripsi (Opsional)
                </label>
                <input
                  value={catDescription}
                  onChange={(e) => setCatDescription(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(false)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm text-[var(--text-secondary)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={createCategoryMutation.isPending}
                  className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-foreground)]"
                >
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Ajukan Banding (SISWA) */}
      {appealingRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                Ajukan Banding E-Poin
              </h2>
              <button
                type="button"
                onClick={() => setAppealingRecord(null)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {appealingRecord.category.name} (
              {appealingRecord.type === "ACHIEVEMENT" ? "+" : "-"}
              {appealingRecord.pointsSnapshot} poin) • Akan ditinjau oleh Wakil Kepala Sekolah Bidang Kesiswaan.
            </p>
            <form
              className="mt-4 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                createAppealMutation.mutate({
                  pointRecordId: appealingRecord.id,
                  reason: appealReason.trim(),
                  evidenceUrl: appealEvidenceUrl.trim() || null,
                });
              }}
            >
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Alasan Banding (minimal 10 karakter)
                </label>
                <textarea
                  required
                  minLength={10}
                  rows={4}
                  value={appealReason}
                  onChange={(e) => setAppealReason(e.target.value)}
                  placeholder="Jelaskan kronologi atau bukti pendukung..."
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  URL Bukti Pendukung (Opsional)
                </label>
                <input
                  type="text"
                  value={appealEvidenceUrl}
                  onChange={(e) => setAppealEvidenceUrl(e.target.value)}
                  placeholder="https://..."
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAppealingRecord(null)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm text-[var(--text-secondary)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    createAppealMutation.isPending ||
                    appealReason.trim().length < 10
                  }
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-foreground)] disabled:opacity-50"
                >
                  {createAppealMutation.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Kirim Banding
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Review Banding (WAKIL_KEPALA_SEKOLAH / Guru Piket Event / ADMIN) */}
      {reviewingAppeal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                {reviewDecision === "APPROVED"
                  ? "Terima Banding (Batalkan Poin)"
                  : "Tolak Banding E-Poin"}
              </h2>
              <button
                type="button"
                onClick={() => setReviewingAppeal(null)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {reviewingAppeal.studentName} • {reviewingAppeal.categoryName} (
              {reviewingAppeal.pointType === "ACHIEVEMENT" ? "+" : "-"}
              {reviewingAppeal.points} poin)
            </p>
            <div className="mt-3 rounded-lg bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-primary)]">
              {reviewingAppeal.reason}
            </div>
            <form
              className="mt-4 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                reviewAppealMutation.mutate({
                  id: reviewingAppeal.id,
                  status: reviewDecision,
                  notes: reviewNotes.trim() || null,
                });
              }}
            >
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Catatan Keputusan (Opsional)
                </label>
                <textarea
                  rows={3}
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  placeholder="Berikan alasan penerimaan atau penolakan..."
                  className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReviewingAppeal(null)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm text-[var(--text-secondary)]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={reviewAppealMutation.isPending}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-50",
                    reviewDecision === "APPROVED"
                      ? "bg-[#10B981] hover:bg-emerald-600"
                      : "bg-[#EF4444] hover:bg-red-600",
                  )}
                >
                  {reviewAppealMutation.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  {reviewDecision === "APPROVED"
                    ? "Konfirmasi Terima Banding"
                    : "Konfirmasi Tolak Banding"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
