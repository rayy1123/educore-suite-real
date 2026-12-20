import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requireAuth } from "@/modules/auth/rbac.guard";
import {
  getAiAgentModeConfig,
  updateAiAgentModeSetting,
} from "@/modules/server-monitor/server-monitor.service";

const toggleAgentSchema = z.object({
  enabled: z.boolean(),
  allowedRoles: z.array(z.string().trim().min(1)).optional(),
});

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    const config = await getAiAgentModeConfig(auth.roleCode);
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
    const body = toggleAgentSchema.parse(await req.json());
    const updated = await updateAiAgentModeSetting(auth, body, getClientIp(req));

    const res = apiSuccess(updated);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
