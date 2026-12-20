import crypto from "crypto";
import {
  getActiveAcademicContextCached,
  getRolePermissionsByRoleCached,
} from "@/lib/cache/school-metadata-cache";
import type { ModuleCode, RoleCode } from "@/lib/enums";
import { supabaseAdmin } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import { hashPassword, verifyPassword } from "@/modules/auth/password.service";
import {
  getSessionTtlSeconds,
  hashSessionToken,
  signSessionJwt,
} from "@/modules/auth/jwt.service";
import { recordAuditLog } from "@/modules/auth/audit.service";
import { getActiveDutyAssignment } from "@/modules/duty/duty.service";

export interface LoginInput {
  roleCode: RoleCode;
  identifier: string;
  password: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface ThemePreferenceInput {
  mode: "light" | "dark";
  accent: "indigo" | "emerald" | "sky" | "amber" | "rose";
}

export interface UpdatePreferencesInput {
  themePreference?: ThemePreferenceInput;
  currentPassword?: string;
  newPassword?: string;
}

interface LoginUserRecord {
  id: string;
  username: string;
  passwordHash: string;
  roleCode: RoleCode;
  isActive: boolean;
  themePreference: unknown;
  student: { id: string; fullName: string; nis: string } | null;
  teacherStaff: {
    id: string;
    fullName: string;
    nip: string | null;
    nuptk: string | null;
  } | null;
}

async function findUserForLogin(
  roleCode: RoleCode,
  identifier: string,
): Promise<LoginUserRecord | null> {
  const { data: byUsername, error: userErr } = await supabaseAdmin
    .from("User")
    .select(
      "id, username, passwordHash, roleCode, isActive, themePreference, student:Student(id, fullName, nis), teacherStaff:TeacherStaff(id, fullName, nip, nuptk)",
    )
    .eq("roleCode", roleCode)
    .is("deletedAt", null)
    .eq("username", identifier)
    .limit(1)
    .maybeSingle();

  if (userErr) throw userErr;

  if (byUsername) {
    const studentRel = Array.isArray(byUsername.student)
      ? (byUsername.student[0] ?? null)
      : (byUsername.student ?? null);
    const teacherRel = Array.isArray(byUsername.teacherStaff)
      ? (byUsername.teacherStaff[0] ?? null)
      : (byUsername.teacherStaff ?? null);

    return {
      id: byUsername.id,
      username: byUsername.username,
      passwordHash: byUsername.passwordHash,
      roleCode: byUsername.roleCode as RoleCode,
      isActive: byUsername.isActive,
      themePreference: byUsername.themePreference,
      student: studentRel,
      teacherStaff: teacherRel,
    };
  }

  if (roleCode === "SISWA") {
    const { data: studentRow, error: stuErr } = await supabaseAdmin
      .from("Student")
      .select(
        "id, fullName, nis, user:User!inner(id, username, passwordHash, roleCode, isActive, themePreference, deletedAt)",
      )
      .eq("nis", identifier)
      .is("deletedAt", null)
      .eq("user.roleCode", "SISWA")
      .is("user.deletedAt", null)
      .limit(1)
      .maybeSingle();

    if (stuErr) throw stuErr;
    if (studentRow?.user) {
      const u = studentRow.user as unknown as Omit<
        LoginUserRecord,
        "student" | "teacherStaff"
      >;
      return {
        id: u.id,
        username: u.username,
        passwordHash: u.passwordHash,
        roleCode: u.roleCode,
        isActive: u.isActive,
        themePreference: u.themePreference,
        student: {
          id: studentRow.id,
          fullName: studentRow.fullName,
          nis: studentRow.nis,
        },
        teacherStaff: null,
      };
    }
    return null;
  }

  if (roleCode === "ADMIN") {
    return null;
  }

  const { data: teacherRow, error: teaErr } = await supabaseAdmin
    .from("TeacherStaff")
    .select(
      "id, fullName, nip, nuptk, user:User!inner(id, username, passwordHash, roleCode, isActive, themePreference, deletedAt)",
    )
    .is("deletedAt", null)
    .or(`nip.eq.${identifier},nuptk.eq.${identifier}`)
    .eq("user.roleCode", roleCode)
    .is("user.deletedAt", null)
    .limit(1)
    .maybeSingle();

  if (teaErr) throw teaErr;
  if (teacherRow?.user) {
    const u = teacherRow.user as unknown as Omit<
      LoginUserRecord,
      "student" | "teacherStaff"
    >;
    return {
      id: u.id,
      username: u.username,
      passwordHash: u.passwordHash,
      roleCode: u.roleCode,
      isActive: u.isActive,
      themePreference: u.themePreference,
      student: null,
      teacherStaff: {
        id: teacherRow.id,
        fullName: teacherRow.fullName,
        nip: teacherRow.nip,
        nuptk: teacherRow.nuptk,
      },
    };
  }

  return null;
}

export async function loginWithRole(input: LoginInput) {
  const identifier = input.identifier.trim();
  const user = await findUserForLogin(input.roleCode, identifier);

  const passwordValid =
    user && user.isActive
      ? await verifyPassword(user.passwordHash, input.password)
      : false;

  if (!user || !user.isActive || !passwordValid) {
    await recordAuditLog({
      actorUserId: user?.id ?? null,
      actorRole: input.roleCode,
      module: "USERS_ROLES",
      action: "LOGIN_FAILED",
      entityType: "Session",
      entityId: identifier,
      newValues: { roleCode: input.roleCode, identifier },
      ipAddress: input.ipAddress,
    });
    throw new AppError("UNAUTHORIZED", "Identitas, kata sandi, atau peran tidak sesuai");
  }

  const jti = crypto.randomUUID();
  const ttlSeconds = getSessionTtlSeconds(user.roleCode);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
  const tokenHash = hashSessionToken(jti);

  const { data: session, error: sessErr } = await supabaseAdmin
    .from("Session")
    .insert({
      userId: user.id,
      tokenHash,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      expiresAt: expiresAt.toISOString(),
    })
    .select()
    .single();

  if (sessErr || !session) {
    throw sessErr ?? new Error("Failed to create session");
  }

  const { error: updateErr } = await supabaseAdmin
    .from("User")
    .update({ lastLoginAt: new Date().toISOString() })
    .eq("id", user.id);

  if (updateErr) throw updateErr;

  const token = await signSessionJwt(
    {
      sid: session.id,
      jti,
      sub: user.id,
      roleCode: user.roleCode,
    },
    ttlSeconds,
  );

  await recordAuditLog({
    actorUserId: user.id,
    actorRole: user.roleCode,
    module: "USERS_ROLES",
    action: "LOGIN_SUCCESS",
    entityType: "Session",
    entityId: session.id,
    ipAddress: input.ipAddress,
  });

  return {
    token,
    ttlSeconds,
    sessionId: session.id,
    user: {
      id: user.id,
      username: user.username,
      roleCode: user.roleCode,
      displayName:
        user.student?.fullName ?? user.teacherStaff?.fullName ?? user.username,
      themePreference: user.themePreference,
    },
  };
}

export async function logoutSession(
  sessionId: string,
  actorUserId: string,
  actorRole: RoleCode,
  ipAddress?: string | null,
) {
  const { error } = await supabaseAdmin
    .from("Session")
    .update({ revokedAt: new Date().toISOString() })
    .eq("id", sessionId)
    .is("revokedAt", null);

  if (error) throw error;

  await recordAuditLog({
    actorUserId,
    actorRole,
    module: "USERS_ROLES",
    action: "LOGOUT",
    entityType: "Session",
    entityId: sessionId,
    ipAddress,
  });
}

export async function getCurrentSessionUser(userId: string) {
  const { data: user, error: userErr } = await supabaseAdmin
    .from("User")
    .select(
      `
      id,
      username,
      email,
      roleCode,
      isActive,
      themePreference,
      lastLoginAt,
      student:Student(
        id,
        nis,
        nisn,
        fullName,
        status,
        enrollments:ClassEnrollment(
          isActive,
          classRoom:ClassRoom(id, name, gradeLevel)
        )
      ),
      teacherStaff:TeacherStaff(
        id,
        nip,
        nuptk,
        fullName,
        staffType,
        signatureUrl
      )
    `,
    )
    .eq("id", userId)
    .maybeSingle();

  if (userErr) throw userErr;

  if (!user || !user.isActive) {
    throw new AppError("UNAUTHORIZED", "User account is inactive or missing");
  }

  const [cachedPermissions, academicCtx] = await Promise.all([
    getRolePermissionsByRoleCached(user.roleCode as RoleCode),
    getActiveAcademicContextCached(),
  ]);

  const permissions = [...cachedPermissions];

  const allowedModules: ModuleCode[] = Array.from(
    new Set(
      permissions.filter((p) => p.action === "READ").map((p) => p.module),
    ),
  );

  const rawStudent = Array.isArray(user.student)
    ? (user.student[0] ?? null)
    : (user.student ?? null);
  const student = rawStudent
    ? {
        id: rawStudent.id,
        nis: rawStudent.nis,
        nisn: rawStudent.nisn,
        fullName: rawStudent.fullName,
        status: rawStudent.status,
        enrollments: ((rawStudent.enrollments ?? []) as unknown as Array<{
          isActive: boolean;
          classRoom: { id: string; name: string; gradeLevel: number };
        }>)
          .filter((e) => e.isActive)
          .slice(0, 1)
          .map((e) => ({ classRoom: e.classRoom })),
      }
    : null;

  const teacherStaff = Array.isArray(user.teacherStaff)
    ? (user.teacherStaff[0] ?? null)
    : (user.teacherStaff ?? null);

  let classOfficer: {
    id: string;
    classRoomId: string;
    classRoomName: string | null;
    positionCode: string;
    positionTitle: string;
  } | null = null;
  if (user.roleCode === "SISWA" && student?.id) {
    const { data: offRow, error: offErr } = await supabaseAdmin
      .from("ClassOfficer")
      .select("id, classRoomId, positionCode, positionTitle, classRoom:ClassRoom(name)")
      .eq("studentId", student.id)
      .eq("isActive", true)
      .limit(1)
      .maybeSingle();
    if (!offErr && offRow) {
      const clsRel = Array.isArray(offRow.classRoom)
        ? (offRow.classRoom[0] ?? null)
        : (offRow.classRoom ?? null);
      classOfficer = {
        id: offRow.id,
        classRoomId: offRow.classRoomId,
        classRoomName: clsRel?.name ?? null,
        positionCode: offRow.positionCode,
        positionTitle: offRow.positionTitle,
      };
    }
  }

  const dutyAssignment = user.roleCode === "GURU" && teacherStaff
    ? await getActiveDutyAssignment({ userId: user.id, username: user.username, roleCode: "GURU", sessionId: "", studentId: null, teacherId: teacherStaff.id })
    : null;
  if (dutyAssignment) {
    for (const dutyModule of ["EPOIN", "EJOURNAL"] as const) {
      if (!permissions.some((permission) => permission.module === dutyModule && permission.action === "APPROVE")) permissions.push({ module: dutyModule, action: "APPROVE" });
    }
  }

  const displayName =
    student?.fullName ?? teacherStaff?.fullName ?? user.username;

  const activeSemester = academicCtx.activeSemester;

  return {
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      roleCode: user.roleCode as RoleCode,
      displayName,
      themePreference: user.themePreference,
      lastLoginAt: user.lastLoginAt,
      student,
      teacherStaff,
      classOfficer,
    },
    roleCode: user.roleCode as RoleCode,
    permissions,
    allowedModules,
    activeSemester: activeSemester
      ? {
          id: activeSemester.id,
          number: activeSemester.number,
          name: activeSemester.name,
          academicYearId: activeSemester.academicYearId,
          academicYearName: activeSemester.academicYearName,
          label: `${activeSemester.academicYearName} • ${activeSemester.name}`,
        }
      : null,
    themePreference: user.themePreference,
  };
}

