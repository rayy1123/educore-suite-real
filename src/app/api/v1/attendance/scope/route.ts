import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { getAttendanceScope } from "@/modules/attendance/attendance.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "ATTENDANCE", "READ");
    const scope = await getAttendanceScope(auth);

    const res = apiSuccess(scope);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
