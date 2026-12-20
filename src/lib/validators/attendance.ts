import { z } from "zod";

export const attendanceScopeEnum = z.enum(["DAILY", "SUBJECT"]);

export const attendanceStatusEnum = z.enum(["HADIR", "IZIN", "SAKIT", "ALPHA"]);

const dateStringSchema = z
  .string()
  .trim()
  .min(1, "Tanggal wajib diisi")
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: "Format tanggal tidak valid",
  });

const optionalDateString = z
  .string()
  .trim()
  .optional()
  .refine((val) => !val || !Number.isNaN(Date.parse(val)), {
    message: "Format tanggal tidak valid",
  });

export const attendanceSessionListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    date: optionalDateString,
    classRoomId: z.string().trim().min(1).optional(),
    scope: attendanceScopeEnum.optional(),
    semesterId: z.string().trim().min(1).optional(),
  })
  .strict();

export const bulkAttendanceRecordInputSchema = z
  .object({
    studentId: z.string().trim().min(1, "ID siswa wajib diisi"),
    status: attendanceStatusEnum,
    notes: z.string().trim().max(300).optional().nullable(),
    attachmentUrl: z
      .string()
      .trim()
      .max(500)
      .optional()
      .nullable()
      .or(z.literal("")),
  })
  .strict();

export const submitBulkSessionSchema = z
  .object({
    scope: attendanceScopeEnum,
    classRoomId: z.string().trim().min(1, "Kelas wajib dipilih"),
    date: dateStringSchema,
    teachingAssignmentId: z.string().trim().min(1).optional().nullable(),
    records: z
      .array(bulkAttendanceRecordInputSchema)
      .min(1, "Minimal 1 data absensi siswa harus diisi"),
  })
  .strict();

export const attendanceAnalyticsQuerySchema = z
  .object({
    studentId: z.string().trim().min(1).optional(),
    classRoomId: z.string().trim().min(1).optional(),
    semesterId: z.string().trim().min(1).optional(),
  })
  .strict();

export const createQrSchema = z
  .object({
    classRoomId: z.string().trim().min(1, "Kelas wajib dipilih"),
    scope: attendanceScopeEnum.default("DAILY"),
    teachingAssignmentId: z.string().trim().min(1).optional().nullable(),
    expiresInMinutes: z.coerce
      .number()
      .int("Durasi kadaluarsa harus berupa bilangan bulat")
      .min(5, "Durasi minimal 5 menit")
      .max(120, "Durasi maksimal 120 menit")
      .default(15),
  })
  .strict();

export const facePoseEnum = z.enum(["FRONT", "LEFT", "RIGHT"]);

export const faceDescriptorSchema = z
  .array(z.number().min(-50).max(255))
  .refine((arr) => arr.length === 16 || arr.length === 144, {
    message: "Descriptor wajah harus berisi 16 atau 144 nilai biometrik",
  });

const vermukGpsFields = {
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  accuracyMeters: z.number().min(0).max(50000).optional(),
  facePhotoBase64: z
    .string()
    .max(3_000_000, "Ukuran foto verifikasi muka maksimal 2 MB")
    .optional(),
  facePoseRequested: facePoseEnum.optional(),
  faceDescriptor: faceDescriptorSchema.optional(),
  faceChallengeToken: z.string().min(10).max(600).optional(),
  livenessScore: z.number().min(0).max(100).optional(),
};

export const enrollFaceProfileSchema = z
  .object({
    frontPhotoBase64: z
      .string()
      .min(50, "Foto wajah menghadap depan wajib diambil")
      .max(3_000_000, "Ukuran foto depan maksimal 2 MB"),
    leftPhotoBase64: z
      .string()
      .min(50, "Foto wajah menghadap samping kiri wajib diambil")
      .max(3_000_000, "Ukuran foto samping kiri maksimal 2 MB"),
    rightPhotoBase64: z
      .string()
      .min(50, "Foto wajah menghadap samping kanan wajib diambil")
      .max(3_000_000, "Ukuran foto samping kanan maksimal 2 MB"),
    frontDescriptor: faceDescriptorSchema.optional(),
    leftDescriptor: faceDescriptorSchema.optional(),
    rightDescriptor: faceDescriptorSchema.optional(),
    calibratedThreshold: z.number().min(72).max(95).optional(),
  })
  .strict();

export const scanQrSchema = z
  .object({
    token: z.string().trim().min(1, "Token QR wajib diisi").max(200),
    ...vermukGpsFields,
  })
  .strict();

export const selfCheckinSchema = z
  .object({
    latitude: z.number().min(-90, "Latitude tidak valid").max(90, "Latitude tidak valid"),
    longitude: z.number().min(-180, "Longitude tidak valid").max(180, "Longitude tidak valid"),
    accuracyMeters: z.number().min(0).max(50000).optional(),
    facePhotoBase64: z
      .string()
      .min(50, "Foto verifikasi muka wajib diambil terlebih dahulu")
      .max(3_000_000, "Ukuran foto verifikasi muka maksimal 2 MB"),
    facePoseRequested: facePoseEnum.optional(),
    faceDescriptor: faceDescriptorSchema.optional(),
    faceChallengeToken: z.string().min(10).max(600).optional(),
    livenessScore: z.number().min(0).max(100).optional(),
  })
  .strict();

export const recordPiketLateSchema = z
  .object({
    studentId: z.string().trim().min(1, "Siswa wajib dipilih"),
    categoryId: z.string().trim().min(1).optional(),
    arrivalTime: z
      .string()
      .trim()
      .regex(/^\d{2}:\d{2}$/, "Format jam datang harus HH:MM"),
    date: dateStringSchema,
    notes: z.string().trim().max(300).optional().nullable(),
  })
  .strict();

export type AttendanceSessionListQuery = z.infer<
  typeof attendanceSessionListQuerySchema
>;
export type SubmitBulkSessionInput = z.infer<typeof submitBulkSessionSchema>;
export type AttendanceAnalyticsQuery = z.infer<
  typeof attendanceAnalyticsQuerySchema
>;
export type CreateQrInput = z.infer<typeof createQrSchema>;
export type FacePose = z.infer<typeof facePoseEnum>;
export type EnrollFaceProfileInput = z.infer<typeof enrollFaceProfileSchema>;
export type ScanQrInput = z.infer<typeof scanQrSchema>;
export type SelfCheckinInput = z.infer<typeof selfCheckinSchema>;
export type RecordPiketLateInput = z.infer<typeof recordPiketLateSchema>;
