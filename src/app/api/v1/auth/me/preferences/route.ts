import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/lib/api-response";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { requireAuth } from "@/modules/auth/rbac.guard";
import { getClientIp } from "@/modules/auth/rate-limit";
import { updatePreferences } from "@/modules/auth/session.service";

const preferencesSchema = z
  .object({
    themePreference: z
      .object({
        mode: z.enum(["light", "dark"]),
        accent: z.enum(["indigo", "emerald", "sky", "amber", "rose"]),
      })
      .strict()
      .optional(),
    currentPassword: z.string().min(1).max(200).optional(),
    newPassword: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(200)
      .optional(),
  })
  .strict()
  .refine((val) => Boolean(val.themePreference || val.newPassword), {
    message: "At least one preference or password update is required",
  })
  .refine((val) => !val.newPassword || Boolean(val.currentPassword), {
    message: "Current password is required to set a new password",
    path: ["currentPassword"],
  });

export async function PATCH(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);
    const body = await req.json().catch(() => null);
    const parsed = preferencesSchema.parse(body);

    const result = await updatePreferences(
      auth.userId,
      auth.roleCode,
      parsed,
      getClientIp(req),
      auth.sessionId,
    );

    const res = apiSuccess(result);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
