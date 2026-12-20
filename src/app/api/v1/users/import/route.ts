import { NextRequest, NextResponse } from "next/server";
import { AppError, apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import {
  bulkImportRateLimiter,
  enforceRateLimit,
} from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  generateBulkAccountsTemplateXlsx,
  importBulkUsersFromFile,
} from "@/modules/users/user-import.service";

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "USERS_ROLES", "READ");
    const buffer = await generateBulkAccountsTemplateXlsx();

    const res = new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition":
          'attachment; filename="template-bulk-akun-educore-nusantara.xlsx"',
        "Content-Length": String(buffer.length),
        "Cache-Control": "no-store",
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
    const auth = await requirePermission(req, "USERS_ROLES", "CREATE");
    const limited = enforceRateLimit(
      bulkImportRateLimiter,
      `users-import:${auth.userId}`,
    );
    if (limited) return limited;

    const { searchParams } = new URL(req.url);
    const dryRun = searchParams.get("dryRun") !== "false";

    const formData = await req.formData();
    const fileEntry = formData.get("file");
    if (!fileEntry || !(fileEntry instanceof File)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "File Excel (.xlsx) wajib dipilih atau di-drop terlebih dahulu",
      );
    }

    const buffer = Buffer.from(await fileEntry.arrayBuffer());
    const result = await importBulkUsersFromFile(
      auth,
      {
        buffer,
        filename: fileEntry.name || "bulk-akun.xlsx",
        mimeType: fileEntry.type,
        dryRun,
      },
      getClientIp(req),
    );

    const res = dryRun ? apiSuccess(result) : apiCreated(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
