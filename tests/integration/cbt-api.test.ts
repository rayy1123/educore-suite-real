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
import { cbtAnswerRateLimiter } from "@/modules/auth/rate-limit";
import { GET as listExamsGet } from "@/app/api/v1/cbt/exams/route";
import { POST as startExamPost } from "@/app/api/v1/cbt/exams/[id]/start/route";
import { PUT as saveAnswerPut } from "@/app/api/v1/cbt/attempts/[attemptId]/answer/route";
import { POST as telemetryPost } from "@/app/api/v1/cbt/attempts/[attemptId]/telemetry/route";
import { POST as submitAttemptPost } from "@/app/api/v1/cbt/attempts/[attemptId]/submit/route";
import { PATCH as gradeEssayPatch } from "@/app/api/v1/cbt/attempts/[attemptId]/grade/route";
import { POST as cronAutoClosePost } from "@/app/api/v1/internal/cron/cbt-auto-close/route";

describe("Phase 8 CBT API Integration Tests", () => {
  let studentToken = "";
  let guruToken = "";
  const studentJti = "jti-cbt-student-1";
  const guruJti = "jti-cbt-guru-1";

  beforeAll(async () => {
    studentToken = await signSessionJwt(
      {
        sid: "sess-cbt-student",
        jti: studentJti,
        sub: "user-student-1",
        roleCode: "SISWA",
      },
      3600,
    );

    guruToken = await signSessionJwt(
      {
        sid: "sess-cbt-guru",
        jti: guruJti,
        sub: "user-guru-1",
        roleCode: "GURU",
      },
      3600,
    );
  });

  beforeEach(() => {
    vi.clearAllMocks();
    sbMock.reset();
    cbtAnswerRateLimiter.reset();
    sbMock.setTableHandler("RolePermission", () => ({
      data: { id: "perm-cbt" },
      error: null,
    }));
  });

  function mockAuthAs(role: "SISWA" | "GURU") {
    if (role === "SISWA") {
      sbMock.setTableHandler("Session", () => ({
        data: {
          id: "sess-cbt-student",
          revokedAt: null,
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          tokenHash: hashSessionToken(studentJti),
          user: {
            id: "user-student-1",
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
    } else {
      sbMock.setTableHandler("Session", () => ({
        data: {
          id: "sess-cbt-guru",
          revokedAt: null,
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          tokenHash: hashSessionToken(guruJti),
          user: {
            id: "user-guru-1",
            username: "guru.cbt",
            roleCode: "GURU",
            isActive: true,
            deletedAt: null,
            student: null,
            teacherStaff: { id: "teacher-1" },
          },
        },
        error: null,
      }));
    }
  }

  function makeReq(
    url: string,
    method: string,
    role: "SISWA" | "GURU",
    body?: unknown,
  ) {
    const token = role === "SISWA" ? studentToken : guruToken;
    return new NextRequest(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        Origin: "http://localhost:3000",
        Cookie: `${SESSION_COOKIE_NAME}=${token}`,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }

  it("strips answer keys for SISWA and executes start -> save -> telemetry -> submit -> essay grade flow", async () => {
    const now = Date.now();
    const examStartAt = new Date(now - 10 * 60_000).toISOString();
    const examEndAt = new Date(now + 120 * 60_000).toISOString();

    // 1. START EXAM AS SISWA
    mockAuthAs("SISWA");
    sbMock.queueResult("Exam", {
      data: {
        id: "exam-1",
        title: "Ujian Biologi",
        status: "ONGOING",
        classRoomIds: ["cls-10a"],
        durationMinutes: 60,
        startAt: examStartAt,
        endAt: examEndAt,
        shuffleQuestions: false,
        showResultImmediately: true,
        subject: { id: "sub-1", code: "BIO", name: "Biologi" },
        examQuestions: [
          {
            orderIndex: 0,
            pointsOverride: null,
            question: {
              id: "q-mc",
              type: "MULTIPLE_CHOICE",
              prompt: "Organel penghasil ATP adalah?",
              options: [
                { id: "A", text: "Mitokondria", isCorrect: true },
                { id: "B", text: "Ribosom", isCorrect: false },
              ],
              correctAnswer: null,
              points: 10,
              imageUrl: null,
            },
          },
          {
            orderIndex: 1,
            pointsOverride: null,
            question: {
              id: "q-essay",
              type: "ESSAY",
              prompt: "Jelaskan proses fotosintesis!",
              options: null,
              correctAnswer: null,
              points: 20,
              imageUrl: null,
            },
          },
        ],
      },
      error: null,
    });
    sbMock.queueResult("ClassEnrollment", { data: { id: "enr-1" }, error: null });
    sbMock.queueResult(
      "ExamAttempt",
      { data: null, error: null },
      {
        data: {
          id: "att-1",
          examId: "exam-1",
          studentId: "stu-1",
          startedAt: new Date(now).toISOString(),
          expiresAt: new Date(now + 60 * 60_000).toISOString(),
          status: "IN_PROGRESS",
          tabSwitchCount: 0,
          fullscreenExitCount: 0,
          answers: [],
        },
        error: null,
      },
    );

    const startRes = await startExamPost(
      makeReq("http://localhost:3000/api/v1/cbt/exams/exam-1/start", "POST", "SISWA"),
      { params: Promise.resolve({ id: "exam-1" }) },
    );
    expect(startRes.status).toBe(200);
    const startJson = await startRes.json();
    expect(startJson.success).toBe(true);
    expect(startJson.data.attempt.id).toBe("att-1");

    const mcQuestion = startJson.data.questions.find(
      (q: { questionId: string }) => q.questionId === "q-mc",
    );
    expect(mcQuestion.options).toEqual([
      { id: "A", text: "Mitokondria" },
      { id: "B", text: "Ribosom" },
    ]);
    expect(mcQuestion.options[0].isCorrect).toBeUndefined();
    expect(mcQuestion.correctAnswer).toBeUndefined();

    // 2. SAVE ANSWER AS SISWA
    sbMock.queueResult("ExamAttempt", {
      data: {
        id: "att-1",
        examId: "exam-1",
        studentId: "stu-1",
        status: "IN_PROGRESS",
        expiresAt: new Date(now + 60 * 60_000).toISOString(),
      },
      error: null,
    });
    sbMock.queueResult("ExamQuestion", { data: { id: "eq-1" }, error: null });
    sbMock.queueResult("ExamAnswer", {
      data: {
        id: "ans-1",
        questionId: "q-mc",
        selectedOptionId: "A",
        essayText: null,
        updatedAt: new Date().toISOString(),
      },
      error: null,
    });

    const saveRes = await saveAnswerPut(
      makeReq(
        "http://localhost:3000/api/v1/cbt/attempts/att-1/answer",
        "PUT",
        "SISWA",
        { questionId: "q-mc", selectedOptionId: "A" },
      ),
      { params: Promise.resolve({ attemptId: "att-1" }) },
    );
    expect(saveRes.status).toBe(200);
    const saveJson = await saveRes.json();
    expect(saveJson.data.selectedOptionId).toBe("A");

    // 3. TELEMETRY AS SISWA
    sbMock.queueResult("ExamAttempt", {
      data: { id: "att-1", studentId: "stu-1", status: "IN_PROGRESS" },
      error: null,
    });
    sbMock.pgQuery.mockResolvedValueOnce({
      rows: [{ id: "att-1", tabSwitchCount: 1, fullscreenExitCount: 0 }],
    });

    const telRes = await telemetryPost(
      makeReq(
        "http://localhost:3000/api/v1/cbt/attempts/att-1/telemetry",
        "POST",
        "SISWA",
        { event: "TAB_SWITCH" },
      ),
      { params: Promise.resolve({ attemptId: "att-1" }) },
    );
    expect(telRes.status).toBe(200);
    const telJson = await telRes.json();
    expect(telJson.data.tabSwitchCount).toBe(1);

    // 4. SUBMIT ATTEMPT AS SISWA (transitions to SUBMITTED because essay exists)
    sbMock.queueResult("ExamAttempt", {
      data: {
        id: "att-1",
        examId: "exam-1",
        studentId: "stu-1",
        status: "IN_PROGRESS",
        exam: {
          id: "exam-1",
          title: "Ujian Biologi",
          showResultImmediately: true,
          examQuestions: [
            {
              pointsOverride: null,
              question: {
                id: "q-mc",
                type: "MULTIPLE_CHOICE",
                options: [
                  { id: "A", text: "Mitokondria", isCorrect: true },
                  { id: "B", text: "Ribosom", isCorrect: false },
                ],
                correctAnswer: null,
                points: 10,
              },
            },
            {
              pointsOverride: null,
              question: {
                id: "q-essay",
                type: "ESSAY",
                options: null,
                correctAnswer: null,
                points: 20,
              },
            },
          ],
        },
        answers: [
          { questionId: "q-mc", selectedOptionId: "A", essayText: null },
          {
            questionId: "q-essay",
            selectedOptionId: null,
            essayText: "Fotosintesis mengubah energi cahaya menjadi glukosa.",
          },
        ],
      },
      error: null,
    });
    sbMock.pgQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('UPDATE "ExamAttempt"')) {
        return {
          rows: [
            {
              id: "att-1",
              examId: "exam-1",
              status: "SUBMITTED",
              startedAt: new Date(now),
              expiresAt: new Date(now + 60 * 60_000),
              submittedAt: new Date(),
              totalScore: 10,
              tabSwitchCount: 1,
              fullscreenExitCount: 0,
            },
          ],
        };
      }
      return { rows: [] };
    });

    const submitRes = await submitAttemptPost(
      makeReq(
        "http://localhost:3000/api/v1/cbt/attempts/att-1/submit",
        "POST",
        "SISWA",
      ),
      { params: Promise.resolve({ attemptId: "att-1" }) },
    );
    expect(submitRes.status).toBe(200);
    const submitJson = await submitRes.json();
    expect(submitJson.data.status).toBe("SUBMITTED");
    expect(submitJson.data.totalScore).toBe(10);
    expect(submitJson.data.hasEssay).toBe(true);

    // 5. GRADE ESSAY AS GURU
    mockAuthAs("GURU");
    sbMock.queueResult("ExamAttempt", {
      data: {
        id: "att-1",
        examId: "exam-1",
        status: "SUBMITTED",
        totalScore: 10,
        exam: {
          id: "exam-1",
          examQuestions: [
            {
              pointsOverride: null,
              question: { id: "q-mc", type: "MULTIPLE_CHOICE", points: 10 },
            },
            {
              pointsOverride: null,
              question: { id: "q-essay", type: "ESSAY", points: 20 },
            },
          ],
        },
        answers: [
          { id: "ans-1", questionId: "q-mc", scoreAwarded: 10 },
          { id: "ans-2", questionId: "q-essay", scoreAwarded: null },
        ],
      },
      error: null,
    });

    sbMock.pgQuery.mockClear();
    sbMock.pgQuery.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT "scoreAwarded" FROM "ExamAnswer"')) {
        return { rows: [{ scoreAwarded: 10 }, { scoreAwarded: 18 }] };
      }
      if (sql.includes('UPDATE "ExamAttempt"')) {
        return {
          rows: [
            {
              id: "att-1",
              examId: "exam-1",
              studentId: "stu-1",
              status: "GRADED",
              totalScore: 28,
              submittedAt: new Date(),
            },
          ],
        };
      }
      return { rows: [] };
    });

    const gradeRes = await gradeEssayPatch(
      makeReq(
        "http://localhost:3000/api/v1/cbt/attempts/att-1/grade",
        "PATCH",
        "GURU",
        { grades: [{ questionId: "q-essay", scoreAwarded: 18 }] },
      ),
      { params: Promise.resolve({ attemptId: "att-1" }) },
    );
    expect(gradeRes.status).toBe(200);
    const gradeJson = await gradeRes.json();
    expect(gradeJson.data.status).toBe("GRADED");
    expect(gradeJson.data.totalScore).toBe(28);
    expect(
      sbMock.pgQuery.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO "AuditLog"'),
      ),
    ).toBe(true);
  });

  it("enforces CRON_SECRET on POST /api/v1/internal/cron/cbt-auto-close", async () => {
    const unauthorizedRes = await cronAutoClosePost(
      new NextRequest(
        "http://localhost:3000/api/v1/internal/cron/cbt-auto-close",
        {
          method: "POST",
          headers: { "x-cron-secret": "wrong-secret" },
        },
      ),
    );
    expect(unauthorizedRes.status).toBe(401);

    sbMock.queueResult("ExamAttempt", { data: [], error: null });

    const okRes = await cronAutoClosePost(
      new NextRequest(
        "http://localhost:3000/api/v1/internal/cron/cbt-auto-close",
        {
          method: "POST",
          headers: {
            "x-cron-secret": process.env.CRON_SECRET || "test-cron-secret",
          },
        },
      ),
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.data).toEqual({ closedCount: 0 });
  });

  it("exposes published ExamEvent room details in GET /api/v1/cbt/exams and allows startExamAttempt within active ExamEvent window", async () => {
    mockAuthAs("SISWA");
    const pastStart = new Date(Date.now() - 8 * 3_600_000).toISOString();
    const pastEnd = new Date(Date.now() - 6 * 3_600_000).toISOString();
    const eventStart = new Date(Date.now() - 600_000).toISOString();
    const eventEnd = new Date(Date.now() + 7_200_000).toISOString();

    sbMock.setTableHandler("ClassEnrollment", () => ({
      data: [{ classRoomId: "cls-1" }],
      error: null,
    }));

    sbMock.setTableHandler("ExamRoomStudent", () => ({
      data: [
        {
          examEventId: "ev-1",
          examRoomId: "room-1",
          seatNumber: 1,
          room: {
            id: "room-1",
            code: "R-01",
            name: "Ruang Ujian 01",
            examEventId: "ev-1",
            event: {
              id: "ev-1",
              title: "teeest",
              status: "PUBLISHED",
              startsAt: eventStart,
              endsAt: eventEnd,
              eventExams: [{ examId: "exam-ev-1" }],
            },
            proctors: [
              {
                isLeadProctor: true,
                teacher: { fullName: "Sari Kusuma, M.Kom." },
              },
            ],
          },
        },
      ],
      error: null,
    }));

    sbMock.setTableHandler("ExamEventExam", () => ({
      data: [
        {
          examId: "exam-ev-1",
          examEventId: "ev-1",
          event: {
            id: "ev-1",
            title: "teeest",
            status: "PUBLISHED",
            startsAt: eventStart,
            endsAt: eventEnd,
          },
        },
      ],
      error: null,
    }));

    sbMock.queueResult("Exam", {
      data: [
        {
          id: "exam-ev-1",
          title: "Testing",
          status: "ONGOING",
          durationMinutes: 60,
          startAt: pastStart,
          endAt: pastEnd,
          shuffleQuestions: false,
          showResultImmediately: true,
          subject: { id: "sub-1", code: "PWB", name: "Pemrograman Web" },
          semester: { id: "sem-1", number: 1, name: "Ganjil" },
          examQuestions: [{ id: "eq-1" }],
          attempts: [],
        },
      ],
      count: 1,
      error: null,
    });

    const listRes = await listExamsGet(
      makeReq("http://localhost:3000/api/v1/cbt/exams", "GET", "SISWA"),
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.data).toHaveLength(1);
    expect(listJson.data[0].proctoringEvent).toMatchObject({
      eventId: "ev-1",
      eventTitle: "teeest",
      eventStatus: "PUBLISHED",
      room: {
        id: "room-1",
        code: "R-01",
        name: "Ruang Ujian 01",
        seatNumber: 1,
        proctorNames: ["Sari Kusuma, M.Kom."],
      },
    });

    // Now start the exam even though Exam.endAt was 6h ago (ExamEvent is open!)
    sbMock.queueResult("Exam", {
      data: {
        id: "exam-ev-1",
        title: "Testing",
        status: "ONGOING",
        durationMinutes: 60,
        startAt: pastStart,
        endAt: pastEnd,
        classRoomIds: ["cls-1"],
        shuffleQuestions: false,
        showResultImmediately: true,
        subject: { id: "sub-1", code: "PWB", name: "Pemrograman Web" },
        examQuestions: [],
      },
      error: null,
    });
    sbMock.queueResult("ClassEnrollment", { data: { id: "enr-1" }, error: null });
    sbMock.queueResult("ExamAttempt", { data: null, error: null });
    sbMock.queueResult("ExamAttempt", {
      data: {
        id: "att-ev-1",
        examId: "exam-ev-1",
        examRoomId: "room-1",
        status: "IN_PROGRESS",
        startedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        tabSwitchCount: 0,
        fullscreenExitCount: 0,
        answers: [],
      },
      error: null,
    });
    sbMock.setTableHandler("ExamRoom", () => ({
      data: {
        id: "room-1",
        code: "R-01",
        name: "Ruang Ujian 01",
        examEventId: "ev-1",
        event: {
          id: "ev-1",
          title: "teeest",
          status: "PUBLISHED",
          startsAt: eventStart,
          endsAt: eventEnd,
        },
      },
      error: null,
    }));

    const startRes = await startExamPost(
      makeReq("http://localhost:3000/api/v1/cbt/exams/exam-ev-1/start", "POST", "SISWA"),
      { params: Promise.resolve({ id: "exam-ev-1" }) },
    );
    expect(startRes.status).toBe(200);
    const startJson = await startRes.json();
    expect(startJson.data.attempt.examRoomId).toBe("room-1");
    expect(startJson.data.proctoring).toMatchObject({
      roomId: "room-1",
      roomCode: "R-01",
      eventTitle: "teeest",
    });
  });
});
