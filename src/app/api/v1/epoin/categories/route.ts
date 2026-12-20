import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  createPointCategorySchema,
  pointCategoryListQuerySchema,
} from "@/lib/validators/epoin";
import { createCategory, listCategories } from "@/modules/epoin/epoin.service";

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "EPOIN", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = pointCategoryListQuerySchema.parse(rawParams);

    const categories = await listCategories(query);

    const res = apiSuccess(categories);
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
    const auth = await requirePermission(req, "EPOIN", "CREATE");
    const body = await req.json();
    const input = createPointCategorySchema.parse(body);

    const category = await createCategory(auth, input, getClientIp(req));

    const res = apiCreated(category);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
