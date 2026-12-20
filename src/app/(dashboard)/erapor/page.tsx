"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReportCardStatus } from "@/lib/enums";
import {
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { PageHeroHeader } from "@/components/layout/PageHeroHeader";
import { PdfDownloadButton } from "@/components/shared/PdfDownloadButton";
import {
  EraporGovernanceTab,
  EraporMaterialsTab,
} from "@/components/erapor/EraporWorkspaceExtras";
import {
  EmptyState,
  ErrorBanner,
  TableSkeleton,
  toast,
} from "@/components/ui/states";
import { cn } from "@/lib/utils";

type EraporTab = "CARDS" | "COMPONENTS" | "GRADES" | "MATERIALS" | "GOVERNANCE";

interface AcademicStructure {
  classRooms: Array<{ id: string; name: string; gradeLevel: number }>;
  semesters: Array<{ id: string; name: string; number: number; isActive: boolean }>;
  subjects: Array<{ id: string; code: string; name: string }>;
}

interface GradeComponentItem {
  id?: string;
  name: string;
  weightPercent: number;
}

interface StudentItem {
  id: string;
  nis: string;
  fullName: string;
}

interface ReportCardItem {
  id: string;
  averageScore: string | number;
  status: ReportCardStatus;
  homeroomNotes: string | null;
  publishedAt: string | null;
  attendanceSummary: { hadir?: number; sakit?: number; izin?: number; alpha?: number };
  epoinSummary: { violationPoints?: number; achievementPoints?: number; netPoints?: number };
  student: { id: string; nis: string; fullName: string };
  classRoom: { id: string; name: string };
  semester: { id: string; name: string; academicYear: { name: string } };
}

interface EraporScopeResponse {
  isGuruScoped: boolean;
  homeroomClassIds: string[];
  teachingAssignments: Array<{
    id: string;
    subjectId: string;
    subjectCode: string;
    subjectName: string;
    classRoomId: string;
    className: string;
    gradeLevel: number;
  }>;
}

interface ExistingGradesResponse {
  components: Array<{ id: string; name: string; weightPercent: number }>;
  students: Array<{ id: string; nis: string; fullName: string }>;
  gradesByKey: Record<string, number>;
  summariesByStudent: Record<
    string,
    { averageScore: number | null; predicate: string }
  >;
  availableExams: Array<{ id: string; title: string; status: string }>;
}

const CARD_BADGE: Record<ReportCardStatus, string> = {
  DRAFT: "bg-slate-500/10 text-slate-600 border-slate-500/20",
  FINALIZED: "bg-amber-500/10 text-amber-600 border-amber-500/20",
  PUBLISHED: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20",
};

export default function ERaporPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<EraporTab>("CARDS");

  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [selectedSemesterId, setSelectedSemesterId] = useState("");
  const [selectedClassRoomId, setSelectedClassRoomId] = useState("");

  const [componentsDraft, setComponentsDraft] = useState<GradeComponentItem[]>([
    { name: "TUGAS", weightPercent: 30 },
    { name: "PTS", weightPercent: 30 },
    { name: "PAS", weightPercent: 40 },
  ]);

  // Bulk grade inputs: key = `${studentId}:${componentId}`
  const [gradeInputs, setGradeInputs] = useState<Record<string, string>>({});
  const [subjectNoteInputs, setSubjectNoteInputs] = useState<Record<string, string>>({});
  const [syncExamId, setSyncExamId] = useState("");
  const [syncComponentId, setSyncComponentId] = useState("");
  const [publishNotes, setPublishNotes] = useState<Record<string, string>>({});
  const [publishConfirmCard, setPublishConfirmCard] = useState<ReportCardItem | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const tabParam = sp.get("tab");
    const subParam = sp.get("subjectId");
    const clsParam = sp.get("classRoomId");
    if (
      tabParam === "GRADES" ||
      tabParam === "COMPONENTS" ||
      tabParam === "CARDS" ||
      tabParam === "MATERIALS" ||
      tabParam === "GOVERNANCE"
    ) {
      setActiveTab(tabParam);
    }
    if (subParam) setSelectedSubjectId(subParam);
    if (clsParam) setSelectedClassRoomId(clsParam);
  }, []);

  const meQuery = useWorkspaceSession();
  const effectiveRole = meQuery.data?.data?.roleCode;

  const isStudent = effectiveRole === "SISWA";
  const canAccessErapor =
    effectiveRole === "ADMIN" ||
    effectiveRole === "WAKIL_KEPALA_SEKOLAH" ||
    effectiveRole === "STAF_TU" ||
    effectiveRole === "GURU" ||
    effectiveRole === "SISWA";
  const canManage =
    effectiveRole === "ADMIN" ||
    effectiveRole === "GURU" ||
    effectiveRole === "STAF_TU";
  const canPublish = effectiveRole === "ADMIN";

  const eraporScopeQuery = useQuery<EraporScopeResponse>({
    queryKey: ["erapor-scope", effectiveRole],
    enabled: Boolean(canAccessErapor && !isStudent),
    queryFn: async () => {
      const res = await fetch("/api/v1/erapor/scope");
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error?.message ?? "Gagal memuat cakupan mengajar");
      }
      return json.data;
    },
  });

  const { data: structure } = useQuery<AcademicStructure>({
    queryKey: ["academics-structure"],
    enabled: Boolean(canAccessErapor && !isStudent),
    queryFn: async () => {
      const res = await fetch("/api/v1/academics/structure");
      const json = await res.json();
      if (!json.success) throw new Error("Gagal memuat struktur akademik");
      return json.data;
    },
  });

  const scopedSubjects = useMemo(() => {
    const allSubjects = structure?.subjects ?? [];
    if (!eraporScopeQuery.data?.isGuruScoped) return allSubjects;
    const allowedIds = new Set(
      eraporScopeQuery.data.teachingAssignments.map((a) => a.subjectId),
    );
    return allSubjects.filter((s) => allowedIds.has(s.id));
  }, [structure?.subjects, eraporScopeQuery.data]);

  const activeSemesterId =
    selectedSemesterId ||
    structure?.semesters.find((s) => s.isActive)?.id ||
    structure?.semesters[0]?.id ||
    "";

  const activeSubjectId = useMemo(() => {
    if (
      selectedSubjectId &&
      scopedSubjects.some((s) => s.id === selectedSubjectId)
    ) {
      return selectedSubjectId;
    }
    return scopedSubjects[0]?.id || "";
  }, [selectedSubjectId, scopedSubjects]);

  const scopedClassRooms = useMemo(() => {
    const allClasses = structure?.classRooms ?? [];
    if (!eraporScopeQuery.data?.isGuruScoped) return allClasses;
    const assigns = eraporScopeQuery.data.teachingAssignments;
    if (activeTab === "GRADES" || activeTab === "COMPONENTS") {
      const allowedForSubject = new Set(
        assigns
          .filter((a) => !activeSubjectId || a.subjectId === activeSubjectId)
          .map((a) => a.classRoomId),
      );
      return allClasses.filter((c) => allowedForSubject.has(c.id));
    }
    const allowedAll = new Set([
      ...assigns.map((a) => a.classRoomId),
      ...eraporScopeQuery.data.homeroomClassIds,
    ]);
    return allClasses.filter((c) => allowedAll.has(c.id));
  }, [structure?.classRooms, eraporScopeQuery.data, activeTab, activeSubjectId]);

  const activeClassRoomId = useMemo(() => {
    if (
      selectedClassRoomId &&
      scopedClassRooms.some((c) => c.id === selectedClassRoomId)
    ) {
      return selectedClassRoomId;
    }
    return scopedClassRooms[0]?.id || "";
  }, [selectedClassRoomId, scopedClassRooms]);

  const componentsQuery = useQuery<GradeComponentItem[]>({
    queryKey: ["erapor-components", activeSubjectId, activeSemesterId],
    enabled: Boolean(!isStudent && activeSubjectId && activeSemesterId),
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/erapor/components?subjectId=${activeSubjectId}&semesterId=${activeSemesterId}`,
      );
      const json = await res.json();
      if (!json.success) throw new Error(json.error?.message ?? "Gagal memuat komponen");
      const items = (json.data ?? []) as GradeComponentItem[];
      if (items.length > 0) {
        setComponentsDraft(
          items.map((i) => ({
            id: i.id,
            name: i.name,
            weightPercent: i.weightPercent,
          })),
        );
      }
      return items;
    },
  });

  const existingGradesQuery = useQuery<ExistingGradesResponse>({
    queryKey: [
      "erapor-grades-existing",
      activeClassRoomId,
      activeSubjectId,
      activeSemesterId,
    ],
    enabled: Boolean(
      !isStudent &&
        activeTab === "GRADES" &&
        activeClassRoomId &&
        activeSubjectId &&
        activeSemesterId,
    ),
    queryFn: async () => {
      const params = new URLSearchParams({
        classRoomId: activeClassRoomId,
        subjectId: activeSubjectId,
        semesterId: activeSemesterId,
      });
      const res = await fetch(`/api/v1/erapor/grades?${params.toString()}`);
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error?.message ?? "Gagal memuat nilai tersimpan");
      }
      return json.data as ExistingGradesResponse;
    },
  });

  useEffect(() => {
    const map = existingGradesQuery.data?.gradesByKey;
    if (!map) {
      setGradeInputs({});
      return;
    }
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(map)) {
      next[k] = String(v);
    }
    setGradeInputs(next);
  }, [existingGradesQuery.data, activeClassRoomId, activeSubjectId, activeSemesterId]);

  const subjectNotesQuery = useQuery<
    Array<{ studentId: string; noteText: string; competencyPredicate?: string | null }>
  >({
    queryKey: ["erapor-subject-notes", activeSubjectId, activeSemesterId],
    enabled: Boolean(
      !isStudent &&
        activeTab === "GRADES" &&
        activeSubjectId &&
        activeSemesterId,
    ),
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/erapor/subject-notes?subjectId=${activeSubjectId}&semesterId=${activeSemesterId}`,
      );
      const json = await res.json();
      if (!json.success) return [];
      return json.data ?? [];
    },
  });

  useEffect(() => {
    const rows = subjectNotesQuery.data ?? [];
    const next: Record<string, string> = {};
    for (const r of rows) {
      next[r.studentId] = r.noteText;
    }
    setSubjectNoteInputs(next);
  }, [subjectNotesQuery.data, activeSubjectId, activeSemesterId]);

  const studentsQuery = useQuery<StudentItem[]>({
    queryKey: ["students-for-erapor", activeClassRoomId],
    enabled: Boolean(!isStudent && activeClassRoomId && activeTab === "GRADES"),
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/students?limit=100&classRoomId=${activeClassRoomId}`,
      );
      const json = await res.json();
      if (!json.success) return [];
      return json.data ?? [];
    },
  });

  const cardsQuery = useQuery<ReportCardItem[]>({
    queryKey: ["erapor-cards", activeClassRoomId, activeSemesterId, isStudent],
    enabled: Boolean(canAccessErapor && activeSemesterId),
    queryFn: async () => {
      const params = new URLSearchParams({ limit: "50" });
      if (!isStudent && activeClassRoomId) {
        params.set("classRoomId", activeClassRoomId);
      }
      if (activeSemesterId) {
        params.set("semesterId", activeSemesterId);
      }
      const res = await fetch(`/api/v1/erapor/cards?${params.toString()}`);
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error?.message ?? "Gagal memuat daftar rapor");
      }
      return json.data ?? [];
    },
  });

  const totalWeight = useMemo(
    () =>
      componentsDraft.reduce(
        (sum, c) => sum + (Number(c.weightPercent) || 0),
        0,
      ),
    [componentsDraft],
  );

  const saveComponentsMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/v1/erapor/components", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId: activeSubjectId,
          semesterId: activeSemesterId,
          components: componentsDraft.map((c) => ({
            ...(c.id ? { id: c.id } : {}),
            name: c.name,
            weightPercent: Number(c.weightPercent),
          })),
        }),
      });
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error?.message ?? "Gagal menyimpan komponen");
      }
      return json.data;
    },
    onSuccess: () => {
      toast.success("Komponen nilai berhasil disimpan");
      queryClient.invalidateQueries({ queryKey: ["erapor-components"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const bulkGradesMutation = useMutation({
    mutationFn: async () => {
      const gradesPayload = Object.entries(gradeInputs)
        .filter(([, val]) => val !== "" && !Number.isNaN(Number(val)))
        .map(([key, val]) => {
          const [studentId, componentId] = key.split(":");
          return {
            studentId,
            componentId,
            score: Number(val),
          };
        });

      const res = await fetch("/api/v1/erapor/grades/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId: activeSubjectId,
          semesterId: activeSemesterId,
          grades: gradesPayload,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error?.message ?? "Gagal menyimpan nilai");
      }

      const notesPayload = Object.entries(subjectNoteInputs)
        .filter(([, txt]) => txt.trim().length > 0)
        .map(([studentId, noteText]) => ({
          studentId,
          noteText: noteText.trim(),
        }));
      if (notesPayload.length > 0) {
        await fetch("/api/v1/erapor/subject-notes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            subjectId: activeSubjectId,
            semesterId: activeSemesterId,
            notes: notesPayload,
          }),
        });
      }

      return json.data;
    },
    onSuccess: (data) => {
      toast.success(`${data.savedCount} nilai & catatan mapel siswa berhasil disimpan`);
      queryClient.invalidateQueries({ queryKey: ["erapor-grades-existing"] });
      queryClient.invalidateQueries({ queryKey: ["erapor-subject-notes"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const syncCbtMutation = useMutation({
    mutationFn: async () => {
      if (!syncExamId || !syncComponentId) {
        throw new Error("Pilih ujian CBT dan komponen nilai tujuan terlebih dahulu");
      }
      const res = await fetch("/api/v1/erapor/grades/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId: activeSubjectId,
          semesterId: activeSemesterId,
          grades: [],
          syncFromExamId: syncExamId,
          syncTargetComponentId: syncComponentId,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error?.message ?? "Gagal menarik nilai CBT");
      }
      return json.data;
    },
    onSuccess: (data) => {
      toast.success(`${data.savedCount} nilai ujian CBT berhasil disinkronkan`);
      queryClient.invalidateQueries({ queryKey: ["erapor-grades-existing"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const generateMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/v1/erapor/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classRoomId: activeClassRoomId,
          semesterId: activeSemesterId,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error?.message ?? "Gagal generate E-Rapor");
      }
      return json.data;
    },
    onSuccess: (data) => {
      toast.success(`${Array.isArray(data) ? data.length : 0} E-Rapor digenerate`);
      queryClient.invalidateQueries({ queryKey: ["erapor-cards"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const publishMutation = useMutation({
    mutationFn: async (cardId: string) => {
      const res = await fetch(`/api/v1/erapor/cards/${cardId}/publish`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          homeroomNotes: publishNotes[cardId] ?? undefined,
        }),
      });
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error?.message ?? "Gagal mempublikasikan rapor");
      }
      return json.data;
    },
    onSuccess: () => {
      setPublishConfirmCard(null);
      toast.success("E-Rapor berhasil dipublikasikan");
      queryClient.invalidateQueries({ queryKey: ["erapor-cards"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const savedComponents =
    existingGradesQuery.data?.components ?? componentsQuery.data ?? [];
  const students =
    existingGradesQuery.data?.students ?? studentsQuery.data ?? [];
  const cards = useMemo(() => cardsQuery.data ?? [], [cardsQuery.data]);
  const cardStatusCounts = useMemo(
    () => cards.reduce<Record<ReportCardStatus, number>>((counts, card) => {
      counts[card.status] += 1;
      return counts;
    }, { DRAFT: 0, FINALIZED: 0, PUBLISHED: 0 }),
    [cards],
  );
  const statusLabel: Record<ReportCardStatus, string> = {
    DRAFT: "Draft",
    FINALIZED: "Siap terbit",
    PUBLISHED: "Sudah terbit",
  };

  return (
    <AppShell breadcrumbs={[{ label: "Akademik & Kesiswaan" }, { label: "E-Rapor" }]}>
      <div className="mx-auto max-w-[96rem] space-y-6">
        {publishConfirmCard && (
          <div role="alertdialog" aria-modal="true" aria-labelledby="publish-confirm-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
            <div className="glass-elevated w-full max-w-lg rounded-2xl p-6 shadow-xl">
              <h2 id="publish-confirm-title" className="text-xl font-bold text-[var(--text-primary)]">Terbitkan E-Rapor?</h2>
              <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">Rapor <strong className="text-[var(--text-primary)]">{publishConfirmCard.student.fullName}</strong> akan terlihat oleh siswa dan tidak dapat diedit melalui alur nilai biasa.</p>
              <div className="mt-4 rounded-xl bg-[var(--bg-subtle)] p-3 text-sm text-[var(--text-secondary)]">
                Kelas: <strong className="text-[var(--text-primary)]">{publishConfirmCard.classRoom.name}</strong><br />
                Semester: <strong className="text-[var(--text-primary)]">{publishConfirmCard.semester.name}</strong><br />
                Rata-rata: <strong className="text-[var(--text-primary)]">{Number(publishConfirmCard.averageScore).toFixed(2)}</strong>
              </div>
              <div className="mt-6 flex justify-end gap-2">
                <button type="button" onClick={() => setPublishConfirmCard(null)} className="btn-secondary">Periksa lagi</button>
                <button type="button" disabled={publishMutation.isPending} onClick={() => publishMutation.mutate(publishConfirmCard.id)} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white disabled:opacity-60">
                  {publishMutation.isPending && <Loader2 className="size-4 motion-safe:animate-spin" />} Terbitkan sekarang
                </button>
              </div>
            </div>
          </div>
        )}

        <PageHeroHeader
          icon={FileSpreadsheet}
          eyebrow="Penilaian & Hasil Belajar"
          title="E-Rapor Digital"
          description={
            isStudent
              ? "Lihat hasil belajar resmi dan unduh PDF E-Rapor Anda."
              : "Atur bobot, isi nilai, tinjau draft, lalu terbitkan rapor saat data sudah siap."
          }
          actions={
            !isStudent ? (
              <div className="glass-panel flex gap-1.5 rounded-xl p-1">
                {(
                  [
                    { id: "CARDS", label: "Daftar Rapor" },
                    ...(canManage
                      ? [
                          { id: "COMPONENTS", label: "Komponen Bobot" },
                          { id: "GRADES", label: "Input Nilai & Catatan Mapel" },
                        ]
                      : []),
                    { id: "MATERIALS", label: "Materi Bulanan (Excel)" },
                    { id: "GOVERNANCE", label: "Template, Event Walas & TTD" },
                  ] as Array<{ id: EraporTab; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      "min-h-9 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all",
                      activeTab === tab.id
                        ? "bg-[var(--accent)] text-white shadow-xs"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]",
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            ) : undefined
          }
        />

        {/* Context Selectors */}
        {effectiveRole && !canAccessErapor ? (
          <ErrorBanner
            title="Akses Terbatas"
            message="Modul E-Rapor Digital hanya dapat diakses oleh Administrator, Staf TU, Wakil Kepala Sekolah, Guru, dan Siswa."
          />
        ) : !isStudent ? (
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Semester
              </label>
              <select
                value={activeSemesterId}
                onChange={(e) => setSelectedSemesterId(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
              >
                {(structure?.semesters ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.isActive ? "(Aktif)" : ""}
                  </option>
                ))}
              </select>
            </div>
            {activeTab === "COMPONENTS" ? (
              <div className="flex items-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 px-3 py-2 text-xs text-[var(--text-secondary)]">
                Bobot penilaian berlaku untuk seluruh kelas pada mata pelajaran &amp; semester terpilih.
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Kelas {eraporScopeQuery.data?.isGuruScoped ? "(Kelas Diampu)" : ""}
                </label>
                <select
                  value={activeClassRoomId}
                  onChange={(e) => setSelectedClassRoomId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  {scopedClassRooms.length === 0 ? (
                    <option value="">Belum ada kelas diampu</option>
                  ) : (
                    scopedClassRooms.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}
            {activeTab !== "CARDS" ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Mata Pelajaran {eraporScopeQuery.data?.isGuruScoped ? "(Mapel Anda)" : ""}
                </label>
                <select
                  value={activeSubjectId}
                  onChange={(e) => setSelectedSubjectId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                >
                  {scopedSubjects.length === 0 ? (
                    <option value="">Belum ada mapel diampu</option>
                  ) : (
                    scopedSubjects.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.code} — {sub.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
            ) : (
              <div className="flex items-end">
                {canManage ? (
                  <button
                    type="button"
                    data-tour="erapor-generate-btn"
                    disabled={generateMutation.isPending || !activeClassRoomId || !activeSemesterId}
                    onClick={() => generateMutation.mutate()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {generateMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    Generate Rapor Kelas
                  </button>
                ) : null}
              </div>
            )}
          </div>
        ) : null}

        {/* TAB 1: CARDS (or Student View) */}
        {activeTab === "CARDS" || isStudent ? (
          cardsQuery.isLoading ? (
            <TableSkeleton rows={5} columns={5} />
          ) : cardsQuery.isError ? (
            <ErrorBanner
              message={(cardsQuery.error as Error).message}
              onRetry={() => cardsQuery.refetch()}
            />
          ) : cards.length === 0 ? (
            <EmptyState
              title="Belum ada E-Rapor"
              description={
                isStudent
                  ? "E-Rapor Anda belum dipublikasikan oleh wali kelas / admin."
                  : "Klik Generate Rapor Kelas untuk membuat rekap rapor semester."
              }
            />
          ) : (
            <div className="space-y-4">
              {!isStudent && (
                <>
                  <div className="grid grid-cols-3 gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 sm:max-w-xl">
                    {(["DRAFT", "FINALIZED", "PUBLISHED"] as ReportCardStatus[]).map((status) => (
                      <div key={status}>
                        <p className="text-xs text-[var(--text-secondary)]">{statusLabel[status]}</p>
                        <p className="mt-1 font-mono text-xl font-bold text-[var(--text-primary)]">{cardStatusCounts[status]}</p>
                      </div>
                    ))}
                  </div>
                  <div className="school-agenda rounded-xl border px-5 py-4">
                    <p className="font-semibold">Alur penerbitan</p>
                    <p className="mt-1 text-sm text-[var(--agenda-muted)]">Nilai disimpan sebagai draft. Generate membuat rekap, lalu rapor diperiksa sebelum diterbitkan.</p>
                  </div>
                </>
              )}
            <div className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-xs font-semibold uppercase text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-4 py-3">Siswa</th>
                      <th className="px-4 py-3">Kelas & Semester</th>
                      <th className="px-4 py-3">Rata-Rata</th>
                      <th className="px-4 py-3">Absensi / E-Poin</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {cards.map((card) => (
                      <tr key={card.id} className="hover:bg-[var(--bg-subtle)]/40">
                        <td className="px-4 py-3">
                          <div className="font-medium text-[var(--text-primary)]">
                            {card.student.fullName}
                          </div>
                          <div className="text-xs text-[var(--text-secondary)]">
                            NIS: {card.student.nis}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-[var(--text-primary)]">
                            {card.classRoom.name}
                          </div>
                          <div className="text-xs text-[var(--text-secondary)]">
                            {card.semester.name} ({card.semester.academicYear.name})
                          </div>
                        </td>
                        <td className="px-4 py-3 font-bold text-indigo-600">
                          {Number(card.averageScore).toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                          <div>
                            H:{card.attendanceSummary?.hadir ?? 0} S:
                            {card.attendanceSummary?.sakit ?? 0} I:
                            {card.attendanceSummary?.izin ?? 0} A:
                            {card.attendanceSummary?.alpha ?? 0}
                          </div>
                          <div>
                            Poin Bersih: {card.epoinSummary?.netPoints ?? 0}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium",
                              CARD_BADGE[card.status],
                            )}
                          >
                            {card.status === "PUBLISHED" ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : null}
                            {card.status}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            {canPublish && card.status !== "PUBLISHED" ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  placeholder="Catatan wali kelas..."
                                  value={
                                    publishNotes[card.id] ??
                                    card.homeroomNotes ??
                                    ""
                                  }
                                  onChange={(e) =>
                                    setPublishNotes((prev) => ({
                                      ...prev,
                                      [card.id]: e.target.value,
                                    }))
                                  }
                                  className="w-36 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2 py-1 text-xs"
                                />
                                <button
                                  type="button"
                                  disabled={publishMutation.isPending}
                                   onClick={() => setPublishConfirmCard(card)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                                >
                                  <Send className="h-3 w-3" />
                                  Publikasikan
                                </button>
                              </div>
                            ) : null}
                            <PdfDownloadButton
                              url={`/api/v1/erapor/cards/${card.id}/pdf`}
                              fallbackFilename={`rapor-${card.student?.nis ?? card.id}.pdf`}
                              label="PDF"
                              variant="compact"
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            </div>
          )
        ) : null}

        {/* TAB 2: GRADE COMPONENTS */}
        {!isStudent && activeTab === "COMPONENTS" ? (
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Bobot Komponen Nilai
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Total bobot semua komponen harus tepat 100%.
                </p>
              </div>
              <span
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-bold",
                  totalWeight === 100
                    ? "bg-emerald-500/10 text-emerald-600"
                    : "bg-rose-500/10 text-rose-600",
                )}
              >
                Total: {totalWeight}%
              </span>
            </div>

            <div className="space-y-3">
              {componentsDraft.map((comp, idx) => (
                <div key={idx} className="flex items-center gap-3">
                  <input
                    type="text"
                    value={comp.name}
                    onChange={(e) => {
                      const next = [...componentsDraft];
                      const current = next[idx];
                      if (!current) return;
                      next[idx] = { ...current, name: e.target.value };
                      setComponentsDraft(next);
                    }}
                    placeholder="Nama Komponen (mis. TUGAS)"
                    className="flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                  />
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={comp.weightPercent}
                    onChange={(e) => {
                      const next = [...componentsDraft];
                      const current = next[idx];
                      if (!current) return;
                      next[idx] = {
                        ...current,
                        weightPercent: Number(e.target.value),
                      };
                      setComponentsDraft(next);
                    }}
                    className="w-28 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setComponentsDraft((prev) =>
                        prev.filter((_, i) => i !== idx),
                      )
                    }
                    className="rounded-lg p-2 text-rose-500 hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() =>
                  setComponentsDraft((prev) => [
                    ...prev,
                    { name: "", weightPercent: 0 },
                  ])
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <Plus className="h-4 w-4" />
                Tambah Komponen
              </button>
              <button
                type="button"
                disabled={totalWeight !== 100 || saveComponentsMutation.isPending}
                onClick={() => saveComponentsMutation.mutate()}
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {saveComponentsMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : null}
                Simpan Bobot
              </button>
            </div>
          </div>
        ) : null}

        {/* TAB 3: BULK GRADES */}
        {!isStudent && activeTab === "GRADES" ? (
          <div className="glass-panel space-y-4 rounded-2xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Input Nilai &amp; Penilaian Mata Pelajaran
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Masukkan nilai 0–100 untuk setiap komponen. Nilai tersimpan otomatis dimuat &amp; rata-rata tertimbang dihitung real-time.
                </p>
              </div>
              <button
                type="button"
                disabled={bulkGradesMutation.isPending || savedComponents.length === 0 || students.length === 0}
                onClick={() => bulkGradesMutation.mutate()}
                className="btn-primary"
              >
                {bulkGradesMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : null}
                Simpan Semua Nilai
              </button>
            </div>

            {/* Optional CBT Score Sync */}
            {savedComponents.length > 0 &&
              (existingGradesQuery.data?.availableExams.length ?? 0) > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3 text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">
                    Tarik Nilai Ujian CBT:
                  </span>
                  <select
                    value={syncExamId}
                    onChange={(e) => setSyncExamId(e.target.value)}
                    className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                  >
                    <option value="">Pilih ujian CBT...</option>
                    {existingGradesQuery.data?.availableExams.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.title} ({ex.status})
                      </option>
                    ))}
                  </select>
                  <select
                    value={syncComponentId}
                    onChange={(e) => setSyncComponentId(e.target.value)}
                    className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs"
                  >
                    <option value="">Ke komponen...</option>
                    {savedComponents.map((c) => (
                      <option key={c.id} value={c.id ?? ""}>
                        {c.name} ({c.weightPercent}%)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!syncExamId || !syncComponentId || syncCbtMutation.isPending}
                    onClick={() => syncCbtMutation.mutate()}
                    className="btn-secondary min-h-8 rounded-lg px-3 text-xs"
                  >
                    {syncCbtMutation.isPending && (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    )}
                    Sinkronkan Nilai CBT
                  </button>
                </div>
              )}

            {existingGradesQuery.isError ? (
              <ErrorBanner
                message={(existingGradesQuery.error as Error).message}
                onRetry={() => existingGradesQuery.refetch()}
              />
            ) : savedComponents.length === 0 ? (
              <EmptyState
                title="Komponen nilai belum diatur"
                description="Atur bobot komponen nilai (total 100%) terlebih dahulu pada tab Komponen Bobot."
                actionLabel="Atur Komponen Bobot"
                onAction={() => setActiveTab("COMPONENTS")}
              />
            ) : students.length === 0 ? (
              <EmptyState
                title="Tidak ada siswa di kelas ini"
                description="Pilih kelas lain atau pastikan kelas yang Anda ajar memiliki siswa aktif."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-xs font-semibold uppercase text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2.5">NIS</th>
                      <th className="px-3 py-2.5">Nama Siswa</th>
                      {savedComponents.map((comp) => (
                        <th key={comp.id} className="px-3 py-2.5">
                          {comp.name} ({comp.weightPercent}%)
                        </th>
                      ))}
                      <th className="px-3 py-2.5 text-right">Nilai Akhir</th>
                      <th className="px-3 py-2.5">Catatan Mapel E-Rapor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-default)]">
                    {students.map((st) => {
                      const canComputeWeighted =
                        savedComponents.reduce((a, b) => a + Number(b.weightPercent), 0) === 100;
                      let weightedSum = 0;
                      let hasAnyScore = false;
                      for (const comp of savedComponents) {
                        const raw = gradeInputs[`${st.id}:${comp.id}`];
                        if (raw !== undefined && raw !== "" && !Number.isNaN(Number(raw))) {
                          hasAnyScore = true;
                          weightedSum += (Number(raw) * Number(comp.weightPercent)) / 100;
                        }
                      }
                      const finalAvg = canComputeWeighted && hasAnyScore ? Math.round(weightedSum * 100) / 100 : null;
                      const pred =
                        finalAvg === null
                          ? "-"
                          : finalAvg >= 90
                            ? "A"
                            : finalAvg >= 80
                              ? "B"
                              : finalAvg >= 70
                                ? "C"
                                : finalAvg >= 60
                                  ? "D"
                                  : "E";

                      return (
                      <tr key={st.id} className="hover:bg-[var(--bg-subtle)]/40">
                        <td className="px-3 py-2 font-mono text-xs text-[var(--text-secondary)]">
                          {st.nis}
                        </td>
                        <td className="px-3 py-2 font-medium text-[var(--text-primary)]">
                          {st.fullName}
                        </td>
                        {savedComponents.map((comp) => {
                          const key = `${st.id}:${comp.id}`;
                          return (
                            <td key={key} className="px-3 py-2">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step="0.5"
                                value={gradeInputs[key] ?? ""}
                                onChange={(e) =>
                                  setGradeInputs((prev) => ({
                                    ...prev,
                                    [key]: e.target.value,
                                  }))
                                }
                                placeholder="0-100"
                                className="w-24 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 font-mono text-sm tabular-nums"
                              />
                            </td>
                          );
                        })}
                        <td className="px-3 py-2 text-right font-mono text-xs">
                          {finalAvg !== null ? (
                            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-soft)] px-2.5 py-1 font-bold text-[var(--accent)] tabular-nums">
                              {finalAvg.toFixed(2)} • {pred}
                            </span>
                          ) : (
                            <span className="text-[var(--text-secondary)]">-</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="text"
                            value={subjectNoteInputs[st.id] ?? ""}
                            onChange={(e) =>
                              setSubjectNoteInputs((prev) => ({
                                ...prev,
                                [st.id]: e.target.value,
                              }))
                            }
                            placeholder="Catatan capaian mapel siswa..."
                            className="min-w-[200px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs"
                          />
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {!isStudent && activeTab === "MATERIALS" && (
          <EraporMaterialsTab
            assignments={eraporScopeQuery.data?.teachingAssignments ?? []}
          />
        )}

        {!isStudent && activeTab === "GOVERNANCE" && (
          <EraporGovernanceTab
            roleCode={effectiveRole}
            classRooms={structure?.classRooms ?? []}
          />
        )}
      </div>
    </AppShell>
  );
}
