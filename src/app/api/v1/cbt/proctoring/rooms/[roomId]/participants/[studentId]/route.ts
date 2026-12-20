import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { getRoomParticipantDetail } from "@/modules/cbt/proctoring-monitoring.service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ roomId: string; studentId: string }> },
) {
  try {
    const auth = await requirePermission(req, "CBT", "READ");
    const { roomId, studentId } = await context.params;
    const data = await getRoomParticipantDetail(auth, roomId, studentId);

    const res = apiSuccess(data);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
