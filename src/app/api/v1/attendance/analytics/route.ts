import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { attendanceAnalyticsQuerySchema } from "@/lib/validators/attendance";
import { getAttendanceAnalytics } from "@/modules/attendance/attendance.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "ATTENDANCE", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = attendanceAnalyticsQuerySchema.parse(rawParams);

    const analytics = await getAttendanceAnalytics(auth, query);

    const res = apiSuccess(analytics);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
