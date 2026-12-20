import { NextRequest } from "next/server";
import { handleApiError } from "@/lib/api-response";
import { createPdfDownloadResponse } from "@/lib/pdf/response";
import { generateEjournalPdf } from "@/lib/pdf/module-pdfs";
import { ejournalListQuerySchema } from "@/lib/validators/ejournal";
import { enforceRateLimit, exportPdfRateLimiter } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "EJOURNAL", "READ");
    const limited = enforceRateLimit(exportPdfRateLimiter, `pdf-export:${auth.userId}`);
    if (limited) return limited;
    const rawParams = Object.fromEntries(req.nextUrl.searchParams.entries());
    const query = ejournalListQuerySchema.parse(rawParams);
    const { buffer, filename } = await generateEjournalPdf(auth, query);
    return createPdfDownloadResponse(buffer, filename, auth);
  } catch (error) {
    return handleApiError(error);
  }
}
