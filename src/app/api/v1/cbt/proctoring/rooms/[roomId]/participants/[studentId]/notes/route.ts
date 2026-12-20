import { NextRequest } from "next/server";
import { apiCreated, handleApiError } from "@/lib/api-response";
import { createProctorNoteSchema } from "@/lib/validators/proctoring";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { addParticipantProctorNote } from "@/modules/cbt/proctoring-monitoring.service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ roomId: string; studentId: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "CBT", "READ");
    const { roomId, studentId } = await context.params;
    const body = await req.json();
    const input = createProctorNoteSchema.parse(body);
    const data = await addParticipantProctorNote(
      auth,
      roomId,
      studentId,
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
