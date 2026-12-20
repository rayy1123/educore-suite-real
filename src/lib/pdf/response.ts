import { NextResponse } from "next/server";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import { setSessionCookie } from "@/modules/auth/jwt.service";

export function createPdfDownloadResponse(
  buffer: Buffer,
  filename: string,
  auth?: Pick<AuthenticatedContext, "refreshedToken" | "refreshedTtlSeconds">,
): NextResponse {
  const safeFilename = filename.replace(/[^A-Za-z0-9._-]/g, "-");
  const res = new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${safeFilename}"`,
      "Content-Length": String(buffer.length),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });

  if (auth?.refreshedToken && auth?.refreshedTtlSeconds) {
    setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
  }
  return res;
}
