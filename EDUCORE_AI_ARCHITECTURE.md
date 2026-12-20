# EDUCORE_AI_ARCHITECTURE.md

**Module**: `EDUCORE_AI` (`src/modules/ai/`)  
**Pattern**: Modular Monolith Orchestrator with Deterministic Tool Execution & Human-in-the-Loop Approval

---

## 1. High-Level System Architecture

EduCore AI is embedded directly inside the EduCore Suite modular monolith rather than running as a separate unauthenticated microservice. Every AI interaction flows through Next.js App Router API handlers, strict RBAC & CSRF guards, an orchestrator service, a provider abstraction, and a Zod-validated typed tool registry.

```text
User (ADMIN | WAKIL_KEPALA_SEKOLAH | STAF_TU | GURU | PEMBINA_ESKUL)
  │  (SISWA blocked 403 at RBAC guard & UI)
  ▼
Frontend Workspace (/ai — src/app/(dashboard)/ai/page.tsx)
  ├── AiOverviewStrip     (providerMode, counts, toolSuccessRate)
  ├── AiWorkspace         (sessions, chat thread, TaskTimeline, ReportPreviewCard)
  ├── ApprovalCenter      (PENDING / EXECUTED / REJECTED / ALL + Approve/Reject)
  └── AiHistoryPanel      (immutable AiAuditLog viewer)
  │
  ▼ REST (/api/v1/ai/*) + assertCsrf + requirePermission("EDUCORE_AI", ...)
  │
Orchestrator (src/modules/ai/orchestrator.service.ts :: runAiSessionTurn)
  ├── 1. Rate Limit Check        (aiMessageRateLimiter: 20 req/min/userId)
  ├── 2. Prompt Injection Guard  (detectPromptInjection -> BLOCKED or SANITIZED)
  ├── 3. Provider Planner        (GeminiProvider | DeterministicPlannerProvider)
  ├── 4. Multi-Step AiTask Loop  (UNDERSTAND_INTENT -> RETRIEVE_DATA -> ANALYZE_DATA
  │                               -> GENERATE_REPORT -> PREPARE_APPROVAL)
  ├── 5. Typed Tool Registry     (src/modules/ai/tools.ts — 14 Zod-validated tools)
  │      └── 10s per-tool timeout + AiToolLog persistence
  └── 6. Human Approval Engine   (src/modules/ai/approval.service.ts)
         └── requestApproval -> AiApproval (PENDING, SHA-256 payloadHash)
         └── approveAndExecuteAction (withPgTransaction + FOR UPDATE + AuditLog)
```

---

## 2. `AiModelProvider` Abstraction (`src/modules/ai/provider.ts`)

`AiModelProvider` decouples reasoning/planning from database execution so the platform works identically in cloud-connected and offline/sandboxed competition environments:

```ts
export interface AiModelProvider {
  readonly providerMode: "gemini" | "deterministic-fallback";
  readonly modelName: string;
  generateTurn(input: AiModelTurnInput): Promise<AiModelTurnResult>;
}
```

### A. `GeminiProvider` (`providerMode: "gemini"`)
- **Activation**: Selected automatically by `getAiProvider()` when `process.env.GEMINI_API_KEY` is non-empty.
- **Transport**: Server-side `fetch` POST to `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent` (`default: gemini-2.5-flash`) with header `x-goog-api-key`, `temperature: 0.2`, and `20_000ms` `AbortController` timeout.
- **Function Calling**: Supplies the 13 conversational `AI_ALL_TOOL_DECLARATIONS` (`execute_approved_action` is explicitly filtered out during chat turns so the LLM can never self-execute approvals).
- **Multi-Turn Loop**: Runs up to `MAX_GEMINI_TURNS = 6` turns. Independent `readOnly` tools (excluding report generators) run in parallel via `Promise.all`; dependent report/draft/approval tools run sequentially.
- **Automatic Resilience Fallback**: If the Gemini API fails or times out on turn 1 before any tool ran, the orchestrator transparently falls back to `DeterministicPlannerProvider` (`activeProviderMode = "deterministic-fallback"`) and logs `PROVIDER_FALLBACK` in `AiAuditLog` if partial tool observations already occurred.
- **Secret Redaction**: `redactSecret()` strips `GEMINI_API_KEY` from any thrown error messages.

