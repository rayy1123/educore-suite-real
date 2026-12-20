import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { getAttendanceAnalytics } from "@/modules/attendance/attendance.service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ studentId: string }> },
) {
  try {
    const auth = await requirePermission(req, "ATTENDANCE", "READ");
    const { studentId } = await context.params;
    const semesterId = req.nextUrl.searchParams.get("semesterId") ?? undefined;

    const analytics = await getAttendanceAnalytics(auth, {
      studentId,
      semesterId,
    });

    const res = apiSuccess(analytics);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
