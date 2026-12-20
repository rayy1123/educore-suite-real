import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { getStudentGradesQuerySchema } from "@/lib/validators/erapor";
import { getStudentGradesForClass } from "@/modules/erapor/erapor.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "ERAPOR", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = getStudentGradesQuerySchema.parse(rawParams);

    const result = await getStudentGradesForClass(auth, query);

    const res = apiSuccess(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
