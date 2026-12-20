import { z } from "zod";

export const pointTypeEnum = z.enum(["ACHIEVEMENT", "VIOLATION"]);

export const approvalStatusEnum = z.enum(["PENDING", "APPROVED", "REJECTED"]);

export const guidanceTierEnum = z.enum([
  "TELADAN",
  "NORMAL",
  "SP_1",
  "SP_2",
  "SP_3",
]);

export const sanctionStatusEnum = z.enum(["OPEN", "IN_GUIDANCE", "RESOLVED"]);

const optionalDateString = z
  .string()
  .trim()
  .optional()
  .nullable()
  .refine(
    (val) => {
      if (!val) return true;
      return !Number.isNaN(Date.parse(val));
    },
    { message: "Format tanggal tidak valid" },
  );

export const pointCategoryListQuerySchema = z
  .object({
    type: pointTypeEnum.optional(),
    isActive: z
      .enum(["true", "false"])
      .transform((v) => v === "true")
      .optional(),
    search: z.string().trim().max(100).optional(),
  })
  .strict();

export const createPointCategorySchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2, "Kode kategori minimal 2 karakter")
      .max(30, "Kode kategori maksimal 30 karakter"),
    name: z
      .string()
      .trim()
      .min(2, "Nama kategori minimal 2 karakter")
      .max(120, "Nama kategori maksimal 120 karakter"),
    type: pointTypeEnum,
    points: z.coerce
      .number()
      .int("Poin harus berupa bilangan bulat")
      .min(1, "Poin minimal 1")
      .max(100, "Poin maksimal 100"),
    description: z.string().trim().max(500).optional().nullable(),
    isActive: z.boolean().default(true),
  })
  .strict();

export const pointRecordListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    studentId: z.string().trim().min(1).optional(),
    status: approvalStatusEnum.optional(),
    type: pointTypeEnum.optional(),
    semesterId: z.string().trim().min(1).optional(),
    search: z.string().trim().max(100).optional(),
    sortBy: z.enum(["occurredAt", "createdAt", "pointsSnapshot"]).default("occurredAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();

export const createPointRecordSchema = z
  .object({
    studentId: z.string().trim().min(1, "Siswa wajib dipilih"),
    categoryId: z.string().trim().min(1, "Kategori poin wajib dipilih"),
    occurredAt: optionalDateString,
    notes: z.string().trim().max(500).optional().nullable(),
    evidenceUrl: z
      .string()
      .trim()
      .max(500)
      .optional()
      .nullable()
      .or(z.literal("")),
  })
  .strict();

export const approvePointRecordSchema = z
  .object({
    status: z.enum(["APPROVED", "REJECTED"]),
  })
  .strict();

export const sanctionListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: sanctionStatusEnum.optional(),
    tier: guidanceTierEnum.optional(),
    studentId: z.string().trim().min(1).optional(),
    academicYearId: z.string().trim().min(1).optional(),
  })
  .strict();

export const updateSanctionSchema = z
  .object({
    status: sanctionStatusEnum.optional(),
    guidanceNotes: z.string().trim().max(1000).optional().nullable(),
    letterId: z.string().trim().min(1).optional().nullable(),
  })
  .strict()
  .refine(
    (data) =>
      data.status !== undefined ||
      data.guidanceNotes !== undefined ||
      data.letterId !== undefined,
    { message: "Minimal satu field harus diperbarui" },
  );

export const leaderboardQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(50).default(20),
    academicYearId: z.string().trim().min(1).optional(),
  })
  .strict();

export const createAppealSchema = z
  .object({
    pointRecordId: z.string().trim().min(1, "Catatan poin wajib dipilih"),
    reason: z
      .string()
      .trim()
      .min(10, "Alasan banding minimal 10 karakter")
      .max(1000, "Alasan banding maksimal 1000 karakter"),
    evidenceUrl: z
      .string()
      .trim()
      .max(500)
      .optional()
      .nullable()
      .or(z.literal("")),
  })
  .strict();

export const reviewAppealSchema = z
  .object({
    status: z.enum(["APPROVED", "REJECTED"]),
    reviewNotes: z.string().trim().max(1000).optional().nullable(),
  })
  .strict();

export type PointCategoryListQuery = z.infer<typeof pointCategoryListQuerySchema>;
export type CreatePointCategoryInput = z.infer<typeof createPointCategorySchema>;
export type PointRecordListQuery = z.infer<typeof pointRecordListQuerySchema>;
export type CreatePointRecordInput = z.infer<typeof createPointRecordSchema>;
export type ApprovePointRecordInput = z.infer<typeof approvePointRecordSchema>;
export type SanctionListQuery = z.infer<typeof sanctionListQuerySchema>;
export type UpdateSanctionInput = z.infer<typeof updateSanctionSchema>;
export type LeaderboardQuery = z.infer<typeof leaderboardQuerySchema>;
export type CreateAppealInput = z.infer<typeof createAppealSchema>;
export type ReviewAppealInput = z.infer<typeof reviewAppealSchema>;
