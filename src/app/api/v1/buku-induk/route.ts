import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { listArchivesQuerySchema } from "@/lib/validators/buku-induk";
import { listArchives } from "@/modules/buku-induk/buku-induk.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "BUKU_INDUK", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = listArchivesQuerySchema.parse(rawParams);

    const result = await listArchives(auth, query);

    const res = apiSuccess(result.items, result.meta);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
