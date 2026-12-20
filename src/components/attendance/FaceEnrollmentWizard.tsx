"use client";

import React, { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ScanFace,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { toast } from "@/components/ui/states";
import {
  analyzeCanvasFaceSync,
  extractBiometricV2FromCanvas,
  DEFAULT_VERMUK_THRESHOLD_V2,
  type LiveFaceSyncResult,
} from "@/lib/biometric/face-descriptor";
import { cn } from "@/lib/utils";
import type { FacePose } from "@/lib/validators/attendance";

export interface FaceProfileResponse {
  enrolled: boolean;
  studentId: string | null;
  poses: {
    FRONT: { photoUrl: string; hasDescriptor: boolean };
    LEFT: { photoUrl: string; hasDescriptor: boolean };
    RIGHT: { photoUrl: string; hasDescriptor: boolean };
  } | null;
  calibratedThreshold?: number;
  biometricVersion?: number;
  enrolledAt: string | null;
}

/**
 * Extracts Biometric v2 (144-dim illumination-normalized luminance + edge + chroma)
 * descriptor from canvas for high-accuracy anti-joki matching.
 */
export function computeCanvasLuminanceDescriptor(
  canvas: HTMLCanvasElement,
): number[] {
  return extractBiometricV2FromCanvas(canvas).descriptor;
}

const POSE_STEPS: Array<{
  pose: FacePose;
  label: string;
  hint: string;
  icon: typeof ScanFace;
}> = [
  {
    pose: "FRONT",
    label: "1. Hadap Depan",
    hint: "Lihat lurus ke kamera, pastikan seluruh wajah berada di tengah oval.",
    icon: ScanFace,
  },
  {
    pose: "LEFT",
    label: "2. Samping Kiri",
    hint: "Tolehkan wajah perlahan ke kiri sekitar 30° hingga profil kiri terlihat.",
    icon: ArrowLeft,
  },
  {
    pose: "RIGHT",
    label: "3. Samping Kanan",
    hint: "Tolehkan wajah perlahan ke kanan sekitar 30° hingga profil kanan terlihat.",
    icon: ArrowRight,
  },
];

export function FaceEnrollmentWizard({
  compact = false,
  onEnrolled,
  defaultOpen = false,
}: {
  compact?: boolean;
  onEnrolled?: () => void;
  defaultOpen?: boolean;
}) {
  const queryClient = useQueryClient();
  const [wizardOpen, setWizardOpen] = useState(defaultOpen);
  const [activePose, setActivePose] = useState<FacePose>("FRONT");
  const [cameraOn, setCameraOn] = useState(false);
  const [faceSync, setFaceSync] = useState<LiveFaceSyncResult>({
    status: "OUT_OF_SYNC",
    reasonCode: "NO_FACE",
    message: "Tolong posisikan muka Anda di dalam bingkai oval",
  });
  const [captured, setCaptured] = useState<
    Partial<Record<FacePose, { dataUrl: string; descriptor: number[] }>>
  >({});

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const syncCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!cameraOn) {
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
      if (stopped || busy) return;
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
        if (!stopped) {
          setFaceSync(sync);
        }
      } finally {
        busy = false;
      }
    }, 200);

    return () => {
      stopped = true;
      window.clearInterval(interval);
    };
  }, [cameraOn]);

  const profileQuery = useQuery<FaceProfileResponse>({
    queryKey: ["student-face-profile"],
    queryFn: async () => {
      const res = await fetch("/api/v1/attendance/face-profile");
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal memuat profil wajah");
      }
      return json.data as FaceProfileResponse;
    },
  });

  useEffect(() => {
    if (!cameraOn || !wizardOpen) return;
    let cancelled = false;
    let stream: MediaStream | null = null;

    function stopTracks() {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    }

    async function startCam() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          toast.error("Kamera tidak didukung di browser ini");
          setCameraOn(false);
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "user",
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
        });
        if (cancelled) {
          stopTracks();
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
      } catch (err) {
        stopTracks();
        toast.error(
          "Gagal membuka kamera depan",
          err instanceof Error ? err.message : "Periksa izin kamera browser.",
        );
        setCameraOn(false);
      }
    }

    void startCam();
    return () => {
      cancelled = true;
      stopTracks();
    };
  }, [cameraOn, wizardOpen]);

  const enrollMutation = useMutation({
    mutationFn: async () => {
      if (!captured.FRONT || !captured.LEFT || !captured.RIGHT) {
        throw new Error(
          "Lengkapi ketiga pose wajah (Depan, Samping Kiri, Samping Kanan)",
        );
      }
      const res = await fetch("/api/v1/attendance/face-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          frontPhotoBase64: captured.FRONT.dataUrl,
          leftPhotoBase64: captured.LEFT.dataUrl,
          rightPhotoBase64: captured.RIGHT.dataUrl,
          frontDescriptor: captured.FRONT.descriptor,
          leftDescriptor: captured.LEFT.descriptor,
          rightDescriptor: captured.RIGHT.descriptor,
          calibratedThreshold: DEFAULT_VERMUK_THRESHOLD_V2,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message ?? "Gagal menyimpan training wajah");
      }
      return json.data as FaceProfileResponse;
    },
    onSuccess: () => {
      toast.success(
        "Training 3 pose wajah berhasil!",
        "Profil wajah Depan, Samping Kiri, dan Samping Kanan siap dipakai untuk Vermuk absensi.",
      );
      setCameraOn(false);
      setWizardOpen(false);
      queryClient.invalidateQueries({ queryKey: ["student-face-profile"] });
      onEnrolled?.();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const captureCurrentPose = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.videoWidth === 0 || video.videoHeight === 0) {
      toast.error("Kamera belum siap");
      return;
    }

    canvas.width = 480;
    canvas.height = Math.round((video.videoHeight / video.videoWidth) * 480) || 360;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    let detectedBox: { x: number; y: number; width: number; height: number } | null = null;
    if (typeof window !== "undefined" && "FaceDetector" in window) {
      try {
        const DetectorCtor = (
          window as unknown as {
            FaceDetector: new (opts?: { fastMode?: boolean; maxDetectedFaces?: number }) => {
              detect: (source: HTMLCanvasElement) => Promise<Array<{ boundingBox?: { x: number; y: number; width: number; height: number } }>>;
            };
          }
        ).FaceDetector;
        const detector = new DetectorCtor({ fastMode: true, maxDetectedFaces: 2 });
        const faces = await detector.detect(canvas);
        if (faces.length === 0) {
          toast.error(
            "Wajah tidak terdeteksi",
            "Posisikan wajah Anda di tengah oval kamera sesuai arah pose sebelum mengambil foto.",
          );
          return;
        }
        if (faces.length > 1) {
          toast.error(
            "Terdeteksi lebih dari satu wajah",
            "Pastikan hanya wajah pemilik akun yang berada di kamera saat training Anti-Joki.",
          );
          return;
        }
        if (faces[0]?.boundingBox) {
          detectedBox = faces[0].boundingBox;
        }
      } catch {
        // Fallback smoothly when FaceDetector throws on unsupported hardware
      }
    }

    const extracted = extractBiometricV2FromCanvas(canvas, detectedBox);
    if (extracted.avgLuminance < 16 || extracted.luminanceSpread < 24) {
      toast.error(
        "Kualitas cahaya / kontras wajah kurang",
        "Pastikan pencahayaan cukup terang dan wajah berada jelas di dalam oval panduan.",
      );
      return;
    }

    const descriptor = extracted.descriptor;
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    setCaptured((prev) => ({
      ...prev,
      [activePose]: { dataUrl, descriptor },
    }));

    if (activePose === "FRONT") setActivePose("LEFT");
    else if (activePose === "LEFT") setActivePose("RIGHT");
    else setCameraOn(false);
  };

  const completedCount = (["FRONT", "LEFT", "RIGHT"] as FacePose[]).filter(
    (p) => Boolean(captured[p]),
  ).length;
  const activeStepMeta = POSE_STEPS.find((s) => s.pose === activePose)!;

  return (
    <div
      className={cn(
        "glass-panel rounded-2xl p-5",
        compact && "bg-[var(--bg-subtle)]/50 p-4",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <UserCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                Training Wajah Vermuk (3 Pose: Depan, Kiri, Kanan)
              </h3>
              {profileQuery.data?.enrolled ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" />
                  Wajah Terdaftar
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                  <Sparkles className="h-3 w-3" />
                  Belum Training
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Daftarkan 3 sudut wajah (Depan, Samping Kiri, Samping Kanan) agar verifikasi absensi lebih akurat &amp; mendukung pengecekan arah wajah.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setWizardOpen((v) => !v);
            if (!wizardOpen) {
              setActivePose("FRONT");
              setCameraOn(true);
            } else {
              setCameraOn(false);
            }
          }}
          className="btn-secondary min-h-9 rounded-xl px-3.5 text-xs"
        >
          <Camera className="h-3.5 w-3.5 text-[var(--accent)]" />
          {wizardOpen
            ? "Tutup Training"
            : profileQuery.data?.enrolled
              ? "Perbarui 3 Pose"
              : "Mulai Training Wajah"}
        </button>
      </div>

      {/* Existing 3-pose preview when enrolled */}
      {!wizardOpen && profileQuery.data?.enrolled && profileQuery.data.poses && (
        <div className="mt-4 grid grid-cols-3 gap-2.5 sm:max-w-md">
          {(["FRONT", "LEFT", "RIGHT"] as FacePose[]).map((poseKey) => {
            const label =
              poseKey === "FRONT"
                ? "Depan"
                : poseKey === "LEFT"
                  ? "Samping Kiri"
                  : "Samping Kanan";
            const url = profileQuery.data!.poses![poseKey].photoUrl;
            return (
              <div
                key={poseKey}
                className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-1.5 text-center"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url}
                  alt={`Pose ${label}`}
                  className="h-20 w-full rounded-lg object-cover"
                />
                <p className="mt-1 text-[10px] font-semibold text-[var(--text-secondary)]">
                  {label}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* Interactive 3-Pose Training Wizard */}
      {wizardOpen && (
        <div className="mt-4 space-y-4 border-t border-[var(--border-default)] pt-4">
          <div className="grid grid-cols-3 gap-2">
            {POSE_STEPS.map((step) => {
              const Icon = step.icon;
              const isDone = Boolean(captured[step.pose]);
              const isCurrent = activePose === step.pose;
              return (
                <button
                  key={step.pose}
                  type="button"
                  onClick={() => {
                    setActivePose(step.pose);
                    setCameraOn(true);
                  }}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold transition-all",
                    isCurrent
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : isDone
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "border-[var(--border-default)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]",
                  )}
                >
                  {isDone ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span className="truncate">{step.label}</span>
                </button>
              );
            })}
          </div>

          <div className="grid gap-4 md:grid-cols-12">
            <div className="space-y-2.5 md:col-span-7">
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                {activeStepMeta.label}:{" "}
                <span className="font-normal text-[var(--text-secondary)]">
                  {activeStepMeta.hint}
                </span>
              </p>

              {cameraOn ? (
                <div className="space-y-2">
                  <div
                    className={cn(
                      "flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors",
                      faceSync.status === "READY"
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "border-red-500/50 bg-red-500/15 text-red-700 dark:text-red-300",
                    )}
                    role="status"
                    aria-live="polite"
                  >
                    {faceSync.status === "READY" ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 shrink-0 text-red-500" />
                    )}
                    <span>{faceSync.message}</span>
                  </div>
                  <div className="relative overflow-hidden rounded-xl border border-[var(--border-default)] bg-black">
                    <video
                      ref={videoRef}
                      className="mx-auto max-h-56 w-full -scale-x-100 object-cover"
                      muted
                      playsInline
                    />
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div
                        className={cn(
                          "flex h-40 w-32 items-center justify-center rounded-full border-2 border-dashed transition-all duration-200",
                          faceSync.status === "READY"
                            ? "border-emerald-400 shadow-[0_0_0_4px_rgba(16,185,129,0.28)]"
                            : "border-red-500 shadow-[0_0_0_4px_rgba(239,68,68,0.28)]",
                        )}
                      >
                        {activePose === "LEFT" && (
                          <ArrowLeft
                            className={cn(
                              "h-7 w-7",
                              faceSync.status === "READY"
                                ? "text-emerald-300"
                                : "text-red-300",
                            )}
                          />
                        )}
                        {activePose === "RIGHT" && (
                          <ArrowRight
                            className={cn(
                              "h-7 w-7",
                              faceSync.status === "READY"
                                ? "text-emerald-300"
                                : "text-red-300",
                            )}
                          />
                        )}
                      </div>
                    </div>
                    <div className="pointer-events-none absolute bottom-2 inset-x-0 flex justify-center">
                      <span
                        className={cn(
                          "rounded-full px-3 py-0.5 text-[11px] font-bold backdrop-blur-md",
                          faceSync.status === "READY"
                            ? "bg-emerald-600/90 text-white"
                            : "bg-red-600/90 text-white",
                        )}
                      >
                        {faceSync.status === "READY"
                          ? "Siap Dipotret"
                          : "Tolong Posisikan Muka Anda"}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setCameraOn(true)}
                  className="btn-secondary w-full"
                >
                  <Camera className="h-4 w-4" />
                  Aktifkan Kamera untuk {activeStepMeta.label}
                </button>
              )}

              {cameraOn && (
                <button
                  type="button"
                  onClick={captureCurrentPose}
                  disabled={faceSync.status !== "READY"}
                  className={cn(
                    "w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all",
                    faceSync.status === "READY"
                      ? "bg-emerald-600 text-white hover:bg-emerald-700"
                      : "cursor-not-allowed border border-red-500/40 bg-red-500/15 text-red-700 dark:text-red-300",
                  )}
                >
                  <Camera className="h-4 w-4" />
                  {faceSync.status === "READY"
                    ? `Siap Dipotret • Ambil Pose ${activeStepMeta.label}`
                    : "Tolong Posisikan Muka Anda di Garis"}
                </button>
              )}
              <canvas ref={canvasRef} className="hidden" aria-hidden="true" />
            </div>

            {/* Captured 3-pose cards */}
            <div className="space-y-2 md:col-span-5">
              <p className="text-xs font-semibold text-[var(--text-secondary)]">
                Hasil Tangkapan ({completedCount}/3)
              </p>
              <div className="grid grid-cols-3 gap-2 md:grid-cols-1">
                {POSE_STEPS.map((step) => {
                  const shot = captured[step.pose];
                  return (
                    <div
                      key={step.pose}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-canvas)] p-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {shot ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={shot.dataUrl}
                            alt={step.label}
                            className="h-10 w-10 shrink-0 rounded-lg object-cover"
                          />
                        ) : (
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                            <ScanFace className="h-4 w-4" />
                          </div>
                        )}
                        <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                          {step.label}
                        </span>
                      </div>
                      {shot && (
                        <button
                          type="button"
                          onClick={() => {
                            setActivePose(step.pose);
                            setCameraOn(true);
                          }}
                          className="shrink-0 rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                          title="Ambil ulang"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={completedCount < 3 || enrollMutation.isPending}
                onClick={() => enrollMutation.mutate()}
                className="btn-primary mt-2 w-full bg-emerald-600 hover:bg-emerald-700"
              >
                {enrollMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                Simpan Training Wajah (3 Pose)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
