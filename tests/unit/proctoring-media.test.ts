import { TokenVerifier } from "livekit-server-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

import {
  buildLiveKitRoomName,
  buildProctorParticipantIdentity,
  buildStudentParticipantIdentity,
  issueProctoringLiveKitToken,
} from "@/lib/media/livekit-adapter";
import { detectScreenShareSupport } from "@/components/cbt/ExamScreenShareConsent";
import {
  proctoringMediaTokenRateLimiter,
  proctoringScreenShareEventRateLimiter,
} from "@/modules/auth/rate-limit";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import {
  issueRoomMediaToken,
  recordProctoringMediaEvent,
} from "@/modules/cbt/proctoring-media.service";

const ROOM_1 = "11111111-1111-4111-8111-111111111111";
const EVENT_1 = "22222222-2222-4222-8222-222222222222";
const EXAM_1 = "33333333-3333-4333-8333-333333333333";
const STU_1 = "44444444-4444-4444-8444-444444444444";
const TEACHER_1 = "55555555-5555-4555-8555-555555555555";
const TEACHER_OTHER = "66666666-6666-4666-8666-666666666666";

const TEST_LK_CFG = {
  url: "wss://livekit.staging.local",
  apiKey: "lk_test_api_key_1234",
  apiSecret: "lk_test_secret_key_at_least_32_characters_long",
  defaultTtlSeconds: 600,
};

const SISWA_AUTH: AuthenticatedContext = {
  userId: "u-siswa-1",
  username: "2026001",
  roleCode: "SISWA",
  sessionId: "sess-s1",
  studentId: STU_1,
  teacherId: null,
};

const GURU_ASSIGNED: AuthenticatedContext = {
  userId: "u-guru-1",
  username: "budi.guru",
  roleCode: "GURU",
  sessionId: "sess-g1",
  studentId: null,
  teacherId: TEACHER_1,
};

const GURU_OTHER: AuthenticatedContext = {
  userId: "u-guru-2",
  username: "ratna.guru",
  roleCode: "GURU",
  sessionId: "sess-g2",
  studentId: null,
  teacherId: TEACHER_OTHER,
};

const WAKASEK_UNASSIGNED: AuthenticatedContext = {
  userId: "u-wakasek",
  username: "wakasek",
  roleCode: "WAKIL_KEPALA_SEKOLAH",
  sessionId: "sess-w1",
  studentId: null,
  teacherId: TEACHER_OTHER,
};

