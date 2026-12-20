import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { submitStudentTaskSchema } from "@/lib/validators/tasks";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import {
  enforceRateLimit,
  getClientIp,
  taskMutationRateLimiter,
} from "@/modules/auth/rate-limit";
import { requireAuth } from "@/modules/auth/rbac.guard";
import {
  submitStudentTask,
  unsubmitStudentTask,
} from "@/modules/tasks/task.service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);
    const limited = enforceRateLimit(
      taskMutationRateLimiter,
      `task-submit:${auth.userId}`,
    );
    if (limited) return limited;
    const { id } = await context.params;
    const body = await req.json();
    const input = submitStudentTaskSchema.parse(body);

    const saved = await submitStudentTask(auth, id, input, getClientIp(req));
    const res = apiSuccess(saved);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);
    const limited = enforceRateLimit(
      taskMutationRateLimiter,
      `task-submit:${auth.userId}`,
    );
    if (limited) return limited;
    const { id } = await context.params;

    const cancelled = await unsubmitStudentTask(auth, id, getClientIp(req));
    const res = apiSuccess(cancelled);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
