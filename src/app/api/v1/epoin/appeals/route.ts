import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requireAuth, requirePermission } from "@/modules/auth/rbac.guard";
import { createAppealSchema } from "@/lib/validators/epoin";
import { createAppeal, listAppeals } from "@/modules/epoin/epoin.service";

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
    const items = await listAppeals(auth);

    const res = apiSuccess(items);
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
    const input = createAppealSchema.parse(body);

    const created = await createAppeal(auth, input, getClientIp(req));

    const res = apiCreated(created);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
