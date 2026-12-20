import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import {
  createStudentTaskSchema,
  taskListQuerySchema,
} from "@/lib/validators/tasks";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import {
  enforceRateLimit,
  getClientIp,
  taskMutationRateLimiter,
} from "@/modules/auth/rate-limit";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { createStudentTask, listStudentTasks } from "@/modules/tasks/task.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    const query = taskListQuerySchema.parse(
      Object.fromEntries(req.nextUrl.searchParams.entries()),
    );
    const res = apiSuccess(await listStudentTasks(auth, query));
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);
    const limited = enforceRateLimit(
      taskMutationRateLimiter,
      `task-create:${auth.userId}`,
    );
    if (limited) return limited;
    const body = await req.json();
    const input = createStudentTaskSchema.parse(body);

    const created = await createStudentTask(auth, input, getClientIp(req));
    const res = apiCreated(created);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
