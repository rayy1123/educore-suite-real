import { NextRequest } from "next/server";
import { AppError, apiCreated, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { uploadSignatureOrStamp } from "@/modules/erapor/erapor-extras.service";

export async function POST(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);
    const formData = await req.formData();

    const kind = String(formData.get("kind") ?? "").trim() as
      | "WALAS_TEACHER"
      | "PRINCIPAL"
      | "SCHOOL_STAMP";
    const teacherId = String(formData.get("teacherId") ?? "").trim() || null;
    const fileEntry = formData.get("file");

    if (
      kind !== "WALAS_TEACHER" &&
      kind !== "PRINCIPAL" &&
      kind !== "SCHOOL_STAMP"
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "kind harus WALAS_TEACHER, PRINCIPAL, atau SCHOOL_STAMP",
      );
    }

    if (!fileEntry || !(fileEntry instanceof File)) {
      throw new AppError("VALIDATION_ERROR", "File gambar PNG/JPEG wajib dipilih");
    }

    const buffer = Buffer.from(await fileEntry.arrayBuffer());
    const result = await uploadSignatureOrStamp(
      auth,
      {
        kind,
        teacherId,
        filename: fileEntry.name || `${kind.toLowerCase()}.png`,
        buffer,
      },
      getClientIp(req),
    );

    const res = apiCreated(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
