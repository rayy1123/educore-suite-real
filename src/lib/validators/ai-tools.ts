import { z } from "zod";
import { AppError } from "@/lib/api-response";
import { AttendanceStatus, GuidanceTier, RoleCode, StudentStatus } from "@/lib/enums";
import type { AiToolDeclaration } from "@/modules/ai/provider";

export const AI_PHASE2_TOOL_NAMES = [
  "get_attendance_data",
  "get_attendance_summary",
  "compare_class_attendance",
  "identify_attendance_anomalies",
  "get_student_information",
  "get_class_information",
  "get_class_schedule",
  "get_teacher_information",
  "generate_attendance_report",
  "generate_class_comparison_report",
  "generate_school_summary",
  "draft_notification",
] as const;

export const AI_EXTRA_TOOL_NAMES = [
  "get_epoin_overview",
] as const;

export const AI_PHASE4_TOOL_NAMES = [
  "request_approval",
  "execute_approved_action",
] as const;

export const AI_ALL_TOOL_NAMES = [
  ...AI_PHASE2_TOOL_NAMES,
  ...AI_EXTRA_TOOL_NAMES,
  ...AI_PHASE4_TOOL_NAMES,
] as const;

export type AiPhase2ToolName = (typeof AI_PHASE2_TOOL_NAMES)[number];
export type AiPhase4ToolName = (typeof AI_PHASE4_TOOL_NAMES)[number];
export type AiToolName = (typeof AI_ALL_TOOL_NAMES)[number];

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = value.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export const isoDateSchema = z
  .string()
  .trim()
  .refine(isValidIsoDate, {
    message: "Format tanggal harus YYYY-MM-DD yang valid",
  });

const idStringSchema = z
  .string()
  .trim()
  .min(1, "ID tidak boleh kosong")
  .max(100, "ID maksimal 100 karakter");

const attendanceStatusSchema = z.nativeEnum(AttendanceStatus);
const guidanceTierSchema = z.nativeEnum(GuidanceTier);
const studentStatusSchema = z.nativeEnum(StudentStatus);
const roleCodeSchema = z.nativeEnum(RoleCode);
const staffTypeSchema = z.enum(["TEACHER", "TU_STAFF", "PIKET", "PEMBINA"]);

export function assertValidDateRange(
  startDate: string,
  endDate: string,
): void {
  if (!isValidIsoDate(startDate)) {
    throw new AppError("VALIDATION_ERROR", "Format start_date harus YYYY-MM-DD yang valid", [
      { field: "start_date", message: "Format tanggal harus YYYY-MM-DD yang valid" },
    ]);
  }
  if (!isValidIsoDate(endDate)) {
    throw new AppError("VALIDATION_ERROR", "Format end_date harus YYYY-MM-DD yang valid", [
      { field: "end_date", message: "Format tanggal harus YYYY-MM-DD yang valid" },
    ]);
  }
  if (startDate > endDate) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Rentang tanggal tidak valid: start_date tidak boleh lebih besar dari end_date",
      [
        {
          field: "start_date",
          message: "start_date tidak boleh lebih besar dari end_date",
        },
      ],
    );
  }
}

export function parseAiToolInput<TSchema extends z.ZodTypeAny>(
  schema: TSchema,
  rawInput: unknown,
): z.infer<TSchema> {
  const parsed = schema.safeParse(rawInput ?? {});
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => ({
      field: issue.path.join(".") || undefined,
      message: issue.message,
    }));
    throw new AppError(
      "VALIDATION_ERROR",
      details[0]?.message ?? "Parameter tool AI tidak valid",
      details,
    );
  }
  return parsed.data;
}

function addDateRangeCheck<
  T extends z.ZodRawShape,
>(schema: z.ZodObject<T, "strict">) {
  return schema.superRefine((val, ctx) => {
    const startDate = (val as { start_date?: string }).start_date;
    const endDate = (val as { end_date?: string }).end_date;
    if (startDate && endDate && startDate > endDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["start_date"],
        message: "start_date tidak boleh lebih besar dari end_date",
      });
    }
  });
}

