import { z } from "zod";

export const letterDirectionEnum = z.enum(["INCOMING", "OUTGOING"]);

const dateStringSchema = z
  .string()
  .trim()
  .min(1, "Tanggal surat wajib diisi")
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: "Format tanggal tidak valid",
  });

export const createLetterTemplateSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2, "Kode template minimal 2 karakter")
      .max(60, "Kode template maksimal 60 karakter"),
    name: z
      .string()
      .trim()
      .min(2, "Nama template minimal 2 karakter")
      .max(150, "Nama template maksimal 150 karakter"),
    categoryCode: z
      .string()
      .trim()
      .min(1, "Kode kategori wajib diisi")
      .max(30),
    bodyHtml: z
      .string()
      .trim()
      .min(10, "Isi template minimal 10 karakter")
      .max(20000),
    isActive: z.boolean().default(true),
  })
  .strict();

export const listLettersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    direction: letterDirectionEnum.optional(),
    categoryCode: z.string().trim().min(1).optional(),
    search: z.string().trim().max(100).optional(),
  })
  .strict();

export const createLetterSchema = z
  .object({
    direction: letterDirectionEnum,
    categoryCode: z
      .string()
      .trim()
      .min(1, "Kode kategori surat wajib diisi")
      .max(30),
    subject: z
      .string()
      .trim()
      .min(2, "Perihal surat minimal 2 karakter")
      .max(300),
    recipientOrSender: z
      .string()
      .trim()
      .min(2, "Penerima / Pengirim wajib diisi")
      .max(200),
    letterDate: dateStringSchema,
    contentHtml: z.string().max(25000).optional().nullable(),
    templateId: z.string().trim().min(1).optional().nullable(),
    templateVars: z.record(z.string(), z.string()).optional(),
    relatedStudentId: z.string().trim().min(1).optional().nullable(),
    sanctionCaseId: z.string().trim().min(1).optional().nullable(),
    fileUrl: z
      .string()
      .trim()
      .max(500)
      .optional()
      .nullable()
      .or(z.literal("")),
  })
  .strict();

export type CreateLetterTemplateInput = z.infer<
  typeof createLetterTemplateSchema
>;
export type ListLettersQuery = z.infer<typeof listLettersQuerySchema>;
export type CreateLetterInput = z.infer<typeof createLetterSchema>;
