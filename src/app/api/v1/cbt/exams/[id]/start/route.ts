import { NextRequest } from "next/server";
import { AppError, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { startExamAttempt } from "@/modules/cbt/cbt.service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "CBT", "READ");
    const { id } = await context.params;

    // Prevent client-side examRoomId/roomId tampering via query or body
    const sp = req.nextUrl.searchParams;
    if (sp.has("roomId") || sp.has("examRoomId")) {
      throw new AppError(
        "FORBIDDEN",
        "Penempatan ruang ujian ditentukan otomatis oleh sistem dan tidak dapat diubah",
      );
    }
    const rawBody = await req.text();
    if (rawBody.trim().length > 0) {
      let parsedBody: unknown = null;
      try {
        parsedBody = JSON.parse(rawBody);
      } catch {
        throw new AppError("VALIDATION_ERROR", "Format payload tidak valid");
      }
      if (
        parsedBody &&
        typeof parsedBody === "object" &&
        ("roomId" in parsedBody || "examRoomId" in parsedBody)
      ) {
        throw new AppError(
          "FORBIDDEN",
          "Penempatan ruang ujian ditentukan otomatis oleh sistem dan tidak dapat diubah",
        );
      }
    }

    const result = await startExamAttempt(auth, id);

    const res = apiSuccess(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
