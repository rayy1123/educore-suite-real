import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { gradeEssaySchema } from "@/lib/validators/cbt";
import { gradeEssayAttempt } from "@/modules/cbt/cbt.service";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ attemptId: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "CBT", "UPDATE");
    const { attemptId } = await context.params;
    const body = await req.json();
    const input = gradeEssaySchema.parse(body);

    const result = await gradeEssayAttempt(
      auth,
      attemptId,
      input,
      getClientIp(req),
    );

    const res = apiSuccess(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
