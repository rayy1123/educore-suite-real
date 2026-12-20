import { NextRequest } from "next/server";
import { z } from "zod";
import { AppError, apiSuccess, handleApiError } from "@/lib/api-response";
import { supabaseAdmin } from "@/lib/db";
import { ModuleCode, type RoleCode } from "@/lib/enums";
import { assertCsrf } from "@/modules/auth/csrf";
import { recordAuditLog } from "@/modules/auth/audit.service";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { hashPassword, verifyPassword } from "@/modules/auth/password.service";
import { requireAuth } from "@/modules/auth/rbac.guard";

const updateProfileSchema = z
  .object({
    photoUrl: z
      .string()
      .trim()
      .refine(
        (val) =>
          val.startsWith("/api/v1/files/") ||
          val.startsWith("https://") ||
          val.startsWith("http://"),
        "URL foto tidak valid",
      )
      .nullable()
      .optional(),
    oldPassword: z.string().min(1, "Kata sandi lama wajib diisi").optional(),
    newPassword: z
      .string()
      .min(8, "Kata sandi baru minimal 8 karakter")
      .optional(),
    confirmPassword: z.string().optional(),
  })
  .refine(
    (data) => {
      if (data.newPassword !== undefined) {
        return data.oldPassword !== undefined && data.oldPassword.length > 0;
      }
      return true;
    },
    {
      message: "Kata sandi lama wajib diisi untuk mengubah kata sandi",
      path: ["oldPassword"],
    },
  )
  .refine(
    (data) => {
      if (data.newPassword !== undefined) {
        return data.newPassword === data.confirmPassword;
      }
      return true;
    },
    {
      message: "Konfirmasi kata sandi tidak cocok",
      path: ["confirmPassword"],
    },
  );

async function getProfileData(userId: string) {
  const { data: user, error: userErr } = await supabaseAdmin
    .from("User")
    .select(
      `
      id,
      username,
      email,
      roleCode,
      lastLoginAt,
      student:Student(
        id,
        nis,
        nisn,
        fullName,
        phone,
        photoUrl,
        entryYear,
        status,
        enrollments:ClassEnrollment(
          isActive,
          classRoom:ClassRoom(
            id,
            name,
            gradeLevel,
            major:Major(id, code, name)
          )
        )
      ),
      teacherStaff:TeacherStaff(
        id,
        nip,
        nuptk,
        fullName,
        staffType,
        phone,
        email,
        photoUrl
      )
    `,
    )
    .eq("id", userId)
    .is("deletedAt", null)
    .maybeSingle();

  if (userErr) throw userErr;
  if (!user) throw new AppError("NOT_FOUND", "Pengguna tidak ditemukan");

  const rawStudent = Array.isArray(user.student)
    ? (user.student[0] ?? null)
    : (user.student ?? null);
  const rawStaff = Array.isArray(user.teacherStaff)
    ? (user.teacherStaff[0] ?? null)
    : (user.teacherStaff ?? null);

  const activeEnrollment = rawStudent
    ? ((rawStudent.enrollments ?? []) as unknown as Array<{
        isActive: boolean;
        classRoom: {
          id: string;
          name: string;
          gradeLevel: number;
          major: { id: string; code: string; name: string } | null;
        } | null;
      }>).find((e) => e.isActive)
    : null;

  const fullName =
    rawStudent?.fullName ??
    rawStaff?.fullName ??
    (user.roleCode === "ADMIN" ? "Administrator" : user.username);

  const identifierLabel = rawStudent
    ? "NIS"
    : rawStaff?.nip
      ? "NIP"
      : rawStaff?.nuptk
        ? "NUPTK"
        : "Username";

  const identifierValue =
    rawStudent?.nis ?? rawStaff?.nip ?? rawStaff?.nuptk ?? user.username;

  return {
    id: user.id,
    username: user.username,
    email: user.email ?? rawStaff?.email ?? null,
    roleCode: user.roleCode as RoleCode,
    fullName,
    identifierLabel,
    identifierValue,
    nis: rawStudent?.nis ?? null,
    nisn: rawStudent?.nisn ?? null,
    nip: rawStaff?.nip ?? null,
    nuptk: rawStaff?.nuptk ?? null,
    staffType: rawStaff?.staffType ?? null,
    phone: rawStudent?.phone ?? rawStaff?.phone ?? null,
    photoUrl: rawStudent?.photoUrl ?? rawStaff?.photoUrl ?? null,
    className: activeEnrollment?.classRoom?.name ?? null,
    majorName: activeEnrollment?.classRoom?.major?.name ?? null,
    majorCode: activeEnrollment?.classRoom?.major?.code ?? null,
    entryYear: rawStudent?.entryYear ?? null,
    canUploadPhoto: Boolean(rawStudent || rawStaff),
  };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req);
    const data = await getProfileData(auth.userId);

    const res = apiSuccess(data);
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requireAuth(req);

    const body = await req.json().catch(() => null);
    const parsed = updateProfileSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Data profil tidak valid",
      );
    }

    const { photoUrl, oldPassword, newPassword } = parsed.data;
    let passwordChanged = false;

    if (photoUrl !== undefined) {
      const { data: studentRow } = await supabaseAdmin
        .from("Student")
        .select("id")
        .eq("userId", auth.userId)
        .is("deletedAt", null)
        .maybeSingle();

      if (studentRow) {
        const { error } = await supabaseAdmin
          .from("Student")
          .update({ photoUrl })
          .eq("id", studentRow.id);
        if (error) throw error;
      } else {
        const { data: staffRow } = await supabaseAdmin
          .from("TeacherStaff")
          .select("id")
          .eq("userId", auth.userId)
          .is("deletedAt", null)
          .maybeSingle();

        if (staffRow) {
          const { error } = await supabaseAdmin
            .from("TeacherStaff")
            .update({ photoUrl })
            .eq("id", staffRow.id);
          if (error) throw error;
        }
      }
    }

    if (newPassword && oldPassword) {
      const { data: userRow, error: userErr } = await supabaseAdmin
        .from("User")
        .select("id, passwordHash")
        .eq("id", auth.userId)
        .maybeSingle();

      if (userErr) throw userErr;
      if (!userRow) throw new AppError("NOT_FOUND", "Pengguna tidak ditemukan");

      const isValid = await verifyPassword(userRow.passwordHash, oldPassword);
      if (!isValid) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Kata sandi lama tidak sesuai",
        );
      }

      const newHash = await hashPassword(newPassword);
      const { error: updateErr } = await supabaseAdmin
        .from("User")
        .update({ passwordHash: newHash })
        .eq("id", auth.userId);
      if (updateErr) throw updateErr;

      passwordChanged = true;

      await recordAuditLog({
        actorUserId: auth.userId,
        actorRole: auth.roleCode,
        module: ModuleCode.SETTINGS,
        action: "CHANGE_PASSWORD",
        entityType: "User",
        entityId: auth.userId,
        oldValues: null,
        newValues: { passwordChanged: true },
        ipAddress:
          req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
          req.headers.get("x-real-ip") ??
          null,
      });
    }

    const profile = await getProfileData(auth.userId);
    const res = apiSuccess({
      profile,
      passwordChanged,
    });
    if (auth.refreshedToken && auth.refreshedTtlSeconds) {
      setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
    }
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
