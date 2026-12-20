import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({
  supabaseAdmin: {},
  withPgTransaction: vi.fn(),
}));

vi.mock("@/lib/storage", () => ({
  getStorageAdapter: vi.fn(),
}));

import { evaluateLiveFaceSync } from "@/lib/biometric/face-descriptor";
import { updateSchoolSettingSchema } from "@/lib/validators/settings";
import {
  SlidingWindowRateLimiter,
  enforceRateLimit,
} from "@/modules/auth/rate-limit";
import { evaluateSelfCheckinWindow } from "@/modules/attendance/attendance.service";

describe("Live Vermuk Face-Guide Sync", () => {
  it("marks OUT_OF_SYNC (red) with prompt when no face or multiple faces detected", () => {
    const noFace = evaluateLiveFaceSync({
      frameWidth: 240,
      frameHeight: 180,
      faceCount: 0,
      avgLuminance: 120,
      luminanceSpread: 90,
    });
    expect(noFace.status).toBe("OUT_OF_SYNC");
    expect(noFace.reasonCode).toBe("NO_FACE");
    expect(noFace.message).toContain("Tolong posisikan muka Anda");

    const multiFace = evaluateLiveFaceSync({
      frameWidth: 240,
      frameHeight: 180,
      faceCount: 2,
      avgLuminance: 120,
      luminanceSpread: 90,
    });
    expect(multiFace.status).toBe("OUT_OF_SYNC");
    expect(multiFace.reasonCode).toBe("MULTIPLE_FACES");
  });

  it("marks OUT_OF_SYNC when face box is off-center or too small/dark", () => {
    const offCenter = evaluateLiveFaceSync({
      frameWidth: 240,
      frameHeight: 180,
      faceCount: 1,
      faceBox: { x: 10, y: 10, width: 70, height: 80 },
      avgLuminance: 120,
      luminanceSpread: 85,
    });
    expect(offCenter.status).toBe("OUT_OF_SYNC");
    expect(offCenter.reasonCode).toBe("OFF_CENTER");
    expect(offCenter.message).toContain("Tolong posisikan muka Anda");

    const tooDark = evaluateLiveFaceSync({
      frameWidth: 240,
      frameHeight: 180,
      faceCount: 1,
      faceBox: { x: 80, y: 40, width: 80, height: 95 },
      avgLuminance: 18,
      luminanceSpread: 12,
    });
    expect(tooDark.status).toBe("OUT_OF_SYNC");
    expect(tooDark.reasonCode).toBe("LOW_CONTRAST_OR_DARK");
  });

  it("marks READY (green) when single centered well-lit face aligns inside oval", () => {
    const ready = evaluateLiveFaceSync({
      frameWidth: 240,
      frameHeight: 180,
      faceCount: 1,
      faceBox: { x: 80, y: 40, width: 80, height: 100 },
      avgLuminance: 130,
      luminanceSpread: 95,
    });
    expect(ready.status).toBe("READY");
    expect(ready.reasonCode).toBe("ALIGNED");
    expect(ready.message).toContain("Siap dipotret");
  });
});

describe("Daily Self Check-in Window (06:30–07:30 WIB)", () => {
  const defaultSetting = {
    selfCheckinOpenTime: "06:30",
    selfCheckinCloseTime: "07:30",
    enforceSelfCheckinWindow: true,
  };

  it("blocks before 06:30 WIB and after 07:30 WIB on weekdays", () => {
    const tooEarly = evaluateSelfCheckinWindow(
      { hhmm: "06:29", isWeekend: false },
      defaultSetting,
    );
    expect(tooEarly.isOpen).toBe(false);
    expect(tooEarly.reasonCode).toBe("NOT_YET_OPEN");
    expect(tooEarly.reason).toContain("06:30 WIB");

    const tooLate = evaluateSelfCheckinWindow(
      { hhmm: "07:31", isWeekend: false },
      defaultSetting,
    );
    expect(tooLate.isOpen).toBe(false);
    expect(tooLate.reasonCode).toBe("CLOSED");
    expect(tooLate.reason).toContain("Guru Piket");
  });

  it("opens exactly at 06:30 WIB through 07:30 WIB on weekdays", () => {
    const start = evaluateSelfCheckinWindow(
      { hhmm: "06:30", isWeekend: false },
      defaultSetting,
    );
    const end = evaluateSelfCheckinWindow(
      { hhmm: "07:30", isWeekend: false },
      defaultSetting,
    );
    expect(start.isOpen).toBe(true);
    expect(start.reasonCode).toBe("OPEN");
    expect(end.isOpen).toBe(true);
    expect(end.reasonCode).toBe("OPEN");
  });

  it("keeps weekends blocked even inside 06:30–07:30, and allows weekday bypass when disabled", () => {
    const weekend = evaluateSelfCheckinWindow(
      { hhmm: "07:00", isWeekend: true },
      defaultSetting,
    );
    expect(weekend.isOpen).toBe(false);
    expect(weekend.reasonCode).toBe("WEEKEND");

    const bypassed = evaluateSelfCheckinWindow(
      { hhmm: "13:45", isWeekend: false },
      { ...defaultSetting, enforceSelfCheckinWindow: false },
    );
    expect(bypassed.isOpen).toBe(true);
    expect(bypassed.reasonCode).toBe("WINDOW_BYPASSED");
  });

  it("validates selfCheckinOpenTime < selfCheckinCloseTime in settings schema", () => {
    const invalid = updateSchoolSettingSchema.safeParse({
      selfCheckinOpenTime: "07:30",
      selfCheckinCloseTime: "06:30",
    });
    expect(invalid.success).toBe(false);

    const valid = updateSchoolSettingSchema.safeParse({
      selfCheckinOpenTime: "06:30",
      selfCheckinCloseTime: "07:30",
      enforceSelfCheckinWindow: true,
    });
    expect(valid.success).toBe(true);
  });

  it("enforces SlidingWindowRateLimiter and returns 429 with Retry-After when exceeded", () => {
    const limiter = new SlidingWindowRateLimiter({ maxRequests: 2, windowMs: 60_000 });
    expect(enforceRateLimit(limiter, "u-1")).toBeNull();
    expect(enforceRateLimit(limiter, "u-1")).toBeNull();

    const blocked = enforceRateLimit(limiter, "u-1", "Batas request tercapai");
    expect(blocked).not.toBeNull();
    expect(blocked!.status).toBe(429);
    expect(Number(blocked!.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);
  });
});
