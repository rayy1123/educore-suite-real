import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  listHomeroomEvents,
  upsertHomeroomEvent,
  upsertHomeroomEventSchema,
} from "@/modules/erapor/erapor-extras.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "ERAPOR", "READ");
    const items = await listHomeroomEvents();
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
    const auth = await requirePermission(req, "ERAPOR", "READ");
    const body = await req.json();
    const input = upsertHomeroomEventSchema.parse(body);

    const created = await upsertHomeroomEvent(auth, input, getClientIp(req));
    const res = apiCreated(created);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
