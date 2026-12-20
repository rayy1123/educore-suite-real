import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { autoAllocateEventSchema } from "@/lib/validators/proctoring";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { autoAllocateEventParticipants } from "@/modules/cbt/proctoring.service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ eventId: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "CBT", "READ");
    const { eventId } = await context.params;
    const body = await req.json().catch(() => ({}));
    const input = autoAllocateEventSchema.parse(body);
    const data = await autoAllocateEventParticipants(
      auth,
      eventId,
      input,
      getClientIp(req),
    );

    const res = apiSuccess(data);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
