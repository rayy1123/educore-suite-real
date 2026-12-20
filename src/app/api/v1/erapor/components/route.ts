import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  getGradeComponentsQuerySchema,
  upsertGradeComponentsSchema,
} from "@/lib/validators/erapor";
import {
  getGradeComponents,
  upsertGradeComponents,
} from "@/modules/erapor/erapor.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "ERAPOR", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = getGradeComponentsQuerySchema.parse(rawParams);

    const result = await getGradeComponents(auth, query);

    const res = apiSuccess(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}

async function handleUpsert(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "ERAPOR", "UPDATE");
    const body = await req.json();
    const input = upsertGradeComponentsSchema.parse(body);

    const result = await upsertGradeComponents(auth, input, getClientIp(req));

    const res = apiSuccess(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  return handleUpsert(req);
}

export async function PUT(req: NextRequest) {
  return handleUpsert(req);
}
