import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requireAuth } from "@/modules/auth/rbac.guard";
import {
  resolvePermitByWalas,
  resolvePermitSchema,
} from "@/modules/attendance/permit.service";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const body = await req.json();
    const input = resolvePermitSchema.parse(body);

    const updated = await resolvePermitByWalas(auth, id, input, getClientIp(req));

    const res = apiSuccess(updated);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
