import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import {
  enforceRateLimit,
  getClientIp,
  serverProbeRateLimiter,
} from "@/modules/auth/rate-limit";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { runLiveSystemProbes } from "@/modules/server-monitor/server-monitor.service";

const probeBodySchema = z
  .object({
    checkGeminiLive: z.boolean().optional(),
  })
  .optional();

export async function POST(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);
    const limited = enforceRateLimit(
      serverProbeRateLimiter,
      `server-probe:${auth.userId}`,
    );
    if (limited) return limited;
    let parsedBody: { checkGeminiLive?: boolean } | undefined;
    try {
      const json = await req.json();
      parsedBody = probeBodySchema.parse(json);
    } catch {
      parsedBody = undefined;
    }

    const report = await runLiveSystemProbes(auth, {
      checkGeminiLive: Boolean(parsedBody?.checkGeminiLive),
      ipAddress: getClientIp(req),
    });

    const res = apiSuccess(report);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
