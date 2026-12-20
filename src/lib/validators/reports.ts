import { z } from "zod";

export const exportModuleEnum = z.enum([
  "EPOIN",
  "ATTENDANCE",
  "CBT",
  "ERAPOR",
  "BUKU_INDUK",
  "STUDENTS",
]);

export const exportFormatEnum = z.enum(["CSV", "XLSX"]);

export const createExportJobSchema = z
  .object({
    module: exportModuleEnum,
    format: exportFormatEnum.default("CSV"),
    filters: z
      .object({
        classRoomId: z.string().trim().min(1).optional(),
        semesterId: z.string().trim().min(1).optional(),
        startDate: z.coerce.date().optional(),
        endDate: z.coerce.date().optional(),
      })
      .strict()
      .default({}),
  })
  .strict();

export const exportJobListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export type ExportModule = z.infer<typeof exportModuleEnum>;
export type ExportFormat = z.infer<typeof exportFormatEnum>;
export type CreateExportJobInput = z.infer<typeof createExportJobSchema>;
export type ExportJobListQuery = z.infer<typeof exportJobListQuerySchema>;
