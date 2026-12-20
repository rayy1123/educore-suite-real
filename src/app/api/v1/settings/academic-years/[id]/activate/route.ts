import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { activateAcademicYearSchema } from "@/lib/validators/settings";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { activateAcademicYear } from "@/modules/settings/settings.service";

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "SETTINGS", "UPDATE");
    const { id } = await context.params;
    const body = await req.json().catch(() => ({}));
    const input = activateAcademicYearSchema.parse(body);

    const updated = await activateAcademicYear(
      auth,
      id,
      input.semesterId,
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
