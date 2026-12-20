import { NextRequest } from "next/server";
import { z } from "zod";
import {
  AppError,
  apiCreated,
  apiSuccess,
  handleApiError,
} from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  aiSessionListQuerySchema,
  createAiSessionSchema,
} from "@/lib/validators/ai";
import {
  createAiSession,
  listAiSessions,
  setManyAiSessionsHiddenForUser,
} from "@/modules/ai/session.service";

const bulkHideSessionsSchema = z.object({
  sessionIds: z.array(z.string().uuid()).min(1).max(100),
  hiddenFromUser: z.boolean(),
});

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "EDUCORE_AI", "READ");
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = aiSessionListQuerySchema.parse(rawParams);

    const result = await listAiSessions(auth, query);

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
    const auth = await requirePermission(req, "EDUCORE_AI", "CREATE");

    const rawText = await req.text();
    let parsedBody: unknown = {};
    if (rawText.trim().length > 0) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        throw new AppError("VALIDATION_ERROR", "Format JSON tidak valid");
      }
    }

    const input = createAiSessionSchema.parse(parsedBody);
    const session = await createAiSession(auth, input.title);

    const res = apiCreated(session);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "EDUCORE_AI", "CREATE");
    const body = bulkHideSessionsSchema.parse(await req.json());
    const result = await setManyAiSessionsHiddenForUser(
      auth,
      body.sessionIds,
      body.hiddenFromUser,
    );

    const res = apiSuccess(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
