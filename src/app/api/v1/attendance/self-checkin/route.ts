import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import {
  enforceRateLimit,
  selfCheckinRateLimiter,
} from "@/modules/auth/rate-limit";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { selfCheckinSchema } from "@/lib/validators/attendance";
import {
  listSelfCheckinIncomingQueue,
  submitStudentSelfCheckin,
} from "@/modules/attendance/attendance.service";

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    const dateParam = req.nextUrl.searchParams.get("date") ?? undefined;
    const data = await listSelfCheckinIncomingQueue(auth, dateParam);

    const res = apiSuccess(data);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);
    const limited = enforceRateLimit(
      selfCheckinRateLimiter,
      `self-checkin:${auth.userId}`,
    );
    if (limited) return limited;
    const body = await req.json();
    const input = selfCheckinSchema.parse(body);

    const result = await submitStudentSelfCheckin(auth, input, getClientIp(req));

    const res = apiSuccess(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
