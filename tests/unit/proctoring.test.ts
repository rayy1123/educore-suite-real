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

import { AppError } from "@/lib/api-response";
import {
  createExamEventSchema,
  createExamRoomSchema,
  updateRoomRosterSchema,
} from "@/lib/validators/proctoring";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import { proctoringMutationRateLimiter } from "@/modules/auth/rate-limit";
import {
  autoAllocateEventParticipants,
  createProctoringEvent,
  generateProctoringSchedulePdf,
  getProctorRoomDetail,
  getProctoringEventDetail,
  listMyProctorRooms,
  updateProctoringEvent,
  updateProctoringRoom,
  updateProctoringRoomRoster,
} from "@/modules/cbt/proctoring.service";

const UUID_1 = "11111111-1111-4111-8111-111111111111";
const UUID_2 = "22222222-2222-4222-8222-222222222222";
const UUID_3 = "33333333-3333-4333-8333-333333333333";
const UUID_4 = "44444444-4444-4444-8444-444444444444";

const WAKASEK_AUTH: AuthenticatedContext = {
  userId: "user-wakasek",
  username: "wakasek.kurikulum",
  roleCode: "WAKIL_KEPALA_SEKOLAH",
  sessionId: "sess-wakasek",
  studentId: null,
  teacherId: "teacher-wakasek",
};

const GURU_AUTH: AuthenticatedContext = {
  userId: "user-guru-1",
  username: "guru.pengawas",
  roleCode: "GURU",
  sessionId: "sess-guru",
  studentId: null,
  teacherId: "teacher-1",
};

const SISWA_AUTH: AuthenticatedContext = {
  userId: "user-siswa-1",
  username: "2026001",
  roleCode: "SISWA",
  sessionId: "sess-siswa",
  studentId: "stu-1",
  teacherId: null,
};

