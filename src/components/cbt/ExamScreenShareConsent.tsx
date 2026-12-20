"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Room } from "livekit-client";
import {
  AlertTriangle,
  Lock,
  Monitor,
  MonitorOff,
  ShieldCheck,
  WifiOff,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type StudentShareUiStatus =
  | "NOT_SHARING"
  | "CONNECTING"
  | "ACTIVE"
  | "RECONNECTING"
  | "DECLINED"
  | "STOPPED"
  | "UNSUPPORTED"
  | "STATUS_ONLY";

export interface ScreenShareSupportInfo {
  supported: boolean;
  platformNote: string;
}

export function detectScreenShareSupport(): ScreenShareSupportInfo {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return { supported: false, platformNote: "Browser tidak terdeteksi" };
  }

  const ua = navigator.userAgent ?? "";
  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);

  const hasApi = Boolean(
    navigator.mediaDevices &&
      typeof navigator.mediaDevices.getDisplayMedia === "function",
  );

  if (!hasApi) {
    if (isIos) {
      return {
        supported: false,
        platformNote:
          "Browser iOS (iPhone/iPad) tidak mendukung API berbagi layar web. Ujian tetap berjalan dengan mode telemetri status.",
      };
    }
    if (isAndroid) {
      return {
        supported: false,
        platformNote:
          "Perangkat/browser Android ini tidak mendukung screen capture web. Ujian tetap berjalan dengan mode telemetri status.",
      };
    }
    return {
      supported: false,
      platformNote:
        "Browser ini belum mendukung fitur berbagi layar (getDisplayMedia). Ujian tetap berjalan dalam mode telemetri status.",
    };
  }

  return {
    supported: true,
    platformNote: isAndroid
      ? "Browser Android mendukung pemilihan berbagi layar dengan persetujuan sistem."
      : "Browser desktop mendukung berbagi layar dengan izin eksplisit.",
  };
}

interface ExamScreenShareConsentProps {
  roomId: string;
  roomCode: string;
  roomName: string;
  eventTitle: string;
  attemptId: string;
  active: boolean;
  liveKitConfigured: boolean;
  onStatusChange?: (status: StudentShareUiStatus, supported: boolean) => void;
}

async function reportMediaEvent(
  roomId: string,
  event:
    | "SCREEN_SHARE_REQUESTED"
    | "SCREEN_SHARE_GRANTED"
    | "SCREEN_SHARE_DECLINED"
    | "SCREEN_SHARE_STOPPED"
    | "SCREEN_SHARE_UNSUPPORTED"
    | "STREAM_CONNECTED"
    | "STREAM_DISCONNECTED",
  attemptId: string,
  detail?: string,
) {
  try {
    await fetch(`/api/v1/cbt/proctoring/rooms/${roomId}/media-events`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event, attemptId, detail }),
    });
  } catch {
    // Best-effort metadata logging; never block CBT exam progress
  }
}

