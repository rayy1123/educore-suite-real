import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import {
  createExamEventSchema,
  examEventListQuerySchema,
} from "@/lib/validators/proctoring";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  createProctoringEvent,
  listProctoringEvents,
} from "@/modules/cbt/proctoring.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "CBT", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = examEventListQuerySchema.parse(rawParams);
    const data = await listProctoringEvents(auth, query);

    const res = apiSuccess(data);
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
    const auth = await requirePermission(req, "CBT", "READ");
    const body = await req.json();
    const input = createExamEventSchema.parse(body);
    const data = await createProctoringEvent(auth, input, getClientIp(req));

    const res = apiCreated(data);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
