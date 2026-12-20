import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const sbMock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("../helpers/supabase-mock");
  return createSupabaseMock();
});

vi.mock("@/lib/db", () => ({
  supabaseAdmin: sbMock.supabaseAdmin,
  withPgTransaction: sbMock.withPgTransaction,
}));

import { hashPassword } from "@/modules/auth/password.service";
import {
  SESSION_COOKIE_NAME,
  hashSessionToken,
  signSessionJwt,
} from "@/modules/auth/jwt.service";
import { loginRateLimiter } from "@/modules/auth/rate-limit";
import {
  assertStudentAccess,
  getTeacherClassIds,
  requireAuth,
  requirePermission,
} from "@/modules/auth/rbac.guard";
import { POST as loginPost } from "@/app/api/v1/auth/login/route";
import { POST as logoutPost } from "@/app/api/v1/auth/logout/route";
import { GET as meGet } from "@/app/api/v1/auth/me/route";
import { PATCH as preferencesPatch } from "@/app/api/v1/auth/me/preferences/route";
import { AppError } from "@/lib/api-response";

let validPasswordHash = "";

beforeAll(async () => {
  validPasswordHash = await hashPassword("Password123!");
});

beforeEach(() => {
  vi.clearAllMocks();
  sbMock.reset();
  loginRateLimiter.reset();
});