export function ExamScreenShareConsent({
  roomId,
  roomCode,
  roomName,
  eventTitle,
  attemptId,
  active,
  liveKitConfigured,
  onStatusChange,
}: ExamScreenShareConsentProps) {
  const [status, setStatus] = useState<StudentShareUiStatus>("NOT_SHARING");
  const [statusMessage, setStatusMessage] = useState<string>("");
  const roomRef = useRef<Room | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const unsupportedLoggedRef = useRef(false);

  const support = useMemo(() => detectScreenShareSupport(), []);

  useEffect(() => {
    onStatusChange?.(status, support.supported);
  }, [status, support.supported, onStatusChange]);

  const cleanupMedia = useCallback(async (notifyStopped: boolean) => {
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      for (const track of stream.getTracks()) {
        track.onended = null;
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
    }

    const lkRoom = roomRef.current;
    roomRef.current = null;
    if (lkRoom) {
      try {
        await lkRoom.disconnect();
      } catch {
        // ignore
      }
    }

    if (notifyStopped) {
      void reportMediaEvent(roomId, "SCREEN_SHARE_STOPPED", attemptId);
    }
  }, [roomId, attemptId]);

  // Log unsupported once if browser lacks getDisplayMedia
  useEffect(() => {
    if (!support.supported && active && !unsupportedLoggedRef.current) {
      unsupportedLoggedRef.current = true;
      setStatus("UNSUPPORTED");
      setStatusMessage(support.platformNote);
      void reportMediaEvent(
        roomId,
        "SCREEN_SHARE_UNSUPPORTED",
        attemptId,
        support.platformNote.slice(0, 280),
      );
    }
  }, [support, active, roomId, attemptId]);

  // Stop all media tracks immediately when exam finishes or component unmounts
  useEffect(() => {
    if (!active) {
      const hadStream = Boolean(streamRef.current || roomRef.current);
      void cleanupMedia(hadStream);
      if (hadStream) {
        setStatus("STOPPED");
      }
    }
  }, [active, cleanupMedia]);

  useEffect(() => {
    const handleBeforeUnload = () => {
      void cleanupMedia(Boolean(streamRef.current || roomRef.current));
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      void cleanupMedia(Boolean(streamRef.current || roomRef.current));
    };
  }, [cleanupMedia]);

  const handleStartScreenShare = async () => {
    if (!active || !support.supported) return;
    setStatus("CONNECTING");
    setStatusMessage("Menunggu izin berbagi layar pada dialog browser...");
    void reportMediaEvent(roomId, "SCREEN_SHARE_REQUESTED", attemptId);

    let mediaStream: MediaStream;
    try {
      // Request ONLY screen share video, prioritizing Entire Screen (monitor)
      const displayConstraints = {
        video: {
          displaySurface: "monitor",
          frameRate: { ideal: 10, max: 15 },
          width: { max: 1280 },
        },
        audio: false,
        monitorTypeSurfaces: "include",
        selfBrowserSurface: "exclude",
        surfaceSwitching: "exclude",
      } as DisplayMediaStreamOptions;
      mediaStream = await navigator.mediaDevices.getDisplayMedia(
        displayConstraints,
      );
    } catch (err) {
      const errName = err instanceof Error ? err.name : "";
      setStatus("DECLINED");
      setStatusMessage(
        errName === "NotAllowedError" || errName === "AbortError"
          ? "Izin berbagi layar dibatalkan atau ditolak. Anda dapat mencoba menekan tombol Mulai Berbagi Layar kembali."
          : "Gagal memperoleh tampilan layar dari browser.",
      );
      void reportMediaEvent(roomId, "SCREEN_SHARE_DECLINED", attemptId);
      return;
    }

    const screenTrack = mediaStream.getVideoTracks()[0];
    if (!screenTrack) {
      for (const t of mediaStream.getTracks()) t.stop();
      setStatus("DECLINED");
      setStatusMessage("Track layar tidak tersedia.");
      return;
    }

    // Verify browser-reported displaySurface: block partial Tab/Window shares when browser reports it
    const trackSettings = screenTrack.getSettings() as MediaTrackSettings & {
      displaySurface?: string;
    };
    if (
      trackSettings.displaySurface &&
      trackSettings.displaySurface !== "monitor"
    ) {
      for (const t of mediaStream.getTracks()) t.stop();
      setStatus("DECLINED");
      setStatusMessage(
        "Wajib memilih 'Entire Screen / Seluruh Layar', bukan hanya tab browser atau jendela terpisah. Silakan klik Mulai Berbagi Layar kembali dan pilih Seluruh Layar.",
      );
      void reportMediaEvent(
        roomId,
        "SCREEN_SHARE_DECLINED",
        attemptId,
        `surface=${trackSettings.displaySurface}; required=monitor`,
      );
      return;
    }

    streamRef.current = mediaStream;
    void reportMediaEvent(roomId, "SCREEN_SHARE_GRANTED", attemptId);

    screenTrack.onended = () => {
      void cleanupMedia(true);
      setStatus("STOPPED");
      setStatusMessage(
        "Berbagi layar dihentikan dari kontrol browser sebelum ujian selesai. Akses soal dikunci hingga Anda mengaktifkan kembali Seluruh Layar (Entire Screen).",
      );
    };

    try {
      const tokenRes = await fetch(
        `/api/v1/cbt/proctoring/rooms/${roomId}/media-token`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ attemptId }),
        },
      );
      const tokenJson = await tokenRes.json();
      if (!tokenRes.ok || !tokenJson.success) {
        throw new Error(
          tokenJson?.error?.message ?? "Gagal memperoleh token media",
        );
      }

      const tokenData = tokenJson.data as {
        configured: boolean;
        url: string | null;
        token: string | null;
        roomName: string;
      };

      if (!tokenData.configured || !tokenData.url || !tokenData.token) {
        // Honest fallback: release unused local capture when LiveKit SFU is unconfigured
        await cleanupMedia(false);
        setStatus("STATUS_ONLY");
        setStatusMessage(
          "Izin layar disetujui, namun server media LiveKit SFU belum dikonfigurasi pada environment ini (berjalan dalam mode status telemetri).",
        );
        return;
      }

      const { Room, RoomEvent, Track } = await import("livekit-client");
      const lkRoom = new Room({ dynacast: true });
      roomRef.current = lkRoom;

      lkRoom.on(RoomEvent.Reconnecting, () => {
        setStatus("RECONNECTING");
        setStatusMessage("Koneksi media sedang menyambungkan ulang...");
      });

      lkRoom.on(RoomEvent.Reconnected, () => {
        setStatus("ACTIVE");
        setStatusMessage("Tersambung kembali ke ruang pengawasan.");
        void reportMediaEvent(roomId, "STREAM_CONNECTED", attemptId);
      });

      lkRoom.on(RoomEvent.Disconnected, () => {
        setStatus("STOPPED");
        setStatusMessage("Koneksi stream media terputus.");
        void reportMediaEvent(roomId, "STREAM_DISCONNECTED", attemptId);
      });

      await lkRoom.connect(tokenData.url, tokenData.token);
      await lkRoom.localParticipant.publishTrack(screenTrack, {
        source: Track.Source.ScreenShare,
        simulcast: true,
      });

      setStatus("ACTIVE");
      setStatusMessage("Tampilan layar sedang dikirim ke guru pengawas ruang.");
      void reportMediaEvent(roomId, "STREAM_CONNECTED", attemptId);
    } catch (err) {
      await cleanupMedia(true);
      setStatus("STOPPED");
      setStatusMessage(
        err instanceof Error
          ? err.message
          : "Gagal menghubungkan ke server media LiveKit.",
      );
    }
  };

  const handleStopScreenShare = async () => {
    if (active) {
      return;
    }
    await cleanupMedia(true);
    setStatus("STOPPED");
    setStatusMessage("Anda telah menghentikan berbagi layar.");
  };

  const isStreamingOrConnecting =
    status === "ACTIVE" ||
    status === "CONNECTING" ||
    status === "RECONNECTING";

  return (
    <div
      data-testid="exam-screenshare-consent"
      className={cn(
        "rounded-xl border p-4 transition",
        status === "ACTIVE"
          ? "border-emerald-500/60 bg-emerald-500/10"
          : status === "RECONNECTING"
            ? "border-amber-500/60 bg-amber-500/10"
            : "border-[var(--border-default)] bg-[var(--bg-surface)]",
      )}
    >
      {/* Permanent unmissable banner whenever screen sharing is active */}
      {status === "ACTIVE" && (
        <div
          role="status"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold tracking-wide text-white shadow-sm"
        >
          <span className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-white" />
            LAYAR ANDA SEDANG DIBAGIKAN KEPADA PENGAWAS UJIAN.
          </span>
          <span className="font-mono text-[11px] opacity-90">
            {roomCode} • {roomName}
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
              <ShieldCheck className="h-3 w-3" />
              Pengawasan Ruang {roomCode} — {roomName}
            </span>
            <span className="font-mono text-[11px] text-[var(--text-secondary)]">
              {eventTitle}
            </span>
          </div>

          <p className="text-xs font-semibold text-[var(--text-primary)]">
            Transparansi Berbagi Layar Ujian (Tanpa Kamera, Mikrofon, atau Rekaman Otomatis)
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            Pilih opsi <strong>Entire Screen (Seluruh Layar)</strong> saat
            dialog izin muncul. Tampilan layar hanya terlihat oleh guru pengawas{" "}
            <strong>{roomName}</strong> selama sesi ujian berlangsung.
          </p>

          {!liveKitConfigured && status !== "ACTIVE" && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300">
              Catatan server: LiveKit SFU belum aktif pada environment ini; sistem berjalan dalam mode status telemetri.
            </p>
          )}

          {statusMessage && (
            <p className="flex items-center gap-1.5 pt-1 text-xs font-medium text-[var(--text-primary)]">
              {status === "DECLINED" || status === "UNSUPPORTED" ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              ) : status === "RECONNECTING" ? (
                <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              ) : null}
              <span>{statusMessage}</span>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isStreamingOrConnecting ? (
            <button
              type="button"
              disabled={!active || !support.supported}
              onClick={() => void handleStartScreenShare()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              <Monitor className="h-3.5 w-3.5" />
              Mulai Berbagi Layar
            </button>
          ) : active ? (
            <button
              type="button"
              disabled
              title="Berbagi layar terkunci otomatis hingga ujian selesai dikumpulkan"
              className="inline-flex min-h-9 cursor-not-allowed items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-semibold text-emerald-700 opacity-85 dark:text-emerald-300"
            >
              <Lock className="h-3.5 w-3.5" />
              Berbagi Layar Terkunci Hingga Ujian Selesai
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleStopScreenShare()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-500/50 bg-rose-500/10 px-3.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
            >
              <MonitorOff className="h-3.5 w-3.5" />
              Hentikan Berbagi Layar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
