import { NextRequest } from "next/server";
import { apiCreated, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { createQuestionSchema } from "@/lib/validators/cbt";
import { addQuestion } from "@/modules/cbt/cbt.service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "CBT", "CREATE");
    const { id } = await context.params;
    const body = await req.json();
    const input = createQuestionSchema.parse(body);

    const result = await addQuestion(auth, id, input);

    const res = apiCreated(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
