import { beforeEach, describe, expect, it, vi } from "vitest";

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
  cbtAnswerRateLimiter,
  cbtHeartbeatRateLimiter,
  proctoringMutationRateLimiter,
} from "@/modules/auth/rate-limit";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import {
  recordAttemptHeartbeat,
  recordTelemetry,
} from "@/modules/cbt/cbt.service";
import {
  addParticipantProctorNote,
  deriveParticipantMonitoringStatus,
  getRoomMonitoringSnapshot,
  getRoomParticipantDetail,
  updateParticipantFlag,
} from "@/modules/cbt/proctoring-monitoring.service";

const ROOM_1 = "11111111-1111-4111-8111-111111111111";
const EVENT_1 = "22222222-2222-4222-8222-222222222222";
const EXAM_1 = "33333333-3333-4333-8333-333333333333";
const EXAM_OTHER = "99999999-9999-4999-8999-999999999999";
const STU_1 = "44444444-4444-4444-8444-444444444444";
const STU_OTHER = "55555555-5555-4555-8555-555555555555";

const GURU_ASSIGNED: AuthenticatedContext = {
  userId: "u-guru-1",
  username: "budi.guru",
  roleCode: "GURU",
  sessionId: "sess-g1",
  studentId: null,
  teacherId: "teacher-1",
};

const GURU_OTHER: AuthenticatedContext = {
  userId: "u-guru-2",
  username: "ratna.guru",
  roleCode: "GURU",
  sessionId: "sess-g2",
  studentId: null,
  teacherId: "teacher-2",
};

const SISWA_AUTH: AuthenticatedContext = {
  userId: "u-siswa-1",
  username: "2026001",
  roleCode: "SISWA",
  sessionId: "sess-s1",
  studentId: STU_1,
  teacherId: null,
};

