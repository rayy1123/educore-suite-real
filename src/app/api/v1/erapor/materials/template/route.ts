import { NextRequest } from "next/server";
import { handleApiError } from "@/lib/api-response";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requirePermission } from "@/modules/auth/rbac.guard";
import { generateMonthlyMaterialTemplateXlsx } from "@/modules/erapor/erapor-extras.service";

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePermission(req, "ERAPOR", "READ");
    const { buffer, filename } = await generateMonthlyMaterialTemplateXlsx();

    const res = new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res as never, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
