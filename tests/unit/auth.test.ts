import { beforeAll, describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/modules/auth/password.service";
import {
  STAFF_TTL_SECONDS,
  STUDENT_TTL_SECONDS,
  getSessionTtlSeconds,
  shouldRefreshSession,
  signSessionJwt,
  verifySessionJwt,
} from "@/modules/auth/jwt.service";
import { SlidingWindowRateLimiter } from "@/modules/auth/rate-limit";
import { assertCsrf, verifyCsrfOrigin } from "@/modules/auth/csrf";
import { AppError } from "@/lib/api-response";

beforeAll(() => {
  process.env.DATABASE_URL =
    process.env.DATABASE_URL || "postgresql://user:pass@localhost:5432/educore";
  process.env.AUTH_SECRET =
    process.env.AUTH_SECRET || "test-auth-secret-at-least-32-chars-long!!";
  process.env.CRON_SECRET = process.env.CRON_SECRET || "test-cron-secret";
});

describe("Phase 2 Auth Unit Tests", () => {
  it("hashes and verifies passwords with Argon2id (m=65536, t=3, p=1)", async () => {
    const hash = await hashPassword("EduCore#2026");
    expect(hash).toMatch(/^\$argon2id\$v=\d+\$m=65536,t=3,p=1\$/);

    expect(await verifyPassword(hash, "EduCore#2026")).toBe(true);
    expect(await verifyPassword(hash, "WrongPassword")).toBe(false);
    expect(await verifyPassword("malformed-hash", "EduCore#2026")).toBe(false);
  });

  it("signs and verifies HS256 session JWTs and enforces TTL & sliding refresh", async () => {
    expect(getSessionTtlSeconds("SISWA")).toBe(STUDENT_TTL_SECONDS);
    expect(getSessionTtlSeconds("GURU")).toBe(STAFF_TTL_SECONDS);
    expect(getSessionTtlSeconds("ADMIN")).toBe(STAFF_TTL_SECONDS);

    const token = await signSessionJwt({
      sid: "sess_123",
      jti: "jti_456",
      sub: "user_789",
      roleCode: "GURU",
    });

    const verified = await verifySessionJwt(token);
    expect(verified).not.toBeNull();
    expect(verified?.sid).toBe("sess_123");
    expect(verified?.jti).toBe("jti_456");
    expect(verified?.sub).toBe("user_789");
    expect(verified?.roleCode).toBe("GURU");

    expect(await verifySessionJwt(`${token}tampered`)).toBeNull();

    const nowSec = Math.floor(Date.now() / 1000);
    expect(shouldRefreshSession(nowSec + 60 * 60)).toBe(true); // 1h remaining < 2h
    expect(shouldRefreshSession(nowSec + 3 * 60 * 60)).toBe(false); // 3h remaining >= 2h
    expect(shouldRefreshSession(nowSec - 10)).toBe(false); // already expired
  });

  it("enforces sliding-window rate limits and resets after window expires", () => {
    const limiter = new SlidingWindowRateLimiter({
      maxRequests: 5,
      windowMs: 15 * 60 * 1000,
    });
    const baseTime = 1_700_000_000_000;

    for (let i = 0; i < 5; i++) {
      const res = limiter.check("127.0.0.1:2026001", baseTime + i * 1000);
      expect(res.allowed).toBe(true);
      expect(res.remaining).toBe(4 - i);
    }

    const blocked = limiter.check("127.0.0.1:2026001", baseTime + 10_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // After 15 minutes + 5s, window slides past all 5 prior requests (0..4s)
    const afterWindow = limiter.check(
      "127.0.0.1:2026001",
      baseTime + 15 * 60 * 1000 + 5000,
    );
    expect(afterWindow.allowed).toBe(true);
    expect(afterWindow.remaining).toBe(4);
  });

  it("verifies CSRF Origin and Referer on state-changing requests", () => {
    const getReq = new Request("http://localhost:3000/api/v1/auth/me", {
      method: "GET",
    });
    expect(verifyCsrfOrigin(getReq)).toBe(true);

    const validOriginPost = new Request(
      "http://localhost:3000/api/v1/auth/logout",
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
        },
      },
    );
    expect(verifyCsrfOrigin(validOriginPost)).toBe(true);
    expect(() => assertCsrf(validOriginPost)).not.toThrow();

    const validRefererPost = new Request(
      "http://localhost:3000/api/v1/auth/logout",
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          referer: "http://localhost:3000/dashboard",
        },
      },
    );
    expect(verifyCsrfOrigin(validRefererPost)).toBe(true);

    const evilOriginPost = new Request(
      "http://localhost:3000/api/v1/auth/logout",
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "https://evil.example.com",
        },
      },
    );
    expect(verifyCsrfOrigin(evilOriginPost)).toBe(false);
    expect(() => assertCsrf(evilOriginPost)).toThrow(AppError);

    const missingHeadersPost = new Request(
      "http://localhost:3000/api/v1/auth/logout",
      {
        method: "POST",
        headers: { host: "localhost:3000" },
      },
    );
    expect(verifyCsrfOrigin(missingHeadersPost)).toBe(false);
  });
});
