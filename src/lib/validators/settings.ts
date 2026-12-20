import { ModuleCode } from "@/lib/enums";
import { z } from "zod";

export const updateSchoolSettingSchema = z
  .object({
    schoolName: z.string().trim().min(2).max(200).optional(),
    npsn: z.string().trim().max(30).nullable().optional(),
    address: z.string().trim().max(500).nullable().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    email: z.string().trim().email().nullable().optional().or(z.literal("")),
    principalName: z.string().trim().max(150).nullable().optional(),
    principalNip: z.string().trim().max(40).nullable().optional(),
    logoUrl: z.string().trim().max(500).nullable().optional(),
    epoinResetPolicy: z.enum(["RESET_ANNUAL", "CARRY_OVER"]).optional(),
    defaultAccent: z
      .enum(["indigo", "emerald", "sky", "amber", "rose"])
      .optional(),
    schoolLatitude: z.coerce.number().min(-90).max(90).optional(),
    schoolLongitude: z.coerce.number().min(-180).max(180).optional(),
    attendanceRadiusMeters: z.coerce.number().int().min(20).max(5000).optional(),
    requireFaceVerification: z.boolean().optional(),
    requireGeofence: z.boolean().optional(),
    attendanceDeadlineTime: z
      .string()
      .trim()
      .regex(/^\d{2}:\d{2}$/, "Format batas absen harus HH:MM (mis. 07:15)")
      .optional(),
    autoNotifyAbsentAfterDeadline: z.boolean().optional(),
    selfCheckinOpenTime: z
      .string()
      .trim()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Format jam buka absen mandiri harus HH:MM (mis. 06:30)")
      .optional(),
    selfCheckinCloseTime: z
      .string()
      .trim()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Format jam tutup absen mandiri harus HH:MM (mis. 07:30)")
      .optional(),
    enforceSelfCheckinWindow: z.boolean().optional(),
    schoolStampUrl: z.string().trim().max(500).nullable().optional(),
    principalSignatureUrl: z.string().trim().max(500).nullable().optional(),
  })
  .strict()
  .refine(
    (d) =>
      !d.selfCheckinOpenTime ||
      !d.selfCheckinCloseTime ||
      d.selfCheckinCloseTime > d.selfCheckinOpenTime,
    {
      message: "Jam tutup absen mandiri harus setelah jam buka",
      path: ["selfCheckinCloseTime"],
    },
  );

export const createAcademicYearSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(4)
      .max(30)
      .regex(/^\d{4}\/\d{4}$/, "Format tahun ajaran harus YYYY/YYYY"),
    startDate: z.coerce.date(),
    endDate: z.coerce.date(),
  })
  .strict()
  .refine((d) => d.endDate > d.startDate, {
    message: "Tanggal selesai harus lebih besar dari tanggal mulai",
    path: ["endDate"],
  });

export const activateAcademicYearSchema = z
  .object({
    semesterId: z.string().trim().min(1).optional(),
  })
  .strict();

export const auditLogListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    module: z.nativeEnum(ModuleCode).optional(),
    action: z.string().trim().max(50).optional(),
    actorUserId: z.string().trim().max(100).optional(),
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().optional(),
  })
  .strict();

export type UpdateSchoolSettingInput = z.infer<
  typeof updateSchoolSettingSchema
>;
export type CreateAcademicYearInput = z.infer<typeof createAcademicYearSchema>;
export type ActivateAcademicYearInput = z.infer<
  typeof activateAcademicYearSchema
>;
export type AuditLogListQuery = z.infer<typeof auditLogListQuerySchema>;
