import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { getTasksMetadata } from "@/modules/tasks/task.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    const res = apiSuccess(await getTasksMetadata(auth));
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
