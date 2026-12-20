import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const sbMock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("../helpers/supabase-mock");
  return createSupabaseMock();
});

vi.mock("@/lib/db", () => ({
  supabaseAdmin: sbMock.supabaseAdmin,
  withPgTransaction: sbMock.withPgTransaction,
}));

import {
  SESSION_COOKIE_NAME,
  hashSessionToken,
  signSessionJwt,
} from "@/modules/auth/jwt.service";
import { GET as dashboardSummaryGet } from "@/app/api/v1/dashboard/summary/route";

beforeEach(() => {
  vi.clearAllMocks();
  sbMock.reset();
});

async function createAuthRequest(params: {
  userId: string;
  username: string;
  roleCode: "SISWA" | "ADMIN";
  studentId: string | null;
  teacherId: string | null;
}) {
  const jti = `jti-${params.userId}`;
  const sid = `sid-${params.userId}`;
  const jwt = await signSessionJwt(
    {
      sid,
      jti,
      sub: params.userId,
      roleCode: params.roleCode,
    },
    3600,
  );

  sbMock.setTableHandler("Session", () => ({
    data: {
      id: sid,
      userId: params.userId,
      tokenHash: hashSessionToken(jti),
      expiresAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString(),
      revokedAt: null,
      user: {
        id: params.userId,
        username: params.username,
        roleCode: params.roleCode,
        isActive: true,
        deletedAt: null,
        student: params.studentId ? { id: params.studentId } : null,
        teacherStaff: params.teacherId ? { id: params.teacherId } : null,
      },
    },
    error: null,
  }));

  sbMock.setTableHandler("RolePermission", () => ({
    data: { id: "rp_dash_read" },
    error: null,
  }));

  return new NextRequest("http://localhost:3000/api/v1/dashboard/summary", {
    headers: {
      cookie: `${SESSION_COOKIE_NAME}=${jwt}`,
    },
  });
}

