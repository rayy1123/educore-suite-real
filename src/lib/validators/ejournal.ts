import { z } from "zod";

export const journalStatusEnum = z.enum([
  "SUBMITTED",
  "VERIFIED",
  "REVISION_NEEDED",
]);

export const verifyJournalStatusEnum = z.enum(["VERIFIED", "REVISION_NEEDED"]);

const dateStringSchema = z
  .string()
  .trim()
  .min(1, "Tanggal wajib diisi")
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: "Format tanggal tidak valid",
  });

export const ejournalListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    teacherId: z.string().trim().min(1).optional(),
    classRoomId: z.string().trim().min(1).optional(),
    subjectId: z.string().trim().min(1).optional(),
    status: journalStatusEnum.optional(),
    dateFrom: dateStringSchema.optional(),
    dateTo: dateStringSchema.optional(),
    weekStart: dateStringSchema.optional(),
  })
  .strict();

export const createJournalSchema = z
  .object({
    teachingAssignmentId: z
      .string()
      .trim()
      .min(1, "Penugasan mengajar wajib dipilih"),
    date: dateStringSchema,
    topic: z
      .string()
      .trim()
      .min(2, "Topik pembelajaran minimal 2 karakter")
      .max(500, "Topik pembelajaran maksimal 500 karakter"),
    learningMethod: z
      .string()
      .trim()
      .min(2, "Metode pembelajaran minimal 2 karakter")
      .max(200, "Metode pembelajaran maksimal 200 karakter"),
    notes: z.string().trim().max(2000).optional().nullable(),
    absentCount: z.coerce.number().int().min(0).max(200).default(0),
    absentStudentIds: z.array(z.string().trim().min(1)).optional(),
    attachmentUrl: z
      .string()
      .trim()
      .max(500)
      .optional()
      .nullable()
      .or(z.literal("")),
  })
  .strict();

export const verifyJournalSchema = z
  .object({
    status: verifyJournalStatusEnum,
    verifierNotes: z.string().trim().max(2000).optional().nullable(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (
      val.status === "REVISION_NEEDED" &&
      (!val.verifierNotes || val.verifierNotes.trim().length === 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["verifierNotes"],
        message: "Catatan revisi wajib diisi jika status REVISION_NEEDED",
      });
    }
  });

export type EjournalListQuery = z.infer<typeof ejournalListQuerySchema>;
export type CreateJournalInput = z.infer<typeof createJournalSchema>;
export type VerifyJournalInput = z.infer<typeof verifyJournalSchema>;
