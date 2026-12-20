"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  Maximize2,
  Send,
  ShieldAlert,
} from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { ErrorBanner, toast } from "@/components/ui/states";
import { cn } from "@/lib/utils";
import { createAnswerQueue } from "@/lib/cbt-answer-queue";
import {
  ExamScreenShareConsent,
  type StudentShareUiStatus,
} from "@/components/cbt/ExamScreenShareConsent";

interface SanitizedQuestion {
  questionId: string;
  orderIndex: number;
  type: "MULTIPLE_CHOICE" | "TRUE_FALSE" | "ESSAY";
  prompt: string;
  imageUrl: string | null;
  points: number;
  options: Array<{ id: string; text: string }>;
}

interface StartExamPayload {
  attempt: {
    id: string;
    examId: string;
    examRoomId?: string | null;
    status: string;
    startedAt: string;
    expiresAt: string;
    tabSwitchCount: number;
    fullscreenExitCount: number;
    serverNow: string;
  };
  exam: {
    id: string;
    title: string;
    subject: { id: string; code: string; name: string };
    durationMinutes: number;
    showResultImmediately: boolean;
  };
  questions: SanitizedQuestion[];
  savedAnswers: Array<{
    questionId: string;
    selectedOptionId: string | null;
    essayText: string | null;
  }>;
  proctoring?: {
    roomId: string;
    roomCode: string;
    roomName: string;
    eventId: string;
    eventTitle: string;
    eventStatus: string;
    liveKitConfigured: boolean;
  } | null;
}

interface SubmitResult {
  id: string;
  status: string;
  totalScore: number | null;
  hasEssay: boolean;
  maxTotalScore: number;
}

