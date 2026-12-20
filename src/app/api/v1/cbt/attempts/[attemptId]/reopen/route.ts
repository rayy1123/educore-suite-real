import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { reopenOrResetAttemptSchema } from "@/lib/validators/cbt";
import { reopenOrResetAttempt } from "@/modules/cbt/cbt.service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ attemptId: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);
    const { attemptId } = await context.params;
    const body = await req.json();
    const input = reopenOrResetAttemptSchema.parse(body);

    const result = await reopenOrResetAttempt(auth, attemptId, input, getClientIp(req));
    const res = apiSuccess(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
