import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { createExamSchema, examListQuerySchema } from "@/lib/validators/cbt";
import { createExam, listExams } from "@/modules/cbt/cbt.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "CBT", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = examListQuerySchema.parse(rawParams);

    const result = await listExams(auth, query);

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
    const auth = await requirePermission(req, "CBT", "CREATE");
    const body = await req.json();
    const input = createExamSchema.parse(body);

    const result = await createExam(auth, input, getClientIp(req));

    const res = apiCreated(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
