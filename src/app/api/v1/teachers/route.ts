import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  createTeacherSchema,
  teacherListQuerySchema,
} from "@/lib/validators/teacher";
import { createTeacher, listTeachers } from "@/modules/teachers/teacher.service";

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "TEACHERS", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = teacherListQuerySchema.parse(rawParams);

    const result = await listTeachers(auth, query);

    const res = apiSuccess(result.items, result.meta);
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
    const auth = await requirePermission(req, "TEACHERS", "CREATE");
    const body = await req.json();
    const input = createTeacherSchema.parse(body);

    const teacher = await createTeacher(auth, input, getClientIp(req));

    const res = apiCreated(teacher);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
