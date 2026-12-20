import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { updateStudentSchema } from "@/lib/validators/student";
import {
  getStudentById,
  softDeleteStudent,
  updateStudent,
} from "@/modules/students/student.service";

const idParamSchema = z.object({
  id: z.string().trim().min(1, "ID siswa wajib diisi"),
});

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requirePermission(req, "STUDENTS", "READ");
    const { id } = idParamSchema.parse(await context.params);

    const student = await getStudentById(auth, id);

    const res = apiSuccess(student);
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
    const auth = await requirePermission(req, "STUDENTS", "UPDATE");
    const { id } = idParamSchema.parse(await context.params);
    const body = await req.json();
    const input = updateStudentSchema.parse(body);

    const student = await updateStudent(auth, id, input, getClientIp(req));

    const res = apiSuccess(student);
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
    const auth = await requirePermission(req, "STUDENTS", "DELETE");
    const { id } = idParamSchema.parse(await context.params);

    const result = await softDeleteStudent(auth, id, getClientIp(req));

    const res = apiSuccess(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