describe("Phase 3 Dashboard API Integration Tests", () => {
  it("returns 401 when unauthenticated", async () => {
    const req = new NextRequest(
      "http://localhost:3000/api/v1/dashboard/summary",
    );
    const res = await dashboardSummaryGet(req);
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.success).toBe(false);
    expect(json.error.code).toBe("UNAUTHORIZED");
  });

  it("returns 200 with SISWA dashboard payload", async () => {
    const req = await createAuthRequest({
      userId: "usr_siswa_1",
      username: "2026001",
      roleCode: "SISWA",
      studentId: "stu_1",
      teacherId: null,
    });

    sbMock.setTableHandler("Semester", () => ({
      data: {
        id: "sem_1",
        number: 1,
        name: "Ganjil",
        academicYearId: "ay_1",
        academicYear: { name: "2026/2027" },
      },
      error: null,
    }));

    sbMock.setTableHandler("Announcement", () => ({
      data: [
        {
          id: "ann_1",
          title: "Upacara Bendera",
          body: "Hadir tepat waktu pukul 07.00 WIB.",
          isPinned: true,
          publishedAt: "2026-08-01T01:00:00.000Z",
          targetRoles: [],
          expiresAt: null,
        },
      ],
      error: null,
    }));

    sbMock.setTableHandler("Student", () => ({
      data: {
        id: "stu_1",
        nis: "2026001",
        nisn: "0081234567",
        fullName: "Budi Santoso",
        photoUrl: null,
        enrollments: [
          {
            isActive: true,
            academicYearId: "ay_1",
            createdAt: "2026-07-01T00:00:00.000Z",
            classRoom: {
              id: "cls_1",
              name: "XI RPL 1",
              major: { name: "Rekayasa Perangkat Lunak" },
            },
          },
        ],
      },
      error: null,
    }));

    sbMock.queueResult(
      "PointRecord",
      {
        data: [
          { type: "ACHIEVEMENT", pointsSnapshot: 65 },
          { type: "VIOLATION", pointsSnapshot: 10 },
        ],
        error: null,
      },
      {
        data: [
          {
            id: "pr_1",
            type: "ACHIEVEMENT",
            pointsSnapshot: 65,
            status: "APPROVED",
            occurredAt: "2026-08-05T03:00:00.000Z",
            notes: "Juara 1 LKS",
            category: { name: "Juara Lomba Provinsi", code: "ACH-01" },
          },
        ],
        error: null,
      },
    );

    sbMock.queueResult(
      "AttendanceRecord",
      {
        data: [
          { status: "HADIR", session: { semester: { number: 1 } } },
          { status: "HADIR", session: { semester: { number: 1 } } },
          { status: "IZIN", session: { semester: { number: 1 } } },
          { status: "HADIR", session: { semester: { number: 2 } } },
        ],
        error: null,
      },
      {
        data: [
          {
            id: "ar_1",
            status: "HADIR",
            notes: null,
            createdAt: "2026-08-06T01:00:00.000Z",
            session: { date: "2026-08-06T00:00:00.000Z", scope: "DAILY" },
          },
        ],
        error: null,
      },
    );

    sbMock.setTableHandler("Exam", () => ({
      data: [
        {
          id: "ex_1",
          title: "PTS Matematika",
          startAt: "2026-09-01T01:00:00.000Z",
          endAt: "2026-09-01T03:00:00.000Z",
          durationMinutes: 90,
          status: "PUBLISHED",
          subject: { name: "Matematika", code: "MTK" },
        },
      ],
      error: null,
    }));

    sbMock.setTableHandler("PointCategory", () => ({
      data: [
        {
          id: "cat_1",
          code: "ACH-01",
          name: "Juara Lomba Provinsi",
          type: "ACHIEVEMENT",
          points: 50,
          description: null,
        },
        {
          id: "cat_2",
          code: "VIO-01",
          name: "Terlambat Masuk Sekolah",
          type: "VIOLATION",
          points: 10,
          description: null,
        },
      ],
      error: null,
    }));

    const res = await dashboardSummaryGet(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data.roleScope).toBe("SISWA");
    expect(json.data.student.fullName).toBe("Budi Santoso");
    expect(json.data.epoin.netScore).toBe(55);
    expect(json.data.epoin.guidanceTier).toBe("TELADAN");
    expect(json.data.epoin.achievementTotal).toBe(65);
    expect(json.data.epoin.violationTotal).toBe(10);
    expect(json.data.attendanceBySemester.semester1).toEqual({
      hadir: 2,
      izin: 1,
      sakit: 0,
      alpha: 0,
      total: 3,
      percentage: 66.7,
    });
    expect(json.data.attendanceBySemester.semester2.total).toBe(1);
    expect(json.data.upcomingExams).toHaveLength(1);
    expect(json.data.recentActivities).toHaveLength(2);
    expect(json.data.pointCategories.achievements).toHaveLength(1);
    expect(json.data.pointCategories.violations).toHaveLength(1);
    expect(json.data.announcements).toHaveLength(1);
  });

  it("returns 200 with ADMIN staff dashboard payload", async () => {
    const req = await createAuthRequest({
      userId: "usr_admin_1",
      username: "admin",
      roleCode: "ADMIN",
      studentId: null,
      teacherId: null,
    });

    sbMock.setTableHandler("Semester", () => ({
      data: {
        id: "sem_1",
        number: 1,
        name: "Ganjil",
        academicYearId: "ay_1",
        academicYear: { name: "2026/2027" },
      },
      error: null,
    }));
    sbMock.setTableHandler("Announcement", () => ({ data: [], error: null }));
    sbMock.setTableHandler("Student", () => ({
      data: null,
      count: 420,
      error: null,
    }));
    sbMock.setTableHandler("Exam", () => ({
      data: null,
      count: 2,
      error: null,
    }));

    const today = new Date();
    const todayDateOnly = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
    ).toISOString();
    sbMock.setTableHandler("AttendanceRecord", () => ({
      data: [
        { status: "HADIR", session: { date: todayDateOnly } },
        { status: "HADIR", session: { date: todayDateOnly } },
        { status: "SAKIT", session: { date: todayDateOnly } },
      ],
      error: null,
    }));

    sbMock.queueResult(
      "PointRecord",
      { data: null, count: 5, error: null },
      {
        data: [
          {
            id: "pr_pend_1",
            type: "VIOLATION",
            pointsSnapshot: 15,
            occurredAt: "2026-08-06T02:00:00.000Z",
            student: { nis: "2026002", fullName: "Siti Aminah" },
            category: { name: "Tidak Membawa Buku" },
            recordedByUser: { username: "guru_01" },
          },
        ],
        error: null,
      },
    );

    sbMock.setTableHandler("AuditLog", () => ({
      data: [
        {
          id: "aud_1",
          actorRole: "ADMIN",
          module: "AUTH",
          action: "LOGIN_SUCCESS",
          entityType: "User",
          createdAt: "2026-08-06T01:00:00.000Z",
          actorUser: { username: "admin" },
        },
      ],
      error: null,
    }));

    const res = await dashboardSummaryGet(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.data.roleScope).toBe("STAFF");
    expect(json.data.roleCode).toBe("ADMIN");
    expect(json.data.kpis).toEqual({
      activeStudents: 420,
      todayAttendanceRate: 66.7,
      todayPresentCount: 2,
      todayTotalCount: 3,
      pendingEpoinApprovals: 5,
      activeCbtExams: 2,
    });
    expect(json.data.attendanceOverview).toHaveLength(7);
    expect(json.data.pendingEpoinApprovals).toHaveLength(1);
    expect(json.data.recentActivities).toHaveLength(1);
  });
});
