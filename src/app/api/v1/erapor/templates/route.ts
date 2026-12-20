import { NextRequest } from "next/server";
import { AppError, apiCreated, apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { getClientIp } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";
import {
  listEraporTemplates,
  uploadEraporTemplate,
} from "@/modules/erapor/erapor-extras.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "ERAPOR", "READ");
    const items = await listEraporTemplates();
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
    const auth = await requirePermission(req, "ERAPOR", "READ");
    const formData = await req.formData();

    const fileEntry = formData.get("file");
    const name = String(formData.get("name") ?? "").trim();
    const headerTitle = String(formData.get("headerTitle") ?? "").trim() || null;
    const footerNote = String(formData.get("footerNote") ?? "").trim() || null;
    const academicYearId = String(formData.get("academicYearId") ?? "").trim() || null;
    const isActive = formData.get("isActive") !== "false";

    if (!fileEntry || !(fileEntry instanceof File) || !name) {
      throw new AppError("VALIDATION_ERROR", "Nama template dan file template wajib disertakan");
    }

    const buffer = Buffer.from(await fileEntry.arrayBuffer());
    const created = await uploadEraporTemplate(
      auth,
      {
        name,
        academicYearId,
        headerTitle,
        footerNote,
        isActive,
        filename: fileEntry.name || "template-erapor.xlsx",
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
