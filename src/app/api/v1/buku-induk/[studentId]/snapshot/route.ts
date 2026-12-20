import { NextRequest } from "next/server";
import { apiCreated, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { generateArchiveSnapshotSchema } from "@/lib/validators/buku-induk";
import { generateArchiveSnapshot } from "@/modules/buku-induk/buku-induk.service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ studentId: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "BUKU_INDUK", "CREATE");
    const { studentId } = await context.params;
    const rawBody = await req.text();
    const parsedBody = rawBody ? JSON.parse(rawBody) : {};
    const input = generateArchiveSnapshotSchema.parse(parsedBody);

    const result = await generateArchiveSnapshot(
      auth,
      studentId,
      input,
      getClientIp(req),
    );

    const res = apiCreated(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