export const getAttendanceDataInputSchema = addDateRangeCheck(
  z
    .object({
      start_date: isoDateSchema,
      end_date: isoDateSchema,
      class_id: idStringSchema.optional(),
      attendance_status: attendanceStatusSchema.optional(),
      limit: z.coerce.number().int().min(1).max(500).default(100),
    })
    .strict(),
);

export const getAttendanceSummaryInputSchema = addDateRangeCheck(
  z
    .object({
      start_date: isoDateSchema,
      end_date: isoDateSchema,
      class_id: idStringSchema.optional(),
    })
    .strict(),
);

export const compareClassAttendanceInputSchema = addDateRangeCheck(
  z
    .object({
      start_date: isoDateSchema,
      end_date: isoDateSchema,
      grade_level: z.coerce.number().int().min(10).max(12).optional(),
    })
    .strict(),
);

export const identifyAttendanceAnomaliesInputSchema = addDateRangeCheck(
  z
    .object({
      start_date: isoDateSchema,
      end_date: isoDateSchema,
      class_id: idStringSchema.optional(),
    })
    .strict(),
);

export const getStudentInformationInputSchema = z
  .object({
    search: z.string().trim().min(1).max(100).optional(),
    class_id: idStringSchema.optional(),
    status: studentStatusSchema.optional(),
    sort_by: z.enum(["name", "newest"]).optional().default("name"),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  })
  .strict();

export const getClassInformationInputSchema = z
  .object({
    class_id: idStringSchema.optional(),
    grade_level: z.coerce.number().int().min(10).max(12).optional(),
    major_code: z.string().trim().min(1).max(30).optional(),
  })
  .strict();

export const getClassScheduleInputSchema = z
  .object({
    class_id: idStringSchema.optional(),
    teacher_id: idStringSchema.optional(),
  })
  .strict();

export const getTeacherInformationInputSchema = z
  .object({
    search: z.string().trim().min(1).max(100).optional(),
    staff_type: staffTypeSchema.optional(),
  })
  .strict();

export const generateAttendanceReportInputSchema = addDateRangeCheck(
  z
    .object({
      start_date: isoDateSchema,
      end_date: isoDateSchema,
      class_id: idStringSchema.optional(),
    })
    .strict(),
);

export const generateClassComparisonReportInputSchema = addDateRangeCheck(
  z
    .object({
      start_date: isoDateSchema,
      end_date: isoDateSchema,
      grade_level: z.coerce.number().int().min(10).max(12).optional(),
    })
    .strict(),
);

export const generateSchoolSummaryInputSchema = addDateRangeCheck(
  z
    .object({
      start_date: isoDateSchema.optional(),
      end_date: isoDateSchema.optional(),
    })
    .strict(),
);

export const draftNotificationInputSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(2, "Judul notifikasi minimal 2 karakter")
      .max(160, "Judul notifikasi maksimal 160 karakter"),
    message: z
      .string()
      .trim()
      .min(2, "Isi pesan notifikasi minimal 2 karakter")
      .max(2000, "Isi pesan notifikasi maksimal 2000 karakter"),
    target_role: roleCodeSchema.optional(),
    target_class_ids: z.array(idStringSchema).min(1).max(50).optional(),
    target_user_ids: z.array(idStringSchema).min(1).max(100).optional(),
    reason: z
      .string()
      .trim()
      .min(2, "Alasan pembuatan notifikasi minimal 2 karakter")
      .max(500, "Alasan maksimal 500 karakter"),
  })
  .strict()
  .superRefine((val, ctx) => {
    const hasRole = Boolean(val.target_role);
    const hasClasses = Boolean(
      val.target_class_ids && val.target_class_ids.length > 0,
    );
    const hasUsers = Boolean(
      val.target_user_ids && val.target_user_ids.length > 0,
    );
    if (!hasRole && !hasClasses && !hasUsers) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["target_role"],
        message:
          "Minimal satu target penerima (target_role, target_class_ids, atau target_user_ids) wajib diisi",
      });
    }
  });

