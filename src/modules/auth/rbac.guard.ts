import crypto from "crypto";
import type { NextRequest } from "next/server";
import type { ModuleCode, RoleCode } from "@/lib/enums";
import { supabaseAdmin } from "@/lib/db";
import { AppError } from "@/lib/api-response";
import { requireActiveDutyAssignment } from "@/modules/duty/duty.service";
import {
  getSessionTokenFromRequest,
  getSessionTtlSeconds,
  hashSessionToken,
  shouldRefreshSession,
  signSessionJwt,
  verifySessionJwt,
} from "@/modules/auth/jwt.service";

export interface AuthenticatedContext {
  userId: string;
  username: string;
  roleCode: RoleCode;
  sessionId: string;
  studentId: string | null;
  teacherId: string | null;
  refreshedToken?: string;
  refreshedTtlSeconds?: number;
}

interface SessionLookupRow {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  revokedAt: string | null;
  user: unknown;
}

const inflightSessionLookups = new Map<
  string,
  Promise<{ data: SessionLookupRow | null; error: unknown }>
>();

async function fetchSessionById(sessionId: string) {
  if (process.env.VITEST === "true") {
    return supabaseAdmin
      .from("Session")
      .select(
        "id, userId, tokenHash, expiresAt, revokedAt, user:User(id, username, roleCode, isActive, deletedAt, student:Student(id), teacherStaff:TeacherStaff(id))",
      )
      .eq("id", sessionId)
      .maybeSingle();
  }

  let inflight = inflightSessionLookups.get(sessionId);
  if (!inflight) {
    inflight = Promise.resolve(
      supabaseAdmin
        .from("Session")
        .select(
          "id, userId, tokenHash, expiresAt, revokedAt, user:User(id, username, roleCode, isActive, deletedAt, student:Student(id), teacherStaff:TeacherStaff(id))",
        )
        .eq("id", sessionId)
        .maybeSingle(),
    )
      .then((res) => ({
        data: (res.data as SessionLookupRow | null) ?? null,
        error: res.error,
      }))
      .finally(() => {
        inflightSessionLookups.delete(sessionId);
      });
    inflightSessionLookups.set(sessionId, inflight);
  }

  return inflight;
}

/**
 * Validate the session cookie JWT and verify active Session + User in PostgreSQL.
 * Performs sliding session refresh if < 2 hours remain.
 */
export async function requireAuth(
  req: NextRequest | Request,
): Promise<AuthenticatedContext> {
  const token = getSessionTokenFromRequest(req);
  if (!token) {
    throw new AppError("UNAUTHORIZED", "Authentication required");
  }

  const payload = await verifySessionJwt(token);
  if (!payload) {
    throw new AppError("UNAUTHORIZED", "Invalid or expired session");
  }

  const { data: session, error } = await fetchSessionById(payload.sid);

  if (error) {
    throw error;
  }

  const user = session?.user as unknown as {
    id: string;
    username: string;
    roleCode: RoleCode;
    isActive: boolean;
    deletedAt: string | null;
    student?: { id: string } | { id: string }[] | null;
    teacherStaff?: { id: string } | { id: string }[] | null;
  } | null;

  if (
    !session ||
    !user ||
    session.revokedAt !== null ||
    new Date(session.expiresAt) <= new Date() ||
    session.tokenHash !== hashSessionToken(payload.jti) ||
    !user.isActive ||
    user.deletedAt !== null ||
    user.id !== payload.sub ||
    user.roleCode !== payload.roleCode
  ) {
    throw new AppError("UNAUTHORIZED", "Session is no longer valid");
  }

  let refreshedToken: string | undefined;
  let refreshedTtlSeconds: number | undefined;

  if (shouldRefreshSession(payload.exp)) {
    const newJti = crypto.randomUUID();
    const ttlSeconds = getSessionTtlSeconds(user.roleCode);
    const newExpiresAt = new Date(Date.now() + ttlSeconds * 1000);

    const { error: updateError } = await supabaseAdmin
      .from("Session")
      .update({
        tokenHash: hashSessionToken(newJti),
        expiresAt: newExpiresAt.toISOString(),
      })
      .eq("id", session.id);

    if (updateError) {
      throw updateError;
    }

    refreshedToken = await signSessionJwt(
      {
        sid: session.id,
        jti: newJti,
        sub: user.id,
        roleCode: user.roleCode,
      },
      ttlSeconds,
    );
    refreshedTtlSeconds = ttlSeconds;
  }

  const studentRel = Array.isArray(user.student)
    ? (user.student[0] ?? null)
    : (user.student ?? null);
  const teacherRel = Array.isArray(user.teacherStaff)
    ? (user.teacherStaff[0] ?? null)
    : (user.teacherStaff ?? null);

  return {
    userId: user.id,
    username: user.username,
    roleCode: user.roleCode,
    sessionId: session.id,
    studentId: studentRel?.id ?? null,
    teacherId: teacherRel?.id ?? null,
    ...(refreshedToken ? { refreshedToken, refreshedTtlSeconds } : {}),
  };
}

