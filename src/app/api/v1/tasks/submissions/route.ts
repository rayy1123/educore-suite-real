import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { teacherSubmissionsQuerySchema } from "@/lib/validators/tasks";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { listTeacherDashboardSubmissions } from "@/modules/tasks/task.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    const query = teacherSubmissionsQuerySchema.parse(
      Object.fromEntries(req.nextUrl.searchParams.entries()),
    );
    const res = apiSuccess(await listTeacherDashboardSubmissions(auth, query));
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
