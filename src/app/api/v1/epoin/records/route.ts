import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import {
  enforceRateLimit,
  epoinMutationRateLimiter,
} from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  createPointRecordSchema,
  pointRecordListQuerySchema,
} from "@/lib/validators/epoin";
import { createRecord, listRecords } from "@/modules/epoin/epoin.service";

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "EPOIN", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = pointRecordListQuerySchema.parse(rawParams);

    const result = await listRecords(auth, query);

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
    const auth = await requirePermission(req, "EPOIN", "CREATE");
    const limited = enforceRateLimit(
      epoinMutationRateLimiter,
      `epoin-record:${auth.userId}`,
    );
    if (limited) return limited;
    const body = await req.json();
    const input = createPointRecordSchema.parse(body);

    const result = await createRecord(auth, input, getClientIp(req));

    const res = apiCreated(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
