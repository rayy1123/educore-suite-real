import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import {
  createUserSchema,
  userListQuerySchema,
} from "@/lib/validators/users";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { createUser, listUsers } from "@/modules/users/user.service";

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
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = userListQuerySchema.parse(rawParams);

    const result = await listUsers(query);

    const res = apiSuccess(result.items, result.meta);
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
    const auth = await requirePermission(req, "USERS_ROLES", "CREATE");
    const body = await req.json();
    const input = createUserSchema.parse(body);

    const created = await createUser(auth, input, getClientIp(req));

    const res = apiCreated(created);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
