import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { enrollFaceProfileSchema } from "@/lib/validators/attendance";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import {
  enforceRateLimit,
  faceEnrollRateLimiter,
} from "@/modules/auth/rate-limit";
import { requireAuth } from "@/modules/auth/rbac.guard";
import {
  getStudentFaceProfile,
  upsertStudentFaceProfile,
} from "@/modules/attendance/face-enrollment.service";

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    const studentIdParam = req.nextUrl.searchParams.get("studentId");
    const result = await getStudentFaceProfile(auth, studentIdParam);

    const res = apiSuccess(result);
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
    const auth = await requireAuth(req);
    const limited = enforceRateLimit(
      faceEnrollRateLimiter,
      `face-enroll:${auth.userId}`,
    );
    if (limited) return limited;
    const body = await req.json();
    const input = enrollFaceProfileSchema.parse(body);
    const result = await upsertStudentFaceProfile(auth, input, getClientIp(req));

    const res = apiSuccess(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
