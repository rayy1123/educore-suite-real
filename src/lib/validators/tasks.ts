import { z } from "zod";

function isSafeAttachmentUrl(val: string): boolean {
  const trimmed = val.trim();
  if (trimmed.startsWith("/api/v1/files/")) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export const safeUrlSchema = z
  .string()
  .trim()
  .min(1, "URL/file wajib diisi")
  .max(2048, "URL maksimal 2048 karakter")
  .refine(isSafeAttachmentUrl, "URL harus diawali http(s):// atau file terunggah EduCore");

export const taskMaterialItemSchema = z
  .object({
    id: z.string().trim().min(1).max(300),
    kind: z.enum(["FILE", "LINK"]),
    title: z.string().trim().min(1, "Judul materi wajib diisi").max(160),
    url: safeUrlSchema,
    mimeType: z.string().trim().max(150).optional().nullable(),
    size: z.number().int().nonnegative().optional().nullable(),
    fileName: z.string().trim().max(255).optional().nullable(),
  })
  .strict();

export const submissionAttachmentSchema = z
  .object({
    id: z.string().trim().min(1).max(300),
    kind: z.enum(["PHOTO", "PDF", "FILE", "LINK"]),
    title: z.string().trim().min(1, "Judul lampiran wajib diisi").max(160),
    url: safeUrlSchema,
    mimeType: z.string().trim().max(150).optional().nullable(),
    size: z.number().int().nonnegative().optional().nullable(),
    fileName: z.string().trim().max(255).optional().nullable(),
  })
  .strict();

export const createStudentTaskSchema = z
  .object({
    title: z.string().trim().min(3, "Judul tugas minimal 3 karakter").max(200),
    description: z.string().trim().max(4000).optional().nullable(),
    classRoomId: z.string().uuid("Pilih kelas tujuan yang valid"),
    subjectId: z.string().uuid("Mata pelajaran tidak valid").optional().nullable(),
    dueAt: z
      .string()
      .trim()
      .refine((v) => !Number.isNaN(Date.parse(v)), "Format tenggat waktu tidak valid"),
    allowLateSubmission: z.boolean().default(true),
    materials: z.array(taskMaterialItemSchema).max(15).default([]),
  })
  .strict();

export const updateStudentTaskSchema = z
  .object({
    title: z.string().trim().min(3, "Judul tugas minimal 3 karakter").max(200).optional(),
    description: z.string().trim().max(4000).optional().nullable(),
    classRoomId: z.string().uuid("Kelas tujuan tidak valid").optional(),
    subjectId: z.string().uuid("Mata pelajaran tidak valid").optional().nullable(),
    dueAt: z
      .string()
      .trim()
      .refine((v) => !Number.isNaN(Date.parse(v)), "Format tenggat waktu tidak valid")
      .optional(),
    allowLateSubmission: z.boolean().optional(),
    status: z.enum(["OPEN", "CLOSED"]).optional(),
    materials: z.array(taskMaterialItemSchema).max(15).optional(),
  })
  .strict();

export const submitStudentTaskSchema = z
  .object({
    notes: z.string().trim().max(4000).optional().nullable(),
    attachments: z.array(submissionAttachmentSchema).max(15).default([]),
  })
  .strict()
  .refine(
    (data) =>
      data.attachments.length > 0 ||
      Boolean(data.notes && data.notes.trim().length > 0),
    {
      message: "Lampirkan minimal 1 foto, PDF, file, link pengerjaan, atau catatan jawaban.",
      path: ["attachments"],
    },
  );

export const gradeStudentSubmissionSchema = z
  .object({
    decision: z.enum(["GRADED", "REJECTED"]).default("GRADED"),
    score: z.coerce
      .number()
      .min(0, "Nilai minimal 0")
      .max(100, "Nilai maksimal 100")
      .optional()
      .nullable(),
    teacherFeedback: z.string().trim().max(2000).optional().nullable(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.decision === "GRADED") {
      if (
        data.score === null ||
        data.score === undefined ||
        Number.isNaN(data.score)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["score"],
          message: "Nilai (0-100) wajib diisi saat menilai tugas",
        });
      }
    } else if (data.decision === "REJECTED") {
      if (!data.teacherFeedback || data.teacherFeedback.trim().length < 3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["teacherFeedback"],
          message: "Alasan penolakan / catatan revisi minimal 3 karakter",
        });
      }
    }
  });

export const teacherSubmissionsQuerySchema = z
  .object({
    status: z.enum(["PENDING", "GRADED", "REJECTED", "ALL"]).default("ALL"),
    taskId: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30),
  })
  .strict();

export const taskListQuerySchema = z
  .object({
    classRoomId: z.string().uuid().optional(),
    subjectId: z.string().uuid().optional(),
    status: z.enum(["OPEN", "CLOSED"]).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export type TaskMaterialItem = z.infer<typeof taskMaterialItemSchema>;
export type SubmissionAttachmentItem = z.infer<typeof submissionAttachmentSchema>;
export type CreateStudentTaskInput = z.infer<typeof createStudentTaskSchema>;
export type UpdateStudentTaskInput = z.infer<typeof updateStudentTaskSchema>;
export type SubmitStudentTaskInput = z.infer<typeof submitStudentTaskSchema>;
export type GradeStudentSubmissionInput = z.infer<typeof gradeStudentSubmissionSchema>;
export type TeacherSubmissionsQuery = z.infer<typeof teacherSubmissionsQuerySchema>;
export type TaskListQuery = z.infer<typeof taskListQuerySchema>;
