import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { aiApprovalListQuerySchema } from "@/lib/validators/ai";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { listApprovals } from "@/modules/ai/approval.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "EDUCORE_AI", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = aiApprovalListQuerySchema.parse(rawParams);

    const result = await listApprovals(auth, query);

    const res = apiSuccess(result.items, result.meta);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
