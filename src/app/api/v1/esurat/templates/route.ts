import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { createLetterTemplateSchema } from "@/lib/validators/esurat";
import {
  createTemplate,
  listTemplates,
} from "@/modules/esurat/esurat.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "ESURAT", "READ");
    const result = await listTemplates();

    const res = apiSuccess(result);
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
    const auth = await requirePermission(req, "ESURAT", "CREATE");
    const body = await req.json();
    const input = createLetterTemplateSchema.parse(body);

    const result = await createTemplate(auth, input, getClientIp(req));

    const res = apiCreated(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