export const requestApprovalInputSchema = z
  .object({
    action_type: z.enum([
      "SEND_NOTIFICATION",
      "CREATE_ANNOUNCEMENT",
      "CREATE_EJOURNAL",
      "CREATE_SCHOOL_EVENT",
      "CREATE_EPOIN_BATCH",
    ]),
    action_title: z
      .string()
      .trim()
      .min(2, "Judul persetujuan minimal 2 karakter")
      .max(160, "Judul persetujuan maksimal 160 karakter"),
    explanation: z
      .string()
      .trim()
      .min(2, "Penjelasan persetujuan minimal 2 karakter")
      .max(1000, "Penjelasan persetujuan maksimal 1000 karakter"),
    action_payload: z.record(z.unknown()),
    session_id: z.string().uuid("Format session_id tidak valid").optional(),
    task_id: z.string().uuid("Format task_id tidak valid").optional(),
    expires_in_hours: z.coerce.number().int().min(1).max(168).default(48),
  })
  .strict();

export const executeApprovedActionInputSchema = z
  .object({
    approval_id: z.string().uuid("Format approval_id tidak valid"),
  })
  .strict();

export const getEpoinOverviewInputSchema = z
  .object({
    class_id: z.string().uuid("Format class_id tidak valid").optional(),
    guidance_tier: guidanceTierSchema.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(15),
  })
  .strict();

export const AI_TOOL_SCHEMAS = {
  get_attendance_data: getAttendanceDataInputSchema,
  get_attendance_summary: getAttendanceSummaryInputSchema,
  compare_class_attendance: compareClassAttendanceInputSchema,
  identify_attendance_anomalies: identifyAttendanceAnomaliesInputSchema,
  get_student_information: getStudentInformationInputSchema,
  get_class_information: getClassInformationInputSchema,
  get_class_schedule: getClassScheduleInputSchema,
  get_teacher_information: getTeacherInformationInputSchema,
  generate_attendance_report: generateAttendanceReportInputSchema,
  generate_class_comparison_report: generateClassComparisonReportInputSchema,
  generate_school_summary: generateSchoolSummaryInputSchema,
  draft_notification: draftNotificationInputSchema,
} as const;

export const AI_ALL_TOOL_SCHEMAS = {
  ...AI_TOOL_SCHEMAS,
  get_epoin_overview: getEpoinOverviewInputSchema,
  request_approval: requestApprovalInputSchema,
  execute_approved_action: executeApprovedActionInputSchema,
} as const;

