import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  createJournalSchema,
  ejournalListQuerySchema,
} from "@/lib/validators/ejournal";
import { createJournal, listJournals } from "@/modules/ejournal/ejournal.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "EJOURNAL", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = ejournalListQuerySchema.parse(rawParams);

    const result = await listJournals(auth, query);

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
    const auth = await requirePermission(req, "EJOURNAL", "CREATE");
    const body = await req.json();
    const input = createJournalSchema.parse(body);

    const result = await createJournal(auth, input, getClientIp(req));

    const res = apiCreated(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
