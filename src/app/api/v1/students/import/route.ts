import { NextRequest } from "next/server";
import { AppError, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import {
  bulkImportRateLimiter,
  enforceRateLimit,
} from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { importStudents } from "@/modules/students/student.service";

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

export async function POST(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "STUDENTS", "CREATE");
    const limited = enforceRateLimit(
      bulkImportRateLimiter,
      `students-import:${auth.userId}`,
    );
    if (limited) return limited;

    const dryRunParam = req.nextUrl.searchParams.get("dryRun");
    const dryRun = dryRunParam === "true";

    const formData = await req.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "File CSV atau XLSX wajib diunggah pada field 'file'",
        [{ field: "file", message: "File tidak ditemukan" }],
      );
    }

    const result = await importStudents(auth, file, dryRun, getClientIp(req));

    const res = apiSuccess(result, undefined, dryRun ? 200 : 201);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
