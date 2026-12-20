import { NextRequest } from "next/server";
import { AppError, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  listTeacherSubjectNotes,
  upsertSubjectNotesSchema,
  upsertTeacherSubjectNotes,
} from "@/modules/erapor/erapor-extras.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "ERAPOR", "READ");
    const subjectId = req.nextUrl.searchParams.get("subjectId")?.trim();
    const semesterId = req.nextUrl.searchParams.get("semesterId")?.trim();
    if (!subjectId || !semesterId) {
      throw new AppError("VALIDATION_ERROR", "subjectId dan semesterId wajib diisi");
    }

    const items = await listTeacherSubjectNotes(auth, subjectId, semesterId);
    const res = apiSuccess(items);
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
    const auth = await requirePermission(req, "ERAPOR", "CREATE");
    const body = await req.json();
    const input = upsertSubjectNotesSchema.parse(body);

    const saved = await upsertTeacherSubjectNotes(auth, input, getClientIp(req));
    const res = apiSuccess(saved);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