### B. `DeterministicPlannerProvider` (`providerMode: "deterministic-fallback"`)
- **Model Identifier**: `deterministic-planner-v1`.
- **Activation**: Used automatically when `GEMINI_API_KEY` is unset/empty, or when `GeminiProvider` fails before executing tools.
- **Behavior**:
  - Detects locale (`"id"` or `"en"`).
  - Handles greetings directly without unnecessary DB queries.
  - Extracts date ranges (`hari ini`/`today`, `kemarin`/`yesterday`, `bulan`/`30 hari`, `semester`/`90 hari`, or default 7-day rolling window) and optional class names (`X RPL 1`, `XI DKV 1`, etc.) or student NIS/name queries.
  - Decomposes the prompt into **real** backend tool calls (e.g., `get_attendance_summary`, `compare_class_attendance`, `identify_attendance_anomalies`, `generate_attendance_report`, `draft_notification`) executed against PostgreSQL.
  - Never fabricates statistics; if `total_records === 0`, states explicitly that no records exist for the requested period.

---

## 3. Multi-Step `AiTask` Workflow State Machine

Each user turn in `runAiSessionTurn()` creates sequential `AiTask` steps (`stepOrder >= 1`) tracked in PostgreSQL:

| Step Order | `taskType` | Execution Model | Description |
| :---: | :--- | :--- | :--- |
| 1 | `UNDERSTAND_INTENT` | Synchronous | Security check (`detectPromptInjection`), locale/date/class extraction, tool plan decomposition |
| 2 | `RETRIEVE_DATA` | **Parallel** (`Promise.all`) | Independent read-only queries (`get_attendance_summary`, `compare_class_attendance`, `identify_attendance_anomalies`, etc.) |
| 3 | `ANALYZE_DATA` | Synchronous | Computes verified facts & `calculatedStats` from real tool observations (`buildSynthesisFromState`) |
| 4 | `GENERATE_REPORT` | **Sequential** | Synthesizes structured `ATTENDANCE_REPORT`, `CLASS_COMPARISON_REPORT`, or `SCHOOL_SUMMARY` |
| 5 | `PREPARE_APPROVAL` | **Sequential** | Calls `draft_notification` (`DRAFT_ONLY`) then `request_approval` to queue `AiApproval` (`PENDING`) |

### `AiTaskStatus` State Transitions
- `PENDING` → `RUNNING` → `COMPLETED` (all tools succeeded)
- `PENDING` → `RUNNING` → `PARTIAL` (subset of parallel read tools succeeded)
- `PENDING` → `RUNNING` → `FAILED` (validation error, tool error, or `10_000ms` timeout)
- `PENDING` → `RUNNING` → `WAITING_APPROVAL` (when `request_approval` succeeds and awaits human decision)
- `WAITING_APPROVAL` → `COMPLETED` (upon `approveAndExecuteAction`) or `CANCELLED` (upon `rejectApprovalAction`, expiration, or session cancellation via `DELETE /api/v1/ai/sessions/[id]`)

---

## 4. `AiToolLog` & `AiMessage` Traceability

- **`AiToolLog`**: Every tool invocation (including validation failures, `10_000ms` timeouts, and blocked `execute_approved_action` attempts) inserts a row with `toolName`, `inputParameters`, summarized `outputSummary` (never raw PII dumps), `status` (`SUCCESS` | `FAILED` | `TIMEOUT`), and `executionDurationMs`.
- **`AiMessage` Metadata**: Assistant responses persist structured `metadata` separating:
  - `verifiedFacts`: Direct statements grounded in DB counts/percentages
  - `calculatedStats`: Numeric summaries (`attendanceSummary`, `classComparison`, `anomalies`)
  - `interpretation`: Deterministic synthesis or Gemini narrative
  - `reports`: Array of generated structured report payloads (rendered by `ReportPreviewCard` with Recharts + CSV export)
  - `pendingApprovals`: Summary of `PENDING` `AiApproval` records created in the turn
  - `providerMode`, `toolLogsCount`, `locale`, `hasEmptyData`, and optional `injectionBlocked`

---

## 5. `AiApproval` Lifecycle (`src/modules/ai/approval.service.ts`)

High-impact actions (`SEND_NOTIFICATION`, `CREATE_ANNOUNCEMENT`) are **never** executed autonomously during a chat turn:

