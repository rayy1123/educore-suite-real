import { z } from "zod";
import { AiApprovalStatus, AiSessionStatus } from "@/lib/enums";

export const createAiSessionSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Judul sesi minimal 1 karakter")
      .max(160, "Judul sesi maksimal 160 karakter")
      .optional(),
  })
  .strict();

export const sendAiMessageSchema = z
  .object({
    prompt: z
      .string()
      .trim()
      .min(1, "Prompt tidak boleh kosong")
      .max(4000, "Prompt maksimal 4000 karakter"),
    agentMode: z.boolean().optional(),
    attachedData: z
      .string()
      .trim()
      .max(8000, "Data lampiran maksimal 8000 karakter")
      .optional(),
  })
  .strict();

export const aiSessionListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.nativeEnum(AiSessionStatus).optional(),
    scope: z.enum(["own", "all"]).default("own"),
  })
  .strict();

export const aiApprovalDecisionSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(1, "Alasan keputusan tidak boleh kosong")
      .max(1000, "Alasan keputusan maksimal 1000 karakter")
      .optional(),
  })
  .strict();

export const aiApprovalListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.nativeEnum(AiApprovalStatus).optional(),
    sessionId: z.string().uuid("Format ID sesi tidak valid").optional(),
  })
  .strict();

export const aiAuditListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(30),
    actionType: z.string().trim().min(1).max(100).optional(),
    sessionId: z.string().uuid("Format ID sesi tidak valid").optional(),
    scope: z.enum(["own", "all"]).optional(),
  })
  .strict();

export const aiSessionIdSchema = z
  .string()
  .uuid("Format ID sesi tidak valid");

export const aiApprovalIdSchema = z
  .string()
  .uuid("Format ID persetujuan tidak valid");

export type CreateAiSessionInput = z.infer<typeof createAiSessionSchema>;
export type SendAiMessageInput = z.infer<typeof sendAiMessageSchema>;
export type AiSessionListQuery = z.infer<typeof aiSessionListQuerySchema>;
export type AiApprovalDecisionInput = z.infer<typeof aiApprovalDecisionSchema>;
export type AiApprovalListQuery = z.infer<typeof aiApprovalListQuerySchema>;
export type AiAuditListQuery = z.infer<typeof aiAuditListQuerySchema>;