export async function updatePreferences(
  userId: string,
  roleCode: RoleCode,
  input: UpdatePreferencesInput,
  ipAddress?: string | null,
  currentSessionId?: string,
) {
  const { data: user, error: userErr } = await supabaseAdmin
    .from("User")
    .select("id, passwordHash, themePreference")
    .eq("id", userId)
    .maybeSingle();

  if (userErr) throw userErr;

  if (!user) {
    throw new AppError("NOT_FOUND", "User not found");
  }

  const updateData: Record<string, unknown> = {};

  if (input.themePreference) {
    updateData.themePreference = input.themePreference;
  }

  let passwordChanged = false;
  if (input.newPassword) {
    if (!input.currentPassword) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Current password is required to change password",
      );
    }
    const valid = await verifyPassword(
      user.passwordHash,
      input.currentPassword,
    );
    if (!valid) {
      throw new AppError("UNAUTHORIZED", "Current password is incorrect");
    }
    updateData.passwordHash = await hashPassword(input.newPassword);
    passwordChanged = true;
  }

  const { data: updated, error: updateErr } = await supabaseAdmin
    .from("User")
    .update(updateData)
    .eq("id", userId)
    .select("id, themePreference")
    .single();

  if (updateErr || !updated) {
    throw updateErr ?? new Error("Failed to update preferences");
  }

  if (passwordChanged) {
    let revokeQuery = supabaseAdmin
      .from("Session")
      .update({ revokedAt: new Date().toISOString() })
      .eq("userId", userId)
      .is("revokedAt", null);

    if (currentSessionId) {
      revokeQuery = revokeQuery.neq("id", currentSessionId);
    }

    const { error: revokeErr } = await revokeQuery;
    if (revokeErr) throw revokeErr;

    await recordAuditLog({
      actorUserId: userId,
      actorRole: roleCode,
      module: "USERS_ROLES",
      action: "PASSWORD_CHANGED",
      entityType: "User",
      entityId: userId,
      ipAddress,
    });
  }

  return {
    themePreference: updated.themePreference,
    passwordChanged,
  };
}
