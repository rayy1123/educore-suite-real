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
import {
  GET as epoinRecordsGet,
  POST as epoinRecordsPost,
} from "@/app/api/v1/epoin/records/route";
import { PATCH as epoinApprovePatch } from "@/app/api/v1/epoin/records/[id]/approve/route";
import { GET as epoinStudentSummaryGet } from "@/app/api/v1/epoin/students/[studentId]/summary/route";
import { GET as epoinLeaderboardGet } from "@/app/api/v1/epoin/leaderboard/route";
import {
  GET as epoinAppealsGet,
  POST as epoinAppealsPost,
} from "@/app/api/v1/epoin/appeals/route";
import { PATCH as epoinAppealReviewPatch } from "@/app/api/v1/epoin/appeals/[id]/review/route";
import {
  GET as attendanceSessionsGet,
  POST as attendanceSessionsPost,
} from "@/app/api/v1/attendance/sessions/route";
import { GET as attendanceAnalyticsGet } from "@/app/api/v1/attendance/analytics/route";

async function makeAuthedRequest(
  url: string,
  opts: {
    method?: string;
    roleCode: "SISWA" | "GURU" | "WAKIL_KEPALA_SEKOLAH" | "PEMBINA_ESKUL" | "ADMIN";
    userId?: string;
    studentId?: string | null;
    teacherId?: string | null;
    body?: unknown;
  },
) {
  const jti = "test-jti-123";
  const sid = "test-sid-123";
  const userId = opts.userId ?? "user-1";
  const jwt = await signSessionJwt(
    {
      sid,
      jti,
      sub: userId,
      roleCode: opts.roleCode,
    },
    3600,
  );

  sbMock.setTableHandler("Session", () => ({
    data: {
      id: sid,
      userId,
      tokenHash: hashSessionToken(jti),
      expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
      revokedAt: null,
      user: {
        id: userId,
        username: opts.roleCode.toLowerCase(),
        roleCode: opts.roleCode,
        isActive: true,
        deletedAt: null,
        student: opts.studentId ? { id: opts.studentId } : null,
        teacherStaff: opts.teacherId ? { id: opts.teacherId } : null,
      },
    },
    error: null,
  }));

  sbMock.setTableHandler("RolePermission", () => ({
    data: { id: "rp-1" },
    error: null,
  }));

  const method = opts.method ?? "GET";
  return new NextRequest(url, {
    method,
    headers: {
      cookie: `${SESSION_COOKIE_NAME}=${jwt}`,
      host: "localhost:3000",
      origin: "http://localhost:3000",
      ...(opts.body ? { "content-type": "application/json" } : {}),
    },
    ...(opts.body ? { body: JSON.stringify(opts.body) } : {}),
  });
}

