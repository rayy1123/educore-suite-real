import type {
  AiApprovalStatus,
  AiMessageRole,
  AiSessionStatus,
  AiTaskStatus,
  RoleCode,
} from "@/lib/enums";

export type AiProviderMode = "gemini" | "deterministic-fallback" | string;

export interface AiPaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AiPaginatedResult<T> {
  items: T[];
  meta: AiPaginationMeta;
}

export interface AiSessionItem {
  id: string;
  userId: string;
  schoolId: string;
  title: string;
  status: AiSessionStatus;
  providerMode: AiProviderMode;
  createdAt: string;
  updatedAt: string;
}

export interface AiOwnUsageSummary {
  userId: string;
  roleCode: RoleCode;
  totalSessions: number;
  totalUserPrompts: number;
  totalAssistantReplies: number;
  totalToolRuns: number;
  successfulToolRuns: number;
  toolSuccessRate: number;
  pendingApprovalsCount: number;
  executedActionsCount: number;
}

export interface AiOverviewData {
  activeProviderMode: AiProviderMode;
  modelName: string;
  recentSessions: AiSessionItem[];
  pendingApprovalsCount: number;
  executedActionsCount: number;
  totalToolRuns: number;
  successfulToolRuns: number;
  toolSuccessRate: number;
  ownUsage?: AiOwnUsageSummary;
}

export interface AiTaskItem {
  id: string;
  sessionId: string;
  stepOrder: number;
  taskType:
    | "UNDERSTAND_INTENT"
    | "RETRIEVE_DATA"
    | "ANALYZE_DATA"
    | "GENERATE_REPORT"
    | "PREPARE_APPROVAL"
    | string;
  description: string;
  status: AiTaskStatus;
  result: Record<string, unknown> | null;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface AiToolLogItem {
  id: string;
  sessionId: string;
  taskId: string | null;
  toolName: string;
  inputParameters: Record<string, unknown>;
  outputSummary: Record<string, unknown>;
  status: "SUCCESS" | "FAILED" | "TIMEOUT" | string;
  executionDurationMs: number;
  createdAt: string;
}

export interface AiReportClassRow {
  classRoomId: string;
  className: string;
  gradeLevel: number;
  majorCode: string | null;
  majorName: string | null;
  enrolledStudents: number;
  total_records: number;
  present_count: number;
  absent_count: number;
  late_count?: number;
  excused_count: number;
  sick_count: number;
  attendance_percentage: number;
}

export interface AiReportDailyRow {
  date: string;
  total_records: number;
  present_count: number;
  absent_count: number;
  late_count?: number;
  excused_count: number;
  sick_count: number;
  attendance_percentage: number;
}

export interface AiGeneratedReport {
  report_type:
    | "ATTENDANCE_REPORT"
    | "CLASS_COMPARISON_REPORT"
    | "SCHOOL_SUMMARY";
  reporting_period: {
    start_date: string;
    end_date: string;
  };
  data_source: string[];
  generated_at: string;
  statistical_summary: Record<string, unknown>;
  relevant_observations: string[];
  data_limitations: string[];
  details?: {
    class_id?: string | null;
    grade_level?: number | null;
    daily_breakdown?: AiReportDailyRow[];
    classes?: AiReportClassRow[];
    highest_attendance_class?: AiReportClassRow | null;
    lowest_attendance_class?: AiReportClassRow | null;
    anomalies?: Array<Record<string, unknown>>;
    anomaly_breakdown?: Record<string, number>;
  };
}

export interface AiPendingApprovalSummary {
  id: string;
  actionType: string;
  actionTitle: string;
  status: string;
  expiresAt: string;
  explanation?: string;
}

export interface AiExecutedActionSummary {
  id?: string;
  actionType?: string;
  actionTitle?: string;
  executedAt?: string;
  summary?: Record<string, unknown>;
}

export interface AiCalculatedStats {
  attendanceSummary?: {
    period?: { start_date: string; end_date: string };
    total_records?: number;
    present_count?: number;
    absent_count?: number;
    late_count?: number;
    excused_count?: number;
    sick_count?: number;
    attendance_percentage?: number;
    session_count?: number;
  };
  classComparison?: {
    total_classes?: number;
    overall_stats?: Record<string, unknown>;
    highest_attendance_class?: {
      className?: string;
      attendance_percentage?: number;
    } | null;
    lowest_attendance_class?: {
      className?: string;
      attendance_percentage?: number;
    } | null;
  };
  anomalies?: {
    total_anomalies?: number;
    by_type?: Record<string, number>;
  };
  epoinOverview?: {
    total_approved_records?: number;
    pending_records_count?: number;
    pending_appeals_count?: number;
    active_sanctions_count?: number;
  };
  classesSummary?: {
    total_classes?: number;
    total_enrolled_students?: number;
    classes_without_homeroom?: number;
  };
  [key: string]: unknown;
}

export interface AiReasoningStep {
  step: string;
  detail: string;
  status?: "done" | "warn" | string;
}

export interface AiMessageMetadata {
  verifiedFacts?: string[];
  calculatedStats?: AiCalculatedStats | null;
  interpretation?: string;
  reports?: AiGeneratedReport[];
  pendingApprovals?: AiPendingApprovalSummary[];
  executedActions?: AiExecutedActionSummary[];
  providerMode?: AiProviderMode;
  toolLogsCount?: number;
  locale?: "id" | "en";
  hasEmptyData?: boolean;
  injectionBlocked?: boolean;
  injectionFlagged?: boolean;
  matchedPatterns?: string[];
  tokenUsage?: number;
  quotaExhausted?: boolean;
  reasoningSteps?: AiReasoningStep[];
  reasoningDurationMs?: number;
}

export interface AiMessageItem {
  id: string;
  sessionId: string;
  role: AiMessageRole;
  content: string;
  metadata: AiMessageMetadata | null;
  createdAt: string;
}

export interface AiApprovalRecipient {
  userId?: string;
  roleCode?: string;
  label?: string;
}

export interface AiApprovalItem {
  id: string;
  schoolId: string;
  sessionId: string;
  taskId: string | null;
  requestedBy: string;
  approvedBy: string | null;
  requestedByName?: string | null;
  approvedByName?: string | null;
  actionType: "SEND_NOTIFICATION" | "CREATE_ANNOUNCEMENT" | string;
  actionTitle: string;
  explanation: string;
  actionPayload: Record<string, unknown>;
  payloadHash: string;
  status: AiApprovalStatus;
  rejectionReason: string | null;
  createdAt: string;
  approvedAt: string | null;
  executedAt: string | null;
  expiresAt: string;
}

export interface AiSessionDetailData {
  session: AiSessionItem;
  messages: AiMessageItem[];
  tasks: AiTaskItem[];
  toolLogs: AiToolLogItem[];
  approvals: AiApprovalItem[];
}

export interface AiAuditLogItem {
  id: string;
  schoolId: string;
  userId: string | null;
  sessionId: string | null;
  actionType: string;
  resourceType: string;
  resourceId: string;
  result: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  userDisplayName: string | null;
  userRoleCode: RoleCode | string | null;
}
