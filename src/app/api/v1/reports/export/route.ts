import { NextRequest } from "next/server";
import { apiCreated, handleApiError } from "@/lib/api-response";
import { createExportJobSchema } from "@/lib/validators/reports";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import {
  enforceRateLimit,
  exportPdfRateLimiter,
} from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { createExportJob } from "@/modules/reports/report.service";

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
    const auth = await requirePermission(req, "REPORTS", "EXPORT");
    const limited = enforceRateLimit(
      exportPdfRateLimiter,
      `report-export:${auth.userId}`,
    );
    if (limited) return limited;
    const body = await req.json();
    const input = createExportJobSchema.parse(body);

    const job = await createExportJob(auth, input, getClientIp(req));

    const res = apiCreated(job);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
