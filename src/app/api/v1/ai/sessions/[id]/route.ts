import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  cancelOrDeleteAiSession,
  getAiSessionDetail,
  setAiSessionHiddenForUser,
} from "@/modules/ai/session.service";

const toggleHideSessionSchema = z.object({
  hiddenFromUser: z.boolean(),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requirePermission(req, "EDUCORE_AI", "READ");
    const { id } = await context.params;

    const detail = await getAiSessionDetail(auth, id);

    const res = apiSuccess(detail);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "EDUCORE_AI", "CREATE");
    const { id } = await context.params;
    const body = toggleHideSessionSchema.parse(await req.json());

    const updated = await setAiSessionHiddenForUser(
      auth,
      id,
      body.hiddenFromUser,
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

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "EDUCORE_AI", "CREATE");
    const { id } = await context.params;

    const cancelled = await cancelOrDeleteAiSession(auth, id);

    const res = apiSuccess(cancelled);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
