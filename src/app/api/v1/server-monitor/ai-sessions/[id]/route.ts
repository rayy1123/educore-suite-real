import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { getServerMonitorAiSessionDetail } from "@/modules/server-monitor/server-monitor.service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const data = await getServerMonitorAiSessionDetail(auth, id);

    const res = apiSuccess(data);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
