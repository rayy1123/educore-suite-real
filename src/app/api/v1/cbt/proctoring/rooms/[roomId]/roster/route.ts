import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { updateRoomRosterSchema } from "@/lib/validators/proctoring";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { updateProctoringRoomRoster } from "@/modules/cbt/proctoring.service";

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ roomId: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "CBT", "READ");
    const { roomId } = await context.params;
    const body = await req.json();
    const input = updateRoomRosterSchema.parse(body);
    const data = await updateProctoringRoomRoster(
      auth,
      roomId,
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