describe("Phase 6 & 7 Integration API Tests — E-Poin & Attendance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sbMock.reset();
  });

  it("creates APPROVED PointRecord directly for GURU and notifies the student of appeal right", async () => {
    const req = await makeAuthedRequest(
      "http://localhost:3000/api/v1/epoin/records",
      {
        method: "POST",
        roleCode: "GURU",
        userId: "guru-user-1",
        body: {
          studentId: "stu-1",
          categoryId: "cat-1",
          notes: "Terlambat upacara",
        },
      },
    );

    sbMock.queueResult("Student", {
      data: {
        id: "stu-1",
        userId: "stu-user-1",
        nis: "2026001",
        fullName: "Budi Santoso",
      },
      error: null,
    });
    sbMock.queueResult("PointCategory", {
      data: {
        id: "cat-1",
        code: "VIO-01",
        name: "Terlambat",
        type: "VIOLATION",
        points: 5,
      },
      error: null,
    });
    sbMock.queueResult("Semester", {
      data: { id: "sem-1", academicYearId: "ay-1" },
      error: null,
    });
    sbMock.queueResult("PointRecord", {
      data: {
        id: "rec-1",
        status: "APPROVED",
        pointsSnapshot: 5,
        type: "VIOLATION",
        student: { id: "stu-1", nis: "2026001", fullName: "Budi Santoso" },
        category: {
          id: "cat-1",
          code: "VIO-01",
          name: "Terlambat",
          type: "VIOLATION",
          points: 5,
        },
      },
      error: null,
    });

    sbMock.pgQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM "PointRecord"')) {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO "PointRecord"')) {
        return { rows: [{ id: "rec-1" }] };
      }
      if (sql.includes('FROM "User"')) {
        return { rows: [{ id: "piket-user-1" }] };
      }
      return { rows: [] };
    });

    const res = await epoinRecordsPost(req);
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json.success).toBe(true);
    expect(json.data.record.status).toBe("APPROVED");
    expect(
      sbMock.pgQuery.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO "Notification"'),
      ),
    ).toBe(true);
    expect(
      sbMock.pgQuery.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO "SanctionCase"'),
      ),
    ).toBe(false);
  });

  it("allows SISWA to appeal any APPROVED PointRecord and blocks GURU from reviewing appeals", async () => {
    const appealReq = await makeAuthedRequest(
      "http://localhost:3000/api/v1/epoin/appeals",
      {
        method: "POST",
        roleCode: "SISWA",
        userId: "stu-user-1",
        studentId: "stu-1",
        body: {
          pointRecordId: "rec-ach-1",
          reason: "Poin prestasi ini tercatat ganda untuk kegiatan yang sama",
        },
      },
    );

    sbMock.queueResult("PointRecord", {
      data: {
        id: "rec-ach-1",
        studentId: "stu-1",
        type: "ACHIEVEMENT",
        pointsSnapshot: 15,
        status: "APPROVED",
        student: { id: "stu-1", fullName: "Budi Santoso" },
        category: { name: "Aktif Kepengurusan" },
      },
      error: null,
    });
    sbMock.queueResult("PointAppeal", {
      data: null,
      error: null,
    });
    sbMock.queueResult("PointAppeal", {
      data: {
        id: "app-1",
        pointRecordId: "rec-ach-1",
        studentId: "stu-1",
        status: "PENDING",
      },
      error: null,
    });

    sbMock.pgQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('INSERT INTO "PointAppeal"')) {
        return { rows: [{ id: "app-1" }] };
      }
      if (sql.includes('FROM "User"')) {
        return { rows: [{ id: "wakasek-user-1" }] };
      }
      return { rows: [] };
    });

    const appealRes = await epoinAppealsPost(appealReq);
    const appealJson = await appealRes.json();
    expect(appealRes.status).toBe(201);
    expect(appealJson.success).toBe(true);
    expect(
      sbMock.pgQuery.mock.calls.some(
        ([sql, params]) =>
          String(sql).includes('INSERT INTO "Notification"') &&
          Array.isArray(params) &&
          params.some((p) => String(p).includes("Wakabid Kesiswaan")),
      ),
    ).toBe(true);

    const guruReviewReq = await makeAuthedRequest(
      "http://localhost:3000/api/v1/epoin/appeals/app-1/review",
      {
        method: "PATCH",
        roleCode: "GURU",
        userId: "guru-user-1",
        body: { status: "REJECTED", notes: "Coba tinjau sebagai guru" },
      },
    );
    const guruReviewRes = await epoinAppealReviewPatch(guruReviewReq, {
      params: Promise.resolve({ id: "app-1" }),
    });
    expect(guruReviewRes.status).toBe(403);
  });

  it("blocks PEMBINA_ESKUL from recording VIOLATION points", async () => {
    const req = await makeAuthedRequest(
      "http://localhost:3000/api/v1/epoin/records",
      {
        method: "POST",
        roleCode: "PEMBINA_ESKUL",
        body: { studentId: "stu-1", categoryId: "cat-vio" },
      },
    );

    sbMock.queueResult("Student", {
      data: {
        id: "stu-1",
        userId: "stu-user-1",
        nis: "2026001",
        fullName: "Budi Santoso",
      },
      error: null,
    });
    sbMock.queueResult("PointCategory", {
      data: {
        id: "cat-vio",
        code: "VIO-01",
        name: "Terlambat",
        type: "VIOLATION",
        points: 10,
      },
      error: null,
    });
    sbMock.queueResult("Semester", {
      data: { id: "sem-1", academicYearId: "ay-1" },
      error: null,
    });

    const res = await epoinRecordsPost(req);
    const json = await res.json();

    expect(res.status).toBe(403);
    expect(json.error.code).toBe("FORBIDDEN");
  });

  it("approves PENDING PointRecord and triggers SP_1 SanctionCase + notifications", async () => {
    const req = await makeAuthedRequest(
      "http://localhost:3000/api/v1/epoin/records/rec-1/approve",
      {
        method: "PATCH",
        roleCode: "WAKIL_KEPALA_SEKOLAH",
        userId: "piket-1",
        body: { status: "APPROVED" },
      },
    );

    sbMock.queueResult(
      "PointRecord",
      {
        data: {
          id: "rec-1",
          studentId: "stu-1",
          academicYearId: "ay-1",
          status: "PENDING",
          type: "VIOLATION",
          pointsSnapshot: 25,
          student: {
            id: "stu-1",
            userId: "stu-user-1",
            nis: "2026001",
            fullName: "Budi",
          },
          category: { id: "cat-1", code: "VIO-01", name: "Terlambat" },
        },
        error: null,
      },
      {
        data: {
          id: "rec-1",
          status: "APPROVED",
          type: "VIOLATION",
          pointsSnapshot: 25,
          student: { id: "stu-1", nis: "2026001", fullName: "Budi" },
          category: {
            id: "cat-1",
            code: "VIO-01",
            name: "Terlambat",
            type: "VIOLATION",
            points: 25,
          },
        },
        error: null,
      },
    );

    let summaryCall = 0;
    sbMock.pgQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('FROM "PointRecord"')) {
        summaryCall += 1;
        return summaryCall === 1
          ? { rows: [] }
          : { rows: [{ type: "VIOLATION", pointsSnapshot: 25 }] };
      }
      if (sql.includes('INSERT INTO "SanctionCase"')) {
        return { rows: [{ id: "sc-1", tier: "SP_1" }] };
      }
      if (sql.includes('FROM "ClassEnrollment"')) {
        return { rows: [{ userId: "walas-1" }] };
      }
      if (sql.includes('FROM "User"')) {
        return { rows: [{ id: "piket-1" }] };
      }
      return { rows: [] };
    });

    const res = await epoinApprovePatch(req, {
      params: Promise.resolve({ id: "rec-1" }),
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.data.epoinSummary).toEqual({
      netScore: -25,
      guidanceTier: "SP_1",
    });
    expect(json.data.sanctionTriggered).toEqual({ id: "sc-1", tier: "SP_1" });
    expect(
      sbMock.pgQuery.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO "SanctionCase"'),
      ),
    ).toBe(true);
    expect(
      sbMock.pgQuery.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO "Notification"'),
      ),
    ).toBe(true);
    expect(
      sbMock.pgQuery.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO "AuditLog"'),
      ),
    ).toBe(true);
  });

  it("enforces SISWA self-only access on E-Poin student summary and records", async () => {
    const reqOther = await makeAuthedRequest(
      "http://localhost:3000/api/v1/epoin/students/stu-other/summary",
      {
        roleCode: "SISWA",
        studentId: "stu-self",
      },
    );

    const resOther = await epoinStudentSummaryGet(reqOther, {
      params: Promise.resolve({ studentId: "stu-other" }),
    });
    expect(resOther.status).toBe(403);

    const reqRecords = await makeAuthedRequest(
      "http://localhost:3000/api/v1/epoin/records?studentId=stu-other",
      {
        roleCode: "SISWA",
        studentId: "stu-self",
      },
    );
    sbMock.queueResult("PointRecord", { data: [], count: 0, error: null });

    await epoinRecordsGet(reqRecords);
    const prCall = sbMock.calls.find(
      (c) => c.table === "PointRecord" && c.op === "select",
    );
    expect(prCall?.filters).toContainEqual({
      method: "eq",
      args: ["studentId", "stu-self"],
    });
  });

  it("returns privacy-preserving leaderboard for staff without violation details and blocks SISWA", async () => {
    const siswaReq = await makeAuthedRequest(
      "http://localhost:3000/api/v1/epoin/leaderboard?limit=10",
      { roleCode: "SISWA", studentId: "stu-1" },
    );
    const siswaRes = await epoinLeaderboardGet(siswaReq);
    expect(siswaRes.status).toBe(403);

    const req = await makeAuthedRequest(
      "http://localhost:3000/api/v1/epoin/leaderboard?limit=10",
      { roleCode: "GURU", teacherId: "tch-1" },
    );

    sbMock.queueResult("Semester", {
      data: { academicYearId: "ay-1" },
      error: null,
    });
    sbMock.queueResult("PointRecord", {
      data: [
        {
          studentId: "stu-1",
          pointsSnapshot: 30,
          student: {
            id: "stu-1",
            fullName: "Aulia Putri",
            enrollments: [{ isActive: true, classRoom: { name: "XI RPL 1" } }],
          },
        },
        {
          studentId: "stu-1",
          pointsSnapshot: 20,
          student: {
            id: "stu-1",
            fullName: "Aulia Putri",
            enrollments: [{ isActive: true, classRoom: { name: "XI RPL 1" } }],
          },
        },
        {
          studentId: "stu-2",
          pointsSnapshot: 40,
          student: {
            id: "stu-2",
            fullName: "Bima Sakti",
            enrollments: [{ isActive: true, classRoom: { name: "XI RPL 2" } }],
          },
        },
      ],
      error: null,
    });

    const res = await epoinLeaderboardGet(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data).toEqual([
      {
        rank: 1,
        studentId: "stu-1",
        fullName: "Aulia Putri",
        className: "XI RPL 1",
        achievementPoints: 50,
      },
      {
        rank: 2,
        studentId: "stu-2",
        fullName: "Bima Sakti",
        className: "XI RPL 2",
        achievementPoints: 40,
      },
    ]);
    expect(Object.keys(json.data[0])).toEqual([
      "rank",
      "studentId",
      "fullName",
      "className",
      "achievementPoints",
    ]);
  });

  it("saves bulk attendance session atomically and computes semester analytics", async () => {
    const postReq = await makeAuthedRequest(
      "http://localhost:3000/api/v1/attendance/sessions",
      {
        method: "POST",
        roleCode: "WAKIL_KEPALA_SEKOLAH",
        userId: "piket-1",
        body: {
          scope: "DAILY",
          classRoomId: "cls-1",
          date: "2026-08-10",
          records: [
            { studentId: "stu-1", status: "HADIR" },
            { studentId: "stu-2", status: "SAKIT", notes: "Demam" },
          ],
        },
      },
    );

    sbMock.queueResult("ClassRoom", {
      data: { id: "cls-1", name: "XI RPL 1" },
      error: null,
    });
    sbMock.queueResult("Semester", {
      data: { id: "sem-1", number: 1, name: "Ganjil" },
      error: null,
    });
    sbMock.queueResult("AttendanceSession", {
      data: {
        id: "att-sess-1",
        scope: "DAILY",
        classRoomId: "cls-1",
        date: "2026-08-10T00:00:00.000Z",
        classRoom: { id: "cls-1", name: "XI RPL 1" },
        semester: { id: "sem-1", number: 1, name: "Ganjil" },
      },
      error: null,
    });

    sbMock.pgQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('INSERT INTO "AttendanceSession"')) {
        return { rows: [{ id: "att-sess-1" }] };
      }
      return { rows: [] };
    });

    const postRes = await attendanceSessionsPost(postReq);
    const postJson = await postRes.json();

    expect(postRes.status).toBe(201);
    expect(postJson.data.summary).toEqual({
      hadir: 1,
      izin: 0,
      sakit: 1,
      alpha: 0,
      total: 2,
      percentage: 50,
    });
    expect(
      sbMock.pgQuery.mock.calls.filter(([sql]) =>
        String(sql).includes('INSERT INTO "AttendanceRecord"'),
      ),
    ).toHaveLength(2);
    expect(
      sbMock.pgQuery.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO "AuditLog"'),
      ),
    ).toBe(true);

    // Analytics check for SISWA
    const analyticsReq = await makeAuthedRequest(
      "http://localhost:3000/api/v1/attendance/analytics",
      {
        roleCode: "SISWA",
        studentId: "stu-1",
      },
    );

    sbMock.queueResult("Student", {
      data: { id: "stu-1", nis: "2026001", fullName: "Aulia Putri" },
      error: null,
    });
    sbMock.queueResult("AttendanceRecord", {
      data: [
        { status: "HADIR", session: { semester: { number: 1 } } },
        { status: "HADIR", session: { semester: { number: 1 } } },
        { status: "ALPHA", session: { semester: { number: 1 } } },
        { status: "IZIN", session: { semester: { number: 2 } } },
      ],
      error: null,
    });

    const analyticsRes = await attendanceAnalyticsGet(analyticsReq);
    const analyticsJson = await analyticsRes.json();

    expect(analyticsRes.status).toBe(200);
    expect(analyticsJson.data.bySemester.semester1).toEqual({
      hadir: 2,
      izin: 0,
      sakit: 0,
      alpha: 1,
      total: 3,
      percentage: 66.7,
    });
    expect(analyticsJson.data.bySemester.semester2).toEqual({
      hadir: 0,
      izin: 1,
      sakit: 0,
      alpha: 0,
      total: 1,
      percentage: 0,
    });

    // SISWA session list scopes records to self
    const listReq = await makeAuthedRequest(
      "http://localhost:3000/api/v1/attendance/sessions",
      { roleCode: "SISWA", studentId: "stu-1" },
    );
    sbMock.queueResult("AttendanceSession", { data: [], count: 0, error: null });
    await attendanceSessionsGet(listReq);
    const sessCalls = sbMock.calls.filter(
      (c) => c.table === "AttendanceSession" && c.op === "select",
    );
    const sessCall = sessCalls[sessCalls.length - 1];
    expect(sessCall?.filters).toContainEqual({
      method: "eq",
      args: ["records.studentId", "stu-1"],
    });
  });

  it("resolves actor full displayName alongside username in E-Poin records and appeals", async () => {
    const recordsReq = await makeAuthedRequest(
      "http://localhost:3000/api/v1/epoin/records",
      { roleCode: "SISWA", studentId: "stu-1" },
    );

    sbMock.queueResult("PointRecord", {
      data: [
        {
          id: "rec-1",
          studentId: "stu-1",
          categoryId: "cat-1",
          academicYearId: "ay-1",
          semesterId: "sem-1",
          type: "ACHIEVEMENT",
          pointsSnapshot: 15,
          occurredAt: "2026-08-10T00:00:00.000Z",
          notes: "Juara 1",
          evidenceUrl: null,
          status: "APPROVED",
          approvedAt: "2026-08-10T01:00:00.000Z",
          createdAt: "2026-08-10T00:00:00.000Z",
          student: {
            id: "stu-1",
            nis: "2026001",
            fullName: "Aulia Putri",
            enrollments: [{ isActive: true, classRoom: { id: "cls-1", name: "XI RPL 1" } }],
          },
          category: { id: "cat-1", code: "ACH-01", name: "Lomba", type: "ACHIEVEMENT", points: 15 },
          semester: { id: "sem-1", number: 1, name: "Ganjil" },
          recordedByUser: {
            id: "u-guru",
            username: "guru_budi",
            roleCode: "GURU",
            teacherStaff: { fullName: "Budi Hartono, S.Pd." },
            student: null,
          },
          approvedByUser: {
            id: "u-admin",
            username: "admin_sys",
            roleCode: "ADMIN",
            teacherStaff: null,
            student: null,
          },
        },
      ],
      count: 1,
      error: null,
    });

    const recRes = await epoinRecordsGet(recordsReq);
    const recJson = await recRes.json();

    expect(recRes.status).toBe(200);
    expect(recJson.data[0].recordedByUser).toEqual({
      id: "u-guru",
      username: "guru_budi",
      roleCode: "GURU",
      displayName: "Budi Hartono, S.Pd.",
    });
    expect(recJson.data[0].approvedByUser).toEqual({
      id: "u-admin",
      username: "admin_sys",
      roleCode: "ADMIN",
      displayName: "Administrator",
    });

    const appealsReq = await makeAuthedRequest(
      "http://localhost:3000/api/v1/epoin/appeals",
      { roleCode: "SISWA", studentId: "stu-1" },
    );

    sbMock.queueResult("PointAppeal", {
      data: [
        {
          id: "app-1",
          pointRecordId: "rec-2",
          studentId: "stu-1",
          reason: "Sudah izin resmi",
          evidenceUrl: null,
          status: "APPROVED",
          reviewedByUserId: "u-wakil",
          reviewNotes: "Disetujui",
          reviewedAt: "2026-08-11T00:00:00.000Z",
          createdAt: "2026-08-10T00:00:00.000Z",
          updatedAt: "2026-08-11T00:00:00.000Z",
          student: {
            id: "stu-1",
            nis: "2026001",
            fullName: "Aulia Putri",
            enrollments: [{ isActive: true, classRoom: { id: "cls-1", name: "XI RPL 1" } }],
          },
          pointRecord: {
            id: "rec-2",
            type: "VIOLATION",
            pointsSnapshot: 10,
            occurredAt: "2026-08-09T00:00:00.000Z",
            notes: null,
            status: "REJECTED",
            category: { id: "cat-2", code: "VIO-01", name: "Terlambat" },
          },
          reviewedByUser: {
            id: "u-wakil",
            username: "wakil_siti",
            roleCode: "WAKIL_KEPALA_SEKOLAH",
            teacherStaff: [{ fullName: "Dra. Siti Aminah" }],
            student: null,
          },
        },
      ],
      error: null,
    });

    const appRes = await epoinAppealsGet(appealsReq);
    const appJson = await appRes.json();

    expect(appRes.status).toBe(200);
    expect(appJson.data[0].reviewedByUsername).toBe("wakil_siti");
    expect(appJson.data[0].reviewedByUser).toEqual({
      id: "u-wakil",
      username: "wakil_siti",
      roleCode: "WAKIL_KEPALA_SEKOLAH",
      displayName: "Dra. Siti Aminah",
    });
  });

  it("aggregates monthlyBySubject from SUBJECT-scoped sessions in getAttendanceAnalytics", async () => {
    const req = await makeAuthedRequest(
      "http://localhost:3000/api/v1/attendance/analytics?classRoomId=cls-1",
      {
        roleCode: "ADMIN",
        userId: "admin-1",
      },
    );

    sbMock.queueResult("AttendanceRecord", {
      data: [
        {
          status: "HADIR",
          studentId: "stu-1",
          student: { id: "stu-1", nis: "2026001", fullName: "Aulia Putri" },
          session: {
            scope: "SUBJECT",
            date: "2026-08-12",
            classRoomId: "cls-1",
            semesterId: "sem-1",
            classRoom: { id: "cls-1", name: "XI RPL 1" },
            semester: { number: 1 },
            teachingAssignment: {
              id: "ta-1",
              subject: { id: "sub-1", code: "MTK", name: "Matematika" },
            },
          },
        },
        {
          status: "SAKIT",
          studentId: "stu-2",
          student: { id: "stu-2", nis: "2026002", fullName: "Bima Pratama" },
          session: {
            scope: "SUBJECT",
            date: "2026-08-19",
            classRoomId: "cls-1",
            semesterId: "sem-1",
            classRoom: { id: "cls-1", name: "XI RPL 1" },
            semester: { number: 1 },
            teachingAssignment: {
              id: "ta-1",
              subject: { id: "sub-1", code: "MTK", name: "Matematika" },
            },
          },
        },
        {
          status: "HADIR",
          studentId: "stu-1",
          student: { id: "stu-1", nis: "2026001", fullName: "Aulia Putri" },
          session: {
            scope: "SUBJECT",
            date: "2026-09-03",
            classRoomId: "cls-1",
            semesterId: "sem-1",
            classRoom: { id: "cls-1", name: "XI RPL 1" },
            semester: { number: 1 },
            teachingAssignment: {
              id: "ta-2",
              subject: { id: "sub-2", code: "PBO", name: "Pemrograman Berorientasi Objek" },
            },
          },
        },
        {
          status: "ALPHA",
          studentId: "stu-2",
          student: { id: "stu-2", nis: "2026002", fullName: "Bima Pratama" },
          session: {
            scope: "DAILY",
            date: "2026-08-12",
            classRoomId: "cls-1",
            semesterId: "sem-1",
            classRoom: { id: "cls-1", name: "XI RPL 1" },
            semester: { number: 1 },
            teachingAssignment: null,
          },
        },
      ],
      error: null,
    });

    const res = await attendanceAnalyticsGet(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.monthlyBySubject).toEqual([
      {
        monthKey: "2026-09",
        monthLabel: "September 2026",
        subjectCode: "PBO",
        subjectName: "Pemrograman Berorientasi Objek",
        hadir: 1,
        izin: 0,
        sakit: 0,
        alpha: 0,
        total: 1,
        percentage: 100,
      },
      {
        monthKey: "2026-08",
        monthLabel: "Agustus 2026",
        subjectCode: "MTK",
        subjectName: "Matematika",
        hadir: 1,
        izin: 0,
        sakit: 1,
        alpha: 0,
        total: 2,
        percentage: 50,
      },
    ]);
  });
});
