import { ModuleCode, RoleCode } from "@/lib/enums";
import { z } from "zod";

export const notificationListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    unreadOnly: z
      .enum(["true", "false"])
      .optional()
      .transform((v) => v === "true"),
  })
  .strict();

export const announcementListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const createAnnouncementSchema = z
  .object({
    title: z.string().trim().min(3).max(200),
    body: z.string().trim().min(5).max(5000),
    targetRoles: z.array(z.nativeEnum(RoleCode)).min(1),
    isPinned: z.boolean().default(false),
    expiresAt: z.coerce.date().optional(),
  })
  .strict();

export const dispatchNotificationSchema = z
  .object({
    userIds: z.array(z.string().min(1)).min(1),
    module: z.nativeEnum(ModuleCode),
    title: z.string().trim().min(1).max(200),
    message: z.string().trim().min(1).max(2000),
    actionUrl: z.string().trim().max(500).optional(),
  })
  .strict();

export type NotificationListQuery = z.infer<
  typeof notificationListQuerySchema
>;
export type AnnouncementListQuery = z.infer<
  typeof announcementListQuerySchema
>;
export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>;
export type DispatchNotificationInput = z.infer<
  typeof dispatchNotificationSchema
>;
