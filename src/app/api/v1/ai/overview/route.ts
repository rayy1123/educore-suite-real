import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { getAiOverview } from "@/modules/ai/session.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "EDUCORE_AI", "READ");
    const overview = await getAiOverview(auth);

    const res = apiSuccess(overview);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
