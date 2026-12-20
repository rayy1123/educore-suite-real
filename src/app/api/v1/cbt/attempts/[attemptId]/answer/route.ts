import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { saveAnswerSchema } from "@/lib/validators/cbt";
import { saveAttemptAnswer } from "@/modules/cbt/cbt.service";

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ attemptId: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "CBT", "READ");
    const { attemptId } = await context.params;
    const body = await req.json();
    const input = saveAnswerSchema.parse(body);

    const result = await saveAttemptAnswer(auth, attemptId, input);

    const res = apiSuccess(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
