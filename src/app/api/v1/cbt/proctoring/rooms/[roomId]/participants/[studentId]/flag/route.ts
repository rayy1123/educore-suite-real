import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { updateParticipantFlagSchema } from "@/lib/validators/proctoring";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { updateParticipantFlag } from "@/modules/cbt/proctoring-monitoring.service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ roomId: string; studentId: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "CBT", "READ");
    const { roomId, studentId } = await context.params;
    const body = await req.json();
    const input = updateParticipantFlagSchema.parse(body);
    const data = await updateParticipantFlag(
      auth,
      roomId,
      studentId,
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
