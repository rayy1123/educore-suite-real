import { z } from "zod";

export const listArchivesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(100).optional(),
    nis: z.string().trim().max(50).optional(),
    nisn: z.string().trim().max(50).optional(),
    entryYear: z.coerce.number().int().min(1990).max(2100).optional(),
    graduationYear: z.coerce.number().int().min(1990).max(2100).optional(),
  })
  .strict();

export const generateArchiveSnapshotSchema = z
  .object({
    graduationYear: z.coerce
      .number()
      .int()
      .min(1990)
      .max(2100)
      .optional()
      .nullable(),
    certificateNumber: z.string().trim().max(100).optional().nullable(),
  })
  .strict();

export type ListArchivesQuery = z.infer<typeof listArchivesQuerySchema>;
export type GenerateArchiveSnapshotInput = z.infer<
  typeof generateArchiveSnapshotSchema
>;
