// ============================================================================
// CANONICAL ENUMS — Matching the active application contract.
// ============================================================================

export const RoleCode = {
  SISWA: "SISWA",
  GURU: "GURU",
  STAF_TU: "STAF_TU",
  WAKIL_KEPALA_SEKOLAH: "WAKIL_KEPALA_SEKOLAH",
  PEMBINA_ESKUL: "PEMBINA_ESKUL",
  ADMIN: "ADMIN",
} as const;
export type RoleCode = (typeof RoleCode)[keyof typeof RoleCode];

export const ModuleCode = {
  DASHBOARD: "DASHBOARD",
  STUDENTS: "STUDENTS",
  TEACHERS: "TEACHERS",
  EPOIN: "EPOIN",
  ATTENDANCE: "ATTENDANCE",
  CBT: "CBT",
  EJOURNAL: "EJOURNAL",
  ERAPOR: "ERAPOR",
  ESURAT: "ESURAT",
  BUKU_INDUK: "BUKU_INDUK",
  NOTIFICATIONS: "NOTIFICATIONS",
  USERS_ROLES: "USERS_ROLES",
  SETTINGS: "SETTINGS",
  REPORTS: "REPORTS",
  EDUCORE_AI: "EDUCORE_AI",
} as const;
export type ModuleCode = (typeof ModuleCode)[keyof typeof ModuleCode];

export const StudentStatus = {
  ACTIVE: "ACTIVE",
  GRADUATED: "GRADUATED",
  TRANSFERRED: "TRANSFERRED",
  SUSPENDED: "SUSPENDED",
} as const;
export type StudentStatus = (typeof StudentStatus)[keyof typeof StudentStatus];

export const Gender = {
  MALE: "MALE",
  FEMALE: "FEMALE",
} as const;
export type Gender = (typeof Gender)[keyof typeof Gender];

export const PointType = {
  ACHIEVEMENT: "ACHIEVEMENT",
  VIOLATION: "VIOLATION",
} as const;
export type PointType = (typeof PointType)[keyof typeof PointType];

export const ApprovalStatus = {
  PENDING: "PENDING",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
} as const;
export type ApprovalStatus =
  (typeof ApprovalStatus)[keyof typeof ApprovalStatus];

export const GuidanceTier = {
  TELADAN: "TELADAN",
  NORMAL: "NORMAL",
  SP_1: "SP_1",
  SP_2: "SP_2",
  SP_3: "SP_3",
} as const;
export type GuidanceTier = (typeof GuidanceTier)[keyof typeof GuidanceTier];

export const SanctionStatus = {
  OPEN: "OPEN",
  IN_GUIDANCE: "IN_GUIDANCE",
  RESOLVED: "RESOLVED",
} as const;
export type SanctionStatus =
  (typeof SanctionStatus)[keyof typeof SanctionStatus];

export const AttendanceScope = {
  DAILY: "DAILY",
  SUBJECT: "SUBJECT",
} as const;
export type AttendanceScope =
  (typeof AttendanceScope)[keyof typeof AttendanceScope];

export const AttendanceStatus = {
  HADIR: "HADIR",
  IZIN: "IZIN",
  SAKIT: "SAKIT",
  ALPHA: "ALPHA",
} as const;
export type AttendanceStatus =
  (typeof AttendanceStatus)[keyof typeof AttendanceStatus];

export const QuestionType = {
  MULTIPLE_CHOICE: "MULTIPLE_CHOICE",
  TRUE_FALSE: "TRUE_FALSE",
  ESSAY: "ESSAY",
} as const;
export type QuestionType = (typeof QuestionType)[keyof typeof QuestionType];

export const ExamStatus = {
  DRAFT: "DRAFT",
  PUBLISHED: "PUBLISHED",
  ONGOING: "ONGOING",
  CLOSED: "CLOSED",
  ARCHIVED: "ARCHIVED",
} as const;
export type ExamStatus = (typeof ExamStatus)[keyof typeof ExamStatus];

export const AttemptStatus = {
  IN_PROGRESS: "IN_PROGRESS",
  SUBMITTED: "SUBMITTED",
  GRADED: "GRADED",
  EXPIRED: "EXPIRED",
} as const;
export type AttemptStatus = (typeof AttemptStatus)[keyof typeof AttemptStatus];

export const JournalStatus = {
  SUBMITTED: "SUBMITTED",
  VERIFIED: "VERIFIED",
  REVISION_NEEDED: "REVISION_NEEDED",
} as const;
export type JournalStatus = (typeof JournalStatus)[keyof typeof JournalStatus];

