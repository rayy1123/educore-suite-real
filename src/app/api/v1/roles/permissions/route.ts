import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { updateRolePermissionsMatrixSchema } from "@/lib/validators/users";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  getRolePermissionsMatrix,
  updateRolePermissionsMatrix,
} from "@/modules/users/user.service";

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "USERS_ROLES", "READ");
    const matrix = await getRolePermissionsMatrix();

    const res = apiSuccess(matrix);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "USERS_ROLES", "UPDATE");
    const body = await req.json();
    const input = updateRolePermissionsMatrixSchema.parse(body);

    const updated = await updateRolePermissionsMatrix(
      auth,
      input,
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