describe("Phase 2 Auth API & RBAC Integration Tests", () => {
  it("POST /api/v1/auth/login validates input strictly and returns 400 on unknown fields", async () => {
    const req = new NextRequest("http://localhost:3000/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        roleCode: "SISWA",
        identifier: "2026001",
        password: "Password123!",
        extraField: "hack",
      }),
    });

    const res = await loginPost(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.error.code).toBe("VALIDATION_ERROR");
  });

  it("POST /api/v1/auth/login returns generic 401 and logs audit on wrong password, then 200 + cookie on valid login", async () => {
    const userData = {
      id: "usr_siswa_1",
      username: "2026001",
      passwordHash: validPasswordHash,
      roleCode: "SISWA",
      isActive: true,
      themePreference: { mode: "light", accent: "indigo" },
      student: { id: "stu_1", fullName: "Budi Santoso", nis: "2026001" },
      teacherStaff: null,
    };

    sbMock.setTableHandler("User", (call) => {
      if (call.op === "select") return { data: userData, error: null };
      if (call.op === "update") return { data: { id: "usr_siswa_1" }, error: null };
      return { data: null, error: null };
    });
    sbMock.setTableHandler("AuditLog", () => ({
      data: { id: "aud_1" },
      error: null,
    }));

    // Wrong password
    const failReq = new NextRequest("http://localhost:3000/api/v1/auth/login", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "10.0.0.1",
      },
      body: JSON.stringify({
        roleCode: "SISWA",
        identifier: "2026001",
        password: "WrongPassword",
      }),
    });

    const failRes = await loginPost(failReq);
    expect(failRes.status).toBe(401);
    const failJson = await failRes.json();
    expect(failJson.error.message).toBe("Identitas, kata sandi, atau peran tidak sesuai");

    const auditInsert = sbMock.calls.find(
      (c) => c.table === "AuditLog" && c.op === "insert",
    );
    expect(auditInsert?.payload).toMatchObject({ action: "LOGIN_FAILED" });

    // Valid login
    sbMock.setTableHandler("Session", (call) => {
      if (call.op === "insert") return { data: { id: "sess_1" }, error: null };
      return { data: null, error: null };
    });

    const okReq = new NextRequest("http://localhost:3000/api/v1/auth/login", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "10.0.0.2",
      },
      body: JSON.stringify({
        roleCode: "SISWA",
        identifier: "2026001",
        password: "Password123!",
      }),
    });

    const okRes = await loginPost(okReq);
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.success).toBe(true);
    expect(okJson.data.user.roleCode).toBe("SISWA");
    expect(okJson.data.user.displayName).toBe("Budi Santoso");

    const cookie = okRes.cookies.get(SESSION_COOKIE_NAME);
    expect(cookie?.value).toBeTruthy();
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe("lax");
  });

  it("POST /api/v1/auth/login rate-limits after 5 attempts per IP+identifier", async () => {
    sbMock.setTableHandler("User", () => ({ data: null, error: null }));
    sbMock.setTableHandler("AuditLog", () => ({
      data: { id: "aud_rl" },
      error: null,
    }));

    for (let i = 0; i < 5; i++) {
      const req = new NextRequest("http://localhost:3000/api/v1/auth/login", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "192.168.1.50",
        },
        body: JSON.stringify({
          roleCode: "ADMIN",
          identifier: "admin",
          password: "wrong",
        }),
      });
      const res = await loginPost(req);
      expect(res.status).toBe(401);
    }

    const blockedReq = new NextRequest(
      "http://localhost:3000/api/v1/auth/login",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "192.168.1.50",
        },
        body: JSON.stringify({
          roleCode: "ADMIN",
          identifier: "admin",
          password: "wrong",
        }),
      },
    );
    const blockedRes = await loginPost(blockedReq);
    expect(blockedRes.status).toBe(429);
    const blockedJson = await blockedRes.json();
    expect(blockedJson.error.code).toBe("RATE_LIMITED");
  });

  it("requireAuth & requirePermission enforce 401, 403, and 200 with row-level scoping", async () => {
    // 401 when no cookie
    const unauthReq = new NextRequest("http://localhost:3000/api/v1/auth/me");
    await expect(requireAuth(unauthReq)).rejects.toMatchObject({
      code: "UNAUTHORIZED",
      status: 401,
    });

    const jti = "jti_test_1";
    const token = await signSessionJwt({
      sid: "sess_guru_1",
      jti,
      sub: "usr_guru_1",
      roleCode: "GURU",
    });

    sbMock.setTableHandler("Session", () => ({
      data: {
        id: "sess_guru_1",
        userId: "usr_guru_1",
        tokenHash: hashSessionToken(jti),
        revokedAt: null,
        expiresAt: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString(),
        user: {
          id: "usr_guru_1",
          username: "guru01",
          roleCode: "GURU",
          isActive: true,
          deletedAt: null,
          student: null,
          teacherStaff: { id: "tch_1" },
        },
      },
      error: null,
    }));

    const authReq = new NextRequest("http://localhost:3000/api/v1/students", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
    });

    // 403 when RolePermission missing
    sbMock.queueResult("RolePermission", { data: null, error: null });
    await expect(
      requirePermission(authReq, "STUDENTS", "DELETE"),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });

    // 200 when RolePermission present
    sbMock.queueResult("RolePermission", { data: { id: "rp_1" }, error: null });
    const ctx = await requirePermission(authReq, "STUDENTS", "READ");
    expect(ctx.userId).toBe("usr_guru_1");
    expect(ctx.teacherId).toBe("tch_1");

    // Row-level scoping helpers
    expect(() =>
      assertStudentAccess(
        { ...ctx, roleCode: "SISWA", studentId: "stu_1" },
        "stu_2",
      ),
    ).toThrow(AppError);

    expect(() =>
      assertStudentAccess(
        { ...ctx, roleCode: "SISWA", studentId: "stu_1" },
        "stu_1",
      ),
    ).not.toThrow();

    sbMock.setTableHandler("ClassRoom", () => ({
      data: [{ id: "cls_1" }],
      error: null,
    }));
    sbMock.setTableHandler("TeachingAssignment", () => ({
      data: [{ classRoomId: "cls_1" }, { classRoomId: "cls_2" }],
      error: null,
    }));
    const classIds = await getTeacherClassIds(ctx);
    expect(classIds).toEqual(["cls_1", "cls_2"]);
  });

  it("GET /api/v1/auth/me, PATCH /preferences, and POST /logout work end-to-end", async () => {
    const jti = "jti_me_1";
    const token = await signSessionJwt({
      sid: "sess_me_1",
      jti,
      sub: "usr_admin_1",
      roleCode: "ADMIN",
    });

    sbMock.setTableHandler("Session", (call) => {
      if (call.op === "select") {
        return {
          data: {
            id: "sess_me_1",
            userId: "usr_admin_1",
            tokenHash: hashSessionToken(jti),
            revokedAt: null,
            expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString(),
            user: {
              id: "usr_admin_1",
              username: "admin",
              roleCode: "ADMIN",
              isActive: true,
              deletedAt: null,
              student: null,
              teacherStaff: { id: "tch_admin" },
            },
          },
          error: null,
        };
      }
      return { data: [], error: null };
    });

    sbMock.setTableHandler("User", (call) => {
      if (call.op === "update") {
        return {
          data: {
            id: "usr_admin_1",
            themePreference: { mode: "dark", accent: "sky" },
          },
          error: null,
        };
      }
      return {
        data: {
          id: "usr_admin_1",
          username: "admin",
          email: "admin@school.id",
          roleCode: "ADMIN",
          isActive: true,
          themePreference: { mode: "dark", accent: "emerald" },
          lastLoginAt: new Date().toISOString(),
          student: null,
          teacherStaff: {
            id: "tch_admin",
            nip: "19800101",
            nuptk: null,
            fullName: "Administrator Utama",
            staffType: "ADMIN",
          },
        },
        error: null,
      };
    });

    sbMock.setTableHandler("RolePermission", () => ({
      data: [
        { permission: { module: "DASHBOARD", action: "READ" } },
        { permission: { module: "USERS_ROLES", action: "READ" } },
      ],
      error: null,
    }));

    sbMock.setTableHandler("Semester", () => ({
      data: {
        id: "sem_1",
        number: 1,
        name: "Ganjil",
        academicYearId: "ay_1",
        academicYear: { id: "ay_1", name: "2026/2027" },
      },
      error: null,
    }));

    sbMock.setTableHandler("AuditLog", () => ({
      data: { id: "aud_logout" },
      error: null,
    }));

    // GET /me
    const meReq = new NextRequest("http://localhost:3000/api/v1/auth/me", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
    });
    const meRes = await meGet(meReq);
    expect(meRes.status).toBe(200);
    const meJson = await meRes.json();
    expect(meJson.data.user.displayName).toBe("Administrator Utama");
    expect(meJson.data.allowedModules).toEqual(["DASHBOARD", "USERS_ROLES"]);
    expect(meJson.data.activeSemester.label).toBe("2026/2027 • Ganjil");

    // PATCH /me/preferences (CSRF blocked)
    const badPrefReq = new NextRequest(
      "http://localhost:3000/api/v1/auth/me/preferences",
      {
        method: "PATCH",
        headers: {
          host: "localhost:3000",
          origin: "https://attacker.com",
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          themePreference: { mode: "dark", accent: "sky" },
        }),
      },
    );
    const badPrefRes = await preferencesPatch(badPrefReq);
    expect(badPrefRes.status).toBe(403);

    // PATCH /me/preferences (valid)
    const okPrefReq = new NextRequest(
      "http://localhost:3000/api/v1/auth/me/preferences",
      {
        method: "PATCH",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          themePreference: { mode: "dark", accent: "sky" },
        }),
      },
    );
    const okPrefRes = await preferencesPatch(okPrefReq);
    expect(okPrefRes.status).toBe(200);
    const okPrefJson = await okPrefRes.json();
    expect(okPrefJson.data.themePreference).toEqual({
      mode: "dark",
      accent: "sky",
    });

    // POST /logout
    const logoutReq = new NextRequest(
      "http://localhost:3000/api/v1/auth/logout",
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        },
      },
    );
    const logoutRes = await logoutPost(logoutReq);
    expect(logoutRes.status).toBe(200);
    const sessionUpdate = sbMock.calls.find(
      (c) => c.table === "Session" && c.op === "update",
    );
    expect(sessionUpdate).toBeDefined();
    expect(logoutRes.cookies.get(SESSION_COOKIE_NAME)?.value).toBe("");
  });
});
