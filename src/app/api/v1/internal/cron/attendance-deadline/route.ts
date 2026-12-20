import crypto from "crypto";
import { NextRequest } from "next/server";
import { AppError, apiSuccess, handleApiError } from "@/lib/api-response";
import { getEnv } from "@/lib/env";
import { checkAndNotifyAttendanceDeadline } from "@/modules/attendance/permit.service";
import { assertCsrf } from "@/modules/auth/csrf";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { getActiveDutyAssignment } from "@/modules/duty/duty.service";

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

    let forceNotify = false;
    if (!provided || !constantTimeEqual(provided, expected)) {
      // Allow authorized staff (ADMIN, WAKIL_KEPALA_SEKOLAH, or active GURU_PIKET) to trigger manually
      assertCsrf(req);
      const auth = await requireAuth(req);
      const isLeader =
        auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH";
      const isPiket =
        auth.roleCode === "GURU" && Boolean(await getActiveDutyAssignment(auth));
      if (!isLeader && !isPiket) {
        throw new AppError(
          "FORBIDDEN",
          "Hanya Cron, Admin, Wakil Kepala Sekolah, atau Guru Piket aktif yang dapat mengirim notifikasi batas absen.",
        );
      }
      forceNotify = true;
    }

    const raw = await req.text();
    let parsed: { targetDate?: string; forceNotify?: boolean } = {};
    if (raw.trim()) {
      parsed = JSON.parse(raw);
    }

    const result = await checkAndNotifyAttendanceDeadline({
      targetDate: parsed.targetDate,
      forceNotify: parsed.forceNotify ?? forceNotify,
    });
    return apiSuccess(result);
  } catch (error) {
    return handleApiError(error);
  }
}
