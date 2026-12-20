import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { clearSessionCookie } from "@/modules/auth/jwt.service";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { getClientIp } from "@/modules/auth/rate-limit";
import { logoutSession } from "@/modules/auth/session.service";

export async function POST(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);
    await logoutSession(
      auth.sessionId,
      auth.userId,
      auth.roleCode,
      getClientIp(req),
    );

    const res = apiSuccess({ loggedOut: true });
    res.headers.set(
      "Cache-Control",
      "no-store, no-cache, must-revalidate, private",
    );
    clearSessionCookie(res);
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
