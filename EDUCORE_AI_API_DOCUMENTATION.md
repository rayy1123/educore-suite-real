# EDUCORE_AI_API_DOCUMENTATION.md

**Base Path**: `/api/v1/ai`  
**Authentication**: `HttpOnly` `educore_session` cookie (validated against DB `Session` + `User`)  
**CSRF**: Required (`Origin` / `Referer` matching host) on all `POST` and `DELETE` endpoints  
**RBAC Module**: `EDUCORE_AI` (`SISWA` receives `403 FORBIDDEN` on every endpoint)

---

## 1. Standard Response Envelopes (`src/lib/api-response.ts`)

### Success Envelope
```json
{
  "success": true,
  "data": { ... },
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 42,
    "totalPages": 3
  }
}
```
*(Note: `meta` is included on paginated list endpoints.)*

### Error Envelope
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR | UNAUTHORIZED | FORBIDDEN | NOT_FOUND | CONFLICT | RATE_LIMITED | INTERNAL_ERROR",
    "message": "Human-readable message",
    "details": [{ "field": "prompt", "message": "..." }]
  }
}
```

| Error Code | HTTP Status |
| :--- | :---: |
| `VALIDATION_ERROR` | `400` |
| `UNAUTHORIZED` | `401` |
| `FORBIDDEN` | `403` |
| `NOT_FOUND` | `404` |
| `CONFLICT` | `409` |
| `RATE_LIMITED` | `429` |
| `INTERNAL_ERROR` | `500` |

---

## 2. REST API Endpoints

### 2.1 `GET /api/v1/ai/sessions`
Lists AI sessions for the active school (`schoolId = 'default'`).
- **Permission**: `EDUCORE_AI:READ`
- **Query Params** (`aiSessionListQuerySchema`):
  - `page` (int `>= 1`, default `1`)
  - `limit` (int `1..100`, default `20`)
  - `status` (optional: `ACTIVE` | `WAITING_APPROVAL` | `COMPLETED` | `FAILED` | `CANCELLED`)
  - `scope` (`"own"` | `"all"`, default `"own"`; `"all"` only applies when `roleCode === "ADMIN"`)
- **Response (`200`)**: Paginated array of `AiSession` rows (`id, userId, schoolId, title, status, providerMode, createdAt, updatedAt`).

---

### 2.2 `POST /api/v1/ai/sessions`
Creates a new EduCore AI session.
- **Permission**: `EDUCORE_AI:CREATE` + `assertCsrf`
- **Request Body** (`createAiSessionSchema`, optional empty object `{}`):
  ```json
  { "title": "Analisis Absensi Mingguan" }
  ```
  - `title` (optional string, `1..160` chars; defaults to `"Sesi EduCore AI"`)
- **Response (`201`)**: Created `AiSession` object; appends `SESSION_CREATED` to `AiAuditLog`.

---

### 2.3 `GET /api/v1/ai/sessions/[id]`
Retrieves full session detail including messages, workflow tasks, tool logs, and approvals.
- **Permission**: `EDUCORE_AI:READ` (owner or `ADMIN`)
- **Path Param**: `id` (UUID)
- **Response (`200`)**:
  ```json
  {
    "success": true,
    "data": {
      "session": { ... },
      "messages": [ ... ],
      "tasks": [ ... ],
      "toolLogs": [ ... ],
      "approvals": [ ... ]
    }
  }
  ```

---

### 2.4 `DELETE /api/v1/ai/sessions/[id]`
Cancels an active AI session and any open `PENDING` / `RUNNING` / `WAITING_APPROVAL` tasks.
- **Permission**: `EDUCORE_AI:CREATE` + `assertCsrf` (owner or `ADMIN`)
- **Path Param**: `id` (UUID)
- **Response (`200`)**: Updated `AiSession` with `status: "CANCELLED"`; appends `SESSION_CANCELLED` to `AiAuditLog`.

---

### 2.5 `POST /api/v1/ai/sessions/[id]/messages`
Submits a prompt, executes the multi-step orchestrator (`runAiSessionTurn`), persists `AiMessage`, `AiTask`, `AiToolLog`, and any `PENDING` `AiApproval` records, and returns the updated session detail.
- **Permission**: `EDUCORE_AI:CREATE` + `assertCsrf` (owner or `ADMIN`)
- **Rate Limit**: `aiMessageRateLimiter` (`AI_RATE_LIMIT_PER_MIN`, default `20` req/min per `userId` -> `429 RATE_LIMITED`)
- **Request Body** (`sendAiMessageSchema`):
  ```json
  {
    "prompt": "Analisis absensi siswa selama satu minggu terakhir, identifikasi kelas dengan tingkat kehadiran terendah serta anomali data, lalu siapkan draf notifikasi untuk wali kelas."
  }
  ```
  - `prompt`: trimmed string, `1..4000` chars
- **Response (`200`)**: Full `AiSessionDetail` (`session`, `messages`, `tasks`, `toolLogs`, `approvals`). Returns `409 CONFLICT` if the session is already `CANCELLED`.

---

### 2.6 `GET /api/v1/ai/approvals`
Lists AI approval requests. `ADMIN` and `WAKIL_KEPALA_SEKOLAH` see all school approvals; other allowed roles (`GURU`, `STAF_TU`, `PEMBINA_ESKUL`) see only approvals they requested (`requestedBy = auth.userId`).
- **Permission**: `EDUCORE_AI:READ`
- **Query Params** (`aiApprovalListQuerySchema`):
  - `page` (int `>= 1`, default `1`)
  - `limit` (int `1..100`, default `20`)
  - `status` (optional: `PENDING` | `APPROVED` | `REJECTED` | `EXECUTED` | `EXPIRED` | `FAILED`)
  - `sessionId` (optional UUID)
- **Response (`200`)**: Paginated list of `AiApproval` rows enriched with `requestedByName` and `approvedByName`.

---

### 2.7 `POST /api/v1/ai/approvals/[id]/approve`
Atomically verifies SHA-256 `payloadHash`, checks expiration, marks `AiApproval` as `EXECUTED`, executes the approved action (`SEND_NOTIFICATION` or `CREATE_ANNOUNCEMENT`) inside `withPgTransaction`, updates `AiTask`/`AiSession`, and writes `AiAuditLog` + `AuditLog`.
- **Permission**: `EDUCORE_AI:APPROVE` (`ADMIN` or `WAKIL_KEPALA_SEKOLAH` only; `403 FORBIDDEN` otherwise) + `assertCsrf`
- **Path Param**: `id` (UUID)
- **Request Body**: Optional `{ "reason": "..." }` (`aiApprovalDecisionSchema`)
- **Response (`200`)**:
  ```json
  {
    "success": true,
    "data": {
      "approval": { "id": "...", "status": "EXECUTED", "executedAt": "..." },
      "execution": { "actionType": "SEND_NOTIFICATION", "notificationsSent": 4, "recipientUserIds": ["..."] }
    }
  }
  ```
- **Conflict Guards (`409 CONFLICT`)**: Returned if already `EXECUTED`, `REJECTED`, `EXPIRED` (or past `expiresAt`), or if `payloadHash` verification fails.

---

### 2.8 `POST /api/v1/ai/approvals/[id]/reject`
Rejects a `PENDING` approval request without executing any side effects.
- **Permission**: `EDUCORE_AI:APPROVE` (`ADMIN` or `WAKIL_KEPALA_SEKOLAH` only) + `assertCsrf`
- **Path Param**: `id` (UUID)
- **Request Body** (`aiApprovalDecisionSchema`):
  ```json
  { "reason": "Pesan perlu direvisi sebelum dikirim ke wali kelas." }
  ```
  *(If `reason` is omitted, defaults to `"Ditolak oleh pimpinan sekolah"`.)*
- **Response (`200`)**: Updated `AiApproval` (`status: "REJECTED"`). Returns `409 CONFLICT` if already `EXECUTED`, `REJECTED`, or `EXPIRED`.

---

### 2.9 `GET /api/v1/ai/overview`
Returns summary metrics for the EduCore AI workspace header (`AiOverviewStrip`).
- **Permission**: `EDUCORE_AI:READ`
- **Response (`200`)**:
  ```json
  {
    "success": true,
    "data": {
      "activeProviderMode": "deterministic-fallback",
      "modelName": "deterministic-planner-v1",
      "recentSessions": [ ... ],
      "pendingApprovalsCount": 1,
      "executedActionsCount": 3,
      "totalToolRuns": 18,
      "successfulToolRuns": 18,
      "toolSuccessRate": 100
    }
  }
  ```

---

### 2.10 `GET /api/v1/ai/audit`
Lists immutable `AiAuditLog` entries. `ADMIN` and `WAKIL_KEPALA_SEKOLAH` view school-wide logs; other allowed roles view their own logs.
- **Permission**: `EDUCORE_AI:READ`
- **Query Params** (`aiAuditListQuerySchema`):
  - `page` (int `>= 1`, default `1`)
  - `limit` (int `1..100`, default `30`)
  - `actionType` (optional string, max `100` chars)
  - `sessionId` (optional UUID)
- **Response (`200`)**: Paginated `AiAuditLog` items enriched with `userDisplayName` and `userRoleCode`.

---

## 3. Typed AI Tool Registry (`src/lib/validators/ai-tools.ts` & `src/modules/ai/tools.ts`)

All 14 tools enforce `.strict()` Zod schemas, RBAC (`SISWA` blocked; `GURU` scoped to `getTeacherClassIds(auth)`), and PII minimization.

### Phase 2 Data, Analytics, Reporting & Drafting Tools (12 Tools)

| # | Tool Name | `readOnly` | Parameters (`*` = required) | Behavior & Constraints |
| :-: | :--- | :---: | :--- | :--- |
| 1 | `get_attendance_data` | `true` | `start_date*` (YYYY-MM-DD), `end_date*` (YYYY-MM-DD), `class_id` (string), `attendance_status` (`HADIR` \| `IZIN` \| `SAKIT` \| `ALPHA`), `limit` (int `1..500`, default `100`) | Returns attendance records sorted newest first with student NIS/name and class metadata. |
| 2 | `get_attendance_summary` | `true` | `start_date*` (YYYY-MM-DD), `end_date*` (YYYY-MM-DD), `class_id` (string) | Deterministic `calculateAttendanceStats()`: `present_count`, `absent_count`, `excused_count`, `sick_count`, `late_count` (from `PointRecord` `PEL-01` `APPROVED`), `attendance_percentage`, `session_count`. |
| 3 | `compare_class_attendance` | `true` | `start_date*` (YYYY-MM-DD), `end_date*` (YYYY-MM-DD), `grade_level` (int `10..12`) | Compares active classes, ranked by `attendance_percentage`, returning `overall_stats`, `highest_attendance_class`, and `lowest_attendance_class`. |
| 4 | `identify_attendance_anomalies` | `true` | `start_date*` (YYYY-MM-DD), `end_date*` (YYYY-MM-DD), `class_id` (string) | Deterministic detector for `MISSING_DAILY_SESSION`, `INCOMPLETE_SESSION`, `DUPLICATE_DAILY_SESSION`, and `CONFLICTING_SAME_DAY_RECORD`. Flags items as requiring human verification (`ANOMALY_VERIFICATION_NOTE`). |
| 5 | `get_student_information` | `true` | `search` (string `1..100`), `class_id` (string), `status` (`ACTIVE` \| `GRADUATED` \| `TRANSFERRED` \| `SUSPENDED`), `limit` (int `1..200`, default `50`) | Returns `id`, `nis`, `nisn`, `fullName`, `gender`, `entryYear`, `status`, and active `classRoom`. Strictly omits phone, address, DOB, Guardian, and email. |
| 6 | `get_class_information` | `true` | `grade_level` (int `10..12`), `major_code` (string `1..30`) | Lists active-year classrooms with major, homeroom teacher (`id`, `nip`, `fullName`), and active `studentCount`. |
| 7 | `get_class_schedule` | `true` | `class_id` (string), `teacher_id` (string) | Reads `TeachingAssignment` and active/scheduled `DutyEvent` records. `GURU` may only query their own `teacher_id` and assigned classes. |
| 8 | `get_teacher_information` | `true` | `search` (string `1..100`), `staff_type` (`TEACHER` \| `TU_STAFF` \| `PIKET` \| `PEMBINA`) | Returns `id`, `userId`, `nip`, `nuptk`, `fullName`, `staffType`, `isActive`, homeroom classes, and teaching assignments. Strictly omits `phone`, `email`, and `photoUrl`. `GURU` sees only own record. |
| 9 | `generate_attendance_report` | `true` | `start_date*` (YYYY-MM-DD), `end_date*` (YYYY-MM-DD), `class_id` (string) | Produces `ATTENDANCE_REPORT` with `statistical_summary`, `daily_breakdown`, `anomalies`, `relevant_observations`, and `data_limitations`. |
| 10 | `generate_class_comparison_report` | `true` | `start_date*` (YYYY-MM-DD), `end_date*` (YYYY-MM-DD), `grade_level` (int `10..12`) | Produces `CLASS_COMPARISON_REPORT` with ranked `classes`, highest/lowest class, `anomalies`, and `data_limitations`. |
| 11 | `generate_school_summary` | `true` | `start_date` (YYYY-MM-DD), `end_date` (YYYY-MM-DD) | Produces `SCHOOL_SUMMARY` (defaults to 7-day rolling window ending today) with active student/staff/class counts, attendance summary, and anomaly breakdown. |
| 12 | `draft_notification` | `false` | `title*` (`2..160`), `message*` (`2..2000`), `reason*` (`2..500`), `target_role` (`RoleCode`), `target_class_ids` (string[] `1..50`), `target_user_ids` (string[] `1..100`) | Requires at least one target. Resolves active recipients and returns `{ status: "DRAFT_ONLY", sent: false, requires_approval: true }`. **Never inserts into `"Notification"`**. |

### Phase 4 Human Approval Tools (2 Tools)

| # | Tool Name | `readOnly` | Parameters (`*` = required) | Behavior & Constraints |
| :-: | :--- | :---: | :--- | :--- |
| 13 | `request_approval` | `false` | `action_type*` (`SEND_NOTIFICATION` \| `CREATE_ANNOUNCEMENT`), `action_title*` (`2..160`), `explanation*` (`2..1000`), `action_payload*` (object), `session_id` (UUID), `task_id` (UUID), `expires_in_hours` (int `1..168`, default `48`) | Computes SHA-256 `payloadHash`, creates `AiApproval` (`status = 'PENDING'`), and writes `REQUEST_APPROVAL` to `AiAuditLog`. |
| 14 | `execute_approved_action` | `false` | `approval_id*` (UUID) | Explicitly blocked inside chat turns (`runAiSessionTurn`). Only invoked via `POST /api/v1/ai/approvals/[id]/approve` by `ADMIN` or `WAKIL_KEPALA_SEKOLAH` (`approveAndExecuteAction`). |