function mockRoomContext() {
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
        title: "PAS Matematika",
        status: "ONGOING",
        startsAt: "2026-12-15T07:00:00.000Z",
        endsAt: "2026-12-15T09:00:00.000Z",
        eventExams: [
          {
            examId: EXAM_1,
            exam: {
              id: EXAM_1,
              title: "Ujian Matematika",
              durationMinutes: 90,
              status: "ONGOING",
              subject: { id: "s1", code: "MTK", name: "Matematika" },
              examQuestions: [{ id: "eq-1" }, { id: "eq-2" }],
            },
          },
        ],
      },
      proctors: [
        {
          id: "proc-1",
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

describe("EduCore Exam Proctoring Phase 2 Unit Tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sbMock.reset();
    cbtAnswerRateLimiter.reset();
    cbtHeartbeatRateLimiter.reset();
    proctoringMutationRateLimiter.reset();
  });

  describe("Status Derivation & Fair Disconnection Policy", () => {
    const nowMs = Date.parse("2026-12-15T08:00:00.000Z");

    it("returns NOT_STARTED when student has no ExamAttempt", () => {
      const res = deriveParticipantMonitoringStatus({
        attempt: null,
        state: null,
        nowMs,
        heartbeatTimeoutMs: 45_000,
      });
      expect(res.workStatus).toBe("NOT_STARTED");
      expect(res.connectionStatus).toBe("OFFLINE");
      expect(res.displayStatus).toBe("NOT_STARTED");
      expect(res.flaggedForReview).toBe(false);
    });

    it("returns IN_PROGRESS + ONLINE when heartbeat is fresh (<= 45s)", () => {
      const res = deriveParticipantMonitoringStatus({
        attempt: {
          status: "IN_PROGRESS",
          startedAt: "2026-12-15T07:30:00.000Z",
          expiresAt: "2026-12-15T08:45:00.000Z",
        },
        state: {
          connectionStatus: "ONLINE",
          lastHeartbeatAt: "2026-12-15T07:59:30.000Z",
          flaggedForReview: false,
        },
        nowMs,
        heartbeatTimeoutMs: 45_000,
      });
      expect(res.workStatus).toBe("IN_PROGRESS");
      expect(res.connectionStatus).toBe("ONLINE");
      expect(res.displayStatus).toBe("IN_PROGRESS");
      expect(res.remainingSeconds).toBe(2700);
    });

    it("marks expired heartbeat (> 45s) as DISCONNECTED without auto-flagging", () => {
      const res = deriveParticipantMonitoringStatus({
        attempt: {
          status: "IN_PROGRESS",
          startedAt: "2026-12-15T07:30:00.000Z",
          expiresAt: "2026-12-15T08:45:00.000Z",
        },
        state: {
          connectionStatus: "ONLINE",
          lastHeartbeatAt: "2026-12-15T07:59:00.000Z",
          flaggedForReview: false,
        },
        nowMs,
        heartbeatTimeoutMs: 45_000,
      });
      expect(res.workStatus).toBe("IN_PROGRESS");
      expect(res.connectionStatus).toBe("DISCONNECTED");
      expect(res.displayStatus).toBe("DISCONNECTED");
      expect(res.flaggedForReview).toBe(false);
    });

    it("returns SUBMITTED cleanly when ExamAttempt is SUBMITTED or GRADED", () => {
      const res = deriveParticipantMonitoringStatus({
        attempt: {
          status: "SUBMITTED",
          startedAt: "2026-12-15T07:30:00.000Z",
          expiresAt: "2026-12-15T08:45:00.000Z",
          submittedAt: "2026-12-15T07:55:00.000Z",
        },
        state: {
          connectionStatus: "OFFLINE",
          lastHeartbeatAt: "2026-12-15T07:55:00.000Z",
          flaggedForReview: false,
        },
        nowMs,
      });
      expect(res.workStatus).toBe("SUBMITTED");
      expect(res.connectionStatus).toBe("OFFLINE");
      expect(res.displayStatus).toBe("SUBMITTED");
      expect(res.remainingSeconds).toBe(0);
    });

    it("returns EXPIRED when ExamAttempt is EXPIRED or past expiresAt + grace", () => {
      const res = deriveParticipantMonitoringStatus({
        attempt: {
          status: "IN_PROGRESS",
          startedAt: "2026-12-15T07:00:00.000Z",
          expiresAt: "2026-12-15T07:59:00.000Z",
        },
        state: {
          connectionStatus: "ONLINE",
          lastHeartbeatAt: "2026-12-15T07:59:50.000Z",
          flaggedForReview: false,
        },
        nowMs,
      });
      expect(res.workStatus).toBe("EXPIRED");
      expect(res.displayStatus).toBe("EXPIRED");
      expect(res.remainingSeconds).toBe(0);
    });
  });

  describe("Room Access Scoping & Cross-Event Isolation", () => {
    it("blocks SISWA and unassigned GURU from monitoring, allows assigned GURU", async () => {
      mockRoomContext();
      sbMock.setTableHandler("ProctorParticipantState", () => ({ data: [], error: null }));
      sbMock.setTableHandler("ExamAttempt", () => ({ data: [], error: null }));

      await expect(
        getRoomMonitoringSnapshot(SISWA_AUTH, ROOM_1, {
          page: 1,
          limit: 36,
          status: "ALL",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      await expect(
        getRoomMonitoringSnapshot(GURU_OTHER, ROOM_1, {
          page: 1,
          limit: 36,
          status: "ALL",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      const snap = await getRoomMonitoringSnapshot(GURU_ASSIGNED, ROOM_1, {
        page: 1,
        limit: 36,
        status: "ALL",
      });
      expect(snap.participants).toHaveLength(1);
      expect(snap.participants[0]?.fullName).toBe("Naufal Hidayat");
      expect(snap.summary.offline).toBe(1);
      expect(snap.summary.notSharing).toBe(1);

      const notSharingSnap = await getRoomMonitoringSnapshot(GURU_ASSIGNED, ROOM_1, {
        page: 1,
        limit: 36,
        status: "NOT_SHARING",
      });
      expect(notSharingSnap.participants).toHaveLength(1);

      const offlineSnap = await getRoomMonitoringSnapshot(GURU_ASSIGNED, ROOM_1, {
        page: 1,
        limit: 36,
        status: "OFFLINE",
      });
      expect(offlineSnap.participants).toHaveLength(1);
    });

    it("prevents data leakage across events and rejects studentId outside room", async () => {
      mockRoomContext();
      sbMock.setTableHandler("ProctorParticipantState", () => ({ data: [], error: null }));
      // Attempt belonging to an exam NOT linked to EVENT_1 must be ignored
      sbMock.setTableHandler("ExamAttempt", () => ({
        data: [
          {
            id: "att-other-ev",
            examId: EXAM_OTHER,
            examRoomId: "other-room",
            studentId: STU_1,
            status: "IN_PROGRESS",
            startedAt: new Date().toISOString(),
            expiresAt: new Date(Date.now() + 600_000).toISOString(),
            submittedAt: null,
            tabSwitchCount: 5,
            fullscreenExitCount: 2,
          },
        ],
        error: null,
      }));

      const snap = await getRoomMonitoringSnapshot(GURU_ASSIGNED, ROOM_1, {
        page: 1,
        limit: 36,
        status: "ALL",
      });
      expect(snap.participants[0]?.workStatus).toBe("NOT_STARTED");
      expect(snap.participants[0]?.tabSwitchCount).toBe(0);

      await expect(
        getRoomParticipantDetail(GURU_ASSIGNED, ROOM_1, STU_OTHER),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  });

  describe("Heartbeat, Telemetry, Notes & Flags", () => {
    it("records idempotent heartbeat for proctored attempt and skips ProctorParticipantState on regular CBT", async () => {
      // Regular CBT attempt (examRoomId = null) -> no DB write to ProctorParticipantState
      sbMock.queueResult("ExamAttempt", {
        data: {
          id: "att-reg",
          examId: EXAM_1,
          studentId: STU_1,
          examRoomId: null,
          status: "IN_PROGRESS",
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
        },
        error: null,
      });

      const regRes = await recordAttemptHeartbeat(SISWA_AUTH, "att-reg");
      expect(regRes.active).toBe(true);
      expect(regRes.recorded).toBe(false);
      expect(sbMock.pgQuery).not.toHaveBeenCalled();

      // Proctored attempt -> writes idempotent upsert
      sbMock.queueResult("ExamAttempt", {
        data: {
          id: "att-proc",
          examId: EXAM_1,
          studentId: STU_1,
          examRoomId: ROOM_1,
          status: "IN_PROGRESS",
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
        },
        error: null,
      });
      sbMock.pgQuery.mockResolvedValueOnce({ rows: [] });

      const procRes = await recordAttemptHeartbeat(SISWA_AUTH, "att-proc");
      expect(procRes.active).toBe(true);
      expect(procRes.recorded).toBe(true);
      expect(sbMock.pgQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO "ProctorParticipantState"'),
        expect.arrayContaining([ROOM_1, STU_1, "att-proc"]),
      );
    });

    it("saves TAB_SWITCH telemetry to ExamAttempt + ExamProctorLog without auto-flagging", async () => {
      sbMock.queueResult("ExamAttempt", {
        data: {
          id: "att-proc",
          studentId: STU_1,
          examRoomId: ROOM_1,
          status: "IN_PROGRESS",
        },
        error: null,
      });
      sbMock.pgQuery
        .mockResolvedValueOnce({
          rows: [
            {
              id: "att-proc",
              examRoomId: ROOM_1,
              tabSwitchCount: 2,
              fullscreenExitCount: 0,
            },
          ],
        })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] });

      const res = await recordTelemetry(SISWA_AUTH, "att-proc", {
        event: "TAB_SWITCH",
      });
      expect(res.tabSwitchCount).toBe(2);
      expect(sbMock.pgQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO "ExamProctorLog"'),
        expect.arrayContaining([ROOM_1, STU_1, "att-proc", "u-siswa-1", "TAB_SWITCH"]),
      );
      // Ensure state upsert does not set flaggedForReview
      const stateSql = sbMock.pgQuery.mock.calls[1]?.[0] as string;
      expect(stateSql).not.toContain("flaggedForReview");
    });

    it("stores proctor note with actor identity and records AuditLog; blocks unauthorized teachers", async () => {
      mockRoomContext();
      sbMock.setTableHandler("ProctorParticipantState", () => ({ data: [], error: null }));
      sbMock.setTableHandler("ExamAttempt", () => ({ data: [], error: null }));
      sbMock.setTableHandler("ExamAnswer", () => ({ data: null, count: 0, error: null }));
      sbMock.setTableHandler("ExamProctorLog", () => ({ data: [], error: null }));

      await expect(
        addParticipantProctorNote(GURU_OTHER, ROOM_1, STU_1, {
          note: "Catatan tidak sah",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      sbMock.pgQuery
        .mockResolvedValueOnce({ rows: [] }) // attempt lookup
        .mockResolvedValueOnce({
          rows: [{ id: "log-note-1", createdAt: new Date() }],
        });

      await addParticipantProctorNote(GURU_ASSIGNED, ROOM_1, STU_1, {
        note: "Siswa terkendala browser dan sudah dibantu reload",
      });

      expect(recordAuditLogMock).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: "u-guru-1",
          actorRole: "GURU",
          action: "CREATE_PROCTOR_NOTE",
          entityType: "ExamProctorLog",
          entityId: "log-note-1",
        }),
      );
    });

    it("allows only authorized proctor to set/unset participant flag and logs history", async () => {
      mockRoomContext();
      sbMock.setTableHandler("ProctorParticipantState", () => ({ data: [], error: null }));
      sbMock.setTableHandler("ExamAttempt", () => ({ data: [], error: null }));
      sbMock.setTableHandler("ExamAnswer", () => ({ data: null, count: 0, error: null }));
      sbMock.setTableHandler("ExamProctorLog", () => ({ data: [], error: null }));

      await expect(
        updateParticipantFlag(GURU_OTHER, ROOM_1, STU_1, {
          flagged: true,
          reason: "Tidak sah",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      sbMock.pgQuery
        .mockResolvedValueOnce({ rows: [] }) // attempt lookup
        .mockResolvedValueOnce({ rows: [] }) // upsert ProctorParticipantState
        .mockResolvedValueOnce({ rows: [] }); // insert ExamProctorLog

      await updateParticipantFlag(GURU_ASSIGNED, ROOM_1, STU_1, {
        flagged: true,
        reason: "Berpindah tab berulang kali",
      });

      expect(sbMock.pgQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO "ProctorParticipantState"'),
        expect.arrayContaining([
          EVENT_1,
          ROOM_1,
          STU_1,
          null,
          true,
          "Berpindah tab berulang kali",
          "teacher-1",
        ]),
      );
      expect(recordAuditLogMock).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: "u-guru-1",
          action: "FLAG_PARTICIPANT",
        }),
      );
    });

    it("handles 36 concurrent student heartbeats cleanly and rate-limits individual spam", async () => {
      // 36 distinct students sending heartbeats concurrently -> all allowed
      const calls = Array.from({ length: 36 }, (_, idx) => {
        const stuAuth: AuthenticatedContext = {
          userId: `u-bulk-${idx}`,
          username: `2026${idx}`,
          roleCode: "SISWA",
          sessionId: `s-${idx}`,
          studentId: `stu-${idx}`,
          teacherId: null,
        };
        sbMock.queueResult("ExamAttempt", {
          data: {
            id: `att-${idx}`,
            examId: EXAM_1,
            studentId: `stu-${idx}`,
            examRoomId: ROOM_1,
            status: "IN_PROGRESS",
            expiresAt: new Date(Date.now() + 600_000).toISOString(),
          },
          error: null,
        });
        sbMock.pgQuery.mockResolvedValueOnce({ rows: [] });
        return recordAttemptHeartbeat(stuAuth, `att-${idx}`);
      });

      const results = await Promise.all(calls);
      expect(results.every((r) => r.active && r.recorded)).toBe(true);

      // Single user exceeding 12/min -> 429 RATE_LIMITED
      for (let i = 0; i < 12; i++) {
        expect(cbtHeartbeatRateLimiter.check(SISWA_AUTH.userId).allowed).toBe(true);
      }
      await expect(
        recordAttemptHeartbeat(SISWA_AUTH, "att-spam"),
      ).rejects.toMatchObject({ code: "RATE_LIMITED", status: 429 });
    });
  });
});
