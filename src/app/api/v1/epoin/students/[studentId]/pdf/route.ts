import { NextRequest, NextResponse } from "next/server";
import { handleApiError } from "@/lib/api-response";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { getStudentEpoinPdfBuffer } from "@/modules/epoin/epoin.service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ studentId: string }> },
) {
  try {
    const auth = await requirePermission(req, "EPOIN", "READ");
    const { studentId } = await context.params;

    const { buffer, filename } = await getStudentEpoinPdfBuffer(
      auth,
      studentId,
      getClientIp(req),
    );

    const res = new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(buffer.length),
        "X-Content-Type-Options": "nosniff",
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
