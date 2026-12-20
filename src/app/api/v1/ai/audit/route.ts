import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { aiAuditListQuerySchema } from "@/lib/validators/ai";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { listAiAuditLogs } from "@/modules/ai/session.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "EDUCORE_AI", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = aiAuditListQuerySchema.parse(rawParams);

    const result = await listAiAuditLogs(auth, query);

    const res = apiSuccess(result.items, result.meta);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
