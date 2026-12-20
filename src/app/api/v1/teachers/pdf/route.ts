import { NextRequest } from "next/server";
import { handleApiError } from "@/lib/api-response";
import { createPdfDownloadResponse } from "@/lib/pdf/response";
import { generateTeachersPdf } from "@/lib/pdf/module-pdfs";
import { teacherListQuerySchema } from "@/lib/validators/teacher";
import { enforceRateLimit, exportPdfRateLimiter } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "TEACHERS", "READ");
    const limited = enforceRateLimit(exportPdfRateLimiter, `pdf-export:${auth.userId}`);
    if (limited) return limited;
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = teacherListQuerySchema.parse(rawParams);
    const { buffer, filename } = await generateTeachersPdf(auth, query);
    return createPdfDownloadResponse(buffer, filename, auth);
  } catch (error) {
    return handleApiError(error);
  }
}
