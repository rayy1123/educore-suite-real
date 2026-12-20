import { NextRequest } from "next/server";
import { apiSuccess, AppError, handleApiError } from "@/lib/api-response";
import { auditLogListQuerySchema } from "@/lib/validators/settings";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { listAuditLogs } from "@/modules/settings/settings.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "SETTINGS", "READ");
    if (auth.roleCode !== "ADMIN") {
      throw new AppError(
        "FORBIDDEN",
        "Audit log global hanya dapat diakses oleh Administrator",
      );
    }
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = auditLogListQuerySchema.parse(rawParams);

    const result = await listAuditLogs(query);

    const res = apiSuccess(result.items, result.meta);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
