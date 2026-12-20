import { NextRequest } from "next/server";
import { apiCreated, handleApiError } from "@/lib/api-response";
import { createExamRoomSchema } from "@/lib/validators/proctoring";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { createProctoringRoom } from "@/modules/cbt/proctoring.service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ eventId: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "CBT", "READ");
    const { eventId } = await context.params;
    const body = await req.json();
    const input = createExamRoomSchema.parse(body);
    const data = await createProctoringRoom(auth, eventId, input, getClientIp(req));

    const res = apiCreated(data);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