export const AI_TOOL_DECLARATIONS: AiToolDeclaration[] = [
  {
    name: "get_attendance_data",
    description:
      "Mengambil daftar rekaman kehadiran siswa pada rentang tanggal tertentu (opsional filter kelas, status kehadiran, dan batas jumlah baris).",
    parameters: {
      type: "object",
      properties: {
        start_date: {
          type: "string",
          description: "Tanggal awal dalam format YYYY-MM-DD.",
        },
        end_date: {
          type: "string",
          description: "Tanggal akhir dalam format YYYY-MM-DD.",
        },
        class_id: {
          type: "string",
          description: "ID kelas opsional untuk memfilter data.",
        },
        attendance_status: {
          type: "string",
          enum: ["HADIR", "IZIN", "SAKIT", "ALPHA"],
          description: "Filter status kehadiran opsional.",
        },
        limit: {
          type: "integer",
          description: "Batas jumlah baris rekaman (1-500, default 100).",
        },
      },
      required: ["start_date", "end_date"],
    },
  },
  {
    name: "get_attendance_summary",
    description:
      "Menghitung ringkasan statistik kehadiran deterministik (hadir, alpha, izin, sakit, terlambat PEL-01, persentase kehadiran) pada rentang tanggal.",
    parameters: {
      type: "object",
      properties: {
        start_date: {
          type: "string",
          description: "Tanggal awal dalam format YYYY-MM-DD.",
        },
        end_date: {
          type: "string",
          description: "Tanggal akhir dalam format YYYY-MM-DD.",
        },
        class_id: {
          type: "string",
          description: "ID kelas opsional untuk memfilter ringkasan.",
        },
      },
      required: ["start_date", "end_date"],
    },
  },
  {
    name: "compare_class_attendance",
    description:
      "Membandingkan statistik kehadiran antar kelas pada rentang tanggal tertentu (opsional filter tingkat kelas 10/11/12).",
    parameters: {
      type: "object",
      properties: {
        start_date: {
          type: "string",
          description: "Tanggal awal dalam format YYYY-MM-DD.",
        },
        end_date: {
          type: "string",
          description: "Tanggal akhir dalam format YYYY-MM-DD.",
        },
        grade_level: {
          type: "integer",
          description: "Tingkat kelas opsional (10, 11, atau 12).",
        },
      },
      required: ["start_date", "end_date"],
    },
  },
  {
    name: "identify_attendance_anomalies",
    description:
      "Mendeteksi anomali pencatatan kehadiran secara deterministik: sesi DAILY hari kerja yang hilang, sesi tidak lengkap, sesi DAILY duplikat, dan konflik status siswa pada hari yang sama.",
    parameters: {
      type: "object",
      properties: {
        start_date: {
          type: "string",
          description: "Tanggal awal dalam format YYYY-MM-DD.",
        },
        end_date: {
          type: "string",
          description: "Tanggal akhir dalam format YYYY-MM-DD.",
        },
        class_id: {
          type: "string",
          description: "ID kelas opsional untuk memfilter deteksi anomali.",
        },
      },
      required: ["start_date", "end_date"],
    },
  },
  {
    name: "get_student_information",
    description:
      "Mengambil informasi dasar siswa (tanpa PII sensitif seperti alamat, nomor telepon, atau email wali) dengan filter pencarian, kelas, atau status.",
    parameters: {
      type: "object",
      properties: {
        search: {
          type: "string",
          description: "Kata kunci pencarian nama, NIS, atau NISN siswa.",
        },
        class_id: {
          type: "string",
          description: "ID kelas opsional untuk memfilter siswa.",
        },
        status: {
          type: "string",
          enum: ["ACTIVE", "GRADUATED", "TRANSFERRED", "SUSPENDED"],
          description: "Filter status siswa opsional.",
        },
        sort_by: {
          type: "string",
          enum: ["name", "newest"],
          description:
            "Urutan hasil: 'name' (alfabetis) atau 'newest' (siswa yang paling baru ditambahkan).",
        },
        limit: {
          type: "integer",
          description: "Batas jumlah siswa yang dikembalikan (1-200, default 50).",
        },
      },
    },
  },
  {
    name: "get_class_information",
    description:
      "Mengambil daftar kelas beserta jurusan, wali kelas, tahun ajaran, dan jumlah siswa aktif.",
    parameters: {
      type: "object",
      properties: {
        class_id: {
          type: "string",
          description: "ID kelas opsional untuk memfilter satu kelas spesifik.",
        },
        grade_level: {
          type: "integer",
          description: "Tingkat kelas opsional (10, 11, atau 12).",
        },
        major_code: {
          type: "string",
          description: "Kode jurusan opsional (misalnya RPL, TKJ).",
        },
      },
    },
  },
  {
    name: "get_class_schedule",
    description:
      "Mengambil jadwal penugasan mengajar (TeachingAssignment) dan jadwal piket aktif/terjadwal (DutyEvent) per kelas atau guru.",
    parameters: {
      type: "object",
      properties: {
        class_id: {
          type: "string",
          description: "ID kelas opsional.",
        },
        teacher_id: {
          type: "string",
          description: "ID guru/staf opsional.",
        },
      },
    },
  },
  {
    name: "get_teacher_information",
    description:
      "Mengambil informasi guru dan staf sekolah (tanpa kontak pribadi sensitif) beserta kelas perwalian dan penugasan mengajar.",
    parameters: {
      type: "object",
      properties: {
        search: {
          type: "string",
          description: "Kata kunci pencarian nama, NIP, atau NUPTK.",
        },
        staff_type: {
          type: "string",
          enum: ["TEACHER", "TU_STAFF", "PIKET", "PEMBINA"],
          description: "Filter jenis kepegawaian opsional.",
        },
      },
    },
  },
  {
    name: "generate_attendance_report",
    description:
      "Menyusun laporan terstruktur kehadiran untuk periode tertentu lengkap dengan ringkasan statistik, observasi berbasis data, dan keterbatasan data.",
    parameters: {
      type: "object",
      properties: {
        start_date: {
          type: "string",
          description: "Tanggal awal dalam format YYYY-MM-DD.",
        },
        end_date: {
          type: "string",
          description: "Tanggal akhir dalam format YYYY-MM-DD.",
        },
        class_id: {
          type: "string",
          description: "ID kelas opsional.",
        },
      },
      required: ["start_date", "end_date"],
    },
  },
  {
    name: "generate_class_comparison_report",
    description:
      "Menyusun laporan perbandingan kehadiran antar kelas lengkap dengan peringkat, ringkasan statistik, observasi, dan keterbatasan data.",
    parameters: {
      type: "object",
      properties: {
        start_date: {
          type: "string",
          description: "Tanggal awal dalam format YYYY-MM-DD.",
        },
        end_date: {
          type: "string",
          description: "Tanggal akhir dalam format YYYY-MM-DD.",
        },
        grade_level: {
          type: "integer",
          description: "Tingkat kelas opsional (10, 11, atau 12).",
        },
      },
      required: ["start_date", "end_date"],
    },
  },
  {
    name: "generate_school_summary",
    description:
      "Menyusun ringkasan eksekutif kondisi sekolah (jumlah siswa aktif, guru, kelas, statistik kehadiran, dan anomali) untuk periode tertentu.",
    parameters: {
      type: "object",
      properties: {
        start_date: {
          type: "string",
          description: "Tanggal awal opsional dalam format YYYY-MM-DD.",
        },
        end_date: {
          type: "string",
          description: "Tanggal akhir opsional dalam format YYYY-MM-DD.",
        },
      },
    },
  },
  {
    name: "draft_notification",
    description:
      "Menyiapkan draf notifikasi untuk ditinjau dan disetujui manusia sebelum dikirim. TIDAK mengirim atau menyimpan notifikasi ke database secara langsung.",
    parameters: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "Judul draf notifikasi.",
        },
        message: {
          type: "string",
          description: "Isi pesan draf notifikasi.",
        },
        target_role: {
          type: "string",
          enum: [
            "SISWA",
            "GURU",
            "STAF_TU",
            "WAKIL_KEPALA_SEKOLAH",
            "PEMBINA_ESKUL",
            "ADMIN",
          ],
          description: "Peran penerima target opsional.",
        },
        target_class_ids: {
          type: "array",
          items: { type: "string" },
          description: "Daftar ID kelas target untuk menargetkan wali kelas.",
        },
        target_user_ids: {
          type: "array",
          items: { type: "string" },
          description: "Daftar ID user penerima target opsional.",
        },
        reason: {
          type: "string",
          description: "Alasan operasional pembuatan draf notifikasi.",
        },
      },
      required: ["title", "message", "reason"],
    },
  },
];