describe("EduCore Exam Proctoring Phase 1 Unit Tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sbMock.reset();
    proctoringMutationRateLimiter.reset();
  });

  describe("Zod Validator Schemas", () => {
    it("rejects inverted startsAt / endsAt in createExamEventSchema", () => {
      const parsed = createExamEventSchema.safeParse({
        title: "PAS Ganjil Matematika",
        startsAt: "2026-12-15T10:00:00.000Z",
        endsAt: "2026-12-15T08:00:00.000Z",
        examIds: [UUID_1],
      });
      expect(parsed.success).toBe(false);
    });

    it("rejects room capacity above 100 in createExamRoomSchema", () => {
      const parsed = createExamRoomSchema.safeParse({
        code: "R-01",
        name: "Lab RPL 1",
        capacity: 150,
      });
      expect(parsed.success).toBe(false);
    });

    it("requires either studentIds or proctorTeacherIds in updateRoomRosterSchema", () => {
      const parsed = updateRoomRosterSchema.safeParse({});
      expect(parsed.success).toBe(false);
    });
  });

  describe("RBAC Manager Enforcement", () => {
    it("blocks SISWA and GURU from creating events, auto-allocating, or updating rosters", async () => {
      await expect(
        createProctoringEvent(SISWA_AUTH, {
          title: "Ujian",
          startsAt: "2026-12-15T07:30:00.000Z",
          endsAt: "2026-12-15T09:30:00.000Z",
          defaultRoomCapacity: 36,
          examIds: [UUID_1],
          status: "DRAFT",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      await expect(
        createProctoringEvent(GURU_AUTH, {
          title: "Ujian",
          startsAt: "2026-12-15T07:30:00.000Z",
          endsAt: "2026-12-15T09:30:00.000Z",
          defaultRoomCapacity: 36,
          examIds: [UUID_1],
          status: "DRAFT",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      await expect(
        autoAllocateEventParticipants(GURU_AUTH, UUID_1, {
          strategy: "CLASS_GROUPED",
          createMissingRooms: true,
          replaceExisting: true,
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      await expect(
        updateProctoringRoomRoster(GURU_AUTH, UUID_2, { studentIds: [UUID_3] }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
  });

  describe("Event State Machine & Lock Guards", () => {
    it("blocks structural edits on ONGOING or CLOSED events", async () => {
      sbMock.pgQuery.mockResolvedValueOnce({
        rows: [
          {
            id: UUID_1,
            status: "ONGOING",
            semesterId: "sem-1",
            startsAt: new Date("2026-12-15T07:30:00.000Z"),
            endsAt: new Date("2026-12-15T09:30:00.000Z"),
            title: "PAS Matematika",
            description: null,
            defaultRoomCapacity: 36,
          },
        ],
      });

      await expect(
        updateProctoringEvent(WAKASEK_AUTH, UUID_1, {
          title: "Ubah Judul Saat Ujian Berlangsung",
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });

    it("blocks invalid status transition from CLOSED back to DRAFT", async () => {
      sbMock.pgQuery.mockResolvedValueOnce({
        rows: [
          {
            id: UUID_1,
            status: "CLOSED",
            semesterId: "sem-1",
            startsAt: new Date("2026-12-15T07:30:00.000Z"),
            endsAt: new Date("2026-12-15T09:30:00.000Z"),
            title: "PAS Matematika",
            description: null,
            defaultRoomCapacity: 36,
          },
        ],
      });

      await expect(
        updateProctoringEvent(WAKASEK_AUTH, UUID_1, { status: "DRAFT" }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });

    it("requires at least 1 room before publishing a DRAFT event", async () => {
      sbMock.pgQuery
        .mockResolvedValueOnce({
          rows: [
            {
              id: UUID_1,
              status: "DRAFT",
              semesterId: "sem-1",
              startsAt: new Date("2026-12-15T07:30:00.000Z"),
              endsAt: new Date("2026-12-15T09:30:00.000Z"),
              title: "PAS Matematika",
              description: null,
              defaultRoomCapacity: 36,
            },
          ],
        })
        .mockResolvedValueOnce({ rows: [{ cnt: "0" }] });

      await expect(
        updateProctoringEvent(WAKASEK_AUTH, UUID_1, { status: "PUBLISHED" }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });
  });

  describe("Room Roster & Anti-Conflict Validation", () => {
    it("rejects student placement exceeding room capacity", async () => {
      sbMock.pgQuery
        // 1. Lock parent ExamEvent
        .mockResolvedValueOnce({
          rows: [
            {
              id: UUID_1,
              academicYearId: "ay-1",
              status: "DRAFT",
              startsAt: new Date("2026-12-15T07:30:00.000Z"),
              endsAt: new Date("2026-12-15T09:30:00.000Z"),
            },
          ],
        })
        // 2. Lock ExamRoom
        .mockResolvedValueOnce({
          rows: [
            {
              id: UUID_2,
              examEventId: UUID_1,
              code: "R-01",
              name: "Ruang 01",
              location: null,
              capacity: 2,
              displayOrder: 1,
            },
          ],
        });

      await expect(
        updateProctoringRoomRoster(WAKASEK_AUTH, UUID_2, {
          studentIds: [UUID_1, UUID_3, UUID_4],
        }),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    });

    it("rejects students not enrolled in registered exam classes", async () => {
      sbMock.pgQuery
        // 1. Lock parent ExamEvent
        .mockResolvedValueOnce({
          rows: [
            {
              id: UUID_1,
              academicYearId: "ay-1",
              status: "DRAFT",
              startsAt: new Date("2026-12-15T07:30:00.000Z"),
              endsAt: new Date("2026-12-15T09:30:00.000Z"),
            },
          ],
        })
        // 2. Lock ExamRoom
        .mockResolvedValueOnce({
          rows: [
            {
              id: UUID_2,
              examEventId: UUID_1,
              code: "R-01",
              name: "Ruang 01",
              location: null,
              capacity: 36,
              displayOrder: 1,
            },
          ],
        })
        // ExamEventExam classRoomIds lookup -> class-rpl-1
        .mockResolvedValueOnce({
          rows: [{ classRoomIds: ["class-rpl-1"] }],
        })
        // Active Student + ClassEnrollment query -> only UUID_3
        .mockResolvedValueOnce({
          rows: [
            {
              studentId: UUID_3,
              nis: "2026001",
              fullName: "Ahmad",
              className: "X RPL 1",
            },
          ],
        });

      await expect(
        updateProctoringRoomRoster(WAKASEK_AUTH, UUID_2, {
          studentIds: [UUID_4],
        }),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    });

    it("rejects duplicate student already placed in another room of same event", async () => {
      sbMock.pgQuery
        // 1. Lock parent ExamEvent
        .mockResolvedValueOnce({
          rows: [
            {
              id: UUID_1,
              academicYearId: "ay-1",
              status: "DRAFT",
              startsAt: new Date("2026-12-15T07:30:00.000Z"),
              endsAt: new Date("2026-12-15T09:30:00.000Z"),
            },
          ],
        })
        // 2. Lock ExamRoom
        .mockResolvedValueOnce({
          rows: [
            {
              id: UUID_2,
              examEventId: UUID_1,
              code: "R-01",
              name: "Ruang 01",
              location: null,
              capacity: 36,
              displayOrder: 1,
            },
          ],
        })
        // ExamEventExam classRoomIds
        .mockResolvedValueOnce({ rows: [{ classRoomIds: ["class-rpl-1"] }] })
        // Eligible students
        .mockResolvedValueOnce({
          rows: [
            {
              studentId: UUID_3,
              nis: "2026001",
              fullName: "Ahmad",
              className: "X RPL 1",
            },
          ],
        })
        // Duplicate check in other rooms
        .mockResolvedValueOnce({
          rows: [{ studentName: "Ahmad", otherRoomName: "Ruang 01" }],
        });

      await expect(
        updateProctoringRoomRoster(WAKASEK_AUTH, UUID_2, {
          studentIds: [UUID_3],
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });

    it("rejects proctor teacher who already supervises an overlapping ExamEvent", async () => {
      sbMock.pgQuery
        // 1. Lock parent ExamEvent
        .mockResolvedValueOnce({
          rows: [
            {
              id: UUID_1,
              academicYearId: "ay-1",
              status: "DRAFT",
              startsAt: new Date("2026-12-15T07:30:00.000Z"),
              endsAt: new Date("2026-12-15T09:30:00.000Z"),
            },
          ],
        })
        // 2. Lock ExamRoom
        .mockResolvedValueOnce({
          rows: [
            {
              id: UUID_2,
              examEventId: UUID_1,
              code: "R-01",
              name: "Ruang 01",
              location: null,
              capacity: 36,
              displayOrder: 1,
            },
          ],
        })
        // assertValidProctorTeachers
        .mockResolvedValueOnce({
          rows: [{ id: UUID_4, fullName: "Budi Santoso, S.Kom., M.T." }],
        })
        // pg_advisory_xact_lock
        .mockResolvedValueOnce({ rows: [] })
        // sameEventQuery (none)
        .mockResolvedValueOnce({ rows: [] })
        // overlapRes (conflict with another event)
        .mockResolvedValueOnce({
          rows: [
            {
              teacherId: UUID_4,
              eventTitle: "PAS Bahasa Indonesia",
              roomName: "Lab DKV 1",
            },
          ],
        });

      await expect(
        updateProctoringRoomRoster(WAKASEK_AUTH, UUID_2, {
          proctorTeacherIds: [UUID_4],
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });

      expect(sbMock.pgQuery).toHaveBeenCalledWith(
        expect.stringContaining("pg_advisory_xact_lock"),
        [[UUID_4]],
      );
    });
  });

  describe("Guru Proctor Scoping", () => {
    it("denies GURU access to a room where they are not assigned", async () => {
      sbMock.setTableHandler("ExamRoom", () => ({
        data: {
          id: UUID_2,
          code: "R-01",
          name: "Lab RPL 1",
          event: { id: UUID_1, title: "PAS Matematika", status: "PUBLISHED" },
          proctors: [{ teacherId: "teacher-other" }],
          students: [],
        },
        error: null,
      }));

      await expect(getProctorRoomDetail(GURU_AUTH, UUID_2)).rejects.toBeInstanceOf(
        AppError,
      );
      await expect(getProctorRoomDetail(GURU_AUTH, UUID_2)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });

    it("denies GURU access to a room when event is still DRAFT", async () => {
      sbMock.setTableHandler("ExamRoom", () => ({
        data: {
          id: UUID_2,
          code: "R-01",
          name: "Lab RPL 1",
          event: { id: UUID_1, title: "PAS Matematika", status: "DRAFT" },
          proctors: [{ teacherId: "teacher-1" }],
          students: [],
        },
        error: null,
      }));

      await expect(getProctorRoomDetail(GURU_AUTH, UUID_2)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });

    it("allows GURU to read their assigned room once PUBLISHED", async () => {
      sbMock.setTableHandler("ExamRoom", () => ({
        data: {
          id: UUID_2,
          code: "R-01",
          name: "Lab RPL 1",
          event: { id: UUID_1, title: "PAS Matematika", status: "PUBLISHED" },
          proctors: [{ teacherId: "teacher-1" }],
          students: [
            { seatNumber: 2, participantNumber: "02", studentId: "s2" },
            { seatNumber: 1, participantNumber: "01", studentId: "s1" },
          ],
        },
        error: null,
      }));

      const room = await getProctorRoomDetail(GURU_AUTH, UUID_2);
      expect(room.id).toBe(UUID_2);
      expect(room.students.map((s: { seatNumber: number }) => s.seatNumber)).toEqual([1, 2]);
    });

    it("filters ExamEvent detail rooms to only assigned rooms for GURU", async () => {
      sbMock.setTableHandler("ExamEvent", () => ({
        data: {
          id: UUID_1,
          title: "PAS Matematika",
          status: "ONGOING",
          rooms: [
            {
              id: "room-a",
              displayOrder: 1,
              proctors: [{ teacherId: "teacher-1" }],
              students: [],
            },
            {
              id: "room-b",
              displayOrder: 2,
              proctors: [{ teacherId: "teacher-2" }],
              students: [],
            },
          ],
        },
        error: null,
      }));

      const detail = await getProctoringEventDetail(GURU_AUTH, UUID_1);
      expect(detail.rooms).toHaveLength(1);
      expect(detail.rooms[0]?.id).toBe("room-a");
    });
  });

  describe("PDF Schedule Export", () => {
    it("generates a valid PDF buffer and logs EXPORT audit event", async () => {
      sbMock.setTableHandler("ExamEvent", () => ({
        data: {
          id: UUID_1,
          title: "PAS Matematika XI",
          status: "PUBLISHED",
          startsAt: "2026-12-15T07:30:00.000Z",
          endsAt: "2026-12-15T09:30:00.000Z",
          defaultRoomCapacity: 36,
          semester: { id: "sem-1", number: 1, name: "Ganjil" },
          academicYear: { id: "ay-1", name: "2026/2027" },
          eventExams: [
            {
              id: "ee-1",
              examId: UUID_2,
              exam: { title: "Ujian Matematika XI" },
            },
          ],
          rooms: [
            {
              id: UUID_3,
              code: "R-01",
              name: "Lab RPL 1",
              location: "Lantai 2",
              capacity: 36,
              displayOrder: 1,
              proctors: [
                {
                  teacherId: "teacher-1",
                  teacher: { fullName: "Budi Santoso, S.Kom., M.T." },
                },
              ],
              students: [
                {
                  seatNumber: 1,
                  participantNumber: "01",
                  student: { nis: "2026001", fullName: "Ahmad Fauzan" },
                },
              ],
            },
          ],
        },
        error: null,
      }));

      const result = await generateProctoringSchedulePdf(WAKASEK_AUTH, UUID_1);
      expect(result.filename).toContain("jadwal-pengawas-");
      expect(result.buffer.subarray(0, 5).toString("utf8")).toBe("%PDF-");
      expect(recordAuditLogMock).toHaveBeenCalledWith(
        expect.objectContaining({
          module: "CBT",
          action: "EXPORT",
          entityType: "ExamEvent",
          entityId: UUID_1,
        }),
      );
    });
  });

  describe("Hardening Guards (UUID, Role Isolation, Orphan Teacher)", () => {
    it("rejects malformed UUIDs with VALIDATION_ERROR instead of Postgres 500", async () => {
      await expect(
        getProctoringEventDetail(WAKASEK_AUTH, "not-a-uuid"),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

      await expect(
        getProctorRoomDetail(GURU_AUTH, "invalid-room-id"),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    });

    it("returns empty array in listMyProctorRooms when GURU lacks teacherId", async () => {
      const rooms = await listMyProctorRooms({
        ...GURU_AUTH,
        teacherId: null,
      });
      expect(rooms).toEqual([]);
    });

    it("blocks STAF_TU and PEMBINA_ESKUL even when passed directly to service", async () => {
      await expect(
        getProctoringEventDetail(
          { ...WAKASEK_AUTH, roleCode: "STAF_TU", teacherId: null },
          UUID_1,
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      await expect(
        listMyProctorRooms({
          ...WAKASEK_AUTH,
          roleCode: "PEMBINA_ESKUL",
          teacherId: null,
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("enforces per-user mutation rate limit (429 RATE_LIMITED) without blocking another manager", async () => {
      for (let i = 0; i < 40; i++) {
        expect(proctoringMutationRateLimiter.check(WAKASEK_AUTH.userId).allowed).toBe(
          true,
        );
      }

      await expect(
        autoAllocateEventParticipants(WAKASEK_AUTH, UUID_1, {
          strategy: "CLASS_GROUPED",
          createMissingRooms: true,
          replaceExisting: true,
        }),
      ).rejects.toMatchObject({ code: "RATE_LIMITED", status: 429 });

      expect(
        proctoringMutationRateLimiter.check("another-admin-user").allowed,
      ).toBe(true);
    });

    it("rejects room capacity reduction below active occupancy and preserves ExamEvent -> ExamRoom lock order", async () => {
      sbMock.pgQuery
        // 1. Lock parent ExamEvent first
        .mockResolvedValueOnce({
          rows: [
            {
              id: UUID_1,
              academicYearId: "ay-1",
              status: "DRAFT",
              startsAt: new Date("2026-12-15T07:30:00.000Z"),
              endsAt: new Date("2026-12-15T09:30:00.000Z"),
            },
          ],
        })
        // 2. Lock ExamRoom second
        .mockResolvedValueOnce({
          rows: [
            {
              id: UUID_2,
              examEventId: UUID_1,
              code: "R-01",
              name: "Ruang 01",
              location: null,
              capacity: 36,
              displayOrder: 1,
            },
          ],
        })
        // 3. Current occupancy count = 5
        .mockResolvedValueOnce({ rows: [{ cnt: "5" }] });

      await expect(
        updateProctoringRoom(WAKASEK_AUTH, UUID_2, { capacity: 3 }),
      ).rejects.toMatchObject({ code: "CONFLICT" });

      expect(sbMock.pgQuery.mock.calls[0]?.[0]).toContain('FROM "ExamEvent" ev');
      expect(sbMock.pgQuery.mock.calls[1]?.[0]).toContain('FROM "ExamRoom"');
    });
  });
});
