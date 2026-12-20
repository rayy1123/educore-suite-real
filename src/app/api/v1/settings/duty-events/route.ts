import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { dutyEventListQuerySchema, createDutyEventSchema } from "@/lib/validators/duty-events";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { createDutyEvent, listDutyEvents } from "@/modules/duty/duty.service";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    const query = dutyEventListQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams.entries()));
    const res = apiSuccess(await listDutyEvents(auth, query));
    if (auth.refreshedToken && auth.refreshedTtlSeconds) setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    return res;
  } catch (error) { return handleApiError(error); }
}

export async function POST(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);
    const input = createDutyEventSchema.parse(await req.json());
    const res = apiCreated(await createDutyEvent(auth, input));
    if (auth.refreshedToken && auth.refreshedTtlSeconds) setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    return res;
  } catch (error) { return handleApiError(error); }
}