export const AI_PHASE4_TOOL_DECLARATIONS: AiToolDeclaration[] = [
  {
    name: "request_approval",
    description:
      "Mengajukan permintaan persetujuan manusia (AiApproval berstatus PENDING) untuk tindakan sensitif seperti pengiriman notifikasi atau pembuatan pengumuman.",
    parameters: {
      type: "object",
      properties: {
        action_type: {
          type: "string",
          enum: ["SEND_NOTIFICATION", "CREATE_ANNOUNCEMENT"],
          description: "Jenis tindakan yang memerlukan persetujuan.",
        },
        action_title: {
          type: "string",
          description: "Judul ringkas tindakan yang diajukan.",
        },
        explanation: {
          type: "string",
          description: "Alasan operasional dan ringkasan dampak tindakan.",
        },
        action_payload: {
          type: "object",
          description: "Payload terstruktur tindakan yang akan dikunci dengan SHA-256.",
        },
        session_id: {
          type: "string",
          description: "ID sesi EduCore AI terkait.",
        },
        task_id: {
          type: "string",
          description: "ID tugas AiTask terkait opsional.",
        },
        expires_in_hours: {
          type: "integer",
          description: "Masa berlaku permintaan dalam jam (1-168, default 48).",
        },
      },
      required: ["action_type", "action_title", "explanation", "action_payload"],
    },
  },
  {
    name: "execute_approved_action",
    description:
      "Mengeksekusi permintaan AiApproval yang telah disetujui secara atomik oleh ADMIN atau WAKIL_KEPALA_SEKOLAH.",
    parameters: {
      type: "object",
      properties: {
        approval_id: {
          type: "string",
          description: "UUID permintaan AiApproval yang akan disetujui dan dieksekusi.",
        },
      },
      required: ["approval_id"],
    },
  },
];

