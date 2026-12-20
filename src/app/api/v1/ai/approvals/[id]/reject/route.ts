import { NextRequest } from "next/server";
import { AppError, apiSuccess, handleApiError } from "@/lib/api-response";
import { aiApprovalDecisionSchema } from "@/lib/validators/ai";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import {
  aiApprovalActionRateLimiter,
  enforceRateLimit,
  getClientIp,
} from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { rejectApprovalAction } from "@/modules/ai/approval.service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "EDUCORE_AI", "READ");
    const limited = enforceRateLimit(
      aiApprovalActionRateLimiter,
      `ai-approval:${auth.userId}`,
    );
    if (limited) return limited;
    const { id } = await context.params;

    const rawText = await req.text();
    let parsedBody: unknown = {};
    if (rawText.trim().length > 0) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        throw new AppError("VALIDATION_ERROR", "Format JSON tidak valid");
      }
    }

    const input = aiApprovalDecisionSchema.parse(parsedBody);
    const rejected = await rejectApprovalAction(
      auth,
      id,
      input.reason,
      getClientIp(req),
    );

    const res = apiSuccess(rejected);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
