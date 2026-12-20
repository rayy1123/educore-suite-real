import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  markAllAsRead,
  markAsRead,
} from "@/modules/notifications/notification.service";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "NOTIFICATIONS", "READ");
    const { id } = await context.params;

    const allParam = req.nextUrl.searchParams.get("all");
    const data =
      allParam === "true" || id === "all"
        ? await markAllAsRead(auth)
        : await markAsRead(auth, id);

    const res = apiSuccess(data);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
