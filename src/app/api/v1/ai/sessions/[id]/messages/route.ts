import { NextRequest } from "next/server";
import { AppError, apiSuccess, handleApiError } from "@/lib/api-response";
import { sendAiMessageSchema } from "@/lib/validators/ai";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { runAiSessionTurn } from "@/modules/ai/orchestrator.service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "EDUCORE_AI", "CREATE");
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

    const input = sendAiMessageSchema.parse(parsedBody);
    const detail = await runAiSessionTurn(
      auth,
      id,
      input.prompt,
      getClientIp(req),
      {
        agentMode: input.agentMode,
        attachedData: input.attachedData,
      },
    );

    const res = apiSuccess(detail);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
