import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { bulkSaveGradesSchema } from "@/lib/validators/erapor";
import { bulkSaveGrades } from "@/modules/erapor/erapor.service";

export async function POST(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "ERAPOR", "UPDATE");
    const body = await req.json();
    const input = bulkSaveGradesSchema.parse(body);

    const result = await bulkSaveGrades(auth, input, getClientIp(req));

    const res = apiSuccess(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
