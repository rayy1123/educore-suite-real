import { NextRequest } from "next/server";
import { apiCreated, handleApiError } from "@/lib/api-response";
import { proctoringMediaEventSchema } from "@/lib/validators/proctoring";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { recordProctoringMediaEvent } from "@/modules/cbt/proctoring-media.service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ roomId: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "CBT", "READ");
    const { roomId } = await context.params;
    const body = await req.json();
    const input = proctoringMediaEventSchema.parse(body);
    const data = await recordProctoringMediaEvent(
      auth,
      roomId,
      input,
      getClientIp(req),
    );

    const res = apiCreated(data);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
