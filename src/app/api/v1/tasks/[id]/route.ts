import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { updateStudentTaskSchema } from "@/lib/validators/tasks";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requireAuth } from "@/modules/auth/rbac.guard";
import {
  deleteStudentTask,
  getStudentTaskDetail,
  updateStudentTask,
} from "@/modules/tasks/task.service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const res = apiSuccess(await getStudentTaskDetail(auth, id));
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const body = await req.json();
    const input = updateStudentTaskSchema.parse(body);

    const updated = await updateStudentTask(auth, id, input, getClientIp(req));
    const res = apiSuccess(updated);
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
    const { id } = await context.params;

    const deleted = await deleteStudentTask(auth, id, getClientIp(req));
    const res = apiSuccess(deleted);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