const ROLE_PERM_CACHE_TTL_MS = 60_000;
const rolePermCache = new Map<string, { allowed: boolean; expiresAt: number }>();

export function invalidateRolePermissionCache() {
  rolePermCache.clear();
}

/**
 * Enforce authentication and RolePermission check for a given module & action.
 */
export async function requirePermission(
  req: NextRequest | Request,
  moduleCode: ModuleCode,
  action: string,
): Promise<AuthenticatedContext> {
  const auth = await requireAuth(req);

  // Temporary duty privileges must expire even if a role-matrix entry exists.
  if (auth.roleCode === "GURU" && action === "APPROVE" && (moduleCode === "EPOIN" || moduleCode === "EJOURNAL")) {
    await requireActiveDutyAssignment(auth);
    return auth;
  }

  const bypassCache = process.env.VITEST === "true";
  const cacheKey = `${auth.roleCode}:${moduleCode}:${action}`;
  const cached = !bypassCache ? rolePermCache.get(cacheKey) : undefined;
  if (cached && cached.expiresAt > Date.now()) {
    if (!cached.allowed) {
      throw new AppError(
        "FORBIDDEN",
        `Insufficient permissions for ${moduleCode}:${action}`,
      );
    }
    return auth;
  }

  const { data: rolePerm, error } = await supabaseAdmin
    .from("RolePermission")
    .select("id, Permission!inner(module, action)")
    .eq("roleCode", auth.roleCode)
    .eq("Permission.module", moduleCode)
    .eq("Permission.action", action)
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  const allowed = Boolean(rolePerm);
  if (!bypassCache) {
    rolePermCache.set(cacheKey, {
      allowed,
      expiresAt: Date.now() + ROLE_PERM_CACHE_TTL_MS,
    });
  }

  if (!allowed) {
    throw new AppError(
      "FORBIDDEN",
      `Insufficient permissions for ${moduleCode}:${action}`,
    );
  }

  return auth;
}

/**
 * Row-level scoping helper: prevents SISWA from accessing another student's records.
 */
export function assertStudentAccess(
  auth: AuthenticatedContext,
  targetStudentId: string,
): void {
  if (auth.roleCode === "SISWA" && auth.studentId !== targetStudentId) {
    throw new AppError("FORBIDDEN", "Access denied to another student record");
  }
}

/**
 * Row-level scoping helper: returns all classRoomIds where the teacher is
 * homeroom teacher or has a TeachingAssignment.
 */
export async function getTeacherClassIds(
  auth: AuthenticatedContext,
  semesterId?: string,
): Promise<string[]> {
  if (!auth.teacherId) {
    return [];
  }

  let assignmentQuery = supabaseAdmin
    .from("TeachingAssignment")
    .select("classRoomId")
    .eq("teacherId", auth.teacherId);

  if (semesterId) {
    assignmentQuery = assignmentQuery.eq("semesterId", semesterId);
  }

  const [homeroomRes, assignmentsRes] = await Promise.all([
    supabaseAdmin
      .from("ClassRoom")
      .select("id")
      .eq("homeroomTeacherId", auth.teacherId),
    assignmentQuery,
  ]);

  if (homeroomRes.error) throw homeroomRes.error;
  if (assignmentsRes.error) throw assignmentsRes.error;

  const ids = new Set<string>();
  for (const c of homeroomRes.data ?? []) ids.add(c.id);
  for (const a of assignmentsRes.data ?? []) ids.add(a.classRoomId);

  return Array.from(ids);
}
