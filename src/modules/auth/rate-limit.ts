import type { NextResponse } from "next/server";
import { apiError } from "@/lib/api-response";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiterOptions {
  maxRequests: number;
  windowMs: number;
}

/**
 * Sliding-window in-memory rate limiter keyed by client IP + identifier or userId.
 */
export class SlidingWindowRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly buckets = new Map<string, number[]>();

  constructor(options: RateLimiterOptions) {
    this.maxRequests = options.maxRequests;
    this.windowMs = options.windowMs;
  }

  check(key: string, now = Date.now()): RateLimitResult {
    const windowStart = now - this.windowMs;
    const existing = this.buckets.get(key) ?? [];
    const active = existing.filter((ts) => ts > windowStart);

    if (active.length >= this.maxRequests) {
      this.buckets.set(key, active);
      const oldest = active[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + this.windowMs - now) / 1000),
      );
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    active.push(now);
    this.buckets.set(key, active);

    // Opportunistic cleanup when bucket count grows large
    if (this.buckets.size > 10_000) {
      this.prune(windowStart);
    }

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - active.length),
      retryAfterSeconds: 0,
    };
  }

  reset(key?: string): void {
    if (key) {
      this.buckets.delete(key);
    } else {
      this.buckets.clear();
    }
  }

  private prune(windowStart: number): void {
    for (const [k, timestamps] of this.buckets.entries()) {
      const valid = timestamps.filter((ts) => ts > windowStart);
      if (valid.length === 0) {
        this.buckets.delete(k);
      } else {
        this.buckets.set(k, valid);
      }
    }
  }
}

/** 5 requests / 15 minutes per IP + identifier for login */
export const loginRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 5,
  windowMs: 15 * 60 * 1000,
});

/** 60 requests / minute per user for CBT answer auto-save */
export const cbtAnswerRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 60,
  windowMs: 60 * 1000,
});

const parsedAiRateLimit = Number.parseInt(
  process.env.AI_RATE_LIMIT_PER_MIN ?? "",
  10,
);

/** 20 requests / minute per userId for EduCore AI message orchestration */
export const aiMessageRateLimiter = new SlidingWindowRateLimiter({
  maxRequests:
    Number.isFinite(parsedAiRateLimit) && parsedAiRateLimit >= 1
      ? parsedAiRateLimit
      : 20,
  windowMs: 60 * 1000,
});

const parsedProctoringRateLimit = Number.parseInt(
  process.env.PROCTORING_RATE_LIMIT_PER_MIN ?? "",
  10,
);

/** 40 mutation requests / minute per userId for Exam Proctoring management */
export const proctoringMutationRateLimiter = new SlidingWindowRateLimiter({
  maxRequests:
    Number.isFinite(parsedProctoringRateLimit) && parsedProctoringRateLimit >= 1
      ? parsedProctoringRateLimit
      : 40,
  windowMs: 60 * 1000,
});

const parsedHeartbeatRateLimit = Number.parseInt(
  process.env.CBT_HEARTBEAT_RATE_LIMIT_PER_MIN ?? "",
  10,
);

/** 12 heartbeat requests / minute per student userId (normal cadence ~3/min at 20s interval) */
export const cbtHeartbeatRateLimiter = new SlidingWindowRateLimiter({
  maxRequests:
    Number.isFinite(parsedHeartbeatRateLimit) && parsedHeartbeatRateLimit >= 1
      ? parsedHeartbeatRateLimit
      : 12,
  windowMs: 60 * 1000,
});

/** 20 requests / minute per userId for LiveKit media token issuance & refresh */
export const proctoringMediaTokenRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 20,
  windowMs: 60 * 1000,
});

/** 30 requests / minute per userId for screen-share lifecycle status & stream logs */
export const proctoringScreenShareEventRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 30,
  windowMs: 60 * 1000,
});

/** 15 requests / minute per student userId for daily self check-in */
export const selfCheckinRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 15,
  windowMs: 60 * 1000,
});

/** 30 requests / minute per userId for student tasks creation & submission */
export const taskMutationRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 30,
  windowMs: 60 * 1000,
});

/** 40 requests / minute per userId for E-Poin record mutations */
export const epoinMutationRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 40,
  windowMs: 60 * 1000,
});

/** 30 requests / minute per userId for school agenda mutations */
export const agendaMutationRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 30,
  windowMs: 60 * 1000,
});

/** 30 requests / minute per userId for QR attendance scanning */
export const attendanceQrScanRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 30,
  windowMs: 60 * 1000,
});

/** 20 requests / minute per userId for sick/permit submission */
export const permitMutationRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 20,
  windowMs: 60 * 1000,
});

/** 15 requests / minute per userId for bulk Excel/CSV imports */
export const bulkImportRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 15,
  windowMs: 60 * 1000,
});

/** 30 requests / minute per userId for PDF & report export generation */
export const exportPdfRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 30,
  windowMs: 60 * 1000,
});

/** 30 requests / minute per userId for file uploads */
export const fileUploadRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 30,
  windowMs: 60 * 1000,
});

/** 20 requests / minute per userId for face biometric enrollment */
export const faceEnrollRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 20,
  windowMs: 60 * 1000,
});

/** 60 requests / minute per userId for CBT tab/fullscreen telemetry */
export const cbtTelemetryRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 60,
  windowMs: 60 * 1000,
});

/** 15 requests / minute per userId for CBT final exam submission */
export const cbtSubmitRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 15,
  windowMs: 60 * 1000,
});

/** 30 requests / minute per userId for AI approval/rejection decisions */
export const aiApprovalActionRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 30,
  windowMs: 60 * 1000,
});

/** 10 requests / minute per userId for server health/probe diagnostics */
export const serverProbeRateLimiter = new SlidingWindowRateLimiter({
  maxRequests: 10,
  windowMs: 60 * 1000,
});

/**
 * Checks a sliding-window limiter and returns a standardized 429 JSON response
 * with `Retry-After` header if the caller exceeded its quota, or `null` when allowed.
 */
export function enforceRateLimit(
  limiter: SlidingWindowRateLimiter,
  key: string,
  message = "Terlalu banyak permintaan. Silakan coba lagi sebentar.",
): NextResponse | null {
  const rate = limiter.check(key);
  if (rate.allowed) return null;

  const res = apiError("RATE_LIMITED", message, undefined, 429);
  res.headers.set("Retry-After", String(rate.retryAfterSeconds));
  return res;
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  return "127.0.0.1";
}
