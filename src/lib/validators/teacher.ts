import { z } from "zod";

export const staffTypeEnum = z.enum([
  "TEACHER",
  "TU_STAFF",
  "PIKET",
  "PEMBINA",
]);

export const teacherListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(100).optional(),
    staffType: staffTypeEnum.optional(),
    isActive: z.enum(["true", "false"]).optional(),
    sortBy: z
      .enum(["createdAt", "fullName", "nip", "staffType"])
      .default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();

export const createTeacherSchema = z
  .object({
    nip: z
      .string()
      .trim()
      .min(5, "NIP minimal 5 karakter")
      .max(30)
      .optional()
      .nullable()
      .or(z.literal("")),
    nuptk: z
      .string()
      .trim()
      .min(5, "NUPTK minimal 5 karakter")
      .max(30)
      .optional()
      .nullable()
      .or(z.literal("")),
    fullName: z.string().trim().min(2, "Nama lengkap minimal 2 karakter").max(120),
    staffType: staffTypeEnum,
    phone: z.string().trim().max(30).optional().nullable(),
    email: z
      .string()
      .trim()
      .email("Format email tidak valid")
      .optional()
      .nullable()
      .or(z.literal("")),
    username: z.string().trim().min(3, "Username minimal 3 karakter").max(50),
    password: z.string().min(8, "Password minimal 8 karakter").max(128),
    isActive: z.boolean().default(true),
  })
  .strict();

export const updateTeacherSchema = z
  .object({
    nip: z
      .string()
      .trim()
      .min(5, "NIP minimal 5 karakter")
      .max(30)
      .optional()
      .nullable()
      .or(z.literal("")),
    nuptk: z
      .string()
      .trim()
      .min(5, "NUPTK minimal 5 karakter")
      .max(30)
      .optional()
      .nullable()
      .or(z.literal("")),
    fullName: z.string().trim().min(2).max(120).optional(),
    staffType: staffTypeEnum.optional(),
    phone: z.string().trim().max(30).optional().nullable(),
    email: z
      .string()
      .trim()
      .email("Format email tidak valid")
      .optional()
      .nullable()
      .or(z.literal("")),
    isActive: z.boolean().optional(),
  })
  .strict();

export const assignTeachingSchema = z
  .object({
    subjectId: z.string().trim().min(1).optional(),
    classRoomId: z.string().trim().min(1).optional(),
    semesterId: z.string().trim().min(1).optional(),
    homeroomClassRoomId: z.string().trim().min(1).optional().nullable(),
  })
  .strict()
  .refine(
    (data) => {
      const hasTeaching =
        Boolean(data.subjectId) &&
        Boolean(data.classRoomId) &&
        Boolean(data.semesterId);
      const hasHomeroom = data.homeroomClassRoomId !== undefined;
      return hasTeaching || hasHomeroom;
    },
    {
      message:
        "Harus menyertakan penugasan mengajar (subjectId, classRoomId, semesterId) atau homeroomClassRoomId",
    },
  );

export type TeacherListQuery = z.infer<typeof teacherListQuerySchema>;
export type CreateTeacherInput = z.infer<typeof createTeacherSchema>;
export type UpdateTeacherInput = z.infer<typeof updateTeacherSchema>;
export type AssignTeachingInput = z.infer<typeof assignTeachingSchema>;
