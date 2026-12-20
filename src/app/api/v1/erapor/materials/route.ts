import { NextRequest } from "next/server";
import { AppError, apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  listMonthlyMaterials,
  uploadMonthlyMaterial,
} from "@/modules/erapor/erapor-extras.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "ERAPOR", "READ");
    const sp = req.nextUrl.searchParams;
    const items = await listMonthlyMaterials(auth, {
      subjectId: sp.get("subjectId") ?? undefined,
      classRoomId: sp.get("classRoomId") ?? undefined,
      semesterId: sp.get("semesterId") ?? undefined,
    });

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
    const formData = await req.formData();

    const fileEntry = formData.get("file");
    const teachingAssignmentId = String(formData.get("teachingAssignmentId") ?? "").trim();
    const monthNumber = Number(formData.get("monthNumber"));
    const yearNumber = Number(formData.get("yearNumber"));
    const title = String(formData.get("title") ?? "").trim();
    const summaryNotes = String(formData.get("summaryNotes") ?? "").trim() || null;

    if (!fileEntry || !(fileEntry instanceof File)) {
      throw new AppError("VALIDATION_ERROR", "File Excel (.xlsx) wajib dipilih");
    }
    if (!teachingAssignmentId || !title || !Number.isInteger(monthNumber) || monthNumber < 1 || monthNumber > 12) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Penugasan mengajar, judul materi, dan bulan (1-12) wajib diisi lengkap",
      );
    }

    const buffer = Buffer.from(await fileEntry.arrayBuffer());
    const created = await uploadMonthlyMaterial(
      auth,
      {
        teachingAssignmentId,
        monthNumber,
        yearNumber: Number.isInteger(yearNumber) ? yearNumber : new Date().getFullYear(),
        title,
        summaryNotes,
        filename: fileEntry.name || "materi-bulanan.xlsx",
        buffer,
      },
      getClientIp(req),
    );

    const res = apiCreated(created);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
