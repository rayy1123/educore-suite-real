import { ModuleCode, RoleCode } from "@/lib/enums";
import { z } from "zod";

export const userListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    roleCode: z.nativeEnum(RoleCode).optional(),
    isActive: z
      .enum(["true", "false"])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === "true")),
    search: z.string().trim().max(120).optional(),
  })
  .strict();

export const createUserSchema = z
  .object({
    username: z
      .string()
      .trim()
      .min(3)
      .max(60)
      .regex(/^[a-zA-Z0-9._-]+$/, "Username hanya boleh huruf, angka, ., _, -"),
    email: z.string().trim().email().optional().or(z.literal("")),
    password: z.string().min(8, "Password minimal 8 karakter").max(128),
    roleCode: z.nativeEnum(RoleCode),
    isActive: z.boolean().default(true),
  })
  .strict();

export const updateUserSchema = z
  .object({
    email: z.string().trim().email().nullable().optional().or(z.literal("")),
    roleCode: z.nativeEnum(RoleCode).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    newPassword: z.string().min(8, "Password minimal 8 karakter").max(128),
  })
  .strict();

export const updateRolePermissionsMatrixSchema = z
  .object({
    entries: z
      .array(
        z
          .object({
            roleCode: z.nativeEnum(RoleCode),
            module: z.nativeEnum(ModuleCode),
            actions: z.array(
              z.enum([
                "READ",
                "CREATE",
                "UPDATE",
                "DELETE",
                "APPROVE",
                "EXPORT",
              ]),
            ),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export type UserListQuery = z.infer<typeof userListQuerySchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type UpdateRolePermissionsMatrixInput = z.infer<
  typeof updateRolePermissionsMatrixSchema
>;
