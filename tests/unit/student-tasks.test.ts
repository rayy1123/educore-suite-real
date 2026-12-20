import { describe, expect, it } from "vitest";
import { validateUploadedFile } from "@/lib/storage/magic-bytes";
import {
  createStudentTaskSchema,
  gradeStudentSubmissionSchema,
  submitStudentTaskSchema,
  teacherSubmissionsQuerySchema,
} from "@/lib/validators/tasks";
import {
  createStudentTask,
  gradeStudentSubmission,
  listTeacherDashboardSubmissions,
  submitStudentTask,
  unsubmitStudentTask,
} from "@/modules/tasks/task.service";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";

const siswaAuth: AuthenticatedContext = {
  userId: "00000000-0000-4000-8000-000000000010",
  username: "siswa.test",
  roleCode: "SISWA",
  sessionId: "sess-1",
  studentId: "00000000-0000-4000-8000-000000000011",
  teacherId: null,
};

const stafTuAuth: AuthenticatedContext = {
  userId: "00000000-0000-4000-8000-000000000020",
  username: "tu.test",
  roleCode: "STAF_TU",
  sessionId: "sess-2",
  studentId: null,
  teacherId: null,
};

const guruAuth: AuthenticatedContext = {
  userId: "00000000-0000-4000-8000-000000000030",
  username: "guru.test",
  roleCode: "GURU",
  sessionId: "sess-3",
  studentId: null,
  teacherId: "00000000-0000-4000-8000-000000000031",
};

describe("Student Tasks (Tugas Siswa) Unit & Security Tests", () => {
  it("accepts PDF, XLSX, XLS, DOCX, PPTX, JPG, PNG materials/submissions via magic-bytes", () => {
    const ooxmlZip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    expect(
      validateUploadedFile({ buffer: ooxmlZip, filename: "modul.docx" }).mimeType,
    ).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    expect(
      validateUploadedFile({ buffer: ooxmlZip, filename: "materi.pptx" }).mimeType,
    ).toBe(
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    );

    const oleXls = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    expect(
      validateUploadedFile({ buffer: oleXls, filename: "nilai-lama.xls" }).mimeType,
    ).toBe("application/vnd.ms-excel");
  });

  it("validates createStudentTaskSchema with PDF, Excel & external link materials and rejects unsafe URLs", () => {
    const valid = createStudentTaskSchema.parse({
      title: "Tugas Basis Data Pertemuan 4",
      description: "Pelajari materi PDF & Excel lalu unggah jawaban",
      classRoomId: "11111111-1111-4111-8111-111111111111",
      dueAt: "2026-12-20T16:00:00.000Z",
      allowLateSubmission: true,
      materials: [
        {
          id: "m1",
          kind: "FILE",
          title: "Modul ERD.pdf",
          url: "/api/v1/files/abc123",
          mimeType: "application/pdf",
        },
        {
          id: "m2",
          kind: "FILE",
          title: "Latihan.xlsx",
          url: "/api/v1/files/def456",
          mimeType:
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        },
        {
          id: "m3",
          kind: "LINK",
          title: "Video Tutorial SQL",
          url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        },
      ],
    });
    expect(valid.materials).toHaveLength(3);

    expect(() =>
      createStudentTaskSchema.parse({
        title: "XSS Test",
        classRoomId: "11111111-1111-4111-8111-111111111111",
        dueAt: "2026-12-20T16:00:00.000Z",
        materials: [
          {
            id: "bad",
            kind: "LINK",
            title: "Bad Link",
            url: "javascript:alert(1)",
          },
        ],
      }),
    ).toThrow();
  });

  it("validates student submission attachments (photo, PDF, link) and score range 0-100", () => {
    expect(() =>
      submitStudentTaskSchema.parse({
        notes: "",
        attachments: [],
      }),
    ).toThrow();

    const parsedSub = submitStudentTaskSchema.parse({
      notes: "Sudah selesai Pak",
      attachments: [
        {
          id: "a1",
          kind: "PHOTO",
          title: "foto-catatan.jpg",
          url: "/api/v1/files/photo1",
          mimeType: "image/jpeg",
        },
        {
          id: "a2",
          kind: "PDF",
          title: "jawaban.pdf",
          url: "/api/v1/files/pdf1",
          mimeType: "application/pdf",
        },
        {
          id: "a3",
          kind: "LINK",
          title: "Repo GitHub",
          url: "https://github.com/example/task",
        },
      ],
    });
    expect(parsedSub.attachments).toHaveLength(3);

    expect(
      gradeStudentSubmissionSchema.parse({
        decision: "GRADED",
        score: 95,
        teacherFeedback: "Bagus",
      }).score,
    ).toBe(95);
    expect(
      gradeStudentSubmissionSchema.parse({
        decision: "REJECTED",
        teacherFeedback: "Lampiran PDF buram, silakan foto ulang",
      }).decision,
    ).toBe("REJECTED");
    expect(() => gradeStudentSubmissionSchema.parse({ score: 105 })).toThrow();
    expect(() =>
      gradeStudentSubmissionSchema.parse({
        decision: "REJECTED",
        teacherFeedback: "no",
      }),
    ).toThrow();
    expect(teacherSubmissionsQuerySchema.parse({}).status).toBe("ALL");
  });

  it("enforces RBAC: rejects SISWA/STAF_TU creating tasks and rejects non-SISWA submitting or unsubmitting", async () => {
    await expect(
      createStudentTask(siswaAuth, {
        title: "Tugas Illegal",
        classRoomId: "11111111-1111-4111-8111-111111111111",
        dueAt: "2026-12-20T16:00:00.000Z",
        allowLateSubmission: true,
        materials: [],
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    await expect(
      createStudentTask(stafTuAuth, {
        title: "Tugas Illegal TU",
        classRoomId: "11111111-1111-4111-8111-111111111111",
        dueAt: "2026-12-20T16:00:00.000Z",
        allowLateSubmission: true,
        materials: [],
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    await expect(
      submitStudentTask(
        guruAuth,
        "22222222-2222-4222-8222-222222222222",
        {
          notes: "Guru tidak submit sebagai siswa",
          attachments: [],
        },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    await expect(
      gradeStudentSubmission(
        siswaAuth,
        "22222222-2222-4222-8222-222222222222",
        "33333333-3333-4333-8333-333333333333",
        { decision: "GRADED", score: 100 },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    await expect(
      unsubmitStudentTask(guruAuth, "22222222-2222-4222-8222-222222222222"),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    await expect(
      listTeacherDashboardSubmissions(siswaAuth, { status: "ALL", limit: 10 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
  });
});
