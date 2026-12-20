import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { createAcademicYearSchema } from "@/lib/validators/settings";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  createAcademicYear,
  listAcademicYears,
} from "@/modules/settings/settings.service";

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "SETTINGS", "READ");
    const years = await listAcademicYears();

    const res = apiSuccess(years);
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
    const auth = await requirePermission(req, "SETTINGS", "CREATE");
    const body = await req.json();
    const input = createAcademicYearSchema.parse(body);

    const created = await createAcademicYear(auth, input, getClientIp(req));

    const res = apiCreated(created);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
