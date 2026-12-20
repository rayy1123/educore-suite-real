import { NextRequest } from "next/server";
import { apiCreated, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { generateReportCardsSchema } from "@/lib/validators/erapor";
import { generateReportCards } from "@/modules/erapor/erapor.service";

export async function POST(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "ERAPOR", "CREATE");
    const body = await req.json();
    const input = generateReportCardsSchema.parse(body);

    const result = await generateReportCards(auth, input, getClientIp(req));

    const res = apiCreated(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
