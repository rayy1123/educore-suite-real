"use client";

import React, { useEffect, useRef } from "react";
import type { RemoteTrack } from "livekit-client";
import { cn } from "@/lib/utils";

interface ScreenShareTileVideoProps {
  track: RemoteTrack;
  className?: string;
  label?: string;
}

export function ScreenShareTileVideo({
  track,
  className,
  label = "Pratinjau layar peserta",
}: ScreenShareTileVideoProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    // LiveKit AdaptiveStream requires attaching RemoteVideoTrack to HTMLVideoElement
    track.attach(el);
    return () => {
      try {
        track.detach(el);
      } catch {
        // ignore cleanup race
      }
    };
  }, [track]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted
      aria-label={label}
      className={cn(
        "h-full w-full rounded-lg bg-slate-950 object-contain",
        className,
      )}
    />
  );
}
