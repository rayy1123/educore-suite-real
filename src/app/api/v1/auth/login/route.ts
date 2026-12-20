import { NextRequest } from "next/server";
import { RoleCode } from "@/lib/enums";
import { z } from "zod";
import { apiError, apiSuccess, handleApiError } from "@/lib/api-response";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp, loginRateLimiter } from "@/modules/auth/rate-limit";
import { loginWithRole } from "@/modules/auth/session.service";

const loginSchema = z
  .object({
    roleCode: z.nativeEnum(RoleCode),
    identifier: z.string().trim().min(1, "Identifier is required").max(100),
    password: z.string().min(1, "Password is required").max(200),
  })
  .strict();

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = loginSchema.parse(body);

    const ip = getClientIp(req);
    const rateKey = `${ip}:${parsed.identifier.toLowerCase()}`;
    const rate = loginRateLimiter.check(rateKey);

    if (!rate.allowed) {
      const res = apiError(
        "RATE_LIMITED",
        "Too many login attempts. Please try again later.",
        undefined,
        429,
      );
      res.headers.set("Retry-After", String(rate.retryAfterSeconds));
      return res;
    }

    const result = await loginWithRole({
      roleCode: parsed.roleCode,
      identifier: parsed.identifier,
      password: parsed.password,
      ipAddress: ip,
      userAgent: req.headers.get("user-agent"),
    });

    const res = apiSuccess({
      user: result.user,
    });
    res.headers.set(
      "Cache-Control",
      "no-store, no-cache, must-revalidate, private",
    );
    setSessionCookie(res, result.token, result.ttlSeconds);
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
