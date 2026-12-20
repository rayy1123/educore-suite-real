import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import {
  attendanceQrScanRateLimiter,
  enforceRateLimit,
} from "@/modules/auth/rate-limit";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { scanQrSchema } from "@/lib/validators/attendance";
import { scanQrToken } from "@/modules/attendance/attendance.service";

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

export async function POST(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);
    const limited = enforceRateLimit(
      attendanceQrScanRateLimiter,
      `qr-scan:${auth.userId}`,
    );
    if (limited) return limited;
    const body = await req.json();
    const input = scanQrSchema.parse(body);

    const result = await scanQrToken(auth, input, getClientIp(req));

    const res = apiSuccess(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
