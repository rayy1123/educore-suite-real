import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { updateExamEventSchema } from "@/lib/validators/proctoring";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  getProctoringEventDetail,
  updateProctoringEvent,
} from "@/modules/cbt/proctoring.service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ eventId: string }> },
) {
  try {
    const auth = await requirePermission(req, "CBT", "READ");
    const { eventId } = await context.params;
    const data = await getProctoringEventDetail(auth, eventId);

    const res = apiSuccess(data);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ eventId: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "CBT", "READ");
    const { eventId } = await context.params;
    const body = await req.json();
    const input = updateExamEventSchema.parse(body);
    const data = await updateProctoringEvent(auth, eventId, input, getClientIp(req));

    const res = apiSuccess(data);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
