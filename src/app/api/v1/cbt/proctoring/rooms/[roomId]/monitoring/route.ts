import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { roomMonitoringQuerySchema } from "@/lib/validators/proctoring";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { getRoomMonitoringSnapshot } from "@/modules/cbt/proctoring-monitoring.service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ roomId: string }> },
) {
  try {
    const auth = await requirePermission(req, "CBT", "READ");
    const { roomId } = await context.params;
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = roomMonitoringQuerySchema.parse(rawParams);
    const data = await getRoomMonitoringSnapshot(auth, roomId, query);

    const res = apiSuccess(data);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