export const AI_EXTRA_TOOL_DECLARATIONS: AiToolDeclaration[] = [
  {
    name: "get_epoin_overview",
    description:
      "Mengambil ringkasan E-Poin siswa (catatan poin disetujui & tertunda, pengajuan banding tertunda, kasus sanksi pembinaan aktif SP 1/2/3, prestasi tertinggi, dan pelanggaran terbaru) tanpa PII sensitif.",
    parameters: {
      type: "object",
      properties: {
        class_id: {
          type: "string",
          description: "UUID kelas opsional untuk memfilter data E-Poin.",
        },
        guidance_tier: {
          type: "string",
          enum: ["TELADAN", "NORMAL", "SP_1", "SP_2", "SP_3"],
          description: "Filter tingkat pembinaan/status poin siswa opsional.",
        },
        limit: {
          type: "integer",
          description: "Batas jumlah item daftar prestasi/pelanggaran/sanksi (1-100, default 15).",
        },
      },
    },
  },
];

export const AI_ALL_TOOL_DECLARATIONS: AiToolDeclaration[] = [
  ...AI_TOOL_DECLARATIONS,
  ...AI_EXTRA_TOOL_DECLARATIONS,
  ...AI_PHASE4_TOOL_DECLARATIONS,
];

export const agentListTeachingAssignmentsInputSchema = z
  .object({
    class_name: z.string().trim().max(80).optional(),
    subject_name: z.string().trim().max(120).optional(),
  })
  .strict();

export const agentPrepareEjournalEntryInputSchema = z
  .object({
    teaching_assignment_id: idStringSchema.optional(),
    class_name: z.string().trim().max(80).optional(),
    subject_name: z.string().trim().max(120).optional(),
    date: isoDateSchema,
    topic: z.string().trim().min(3).max(300),
    learning_method: z.string().trim().min(2).max(160).default("Tatap Muka / Praktik"),
    notes: z.string().trim().max(2000).optional(),
    absent_count: z.coerce.number().int().min(0).max(100).default(0),
    session_id: z.string().uuid().optional(),
  })
  .strict();

export const agentPrepareSchoolEventInputSchema = z
  .object({
    title: z.string().trim().min(3).max(200),
    agenda_type: z
      .enum(["RAPAT_TEKNIS", "RAPAT_DINAS", "BRIEFING", "EVALUASI", "LAINNYA"])
      .default("RAPAT_TEKNIS"),
    meeting_date: isoDateSchema,
    start_time: z.string().regex(/^\d{2}:\d{2}$/, "Format jam HH:MM"),
    end_time: z.string().regex(/^\d{2}:\d{2}$/, "Format jam HH:MM"),
    location: z.string().trim().min(2).max(200).default("SMK Nusantara Jakarta"),
    description: z.string().trim().max(2000).optional(),
    target_roles: z
      .array(roleCodeSchema)
      .min(1)
      .default(["GURU", "WAKIL_KEPALA_SEKOLAH"]),
    session_id: z.string().uuid().optional(),
  })
  .strict();

export const agentListEpoinCategoriesInputSchema = z.object({}).strict();

