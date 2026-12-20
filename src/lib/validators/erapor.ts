import { z } from "zod";

export const reportCardStatusEnum = z.enum(["DRAFT", "FINALIZED", "PUBLISHED"]);

export const getGradeComponentsQuerySchema = z
  .object({
    subjectId: z.string().trim().min(1, "Mata pelajaran wajib dipilih"),
    semesterId: z.string().trim().min(1, "Semester wajib dipilih"),
  })
  .strict();

export const getStudentGradesQuerySchema = z
  .object({
    classRoomId: z.string().trim().min(1, "Kelas wajib dipilih"),
    subjectId: z.string().trim().min(1, "Mata pelajaran wajib dipilih"),
    semesterId: z.string().trim().min(1, "Semester wajib dipilih"),
  })
  .strict();

export const gradeComponentItemSchema = z
  .object({
    id: z.string().trim().min(1).optional(),
    name: z
      .string()
      .trim()
      .min(1, "Nama komponen nilai wajib diisi")
      .max(100, "Nama komponen maksimal 100 karakter"),
    weightPercent: z.coerce
      .number()
      .int("Bobot harus bilangan bulat")
      .min(1, "Bobot minimal 1%")
      .max(100, "Bobot maksimal 100%"),
  })
  .strict();

export const upsertGradeComponentsSchema = z
  .object({
    subjectId: z.string().trim().min(1, "Mata pelajaran wajib dipilih"),
    semesterId: z.string().trim().min(1, "Semester wajib dipilih"),
    components: z
      .array(gradeComponentItemSchema)
      .min(1, "Minimal 1 komponen nilai diperlukan"),
  })
  .strict();

export const bulkGradeItemSchema = z
  .object({
    studentId: z.string().trim().min(1, "Siswa wajib dipilih"),
    componentId: z.string().trim().min(1, "Komponen nilai wajib dipilih"),
    score: z.coerce
      .number()
      .min(0, "Nilai minimal 0")
      .max(100, "Nilai maksimal 100"),
    sourceExamId: z.string().trim().min(1).optional().nullable(),
  })
  .strict();

export const bulkSaveGradesSchema = z
  .object({
    subjectId: z.string().trim().min(1, "Mata pelajaran wajib dipilih"),
    semesterId: z.string().trim().min(1, "Semester wajib dipilih"),
    grades: z.array(bulkGradeItemSchema).default([]),
    syncFromExamId: z.string().trim().min(1).optional(),
    syncTargetComponentId: z.string().trim().min(1).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.grades.length === 0 && !val.syncFromExamId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["grades"],
        message: "Minimal 1 nilai atau syncFromExamId harus diberikan",
      });
    }
    if (val.syncFromExamId && !val.syncTargetComponentId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["syncTargetComponentId"],
        message: "Komponen target wajib dipilih saat sinkronisasi CBT",
      });
    }
  });

export const generateReportCardsSchema = z
  .object({
    classRoomId: z.string().trim().min(1, "Kelas wajib dipilih"),
    semesterId: z.string().trim().min(1, "Semester wajib dipilih"),
    homeroomNotesByStudent: z.record(z.string(), z.string().max(2000)).optional(),
  })
  .strict();

export const listReportCardsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    classRoomId: z.string().trim().min(1).optional(),
    semesterId: z.string().trim().min(1).optional(),
    studentId: z.string().trim().min(1).optional(),
    status: reportCardStatusEnum.optional(),
  })
  .strict();

export const publishReportCardSchema = z
  .object({
    homeroomNotes: z.string().trim().max(2000).optional().nullable(),
  })
  .strict();

export type GetGradeComponentsQuery = z.infer<typeof getGradeComponentsQuerySchema>;
export type GetStudentGradesQuery = z.infer<typeof getStudentGradesQuerySchema>;
export type UpsertGradeComponentsInput = z.infer<typeof upsertGradeComponentsSchema>;
export type BulkSaveGradesInput = z.infer<typeof bulkSaveGradesSchema>;
export type GenerateReportCardsInput = z.infer<typeof generateReportCardsSchema>;
export type ListReportCardsQuery = z.infer<typeof listReportCardsQuerySchema>;
export type PublishReportCardInput = z.infer<typeof publishReportCardSchema>;
