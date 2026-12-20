import { TokenVerifier } from "livekit-server-sdk";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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

import { POST as mediaTokenPost } from "@/app/api/v1/cbt/proctoring/rooms/[roomId]/media-token/route";
import { POST as mediaEventsPost } from "@/app/api/v1/cbt/proctoring/rooms/[roomId]/media-events/route";
import {
  SESSION_COOKIE_NAME,
  hashSessionToken,
  signSessionJwt,
} from "@/modules/auth/jwt.service";
import {
  proctoringMediaTokenRateLimiter,
  proctoringScreenShareEventRateLimiter,
} from "@/modules/auth/rate-limit";

const ROOM_1 = "11111111-1111-4111-8111-111111111111";
const EVENT_1 = "22222222-2222-4222-8222-222222222222";
const EXAM_1 = "33333333-3333-4333-8333-333333333333";
const STU_1 = "44444444-4444-4444-8444-444444444444";
const STU_OTHER = "77777777-7777-4777-8777-777777777777";
const TEACHER_1 = "55555555-5555-4555-8555-555555555555";
const TEACHER_2 = "66666666-6666-4666-8666-666666666666";

describe("EduCore Exam Proctoring Phase 3 Media API Integration Tests", () => {
  let siswaToken: string;
  let siswaOtherToken: string;
  let guru1Token: string;
  let guru2Token: string;
  let wakasekToken: string;

  const siswaJti = "jti-p3-siswa";
  const siswaOtherJti = "jti-p3-siswa-other";
  const guru1Jti = "jti-p3-g1";
  const guru2Jti = "jti-p3-g2";
  const wakasekJti = "jti-p3-wakasek";

  beforeAll(async () => {
    siswaToken = await signSessionJwt(
      { sid: "sess-p3-s", jti: siswaJti, sub: "u-s1", roleCode: "SISWA" },
      3600,
    );
    siswaOtherToken = await signSessionJwt(
      {
        sid: "sess-p3-s-other",
        jti: siswaOtherJti,
        sub: "u-s-other",
        roleCode: "SISWA",
      },
      3600,
    );
    guru1Token = await signSessionJwt(
      { sid: "sess-p3-g1", jti: guru1Jti, sub: "u-g1", roleCode: "GURU" },
      3600,
    );
    guru2Token = await signSessionJwt(
      { sid: "sess-p3-g2", jti: guru2Jti, sub: "u-g2", roleCode: "GURU" },
      3600,
    );
    wakasekToken = await signSessionJwt(
      {
        sid: "sess-p3-w",
        jti: wakasekJti,
        sub: "u-w1",
        roleCode: "WAKIL_KEPALA_SEKOLAH",
      },
      3600,
    );
  });

  beforeEach(() => {
    vi.clearAllMocks();
    sbMock.reset();
    proctoringMediaTokenRateLimiter.reset();
    proctoringScreenShareEventRateLimiter.reset();
    process.env.LIVEKIT_URL = "wss://livekit.staging.local";
    process.env.LIVEKIT_API_KEY = "lk_int_test_key";
    process.env.LIVEKIT_API_SECRET =
      "lk_int_test_secret_at_least_32_characters_long!!";

    sbMock.setTableHandler("RolePermission", () => ({
      data: { id: "perm-cbt-read" },
      error: null,
    }));
  });

  afterAll(() => {
    delete process.env.LIVEKIT_URL;
    delete process.env.LIVEKIT_API_KEY;
    delete process.env.LIVEKIT_API_SECRET;
  });

  function mockAuthAs(
    role:
      | "SISWA"
      | "SISWA_OUTSIDE_ROSTER"
      | "GURU_1"
      | "GURU_2"
      | "WAKIL_KEPALA_SEKOLAH",
  ) {
    if (role === "SISWA" || role === "SISWA_OUTSIDE_ROSTER") {
      const isPrimary = role === "SISWA";
      sbMock.setTableHandler("Session", () => ({
        data: {
          id: isPrimary ? "sess-p3-s" : "sess-p3-s-other",
          revokedAt: null,
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          tokenHash: hashSessionToken(isPrimary ? siswaJti : siswaOtherJti),
          user: {
            id: isPrimary ? "u-s1" : "u-s-other",
            username: isPrimary ? "2026001" : "2026999",
            roleCode: "SISWA",
            isActive: true,
            deletedAt: null,
            student: { id: isPrimary ? STU_1 : STU_OTHER },
            teacherStaff: null,
          },
        },
        error: null,
      }));
      return;
    }

    if (role === "WAKIL_KEPALA_SEKOLAH") {
      sbMock.setTableHandler("Session", () => ({
        data: {
          id: "sess-p3-w",
          revokedAt: null,
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          tokenHash: hashSessionToken(wakasekJti),
          user: {
            id: "u-w1",
            username: "wakasek",
            roleCode: "WAKIL_KEPALA_SEKOLAH",
            isActive: true,
            deletedAt: null,
            student: null,
            teacherStaff: { id: TEACHER_2 },
          },
        },
        error: null,
      }));
      return;
    }

    const isG1 = role === "GURU_1";
    sbMock.setTableHandler("Session", () => ({
      data: {
        id: isG1 ? "sess-p3-g1" : "sess-p3-g2",
        revokedAt: null,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        tokenHash: hashSessionToken(isG1 ? guru1Jti : guru2Jti),
        user: {
          id: isG1 ? "u-g1" : "u-g2",
          username: isG1 ? "budi" : "ratna",
          roleCode: "GURU",
          isActive: true,
          deletedAt: null,
          student: null,
          teacherStaff: { id: isG1 ? TEACHER_1 : TEACHER_2 },
        },
      },
      error: null,
    }));
  }

  function makeReq(
    url: string,
    role:
      | "SISWA"
      | "SISWA_OUTSIDE_ROSTER"
      | "GURU_1"
      | "GURU_2"
      | "WAKIL_KEPALA_SEKOLAH",
    body?: unknown,
    origin = "http://localhost:3000",
  ) {
    const token =
      role === "SISWA"
        ? siswaToken
        : role === "SISWA_OUTSIDE_ROSTER"
          ? siswaOtherToken
          : role === "GURU_1"
            ? guru1Token
            : role === "GURU_2"
              ? guru2Token
              : wakasekToken;
    return new NextRequest(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: origin,
        Cookie: `${SESSION_COOKIE_NAME}=${token}`,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }

  function mockRoom(status: "ONGOING" | "CLOSED" = "ONGOING") {
    sbMock.setTableHandler("ExamRoom", () => ({
      data: {
        id: ROOM_1,
        examEventId: EVENT_1,
        code: "R-01",
        name: "Lab RPL 1",
        event: {
          id: EVENT_1,
          title: "PAS RPL",
          status,
          startsAt: new Date(Date.now() - 600_000).toISOString(),
          endsAt: new Date(Date.now() + 3_600_000).toISOString(),
          eventExams: [{ examId: EXAM_1 }],
        },
        proctors: [
          {
            teacherId: TEACHER_1,
            teacher: { id: TEACHER_1, fullName: "Budi Santoso" },
          },
        ],
        students: [
          {
            studentId: STU_1,
            participantNumber: "01",
            student: { id: STU_1, fullName: "Naufal Hidayat" },
          },
        ],
      },
      error: null,
    }));
  }

  it("issues publish-only token for SISWA and subscribe-only token for assigned GURU_1", async () => {
    mockRoom("ONGOING");
    sbMock.setTableHandler("ExamAttempt", () => ({
      data: [
        {
          id: "att-1",
          examId: EXAM_1,
          examRoomId: ROOM_1,
          status: "IN_PROGRESS",
          expiresAt: new Date(Date.now() + 1_800_000).toISOString(),
        },
      ],
      error: null,
    }));

    mockAuthAs("SISWA");
    const sRes = await mediaTokenPost(
      makeReq(
        `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/media-token`,
        "SISWA",
        {},
      ),
      { params: Promise.resolve({ roomId: ROOM_1 }) },
    );
    expect(sRes.status).toBe(200);
    const sJson = await sRes.json();
    expect(sJson.data.configured).toBe(true);
    expect(sJson.data.role).toBe("STUDENT");

    const verifier = new TokenVerifier(
      process.env.LIVEKIT_API_KEY!,
      process.env.LIVEKIT_API_SECRET!,
    );
    const sClaims = await verifier.verify(sJson.data.token);
    expect(sClaims.video?.canSubscribe).toBe(false);
    expect(sClaims.video?.canPublishSources).toEqual(["screen_share"]);

    mockAuthAs("GURU_1");
    const gRes = await mediaTokenPost(
      makeReq(
        `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/media-token`,
        "GURU_1",
        {},
      ),
      { params: Promise.resolve({ roomId: ROOM_1 }) },
    );
    expect(gRes.status).toBe(200);
    const gJson = await gRes.json();
    expect(gJson.data.role).toBe("PROCTOR");
    const gClaims = await verifier.verify(gJson.data.token);
    expect(gClaims.video?.canPublish).toBe(false);
    expect(gClaims.video?.canSubscribe).toBe(true);
  });

  it("denies GURU_2 (other room) and WAKASEK (unassigned proctor), and rejects CLOSED event", async () => {
    mockRoom("ONGOING");

    mockAuthAs("GURU_2");
    expect(
      (
        await mediaTokenPost(
          makeReq(
            `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/media-token`,
            "GURU_2",
            {},
          ),
          { params: Promise.resolve({ roomId: ROOM_1 }) },
        )
      ).status,
    ).toBe(403);

    mockAuthAs("WAKIL_KEPALA_SEKOLAH");
    expect(
      (
        await mediaTokenPost(
          makeReq(
            `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/media-token`,
            "WAKIL_KEPALA_SEKOLAH",
            {},
          ),
          { params: Promise.resolve({ roomId: ROOM_1 }) },
        )
      ).status,
    ).toBe(403);

    mockRoom("CLOSED");
    mockAuthAs("GURU_1");
    expect(
      (
        await mediaTokenPost(
          makeReq(
            `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/media-token`,
            "GURU_1",
            {},
          ),
          { params: Promise.resolve({ roomId: ROOM_1 }) },
        )
      ).status,
    ).toBe(409);

    mockRoom("ONGOING");
    mockAuthAs("SISWA_OUTSIDE_ROSTER");
    expect(
      (
        await mediaTokenPost(
          makeReq(
            `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/media-token`,
            "SISWA_OUTSIDE_ROSTER",
            {},
          ),
          { params: Promise.resolve({ roomId: ROOM_1 }) },
        )
      ).status,
    ).toBe(403);
  });

  it("rejects CSRF cross-origin and prevents studentId spoofing / strict body tampering", async () => {
    mockRoom("ONGOING");
    mockAuthAs("SISWA");

    // Cross-origin CSRF rejected
    expect(
      (
        await mediaTokenPost(
          makeReq(
            `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/media-token`,
            "SISWA",
            {},
            "https://evil.example.com",
          ),
          { params: Promise.resolve({ roomId: ROOM_1 }) },
        )
      ).status,
    ).toBe(403);

    // Extra spoof fields rejected by strict Zod schema
    expect(
      (
        await mediaTokenPost(
          makeReq(
            `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/media-token`,
            "SISWA",
            { studentId: STU_OTHER },
          ),
          { params: Promise.resolve({ roomId: ROOM_1 }) },
        )
      ).status,
    ).toBe(400);

    // Student cannot invoke proctor-only stream focus log
    expect(
      (
        await mediaEventsPost(
          makeReq(
            `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/media-events`,
            "SISWA",
            { event: "PROCTOR_OPENED_STREAM", studentId: STU_OTHER },
          ),
          { params: Promise.resolve({ roomId: ROOM_1 }) },
        )
      ).status,
    ).toBe(403);

    // Even if SISWA sends another studentId on SCREEN_SHARE_GRANTED, backend ignores it and writes auth.studentId (STU_1)
    sbMock.setTableHandler("ExamAttempt", () => ({
      data: [{ id: "att-1", examRoomId: ROOM_1, status: "IN_PROGRESS" }],
      error: null,
    }));
    sbMock.pgQuery.mockResolvedValue({ rows: [] });
    const evRes = await mediaEventsPost(
      makeReq(
        `http://localhost:3000/api/v1/cbt/proctoring/rooms/${ROOM_1}/media-events`,
        "SISWA",
        { event: "SCREEN_SHARE_GRANTED", studentId: STU_OTHER },
      ),
      { params: Promise.resolve({ roomId: ROOM_1 }) },
    );
    expect(evRes.status).toBe(201);
    expect(recordAuditLogMock).toHaveBeenCalledWith(
      expect.objectContaining({
        entityId: `${ROOM_1}:${STU_1}`,
      }),
    );
  });
});
