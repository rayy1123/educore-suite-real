import { z } from "zod";

export const examEventStatusSchema = z.enum([
  "DRAFT",
  "PUBLISHED",
  "ONGOING",
  "CLOSED",
  "CANCELLED",
]);

const uuidSchema = z.string().uuid("ID harus berupa UUID yang valid");

const isoDateTimeSchema = z
  .string()
  .trim()
  .min(1, "Tanggal dan waktu wajib diisi")
  .refine((v) => !Number.isNaN(Date.parse(v)), {
    message: "Format tanggal dan waktu tidak valid",
  });

export const examEventListQuerySchema = z
  .object({
    status: examEventStatusSchema.optional(),
    semesterId: uuidSchema.optional(),
  })
  .strict();

export const createExamEventSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, "Judul event ujian minimal 3 karakter")
      .max(200, "Judul event ujian maksimal 200 karakter"),
    description: z.string().trim().max(1000).optional().nullable(),
    semesterId: uuidSchema.optional(),
    startsAt: isoDateTimeSchema,
    endsAt: isoDateTimeSchema,
    defaultRoomCapacity: z.coerce.number().int().min(1).max(100).default(36),
    examIds: z
      .array(uuidSchema)
      .min(1, "Minimal pilih 1 ujian CBT untuk event ini"),
    status: examEventStatusSchema.default("DRAFT"),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (Date.parse(val.endsAt) <= Date.parse(val.startsAt)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endsAt"],
        message: "Waktu selesai harus lebih besar dari waktu mulai",
      });
    }
  });

export const updateExamEventSchema = z
  .object({
    title: z.string().trim().min(3).max(200).optional(),
    description: z.string().trim().max(1000).optional().nullable(),
    startsAt: isoDateTimeSchema.optional(),
    endsAt: isoDateTimeSchema.optional(),
    defaultRoomCapacity: z.coerce.number().int().min(1).max(100).optional(),
    examIds: z.array(uuidSchema).min(1).optional(),
    status: examEventStatusSchema.optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.startsAt && val.endsAt && Date.parse(val.endsAt) <= Date.parse(val.startsAt)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endsAt"],
        message: "Waktu selesai harus lebih besar dari waktu mulai",
      });
    }
  });

export const createExamRoomSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(1, "Kode ruang wajib diisi")
      .max(30, "Kode ruang maksimal 30 karakter"),
    name: z
      .string()
      .trim()
      .min(2, "Nama ruang wajib diisi")
      .max(120, "Nama ruang maksimal 120 karakter"),
    location: z.string().trim().max(120).optional().nullable(),
    capacity: z.coerce.number().int().min(1).max(100).default(36),
    displayOrder: z.coerce.number().int().min(1).max(200).optional(),
    proctorTeacherIds: z.array(uuidSchema).max(5).optional(),
  })
  .strict();

export const updateExamRoomSchema = z
  .object({
    code: z.string().trim().min(1).max(30).optional(),
    name: z.string().trim().min(2).max(120).optional(),
    location: z.string().trim().max(120).optional().nullable(),
    capacity: z.coerce.number().int().min(1).max(100).optional(),
    displayOrder: z.coerce.number().int().min(1).max(200).optional(),
  })
  .strict();

export const autoAllocateEventSchema = z
  .object({
    strategy: z.enum(["CLASS_GROUPED", "ALPHABETICAL"]).default("CLASS_GROUPED"),
    createMissingRooms: z.boolean().default(true),
    roomCapacity: z.coerce.number().int().min(1).max(100).optional(),
    proctorTeacherIds: z.array(uuidSchema).optional(),
    replaceExisting: z.boolean().default(true),
  })
  .strict();

export const updateRoomRosterSchema = z
  .object({
    studentIds: z.array(uuidSchema).max(100).optional(),
    proctorTeacherIds: z.array(uuidSchema).max(5).optional(),
  })
  .strict()
  .refine(
    (v) => v.studentIds !== undefined || v.proctorTeacherIds !== undefined,
    { message: "Sertakan daftar studentIds atau proctorTeacherIds untuk diperbarui" },
  );

export const monitoringDisplayStatusSchema = z.enum([
  "ALL",
  "NOT_STARTED",
  "IN_PROGRESS",
  "DISCONNECTED",
  "OFFLINE",
  "NOT_SHARING",
  "SUBMITTED",
  "FLAGGED",
  "EXPIRED",
]);

export const roomMonitoringQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(36).default(36),
    status: monitoringDisplayStatusSchema.default("ALL"),
    search: z.string().trim().max(120).optional(),
  })
  .strict();

export const createProctorNoteSchema = z
  .object({
    note: z
      .string()
      .trim()
      .min(2, "Catatan pengawas minimal 2 karakter")
      .max(1000, "Catatan pengawas maksimal 1000 karakter"),
  })
  .strict();

export const updateParticipantFlagSchema = z
  .object({
    flagged: z.boolean(),
    reason: z
      .string()
      .trim()
      .min(3, "Alasan penandaan minimal 3 karakter")
      .max(500, "Alasan penandaan maksimal 500 karakter")
      .optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.flagged && (!val.reason || val.reason.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reason"],
        message: "Alasan wajib diisi (minimal 3 karakter) saat menandai peserta",
      });
    }
  });

export const mediaTokenRequestSchema = z
  .object({
    attemptId: uuidSchema.optional(),
  })
  .strict();

export const proctoringMediaEventTypeSchema = z.enum([
  "SCREEN_SHARE_REQUESTED",
  "SCREEN_SHARE_GRANTED",
  "SCREEN_SHARE_DECLINED",
  "SCREEN_SHARE_STOPPED",
  "SCREEN_SHARE_UNSUPPORTED",
  "STREAM_CONNECTED",
  "STREAM_DISCONNECTED",
  "PROCTOR_OPENED_STREAM",
  "PROCTOR_CLOSED_STREAM",
]);

export const proctoringMediaEventSchema = z
  .object({
    event: proctoringMediaEventTypeSchema,
    attemptId: uuidSchema.optional(),
    studentId: uuidSchema.optional(),
    detail: z.string().trim().max(300).optional(),
  })
  .strict();

export type ExamEventListQuery = z.infer<typeof examEventListQuerySchema>;
export type CreateExamEventInput = z.infer<typeof createExamEventSchema>;
export type UpdateExamEventInput = z.infer<typeof updateExamEventSchema>;
export type CreateExamRoomInput = z.infer<typeof createExamRoomSchema>;
export type UpdateExamRoomInput = z.infer<typeof updateExamRoomSchema>;
export type AutoAllocateEventInput = z.infer<typeof autoAllocateEventSchema>;
export type UpdateRoomRosterInput = z.infer<typeof updateRoomRosterSchema>;
export type MonitoringDisplayStatus = z.infer<typeof monitoringDisplayStatusSchema>;
export type RoomMonitoringQuery = z.infer<typeof roomMonitoringQuerySchema>;
export type CreateProctorNoteInput = z.infer<typeof createProctorNoteSchema>;
export type UpdateParticipantFlagInput = z.infer<typeof updateParticipantFlagSchema>;
export type MediaTokenRequestInput = z.infer<typeof mediaTokenRequestSchema>;
export type ProctoringMediaEventType = z.infer<typeof proctoringMediaEventTypeSchema>;
export type ProctoringMediaEventInput = z.infer<typeof proctoringMediaEventSchema>;
