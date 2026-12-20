import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { updateDutyEventSchema } from "@/lib/validators/duty-events";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { updateDutyEvent } from "@/modules/duty/duty.service";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { z } from "zod";

export async function PATCH(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);
    const { id } = await context.params;
    z.string().uuid().parse(id);
    const res = apiSuccess(await updateDutyEvent(auth, id, updateDutyEventSchema.parse(await req.json())));
    if (auth.refreshedToken && auth.refreshedTtlSeconds) setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    return res;
  } catch (error) { return handleApiError(error); }
}
