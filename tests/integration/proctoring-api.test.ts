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

import { GET as getEvents, POST as postEvent } from "@/app/api/v1/cbt/proctoring/events/route";
import {
  GET as getEventDetail,
  PATCH as patchEvent,
} from "@/app/api/v1/cbt/proctoring/events/[eventId]/route";
import { POST as autoAllocate } from "@/app/api/v1/cbt/proctoring/events/[eventId]/auto-allocate/route";
import { GET as getSchedulePdf } from "@/app/api/v1/cbt/proctoring/events/[eventId]/schedule/pdf/route";
import { GET as getRoomDetail } from "@/app/api/v1/cbt/proctoring/rooms/[roomId]/route";
import { PUT as putRoomRoster } from "@/app/api/v1/cbt/proctoring/rooms/[roomId]/roster/route";
import { POST as startExamPost } from "@/app/api/v1/cbt/exams/[id]/start/route";
import {
  SESSION_COOKIE_NAME,
  hashSessionToken,
  signSessionJwt,
} from "@/modules/auth/jwt.service";
import { proctoringMutationRateLimiter } from "@/modules/auth/rate-limit";

const UUID_EVENT = "11111111-1111-4111-8111-111111111111";
const UUID_ROOM = "22222222-2222-4222-8222-222222222222";
const UUID_EXAM = "33333333-3333-4333-8333-333333333333";

