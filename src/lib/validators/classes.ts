import { z } from "zod";

export const classListQuerySchema = z
  .object({
    academicYearId: z.string().trim().min(1).optional(),
    majorId: z.string().trim().min(1).optional(),
    gradeLevel: z.coerce.number().int().min(10).max(12).optional(),
    search: z.string().trim().max(100).optional(),
  })
  .strict();

export const createClassSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Nama kelas minimal 2 karakter")
      .max(50, "Nama kelas maksimal 50 karakter"),
    gradeLevel: z.coerce
      .number()
      .int("Tingkat kelas harus bilangan bulat")
      .min(10, "Tingkat kelas minimal 10")
      .max(12, "Tingkat kelas maksimal 12"),
    majorId: z.string().trim().min(1, "Jurusan wajib dipilih"),
    academicYearId: z.string().trim().min(1).optional(),
    homeroomTeacherId: z.string().trim().min(1).optional().nullable(),
  })
  .strict();

export const updateClassSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Nama kelas minimal 2 karakter")
      .max(50, "Nama kelas maksimal 50 karakter")
      .optional(),
    gradeLevel: z.coerce
      .number()
      .int("Tingkat kelas harus bilangan bulat")
      .min(10, "Tingkat kelas minimal 10")
      .max(12, "Tingkat kelas maksimal 12")
      .optional(),
    majorId: z.string().trim().min(1).optional(),
    homeroomTeacherId: z.string().trim().min(1).optional().nullable(),
  })
  .strict()
  .refine(
    (data) =>
      data.name !== undefined ||
      data.gradeLevel !== undefined ||
      data.majorId !== undefined ||
      data.homeroomTeacherId !== undefined,
    { message: "Minimal satu field harus diperbarui" },
  );

export const updateClassEnrollmentsSchema = z
  .object({
    homeroomTeacherId: z.string().trim().min(1).optional().nullable(),
    studentIds: z.array(z.string().trim().min(1)),
  })
  .strict();

export const classOfficerPositionEnum = z.enum([
  "KETUA_KELAS",
  "WAKIL_KETUA",
  "SEKRETARIS",
  "BENDAHARA",
  "KEAMANAN",
  "KEBERSIHAN",
  "LAINNYA",
]);

export const upsertClassOfficerSchema = z
  .object({
    classRoomId: z.string().trim().min(1, "Kelas wajib dipilih"),
    studentId: z.string().trim().min(1, "Siswa wajib dipilih"),
    positionCode: classOfficerPositionEnum,
    positionTitle: z
      .string()
      .trim()
      .min(2, "Nama jabatan minimal 2 karakter")
      .max(60, "Nama jabatan maksimal 60 karakter"),
    notes: z.string().trim().max(300).optional().nullable(),
  })
  .strict();

export const classOfficerListQuerySchema = z
  .object({
    classRoomId: z.string().trim().min(1).optional(),
  })
  .strict();

export type ClassListQuery = z.infer<typeof classListQuerySchema>;
export type CreateClassInput = z.infer<typeof createClassSchema>;
export type UpdateClassInput = z.infer<typeof updateClassSchema>;
export type UpdateClassEnrollmentsInput = z.infer<
  typeof updateClassEnrollmentsSchema
>;
export type ClassOfficerPositionCode = z.infer<typeof classOfficerPositionEnum>;
export type UpsertClassOfficerInput = z.infer<typeof upsertClassOfficerSchema>;
export type ClassOfficerListQuery = z.infer<typeof classOfficerListQuerySchema>;
