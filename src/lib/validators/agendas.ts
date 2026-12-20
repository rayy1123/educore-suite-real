import { RoleCode } from "@/lib/enums";
import { z } from "zod";

export const schoolAgendaTypeEnum = z.enum([
  "RAPAT_TEKNIS",
  "RAPAT_DINAS",
  "BRIEFING",
  "EVALUASI",
  "LAINNYA",
]);

export const schoolAgendaStatusEnum = z.enum([
  "SCHEDULED",
  "ONGOING",
  "COMPLETED",
  "CANCELLED",
]);

const hhmmRegex = /^\d{2}:\d{2}$/;

export const agendaListQuerySchema = z
  .object({
    status: schoolAgendaStatusEnum.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30),
  })
  .strict();

export const createAgendaSchema = z
  .object({
    title: z.string().trim().min(3, "Judul agenda minimal 3 karakter").max(200),
    agendaType: schoolAgendaTypeEnum.default("RAPAT_TEKNIS"),
    description: z.string().trim().max(2000).optional().nullable(),
    meetingDate: z
      .string()
      .trim()
      .refine((v) => !Number.isNaN(Date.parse(v)), "Format tanggal rapat tidak valid"),
    startTime: z.string().trim().regex(hhmmRegex, "Format jam mulai harus HH:MM"),
    endTime: z.string().trim().regex(hhmmRegex, "Format jam selesai harus HH:MM"),
    location: z.string().trim().min(2, "Lokasi rapat wajib diisi").max(160),
    targetRoles: z
      .array(z.nativeEnum(RoleCode))
      .min(1)
      .default(["GURU", "WAKIL_KEPALA_SEKOLAH", "STAF_TU", "ADMIN"]),
  })
  .strict()
  .refine((data) => data.endTime > data.startTime, {
    message: "Jam selesai harus lebih akhir dari jam mulai",
    path: ["endTime"],
  });

export const updateAgendaSchema = z
  .object({
    title: z.string().trim().min(3).max(200).optional(),
    agendaType: schoolAgendaTypeEnum.optional(),
    description: z.string().trim().max(2000).optional().nullable(),
    meetingDate: z
      .string()
      .trim()
      .refine((v) => !Number.isNaN(Date.parse(v)), "Format tanggal tidak valid")
      .optional(),
    startTime: z.string().trim().regex(hhmmRegex).optional(),
    endTime: z.string().trim().regex(hhmmRegex).optional(),
    location: z.string().trim().min(2).max(160).optional(),
    targetRoles: z.array(z.nativeEnum(RoleCode)).min(1).optional(),
    status: schoolAgendaStatusEnum.optional(),
  })
  .strict();

export type AgendaListQuery = z.infer<typeof agendaListQuerySchema>;
export type CreateAgendaInput = z.infer<typeof createAgendaSchema>;
export type UpdateAgendaInput = z.infer<typeof updateAgendaSchema>;
