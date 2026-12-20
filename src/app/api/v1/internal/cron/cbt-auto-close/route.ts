import crypto from "crypto";
import { NextRequest } from "next/server";
import { AppError, apiSuccess, handleApiError } from "@/lib/api-response";
import { getEnv } from "@/lib/env";
import { autoCloseExpiredAttempts } from "@/modules/cbt/cbt.service";

function extractCronSecret(req: NextRequest): string | null {
  const headerSecret = req.headers.get("x-cron-secret");
  if (headerSecret) return headerSecret.trim();

  const authHeader = req.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  return null;
}

function constantTimeEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export async function POST(req: NextRequest) {
  try {
    const provided = extractCronSecret(req);
    const expected = getEnv().CRON_SECRET;

    if (!provided || !constantTimeEqual(provided, expected)) {
      throw new AppError("UNAUTHORIZED", "Invalid or missing CRON_SECRET");
    }

    const result = await autoCloseExpiredAttempts();
    return apiSuccess(result);
  } catch (error) {
    return handleApiError(error);
  }
}