export const ReportCardStatus = {
  DRAFT: "DRAFT",
  FINALIZED: "FINALIZED",
  PUBLISHED: "PUBLISHED",
} as const;
export type ReportCardStatus =
  (typeof ReportCardStatus)[keyof typeof ReportCardStatus];

export const LetterDirection = {
  INCOMING: "INCOMING",
  OUTGOING: "OUTGOING",
} as const;
export type LetterDirection =
  (typeof LetterDirection)[keyof typeof LetterDirection];

export const ExportStatus = {
  PENDING: "PENDING",
  PROCESSING: "PROCESSING",
  COMPLETED: "COMPLETED",
  FAILED: "FAILED",
} as const;
export type ExportStatus = (typeof ExportStatus)[keyof typeof ExportStatus];

export const AppealStatus = {
  PENDING: "PENDING",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
} as const;
export type AppealStatus = (typeof AppealStatus)[keyof typeof AppealStatus];

export const AiSessionStatus = {
  ACTIVE: "ACTIVE",
  WAITING_APPROVAL: "WAITING_APPROVAL",
  COMPLETED: "COMPLETED",
  FAILED: "FAILED",
  CANCELLED: "CANCELLED",
} as const;
export type AiSessionStatus =
  (typeof AiSessionStatus)[keyof typeof AiSessionStatus];

export const AiMessageRole = {
  USER: "USER",
  ASSISTANT: "ASSISTANT",
  TOOL: "TOOL",
  SYSTEM: "SYSTEM",
} as const;
export type AiMessageRole = (typeof AiMessageRole)[keyof typeof AiMessageRole];

export const AiTaskStatus = {
  PENDING: "PENDING",
  RUNNING: "RUNNING",
  WAITING_APPROVAL: "WAITING_APPROVAL",
  COMPLETED: "COMPLETED",
  PARTIAL: "PARTIAL",
  FAILED: "FAILED",
  CANCELLED: "CANCELLED",
} as const;
export type AiTaskStatus = (typeof AiTaskStatus)[keyof typeof AiTaskStatus];

export const AiApprovalStatus = {
  PENDING: "PENDING",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
  EXECUTED: "EXECUTED",
  EXPIRED: "EXPIRED",
  FAILED: "FAILED",
} as const;
export type AiApprovalStatus =
  (typeof AiApprovalStatus)[keyof typeof AiApprovalStatus];

export const ExamEventStatus = {
  DRAFT: "DRAFT",
  PUBLISHED: "PUBLISHED",
  ONGOING: "ONGOING",
  CLOSED: "CLOSED",
  CANCELLED: "CANCELLED",
} as const;
export type ExamEventStatus =
  (typeof ExamEventStatus)[keyof typeof ExamEventStatus];

export const ProctorConnectionStatus = {
  OFFLINE: "OFFLINE",
  ONLINE: "ONLINE",
  DISCONNECTED: "DISCONNECTED",
  RECONNECTING: "RECONNECTING",
} as const;
export type ProctorConnectionStatus =
  (typeof ProctorConnectionStatus)[keyof typeof ProctorConnectionStatus];

export const ProctorActivitySeverity = {
  INFO: "INFO",
  WARNING: "WARNING",
  CRITICAL: "CRITICAL",
} as const;
export type ProctorActivitySeverity =
  (typeof ProctorActivitySeverity)[keyof typeof ProctorActivitySeverity];

export const ProctorScreenShareStatus = {
  NOT_SHARING: "NOT_SHARING",
  SHARING: "SHARING",
  DECLINED: "DECLINED",
  UNSUPPORTED: "UNSUPPORTED",
  STOPPED: "STOPPED",
} as const;
export type ProctorScreenShareStatus =
  (typeof ProctorScreenShareStatus)[keyof typeof ProctorScreenShareStatus];

export const ROLE_LABELS_ID: Record<RoleCode, string> = {
  SISWA: "Siswa",
  GURU: "Guru",
  STAF_TU: "Staf TU",
  WAKIL_KEPALA_SEKOLAH: "Wakil Kepala Sekolah",
  PEMBINA_ESKUL: "Pembina Ekskul",
  ADMIN: "Administrator",
};

export function formatRoleLabel(roleCode: string | null | undefined): string {
  if (!roleCode) return "-";
  return (ROLE_LABELS_ID as Record<string, string>)[roleCode] ?? roleCode;
}

export const QUESTION_TYPE_LABELS_ID: Record<string, string> = {
  MULTIPLE_CHOICE: "Pilihan Ganda",
  TRUE_FALSE: "Benar / Salah",
  ESSAY: "Esai / Uraian",
};

