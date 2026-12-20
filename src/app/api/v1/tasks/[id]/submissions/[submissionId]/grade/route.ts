import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { gradeStudentSubmissionSchema } from "@/lib/validators/tasks";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { gradeStudentSubmission } from "@/modules/tasks/task.service";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string; submissionId: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);
    const { id, submissionId } = await context.params;
    const body = await req.json();
    const input = gradeStudentSubmissionSchema.parse(body);

    const graded = await gradeStudentSubmission(
      auth,
      id,
      submissionId,
      input,
      getClientIp(req),
    );
    const res = apiSuccess(graded);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
