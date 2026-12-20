import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import {
  announcementListQuerySchema,
  createAnnouncementSchema,
} from "@/lib/validators/notifications";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  createAnnouncement,
  listAnnouncements,
} from "@/modules/notifications/notification.service";

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "NOTIFICATIONS", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = announcementListQuerySchema.parse(rawParams);

    const result = await listAnnouncements(auth, query);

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
    const auth = await requirePermission(req, "NOTIFICATIONS", "CREATE");
    const body = await req.json();
    const input = createAnnouncementSchema.parse(body);

    const created = await createAnnouncement(auth, input, getClientIp(req));

    const res = apiCreated(created);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
