import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { sanctionListQuerySchema } from "@/lib/validators/epoin";
import { listSanctions } from "@/modules/epoin/epoin.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "EPOIN", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = sanctionListQuerySchema.parse(rawParams);

    const result = await listSanctions(auth, query);

    const res = apiSuccess(result.items, result.meta);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