1. **Draft (`draft_notification`)**: Resolves target recipients (`target_role`, `target_class_ids` → homeroom teachers, `target_user_ids`) and returns `{ status: "DRAFT_ONLY", sent: false, requires_approval: true }` without writing to `"Notification"`.
2. **Request (`request_approval`)**: Computes deterministic SHA-256 `payloadHash` over canonical JSON (`{ actionType, payload }`), sets `expiresAt` (`default: 48h`, max `168h`), inserts `AiApproval` with `status = 'PENDING'`, and appends `REQUEST_APPROVAL` to `AiAuditLog`.
3. **Human Review (`ApprovalCenter`)**: Only `ADMIN` or `WAKIL_KEPALA_SEKOLAH` can approve or reject.
4. **Approve & Execute (`POST /api/v1/ai/approvals/[id]/approve`)**:
   - Runs inside `withPgTransaction` with `SELECT ... FOR UPDATE` row lock.
   - Verifies `schoolId === 'default'`, status is `PENDING`/`APPROVED`, `executedAt IS NULL`, not expired, and recomputed `payloadHash` matches.
   - Inserts `"Notification"` (or `"Announcement"` + `"Notification"`) rows inside the same transaction, marks `AiApproval.status = 'EXECUTED'` and `executedAt = NOW()`, updates `AiTask` & `AiSession`, and writes both `AiAuditLog` (`APPROVE_AND_EXECUTE`) and `AuditLog` (`APPROVE`).
   - Triggers non-blocking `triggerNotificationWebhook()` only after transaction commit.
5. **Reject (`POST /api/v1/ai/approvals/[id]/reject`)**:
   - Marks `AiApproval.status = 'REJECTED'`, cancels linked `AiTask`, syncs `AiSession`, and records `AiAuditLog` (`REJECT_APPROVAL`) + `AuditLog` (`REJECT`).

---

## 6. Database Schema Design (`0005` & `0006`)

### `supabase/migrations/0005_educore_ai_enum.sql`
Expands `"ModuleCode"` enum independently so PostgreSQL commits `'EDUCORE_AI'` before `0006` references it:
```sql
ALTER TYPE "ModuleCode" ADD VALUE IF NOT EXISTS 'EDUCORE_AI';
```

### `supabase/migrations/0006_educore_ai.sql`
Creates 4 enums (`AiSessionStatus`, `AiMessageRole`, `AiTaskStatus`, `AiApprovalStatus`), 6 tables with RLS enabled, and RBAC `Permission` / `RolePermission` entries:

| Table | Purpose | Key Columns & Constraints |
| :--- | :--- | :--- |
| **`AiSession`** | Conversation & workflow container | `id` (uuid PK), `userId` → `User`, `schoolId` (`'default'` → `SchoolSetting`), `title`, `status` (`AiSessionStatus`), `providerMode`, `createdAt`, `updatedAt` (trigger `AiSession_set_updated_at`) |
| **`AiMessage`** | Ordered chat history & structured metadata | `id` (uuid PK), `sessionId` → `AiSession` (CASCADE), `role` (`AiMessageRole`), `content`, `metadata` (jsonb), `createdAt` |
| **`AiTask`** | Multi-step execution plan items | `id` (uuid PK), `sessionId` → `AiSession`, `stepOrder` (`>= 1`), `taskType`, `description`, `status` (`AiTaskStatus`), `result` (jsonb), `errorMessage`, `createdAt`, `completedAt` |
| **`AiToolLog`** | Audit of every typed tool invocation | `id` (uuid PK), `sessionId` → `AiSession`, `taskId` → `AiTask`, `toolName`, `inputParameters` (jsonb), `outputSummary` (jsonb), `status`, `executionDurationMs` (`>= 0`), `createdAt` |
| **`AiApproval`** | Human-in-the-loop action queue | `id` (uuid PK), `schoolId` (`'default'`), `sessionId`, `taskId`, `requestedBy` → `User`, `approvedBy` → `User`, `actionType`, `actionTitle`, `explanation`, `actionPayload` (jsonb), `payloadHash`, `status` (`AiApprovalStatus`), `rejectionReason`, `createdAt`, `approvedAt`, `executedAt`, `expiresAt` |
| **`AiAuditLog`** | Immutable append-only AI audit trail | `id` (uuid PK), `schoolId` (`'default'`), `userId`, `sessionId`, `actionType`, `resourceType`, `resourceId`, `result`, `metadata` (jsonb), `createdAt`. Protected by `BEFORE UPDATE OR DELETE` trigger `AiAuditLog_immutable` (`prevent_ai_audit_log_mutation()`) |

### Existing Core Tables Reused (No Duplicate Tables)
- `User`, `TeacherStaff`, `Student`, `ClassRoom`, `Major`, `AcademicYear`, `Semester`, `ClassEnrollment`, `TeachingAssignment`, `DutyEvent`, `DutyEventAssignment`, `AttendanceSession`, `AttendanceRecord`, `PointCategory`, `PointRecord` (`PEL-01`), `Notification`, `Announcement`, `AuditLog`, `SchoolSetting`.
