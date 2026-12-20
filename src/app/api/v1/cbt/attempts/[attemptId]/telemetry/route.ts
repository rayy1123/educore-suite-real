import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import {
  cbtTelemetryRateLimiter,
  enforceRateLimit,
} from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { telemetrySchema } from "@/lib/validators/cbt";
import { recordTelemetry } from "@/modules/cbt/cbt.service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ attemptId: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "CBT", "READ");
    const limited = enforceRateLimit(
      cbtTelemetryRateLimiter,
      `cbt-telemetry:${auth.userId}`,
    );
    if (limited) return limited;
    const { attemptId } = await context.params;
    const body = await req.json();
    const input = telemetrySchema.parse(body);

    const result = await recordTelemetry(auth, attemptId, input);

    const res = apiSuccess(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
