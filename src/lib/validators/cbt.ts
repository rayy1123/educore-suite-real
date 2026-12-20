import { z } from "zod";

export const questionTypeEnum = z.enum([
  "MULTIPLE_CHOICE",
  "TRUE_FALSE",
  "ESSAY",
]);

export const examStatusEnum = z.enum([
  "DRAFT",
  "PUBLISHED",
  "ONGOING",
  "CLOSED",
  "ARCHIVED",
]);

export const telemetryEventEnum = z.enum(["TAB_SWITCH", "FULLSCREEN_EXIT"]);

const isoDateStringSchema = z
  .string()
  .trim()
  .min(1, "Tanggal dan waktu wajib diisi")
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: "Format tanggal dan waktu tidak valid",
  });

export const questionOptionSchema = z
  .object({
    id: z.string().trim().min(1, "ID opsi wajib diisi").max(50),
    text: z.string().trim().min(1, "Teks opsi wajib diisi").max(1000),
    isCorrect: z.boolean(),
  })
  .strict();

export const createQuestionBankSchema = z
  .object({
    subjectId: z.string().trim().min(1, "Mata pelajaran wajib dipilih"),
    title: z
      .string()
      .trim()
      .min(2, "Judul bank soal minimal 2 karakter")
      .max(200, "Judul bank soal maksimal 200 karakter"),
    gradeLevel: z.coerce
      .number()
      .int()
      .min(1, "Tingkat kelas minimal 1")
      .max(13, "Tingkat kelas maksimal 13"),
  })
  .strict();

export const questionBankListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    subjectId: z.string().trim().min(1).optional(),
    gradeLevel: z.coerce.number().int().min(1).max(13).optional(),
  })
  .strict();

export const createQuestionSchema = z
  .object({
    type: questionTypeEnum,
    prompt: z
      .string()
      .trim()
      .min(1, "Pertanyaan wajib diisi")
      .max(5000, "Pertanyaan maksimal 5000 karakter"),
    options: z.array(questionOptionSchema).optional().nullable(),
    correctAnswer: z.string().trim().max(500).optional().nullable(),
    points: z.coerce.number().int().min(1).max(100).default(1),
    imageUrl: z
      .string()
      .trim()
      .max(500)
      .optional()
      .nullable()
      .or(z.literal("")),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.type === "MULTIPLE_CHOICE") {
      if (!val.options || val.options.length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["options"],
          message: "Soal pilihan ganda minimal memiliki 2 opsi jawaban",
        });
        return;
      }
      const correctCount = val.options.filter((o) => o.isCorrect).length;
      if (correctCount < 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["options"],
          message: "Minimal 1 opsi harus ditandai sebagai jawaban benar",
        });
      }
    } else if (val.type === "TRUE_FALSE") {
      const hasValidOptions =
        Array.isArray(val.options) &&
        val.options.length === 2 &&
        val.options.some((o) => o.isCorrect);
      const normalizedAnswer = val.correctAnswer?.trim().toUpperCase();
      const hasValidCorrectAnswer =
        normalizedAnswer === "TRUE" || normalizedAnswer === "FALSE";

      if (!hasValidOptions && !hasValidCorrectAnswer) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["correctAnswer"],
          message:
            "Soal Benar/Salah harus memiliki jawaban benar TRUE/FALSE atau 2 opsi dengan 1 jawaban benar",
        });
      }
    }
  });

export const examQuestionInputSchema = z
  .object({
    questionId: z.string().trim().min(1, "ID soal wajib diisi"),
    orderIndex: z.coerce.number().int().min(0).default(0),
    pointsOverride: z.coerce.number().int().min(1).max(100).optional().nullable(),
  })
  .strict();

export const examTypeEnum = z.enum([
  "UJIAN_BESAR",
  "ULANGAN_HARIAN",
  "PTS",
  "PAS",
]);

