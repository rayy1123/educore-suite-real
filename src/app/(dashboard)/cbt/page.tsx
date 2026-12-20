"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ExamStatus, QuestionType } from "@/lib/enums";
import {
  AlertTriangle,
  BookOpenCheck,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileCheck2,
  Loader2,
  MonitorCheck,
  PlayCircle,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AppShell, useWorkspaceSession } from "@/components/layout/AppShell";
import { PageHeroHeader } from "@/components/layout/PageHeroHeader";
import { PdfDownloadButton } from "@/components/shared/PdfDownloadButton";
import {
  CardSkeleton,
  EmptyState,
  ErrorBanner,
  TableSkeleton,
  toast,
} from "@/components/ui/states";
import { cn } from "@/lib/utils";

type StaffTab = "EXAMS" | "BANKS" | "RESULTS" | "DAILY_REPORTS";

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
  subjects: Array<{
    id: string;
    code: string;
    name: string;
  }>;
}

interface QuestionItem {
  id: string;
  type: QuestionType;
  prompt: string;
  options: Array<{ id: string; text: string; isCorrect?: boolean }> | null;
  correctAnswer: string | null;
  points: number;
}

interface QuestionBankItem {
  id: string;
  title: string;
  gradeLevel: number;
  subject: { id: string; code: string; name: string };
  teacher: { id: string; nip: string; fullName: string };
  questions: QuestionItem[];
}

interface ExamItem {
  id: string;
  title: string;
  examType?: "UJIAN_BESAR" | "ULANGAN_HARIAN" | "PTS" | "PAS";
  status: ExamStatus;
  durationMinutes: number;
  startAt: string;
  endAt: string;
  shuffleQuestions: boolean;
  showResultImmediately: boolean;
  subject: { id: string; code: string; name: string };
  semester: { id: string; number: number; name: string };
  createdByTeacher?: { id: string; nip: string; fullName: string } | null;
  questionCount?: number;
  _count?: { examQuestions: number; attempts: number };
  myAttempt?: {
    id: string;
    status: string;
    startedAt: string;
    expiresAt: string;
    submittedAt: string | null;
    totalScore: number | null;
  } | null;
  proctoringEvent?: {
    eventId: string;
    eventTitle: string;
    eventStatus: "PUBLISHED" | "ONGOING";
    startsAt: string;
    endsAt: string;
    room: {
      id: string;
      code: string;
      name: string;
      seatNumber: number | null;
      proctorNames: string[];
    } | null;
  } | null;
}

interface ExamResultsResponse {
  exam: {
    id: string;
    title: string;
    status: ExamStatus;
    subject: { code: string; name: string };
    semester: { number: number; name: string };
    durationMinutes: number;
    maxTotalScore: number;
  };
  questions: Array<{
    questionId: string;
    orderIndex: number;
    type: QuestionType;
    prompt: string;
    points: number;
  }>;
  summary: {
    totalAttempts: number;
    gradedCount: number;
    pendingEssayCount: number;
    averageScore: number;
    highestScore: number;
    lowestScore: number;
    flaggedAntiCheatCount: number;
  };
  attempts: Array<{
    id: string;
    student: { id: string; nis: string; fullName: string };
    status: string;
    startedAt: string;
    submittedAt: string | null;
    totalScore: number | null;
    tabSwitchCount: number;
    fullscreenExitCount: number;
    answers: Array<{
      id: string;
      questionId: string;
      selectedOptionId: string | null;
      essayText: string | null;
      isCorrect: boolean | null;
      scoreAwarded: number | null;
    }>;
  }>;
}

