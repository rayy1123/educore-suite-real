import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { removeClassOfficer } from "@/modules/classes/class.service";

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ officerId: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);
    const { officerId } = await context.params;

    const deleted = await removeClassOfficer(auth, officerId, getClientIp(req));

    const res = apiSuccess(deleted);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