export const createExamSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(2, "Judul ujian minimal 2 karakter")
      .max(200, "Judul ujian maksimal 200 karakter"),
    examType: examTypeEnum.optional(),
    subjectId: z.string().trim().min(1, "Mata pelajaran wajib dipilih"),
    semesterId: z.string().trim().min(1, "Semester wajib dipilih"),
    classRoomIds: z
      .array(z.string().trim().min(1))
      .min(1, "Minimal 1 kelas peserta harus dipilih"),
    durationMinutes: z.coerce
      .number()
      .int()
      .min(1, "Durasi minimal 1 menit")
      .max(600, "Durasi maksimal 600 menit"),
    startAt: isoDateStringSchema,
    endAt: isoDateStringSchema,
    shuffleQuestions: z.boolean().default(false),
    showResultImmediately: z.boolean().default(false),
    questions: z
      .array(examQuestionInputSchema)
      .min(1, "Minimal 1 soal harus dilampirkan ke ujian"),
  })
  .strict()
  .refine((data) => new Date(data.endAt) > new Date(data.startAt), {
    message: "Waktu selesai ujian harus setelah waktu mulai",
    path: ["endAt"],
  });

export const examListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: examStatusEnum.optional(),
    examType: examTypeEnum.optional(),
    subjectId: z.string().trim().min(1).optional(),
    semesterId: z.string().trim().min(1).optional(),
  })
  .strict();

export const reopenOrResetAttemptSchema = z
  .object({
    action: z.enum(["REOPEN", "RESET"]),
    extraMinutes: z.coerce.number().int().min(5).max(300).default(30),
    reason: z.string().trim().min(3, "Alasan wajib diisi minimal 3 karakter").max(500),
  })
  .strict();

export const updateExamStatusSchema = z
  .object({
    status: examStatusEnum,
    endAt: isoDateStringSchema.optional(),
  })
  .strict();

export const saveAnswerSchema = z
  .object({
    questionId: z.string().trim().min(1, "ID soal wajib diisi"),
    selectedOptionId: z.string().trim().min(1).max(50).optional().nullable(),
    essayText: z.string().max(20000).optional().nullable(),
  })
  .strict()
  .refine(
    (data) =>
      data.selectedOptionId !== undefined || data.essayText !== undefined,
    {
      message: "selectedOptionId atau essayText harus disediakan",
    },
  );

export const telemetrySchema = z
  .object({
    event: telemetryEventEnum,
  })
  .strict();

export const gradeEssayItemSchema = z
  .object({
    questionId: z.string().trim().min(1, "ID soal wajib diisi"),
    scoreAwarded: z.coerce
      .number()
      .min(0, "Nilai tidak boleh negatif")
      .max(1000, "Nilai maksimal 1000"),
  })
  .strict();

export const gradeEssaySchema = z
  .object({
    grades: z
      .array(gradeEssayItemSchema)
      .min(1, "Minimal 1 nilai esai harus dikirim"),
  })
  .strict();

export type QuestionOptionInput = z.infer<typeof questionOptionSchema>;
export type CreateQuestionBankInput = z.infer<typeof createQuestionBankSchema>;
export type QuestionBankListQuery = z.infer<typeof questionBankListQuerySchema>;
export type CreateQuestionInput = z.infer<typeof createQuestionSchema>;
export type CreateExamInput = z.infer<typeof createExamSchema>;
export type ExamListQuery = z.infer<typeof examListQuerySchema>;
export type UpdateExamStatusInput = z.infer<typeof updateExamStatusSchema>;
export type SaveAnswerInput = z.infer<typeof saveAnswerSchema>;
export type TelemetryInput = z.infer<typeof telemetrySchema>;
export type GradeEssayInput = z.infer<typeof gradeEssaySchema>;
export type ExamType = z.infer<typeof examTypeEnum>;
export type ReopenOrResetAttemptInput = z.infer<
  typeof reopenOrResetAttemptSchema
>;