type SaveState = "IDLE" | "SAVING" | "SAVED" | "ERROR";

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0
    ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}`
    : `${pad(mins)}:${pad(secs)}`;
}

export default function TakeExamPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const examId = params?.id;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [session, setSession] = useState<StartExamPayload | null>(null);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<
    Record<string, { selectedOptionId?: string | null; essayText?: string | null }>
  >({});
  const [saveState, setSaveState] = useState<SaveState>("IDLE");
  const [isOnline, setIsOnline] = useState(true);

  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [remainingMs, setRemainingMs] = useState<number>(0);

  const [tabWarnings, setTabWarnings] = useState(0);
  const [fullscreenWarnings, setFullscreenWarnings] = useState(0);
  const [shareStatus, setShareStatus] =
    useState<StudentShareUiStatus>("NOT_SHARING");
  const [shareSupported, setShareSupported] = useState(true);
  const wasDomFullscreenRef = useRef(false);
  const wasF11FullscreenRef = useRef(false);
  const lastFullscreenExitMsRef = useRef(0);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<SubmitResult | null>(
    null,
  );

  const saveTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const sessionRef = useRef<StartExamPayload | null>(null);
  const submittedResultRef = useRef<SubmitResult | null>(null);
  const answerQueueRef = useRef(createAnswerQueue(async (questionId: string, answer: string) => {
    const currentSession = sessionRef.current;
    if (!currentSession || submittedResultRef.current) return;
    const res = await fetch(`/api/v1/cbt/attempts/${currentSession.attempt.id}/answer`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questionId, selectedOptionId: answer }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) throw new Error(json?.error?.message ?? "Gagal menyimpan");
  }));
  const autoSubmittedRef = useRef(false);

  // Start or resume attempt on mount
  useEffect(() => {
    if (!examId) return;
    let active = true;

    async function initAttempt() {
      try {
        setLoading(true);
        const res = await fetch(`/api/v1/cbt/exams/${examId}/start`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json?.error?.message ?? "Gagal memulai ujian");
        }
        if (!active) return;

        const data = json.data as StartExamPayload;
        setSession(data);
        sessionRef.current = data;
        setTabWarnings(data.attempt.tabSwitchCount);
        setFullscreenWarnings(data.attempt.fullscreenExitCount);

        const offset = new Date(data.attempt.serverNow).getTime() - Date.now();
        setClockOffsetMs(offset);
        setRemainingMs(
          Math.max(
            0,
            new Date(data.attempt.expiresAt).getTime() - (Date.now() + offset),
          ),
        );

        const initialAnswers: Record<
          string,
          { selectedOptionId?: string | null; essayText?: string | null }
        > = {};
        for (const a of data.savedAnswers) {
          initialAnswers[a.questionId] = {
            selectedOptionId: a.selectedOptionId,
            essayText: a.essayText,
          };
        }
        setAnswers(initialAnswers);
      } catch (err) {
        if (active) {
          setLoadError(
            err instanceof Error ? err.message : "Gagal memuat sesi ujian",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    initAttempt();
    return () => {
      active = false;
    };
  }, [examId]);

  const handleSubmitExam = useCallback(async () => {
    if (!session || submitting || submittedResult) return;
    setSubmitting(true);
    try {
      const res = await fetch(
        `/api/v1/cbt/attempts/${session.attempt.id}/submit`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        },
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal mengumpulkan ujian");
      }
      setSubmittedResult(json.data as SubmitResult);
      submittedResultRef.current = json.data as SubmitResult;
      setConfirmOpen(false);
      toast.success("Ujian berhasil dikumpulkan");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Gagal mengumpulkan ujian",
      );
    } finally {
      setSubmitting(false);
    }
  }, [session, submitting, submittedResult]);

  // Server-synced countdown timer
  useEffect(() => {
    if (!session || submittedResult) return;
    const expiresAtMs = new Date(session.attempt.expiresAt).getTime();

    const interval = setInterval(() => {
      const nowServer = Date.now() + clockOffsetMs;
      const left = Math.max(0, expiresAtMs - nowServer);
      setRemainingMs(left);

      if (left <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        handleSubmitExam();
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [session, clockOffsetMs, submittedResult, handleSubmitExam]);

  // Anti-cheat telemetry: visibilitychange + DOM fullscreenchange + F11 resize exit
  useEffect(() => {
    if (!session || submittedResult) return;
    const attemptId = session.attempt.id;

    async function sendTelemetry(event: "TAB_SWITCH" | "FULLSCREEN_EXIT") {
      try {
        const res = await fetch(`/api/v1/cbt/attempts/${attemptId}/telemetry`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ event }),
        });
        const json = await res.json();
        if (res.ok && json.success) {
          setTabWarnings(json.data.tabSwitchCount);
          setFullscreenWarnings(json.data.fullscreenExitCount);
        }
      } catch {
        // Best-effort telemetry
      }
    }

    const isDomFullscreen = () =>
      Boolean(
        document.fullscreenElement ||
          (document as Document & { webkitFullscreenElement?: Element | null })
            .webkitFullscreenElement,
      );

    const isF11Fullscreen = () =>
      typeof window.screen?.height === "number" &&
      window.screen.height > 0 &&
      window.innerHeight >= window.screen.height - 2 &&
      window.innerWidth >= window.screen.width - 2 &&
      window.outerHeight - window.innerHeight <= 12;

    if (isDomFullscreen()) {
      wasDomFullscreenRef.current = true;
    }
    if (isF11Fullscreen()) {
      wasF11FullscreenRef.current = true;
    }

    const onVisibilityChange = () => {
      if (document.hidden) {
        setTabWarnings((c) => c + 1);
        void sendTelemetry("TAB_SWITCH");
      }
    };

    const recordFullscreenExit = () => {
      const nowMs = Date.now();
      if (nowMs - lastFullscreenExitMsRef.current > 400) {
        lastFullscreenExitMsRef.current = nowMs;
        setFullscreenWarnings((c) => c + 1);
        void sendTelemetry("FULLSCREEN_EXIT");
      }
    };

    const checkFullscreenState = () => {
      const domFs = isDomFullscreen();
      if (domFs) {
        wasDomFullscreenRef.current = true;
      } else if (wasDomFullscreenRef.current) {
        wasDomFullscreenRef.current = false;
        recordFullscreenExit();
        return;
      }

      const f11Fs = isF11Fullscreen();
      if (f11Fs) {
        wasF11FullscreenRef.current = true;
      } else if (wasF11FullscreenRef.current) {
        wasF11FullscreenRef.current = false;
        recordFullscreenExit();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    document.addEventListener("fullscreenchange", checkFullscreenState);
    document.addEventListener("webkitfullscreenchange", checkFullscreenState);
    window.addEventListener("resize", checkFullscreenState);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.removeEventListener("fullscreenchange", checkFullscreenState);
      document.removeEventListener(
        "webkitfullscreenchange",
        checkFullscreenState,
      );
      window.removeEventListener("resize", checkFullscreenState);
    };
  }, [session, submittedResult]);

  // Periodic idempotent heartbeat while attempt is IN_PROGRESS
  useEffect(() => {
    if (
      !session ||
      submittedResult ||
      session.attempt.status !== "IN_PROGRESS"
    ) {
      return;
    }

    const attemptId = session.attempt.id;
    const rawInterval = Number.parseInt(
      process.env.NEXT_PUBLIC_CBT_HEARTBEAT_INTERVAL_MS ?? "",
      10,
    );
    const intervalMs = Number.isFinite(rawInterval)
      ? Math.min(60_000, Math.max(10_000, rawInterval))
      : 20_000;

    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const jitterDelay = (baseMs: number) => {
      const spread = Math.round(baseMs * 0.15);
      return Math.max(5_000, baseMs + Math.floor((Math.random() * 2 - 1) * spread));
    };

    const scheduleNext = () => {
      if (!active || submittedResultRef.current) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void sendHeartbeat();
      }, jitterDelay(intervalMs));
    };

    async function sendHeartbeat() {
      if (!active || submittedResultRef.current) return;
      if (document.visibilityState !== "visible" || !navigator.onLine) {
        scheduleNext();
        return;
      }
      try {
        const res = await fetch(`/api/v1/cbt/attempts/${attemptId}/heartbeat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        });
        if (!res.ok) {
          scheduleNext();
          return;
        }
        const json = await res.json();
        if (json?.success && json.data?.active === false) {
          active = false;
          if (timer) {
            clearTimeout(timer);
            timer = null;
          }
          return;
        }
      } catch {
        // Best-effort heartbeat; next jittered timeout or online event will retry
      }
      scheduleNext();
    }

    const initialJitterMs = 200 + Math.floor(Math.random() * 1600);
    timer = setTimeout(() => {
      void sendHeartbeat();
    }, initialJitterMs);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void sendHeartbeat();
      }
    };
    const onOnline = () => {
      void sendHeartbeat();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
    };
  }, [session, submittedResult]);

  // Debounced auto-save
  useEffect(() => {
    const handleOnline = () => { setIsOnline(true); setSaveState("SAVING"); void answerQueueRef.current.flush().then(() => setSaveState("SAVED")).catch(() => setSaveState("ERROR")); };
    const handleOffline = () => { setIsOnline(false); setSaveState("ERROR"); };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    setIsOnline(navigator.onLine);
    return () => { window.removeEventListener("online", handleOnline); window.removeEventListener("offline", handleOffline); };
  }, []);

  const persistAnswer = useCallback(
    (
      questionId: string,
      payload: { selectedOptionId?: string | null; essayText?: string | null },
    ) => {
      if (!session || submittedResult) return;
       setAnswers((prev) => ({
        ...prev,
        [questionId]: { ...prev[questionId], ...payload },
      }));
      setSaveState("SAVING");

      if (saveTimersRef.current[questionId]) {
        clearTimeout(saveTimersRef.current[questionId]);
      }

       saveTimersRef.current[questionId] = setTimeout(async () => {
         try {
           if (!isOnline) throw new Error("Tidak ada koneksi internet");
           const answer = payload.selectedOptionId ?? payload.essayText ?? "";
           answerQueueRef.current.set(questionId, answer);
           await answerQueueRef.current.flush();
           setSaveState("SAVED");
         } catch {
           setSaveState("ERROR");
         }
       }, 450);
    },
    [session, submittedResult, isOnline],
  );

  const currentQuestion = session?.questions[currentIndex] ?? null;

  const answeredCount = useMemo(() => {
    if (!session) return 0;
    return session.questions.filter((q) => {
      const a = answers[q.questionId];
      if (!a) return false;
      if (q.type === "ESSAY") return Boolean(a.essayText?.trim());
      return Boolean(a.selectedOptionId);
    }).length;
  }, [session, answers]);

  const enterFullscreen = async () => {
    try {
      await document.documentElement.requestFullscreen();
      wasDomFullscreenRef.current = true;
    } catch {
      toast.error("Browser tidak mengizinkan mode layar penuh");
    }
  };

  const handleShareStatusChange = useCallback(
    (nextStatus: StudentShareUiStatus, supported: boolean) => {
      setShareStatus(nextStatus);
      setShareSupported(supported);
    },
    [],
  );

  if (loading) {
    return (
      <AppShell>
        <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-[var(--accent)]" />
          <p className="text-sm text-[var(--text-secondary)]">
            Menyiapkan lembar ujian CBT...
          </p>
        </div>
      </AppShell>
    );
  }

  if (loadError || !session) {
    return (
      <AppShell>
        <div className="mx-auto max-w-xl space-y-4 py-8">
          <ErrorBanner message={loadError ?? "Sesi ujian tidak tersedia"} />
          <button
            type="button"
            onClick={() => router.push("/cbt")}
            className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm font-medium"
          >
            Kembali ke Daftar Ujian
          </button>
        </div>
      </AppShell>
    );
  }

  if (submittedResult) {
    return (
      <AppShell>
        <div className="mx-auto max-w-lg rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center shadow-sm">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
          <h1 className="mt-4 font-heading text-2xl font-bold text-[var(--text-primary)]">
            Ujian Telah Dikumpulkan
          </h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            {session.exam.title} ({session.exam.subject.name})
          </p>

          <div className="mt-6 rounded-xl bg-[var(--bg-subtle)] p-4">
            <p className="text-xs text-[var(--text-secondary)]">Status</p>
            <p className="mt-1 text-base font-bold text-[var(--text-primary)]">
              {submittedResult.hasEssay
                ? "Menunggu Penilaian Esai oleh Guru"
                : "Selesai & Dinilai Otomatis"}
            </p>
            {submittedResult.totalScore !== null && (
              <p className="mt-3 font-mono text-3xl font-bold text-emerald-500">
                {submittedResult.totalScore} / {submittedResult.maxTotalScore}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => router.push("/cbt")}
            className="mt-6 w-full rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-white"
          >
            Kembali ke Daftar Ujian
          </button>
        </div>
      </AppShell>
    );
  }

  const totalQuestions = session.questions.length;
  const isLowTime = remainingMs <= 5 * 60_000;

  return (
    <AppShell>
      <div className="space-y-4">
        {/* Top Bar: Title, Timer, Auto-save, Fullscreen */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-sm">
          <div>
            <p className="text-xs font-semibold text-[var(--accent)]">
              {session.exam.subject.name}
            </p>
            <h1 className="font-heading text-lg font-bold text-[var(--text-primary)]">
              {session.exam.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Auto-save indicator */}
             <div role="status" aria-live="polite" className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              {saveState === "SAVING" && (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-500" />
                  <span>Menyimpan...</span>
                </>
              )}
              {saveState === "SAVED" && (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  <span className="text-emerald-600 dark:text-emerald-400">
                    Tersimpan
                  </span>
                </>
              )}
              {saveState === "ERROR" && (
                   <span className="text-red-600 dark:text-red-400">{isOnline ? "Gagal menyimpan — coba lagi" : "Offline — jawaban akan dicoba lagi"}</span>
              )}
            </div>

            {!isOnline && <span className="rounded-lg bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-700 dark:text-amber-300">Koneksi terputus</span>}

            <button
              type="button"
              onClick={enterFullscreen}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Layar Penuh
            </button>

            {/* Countdown */}
            <div
              className={cn(
                "flex items-center gap-2 rounded-lg px-3.5 py-2 font-mono text-sm font-bold",
                isLowTime
                  ? "bg-red-500/15 text-red-600 dark:text-red-400"
                  : "bg-[var(--accent-soft)] text-[var(--accent)]",
              )}
            >
              <Clock className="h-4 w-4" />
              <span>{formatCountdown(remainingMs)}</span>
            </div>
          </div>
        </div>

        {/* Phase 3: Optional Exam Screen Share Consent when assigned to active ExamRoom */}
        {session.proctoring && (
          <ExamScreenShareConsent
            roomId={session.proctoring.roomId}
            roomCode={session.proctoring.roomCode}
            roomName={session.proctoring.roomName}
            eventTitle={session.proctoring.eventTitle}
            attemptId={session.attempt.id}
            active={
              !submittedResult && session.attempt.status === "IN_PROGRESS"
            }
            liveKitConfigured={session.proctoring.liveKitConfigured}
            onStatusChange={handleShareStatusChange}
          />
        )}

        {/* Anti-Cheat Warning Banner */}
        {(tabWarnings > 0 || fullscreenWarnings > 0) && (
          <div
            role="status"
            className="flex items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-300"
          >
            <ShieldAlert className="h-5 w-5 shrink-0" />
            <div>
              <span className="font-bold">Peringatan Pengawas (Anti-Cheat): </span>
              Aktivitas keluar tab ({tabWarnings}x) atau keluar layar penuh (
              {fullscreenWarnings}x) tercatat otomatis oleh sistem. Harap tetap
              berada di halaman ujian.
            </div>
          </div>
        )}

        {Boolean(
          session.proctoring &&
            session.proctoring.liveKitConfigured &&
            shareSupported &&
            !submittedResult &&
            session.attempt.status === "IN_PROGRESS" &&
            shareStatus !== "ACTIVE" &&
            shareStatus !== "RECONNECTING" &&
            shareStatus !== "STATUS_ONLY" &&
            shareStatus !== "UNSUPPORTED",
        ) ? (
          <div
            data-testid="exam-pre-share-gate"
            className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-6 text-center shadow-sm"
          >
            <ShieldAlert className="mx-auto h-10 w-10 text-amber-600 dark:text-amber-400" />
            <h2 className="mt-3 font-heading text-lg font-bold text-[var(--text-primary)]">
              Notifikasi Wajib Berbagi Layar Sebelum Mengakses Soal
            </h2>
            <p className="mx-auto mt-2 max-w-2xl text-sm text-[var(--text-secondary)]">
              Anda terdaftar pada ruang ujian{" "}
              <strong>
                {session.proctoring?.roomCode} — {session.proctoring?.roomName}
              </strong>
              . Untuk membuka dan mengerjakan soal, tekan{" "}
              <strong>Mulai Berbagi Layar</strong> pada panel pengawasan di atas
              lalu pilih opsi <strong>Entire Screen (Seluruh Layar)</strong>.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={enterFullscreen}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                Aktifkan Mode Layar Penuh
              </button>
            </div>
            <p className="mt-3 text-xs text-[var(--text-secondary)]">
              Soal akan otomatis terbuka begitu berbagi layar aktif. Jawaban
              yang sudah tersimpan tetap aman.
            </p>
          </div>
        ) : (
          /* Main Grid: Question Area + Navigator */
          <div className="grid gap-6 lg:grid-cols-4">
          {/* Question Card */}
          <div className="space-y-4 lg:col-span-3">
            {currentQuestion && (
              <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-sm">
                <div className="flex items-center justify-between border-b border-[var(--border-default)] pb-3">
                  <span className="text-sm font-bold text-[var(--accent)]">
                    Soal {currentIndex + 1} dari {totalQuestions}
                  </span>
                  <span className="rounded-md bg-[var(--bg-subtle)] px-2.5 py-1 font-mono text-xs font-semibold text-[var(--text-secondary)]">
                    Bobot: {currentQuestion.points} poin
                  </span>
                </div>

                <p className="mt-4 whitespace-pre-wrap text-base leading-relaxed text-[var(--text-primary)]">
                  {currentQuestion.prompt}
                </p>

                {/* Options or Essay */}
                <div className="mt-6 space-y-3">
                  {currentQuestion.type === "ESSAY" ? (
                    <textarea
                      rows={7}
                      value={answers[currentQuestion.questionId]?.essayText ?? ""}
                      onChange={(e) =>
                        persistAnswer(currentQuestion.questionId, {
                          essayText: e.target.value,
                        })
                      }
                      placeholder="Ketik jawaban esai Anda di sini..."
                      className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  ) : (
                    currentQuestion.options.map((opt) => {
                      const selected =
                        answers[currentQuestion.questionId]?.selectedOptionId ===
                        opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            persistAnswer(currentQuestion.questionId, {
                              selectedOptionId: opt.id,
                            })
                          }
                          className={cn(
                            "flex w-full items-center gap-3 rounded-xl border p-4 text-left text-sm transition",
                            selected
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--text-primary)]"
                              : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]",
                          )}
                        >
                          <span
                            className={cn(
                              "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-bold",
                              selected
                                ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                                : "border-[var(--border-default)] text-[var(--text-secondary)]",
                            )}
                          >
                            {opt.id}
                          </span>
                          <span>{opt.text}</span>
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Prev / Next Navigation */}
                <div className="mt-8 flex items-center justify-between border-t border-[var(--border-default)] pt-4">
                  <button
                    type="button"
                    disabled={currentIndex === 0}
                    onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm font-medium disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Sebelumnya
                  </button>

                  {currentIndex < totalQuestions - 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setCurrentIndex((i) =>
                          Math.min(totalQuestions - 1, i + 1),
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white"
                    >
                      Selanjutnya
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                    >
                      <Send className="h-4 w-4" />
                      Kumpulkan Ujian
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Question Navigator Sidebar */}
          <div className="space-y-4">
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 shadow-sm">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Navigasi Soal
              </h2>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Terjawab: {answeredCount} / {totalQuestions}
              </p>

              <div className="mt-4 grid grid-cols-5 gap-2" aria-label="Nomor soal">
                {session.questions.map((q, idx) => {
                  const ans = answers[q.questionId];
                  const isAnswered =
                    q.type === "ESSAY"
                      ? Boolean(ans?.essayText?.trim())
                      : Boolean(ans?.selectedOptionId);
                  const isCurrent = idx === currentIndex;

                  return (
                    <button
                      key={q.questionId}
                      type="button"
                      onClick={() => setCurrentIndex(idx)}
                      className={cn(
                        "h-9 rounded-lg font-mono text-xs font-bold transition",
                        isCurrent && "ring-2 ring-[var(--accent)] ring-offset-1",
                        isAnswered
                          ? "bg-emerald-500 text-white"
                          : "border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)]",
                      )}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                <Send className="h-4 w-4" />
                Kumpulkan Ujian
              </button>
            </div>
          </div>
        </div>
        )}
      </div>

      {/* Confirm Submit AlertDialog */}
      {confirmOpen && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-submit-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-xl">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-amber-500" />
              <div>
                <h3
                  id="confirm-submit-title"
                  className="font-heading text-lg font-bold text-[var(--text-primary)]"
                >
                  Konfirmasi Pengumpulan Ujian
                </h3>
                <p className="mt-2 text-sm text-[var(--text-secondary)]">
                  Anda telah menjawab{" "}
                  <strong className="text-[var(--text-primary)]">
                    {answeredCount} dari {totalQuestions}
                  </strong>{" "}
                  soal. Setelah dikumpulkan, jawaban tidak dapat diubah lagi.
                </p>
                {answeredCount < totalQuestions && (
                  <p className="mt-2 text-xs font-semibold text-amber-600 dark:text-amber-400">
                    Masih ada {totalQuestions - answeredCount} soal yang belum
                    dijawab.
                  </p>
                )}
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
                className="rounded-lg border border-[var(--border-default)] px-4 py-2 text-sm font-medium text-[var(--text-secondary)]"
              >
                Periksa Lagi
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmitExam}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                Ya, Kumpulkan Sekarang
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
