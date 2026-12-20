import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import {
  enforceRateLimit,
  getClientIp,
  permitMutationRateLimiter,
} from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  createPermitSchema,
  listAttendancePermits,
  submitAttendancePermit,
} from "@/modules/attendance/permit.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "ATTENDANCE", "READ");
    const status = req.nextUrl.searchParams.get("status") ?? undefined;
    const items = await listAttendancePermits(auth, status);

    const res = apiSuccess(items);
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
    const auth = await requirePermission(req, "ATTENDANCE", "READ");
    const limited = enforceRateLimit(
      permitMutationRateLimiter,
      `permit-create:${auth.userId}`,
    );
    if (limited) return limited;
    const body = await req.json();
    const input = createPermitSchema.parse(body);

    const created = await submitAttendancePermit(auth, input, getClientIp(req));

    const res = apiCreated(created);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
