import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { publishReportCardSchema } from "@/lib/validators/erapor";
import { publishReportCard } from "@/modules/erapor/erapor.service";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "ERAPOR", "APPROVE");
    const { id } = await context.params;
    const rawBody = await req.text();
    const parsedBody = rawBody ? JSON.parse(rawBody) : {};
    const input = publishReportCardSchema.parse(parsedBody);

    const result = await publishReportCard(auth, id, input, getClientIp(req));

    const res = apiSuccess(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