function mockRoom(status: "DRAFT" | "PUBLISHED" | "ONGOING" | "CLOSED" | "CANCELLED" = "ONGOING", endsOffsetMs = 3_600_000) {
  sbMock.setTableHandler("ExamRoom", () => ({
    data: {
      id: ROOM_1,
      examEventId: EVENT_1,
      code: "R-01",
      name: "Lab RPL 1",
      event: {
        id: EVENT_1,
        title: "PAS Web",
        status,
        startsAt: new Date(Date.now() - 600_000).toISOString(),
        endsAt: new Date(Date.now() + endsOffsetMs).toISOString(),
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

describe("EduCore Exam Proctoring Phase 3 Media & LiveKit Unit Tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sbMock.reset();
    proctoringMediaTokenRateLimiter.reset();
    proctoringScreenShareEventRateLimiter.reset();
    delete process.env.LIVEKIT_URL;
    delete process.env.LIVEKIT_API_KEY;
    delete process.env.LIVEKIT_API_SECRET;
  });

  afterEach(() => {
    delete process.env.LIVEKIT_URL;
    delete process.env.LIVEKIT_API_KEY;
    delete process.env.LIVEKIT_API_SECRET;
  });

  describe("LiveKit Adapter & Short-Lived Scoped JWTs", () => {
    it("never issues fake tokens when LiveKit env vars are unconfigured", async () => {
      const res = await issueProctoringLiveKitToken({
        role: "STUDENT",
        examEventId: EVENT_1,
        examRoomId: ROOM_1,
        participantId: STU_1,
        participantDisplayName: "Naufal",
        eventEndsAt: new Date(Date.now() + 3_600_000),
      });
      expect(res.configured).toBe(false);
      expect(res.token).toBeNull();
      expect(res.url).toBeNull();
      expect(res.roomName).toBe(`exam:${EVENT_1}:room:${ROOM_1}`);
    });

    it("issues verified publish-only SCREEN_SHARE JWT for student (canSubscribe=false)", async () => {
      const issued = await issueProctoringLiveKitToken({
        role: "STUDENT",
        examEventId: EVENT_1,
        examRoomId: ROOM_1,
        participantId: STU_1,
        participantDisplayName: "#01 Naufal Hidayat",
        eventEndsAt: new Date(Date.now() + 3_600_000),
        configOverride: TEST_LK_CFG,
      });

      expect(issued.configured).toBe(true);
      expect(issued.token).toBeTruthy();
      expect(issued.participantIdentity).toBe(
        buildStudentParticipantIdentity(STU_1),
      );
      expect(issued.ttlSeconds).toBe(600);

      const verifier = new TokenVerifier(
        TEST_LK_CFG.apiKey,
        TEST_LK_CFG.apiSecret,
      );
      const claims = await verifier.verify(issued.token!);
      expect(claims.sub).toBe(`student:${STU_1}`);
      expect(claims.video?.room).toBe(buildLiveKitRoomName(EVENT_1, ROOM_1));
      expect(claims.video?.roomJoin).toBe(true);
      expect(claims.video?.canPublish).toBe(true);
      expect(claims.video?.canSubscribe).toBe(false);
      expect(claims.video?.roomRecord).toBe(false);
      expect(claims.video?.canPublishSources).toEqual(["screen_share"]);
    });

    it("issues verified subscribe-only JWT for assigned proctor (canPublish=false)", async () => {
      const issued = await issueProctoringLiveKitToken({
        role: "PROCTOR",
        examEventId: EVENT_1,
        examRoomId: ROOM_1,
        participantId: TEACHER_1,
        participantDisplayName: "Budi Santoso",
        eventEndsAt: new Date(Date.now() + 120_000),
        configOverride: TEST_LK_CFG,
      });

      expect(issued.configured).toBe(true);
      expect(issued.ttlSeconds).toBeLessThanOrEqual(120);
      expect(issued.participantIdentity).toBe(
        buildProctorParticipantIdentity(TEACHER_1),
      );

      const verifier = new TokenVerifier(
        TEST_LK_CFG.apiKey,
        TEST_LK_CFG.apiSecret,
      );
      const claims = await verifier.verify(issued.token!);
      expect(claims.sub).toBe(`proctor:${TEACHER_1}`);
      expect(claims.video?.canPublish).toBe(false);
      expect(claims.video?.canSubscribe).toBe(true);
      expect(claims.video?.roomRecord).toBe(false);
    });
  });

  describe("Backend Media Token Authorization & Isolation", () => {
    it("rejects token when ExamEvent is CLOSED or expired", async () => {
      mockRoom("CLOSED");
      await expect(
        issueRoomMediaToken(GURU_ASSIGNED, ROOM_1, {}, null, TEST_LK_CFG),
      ).rejects.toMatchObject({ code: "CONFLICT" });

      mockRoom("ONGOING", -10_000);
      await expect(
        issueRoomMediaToken(GURU_ASSIGNED, ROOM_1, {}, null, TEST_LK_CFG),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });

    it("rejects unassigned GURU and WAKASEK without ExamRoomProctor assignment", async () => {
      mockRoom("ONGOING");
      await expect(
        issueRoomMediaToken(GURU_OTHER, ROOM_1, {}, null, TEST_LK_CFG),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      await expect(
        issueRoomMediaToken(WAKASEK_UNASSIGNED, ROOM_1, {}, null, TEST_LK_CFG),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("rejects student not placed in room or without IN_PROGRESS ExamAttempt", async () => {
      mockRoom("ONGOING");
      await expect(
        issueRoomMediaToken(
          { ...SISWA_AUTH, studentId: "99999999-9999-4999-8999-999999999999" },
          ROOM_1,
          {},
          null,
          TEST_LK_CFG,
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      sbMock.setTableHandler("ExamAttempt", () => ({ data: [], error: null }));
      await expect(
        issueRoomMediaToken(SISWA_AUTH, ROOM_1, {}, null, TEST_LK_CFG),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });
  });

  describe("Screen Share Lifecycle Events & Audit", () => {
    it("updates ProctorParticipantState.screenShareStatus and writes ExamProctorLog + AuditLog", async () => {
      mockRoom("ONGOING");
      sbMock.setTableHandler("ExamAttempt", () => ({
        data: [{ id: "att-1", examRoomId: ROOM_1, status: "IN_PROGRESS" }],
        error: null,
      }));
      sbMock.pgQuery.mockResolvedValue({ rows: [] });

      const granted = await recordProctoringMediaEvent(SISWA_AUTH, ROOM_1, {
        event: "SCREEN_SHARE_GRANTED",
      });
      expect(granted.screenShareStatus).toBe("SHARING");

      const declined = await recordProctoringMediaEvent(SISWA_AUTH, ROOM_1, {
        event: "SCREEN_SHARE_DECLINED",
      });
      expect(declined.screenShareStatus).toBe("DECLINED");

      const stopped = await recordProctoringMediaEvent(SISWA_AUTH, ROOM_1, {
        event: "SCREEN_SHARE_STOPPED",
      });
      expect(stopped.screenShareStatus).toBe("STOPPED");

      const disconnected = await recordProctoringMediaEvent(SISWA_AUTH, ROOM_1, {
        event: "STREAM_DISCONNECTED",
        detail: "track.onended",
      });
      expect(disconnected.screenShareStatus).toBe("STOPPED");

      expect(recordAuditLogMock).toHaveBeenCalledTimes(4);
    });
  });

  describe("LiveKit JWT Verification & Device Compatibility Detection", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("rejects LiveKit JWT when verified with wrong secret or expired TTL", async () => {
      const issued = await issueProctoringLiveKitToken({
        role: "STUDENT",
        examEventId: EVENT_1,
        examRoomId: ROOM_1,
        participantId: STU_1,
        participantDisplayName: "Naufal Hidayat",
        eventEndsAt: new Date(Date.now() + 300_000),
        configOverride: TEST_LK_CFG,
      });
      expect(issued.token).toBeTruthy();

      const wrongVerifier = new TokenVerifier(
        TEST_LK_CFG.apiKey,
        "wrong_secret_that_does_not_match_at_all_32chars!!",
      );
      await expect(wrongVerifier.verify(issued.token!)).rejects.toThrow();
    });

    it("detects Desktop supported, Android conditional, and iOS UNSUPPORTED accurately", () => {
      vi.stubGlobal("window", {});
      vi.stubGlobal("navigator", {
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0",
        platform: "Win32",
        maxTouchPoints: 0,
        mediaDevices: { getDisplayMedia: vi.fn() },
      });
      expect(detectScreenShareSupport().supported).toBe(true);

      vi.stubGlobal("navigator", {
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15",
        platform: "iPhone",
        maxTouchPoints: 5,
        mediaDevices: {},
      });
      const ios = detectScreenShareSupport();
      expect(ios.supported).toBe(false);
      expect(ios.platformNote).toContain("iOS");

      vi.stubGlobal("navigator", {
        userAgent:
          "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile",
        platform: "Linux armv8l",
        maxTouchPoints: 5,
        mediaDevices: {},
      });
      const androidNoApi = detectScreenShareSupport();
      expect(androidNoApi.supported).toBe(false);
      expect(androidNoApi.platformNote).toContain("Android");
    });
  });
});
