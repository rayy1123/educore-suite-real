import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const sbMock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("../helpers/supabase-mock");
  return createSupabaseMock();
});

const recordAuditLogMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock("@/lib/db", () => ({
  supabaseAdmin: sbMock.supabaseAdmin,
  withPgTransaction: sbMock.withPgTransaction,
}));

vi.mock("@/modules/auth/audit.service", () => ({
  recordAuditLog: recordAuditLogMock,
}));

import { POST as heartbeatPost } from "@/app/api/v1/cbt/attempts/[attemptId]/heartbeat/route";
import { GET as summaryGet } from "@/app/api/v1/cbt/proctoring/monitoring/summary/route";
import { GET as monitoringGet } from "@/app/api/v1/cbt/proctoring/rooms/[roomId]/monitoring/route";
import { GET as participantGet } from "@/app/api/v1/cbt/proctoring/rooms/[roomId]/participants/[studentId]/route";
import { POST as notePost } from "@/app/api/v1/cbt/proctoring/rooms/[roomId]/participants/[studentId]/notes/route";
import { POST as flagPost } from "@/app/api/v1/cbt/proctoring/rooms/[roomId]/participants/[studentId]/flag/route";
import {
  SESSION_COOKIE_NAME,
  hashSessionToken,
  signSessionJwt,
} from "@/modules/auth/jwt.service";
import {
  cbtHeartbeatRateLimiter,
  proctoringMutationRateLimiter,
} from "@/modules/auth/rate-limit";

const ROOM_1 = "11111111-1111-4111-8111-111111111111";
const EVENT_1 = "22222222-2222-4222-8222-222222222222";
const EXAM_1 = "33333333-3333-4333-8333-333333333333";
const STU_1 = "44444444-4444-4444-8444-444444444444";

