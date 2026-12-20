"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Loader2,
  ScanFace,
  ShieldCheck,
  X,
} from "lucide-react";
import { toast } from "@/components/ui/states";
import {
  analyzeCanvasFaceSync,
  computeInterFrameLivenessScore,
  extractBiometricV2FromCanvas,
  type LiveFaceSyncResult,
} from "@/lib/biometric/face-descriptor";
import { cn } from "@/lib/utils";
import type { FacePose } from "@/lib/validators/attendance";

export interface VermukVerificationPayload {
  photoBase64: string;
  descriptor: number[];
  livenessScore: number;
  poseRequested: FacePose;
  challengeToken: string | null;
  faceBadge: string;
}

const POSE_OPTIONS: Array<{ pose: FacePose; label: string; hint: string }> = [
  { pose: "FRONT", label: "Hadap Depan", hint: "Tatap lurus kamera" },
  { pose: "LEFT", label: "Samping Kiri", hint: "Toleh kiri ~30°" },
  { pose: "RIGHT", label: "Samping Kanan", hint: "Toleh kanan ~30°" },
];

export function VermukVerificationModal({
  open,
  onClose,
  initialPose = "FRONT",
  initialChallengeToken = null,
  onVerified,
}: {
  open: boolean;
  onClose: () => void;
  initialPose?: FacePose;
  initialChallengeToken?: string | null;
  onVerified: (payload: VermukVerificationPayload) => void;
}) {
  const [poseRequested, setPoseRequested] = useState<FacePose>(initialPose);
  const [challengeToken, setChallengeToken] = useState<string | null>(
    initialChallengeToken,
  );
  const [cameraReady, setCameraReady] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [faceSync, setFaceSync] = useState<LiveFaceSyncResult>({
    status: "OUT_OF_SYNC",
    reasonCode: "NO_FACE",
    message: "Tolong posisikan muka Anda di dalam bingkai oval",
  });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const syncCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setPoseRequested(initialPose);
  }, [initialPose]);

  useEffect(() => {
    setChallengeToken(initialChallengeToken);
  }, [initialChallengeToken]);

  useEffect(() => {
    if (!open) return;

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setCameraReady(false);
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    const videoEl = videoRef.current;

    function stopTracks() {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
      }
      if (videoEl) {
        videoEl.srcObject = null;
      }
    }

    async function bootModal() {
      fetch("/api/v1/attendance/vermuk-challenge", { cache: "no-store" })
        .then((r) => r.json())
        .then((json) => {
          if (!cancelled && json?.success && json.data?.token && json.data?.poseRequested) {
            setChallengeToken(json.data.token);
            setPoseRequested(json.data.poseRequested);
          }
        })
        .catch(() => {
          // Fallback safely to current pose
        });

      try {
        if (
          typeof navigator === "undefined" ||
          !navigator.mediaDevices?.getUserMedia
        ) {
          toast.error(
            "Kamera Vermuk tidak tersedia",
            "Browser atau perangkat Anda tidak mendukung akses kamera depan.",
          );
          onClose();
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        });
        if (cancelled) {
          stopTracks();
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          if (!cancelled) setCameraReady(true);
        }
      } catch (err) {
        stopTracks();
        toast.error(
          "Gagal membuka kamera verifikasi",
          err instanceof Error ? err.message : "Periksa izin kamera di browser Anda.",
        );
        onClose();
      }
    }

    void bootModal();

    return () => {
      cancelled = true;
      stopTracks();
    };
  }, [open, onClose]);

  // Real-time frame sync monitor (RED when out of sync -> GREEN when ready)
  useEffect(() => {
    if (!open || !cameraReady) {
      setFaceSync({
        status: "OUT_OF_SYNC",
        reasonCode: "NO_FACE",
        message: "Tolong posisikan muka Anda di dalam bingkai oval",
      });
      return;
    }

    let stopped = false;
    let busy = false;
    const interval = window.setInterval(async () => {
      if (stopped || busy || capturing) return;
      const video = videoRef.current;
      if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

      busy = true;
      try {
        if (!syncCanvasRef.current) {
          syncCanvasRef.current = document.createElement("canvas");
        }
        const sc = syncCanvasRef.current;
        sc.width = 240;
        sc.height = Math.round((video.videoHeight / video.videoWidth) * 240) || 180;
        const sctx = sc.getContext("2d", { willReadFrequently: true });
        if (!sctx) return;
        sctx.drawImage(video, 0, 0, sc.width, sc.height);
        const { sync } = await analyzeCanvasFaceSync(sc);
        if (!stopped) setFaceSync(sync);
      } finally {
        busy = false;
      }
    }, 180);

    return () => {
      stopped = true;
      window.clearInterval(interval);
    };
  }, [open, cameraReady, capturing]);

  if (!open) return null;

  const handleCaptureAndVerify = async () => {
    const video = videoRef.current;
    const canvas = captureCanvasRef.current;
    if (!video || !canvas || video.videoWidth === 0 || video.videoHeight === 0) {
      toast.error("Kamera belum siap", "Tunggu sebentar hingga gambar kamera muncul.");
      return;
    }

    setCapturing(true);
    try {
      canvas.width = 480;
      canvas.height = Math.round((video.videoHeight / video.videoWidth) * 480) || 360;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const frame1Canvas = document.createElement("canvas");
      frame1Canvas.width = canvas.width;
      frame1Canvas.height = canvas.height;
      const f1Ctx = frame1Canvas.getContext("2d");
      f1Ctx?.drawImage(video, 0, 0, frame1Canvas.width, frame1Canvas.height);

      await new Promise((resolve) => setTimeout(resolve, 320));
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const liveness = computeInterFrameLivenessScore(frame1Canvas, canvas);
      if (liveness < 0.3) {
        toast.error(
          "Liveness anti-joki gagal",
          "Gerakkan wajah perlahan saat memotret agar verifikasi keaslian berhasil.",
        );
        return;
      }

      const { sync, faceBox } = await analyzeCanvasFaceSync(canvas);
      if (sync.status !== "READY") {
        setFaceSync(sync);
        toast.error("Posisi wajah belum pas", sync.message);
        return;
      }

      const extracted = extractBiometricV2FromCanvas(canvas, faceBox);
      const photoBase64 = canvas.toDataURL("image/jpeg", 0.85);
      const faceBadge = `Terverifikasi Live (${poseRequested}) • Liveness ${liveness.toFixed(1)}`;

      toast.success("Verifikasi Muka Siap!", "Foto wajah tersinkronisasi — silakan kirim absen hadir.");
      onVerified({
        photoBase64,
        descriptor: extracted.descriptor,
        livenessScore: liveness,
        poseRequested,
        challengeToken,
        faceBadge,
      });
      onClose();
    } finally {
      setCapturing(false);
    }
  };

  const activePoseMeta = POSE_OPTIONS.find((p) => p.pose === poseRequested);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vermuk-modal-title"
    >
      <div className="glass-panel relative w-full max-w-lg rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface-solid)] p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="vermuk-modal-title"
                className="font-display text-base font-bold text-[var(--text-primary)]"
              >
                Pop-up Verifikasi Muka (Vermuk Live)
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Arahkan wajah hingga garis oval berubah <span className="font-semibold text-emerald-500">Hijau</span> sebelum memotret.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pop-up verifikasi muka"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {/* Pose selector */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                Pose Tantangan:
              </span>
              {POSE_OPTIONS.map((opt) => (
                <button
                  key={opt.pose}
                  type="button"
                  onClick={() => setPoseRequested(opt.pose)}
                  className={cn(
                    "rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-all",
                    poseRequested === opt.pose
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {activePoseMeta && (
              <span className="text-[11px] text-[var(--text-secondary)]">
                {activePoseMeta.hint}
              </span>
            )}
          </div>

          {/* Live status banner: RED "Tolong posisikan muka Anda" vs GREEN "Siap dipotret!" */}
          <div
            role="status"
            aria-live="polite"
            className={cn(
              "flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-colors",
              faceSync.status === "READY"
                ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : "border-red-500/50 bg-red-500/15 text-red-700 dark:text-red-300",
            )}
          >
            {faceSync.status === "READY" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-500" />
            )}
            <span>{faceSync.message}</span>
          </div>

          {/* Camera viewport with live RED/GREEN oval guide */}
          <div className="relative overflow-hidden rounded-xl border border-[var(--border-default)] bg-black">
            <video
              ref={videoRef}
              className="mx-auto max-h-64 w-full -scale-x-100 object-cover"
              muted
              playsInline
            />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div
                className={cn(
                  "flex h-44 w-36 items-center justify-center rounded-full border-2 border-dashed transition-all duration-200",
                  faceSync.status === "READY"
                    ? "border-emerald-400 shadow-[0_0_0_5px_rgba(16,185,129,0.3)]"
                    : "border-red-500 shadow-[0_0_0_5px_rgba(239,68,68,0.3)]",
                )}
              >
                {!cameraReady && (
                  <Loader2 className="h-6 w-6 animate-spin text-white/80" />
                )}
              </div>
            </div>
            <div className="pointer-events-none absolute bottom-3 inset-x-0 flex justify-center">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold backdrop-blur-md",
                  faceSync.status === "READY"
                    ? "bg-emerald-600/90 text-white"
                    : "bg-red-600/90 text-white",
                )}
              >
                <ScanFace className="h-3.5 w-3.5" />
                {faceSync.status === "READY"
                  ? "Posisi Sinkron • Siap Dipotret"
                  : "Tolong Posisikan Muka Anda"}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={!cameraReady || capturing || faceSync.status !== "READY"}
              onClick={handleCaptureAndVerify}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-all",
                cameraReady && faceSync.status === "READY"
                  ? "bg-emerald-600 text-white hover:bg-emerald-700"
                  : "cursor-not-allowed border border-red-500/40 bg-red-500/15 text-red-700 dark:text-red-300",
              )}
            >
              {capturing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Camera className="h-4 w-4" />
              )}
              {capturing
                ? "Memverifikasi Wajah..."
                : faceSync.status === "READY"
                  ? "Potret & Verifikasi Sekarang"
                  : "Posisikan Muka Anda Terlebih Dahulu"}
            </button>
          </div>
          <canvas ref={captureCanvasRef} className="hidden" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
