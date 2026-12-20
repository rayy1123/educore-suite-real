import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import {
  cbtSubmitRateLimiter,
  enforceRateLimit,
  getClientIp,
} from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { submitAttempt } from "@/modules/cbt/cbt.service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ attemptId: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "CBT", "READ");
    const limited = enforceRateLimit(
      cbtSubmitRateLimiter,
      `cbt-submit:${auth.userId}`,
    );
    if (limited) return limited;
    const { attemptId } = await context.params;

    const result = await submitAttempt(auth, attemptId, getClientIp(req));

    const res = apiSuccess(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
