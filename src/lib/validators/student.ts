import { z } from "zod";

export const studentStatusEnum = z.enum([
  "ACTIVE",
  "GRADUATED",
  "TRANSFERRED",
  "SUSPENDED",
]);

export const genderEnum = z.enum(["MALE", "FEMALE"]);

export const guardianRelationEnum = z.enum(["FATHER", "MOTHER", "GUARDIAN"]);

export const guardianInputSchema = z
  .object({
    relation: guardianRelationEnum,
    fullName: z.string().trim().min(2, "Nama wali minimal 2 karakter").max(120),
    phone: z.string().trim().min(6, "Nomor telepon wali minimal 6 karakter").max(30),
    email: z
      .string()
      .trim()
      .email("Format email wali tidak valid")
      .optional()
      .nullable()
      .or(z.literal("")),
    occupation: z.string().trim().max(100).optional().nullable(),
  })
  .strict();

export const studentListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(100).optional(),
    classRoomId: z.string().trim().min(1).optional(),
    majorId: z.string().trim().min(1).optional(),
    status: studentStatusEnum.optional(),
    sortBy: z
      .enum(["createdAt", "fullName", "nis", "entryYear", "status"])
      .default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();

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

export const createStudentSchema = z
  .object({
    nis: z.string().trim().min(3, "NIS minimal 3 karakter").max(30),
    nisn: z
      .string()
      .trim()
      .min(5, "NISN minimal 5 karakter")
      .max(30)
      .optional()
      .nullable()
      .or(z.literal("")),
    fullName: z.string().trim().min(2, "Nama lengkap minimal 2 karakter").max(120),
    gender: genderEnum,
    birthPlace: z.string().trim().max(100).optional().nullable(),
    birthDate: optionalDateString,
    address: z.string().trim().max(500).optional().nullable(),
    phone: z.string().trim().max(30).optional().nullable(),
    entryYear: z.coerce.number().int().min(1990).max(2100),
    status: studentStatusEnum.default("ACTIVE"),
    classRoomId: z.string().trim().min(1).optional().nullable(),
    academicYearId: z.string().trim().min(1).optional().nullable(),
    createAccount: z.boolean().default(true),
    username: z.string().trim().min(3).max(50).optional(),
    email: z
      .string()
      .trim()
      .email("Format email tidak valid")
      .optional()
      .nullable()
      .or(z.literal("")),
    password: z
      .string()
      .min(8, "Password minimal 8 karakter")
      .max(128)
      .optional(),
    guardians: z.array(guardianInputSchema).max(5).optional(),
  })
  .strict();

export const updateStudentSchema = z
  .object({
    nis: z.string().trim().min(3, "NIS minimal 3 karakter").max(30).optional(),
    nisn: z
      .string()
      .trim()
      .min(5, "NISN minimal 5 karakter")
      .max(30)
      .optional()
      .nullable()
      .or(z.literal("")),
    fullName: z.string().trim().min(2).max(120).optional(),
    gender: genderEnum.optional(),
    birthPlace: z.string().trim().max(100).optional().nullable(),
    birthDate: optionalDateString,
    address: z.string().trim().max(500).optional().nullable(),
    phone: z.string().trim().max(30).optional().nullable(),
    entryYear: z.coerce.number().int().min(1990).max(2100).optional(),
    status: studentStatusEnum.optional(),
    classRoomId: z.string().trim().min(1).optional().nullable(),
    academicYearId: z.string().trim().min(1).optional().nullable(),
    guardians: z.array(guardianInputSchema).max(5).optional(),
  })
  .strict();

export const studentImportRowSchema = z
  .object({
    nis: z.string().trim().min(3, "NIS minimal 3 karakter").max(30),
    nisn: z
      .string()
      .trim()
      .max(30)
      .optional()
      .nullable()
      .or(z.literal("")),
    fullName: z.string().trim().min(2, "Nama lengkap minimal 2 karakter").max(120),
    gender: z.preprocess((val) => {
      if (typeof val === "string") {
        const u = val.trim().toUpperCase();
        if (u === "L" || u === "LAKI-LAKI" || u === "M") return "MALE";
        if (u === "P" || u === "PEREMPUAN" || u === "F") return "FEMALE";
        return u;
      }
      return val;
    }, genderEnum),
    birthPlace: z.string().trim().max(100).optional().nullable(),
    birthDate: optionalDateString,
    address: z.string().trim().max(500).optional().nullable(),
    phone: z.string().trim().max(30).optional().nullable(),
    entryYear: z.coerce.number().int().min(1990).max(2100).default(2026),
    className: z.string().trim().max(60).optional().nullable(),
    guardianName: z.string().trim().max(120).optional().nullable(),
    guardianPhone: z.string().trim().max(30).optional().nullable(),
    guardianRelation: z.preprocess((val) => {
      if (typeof val === "string" && val.trim()) {
        return val.trim().toUpperCase();
      }
      return "GUARDIAN";
    }, guardianRelationEnum),
  })
  .strict();

export type StudentListQuery = z.infer<typeof studentListQuerySchema>;
export type CreateStudentInput = z.infer<typeof createStudentSchema>;
export type UpdateStudentInput = z.infer<typeof updateStudentSchema>;
export type StudentImportRowInput = z.infer<typeof studentImportRowSchema>;