describe("EduCore Exam Proctoring Phase 1 API Integration Tests", () => {
  let siswaToken: string;
  let guruToken: string;
  let wakasekToken: string;

  const siswaJti = "jti-proc-siswa";
  const guruJti = "jti-proc-guru";
  const wakasekJti = "jti-proc-wakasek";

  beforeAll(async () => {
    siswaToken = await signSessionJwt(
      { sid: "sess-proc-siswa", jti: siswaJti, sub: "u-siswa", roleCode: "SISWA" },
      3600,
    );
    guruToken = await signSessionJwt(
      { sid: "sess-proc-guru", jti: guruJti, sub: "u-guru", roleCode: "GURU" },
      3600,
    );
    wakasekToken = await signSessionJwt(
      {
        sid: "sess-proc-wakasek",
        jti: wakasekJti,
        sub: "u-wakasek",
        roleCode: "WAKIL_KEPALA_SEKOLAH",
      },
      3600,
    );
  });

  beforeEach(() => {
    vi.clearAllMocks();
    sbMock.reset();
    proctoringMutationRateLimiter.reset();
    sbMock.setTableHandler("RolePermission", () => ({
      data: { id: "perm-cbt-read" },
      error: null,
    }));
  });

  function mockAuthAs(role: "SISWA" | "GURU" | "WAKIL_KEPALA_SEKOLAH") {
    if (role === "SISWA") {
      sbMock.setTableHandler("Session", () => ({
        data: {
          id: "sess-proc-siswa",
          revokedAt: null,
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          tokenHash: hashSessionToken(siswaJti),
          user: {
            id: "u-siswa",
            username: "2026001",
            roleCode: "SISWA",
            isActive: true,
            deletedAt: null,
            student: { id: "stu-1" },
            teacherStaff: null,
          },
        },
        error: null,
      }));
      return;
    }

    if (role === "GURU") {
      sbMock.setTableHandler("Session", () => ({
        data: {
          id: "sess-proc-guru",
          revokedAt: null,
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          tokenHash: hashSessionToken(guruJti),
          user: {
            id: "u-guru",
            username: "budi.guru",
            roleCode: "GURU",
            isActive: true,
            deletedAt: null,
            student: null,
            teacherStaff: { id: "teacher-1" },
          },
        },
        error: null,
      }));
      return;
    }

    sbMock.setTableHandler("Session", () => ({
      data: {
        id: "sess-proc-wakasek",
        revokedAt: null,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        tokenHash: hashSessionToken(wakasekJti),
        user: {
          id: "u-wakasek",
          username: "wakasek.kurikulum",
          roleCode: "WAKIL_KEPALA_SEKOLAH",
          isActive: true,
          deletedAt: null,
          student: null,
          teacherStaff: { id: "teacher-wakasek" },
        },
      },
      error: null,
    }));
  }

  function makeReq(
    url: string,
    method: string,
    role: "SISWA" | "GURU" | "WAKIL_KEPALA_SEKOLAH",
    body?: unknown,
    origin = "http://localhost:3000",
  ) {
    const token =
      role === "SISWA"
        ? siswaToken
        : role === "GURU"
          ? guruToken
          : wakasekToken;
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

  it("rejects cross-origin POST /events with 403 Invalid CSRF origin", async () => {
    mockAuthAs("WAKIL_KEPALA_SEKOLAH");
    const req = makeReq(
      "http://localhost:3000/api/v1/cbt/proctoring/events",
      "POST",
      "WAKIL_KEPALA_SEKOLAH",
      {},
      "https://evil.example.com",
    );
    const res = await postEvent(req);
    const json = await res.json();
    expect(res.status).toBe(403);
    expect(json.error.code).toBe("FORBIDDEN");
    expect(json.error.message).toContain("CSRF");
  });

  it("blocks SISWA from listing proctoring events and accessing room details", async () => {
    mockAuthAs("SISWA");
    const resEvents = await getEvents(
      makeReq("http://localhost:3000/api/v1/cbt/proctoring/events", "GET", "SISWA"),
    );
    expect(resEvents.status).toBe(403);

    const resRoom = await getRoomDetail(
      makeReq(
        `http://localhost:3000/api/v1/cbt/proctoring/rooms/${UUID_ROOM}`,
        "GET",
        "SISWA",
      ),
      { params: Promise.resolve({ roomId: UUID_ROOM }) },
    );
    expect(resRoom.status).toBe(403);
  });

  it("blocks GURU from event creation, event updates, auto-allocate, and roster edits", async () => {
    mockAuthAs("GURU");

    const r1 = await postEvent(
      makeReq("http://localhost:3000/api/v1/cbt/proctoring/events", "POST", "GURU", {
        title: "PAS",
        startsAt: "2026-12-15T07:30:00.000Z",
        endsAt: "2026-12-15T09:30:00.000Z",
        examIds: [UUID_EXAM],
      }),
    );
    expect(r1.status).toBe(403);

    const r2 = await patchEvent(
      makeReq(
        `http://localhost:3000/api/v1/cbt/proctoring/events/${UUID_EVENT}`,
        "PATCH",
        "GURU",
        { status: "PUBLISHED" },
      ),
      { params: Promise.resolve({ eventId: UUID_EVENT }) },
    );
    expect(r2.status).toBe(403);

    const r3 = await autoAllocate(
      makeReq(
        `http://localhost:3000/api/v1/cbt/proctoring/events/${UUID_EVENT}/auto-allocate`,
        "POST",
        "GURU",
        { strategy: "CLASS_GROUPED" },
      ),
      { params: Promise.resolve({ eventId: UUID_EVENT }) },
    );
    expect(r3.status).toBe(403);

    const r4 = await putRoomRoster(
      makeReq(
        `http://localhost:3000/api/v1/cbt/proctoring/rooms/${UUID_ROOM}/roster`,
        "PUT",
        "GURU",
        { proctorTeacherIds: [UUID_EVENT] },
      ),
      { params: Promise.resolve({ roomId: UUID_ROOM }) },
    );
    expect(r4.status).toBe(403);
  });

  it("scopes GURU room detail to assigned rooms only (200 assigned vs 403 unassigned)", async () => {
    mockAuthAs("GURU");
    sbMock.setTableHandler("ExamRoom", () => ({
      data: {
        id: UUID_ROOM,
        code: "R-01",
        name: "Lab RPL 1",
        event: { id: UUID_EVENT, title: "PAS", status: "ONGOING" },
        proctors: [{ teacherId: "teacher-1" }],
        students: [],
      },
      error: null,
    }));

    const okRes = await getRoomDetail(
      makeReq(
        `http://localhost:3000/api/v1/cbt/proctoring/rooms/${UUID_ROOM}`,
        "GET",
        "GURU",
      ),
      { params: Promise.resolve({ roomId: UUID_ROOM }) },
    );
    expect(okRes.status).toBe(200);

    sbMock.setTableHandler("ExamRoom", () => ({
      data: {
        id: UUID_ROOM,
        code: "R-02",
        name: "Lab DKV 1",
        event: { id: UUID_EVENT, title: "PAS", status: "ONGOING" },
        proctors: [{ teacherId: "teacher-other" }],
        students: [],
      },
      error: null,
    }));

    const deniedRes = await getRoomDetail(
      makeReq(
        `http://localhost:3000/api/v1/cbt/proctoring/rooms/${UUID_ROOM}`,
        "GET",
        "GURU",
      ),
      { params: Promise.resolve({ roomId: UUID_ROOM }) },
    );
    expect(deniedRes.status).toBe(403);
  });

  it("allows WAKIL_KEPALA_SEKOLAH to create an ExamEvent (201) and export schedule PDF (200)", async () => {
    mockAuthAs("WAKIL_KEPALA_SEKOLAH");

    sbMock.pgQuery
      // active Semester
      .mockResolvedValueOnce({ rows: [{ id: "sem-1", academicYearId: "ay-1" }] })
      // validateLinkedExams
      .mockResolvedValueOnce({
        rows: [
          {
            id: UUID_EXAM,
            title: "PAS RPL",
            classRoomIds: ["cls-1"],
            semesterId: "sem-1",
            status: "PUBLISHED",
          },
        ],
      })
      // INSERT ExamEvent
      .mockResolvedValueOnce({ rows: [{ id: UUID_EVENT }] })
      // INSERT ExamEventExam
      .mockResolvedValueOnce({ rows: [] });

    sbMock.setTableHandler("ExamEvent", () => ({
      data: {
        id: UUID_EVENT,
        title: "PAS Ganjil 2026",
        status: "DRAFT",
        startsAt: "2026-12-15T07:30:00.000Z",
        endsAt: "2026-12-15T09:30:00.000Z",
        defaultRoomCapacity: 36,
        semester: { id: "sem-1", number: 1, name: "Ganjil" },
        academicYear: { id: "ay-1", name: "2026/2027" },
        eventExams: [{ id: "ee-1", examId: UUID_EXAM, exam: { title: "PAS RPL" } }],
        rooms: [],
      },
      error: null,
    }));

    const createRes = await postEvent(
      makeReq(
        "http://localhost:3000/api/v1/cbt/proctoring/events",
        "POST",
        "WAKIL_KEPALA_SEKOLAH",
        {
          title: "PAS Ganjil 2026",
          startsAt: "2026-12-15T07:30:00.000Z",
          endsAt: "2026-12-15T09:30:00.000Z",
          defaultRoomCapacity: 36,
          examIds: [UUID_EXAM],
          status: "DRAFT",
        },
      ),
    );
    const createJson = await createRes.json();
    expect(createRes.status).toBe(201);
    expect(createJson.success).toBe(true);
    expect(createJson.data.id).toBe(UUID_EVENT);

    const pdfRes = await getSchedulePdf(
      makeReq(
        `http://localhost:3000/api/v1/cbt/proctoring/events/${UUID_EVENT}/schedule/pdf`,
        "GET",
        "WAKIL_KEPALA_SEKOLAH",
      ),
      { params: Promise.resolve({ eventId: UUID_EVENT }) },
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("Content-Type")).toContain("application/pdf");
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    expect(pdfBuf.subarray(0, 5).toString("utf8")).toBe("%PDF-");

    // Also verify WAKIL_KEPALA_SEKOLAH can fetch event detail cleanly
    const detailRes = await getEventDetail(
      makeReq(
        `http://localhost:3000/api/v1/cbt/proctoring/events/${UUID_EVENT}`,
        "GET",
        "WAKIL_KEPALA_SEKOLAH",
      ),
      { params: Promise.resolve({ eventId: UUID_EVENT }) },
    );
    expect(detailRes.status).toBe(200);
  });

  it("rejects malformed UUID route parameter with 400 VALIDATION_ERROR", async () => {
    mockAuthAs("WAKIL_KEPALA_SEKOLAH");
    const res = await getEventDetail(
      makeReq(
        "http://localhost:3000/api/v1/cbt/proctoring/events/not-a-valid-uuid",
        "GET",
        "WAKIL_KEPALA_SEKOLAH",
      ),
      { params: Promise.resolve({ eventId: "not-a-valid-uuid" }) },
    );
    const json = await res.json();
    expect(res.status).toBe(400);
    expect(json.error.code).toBe("VALIDATION_ERROR");
  });

  it("integrates startExamAttempt with server-side ExamRoom lookup and blocks roomId tampering", async () => {
    mockAuthAs("SISWA");

    // 1. Tampering attempt via body
    const tamperBodyRes = await startExamPost(
      makeReq(
        `http://localhost:3000/api/v1/cbt/exams/${UUID_EXAM}/start`,
        "POST",
        "SISWA",
        { examRoomId: UUID_ROOM },
      ),
      { params: Promise.resolve({ id: UUID_EXAM }) },
    );
    expect(tamperBodyRes.status).toBe(403);

    // 2. Tampering attempt via query param
    const tamperQueryRes = await startExamPost(
      makeReq(
        `http://localhost:3000/api/v1/cbt/exams/${UUID_EXAM}/start?roomId=${UUID_ROOM}`,
        "POST",
        "SISWA",
      ),
      { params: Promise.resolve({ id: UUID_EXAM }) },
    );
    expect(tamperQueryRes.status).toBe(403);

    // 3. Legitimate start automatically links ExamAttempt.examRoomId from ExamRoomStudent
    const now = Date.now();
    sbMock.queueResult("Exam", {
      data: {
        id: UUID_EXAM,
        title: "PAS RPL",
        status: "PUBLISHED",
        durationMinutes: 60,
        startAt: new Date(now - 60_000).toISOString(),
        endAt: new Date(now + 3_600_000).toISOString(),
        classRoomIds: ["cls-1"],
        shuffleQuestions: false,
        showResultImmediately: false,
        subject: { id: "subj-1", code: "RPL", name: "RPL" },
        examQuestions: [],
      },
      error: null,
    });
    sbMock.queueResult("ClassEnrollment", { data: { id: "enr-1" }, error: null });
    sbMock.queueResult("ExamEventExam", {
      data: [
        {
          examEventId: UUID_EVENT,
          event: {
            id: UUID_EVENT,
            status: "ONGOING",
            startsAt: new Date(now - 60_000).toISOString(),
            endsAt: new Date(now + 3_600_000).toISOString(),
          },
        },
      ],
      error: null,
    });
    sbMock.queueResult("ExamRoomStudent", {
      data: [{ examEventId: UUID_EVENT, examRoomId: UUID_ROOM }],
      error: null,
    });
    sbMock.queueResult(
      "ExamAttempt",
      { data: null, error: null },
      {
        data: {
          id: "att-proc-1",
          examId: UUID_EXAM,
          examRoomId: UUID_ROOM,
          studentId: "stu-1",
          startedAt: new Date(now).toISOString(),
          expiresAt: new Date(now + 3_600_000).toISOString(),
          status: "IN_PROGRESS",
          tabSwitchCount: 0,
          fullscreenExitCount: 0,
          answers: [],
        },
        error: null,
      },
    );

    const okStartRes = await startExamPost(
      makeReq(
        `http://localhost:3000/api/v1/cbt/exams/${UUID_EXAM}/start`,
        "POST",
        "SISWA",
      ),
      { params: Promise.resolve({ id: UUID_EXAM }) },
    );
    const okStartJson = await okStartRes.json();
    expect(okStartRes.status).toBe(200);
    expect(okStartJson.data.attempt.examRoomId).toBe(UUID_ROOM);
  });

  it("returns 429 RATE_LIMITED when per-user proctoring mutation limit is exceeded", async () => {
    mockAuthAs("WAKIL_KEPALA_SEKOLAH");
    for (let i = 0; i < 40; i++) {
      expect(proctoringMutationRateLimiter.check("u-wakasek").allowed).toBe(true);
    }

    const res = await autoAllocate(
      makeReq(
        `http://localhost:3000/api/v1/cbt/proctoring/events/${UUID_EVENT}/auto-allocate`,
        "POST",
        "WAKIL_KEPALA_SEKOLAH",
        { strategy: "CLASS_GROUPED" },
      ),
      { params: Promise.resolve({ eventId: UUID_EVENT }) },
    );
    const json = await res.json();
    expect(res.status).toBe(429);
    expect(json.error.code).toBe("RATE_LIMITED");
  });
});
