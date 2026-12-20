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

vi.mock("@/lib/storage", () => ({
  storage: {
    save: vi.fn(async (folder: string, filename: string, buf: Buffer) => ({
      key: `${folder}/${filename}`,
      url: `/api/v1/storage/${folder}/${filename}`,
      size: buf.length,
    })),
    exists: vi.fn(async () => true),
    read: vi.fn(async () => Buffer.from("ok")),
  },
}));

import { hashSessionToken, signSessionJwt } from "@/modules/auth/jwt.service";
import { GET as usersGet } from "@/app/api/v1/users/route";
import { POST as resetPwdPost } from "@/app/api/v1/users/[id]/reset-password/route";
import * as auditLogsRoute from "@/app/api/v1/settings/audit-logs/route";
import { POST as reportsExportPost } from "@/app/api/v1/reports/export/route";

describe("Phase 9B API Integration Tests", () => {
  beforeAll(() => {
    process.env.AUTH_SECRET =
      "educore-super-secret-jwt-key-32-chars-minimum-2026";
    process.env.DATABASE_URL =
      "postgresql://postgres:postgres@localhost:5432/educore";
    process.env.CRON_SECRET = "cron-secret-1234";
  });

  beforeEach(() => {
    vi.clearAllMocks();
    sbMock.reset();
    sbMock.pgQuery.mockResolvedValue({ rows: [] });
  });

  async function mockAuthAs(
    roleCode: "ADMIN" | "SISWA" | "GURU" | "PEMBINA_ESKUL",
    allowPermission = true,
  ) {
    const token = await signSessionJwt(
      {
        sid: `sess-${roleCode}`,
        jti: `jti-${roleCode}`,
        sub: `user-${roleCode}`,
        roleCode,
      },
      3600,
    );

    sbMock.setTableHandler("Session", () => ({
      data: {
        id: `sess-${roleCode}`,
        userId: `user-${roleCode}`,
        tokenHash: hashSessionToken(`jti-${roleCode}`),
        expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
        revokedAt: null,
        user: {
          id: `user-${roleCode}`,
          username: roleCode.toLowerCase(),
          roleCode,
          isActive: true,
          deletedAt: null,
          student: roleCode === "SISWA" ? { id: "stu-1" } : null,
          teacherStaff: roleCode === "GURU" ? { id: "tch-1" } : null,
        },
      },
      error: null,
    }));

    sbMock.setTableHandler("RolePermission", () => ({
      data: allowPermission ? { id: "rp-1" } : null,
      error: null,
    }));

    return token;
  }

  it("USERS_ROLES: returns 403 FORBIDDEN for SISWA and GURU, allows ADMIN and revokes sessions on password reset", async () => {
    const siswaToken = await mockAuthAs("SISWA", false);
    const siswaReq = new NextRequest("http://localhost:3000/api/v1/users", {
      method: "GET",
      headers: {
        host: "localhost:3000",
        cookie: `educore_session=${siswaToken}`,
      },
    });
    const siswaRes = await usersGet(siswaReq);
    expect(siswaRes.status).toBe(403);

    const guruToken = await mockAuthAs("GURU", false);
    const guruReq = new NextRequest("http://localhost:3000/api/v1/users", {
      method: "GET",
      headers: {
        host: "localhost:3000",
        cookie: `educore_session=${guruToken}`,
      },
    });
    const guruRes = await usersGet(guruReq);
    expect(guruRes.status).toBe(403);

    const adminToken = await mockAuthAs("ADMIN", true);
    sbMock.queueResult("User", {
      data: {
        id: "target-user-1",
        username: "guru1",
        deletedAt: null,
      },
      error: null,
    });

    const resetReq = new NextRequest(
      "http://localhost:3000/api/v1/users/target-user-1/reset-password",
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: `educore_session=${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ newPassword: "NewSecurePassword123" }),
      },
    );
    const resetRes = await resetPwdPost(resetReq, {
      params: Promise.resolve({ id: "target-user-1" }),
    });
    expect(resetRes.status).toBe(200);
    expect(sbMock.pgQuery).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE "Session" SET "revokedAt" = NOW()'),
      ["target-user-1"],
    );
  });

  it("AuditLog: strictly read-only (only GET handler exported, no POST/PATCH/DELETE)", async () => {
    expect(typeof auditLogsRoute.GET).toBe("function");
    expect((auditLogsRoute as Record<string, unknown>).POST).toBeUndefined();
    expect((auditLogsRoute as Record<string, unknown>).PATCH).toBeUndefined();
    expect((auditLogsRoute as Record<string, unknown>).PUT).toBeUndefined();
    expect((auditLogsRoute as Record<string, unknown>).DELETE).toBeUndefined();
  });

  it("REPORTS: creates CSV export job for ADMIN and denies SISWA with 403", async () => {
    const siswaToken = await mockAuthAs("SISWA", false);
    const siswaReq = new NextRequest(
      "http://localhost:3000/api/v1/reports/export",
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: `educore_session=${siswaToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ module: "EPOIN", format: "CSV", filters: {} }),
      },
    );
    const siswaRes = await reportsExportPost(siswaReq);
    expect(siswaRes.status).toBe(403);

    const adminToken = await mockAuthAs("ADMIN", true);
    sbMock.queueResult(
      "ExportJob",
      {
        data: {
          id: "job-1",
          requestedByUserId: "user-ADMIN",
          module: "EPOIN",
          format: "CSV",
          filters: {},
          status: "PROCESSING",
        },
        error: null,
      },
      {
        data: {
          id: "job-1",
          status: "COMPLETED",
          fileUrl: "exports/report-epoin-job-1.csv",
        },
        error: null,
      },
    );
    sbMock.queueResult("PointRecord", {
      data: [
        {
          type: "ACHIEVEMENT",
          pointsSnapshot: 10,
          status: "APPROVED",
          occurredAt: "2026-04-01T00:00:00.000Z",
          notes: "Juara 1",
          student: { nis: "1001", fullName: "Budi" },
          category: { code: "ACH01", name: "Lomba", type: "ACHIEVEMENT" },
        },
      ],
      error: null,
    });

    const adminReq = new NextRequest(
      "http://localhost:3000/api/v1/reports/export",
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: `educore_session=${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ module: "EPOIN", format: "CSV", filters: {} }),
      },
    );
    const adminRes = await reportsExportPost(adminReq);
    expect(adminRes.status).toBe(201);
    const adminBody = await adminRes.json();
    expect(adminBody.data.status).toBe("COMPLETED");
    expect(adminBody.data.downloadUrl).toBe("/api/v1/reports/jobs/job-1/download");
  });
});
