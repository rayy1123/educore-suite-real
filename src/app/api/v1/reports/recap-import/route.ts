import { NextRequest, NextResponse } from "next/server";
import { AppError, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import {
  bulkImportRateLimiter,
  enforceRateLimit,
} from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  getRecapTemplateCsv,
  importRecapData,
  type RecapTemplateKey,
} from "@/modules/reports/recap-import.service";

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

function assertAdminOrTu(roleCode: string) {
  if (roleCode !== "ADMIN" && roleCode !== "STAF_TU") {
    throw new AppError(
      "FORBIDDEN",
      "Hanya ADMIN atau STAF_TU yang dapat mengakses fitur rekap import",
    );
  }
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "REPORTS", "READ");
    assertAdminOrTu(auth.roleCode);

    const templateParam = (
      req.nextUrl.searchParams.get("template") ?? "students"
    ).toLowerCase();

    if (
      templateParam !== "students" &&
      templateParam !== "attendance" &&
      templateParam !== "epoin"
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Parameter template harus students, attendance, atau epoin",
      );
    }

    const { filename, content } = getRecapTemplateCsv(
      templateParam as RecapTemplateKey,
    );

    const res = new NextResponse(content, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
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
    const auth = await requirePermission(req, "REPORTS", "EXPORT");
    assertAdminOrTu(auth.roleCode);
    const limited = enforceRateLimit(
      bulkImportRateLimiter,
      `recap-import:${auth.userId}`,
    );
    if (limited) return limited;

    const dryRunParam = req.nextUrl.searchParams.get("dryRun");
    const dryRun = dryRunParam !== "false";

    const formData = await req.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "File CSV atau XLSX wajib diunggah pada field 'file'",
        [{ field: "file", message: "File tidak ditemukan" }],
      );
    }

    const result = await importRecapData(auth, file, dryRun, getClientIp(req));

    const res = apiSuccess(result, undefined, dryRun ? 200 : 201);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
