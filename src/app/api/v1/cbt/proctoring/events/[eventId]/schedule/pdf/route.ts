import { NextRequest } from "next/server";
import { handleApiError } from "@/lib/api-response";
import { createPdfDownloadResponse } from "@/lib/pdf/response";
import { enforceRateLimit, exportPdfRateLimiter } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { generateProctoringSchedulePdf } from "@/modules/cbt/proctoring.service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ eventId: string }> },
) {
  try {
    const auth = await requirePermission(req, "CBT", "READ");
    const limited = enforceRateLimit(exportPdfRateLimiter, `pdf-export:${auth.userId}`);
    if (limited) return limited;
    const { eventId } = await context.params;
    const { buffer, filename } = await generateProctoringSchedulePdf(auth, eventId);
    return createPdfDownloadResponse(buffer, filename, auth);
  } catch (error) {
    return handleApiError(error);
  }
}