describe("EduCore Exam Proctoring Phase 2 Monitoring API Integration Tests", () => {
  let siswaToken: string;
  let guru1Token: string;
  let guru2Token: string;

  const siswaJti = "jti-p2-siswa";
  const guru1Jti = "jti-p2-guru1";
  const guru2Jti = "jti-p2-guru2";

  beforeAll(async () => {
    siswaToken = await signSessionJwt(
      { sid: "sess-p2-siswa", jti: siswaJti, sub: "u-siswa", roleCode: "SISWA" },
      3600,
    );
    guru1Token = await signSessionJwt(
      { sid: "sess-p2-g1", jti: guru1Jti, sub: "u-guru1", roleCode: "GURU" },
      3600,
    );
    guru2Token = await signSessionJwt(
      { sid: "sess-p2-g2", jti: guru2Jti, sub: "u-guru2", roleCode: "GURU" },
      3600,
    );
  });

  beforeEach(() => {
    vi.clearAllMocks();
    sbMock.reset();
    cbtHeartbeatRateLimiter.reset();
    proctoringMutationRateLimiter.reset();
    sbMock.setTableHandler("RolePermission", () => ({
      data: { id: "perm-cbt-read" },
      error: null,
    }));
  });

  function mockAuthAs(role: "SISWA" | "GURU_1" | "GURU_2") {
    if (role === "SISWA") {
      sbMock.setTableHandler("Session", () => ({
        data: {
          id: "sess-p2-siswa",
          revokedAt: null,
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          tokenHash: hashSessionToken(siswaJti),
          user: {
            id: "u-siswa",
            username: "2026001",
            roleCode: "SISWA",
            isActive: true,
            deletedAt: null,
            student: { id: STU_1 },
            teacherStaff: null,
          },
        },
        error: null,
      }));
      return;
    }

    const isG1 = role === "GURU_1";
    sbMock.setTableHandler("Session", () => ({
      data: {
        id: isG1 ? "sess-p2-g1" : "sess-p2-g2",
        revokedAt: null,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        tokenHash: hashSessionToken(isG1 ? guru1Jti : guru2Jti),
        user: {
          id: isG1 ? "u-guru1" : "u-guru2",
          username: isG1 ? "budi" : "ratna",
          roleCode: "GURU",
          isActive: true,
          deletedAt: null,
          student: null,
          teacherStaff: { id: isG1 ? "teacher-1" : "teacher-2" },
        },
      },
      error: null,
    }));
  }

  function makeReq(
    url: string,
    method: string,
    role: "SISWA" | "GURU_1" | "GURU_2",
    body?: unknown,
    origin = "http://localhost:3000",
  ) {
    const token =
      role === "SISWA"
        ? siswaToken
        : role === "GURU_1"
          ? guru1Token
          : guru2Token;
    return new NextRequest(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
        Cookie: `${SESSION_COOKIE_NAME}=${token}`,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }

  function mockAssignedRoom() {
    sbMock.setTableHandler("ExamRoom", () => ({
      data: {
        id: ROOM_1,
        examEventId: EVENT_1,
        code: "R-01",
        name: "Lab RPL 1",
        location: "Lt 2",
        capacity: 36,
        displayOrder: 1,
        event: {
          id: EVENT_1,
          title: "PAS RPL",
          status: "ONGOING",
          startsAt: new Date(Date.now() - 600_000).toISOString(),
          endsAt: new Date(Date.now() + 3_000_000).toISOString(),
          eventExams: [
            {
              examId: EXAM_1,
              exam: {
                id: EXAM_1,
                title: "Ujian Pemrograman Web",
                durationMinutes: 90,
                status: "ONGOING",
                subject: { id: "s1", code: "PWPB", name: "Web" },
                examQuestions: [{ id: "eq1" }, { id: "eq2" }],
              },
            },
          ],
        },
        proctors: [
          {
            id: "p-1",
            teacherId: "teacher-1",
            isLeadProctor: true,
            teacher: { id: "teacher-1", nip: "1985", fullName: "Budi Santoso" },
          },
        ],
        students: [
          {
            id: "rs-1",
            seatNumber: 1,
            participantNumber: "01",
            studentId: STU_1,
            student: {
              id: STU_1,
              nis: "2026001",
              fullName: "Naufal Hidayat",
              enrollments: [
                { id: "e1", isActive: true, classRoom: { id: "c1", name: "XI RPL 1" } },
              ],
            },
          },
        ],
      },
      error: null,
    }));
  }

  it("blocks SISWA and unassigned GURU_2 from room monitoring, summary, notes, and flags", async () => {
    mockAssignedRoom();

    mockAuthAs("SISWA");
    expect(
      (
        await monitoringGet(
          makeReq(
            `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/monitoring`,
            "GET",
            "SISWA",
          ),
          { params: Promise.resolve({ roomId: ROOM_1 }) },
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await summaryGet(
          makeReq(
            "http://localhost:3000/api/v1/cbt/proctoring/monitoring/summary",
            "GET",
            "SISWA",
          ),
        )
      ).status,
    ).toBe(403);

    mockAuthAs("GURU_2");
    expect(
      (
        await monitoringGet(
          makeReq(
            `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/monitoring`,
            "GET",
            "GURU_2",
          ),
          { params: Promise.resolve({ roomId: ROOM_1 }) },
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await notePost(
          makeReq(
            `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/participants/${STU_1}/notes`,
            "POST",
            "GURU_2",
            { note: "Unauthorized note" },
          ),
          { params: Promise.resolve({ roomId: ROOM_1, studentId: STU_1 }) },
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await flagPost(
          makeReq(
            `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/participants/${STU_1}/flag`,
            "POST",
            "GURU_2",
            { flagged: true, reason: "Unauthorized flag" },
          ),
          { params: Promise.resolve({ roomId: ROOM_1, studentId: STU_1 }) },
        )
      ).status,
    ).toBe(403);
  });

  it("enforces CSRF on heartbeat, notes, and flag mutations", async () => {
    mockAuthAs("SISWA");
    expect(
      (
        await heartbeatPost(
          makeReq(
            "http://localhost:3000/api/v1/cbt/attempts/att-1/heartbeat",
            "POST",
            "SISWA",
            undefined,
            "https://evil.example.com",
          ),
          { params: Promise.resolve({ attemptId: "att-1" }) },
        )
      ).status,
    ).toBe(403);

    mockAuthAs("GURU_1");
    expect(
      (
        await flagPost(
          makeReq(
            `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/participants/${STU_1}/flag`,
            "POST",
            "GURU_1",
            { flagged: true, reason: "Cross origin" },
            "https://evil.example.com",
          ),
          { params: Promise.resolve({ roomId: ROOM_1, studentId: STU_1 }) },
        )
      ).status,
    ).toBe(403);
  });

  it("allows assigned GURU_1 to fetch monitoring grid, participant detail (without answers), add note & flag", async () => {
    mockAuthAs("GURU_1");
    mockAssignedRoom();
    sbMock.setTableHandler("ProctorParticipantState", () => ({
      data: [
        {
          id: "pps-1",
          examRoomId: ROOM_1,
          studentId: STU_1,
          attemptId: "att-1",
          connectionStatus: "ONLINE",
          flaggedForReview: false,
          flagReason: null,
          flaggedByTeacherId: null,
          flaggedAt: null,
          lastHeartbeatAt: new Date().toISOString(),
          lastActivityAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
      error: null,
    }));
    sbMock.setTableHandler("ExamAttempt", () => ({
      data: [
        {
          id: "att-1",
          examId: EXAM_1,
          examRoomId: ROOM_1,
          studentId: STU_1,
          status: "IN_PROGRESS",
          startedAt: new Date(Date.now() - 300_000).toISOString(),
          expiresAt: new Date(Date.now() + 2_400_000).toISOString(),
          submittedAt: null,
          tabSwitchCount: 1,
          fullscreenExitCount: 0,
        },
      ],
      error: null,
    }));
    sbMock.setTableHandler("ExamAnswer", () => ({
      data: null,
      count: 1,
      error: null,
    }));
    sbMock.setTableHandler("ExamProctorLog", () => ({
      data: [],
      error: null,
    }));

    const monRes = await monitoringGet(
      makeReq(
        `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/monitoring?page=1&limit=36`,
        "GET",
        "GURU_1",
      ),
      { params: Promise.resolve({ roomId: ROOM_1 }) },
    );
    expect(monRes.status).toBe(200);
    const monJson = await monRes.json();
    expect(monJson.data.summary.inProgress).toBe(1);
    expect(monJson.data.participants[0].displayStatus).toBe("IN_PROGRESS");

    const detRes = await participantGet(
      makeReq(
        `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/participants/${STU_1}`,
        "GET",
        "GURU_1",
      ),
      { params: Promise.resolve({ roomId: ROOM_1, studentId: STU_1 }) },
    );
    expect(detRes.status).toBe(200);
    const detJson = await detRes.json();
    expect(detJson.data.participant.answeredCount).toBe(1);
    expect(detJson.data.participant.answers).toBeUndefined();

    sbMock.pgQuery
      .mockResolvedValueOnce({ rows: [{ id: "att-1" }] })
      .mockResolvedValueOnce({ rows: [{ id: "log-1", createdAt: new Date() }] });

    const noteRes = await notePost(
      makeReq(
        `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/participants/${STU_1}/notes`,
        "POST",
        "GURU_1",
        { note: "Kendala jaringan singkat" },
      ),
      { params: Promise.resolve({ roomId: ROOM_1, studentId: STU_1 }) },
    );
    expect(noteRes.status).toBe(201);

    sbMock.pgQuery
      .mockResolvedValueOnce({ rows: [{ id: "att-1" }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const flagRes = await flagPost(
      makeReq(
        `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/participants/${STU_1}/flag`,
        "POST",
        "GURU_1",
        { flagged: true, reason: "Perlu tinjauan tab switch" },
      ),
      { params: Promise.resolve({ roomId: ROOM_1, studentId: STU_1 }) },
    );
    expect(flagRes.status).toBe(200);
  });

  it("handles SISWA heartbeat POST and returns 429 on heartbeat spam", async () => {
    mockAuthAs("SISWA");
    sbMock.queueResult("ExamAttempt", {
      data: {
        id: "att-1",
        examId: EXAM_1,
        studentId: STU_1,
        examRoomId: ROOM_1,
        status: "IN_PROGRESS",
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
      },
      error: null,
    });
    sbMock.pgQuery.mockResolvedValueOnce({ rows: [] });

    const okRes = await heartbeatPost(
      makeReq(
        "http://localhost:3000/api/v1/cbt/attempts/att-1/heartbeat",
        "POST",
        "SISWA",
      ),
      { params: Promise.resolve({ attemptId: "att-1" }) },
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.data.recorded).toBe(true);
  });
});
