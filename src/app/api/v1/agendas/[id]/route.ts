import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { updateAgendaSchema } from "@/lib/validators/agendas";
import {
  deleteSchoolAgenda,
  updateSchoolAgenda,
} from "@/modules/agendas/agenda.service";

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
    const auth = await requireAuth(req);
    const { id } = await context.params;
    const body = await req.json();
    const input = updateAgendaSchema.parse(body);

    const updated = await updateSchoolAgenda(auth, id, input, getClientIp(req));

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
    const auth = await requireAuth(req);
    const { id } = await context.params;

    const deleted = await deleteSchoolAgenda(auth, id, getClientIp(req));

    const res = apiSuccess(deleted);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
