import { NextRequest } from "next/server";
import { AppError, apiSuccess, handleApiError } from "@/lib/api-response";
import { supabaseAdmin } from "@/lib/db";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requireAuth } from "@/modules/auth/rbac.guard";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    const isAdminOrWakasek =
      auth.roleCode === "ADMIN" || auth.roleCode === "WAKIL_KEPALA_SEKOLAH";

    let isWaliKelas = false;
    if (auth.roleCode === "GURU" && auth.teacherId) {
      const { data: homeroom } = await supabaseAdmin
        .from("ClassRoom")
        .select("id")
        .eq("homeroomTeacherId", auth.teacherId)
        .limit(1)
        .maybeSingle();
      isWaliKelas = Boolean(homeroom);
    }

    if (!isAdminOrWakasek && !isWaliKelas) {
      throw new AppError(
        "FORBIDDEN",
        "Alert Keamanan AI hanya dapat dilihat oleh Admin EduCore-Suite, Wakil Kepala Sekolah, dan Wali Kelas.",
      );
    }

    const { data, error } = await supabaseAdmin
      .from("AiAuditLog")
      .select("id, userId, sessionId, actionType, result, metadata, createdAt")
      .eq("actionType", "SECURITY_ALERT")
      .order("createdAt", { ascending: false })
      .limit(15);

    if (error) throw error;

    const res = apiSuccess(data ?? []);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
