import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { updateSubscriptionConfigSchema } from "@/lib/subscription/config";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { assertServerMonitorAccess } from "@/modules/server-monitor/server-monitor.service";
import {
  getPublicSubscriptionConfig,
  updateSubscriptionConfigSetting,
} from "@/modules/settings/subscription.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    assertServerMonitorAccess(auth);
    const config = await getPublicSubscriptionConfig();

    const res = apiSuccess(config);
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
    const body = updateSubscriptionConfigSchema.parse(await req.json());
    const updated = await updateSubscriptionConfigSetting(
      auth,
      body,
      getClientIp(req),
    );

    const res = apiSuccess(updated);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
