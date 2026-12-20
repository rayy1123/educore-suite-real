import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  createLetterSchema,
  listLettersQuerySchema,
} from "@/lib/validators/esurat";
import { createLetter, listLetters } from "@/modules/esurat/esurat.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "ESURAT", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = listLettersQuerySchema.parse(rawParams);

    const result = await listLetters(auth, query);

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
    const auth = await requirePermission(req, "ESURAT", "CREATE");
    const body = await req.json();
    const input = createLetterSchema.parse(body);

    const result = await createLetter(auth, input, getClientIp(req));

    const res = apiCreated(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