export const agentPrepareEpoinBatchInputSchema = z
  .object({
    class_name: z.string().trim().max(80).optional(),
    student_search: z.string().trim().max(120).optional(),
    category_id: idStringSchema.optional(),
    category_keyword: z.string().trim().max(120).optional(),
    points: z.coerce.number().int().min(-200).max(200),
    point_type: z.enum(["ACHIEVEMENT", "VIOLATION"]).optional(),
    reason: z.string().trim().min(3, "Alasan pemberian/perubahan poin minimal 3 karakter").max(500),
    session_id: z.string().uuid().optional(),
  })
  .strict();

export const AI_AGENT_TOOL_NAMES = [
  "agent_list_teaching_assignments",
  "agent_prepare_ejournal_entry",
  "agent_prepare_school_event",
  "agent_list_epoin_categories",
  "agent_prepare_epoin_batch",
] as const;

export type AiAgentToolName = (typeof AI_AGENT_TOOL_NAMES)[number];

export const AI_AGENT_TOOL_SCHEMAS = {
  agent_list_teaching_assignments: agentListTeachingAssignmentsInputSchema,
  agent_prepare_ejournal_entry: agentPrepareEjournalEntryInputSchema,
  agent_prepare_school_event: agentPrepareSchoolEventInputSchema,
  agent_list_epoin_categories: agentListEpoinCategoriesInputSchema,
  agent_prepare_epoin_batch: agentPrepareEpoinBatchInputSchema,
} as const;

export const AI_AGENT_TOOL_DECLARATIONS: AiToolDeclaration[] = [
  {
    name: "agent_list_teaching_assignments",
    description:
      "[Agent Mode] Mengambil daftar penugasan mengajar (TeachingAssignment) aktif milik guru yang login (atau semua guru bagi Admin/Wakasek) agar Agent dapat menentukan teaching_assignment_id yang valid untuk penulisan E-Jurnal.",
    parameters: {
      type: "object",
      properties: {
        class_name: {
          type: "string",
          description: "Filter opsional nama kelas (mis. XI RPL 1).",
        },
        subject_name: {
          type: "string",
          description: "Filter opsional nama mata pelajaran.",
        },
      },
    },
  },
  {
    name: "agent_prepare_ejournal_entry",
    description:
      "[Agent Mode] Mengambil alih penyusunan entri E-Jurnal mengajar dari perintah atau data guru/admin, memvalidasi TeachingAssignment di database, lalu mengajukannya ke Pusat Persetujuan (AiApproval actionType CREATE_EJOURNAL) agar siap diterbitkan dalam 1 klik.",
    parameters: {
      type: "object",
      properties: {
        teaching_assignment_id: {
          type: "string",
          description: "UUID TeachingAssignment (opsional jika class_name/subject_name diberikan).",
        },
        class_name: {
          type: "string",
          description: "Nama kelas (mis. X RPL 1).",
        },
        subject_name: {
          type: "string",
          description: "Nama mata pelajaran.",
        },
        date: {
          type: "string",
          description: "Tanggal mengajar YYYY-MM-DD.",
        },
        topic: {
          type: "string",
          description: "Materi/topik pembelajaran.",
        },
        learning_method: {
          type: "string",
          description: "Metode pembelajaran.",
        },
        notes: {
          type: "string",
          description: "Catatan pembelajaran tambahan opsional.",
        },
        absent_count: {
          type: "integer",
          description: "Jumlah siswa tidak hadir (default 0).",
        },
      },
      required: ["date", "topic"],
    },
  },
  {
    name: "agent_prepare_school_event",
    description:
      "[Agent Mode] Mengambil alih pembuatan Event / Agenda Sekolah (rapat teknis, briefing, evaluasi guru, dll.) dari perintah/data Admin atau Guru, lalu mengajukannya ke Pusat Persetujuan (AiApproval actionType CREATE_SCHOOL_EVENT) agar siap diterbitkan ke dashboard.",
    parameters: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "Judul event/agenda rapat.",
        },
        agenda_type: {
          type: "string",
          enum: ["RAPAT_TEKNIS", "RAPAT_DINAS", "BRIEFING", "EVALUASI", "LAINNYA"],
          description: "Jenis agenda.",
        },
        meeting_date: {
          type: "string",
          description: "Tanggal pelaksanaan YYYY-MM-DD.",
        },
        start_time: {
          type: "string",
          description: "Jam mulai HH:MM (mis. 09:00).",
        },
        end_time: {
          type: "string",
          description: "Jam selesai HH:MM (mis. 11:00).",
        },
        location: {
          type: "string",
          description: "Lokasi acara/rapat.",
        },
        description: {
          type: "string",
          description: "Deskripsi detail event.",
        },
        target_roles: {
          type: "array",
          items: { type: "string" },
          description: "Target role staf/guru (GURU, WAKIL_KEPALA_SEKOLAH, STAF_TU, ADMIN).",
        },
      },
      required: ["title", "meeting_date", "start_time", "end_time", "location"],
    },
  },
  {
    name: "agent_list_epoin_categories",
    description:
      "Mengambil daftar kategori E-Poin aktif (PointCategory: kode, nama, tipe ACHIEVEMENT/VIOLATION, dan nilai poin) sebelum menyiapkan penambahan/perubahan E-Poin.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "agent_prepare_epoin_batch",
    description:
      "Menyiapkan permintaan penambahan/modifikasi E-Poin untuk satu kelas penuh atau siswa tertentu melalui persetujuan manusia (AiApproval CREATE_EPOIN_BATCH), lengkap dengan identitas peminta, target siswa/kelas, kategori, dan alasan jelas.",
    parameters: {
      type: "object",
      properties: {
        class_name: {
          type: "string",
          description: "Nama kelas target (mis. X RPL 1, XI DKV 1).",
        },
        student_search: {
          type: "string",
          description: "Nama atau NIS siswa opsional jika hanya untuk siswa tertentu.",
        },
        category_id: {
          type: "string",
          description: "UUID kategori E-Poin opsional.",
        },
        category_keyword: {
          type: "string",
          description: "Kata kunci nama kategori E-Poin (mis. keaktifan, kehadiran).",
        },
        points: {
          type: "integer",
          description: "Jumlah poin (positif untuk prestasi, negatif untuk pelanggaran).",
        },
        point_type: {
          type: "string",
          enum: ["ACHIEVEMENT", "VIOLATION"],
          description: "Tipe poin (ACHIEVEMENT atau VIOLATION).",
        },
        reason: {
          type: "string",
          description: "Alasan/keterangan jelas mengapa poin ditambahkan atau diubah.",
        },
      },
      required: ["points", "reason"],
    },
  },
];

