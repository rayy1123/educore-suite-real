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

import {
  SESSION_COOKIE_NAME,
  hashSessionToken,
  signSessionJwt,
} from "@/modules/auth/jwt.service";
import { GET as dashboardSummaryGet } from "@/app/api/v1/dashboard/summary/route";
import { POST as attendanceSessionsPost } from "@/app/api/v1/attendance/sessions/route";
import { POST as attendanceQrPost } from "@/app/api/v1/attendance/qr/route";
import { POST as attendanceQrScanPost } from "@/app/api/v1/attendance/qr/scan/route";
import { GET as attendanceAnalyticsGet } from "@/app/api/v1/attendance/analytics/route";
import { POST as ejournalCreatePost } from "@/app/api/v1/ejournal/route";
import { PATCH as appealReviewPatch } from "@/app/api/v1/epoin/appeals/[id]/review/route";
import {
  GET as classesGet,
  POST as classesPost,
} from "@/app/api/v1/classes/route";
import {
  GET as recapImportGet,
  POST as recapImportPost,
} from "@/app/api/v1/reports/recap-import/route";

describe("Batch 3 Enhancements API Integration Tests", () => {
  beforeAll(() => {
    process.env.AUTH_SECRET =
      "educore-super-secret-jwt-key-32-chars-minimum-2026";
    process.env.DATABASE_URL =
      "postgresql://postgres:postgres@localhost:5432/educore";
  });

  beforeEach(() => {
    vi.clearAllMocks();
    sbMock.reset();
    sbMock.pgQuery.mockReset();
    sbMock.pgQuery.mockResolvedValue({ rows: [] });
  });

  async function mockAuth(params: {
    userId: string;
    username: string;
    roleCode: "ADMIN" | "STAF_TU" | "GURU" | "WAKIL_KEPALA_SEKOLAH" | "SISWA";
    studentId?: string | null;
    teacherId?: string | null;
    allowPermission?: boolean;
  }) {
    const sid = `sid-${params.userId}`;
    const jti = `jti-${params.userId}`;
    const jwt = await signSessionJwt(
      { sid, jti, sub: params.userId, roleCode: params.roleCode },
      3600,
    );

    sbMock.setTableHandler("Session", () => ({
      data: {
        id: sid,
        userId: params.userId,
        tokenHash: hashSessionToken(jti),
        expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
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
      data: params.allowPermission === false ? null : { id: "rp-1" },
      error: null,
    }));

    return jwt;
  }

  it("GuruMapel: dashboard summary returns guruScope with assignedSubjects, assignedClasses, homeroomClassName, and counts", async () => {
    const jwt = await mockAuth({
      userId: "usr-guru-1",
      username: "guru_mtk",
      roleCode: "GURU",
      teacherId: "tch-1",
    });

    sbMock.setTableHandler("Semester", () => ({
      data: {
        id: "sem-1",
        number: 1,
        name: "Ganjil",
        academicYearId: "ay-1",
        academicYear: { name: "2026/2027" },
      },
      error: null,
    }));
    sbMock.setTableHandler("Announcement", () => ({ data: [], error: null }));
    sbMock.setTableHandler("Student", () => ({ data: null, count: 120, error: null }));
    sbMock.setTableHandler("Exam", () => ({ data: null, count: 3, error: null }));
    sbMock.setTableHandler("PointRecord", () => ({ data: [], count: 0, error: null }));
    sbMock.setTableHandler("AuditLog", () => ({ data: [], error: null }));

    const todayIso = new Date().toISOString().slice(0, 10) + "T00:00:00.000Z";
    sbMock.setTableHandler("AttendanceRecord", () => ({
      data: [
        {
          status: "ALPHA",
          student: { fullName: "Budi" },
          session: {
            date: todayIso,
            classRoomId: "cls-1",
            classRoom: { id: "cls-1", name: "X DKV 1" },
          },
        },
        {
          status: "SAKIT",
          student: { fullName: "Siti" },
          session: {
            date: todayIso,
            classRoomId: "cls-1",
            classRoom: { id: "cls-1", name: "X DKV 1" },
          },
        },
      ],
      error: null,
    }));

    sbMock.setTableHandler("TeacherStaff", () => ({
      data: { id: "tch-1", fullName: "Pak Ahmad, S.Pd" },
      error: null,
    }));
    sbMock.setTableHandler("TeachingAssignment", () => ({
      data: [
        {
          id: "ta-1",
          subject: { id: "sub-1", code: "MTK", name: "Matematika" },
          classRoom: { id: "cls-1", name: "X DKV 1", gradeLevel: 10 },
        },
      ],
      error: null,
    }));
    sbMock.setTableHandler("ClassRoom", () => ({
      data: { id: "cls-1", name: "X DKV 1", gradeLevel: 10 },
      error: null,
    }));
    sbMock.setTableHandler("TeachingJournal", () => ({
      data: null,
      count: 7,
      error: null,
    }));

    const req = new NextRequest("http://localhost:3000/api/v1/dashboard/summary", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${jwt}` },
    });
    const res = await dashboardSummaryGet(req);
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json.data.guruScope).toMatchObject({
      teacherId: "tch-1",
      teacherName: "Pak Ahmad, S.Pd",
      homeroomClassName: "X DKV 1",
      assignedSubjects: [{ id: "sub-1", code: "MTK", name: "Matematika" }],
      assignedClasses: [{ id: "cls-1", name: "X DKV 1", gradeLevel: 10 }],
      teachingAssignments: [
        {
          assignmentId: "ta-1",
          subjectId: "sub-1",
          subjectCode: "MTK",
          subjectName: "Matematika",
          classRoomId: "cls-1",
          className: "X DKV 1",
        },
      ],
      weeklySchedule: [],
      myJournalsCount: 7,
      myExamsCount: 3,
    });
    expect(typeof json.data.guruScope.todayIsoDayOfWeek).toBe("number");
    expect(json.data.absenceDetail.totalIzinSakitAlpha).toBe(2);
    expect(json.data.absenceDetail.byClass[0].className).toBe("X DKV 1");
  });

  it("GuruMapel scoping: enforces TeachingAssignment on SUBJECT attendance and E-Journal creation", async () => {
    const jwt = await mockAuth({
      userId: "usr-guru-1",
      username: "guru_mtk",
      roleCode: "GURU",
      teacherId: "tch-1",
    });

    // 1. Attendance SUBJECT without teachingAssignmentId -> 400 VALIDATION_ERROR
    const reqNoAssign = new NextRequest(
      "http://localhost:3000/api/v1/attendance/sessions",
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: `${SESSION_COOKIE_NAME}=${jwt}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          scope: "SUBJECT",
          classRoomId: "11111111-1111-4111-8111-111111111111",
          date: "2026-08-10",
          records: [
            {
              studentId: "22222222-2222-4222-8222-222222222222",
              status: "HADIR",
            },
          ],
        }),
      },
    );
    const resNoAssign = await attendanceSessionsPost(reqNoAssign);
    expect(resNoAssign.status).toBe(400);

    // 2. Attendance SUBJECT with another teacher's TeachingAssignment -> 403 FORBIDDEN
    sbMock.setTableHandler("ClassRoom", () => ({
      data: [{ id: "11111111-1111-4111-8111-111111111111" }],
      error: null,
    }));
    sbMock.queueResult(
      "ClassRoom",
      {
        data: [{ id: "11111111-1111-4111-8111-111111111111" }],
        error: null,
      },
      {
        data: { id: "11111111-1111-4111-8111-111111111111", name: "X RPL 1" },
        error: null,
      },
    );
    sbMock.setTableHandler("Semester", () => ({
      data: { id: "sem-1", number: 1, name: "Ganjil" },
      error: null,
    }));
    sbMock.queueResult(
      "TeachingAssignment",
      {
        data: [{ classRoomId: "11111111-1111-4111-8111-111111111111" }],
        error: null,
      },
      {
        data: {
          id: "33333333-3333-4333-8333-333333333333",
          classRoomId: "11111111-1111-4111-8111-111111111111",
          teacherId: "tch-other",
        },
        error: null,
      },
      {
        data: {
          id: "33333333-3333-4333-8333-333333333333",
          teacherId: "tch-other",
        },
        error: null,
      },
    );

    const reqOtherAssign = new NextRequest(
      "http://localhost:3000/api/v1/attendance/sessions",
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: `${SESSION_COOKIE_NAME}=${jwt}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          scope: "SUBJECT",
          classRoomId: "11111111-1111-4111-8111-111111111111",
          teachingAssignmentId: "33333333-3333-4333-8333-333333333333",
          date: "2026-08-10",
          records: [
            {
              studentId: "22222222-2222-4222-8222-222222222222",
              status: "HADIR",
            },
          ],
        }),
      },
    );
    const resOtherAssign = await attendanceSessionsPost(reqOtherAssign);
    expect(resOtherAssign.status).toBe(403);

    // 3. E-Journal create for another teacher's TeachingAssignment -> 403 FORBIDDEN
    const reqJournal = new NextRequest(
      "http://localhost:3000/api/v1/ejournal/journals",
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: `${SESSION_COOKIE_NAME}=${jwt}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          teachingAssignmentId: "33333333-3333-4333-8333-333333333333",
          date: "2026-08-10",
          topic: "Aljabar Linear",
          learningMethod: "Diskusi",
          absentCount: 0,
        }),
      },
    );
    const resJournal = await ejournalCreatePost(reqJournal);
    expect(resJournal.status).toBe(403);
  });

  it("QrAttendanceToken: creates QR token and allows SISWA scan check-in", async () => {
    const adminJwt = await mockAuth({
      userId: "usr-admin",
      username: "admin",
      roleCode: "ADMIN",
    });

    sbMock.setTableHandler("ClassRoom", () => ({
      data: { id: "11111111-1111-4111-8111-111111111111", name: "X RPL 1" },
      error: null,
    }));
    sbMock.setTableHandler("Semester", () => ({
      data: { id: "sem-1", number: 1, name: "Ganjil" },
      error: null,
    }));
    sbMock.pgQuery.mockResolvedValueOnce({
      rows: [
        {
          id: "qr-1",
          token: "SMKNUSANTARA-QR-ABCDEF123456",
          classRoomId: "11111111-1111-4111-8111-111111111111",
          scope: "DAILY",
          expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
          createdAt: new Date().toISOString(),
        },
      ],
    });

    const createQrReq = new NextRequest(
      "http://localhost:3000/api/v1/attendance/qr",
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: `${SESSION_COOKIE_NAME}=${adminJwt}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          classRoomId: "11111111-1111-4111-8111-111111111111",
          scope: "DAILY",
          expiresInMinutes: 15,
        }),
      },
    );
    const createQrRes = await attendanceQrPost(createQrReq);
    expect(createQrRes.status).toBe(201);
    const createQrJson = await createQrRes.json();
    expect(createQrJson.data.token).toBe("SMKNUSANTARA-QR-ABCDEF123456");
    expect(createQrJson.data.qrDataUrl).toContain("data:image/png;base64,");

    // Now scan as SISWA
    const siswaJwt = await mockAuth({
      userId: "usr-siswa-1",
      username: "2026001",
      roleCode: "SISWA",
      studentId: "stu-1",
    });

    sbMock.setTableHandler("QrAttendanceToken", () => ({
      data: {
        id: "qr-1",
        token: "SMKNUSANTARA-QR-ABCDEF123456",
        classRoomId: "11111111-1111-4111-8111-111111111111",
        semesterId: "sem-1",
        scope: "DAILY",
        teachingAssignmentId: null,
        createdByUserId: "usr-admin",
        expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
        isActive: true,
        classRoom: { id: "11111111-1111-4111-8111-111111111111", name: "X RPL 1" },
      },
      error: null,
    }));
    sbMock.setTableHandler("SchoolSetting", () => ({
      data: {
        id: "default",
        schoolName: "SMK Nusantara Jakarta",
        schoolLatitude: -6.2868493,
        schoolLongitude: 106.8756049,
        attendanceRadiusMeters: 150,
        requireGeofence: false,
        requireFaceVerification: false,
      },
      error: null,
    }));
    sbMock.setTableHandler("ClassEnrollment", () => ({
      data: { id: "enr-1" },
      error: null,
    }));
    sbMock.pgQuery
      .mockResolvedValueOnce({ rows: [{ id: "sess-1" }] })
      .mockResolvedValueOnce({ rows: [{ id: "rec-1" }] })
      .mockResolvedValueOnce({ rows: [] });

    const scanReq = new NextRequest(
      "http://localhost:3000/api/v1/attendance/qr/scan",
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: `${SESSION_COOKIE_NAME}=${siswaJwt}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ token: "SMKNUSANTARA-QR-ABCDEF123456" }),
      },
    );
    const scanRes = await attendanceQrScanPost(scanReq);
    expect(scanRes.status).toBe(200);
    const scanJson = await scanRes.json();
    expect(scanJson.data.status).toBe("HADIR");
    expect(scanJson.data.className).toBe("X RPL 1");
  });

  it("PointAppeal: approving appeal updates record and recomputes netScore & guidanceTier", async () => {
    const adminJwt = await mockAuth({
      userId: "usr-admin",
      username: "admin",
      roleCode: "ADMIN",
    });

    sbMock.queueResult(
      "PointAppeal",
      {
        data: {
          id: "app-1",
          pointRecordId: "pr-1",
          studentId: "stu-1",
          status: "PENDING",
          pointRecord: {
            id: "pr-1",
            studentId: "stu-1",
            academicYearId: "ay-1",
            type: "VIOLATION",
            pointsSnapshot: 30,
            status: "APPROVED",
            category: { name: "Terlambat" },
          },
          student: { id: "stu-1", userId: "usr-stu-1", fullName: "Budi" },
        },
        error: null,
      },
      {
        data: { id: "app-1", status: "APPROVED" },
        error: null,
      },
    );

    sbMock.pgQuery
      .mockResolvedValueOnce({ rows: [] }) // UPDATE PointAppeal
      .mockResolvedValueOnce({ rows: [] }) // UPDATE PointRecord -> REJECTED
      .mockResolvedValueOnce({
        rows: [
          { type: "ACHIEVEMENT", pointsSnapshot: 60 },
          { type: "VIOLATION", pointsSnapshot: 5 },
        ],
      }) // computeStudentAcademicYearSummary
      .mockResolvedValueOnce({ rows: [] }) // SELECT open SanctionCase
      .mockResolvedValueOnce({ rows: [] }) // INSERT Notification
      .mockResolvedValueOnce({ rows: [] }); // INSERT AuditLog

    const req = new NextRequest(
      "http://localhost:3000/api/v1/epoin/appeals/app-1/review",
      {
        method: "PATCH",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: `${SESSION_COOKIE_NAME}=${adminJwt}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          status: "APPROVED",
          reviewNotes: "Bukti surat izin valid",
        }),
      },
    );
    const res = await appealReviewPatch(req, {
      params: Promise.resolve({ id: "app-1" }),
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.appeal.status).toBe("APPROVED");
    expect(json.data.epoinSummary.netScore).toBe(55);
    expect(json.data.epoinSummary.guidanceTier).toBe("TELADAN");
  });

  it("ClassManagement & Attendance Analytics absenceDetail", async () => {
    const adminJwt = await mockAuth({
      userId: "usr-admin",
      username: "admin",
      roleCode: "ADMIN",
    });

    sbMock.setTableHandler("ClassRoom", () => ({
      data: [
        {
          id: "cls-1",
          name: "X RPL 1",
          gradeLevel: 10,
          major: { id: "maj-1", code: "RPL", name: "RPL" },
          academicYear: { id: "ay-1", name: "2026/2027", isActive: true },
          homeroomTeacher: null,
          enrollments: [{ id: "e-1", isActive: true }],
        },
      ],
      error: null,
    }));

    const listReq = new NextRequest("http://localhost:3000/api/v1/classes", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${adminJwt}` },
    });
    const listRes = await classesGet(listReq);
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.data).toHaveLength(1);
    expect(listJson.data[0].name).toBe("X RPL 1");

    // Create ClassRoom
    sbMock.setTableHandler("AcademicYear", () => ({
      data: { id: "11111111-1111-4111-8111-111111111111" },
      error: null,
    }));
    sbMock.setTableHandler("Major", () => ({
      data: { id: "22222222-2222-4222-8222-222222222222" },
      error: null,
    }));
    sbMock.queueResult(
      "ClassRoom",
      { data: null, error: null },
      {
        data: { id: "cls-new", name: "X RPL 2", gradeLevel: 10 },
        error: null,
      },
    );
    sbMock.pgQuery
      .mockResolvedValueOnce({ rows: [{ id: "cls-new" }] })
      .mockResolvedValueOnce({ rows: [] });

    const createReq = new NextRequest("http://localhost:3000/api/v1/classes", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
        cookie: `${SESSION_COOKIE_NAME}=${adminJwt}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        name: "X RPL 2",
        gradeLevel: 10,
        majorId: "22222222-2222-4222-8222-222222222222",
        academicYearId: "11111111-1111-4111-8111-111111111111",
      }),
    });
    const createRes = await classesPost(createReq);
    expect(createRes.status).toBe(201);

    // Attendance analytics absenceDetail ranking
    sbMock.setTableHandler("AttendanceRecord", () => ({
      data: [
        {
          status: "ALPHA",
          studentId: "stu-1",
          student: { id: "stu-1", nis: "101", fullName: "Budi" },
          session: {
            classRoomId: "cls-1",
            semesterId: "sem-1",
            classRoom: { id: "cls-1", name: "X DKV 1" },
            semester: { number: 1 },
          },
        },
        {
          status: "SAKIT",
          studentId: "stu-2",
          student: { id: "stu-2", nis: "102", fullName: "Siti" },
          session: {
            classRoomId: "cls-1",
            semesterId: "sem-1",
            classRoom: { id: "cls-1", name: "X DKV 1" },
            semester: { number: 1 },
          },
        },
      ],
      error: null,
    }));

    const analyticsReq = new NextRequest(
      "http://localhost:3000/api/v1/attendance/analytics",
      {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${adminJwt}` },
      },
    );
    const analyticsRes = await attendanceAnalyticsGet(analyticsReq);
    expect(analyticsRes.status).toBe(200);
    const analyticsJson = await analyticsRes.json();
    expect(analyticsJson.data.absenceDetail.totalIzinSakitAlpha).toBe(2);
    expect(analyticsJson.data.absenceDetail.byClass[0].className).toBe("X DKV 1");
  });

  it("PaperRecapImport: GET template, POST dryRun preview, and POST commit for ADMIN/STAF_TU", async () => {
    const guruJwt = await mockAuth({
      userId: "usr-guru",
      username: "guru",
      roleCode: "GURU",
      teacherId: "tch-1",
    });

    const forbiddenReq = new NextRequest(
      "http://localhost:3000/api/v1/reports/recap-import?template=attendance",
      {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${guruJwt}` },
      },
    );
    const forbiddenRes = await recapImportGet(forbiddenReq);
    expect(forbiddenRes.status).toBe(403);

    const tuJwt = await mockAuth({
      userId: "usr-tu",
      username: "staf_tu",
      roleCode: "STAF_TU",
    });

    const tplReq = new NextRequest(
      "http://localhost:3000/api/v1/reports/recap-import?template=epoin",
      {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${tuJwt}` },
      },
    );
    const tplRes = await recapImportGet(tplReq);
    expect(tplRes.status).toBe(200);
    const csvText = await tplRes.text();
    expect(csvText).toContain("nis,categoryCode,occurredAt,notes");

    // Dry run ATTENDANCE CSV
    const attCsv = new File(
      ["nis,status,date,notes\n2026101,SAKIT,2026-08-10,Demam\n"],
      "rekap-absen.csv",
      { type: "text/csv" },
    );
    const dryForm = new FormData();
    dryForm.append("file", attCsv);

    const dryReq = new NextRequest(
      "http://localhost:3000/api/v1/reports/recap-import?dryRun=true",
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: `${SESSION_COOKIE_NAME}=${tuJwt}`,
        },
        body: dryForm,
      },
    );
    const dryRes = await recapImportPost(dryReq);
    expect(dryRes.status).toBe(200);
    const dryJson = await dryRes.json();
    expect(dryJson.data.detectedType).toBe("ATTENDANCE");
    expect(dryJson.data.validCount).toBe(1);
    expect(dryJson.data.errorCount).toBe(0);

    // Commit EPOIN CSV
    sbMock.setTableHandler("Student", () => ({
      data: [{ id: "stu-101", nis: "2026101" }],
      error: null,
    }));
    sbMock.setTableHandler("PointCategory", () => ({
      data: [{ id: "cat-1", code: "ACH-01", type: "ACHIEVEMENT", points: 25 }],
      error: null,
    }));
    sbMock.setTableHandler("PointRecord", () => ({ data: [], error: null }));
    sbMock.setTableHandler("AuditLog", () => ({ data: null, error: null }));

    const epoinCsv = new File(
      ["nis,categoryCode,occurredAt,notes\n2026101,ACH-01,2026-08-10,Juara 1\n"],
      "rekap-epoin.csv",
      { type: "text/csv" },
    );
    const commitForm = new FormData();
    commitForm.append("file", epoinCsv);

    const commitReq = new NextRequest(
      "http://localhost:3000/api/v1/reports/recap-import?dryRun=false",
      {
        method: "POST",
        headers: {
          host: "localhost:3000",
          origin: "http://localhost:3000",
          cookie: `${SESSION_COOKIE_NAME}=${tuJwt}`,
        },
        body: commitForm,
      },
    );
    const commitRes = await recapImportPost(commitReq);
    expect(commitRes.status).toBe(201);
    const commitJson = await commitRes.json();
    expect(commitJson.data.detectedType).toBe("EPOIN");
    expect(commitJson.data.processedCount).toBe(1);
  });
});