const EXAM_STATUS_BADGE: Record<ExamStatus, { label: string; cls: string }> = {
  DRAFT: {
    label: "Draft",
    cls: "bg-slate-500/15 text-slate-600 dark:text-slate-300",
  },
  PUBLISHED: {
    label: "Dipublikasikan",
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
  ARCHIVED: {
    label: "Diarsipkan",
    cls: "bg-zinc-500/15 text-zinc-500",
  },
};

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("id-ID", {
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
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const json = await res.json();
  if (!res.ok || !json.success) {
    const detailMsgs = Array.isArray(json?.error?.details)
      ? (json.error.details as Array<{ message?: string }>)
          .map((d) => d.message)
          .filter(Boolean)
          .join("; ")
      : "";
    throw new Error(
      detailMsgs || json?.error?.message || "Permintaan gagal",
    );
  }
  return json.data as T;
}

export default function CbtPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<StaffTab>("EXAMS");

  // Question Bank state
  const [selectedBankId, setSelectedBankId] = useState<string>("");
  const [showNewBankForm, setShowNewBankForm] = useState(false);
  const [bankTitle, setBankTitle] = useState("");
  const [bankSubjectId, setBankSubjectId] = useState("");
  const [bankGradeLevel, setBankGradeLevel] = useState(10);

  // Add Question state
  const [qType, setQType] = useState<QuestionType>("MULTIPLE_CHOICE");
  const [qPrompt, setQPrompt] = useState("");
  const [qPoints, setQPoints] = useState(10);
  const [qTrueFalseAnswer, setQTrueFalseAnswer] = useState<"TRUE" | "FALSE">("TRUE");
  const [qOptions, setQOptions] = useState([
    { id: "A", text: "", isCorrect: true },
    { id: "B", text: "", isCorrect: false },
    { id: "C", text: "", isCorrect: false },
    { id: "D", text: "", isCorrect: false },
  ]);

  // Exam Builder state
  const [showNewExamForm, setShowNewExamForm] = useState(false);
  const [examTitle, setExamTitle] = useState("");
  const [examTypeInput, setExamTypeInput] = useState<
    "UJIAN_BESAR" | "ULANGAN_HARIAN" | "PTS" | "PAS"
  >("ULANGAN_HARIAN");
  const [examSubjectId, setExamSubjectId] = useState("");
  const [examSemesterId, setExamSemesterId] = useState("");
  const [examClassIds, setExamClassIds] = useState<string[]>([]);
  const [examDuration, setExamDuration] = useState(60);
  const [examStartAt, setExamStartAt] = useState(() => {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  });
  const [examEndAt, setExamEndAt] = useState(() => {
    const d = new Date(Date.now() + 2 * 3600_000);
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  });
  const [examShuffle, setExamShuffle] = useState(true);
  const [examShowResult, setExamShowResult] = useState(true);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);

  // Results & Essay Grading state
  const [selectedResultExamId, setSelectedResultExamId] = useState<string>("");
  const [gradingAttemptId, setGradingAttemptId] = useState<string | null>(null);
  const [essayScores, setEssayScores] = useState<Record<string, number>>({});

  // Reopen Closed Exam modal state
  const [reopenExam, setReopenExam] = useState<ExamItem | null>(null);
  const [reopenStatus, setReopenStatus] = useState<"ONGOING" | "PUBLISHED">("ONGOING");
  const [reopenEndAt, setReopenEndAt] = useState("");

  // Admin Reopen/Reset single student attempt modal state
  const [attemptActionModal, setAttemptActionModal] = useState<{
    attemptId: string;
    studentName: string;
    studentNis: string;
    action: "REOPEN" | "RESET";
  } | null>(null);
  const [attemptExtraMinutes, setAttemptExtraMinutes] = useState(30);
  const [attemptActionReason, setAttemptActionReason] = useState(
    "Kendala teknis perangkat / akses akun peserta",
  );

  useEffect(() => {
    if (typeof window !== "undefined") {
      const tabParam = new URLSearchParams(window.location.search).get("tab");
      if (tabParam === "DAILY_REPORTS") {
        setActiveTab("DAILY_REPORTS");
      }
    }
  }, []);

  const meQuery = useWorkspaceSession();
  const effectiveRole = meQuery.data?.data?.user?.roleCode;
  const currentTeacherId = meQuery.data?.data?.user?.teacherStaff?.id ?? null;
  const permissions = meQuery.data?.data?.permissions;
  const isStudent = effectiveRole === "SISWA";
  const isStaff = Boolean(effectiveRole && effectiveRole !== "SISWA");
  const canCreateCbt = Boolean(
    permissions?.some((p) => p.module === "CBT" && p.action === "CREATE") ??
      (effectiveRole === "GURU" || effectiveRole === "ADMIN"),
  );

  const structureQuery = useQuery({
    queryKey: ["academics-structure"],
    queryFn: () => apiJson<AcademicStructure>("/api/v1/academics/structure"),
    enabled: isStaff,
  });

  const examsQuery = useQuery({
    queryKey: ["cbt-exams"],
    queryFn: () => apiJson<ExamItem[]>("/api/v1/cbt/exams?limit=50"),
    enabled: Boolean(effectiveRole),
  });

  const banksQuery = useQuery({
    queryKey: ["cbt-banks"],
    queryFn: () => apiJson<QuestionBankItem[]>("/api/v1/cbt/banks?limit=50"),
    enabled: isStaff,
  });

  const resultsQuery = useQuery({
    queryKey: ["cbt-exam-results", selectedResultExamId],
    queryFn: () =>
      apiJson<ExamResultsResponse>(
        `/api/v1/cbt/exams/${selectedResultExamId}/results`,
      ),
    enabled: isStaff && Boolean(selectedResultExamId),
  });

  const dailyReportsQuery = useQuery({
    queryKey: ["cbt-daily-reports"],
    queryFn: () =>
      apiJson<
        Array<{
          id: string;
          title: string;
          status: ExamStatus;
          subject: { id: string; code: string; name: string } | null;
          semester: { id: string; name: string } | null;
          teacher: { id: string; fullName: string } | null;
          classNames: string[];
          questionCount: number;
          totalAttempts: number;
          completedAttempts: number;
          averageScore: number | null;
          reportedToWakasekAt: string;
        }>
      >("/api/v1/cbt/daily-reports"),
    enabled: isStaff && activeTab === "DAILY_REPORTS",
  });

  const canManageAttemptReset =
    effectiveRole === "ADMIN" || effectiveRole === "WAKIL_KEPALA_SEKOLAH";

  const reopenOrResetMutation = useMutation({
    mutationFn: async () => {
      if (!attemptActionModal) throw new Error("Peserta belum dipilih");
      return apiJson<{ studentName: string; action: string }>(
        `/api/v1/cbt/attempts/${attemptActionModal.attemptId}/reopen`,
        {
          method: "POST",
          body: JSON.stringify({
            action: attemptActionModal.action,
            extraMinutes: attemptExtraMinutes,
            reason: attemptActionReason,
          }),
        },
      );
    },
    onSuccess: (res) => {
      toast.success(
        res.action === "REOPEN"
          ? `Akses ujian ${res.studentName} dibuka kembali!`
          : `Sesi ujian ${res.studentName} berhasil direset!`,
      );
      setAttemptActionModal(null);
      queryClient.invalidateQueries({ queryKey: ["cbt-exam-results"] });
      queryClient.invalidateQueries({ queryKey: ["cbt-exams"] });
    },
    onError: (err: Error) => toast.error("Gagal memproses akun ujian", err.message),
  });

  const activeBank = useMemo(() => {
    const list = banksQuery.data ?? [];
    if (selectedBankId) {
      const explicit = list.find((b) => b.id === selectedBankId);
      if (explicit) return explicit;
    }
    if (effectiveRole === "GURU" && currentTeacherId) {
      const ownBank = list.find((b) => b.teacher?.id === currentTeacherId);
      if (ownBank) return ownBank;
    }
    return list[0] ?? null;
  }, [banksQuery.data, selectedBankId, effectiveRole, currentTeacherId]);

  const canEditActiveBank = Boolean(
    activeBank &&
      canCreateCbt &&
      (effectiveRole !== "GURU" ||
        !currentTeacherId ||
        activeBank.teacher?.id === currentTeacherId),
  );

  const allBankQuestions = useMemo(() => {
    const banks = banksQuery.data ?? [];
    return banks.flatMap((bank) =>
      bank.questions.map((q) => ({
        ...q,
        bankTitle: bank.title,
        subjectName: bank.subject.name,
      })),
    );
  }, [banksQuery.data]);

  // Mutations
  const createBankMutation = useMutation({
    mutationFn: () => {
      const titleTrimmed = bankTitle.trim();
      const subjectId = bankSubjectId || structureQuery.data?.subjects[0]?.id;
      if (titleTrimmed.length < 2) {
        throw new Error("Judul bank soal minimal 2 karakter");
      }
      if (!subjectId) {
        throw new Error("Pilih mata pelajaran terlebih dahulu");
      }
      return apiJson<QuestionBankItem>("/api/v1/cbt/banks", {
        method: "POST",
        body: JSON.stringify({
          subjectId,
          title: titleTrimmed,
          gradeLevel: bankGradeLevel,
        }),
      });
    },
    onSuccess: (created) => {
      toast.success("Bank soal berhasil dibuat");
      setBankTitle("");
      setShowNewBankForm(false);
      setSelectedBankId(created.id);
      queryClient.invalidateQueries({ queryKey: ["cbt-banks"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const addQuestionMutation = useMutation({
    mutationFn: () => {
      if (!activeBank) throw new Error("Pilih bank soal terlebih dahulu");
      if (!canEditActiveBank) {
        throw new Error(
          `Bank soal ini dibuat oleh ${activeBank.teacher?.fullName ?? "guru lain"}. Buat bank soal milik Anda atau pilih bank milik Anda untuk menambahkan soal.`,
        );
      }
      const promptTrimmed = qPrompt.trim();
      if (!promptTrimmed) {
        throw new Error("Pertanyaan wajib diisi terlebih dahulu");
      }

      let payload: Record<string, unknown>;
      if (qType === "MULTIPLE_CHOICE") {
        const filledOptions = qOptions
          .map((o) => ({ ...o, text: o.text.trim() }))
          .filter((o) => o.text.length > 0);
        if (filledOptions.length < 2) {
          throw new Error(
            "Isi minimal 2 opsi jawaban pilihan ganda (misal opsi A dan B)",
          );
        }
        const normalizedOptions = filledOptions.some((o) => o.isCorrect)
          ? filledOptions
          : filledOptions.map((o, i) => ({ ...o, isCorrect: i === 0 }));
        payload = {
          type: qType,
          prompt: promptTrimmed,
          points: qPoints,
          options: normalizedOptions,
        };
      } else if (qType === "TRUE_FALSE") {
        payload = {
          type: qType,
          prompt: promptTrimmed,
          points: qPoints,
          correctAnswer: qTrueFalseAnswer,
        };
      } else {
        payload = {
          type: qType,
          prompt: promptTrimmed,
          points: qPoints,
        };
      }

      return apiJson(`/api/v1/cbt/banks/${activeBank.id}/questions`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      toast.success("Soal berhasil ditambahkan");
      setQPrompt("");
      setQOptions([
        { id: "A", text: "", isCorrect: true },
        { id: "B", text: "", isCorrect: false },
        { id: "C", text: "", isCorrect: false },
        { id: "D", text: "", isCorrect: false },
      ]);
      queryClient.invalidateQueries({ queryKey: ["cbt-banks"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const createExamMutation = useMutation({
    mutationFn: () =>
      apiJson("/api/v1/cbt/exams", {
        method: "POST",
        body: JSON.stringify({
          title: examTitle,
          examType:
            effectiveRole === "GURU" ? "ULANGAN_HARIAN" : examTypeInput,
          subjectId: examSubjectId || structureQuery.data?.subjects[0]?.id,
          semesterId:
            examSemesterId ||
            structureQuery.data?.semesters.find((s) => s.isActive)?.id ||
            structureQuery.data?.semesters[0]?.id,
          classRoomIds: examClassIds,
          durationMinutes: examDuration,
          startAt: new Date(examStartAt).toISOString(),
          endAt: new Date(examEndAt).toISOString(),
          shuffleQuestions: examShuffle,
          showResultImmediately: examShowResult,
          questions: selectedQuestionIds.map((qId, idx) => ({
            questionId: qId,
            orderIndex: idx,
          })),
        }),
      }),
    onSuccess: () => {
      toast.success("Ujian berhasil dijadwalkan");
      setExamTitle("");
      setSelectedQuestionIds([]);
      setShowNewExamForm(false);
      queryClient.invalidateQueries({ queryKey: ["cbt-exams"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const updateExamStatusMutation = useMutation({
    mutationFn: ({
      examId,
      status,
      endAt,
    }: {
      examId: string;
      status: ExamStatus;
      endAt?: string;
    }) =>
      apiJson(`/api/v1/cbt/exams/${examId}/publish`, {
        method: "PATCH",
        body: JSON.stringify(endAt ? { status, endAt } : { status }),
      }),
    onSuccess: () => {
      toast.success("Status ujian diperbarui");
      setReopenExam(null);
      queryClient.invalidateQueries({ queryKey: ["cbt-exams"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const gradeEssayMutation = useMutation({
    mutationFn: (attemptId: string) => {
      const grades = Object.entries(essayScores).map(
        ([questionId, scoreAwarded]) => ({
          questionId,
          scoreAwarded,
        }),
      );
      return apiJson(`/api/v1/cbt/attempts/${attemptId}/grade`, {
        method: "PATCH",
        body: JSON.stringify({ grades }),
      });
    },
    onSuccess: () => {
      toast.success("Nilai esai berhasil disimpan");
      setGradingAttemptId(null);
      setEssayScores({});
      queryClient.invalidateQueries({
        queryKey: ["cbt-exam-results", selectedResultExamId],
      });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const gradingAttempt = useMemo(() => {
    if (!gradingAttemptId || !resultsQuery.data) return null;
    return (
      resultsQuery.data.attempts.find((a) => a.id === gradingAttemptId) ?? null
    );
  }, [gradingAttemptId, resultsQuery.data]);

  return (
    <AppShell breadcrumbs={[{ label: "Akademik & Kesiswaan" }, { label: "CBT / Ujian" }]}>
      <div className="mx-auto max-w-[96rem] space-y-6">
        <PageHeroHeader
          icon={MonitorCheck}
          eyebrow="Evaluasi Daring"
          title="Computer Based Test (CBT)"
          description={
            isStudent
              ? "Ikuti ujian daring terjadwal dan pantau hasil evaluasi Anda."
              : "Kelola bank soal, jadwalkan ujian, pantau anti-cheat, dan nilai esai."
          }
          accentTone="sky"
          actions={
            !isStudent ? (
              <>
                <Link
                  href="/cbt/proctoring"
                  data-tour="cbt-proctoring-link"
                  className="btn-secondary"
                >
                  <ShieldAlert className="h-4 w-4 text-[var(--accent)]" />
                  Ruang &amp; Pengawas
                </Link>
                {canCreateCbt && (
                  <button
                    type="button"
                    data-tour="cbt-create-btn"
                    onClick={() => {
                      setActiveTab("EXAMS");
                      setShowNewExamForm((v) => !v);
                    }}
                    className="btn-primary"
                  >
                    <Plus className="h-4 w-4" />
                    Buat Ujian
                  </button>
                )}
              </>
            ) : undefined
          }
        />

        {meQuery.isError && (
          <ErrorBanner message={(meQuery.error as Error).message} />
        )}

        {/* STUDENT VIEW */}
        {isStudent && (
          <div data-tour="cbt-student-exams" className="space-y-6">
            {!examsQuery.isLoading &&
              !examsQuery.isError &&
              (examsQuery.data ?? []).some((ex) => Boolean(ex.proctoringEvent)) && (
                <div className="rounded-2xl border border-indigo-500/25 bg-indigo-500/8 p-4 shadow-xs sm:p-5">
                  <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-indigo-700 uppercase dark:text-indigo-300">
                    <ShieldAlert className="h-4 w-4" />
                    <span>Event Ujian &amp; Ruang Pengawasan Anda</span>
                  </div>
                  <div className="mt-3 grid gap-3 md:grid-cols-2">
                    {(examsQuery.data ?? [])
                      .filter((ex) => Boolean(ex.proctoringEvent))
                      .map((ex) => {
                        const pe = ex.proctoringEvent!;
                        return (
                          <div
                            key={`pe-${ex.id}-${pe.eventId}`}
                            className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
                          >
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-display text-sm font-bold text-[var(--text-primary)]">
                                  {pe.eventTitle}
                                </span>
                                <span
                                  className={cn(
                                    "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                                    pe.eventStatus === "ONGOING"
                                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                      : "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
                                  )}
                                >
                                  {pe.eventStatus === "ONGOING"
                                    ? "Event Berlangsung"
                                    : "Event Terjadwal"}
                                </span>
                              </div>
                              <p className="text-xs font-medium text-[var(--text-primary)]">
                                Ujian: {ex.title} ({ex.subject.name})
                              </p>
                              <p className="text-xs text-[var(--text-secondary)]">
                                Jadwal Event: {formatDateTime(pe.startsAt)} &ndash;{" "}
                                {formatDateTime(pe.endsAt)}
                              </p>
                              {pe.room ? (
                                <p className="text-xs text-[var(--text-secondary)]">
                                  Ruang:{" "}
                                  <strong className="text-[var(--text-primary)]">
                                    {pe.room.code} &mdash; {pe.room.name}
                                  </strong>
                                  {pe.room.seatNumber !== null
                                    ? ` • Kursi #${pe.room.seatNumber}`
                                    : ""}
                                  {pe.room.proctorNames.length > 0
                                    ? ` • Pengawas: ${pe.room.proctorNames.join(", ")}`
                                    : ""}
                                </p>
                              ) : (
                                <p className="text-xs text-amber-700 dark:text-amber-300">
                                  Menunggu penempatan ruang oleh Wakil Kepala Sekolah.
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}

            {examsQuery.isLoading ? (
              <div className="grid gap-4 md:grid-cols-2">
                <CardSkeleton />
                <CardSkeleton />
              </div>
            ) : examsQuery.isError ? (
              <ErrorBanner message={(examsQuery.error as Error).message} />
            ) : (examsQuery.data?.length ?? 0) === 0 ? (
              <EmptyState
                icon={<MonitorCheck className="h-8 w-8 text-[var(--accent)]" />}
                title="Belum Ada Ujian Tersedia"
                description="Saat ini belum ada ujian CBT yang dijadwalkan untuk kelas Anda."
              />
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {examsQuery.data?.map((exam) => {
                  const attempt = exam.myAttempt;
                  const isCompleted =
                    attempt && attempt.status !== "IN_PROGRESS";
                  const inProgress = attempt?.status === "IN_PROGRESS";

                  return (
                    <div
                      key={exam.id}
                      className="flex flex-col justify-between rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-sm"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="inline-block rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent)]">
                              {exam.subject.name}
                            </span>
                            <h2 className="mt-2 font-heading text-lg font-bold text-[var(--text-primary)]">
                              {exam.title}
                            </h2>
                          </div>
                          <span
                            className={cn(
                              "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                              EXAM_STATUS_BADGE[exam.status].cls,
                            )}
                          >
                            {EXAM_STATUS_BADGE[exam.status].label}
                          </span>
                        </div>

                        <div className="mt-4 grid grid-cols-2 gap-2 text-xs text-[var(--text-secondary)]">
                          <div className="flex items-center gap-1.5">
                            <Clock className="h-3.5 w-3.5" />
                            <span>Durasi: {exam.durationMinutes} menit</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <ClipboardList className="h-3.5 w-3.5" />
                            <span>{exam.questionCount ?? 0} Soal</span>
                          </div>
                          <div className="col-span-2">
                            Jadwal:{" "}
                            {exam.proctoringEvent
                              ? `${formatDateTime(exam.proctoringEvent.startsAt)} – ${formatDateTime(exam.proctoringEvent.endsAt)}`
                              : `${formatDateTime(exam.startAt)} – ${formatDateTime(exam.endAt)}`}
                          </div>
                        </div>

                        {exam.proctoringEvent && (
                          <div className="mt-3 rounded-lg border border-indigo-500/20 bg-indigo-500/5 px-3 py-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                                Event: {exam.proctoringEvent.eventTitle}
                              </span>
                              {exam.proctoringEvent.room && (
                                <span className="font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                                  {exam.proctoringEvent.room.code}
                                  {exam.proctoringEvent.room.seatNumber !== null
                                    ? ` • Kursi #${exam.proctoringEvent.room.seatNumber}`
                                    : ""}
                                </span>
                              )}
                            </div>
                            {exam.proctoringEvent.room && (
                              <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                                {exam.proctoringEvent.room.name}
                                {exam.proctoringEvent.room.proctorNames.length > 0
                                  ? ` • Pengawas: ${exam.proctoringEvent.room.proctorNames.join(", ")}`
                                  : ""}
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="mt-5 flex items-center justify-between border-t border-[var(--border-default)] pt-4">
                        {isCompleted ? (
                          <div className="flex w-full flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-sm">
                              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                              <div>
                                <span className="font-medium text-[var(--text-primary)]">
                                  {attempt.status === "GRADED"
                                    ? "Sudah Dinilai"
                                    : attempt.status === "EXPIRED"
                                      ? "Waktu Habis"
                                      : "Menunggu Penilaian Esai"}
                                </span>
                                {attempt.submittedAt && (
                                  <p className="text-[11px] text-[var(--text-secondary)]">
                                    Dikumpulkan: {formatDateTime(attempt.submittedAt)}
                                  </p>
                                )}
                              </div>
                            </div>
                            {attempt.totalScore !== null && (
                              <span className="rounded-lg bg-emerald-500/15 px-3 py-1 font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">
                                Skor: {attempt.totalScore}
                              </span>
                            )}
                          </div>
                        ) : (
                          <Link
                            href={`/cbt/exams/${exam.id}/take`}
                            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
                          >
                            <PlayCircle className="h-4 w-4" />
                            {inProgress ? "Lanjutkan Ujian" : "Mulai Ujian"}
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* STAFF / TEACHER VIEW */}
        {isStaff && (
          <div className="space-y-6">
            {/* Tabs */}
            <div className="flex gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-1">
              {(
                [
                  { id: "EXAMS", label: "Ujian & Jadwal", icon: MonitorCheck },
                  { id: "BANKS", label: "Bank Soal", icon: BookOpenCheck },
                  {
                    id: "RESULTS",
                    label: "Hasil & Penilaian Esai",
                    icon: FileCheck2,
                  },
                  {
                    id: "DAILY_REPORTS",
                    label: "Laporan Ulangan Harian",
                    icon: ClipboardList,
                  },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      "flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition",
                      active
                        ? "bg-[var(--accent)] text-white shadow-sm"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* TAB 1: EXAMS */}
            {activeTab === "EXAMS" && (
              <div className="space-y-6">
                {showNewExamForm && (
                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-sm">
                    <h2 className="font-heading text-lg font-bold text-[var(--text-primary)]">
                      Jadwalkan Ujian Baru
                    </h2>
                    <div className="mt-4 grid gap-4 md:grid-cols-2">
                      <div>
                        <label className="text-xs font-semibold text-[var(--text-secondary)]">
                          Judul Ujian
                        </label>
                        <input
                          type="text"
                          value={examTitle}
                          onChange={(e) => setExamTitle(e.target.value)}
                          placeholder="Contoh: PTS Matematika Semester 1"
                          className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-[var(--text-secondary)]">
                          Kategori Ujian
                        </label>
                        {effectiveRole === "GURU" ? (
                          <div className="mt-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs font-semibold text-sky-700 dark:text-sky-300">
                            Ulangan Harian Guru Mapel (Otomatis Dilaporkan ke Wakasek Kurikulum)
                          </div>
                        ) : (
                          <select
                            value={examTypeInput}
                            onChange={(e) =>
                              setExamTypeInput(
                                e.target.value as
                                  | "UJIAN_BESAR"
                                  | "ULANGAN_HARIAN"
                                  | "PTS"
                                  | "PAS",
                              )
                            }
                            className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                          >
                            <option value="UJIAN_BESAR">Ujian Besar / Sekolah</option>
                            <option value="PTS">Penilaian Tengah Semester (PTS)</option>
                            <option value="PAS">Penilaian Akhir Semester (PAS)</option>
                            <option value="ULANGAN_HARIAN">Ulangan Harian (Mapel)</option>
                          </select>
                        )}
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-[var(--text-secondary)]">
                          Mata Pelajaran
                        </label>
                        <select
                          value={
                            examSubjectId ||
                            structureQuery.data?.subjects[0]?.id ||
                            ""
                          }
                          onChange={(e) => setExamSubjectId(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                        >
                          {structureQuery.data?.subjects.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.code} - {s.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-[var(--text-secondary)]">
                          Semester
                        </label>
                        <select
                          value={
                            examSemesterId ||
                            structureQuery.data?.semesters.find((s) => s.isActive)
                              ?.id ||
                            structureQuery.data?.semesters[0]?.id ||
                            ""
                          }
                          onChange={(e) => setExamSemesterId(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                        >
                          {structureQuery.data?.semesters.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-[var(--text-secondary)]">
                          Durasi (Menit)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={600}
                          value={examDuration}
                          onChange={(e) =>
                            setExamDuration(Number(e.target.value))
                          }
                          className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-[var(--text-secondary)]">
                          Waktu Mulai
                        </label>
                        <input
                          type="datetime-local"
                          value={examStartAt}
                          onChange={(e) => setExamStartAt(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                        />
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-[var(--text-secondary)]">
                          Waktu Selesai
                        </label>
                        <input
                          type="datetime-local"
                          value={examEndAt}
                          onChange={(e) => setExamEndAt(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                        />
                      </div>
                    </div>

                    {/* ClassRooms */}
                    <div className="mt-4">
                      <label className="text-xs font-semibold text-[var(--text-secondary)]">
                        Kelas Peserta ({examClassIds.length} dipilih)
                      </label>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {structureQuery.data?.classRooms.map((cls) => {
                          const checked = examClassIds.includes(cls.id);
                          return (
                            <button
                              key={cls.id}
                              type="button"
                              onClick={() =>
                                setExamClassIds((prev) =>
                                  checked
                                    ? prev.filter((id) => id !== cls.id)
                                    : [...prev, cls.id],
                                )
                              }
                              className={cn(
                                "rounded-lg border px-3 py-1.5 text-xs font-medium transition",
                                checked
                                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                  : "border-[var(--border-default)] text-[var(--text-secondary)]",
                              )}
                            >
                              {cls.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Question Picker */}
                    <div className="mt-4">
                      <label className="text-xs font-semibold text-[var(--text-secondary)]">
                        Pilih Soal dari Bank Soal ({selectedQuestionIds.length}{" "}
                        dipilih)
                      </label>
                      <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto rounded-lg border border-[var(--border-default)] p-3">
                        {allBankQuestions.length === 0 ? (
                          <p className="text-xs text-[var(--text-secondary)]">
                            Belum ada soal di Bank Soal. Buat soal di tab Bank
                            Soal terlebih dahulu.
                          </p>
                        ) : (
                          allBankQuestions.map((q) => {
                            const selected = selectedQuestionIds.includes(q.id);
                            return (
                              <label
                                key={q.id}
                                className="flex cursor-pointer items-start gap-2.5 rounded-md p-1.5 hover:bg-[var(--bg-subtle)]"
                              >
                                <input
                                  type="checkbox"
                                  checked={selected}
                                  onChange={() =>
                                    setSelectedQuestionIds((prev) =>
                                      selected
                                        ? prev.filter((id) => id !== q.id)
                                        : [...prev, q.id],
                                    )
                                  }
                                  className="mt-1"
                                />
                                <div className="text-xs">
                                  <span className="font-semibold text-[var(--text-primary)]">
                                    [{q.type} • {q.points} poin]
                                  </span>{" "}
                                  <span className="text-[var(--text-secondary)]">
                                    {q.prompt}
                                  </span>
                                </div>
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-6">
                      <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                        <input
                          type="checkbox"
                          checked={examShuffle}
                          onChange={(e) => setExamShuffle(e.target.checked)}
                        />
                        Acak urutan soal untuk siswa
                      </label>
                      <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                        <input
                          type="checkbox"
                          checked={examShowResult}
                          onChange={(e) => setExamShowResult(e.target.checked)}
                        />
                        Tampilkan skor langsung setelah kumpul
                      </label>
                    </div>

                    <div className="mt-5 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowNewExamForm(false)}
                        className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm font-medium text-[var(--text-secondary)]"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={createExamMutation.isPending}
                        onClick={() => createExamMutation.mutate()}
                        className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {createExamMutation.isPending && (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        )}
                        Simpan Ujian
                      </button>
                    </div>
                  </div>
                )}

                {examsQuery.isLoading ? (
                  <TableSkeleton rows={5} columns={5} />
                ) : (examsQuery.data?.length ?? 0) === 0 ? (
                  <EmptyState
                    icon={
                      <MonitorCheck className="h-8 w-8 text-[var(--accent)]" />
                    }
                    title="Belum Ada Ujian"
                    description="Klik tombol Buat Ujian untuk menjadwalkan ujian CBT baru."
                  />
                ) : (
                  <>
                    <div className="space-y-3 md:hidden">
                      {examsQuery.data?.map((exam) => {
                        const canManageThisExam =
                          canCreateCbt &&
                          (effectiveRole !== "GURU" ||
                            Boolean(
                              currentTeacherId &&
                                exam.createdByTeacher?.id &&
                                exam.createdByTeacher.id === currentTeacherId,
                            ));
                        return (
                          <div
                            key={exam.id}
                            className="space-y-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-semibold text-[var(--text-primary)]">
                                  {exam.title}
                                </p>
                                <p className="text-xs text-[var(--text-secondary)]">
                                  {exam.subject.name} • {exam.durationMinutes} menit
                                </p>
                              </div>
                              <span
                                className={cn(
                                  "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                                  EXAM_STATUS_BADGE[exam.status].cls,
                                )}
                              >
                                {EXAM_STATUS_BADGE[exam.status].label}
                              </span>
                            </div>
                            <p className="text-xs text-[var(--text-secondary)]">
                              {formatDateTime(exam.startAt)} s/d {formatDateTime(exam.endAt)}
                            </p>
                            <div className="flex flex-wrap gap-2 pt-1">
                              {canManageThisExam && exam.status === "DRAFT" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateExamStatusMutation.mutate({
                                      examId: exam.id,
                                      status: "PUBLISHED",
                                    })
                                  }
                                  className="rounded-lg bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400"
                                >
                                  Publikasikan
                                </button>
                              )}
                              {canManageThisExam && exam.status === "PUBLISHED" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateExamStatusMutation.mutate({
                                      examId: exam.id,
                                      status: "ONGOING",
                                    })
                                  }
                                  className="rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400"
                                >
                                  Aktifkan
                                </button>
                              )}
                              {canManageThisExam &&
                                (exam.status === "PUBLISHED" || exam.status === "ONGOING") && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateExamStatusMutation.mutate({
                                        examId: exam.id,
                                        status: "CLOSED",
                                      })
                                    }
                                    className="rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400"
                                  >
                                    Tutup
                                  </button>
                                )}
                              {canManageThisExam && exam.status === "CLOSED" && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const twoHoursAhead = Date.now() + 2 * 3600_000;
                                    const existingEnd = new Date(exam.endAt).getTime();
                                    const targetDate = new Date(
                                      Math.max(twoHoursAhead, Number.isFinite(existingEnd) ? existingEnd : 0),
                                    );
                                    targetDate.setMinutes(
                                      targetDate.getMinutes() - targetDate.getTimezoneOffset(),
                                    );
                                    setReopenEndAt(targetDate.toISOString().slice(0, 16));
                                    setReopenStatus("ONGOING");
                                    setReopenExam(exam);
                                  }}
                                  className="rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
                                >
                                  Buka Kembali
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedResultExamId(exam.id);
                                  setActiveTab("RESULTS");
                                }}
                                className="rounded-lg border border-[var(--border-default)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]"
                              >
                                Hasil
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  <div className="hidden overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] md:block">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-xs uppercase text-[var(--text-secondary)]">
                        <tr>
                          <th className="px-4 py-3">Ujian</th>
                          <th className="px-4 py-3">Jadwal & Durasi</th>
                          <th className="px-4 py-3">Soal / Peserta</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-default)]">
                        {examsQuery.data?.map((exam) => (
                          <tr key={exam.id} className="hover:bg-[var(--bg-subtle)]/40">
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="font-semibold text-[var(--text-primary)]">
                                  {exam.title}
                                </p>
                                <span
                                  className={cn(
                                    "rounded-full px-2 py-0.5 text-[10px] font-bold",
                                    exam.examType === "ULANGAN_HARIAN"
                                      ? "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                                      : "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
                                  )}
                                >
                                  {exam.examType === "ULANGAN_HARIAN"
                                    ? "Ulangan Harian"
                                    : exam.examType ?? "Ujian Besar"}
                                </span>
                              </div>
                              <p className="text-xs text-[var(--text-secondary)]">
                                {exam.subject.name} • {exam.semester.name}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                              <p>{formatDateTime(exam.startAt)}</p>
                              <p>s/d {formatDateTime(exam.endAt)}</p>
                              <p className="font-medium text-[var(--text-primary)]">
                                {exam.durationMinutes} menit
                              </p>
                            </td>
                            <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">
                              <p>{exam._count?.examQuestions ?? 0} Soal</p>
                              <p>{exam._count?.attempts ?? 0} Peserta</p>
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={cn(
                                  "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                                  EXAM_STATUS_BADGE[exam.status].cls,
                                )}
                              >
                                {EXAM_STATUS_BADGE[exam.status].label}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="flex justify-end gap-2">
                                {(canCreateCbt &&
                                  (effectiveRole !== "GURU" ||
                                    Boolean(
                                      currentTeacherId &&
                                        exam.createdByTeacher?.id &&
                                        exam.createdByTeacher.id === currentTeacherId,
                                    ))) ? (
                                  <>
                                    {exam.status === "DRAFT" && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateExamStatusMutation.mutate({
                                            examId: exam.id,
                                            status: "PUBLISHED",
                                          })
                                        }
                                        className="rounded-lg bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-600 hover:bg-sky-500/25 dark:text-sky-400"
                                      >
                                        Publikasikan
                                      </button>
                                    )}
                                    {exam.status === "PUBLISHED" && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateExamStatusMutation.mutate({
                                            examId: exam.id,
                                            status: "ONGOING",
                                          })
                                        }
                                        className="rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-600 hover:bg-emerald-500/25 dark:text-emerald-400"
                                      >
                                        Aktifkan
                                      </button>
                                    )}
                                    {(exam.status === "PUBLISHED" ||
                                      exam.status === "ONGOING") && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateExamStatusMutation.mutate({
                                            examId: exam.id,
                                            status: "CLOSED",
                                          })
                                        }
                                        className="rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-600 hover:bg-amber-500/25 dark:text-amber-400"
                                      >
                                        Tutup
                                      </button>
                                    )}
                                    {exam.status === "CLOSED" && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const twoHoursAhead = Date.now() + 2 * 3600_000;
                                          const existingEnd = new Date(exam.endAt).getTime();
                                          const targetDate = new Date(
                                            Math.max(twoHoursAhead, Number.isFinite(existingEnd) ? existingEnd : 0),
                                          );
                                          targetDate.setMinutes(
                                            targetDate.getMinutes() - targetDate.getTimezoneOffset(),
                                          );
                                          setReopenEndAt(targetDate.toISOString().slice(0, 16));
                                          setReopenStatus("ONGOING");
                                          setReopenExam(exam);
                                        }}
                                        className="rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300"
                                      >
                                        Buka Kembali
                                      </button>
                                    )}
                                  </>
                                ) : (
                                  <span className="inline-flex items-center rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                                    Hanya Baca
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedResultExamId(exam.id);
                                    setActiveTab("RESULTS");
                                  }}
                                  className="rounded-lg border border-[var(--border-default)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                                >
                                  Hasil
                                </button>
                              </div>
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

            {/* TAB 2: QUESTION BANKS */}
            {activeTab === "BANKS" && (
              <div className="grid gap-6 lg:grid-cols-3">
                {/* Bank List */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-heading text-base font-bold text-[var(--text-primary)]">
                      Daftar Bank Soal
                    </h2>
                    {canCreateCbt && (
                      <button
                        type="button"
                        onClick={() => setShowNewBankForm((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Bank Baru
                      </button>
                    )}
                  </div>

                  {showNewBankForm && (
                    <div className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                      <input
                        type="text"
                        value={bankTitle}
                        onChange={(e) => setBankTitle(e.target.value)}
                        placeholder="Judul Bank Soal"
                        className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                      />
                      <select
                        value={
                          bankSubjectId ||
                          structureQuery.data?.subjects[0]?.id ||
                          ""
                        }
                        onChange={(e) => setBankSubjectId(e.target.value)}
                        className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                      >
                        {structureQuery.data?.subjects.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={1}
                        max={13}
                        value={bankGradeLevel}
                        onChange={(e) =>
                          setBankGradeLevel(Number(e.target.value))
                        }
                        placeholder="Tingkat (10/11/12)"
                        className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                      />
                      <button
                        type="button"
                        disabled={createBankMutation.isPending}
                        onClick={() => createBankMutation.mutate()}
                        className="w-full rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-white"
                      >
                        Simpan Bank Soal
                      </button>
                    </div>
                  )}

                  <div className="space-y-2">
                    {banksQuery.data?.map((bank) => {
                      const isOwnBank =
                        effectiveRole !== "GURU" ||
                        !currentTeacherId ||
                        bank.teacher?.id === currentTeacherId;
                      return (
                        <button
                          key={bank.id}
                          type="button"
                          onClick={() => setSelectedBankId(bank.id)}
                          className={cn(
                            "w-full rounded-xl border p-4 text-left transition",
                            activeBank?.id === bank.id
                              ? "border-[var(--accent)] bg-[var(--accent-soft)]/40"
                              : "border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]",
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-semibold text-[var(--text-primary)]">
                              {bank.title}
                            </p>
                            {effectiveRole === "GURU" && (
                              <span
                                className={cn(
                                  "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                                  isOwnBank
                                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                    : "bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
                                )}
                              >
                                {isOwnBank ? "Milik Anda" : "Hanya Baca"}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-[var(--text-secondary)]">
                            {bank.subject.name} • Kelas {bank.gradeLevel} •{" "}
                            {bank.questions.length} Soal
                          </p>
                          {bank.teacher?.fullName && (
                            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                              Pembuat: {bank.teacher.fullName}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Bank Detail + Add Question */}
                <div className="space-y-6 lg:col-span-2">
                  {activeBank ? (
                    <>
                      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="font-heading text-base font-bold text-[var(--text-primary)]">
                            Tambah Soal ke: {activeBank.title}
                          </h3>
                          {activeBank.teacher?.fullName && (
                            <span className="text-xs text-[var(--text-secondary)]">
                              Pemilik: {activeBank.teacher.fullName}
                            </span>
                          )}
                        </div>
                        {!canEditActiveBank ? (
                          <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-[var(--text-primary)]">
                            <p>
                              {!canCreateCbt
                                ? "Peran Anda hanya memiliki izin melihat bank soal (tidak dapat menambahkan soal)."
                                : `Bank soal ini milik ${activeBank.teacher?.fullName ?? "guru lain"}. Silakan pilih bank soal milik Anda atau buat bank soal baru untuk menambahkan soal.`}
                            </p>
                            {canCreateCbt && (
                              <button
                                type="button"
                                onClick={() => setShowNewBankForm(true)}
                                className="mt-2 inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-3 py-1.5 font-semibold text-white"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Buat Bank Soal Baru
                              </button>
                            )}
                          </div>
                        ) : (
                          <>
                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                          <div>
                            <label className="text-xs font-semibold text-[var(--text-secondary)]">
                              Tipe Soal
                            </label>
                            <select
                              value={qType}
                              onChange={(e) =>
                                setQType(e.target.value as QuestionType)
                              }
                              className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                            >
                              <option value="MULTIPLE_CHOICE">
                                Pilihan Ganda
                              </option>
                              <option value="TRUE_FALSE">Benar / Salah</option>
                              <option value="ESSAY">Esai / Uraian</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-xs font-semibold text-[var(--text-secondary)]">
                              Bobot Poin
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={100}
                              value={qPoints}
                              onChange={(e) =>
                                setQPoints(Number(e.target.value))
                              }
                              className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                            />
                          </div>
                        </div>

                        <div className="mt-3">
                          <label className="text-xs font-semibold text-[var(--text-secondary)]">
                            Pertanyaan
                          </label>
                          <textarea
                            rows={3}
                            value={qPrompt}
                            onChange={(e) => setQPrompt(e.target.value)}
                            placeholder="Tulis pertanyaan soal di sini..."
                            className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                          />
                        </div>

                        {qType === "MULTIPLE_CHOICE" && (
                          <div className="mt-3 space-y-2">
                            <label className="text-xs font-semibold text-[var(--text-secondary)]">
                              Opsi Jawaban (Pilih satu jawaban benar)
                            </label>
                            {qOptions.map((opt, idx) => (
                              <div key={opt.id} className="flex items-center gap-2">
                                <input
                                  type="radio"
                                  name="mc-correct"
                                  checked={opt.isCorrect}
                                  onChange={() =>
                                    setQOptions((prev) =>
                                      prev.map((o, i) => ({
                                        ...o,
                                        isCorrect: i === idx,
                                      })),
                                    )
                                  }
                                />
                                <span className="w-6 text-xs font-bold">
                                  {opt.id}.
                                </span>
                                <input
                                  type="text"
                                  value={opt.text}
                                  onChange={(e) =>
                                    setQOptions((prev) =>
                                      prev.map((o, i) =>
                                        i === idx
                                          ? { ...o, text: e.target.value }
                                          : o,
                                      ),
                                    )
                                  }
                                  placeholder={`Teks opsi ${opt.id}`}
                                  className="flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-1.5 text-sm"
                                />
                                {qOptions.length > 2 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setQOptions((prev) =>
                                        prev.filter((_, i) => i !== idx),
                                      )
                                    }
                                    className="text-red-500 hover:opacity-75"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {qType === "TRUE_FALSE" && (
                          <div className="mt-3 flex gap-4">
                            {(["TRUE", "FALSE"] as const).map((val) => (
                              <label
                                key={val}
                                className="flex items-center gap-2 text-sm"
                              >
                                <input
                                  type="radio"
                                  name="tf-correct"
                                  checked={qTrueFalseAnswer === val}
                                  onChange={() => setQTrueFalseAnswer(val)}
                                />
                                {val === "TRUE" ? "Benar (TRUE)" : "Salah (FALSE)"}
                              </label>
                            ))}
                          </div>
                        )}

                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                          {qType === "MULTIPLE_CHOICE" && qOptions.length < 5 ? (
                            <button
                              type="button"
                              onClick={() => {
                                const letters = ["A", "B", "C", "D", "E"];
                                const nextId =
                                  letters[qOptions.length] ??
                                  `O${qOptions.length + 1}`;
                                setQOptions((prev) => [
                                  ...prev,
                                  { id: nextId, text: "", isCorrect: false },
                                ]);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              Tambah Opsi
                            </button>
                          ) : (
                            <span />
                          )}
                          <button
                            type="button"
                            disabled={addQuestionMutation.isPending}
                            onClick={() => addQuestionMutation.mutate()}
                            className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                          >
                            {addQuestionMutation.isPending && (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            )}
                            Tambah Soal
                          </button>
                        </div>
                          </>
                        )}
                      </div>

                      <div className="space-y-3">
                        <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                          Daftar Soal ({activeBank.questions.length})
                        </h4>
                        {activeBank.questions.map((q, idx) => (
                          <div
                            key={q.id}
                            className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
                          >
                            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                               <span className="font-semibold text-[var(--accent)]">
                                 #{idx + 1} •{" "}
                                 {q.type === "MULTIPLE_CHOICE"
                                   ? "Pilihan Ganda"
                                   : q.type === "TRUE_FALSE"
                                     ? "Benar / Salah"
                                     : "Esai / Uraian"}
                               </span>
                              <span className="font-mono font-bold">
                                {q.points} Poin
                              </span>
                            </div>
                            <p className="mt-2 text-sm text-[var(--text-primary)]">
                              {q.prompt}
                            </p>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <EmptyState
                      icon={
                        <BookOpenCheck className="h-8 w-8 text-[var(--accent)]" />
                      }
                      title="Pilih atau Buat Bank Soal"
                      description="Buat bank soal terlebih dahulu untuk mulai menambahkan butir soal."
                    />
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: RESULTS & ESSAY GRADING */}
            {activeTab === "RESULTS" && (
              <div className="space-y-6">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <label className="text-sm font-semibold text-[var(--text-primary)]">
                    Pilih Ujian:
                  </label>
                  <select
                    value={selectedResultExamId}
                    onChange={(e) => {
                      setSelectedResultExamId(e.target.value);
                      setGradingAttemptId(null);
                    }}
                    className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm"
                  >
                    <option value="">-- Pilih Ujian --</option>
                    {examsQuery.data?.map((exam) => (
                      <option key={exam.id} value={exam.id}>
                        {exam.title} ({exam.subject.name})
                      </option>
                    ))}
                  </select>
                  {selectedResultExamId ? (
                    <PdfDownloadButton
                      url={`/api/v1/cbt/exams/${selectedResultExamId}/pdf`}
                      fallbackFilename={`hasil-cbt-${selectedResultExamId.slice(0, 8)}.pdf`}
                      label="Unduh Rekap Nilai (PDF)"
                    />
                  ) : null}
                </div>

                {resultsQuery.isLoading && <TableSkeleton rows={4} columns={5} />}

                {resultsQuery.data && (
                  <>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                        <p className="text-xs text-[var(--text-secondary)]">
                          Total Peserta
                        </p>
                        <p className="mt-1 font-mono text-2xl font-bold text-[var(--text-primary)]">
                          {resultsQuery.data.summary.totalAttempts}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                        <p className="text-xs text-[var(--text-secondary)]">
                          Rata-rata Skor
                        </p>
                        <p className="mt-1 font-mono text-2xl font-bold text-emerald-500">
                          {resultsQuery.data.summary.averageScore} /{" "}
                          {resultsQuery.data.exam.maxTotalScore}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                        <p className="text-xs text-[var(--text-secondary)]">
                          Menunggu Nilai Esai
                        </p>
                        <p className="mt-1 font-mono text-2xl font-bold text-amber-500">
                          {resultsQuery.data.summary.pendingEssayCount}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
                        <p className="text-xs text-[var(--text-secondary)]">
                          Anomali Anti-Cheat
                        </p>
                        <p className="mt-1 font-mono text-2xl font-bold text-red-500">
                          {resultsQuery.data.summary.flaggedAntiCheatCount}
                        </p>
                      </div>
                    </div>

                    {gradingAttempt && (
                      <div className="rounded-xl border border-[var(--accent)] bg-[var(--bg-surface)] p-5 shadow-md">
                        <div className="flex items-center justify-between">
                          <h3 className="font-heading text-base font-bold text-[var(--text-primary)]">
                            Penilaian Esai: {gradingAttempt.student.fullName} (
                            {gradingAttempt.student.nis})
                          </h3>
                          <button
                            type="button"
                            onClick={() => setGradingAttemptId(null)}
                            className="text-xs text-[var(--text-secondary)] underline"
                          >
                            Tutup
                          </button>
                        </div>
                        <div className="mt-4 space-y-4">
                          {resultsQuery.data.questions
                            .filter((q) => q.type === "ESSAY")
                            .map((q) => {
                              const ans = gradingAttempt.answers.find(
                                (a) => a.questionId === q.questionId,
                              );
                              return (
                                <div
                                  key={q.questionId}
                                  className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-4"
                                >
                                  <div className="flex items-center justify-between text-xs font-semibold">
                                    <span>{q.prompt}</span>
                                    <span className="text-[var(--accent)]">
                                      Maks: {q.points} poin
                                    </span>
                                  </div>
                                  <p className="mt-2 whitespace-pre-wrap rounded-md bg-[var(--bg-surface)] p-3 text-sm text-[var(--text-primary)]">
                                    {ans?.essayText || "(Tidak dijawab)"}
                                  </p>
                                  <div className="mt-3 flex items-center gap-3">
                                    <label className="text-xs font-medium">
                                      Skor Diberikan:
                                    </label>
                                    <input
                                      type="number"
                                      min={0}
                                      max={q.points}
                                      value={
                                        essayScores[q.questionId] ??
                                        ans?.scoreAwarded ??
                                        0
                                      }
                                      onChange={(e) =>
                                        setEssayScores((prev) => ({
                                          ...prev,
                                          [q.questionId]: Number(e.target.value),
                                        }))
                                      }
                                      className="w-24 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-sm"
                                    />
                                  </div>
                                </div>
                              );
                            })}
                        </div>
                        <div className="mt-4 flex justify-end">
                          <button
                            type="button"
                            disabled={gradeEssayMutation.isPending}
                            onClick={() =>
                              gradeEssayMutation.mutate(gradingAttempt.id)
                            }
                            className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
                          >
                            <Send className="h-4 w-4" />
                            Simpan Nilai Esai
                          </button>
                        </div>
                      </div>
                    )}

                      <div className="space-y-3 md:hidden">
                      {examsQuery.data?.map((exam) => {
                        const canManageThisExam =
                          canCreateCbt &&
                          (effectiveRole !== "GURU" ||
                            Boolean(
                              currentTeacherId &&
                                exam.createdByTeacher?.id &&
                                exam.createdByTeacher.id === currentTeacherId,
                            ));
                        return (
                          <div
                            key={exam.id}
                            className="space-y-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-semibold text-[var(--text-primary)]">
                                  {exam.title}
                                </p>
                                <p className="text-xs text-[var(--text-secondary)]">
                                  {exam.subject.name} • {exam.durationMinutes} menit
                                </p>
                              </div>
                              <span
                                className={cn(
                                  "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                                  EXAM_STATUS_BADGE[exam.status].cls,
                                )}
                              >
                                {EXAM_STATUS_BADGE[exam.status].label}
                              </span>
                            </div>
                            <p className="text-xs text-[var(--text-secondary)]">
                              {formatDateTime(exam.startAt)} s/d {formatDateTime(exam.endAt)}
                            </p>
                            <div className="flex flex-wrap gap-2 pt-1">
                              {canManageThisExam && exam.status === "DRAFT" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateExamStatusMutation.mutate({
                                      examId: exam.id,
                                      status: "PUBLISHED",
                                    })
                                  }
                                  className="rounded-lg bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-600 dark:text-sky-400"
                                >
                                  Publikasikan
                                </button>
                              )}
                              {canManageThisExam && exam.status === "PUBLISHED" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateExamStatusMutation.mutate({
                                      examId: exam.id,
                                      status: "ONGOING",
                                    })
                                  }
                                  className="rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400"
                                >
                                  Aktifkan
                                </button>
                              )}
                              {canManageThisExam &&
                                (exam.status === "PUBLISHED" || exam.status === "ONGOING") && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateExamStatusMutation.mutate({
                                        examId: exam.id,
                                        status: "CLOSED",
                                      })
                                    }
                                    className="rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400"
                                  >
                                    Tutup
                                  </button>
                                )}
                              {canManageThisExam && exam.status === "CLOSED" && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const twoHoursAhead = Date.now() + 2 * 3600_000;
                                    const existingEnd = new Date(exam.endAt).getTime();
                                    const targetDate = new Date(
                                      Math.max(twoHoursAhead, Number.isFinite(existingEnd) ? existingEnd : 0),
                                    );
                                    targetDate.setMinutes(
                                      targetDate.getMinutes() - targetDate.getTimezoneOffset(),
                                    );
                                    setReopenEndAt(targetDate.toISOString().slice(0, 16));
                                    setReopenStatus("ONGOING");
                                    setReopenExam(exam);
                                  }}
                                  className="rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
                                >
                                  Buka Kembali
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedResultExamId(exam.id);
                                  setActiveTab("RESULTS");
                                }}
                                className="rounded-lg border border-[var(--border-default)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]"
                              >
                                Hasil
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  <div className="hidden overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] md:block">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/60 text-xs uppercase text-[var(--text-secondary)]">
                          <tr>
                            <th className="px-4 py-3">Siswa</th>
                            <th className="px-4 py-3">Status</th>
                            <th className="px-4 py-3">Skor</th>
                            <th className="px-4 py-3">Telemetri Anti-Cheat</th>
                            <th className="px-4 py-3 text-right">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-default)]">
                          {resultsQuery.data.attempts.map((a) => {
                            const hasAlert =
                              a.tabSwitchCount > 0 || a.fullscreenExitCount > 0;
                            const hasEssayQuestions =
                              resultsQuery.data.questions.some(
                                (q) => q.type === "ESSAY",
                              );
                            return (
                              <tr key={a.id}>
                                <td className="px-4 py-3">
                                  <p className="font-semibold text-[var(--text-primary)]">
                                    {a.student.fullName}
                                  </p>
                                  <p className="text-xs text-[var(--text-secondary)]">
                                    NIS: {a.student.nis}
                                  </p>
                                </td>
                                <td className="px-4 py-3 text-xs font-semibold">
                                  {a.status}
                                </td>
                                <td className="px-4 py-3 font-mono font-bold">
                                  {a.totalScore ?? "-"}
                                </td>
                                <td className="px-4 py-3 text-xs">
                                  {hasAlert ? (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2.5 py-0.5 font-semibold text-red-600 dark:text-red-400">
                                      <ShieldAlert className="h-3.5 w-3.5" />
                                      Tab: {a.tabSwitchCount} • Fullscreen:{" "}
                                      {a.fullscreenExitCount}
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-emerald-600">
                                      <Sparkles className="h-3.5 w-3.5" />
                                      Normal
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                    {hasEssayQuestions &&
                                      a.status !== "IN_PROGRESS" && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setGradingAttemptId(a.id);
                                            const initial: Record<string, number> =
                                              {};
                                            for (const q of resultsQuery.data.questions.filter(
                                              (x) => x.type === "ESSAY",
                                            )) {
                                              const ans = a.answers.find(
                                                (x) => x.questionId === q.questionId,
                                              );
                                              initial[q.questionId] =
                                                ans?.scoreAwarded ?? 0;
                                            }
                                            setEssayScores(initial);
                                          }}
                                          className="rounded-lg bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)]"
                                        >
                                          Nilai Esai
                                        </button>
                                      )}
                                    {canManageAttemptReset && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setAttemptActionModal({
                                              attemptId: a.id,
                                              studentName: a.student.fullName,
                                              studentNis: a.student.nis,
                                              action: "REOPEN",
                                            })
                                          }
                                          className="rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300"
                                        >
                                          Buka Akses
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setAttemptActionModal({
                                              attemptId: a.id,
                                              studentName: a.student.fullName,
                                              studentNis: a.student.nis,
                                              action: "RESET",
                                            })
                                          }
                                          className="rounded-lg bg-red-500/15 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-500/25 dark:text-red-300"
                                        >
                                          Reset Akun
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}

                {!selectedResultExamId && (
                  <EmptyState
                    icon={
                      <AlertTriangle className="h-8 w-8 text-[var(--accent)]" />
                    }
                    title="Pilih Ujian"
                    description="Pilih ujian dari daftar di atas untuk melihat rekap skor, telemetri anti-cheat, dan penilaian esai."
                  />
                )}
              </div>
            )}

            {/* TAB 4: DAILY REPORTS FOR WAKASEK KURIKULUM */}
            {activeTab === "DAILY_REPORTS" && (
              <div className="space-y-4 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5">
                <div>
                  <h2 className="font-heading text-lg font-bold text-[var(--text-primary)]">
                    Laporan Ulangan Harian Guru Mata Pelajaran
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Setiap ulangan harian yang dibuat Guru Mata Pelajaran otomatis tercatat di sini untuk pemantauan Wakil Bidang Kurikulum.
                  </p>
                </div>

                {dailyReportsQuery.isLoading ? (
                  <TableSkeleton rows={4} columns={5} />
                ) : dailyReportsQuery.isError ? (
                  <ErrorBanner message={(dailyReportsQuery.error as Error).message} />
                ) : !dailyReportsQuery.data?.length ? (
                  <EmptyState
                    icon={<ClipboardList className="h-7 w-7 text-[var(--accent)]" />}
                    title="Belum ada laporan ulangan harian"
                    description="Ketika guru mata pelajaran membuat ulangan harian, laporannya akan langsung muncul di halaman ini."
                  />
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-[var(--border-default)]">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[var(--border-default)] bg-[var(--bg-subtle)]/70 uppercase text-[var(--text-secondary)]">
                        <tr>
                          <th className="px-4 py-3">Judul Ulangan Harian</th>
                          <th className="px-4 py-3">Guru & Mapel</th>
                          <th className="px-4 py-3">Kelas</th>
                          <th className="px-4 py-3 text-center">Peserta / Rata-Rata</th>
                          <th className="px-4 py-3">Status & Dilaporkan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-default)]">
                        {dailyReportsQuery.data.map((r) => (
                          <tr key={r.id}>
                            <td className="px-4 py-3 font-semibold text-[var(--text-primary)]">
                              {r.title}
                              <p className="font-normal text-[var(--text-secondary)]">
                                {r.questionCount} soal
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-[var(--text-primary)]">
                                {r.teacher?.fullName ?? "-"}
                              </p>
                              <p className="text-[var(--text-secondary)]">
                                {r.subject?.name ?? "-"}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap gap-1">
                                {r.classNames.map((cnm) => (
                                  <span
                                    key={cnm}
                                    className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 font-medium"
                                  >
                                    {cnm}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-center font-mono">
                              <p>
                                {r.completedAttempts}/{r.totalAttempts} selesai
                              </p>
                              <p className="font-bold text-[var(--accent)]">
                                Rata-rata: {r.averageScore ?? "-"}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                {r.status}
                              </span>
                              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                                {formatDateTime(r.reportedToWakasekAt)}
                              </p>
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
        )}

        {reopenExam && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
            <div className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-xl">
              <h3 className="font-heading text-lg font-bold text-[var(--text-primary)]">
                Buka Kembali Ujian CBT
              </h3>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                {reopenExam.title} • {reopenExam.subject.name}
              </p>

              <div className="mt-4 space-y-3">
                <div>
                  <label className="text-xs font-semibold text-[var(--text-secondary)]">
                    Status Setelah Dibuka
                  </label>
                  <select
                    value={reopenStatus}
                    onChange={(e) =>
                      setReopenStatus(e.target.value as "ONGOING" | "PUBLISHED")
                    }
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  >
                    <option value="ONGOING">Berlangsung (Langsung Dapat Dikerjakan)</option>
                    <option value="PUBLISHED">Dipublikasikan (Siap Dimulai)</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-[var(--text-secondary)]">
                    Batas Akhir Baru (Perpanjang Jadwal)
                  </label>
                  <input
                    type="datetime-local"
                    value={reopenEndAt}
                    onChange={(e) => setReopenEndAt(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                    Siswa yang belum mengumpulkan jawaban akan dapat mengakses ujian kembali hingga batas akhir ini.
                  </p>
                </div>
              </div>

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReopenExam(null)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={updateExamStatusMutation.isPending}
                  onClick={() => {
                    const parsedEndAt = reopenEndAt
                      ? new Date(reopenEndAt).toISOString()
                      : undefined;
                    updateExamStatusMutation.mutate({
                      examId: reopenExam.id,
                      status: reopenStatus,
                      endAt: parsedEndAt,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {updateExamStatusMutation.isPending && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Buka Kembali Ujian
                </button>
              </div>
            </div>
          </div>
        )}

        {attemptActionModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
            <div className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-xl">
              <h3 className="font-heading text-lg font-bold text-[var(--text-primary)]">
                {attemptActionModal.action === "REOPEN"
                  ? "Buka Kembali Akses Ujian Peserta"
                  : "Reset Total Sesi Ujian Peserta"}
              </h3>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                {attemptActionModal.studentName} (NIS: {attemptActionModal.studentNis})
              </p>

              <div className="mt-4 space-y-3">
                {attemptActionModal.action === "REOPEN" ? (
                  <div>
                    <label className="text-xs font-semibold text-[var(--text-secondary)]">
                      Tambahan Waktu (menit)
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={300}
                      value={attemptExtraMinutes}
                      onChange={(e) => setAttemptExtraMinutes(Number(e.target.value))}
                      className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                    />
                  </div>
                ) : (
                  <p className="rounded-lg bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
                    Reset akun akan menghapus sesi pengerjaan saat ini agar siswa dapat mengulang soal dari awal (tercatat di AuditLog).
                  </p>
                )}

                <div>
                  <label className="text-xs font-semibold text-[var(--text-secondary)]">
                    Alasan Admin / Operator
                  </label>
                  <input
                    type="text"
                    value={attemptActionReason}
                    onChange={(e) => setAttemptActionReason(e.target.value)}
                    placeholder="Contoh: Mati lampu / browser crash saat ujian besar..."
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAttemptActionModal(null)}
                  className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)]"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={reopenOrResetMutation.isPending || attemptActionReason.trim().length < 3}
                  onClick={() => reopenOrResetMutation.mutate()}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white disabled:opacity-50",
                    attemptActionModal.action === "REOPEN"
                      ? "bg-emerald-600 hover:bg-emerald-700"
                      : "bg-red-600 hover:bg-red-700",
                  )}
                >
                  {reopenOrResetMutation.isPending && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  {attemptActionModal.action === "REOPEN"
                    ? "Buka Kembali Akun"
                    : "Reset Sesi Sekarang"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