export type GetAttendanceDataInput = z.infer<typeof getAttendanceDataInputSchema>;
export type GetAttendanceSummaryInput = z.infer<
  typeof getAttendanceSummaryInputSchema
>;
export type CompareClassAttendanceInput = z.infer<
  typeof compareClassAttendanceInputSchema
>;
export type IdentifyAttendanceAnomaliesInput = z.infer<
  typeof identifyAttendanceAnomaliesInputSchema
>;
export type GetStudentInformationInput = z.infer<
  typeof getStudentInformationInputSchema
>;
export type GetClassInformationInput = z.infer<
  typeof getClassInformationInputSchema
>;
export type GetClassScheduleInput = z.infer<typeof getClassScheduleInputSchema>;
export type GetTeacherInformationInput = z.infer<
  typeof getTeacherInformationInputSchema
>;
export type GenerateAttendanceReportInput = z.infer<
  typeof generateAttendanceReportInputSchema
>;
export type GenerateClassComparisonReportInput = z.infer<
  typeof generateClassComparisonReportInputSchema
>;
export type GenerateSchoolSummaryInput = z.infer<
  typeof generateSchoolSummaryInputSchema
>;
export type DraftNotificationInput = z.infer<typeof draftNotificationInputSchema>;
export type RequestApprovalToolInput = z.infer<typeof requestApprovalInputSchema>;
export type ExecuteApprovedActionToolInput = z.infer<
  typeof executeApprovedActionInputSchema
>;
export type GetEpoinOverviewInput = z.infer<typeof getEpoinOverviewInputSchema>;
