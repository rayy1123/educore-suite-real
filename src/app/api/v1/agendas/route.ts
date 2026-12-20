import { NextRequest } from "next/server";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import {
  agendaMutationRateLimiter,
  enforceRateLimit,
} from "@/modules/auth/rate-limit";
import { requireAuth } from "@/modules/auth/rbac.guard";
import {
  agendaListQuerySchema,
  createAgendaSchema,
} from "@/lib/validators/agendas";
import {
  createSchoolAgenda,
  listSchoolAgendas,
} from "@/modules/agendas/agenda.service";

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = agendaListQuerySchema.parse(rawParams);

    const agendas = await listSchoolAgendas(auth, query);

    const res = apiSuccess(agendas);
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
    const auth = await requireAuth(req);
    const limited = enforceRateLimit(
      agendaMutationRateLimiter,
      `agenda:${auth.userId}`,
    );
    if (limited) return limited;
    const body = await req.json();
    const input = createAgendaSchema.parse(body);

    const created = await createSchoolAgenda(auth, input, getClientIp(req));

    const res = apiCreated(created);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
