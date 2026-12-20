import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { mediaTokenRequestSchema } from "@/lib/validators/proctoring";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { issueRoomMediaToken } from "@/modules/cbt/proctoring-media.service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ roomId: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "CBT", "READ");
    const { roomId } = await context.params;
    const rawBody = await req.text();
    const parsedJson = rawBody.trim().length > 0 ? JSON.parse(rawBody) : {};
    const input = mediaTokenRequestSchema.parse(parsedJson);
    const data = await issueRoomMediaToken(
      auth,
      roomId,
      input,
      getClientIp(req),
    );

    const res = apiSuccess(data);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
