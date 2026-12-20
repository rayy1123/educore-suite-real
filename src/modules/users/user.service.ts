import { invalidateRolePermissionsByRoleCache } from "@/lib/cache/school-metadata-cache";
import { ModuleCode, RoleCode } from "@/lib/enums";
import { supabaseAdmin, withPgTransaction } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import { recordAuditLog } from "@/modules/auth/audit.service";
import { hashPassword } from "@/modules/auth/password.service";
import {
  invalidateRolePermissionCache,
  type AuthenticatedContext,
} from "@/modules/auth/rbac.guard";
import type {
  CreateUserInput,
  UpdateRolePermissionsMatrixInput,
  UpdateUserInput,
  UserListQuery,
} from "@/lib/validators/users";

const SAFE_USER_SELECT = `
  id,
  username,
  email,
  roleCode,
  isActive,
  lastLoginAt,
  createdAt,
  updatedAt,
  student:Student(id, nis, fullName),
  teacherStaff:TeacherStaff(id, nip, fullName)
`;

export async function listUsers(query: UserListQuery) {
  const skip = (query.page - 1) * query.limit;

  let matchedUserIds: string[] = [];
  if (query.search) {
    const [studentsRes, teachersRes] = await Promise.all([
      supabaseAdmin
        .from("Student")
        .select("userId")
        .ilike("fullName", `%${query.search}%`)
        .not("userId", "is", null),
      supabaseAdmin
        .from("TeacherStaff")
        .select("userId")
        .ilike("fullName", `%${query.search}%`)
        .not("userId", "is", null),
    ]);
    const idSet = new Set<string>();
    for (const s of studentsRes.data ?? []) {
      if (s.userId) idSet.add(s.userId);
    }
    for (const t of teachersRes.data ?? []) {
      if (t.userId) idSet.add(t.userId);
    }
    matchedUserIds = Array.from(idSet);
  }

  let q = supabaseAdmin
    .from("User")
    .select(SAFE_USER_SELECT, { count: "exact" })
    .is("deletedAt", null);

  if (query.roleCode) {
    q = q.eq("roleCode", query.roleCode);
  }
  if (query.isActive !== undefined) {
    q = q.eq("isActive", query.isActive);
  }
  if (query.search) {
    const orParts = [
      `username.ilike.%${query.search}%`,
      `email.ilike.%${query.search}%`,
    ];
    if (matchedUserIds.length > 0) {
      orParts.push(`id.in.(${matchedUserIds.join(",")})`);
    }
    q = q.or(orParts.join(","));
  }

  const { data, count, error } = await q
    .order("createdAt", { ascending: false })
    .range(skip, skip + query.limit - 1);

  if (error) {
    throw error;
  }

  const total = count ?? 0;
  return {
    items: data ?? [],
    meta: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export async function createUser(
  auth: AuthenticatedContext,
  input: CreateUserInput,
  ipAddress?: string | null,
) {
  const normalizedEmail = input.email ? input.email.trim() : null;

  const { data: existingUsername, error: userErr } = await supabaseAdmin
    .from("User")
    .select("id")
    .eq("username", input.username)
    .maybeSingle();

  if (userErr) throw userErr;
  if (existingUsername) {
    throw new AppError("CONFLICT", "Username sudah digunakan");
  }

  if (normalizedEmail) {
    const { data: existingEmail, error: emailErr } = await supabaseAdmin
      .from("User")
      .select("id")
      .eq("email", normalizedEmail)
      .maybeSingle();

    if (emailErr) throw emailErr;
    if (existingEmail) {
      throw new AppError("CONFLICT", "Email sudah digunakan");
    }
  }

  const passwordHash = await hashPassword(input.password);

  const { data: created, error: createErr } = await supabaseAdmin
    .from("User")
    .insert({
      username: input.username,
      email: normalizedEmail,
      passwordHash,
      roleCode: input.roleCode,
      isActive: input.isActive,
    })
    .select(SAFE_USER_SELECT)
    .single();

  if (createErr || !created) {
    throw createErr ?? new Error("Failed to create user");
  }

  await recordAuditLog({
    actorUserId: auth.userId,
    actorRole: auth.roleCode,
    module: "USERS_ROLES",
    action: "CREATE",
    entityType: "User",
    entityId: created.id,
    newValues: {
      username: created.username,
      roleCode: created.roleCode,
      isActive: created.isActive,
    },
    ipAddress,
  });

  return created;
}

export async function updateUser(
  auth: AuthenticatedContext,
  userId: string,
  input: UpdateUserInput,
  ipAddress?: string | null,
) {
  const { data: existing, error: findErr } = await supabaseAdmin
    .from("User")
    .select("id, email, roleCode, isActive, deletedAt")
    .eq("id", userId)
    .maybeSingle();

  if (findErr) throw findErr;
  if (!existing || existing.deletedAt !== null) {
    throw new AppError("NOT_FOUND", "Pengguna tidak ditemukan");
  }

  const normalizedEmail =
    input.email === undefined
      ? undefined
      : input.email === "" || input.email === null
        ? null
        : input.email.trim();

  if (normalizedEmail && normalizedEmail !== existing.email) {
    const { data: conflict, error: conflictErr } = await supabaseAdmin
      .from("User")
      .select("id")
      .eq("email", normalizedEmail)
      .maybeSingle();

    if (conflictErr) throw conflictErr;
    if (conflict && conflict.id !== userId) {
      throw new AppError("CONFLICT", "Email sudah digunakan pengguna lain");
    }
  }

  const newEmail =
    normalizedEmail !== undefined ? normalizedEmail : existing.email;
  const newRoleCode =
    input.roleCode !== undefined ? input.roleCode : existing.roleCode;
  const newIsActive =
    input.isActive !== undefined ? input.isActive : existing.isActive;

  await withPgTransaction(async (client) => {
    await client.query(
      `UPDATE "User" SET "email" = $1, "roleCode" = $2, "isActive" = $3, "updatedAt" = NOW() WHERE id = $4`,
      [newEmail, newRoleCode, newIsActive, userId],
    );

    if (
      input.isActive === false ||
      (input.roleCode && input.roleCode !== existing.roleCode)
    ) {
      await client.query(
        `UPDATE "Session" SET "revokedAt" = NOW() WHERE "userId" = $1 AND "revokedAt" IS NULL`,
        [userId],
      );
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "oldValues", "newValues", "ipAddress")
       VALUES ($1, $2, 'USERS_ROLES', 'UPDATE', 'User', $3, $4::jsonb, $5::jsonb, $6)`,
      [
        auth.userId,
        auth.roleCode,
        userId,
        JSON.stringify({
          email: existing.email,
          roleCode: existing.roleCode,
          isActive: existing.isActive,
        }),
        JSON.stringify({
          email: newEmail,
          roleCode: newRoleCode,
          isActive: newIsActive,
        }),
        ipAddress ?? null,
      ],
    );
  });

  const { data: updated, error: fetchErr } = await supabaseAdmin
    .from("User")
    .select(SAFE_USER_SELECT)
    .eq("id", userId)
    .single();

  if (fetchErr || !updated) {
    throw fetchErr ?? new Error("Failed to fetch updated user");
  }

  return updated;
}

export async function resetPassword(
  auth: AuthenticatedContext,
  userId: string,
  newPassword: string,
  ipAddress?: string | null,
) {
  const { data: existing, error: findErr } = await supabaseAdmin
    .from("User")
    .select("id, username, deletedAt")
    .eq("id", userId)
    .maybeSingle();

  if (findErr) throw findErr;
  if (!existing || existing.deletedAt !== null) {
    throw new AppError("NOT_FOUND", "Pengguna tidak ditemukan");
  }

  const passwordHash = await hashPassword(newPassword);

  await withPgTransaction(async (client) => {
    await client.query(
      `UPDATE "User" SET "passwordHash" = $1, "updatedAt" = NOW() WHERE id = $2`,
      [passwordHash, userId],
    );

    await client.query(
      `UPDATE "Session" SET "revokedAt" = NOW() WHERE "userId" = $1 AND "revokedAt" IS NULL`,
      [userId],
    );

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'USERS_ROLES', 'RESET_PASSWORD', 'User', $3, $4::jsonb, $5)`,
      [
        auth.userId,
        auth.roleCode,
        userId,
        JSON.stringify({ sessionsRevoked: true }),
        ipAddress ?? null,
      ],
    );
  });

  return { userId, username: existing.username, sessionsRevoked: true };
}

export async function getRolePermissionsMatrix() {
  const [permRes, rpRes] = await Promise.all([
    supabaseAdmin
      .from("Permission")
      .select("*")
      .order("module", { ascending: true })
      .order("action", { ascending: true }),
    supabaseAdmin
      .from("RolePermission")
      .select("roleCode, permission:Permission(module, action)"),
  ]);

  if (permRes.error) throw permRes.error;
  if (rpRes.error) throw rpRes.error;

  const permissions = permRes.data ?? [];
  const rolePermissions = (rpRes.data ?? []) as unknown as Array<{
    roleCode: string;
    permission: { module: string; action: string } | null;
  }>;

  const roles = Object.values(RoleCode);
  const modules = Object.values(ModuleCode);

  const matrix: Record<string, Record<string, string[]>> = {};
  for (const role of roles) {
    matrix[role] = {};
    for (const mod of modules) {
      matrix[role]![mod] = [];
    }
  }

  for (const rp of rolePermissions) {
    if (!rp.permission) continue;
    const roleMap = matrix[rp.roleCode];
    if (roleMap) {
      const list = roleMap[rp.permission.module] ?? [];
      list.push(rp.permission.action);
      roleMap[rp.permission.module] = list;
    }
  }

  return {
    roles,
    modules,
    actions: ["READ", "CREATE", "UPDATE", "DELETE", "APPROVE", "EXPORT"],
    permissions,
    matrix,
  };
}

export async function updateRolePermissionsMatrix(
  auth: AuthenticatedContext,
  input: UpdateRolePermissionsMatrixInput,
  ipAddress?: string | null,
) {
  await withPgTransaction(async (client) => {
    for (const entry of input.entries) {
      const permissionIds: string[] = [];
      for (const action of entry.actions) {
        const permRes = await client.query<{ id: string }>(
          `INSERT INTO "Permission" ("module", "action")
           VALUES ($1, $2)
           ON CONFLICT ("module", "action") DO UPDATE SET "module" = EXCLUDED."module"
           RETURNING id`,
          [entry.module, action],
        );
        permissionIds.push(permRes.rows[0]!.id);
      }

      const modPermsRes = await client.query<{ id: string }>(
        `SELECT id FROM "Permission" WHERE "module" = $1`,
        [entry.module],
      );
      const modulePermIds = modPermsRes.rows.map((p) => p.id);

      if (modulePermIds.length > 0) {
        await client.query(
          `DELETE FROM "RolePermission" WHERE "roleCode" = $1 AND "permissionId" = ANY($2::uuid[])`,
          [entry.roleCode, modulePermIds],
        );
      }

      for (const permissionId of permissionIds) {
        await client.query(
          `INSERT INTO "RolePermission" ("roleCode", "permissionId")
           VALUES ($1, $2)
           ON CONFLICT ("roleCode", "permissionId") DO NOTHING`,
          [entry.roleCode, permissionId],
        );
      }
    }

    await client.query(
      `INSERT INTO "AuditLog" ("actorUserId", "actorRole", "module", "action", "entityType", "entityId", "newValues", "ipAddress")
       VALUES ($1, $2, 'USERS_ROLES', 'UPDATE_PERMISSIONS', 'RolePermission', 'MATRIX', $3::jsonb, $4)`,
      [
        auth.userId,
        auth.roleCode,
        JSON.stringify({ entriesCount: input.entries.length }),
        ipAddress ?? null,
      ],
    );
  });

  invalidateRolePermissionCache();
  invalidateRolePermissionsByRoleCache();
  return getRolePermissionsMatrix();
}
