import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { notificationListQuerySchema } from "@/lib/validators/notifications";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { listMyNotifications } from "@/modules/notifications/notification.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "NOTIFICATIONS", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = notificationListQuerySchema.parse(rawParams);

    const result = await listMyNotifications(auth, query);

    const res = apiSuccess(
      {
        items: result.items,
        unreadCount: result.unreadCount,
      },
      result.meta,
    );
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
