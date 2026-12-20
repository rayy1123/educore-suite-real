import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { getCurrentSessionUser } from "@/modules/auth/session.service";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    const data = await getCurrentSessionUser(auth.userId);

    const res = apiSuccess(data);
    res.headers.set(
      "Cache-Control",
      "no-store, no-cache, must-revalidate, private",
    );
    res.headers.set("Pragma", "no-cache");
    res.headers.set("Vary", "Cookie");
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    const res = handleApiError(error);
    res.headers.set(
      "Cache-Control",
      "no-store, no-cache, must-revalidate, private",
    );
    return res;
  }
}
