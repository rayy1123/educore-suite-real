import { NextRequest } from "next/server";
import { z } from "zod";
import { apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { AppError } from "@/lib/api-response";
import { supabaseAdmin } from "@/lib/db";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requireAuth, requirePermission } from "@/modules/auth/rbac.guard";
import { assignTeachingSchema } from "@/lib/validators/teacher";
import { assignTeaching } from "@/modules/teachers/teacher.service";

const idParamSchema = z.object({
  id: z.string().trim().min(1, "ID guru/staf wajib diisi"),
});

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireAuth(req);
    const { id } = idParamSchema.parse(await context.params);

    const isLeader =
      auth.roleCode === "ADMIN" ||
      auth.roleCode === "WAKIL_KEPALA_SEKOLAH" ||
      auth.roleCode === "STAF_TU";

    if (id === "all") {
      if (!isLeader) {
        throw new AppError(
          "FORBIDDEN",
          "Anda tidak memiliki izin melihat seluruh penugasan mengajar",
        );
      }
    } else if (!isLeader && auth.teacherId !== id) {
      throw new AppError(
        "FORBIDDEN",
        "Anda hanya dapat melihat penugasan mengajar milik Anda sendiri",
      );
    }

    let q = supabaseAdmin
      .from("TeachingAssignment")
      .select(
        "id, teacherId, subject:Subject(id, code, name), classRoom:ClassRoom(id, name, gradeLevel), semester:Semester(id, number, name, isActive)",
      );

    if (id !== "all") {
      q = q.eq("teacherId", id);
    }

    const { data, error } = await q.order("createdAt", { ascending: false });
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

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "TEACHERS", "UPDATE");
    const { id } = idParamSchema.parse(await context.params);
    const body = await req.json();
    const input = assignTeachingSchema.parse(body);

    const result = await assignTeaching(auth, id, input, getClientIp(req));

    const res = apiCreated(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
