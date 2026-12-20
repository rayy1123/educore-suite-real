import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requireAuth } from "@/modules/auth/rbac.guard";
import {
  classOfficerListQuerySchema,
  upsertClassOfficerSchema,
} from "@/lib/validators/classes";
import {
  listClassOfficers,
  upsertClassOfficer,
} from "@/modules/classes/class.service";

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = classOfficerListQuerySchema.parse(rawParams);

    const officers = await listClassOfficers(auth, query);

    const res = apiSuccess(officers);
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
    const body = await req.json();
    const input = upsertClassOfficerSchema.parse(body);

    const result = await upsertClassOfficer(auth, input, getClientIp(req));

    const res = apiCreated(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
