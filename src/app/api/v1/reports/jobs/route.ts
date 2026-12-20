import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { exportJobListQuerySchema } from "@/lib/validators/reports";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { listExportJobs } from "@/modules/reports/report.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "REPORTS", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = exportJobListQuerySchema.parse(rawParams);

    const result = await listExportJobs(auth, query);

    const res = apiSuccess(result.items, result.meta);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
