# EDUCORE_AI_IMPLEMENTATION_PLAN.md

**Module**: EduCore AI — *"The Agentic Operating System for Schools"*  
**Repository**: `educore-suite` (`c:\Users\Asus\Downloads\MyPoin`)  
**Audit Date**: 2026-12-12

---

## 1. Existing Architecture Audit

| Layer | Observed Implementation |
| :--- | :--- |
| **Framework & Language** | Next.js `15.3` (App Router), React `19.0`, TypeScript strict (`noUncheckedIndexedAccess: true`) |
| **UI & Styling** | Tailwind CSS v4 (`@tailwindcss/postcss`), CSS variable theming (`5` accents + Light/Dark), Lucide icons, Recharts, responsive `AppShell` (`Sidebar` + `Topbar`) |
| **Backend Pattern** | Modular Monolith (`src/modules/<domain>/`) behind REST Route Handlers (`src/app/api/v1/**`), standard `apiSuccess` / `apiCreated` / `handleApiError` envelopes (`src/lib/api-response.ts`), strict Zod validation (`src/lib/validators/`) |
| **Database & Storage** | Supabase PostgreSQL 16 accessed server-side via `supabaseAdmin` (`@supabase/supabase-js`) and `withPgTransaction` (`pg` Pool) in `src/lib/db.ts`. SQL migrations managed by `supabase/migrate.ts` (`0001`–`0004`). File storage via `SupabaseStorageAdapter` (`educore-files` private bucket) / `LocalStorageAdapter`. |
| **Authentication & RBAC** | Unified SSO (`POST /api/v1/auth/login`), Argon2id password hashing, HS256 JWT (`jose`) in `HttpOnly` `educore_session` cookie validated against DB `Session` (`src/modules/auth/rbac.guard.ts`). 6 roles (`SISWA`, `GURU`, `STAF_TU`, `WAKIL_KEPALA_SEKOLAH`, `PEMBINA_ESKUL`, `ADMIN`) × 14 `ModuleCode`s stored in `Permission` / `RolePermission`, plus temporary piket elevation via `DutyEvent` / `DutyEventAssignment` (`requireActiveDutyAssignment`), `assertCsrf` origin checks, sliding-window rate limiting, and immutable `AuditLog`. |
| **Testing** | Vitest (`18+` unit/integration files, `114` passing tests) + Playwright (`@playwright/test`). |

### Critical Architectural Findings & Blockers
1. **Missing AI Provider Credentials & SDK (Blocker / Mitigated via Abstraction)**:
   - Neither `@google/genai` nor `GEMINI_API_KEY` exists in `package.json`, `.env`, or `src/lib/env.ts`.
   - **Resolution**: Implement a provider abstraction (`AiModelProvider`) supporting:
     - `GeminiProvider` (`generativelanguage.googleapis.com` REST API with native function/tool calling, activated whenever `GEMINI_API_KEY` is configured on the server).
     - `DeterministicPlannerProvider` (safe local fallback when `GEMINI_API_KEY` is absent — decomposes Indonesian/English prompts, invokes **real** backend tools against PostgreSQL, computes real statistics, and creates real `AiApproval` items while transparently reporting `providerMode: "deterministic-fallback"`).
2. **Single-School Schema Adaptation (Tenant Scoping)**:
   - Existing core tables (`User`, `Student`, `ClassRoom`, `AttendanceSession`) are single-school (`SchoolSetting` singleton `id = 'default'`) and do not have a `schoolId` column.
   - **Resolution**: Add `schoolId text NOT NULL DEFAULT 'default' REFERENCES "SchoolSetting"("id")` on all new AI tables, derived strictly server-side from `SchoolSetting` / `AuthenticatedContext` — never accepted from LLM arguments or client request bodies.
3. **Attendance Enum & Schedule Mapping**:
   - Existing `AttendanceStatus` enum has `HADIR`, `IZIN`, `SAKIT`, `ALPHA` (no separate `LATE` status; tardiness `PEL-01` is recorded in `PointRecord`). `get_attendance_summary` will compute `late_count` transparently from `PEL-01` E-Poin records in the same period (or `0` when absent) and document it clearly.
   - Existing schedules live in `TeachingAssignment` (`teacherId`, `subjectId`, `classRoomId`, `semesterId`) and `DutyEvent` (`startsAt`, `endsAt`, `area`); `get_class_schedule` will read these existing tables without introducing duplicate schedule tables.

---

## 2. Current Feature Inventory

| Module (`ModuleCode`) | Service (`src/modules/`) | Status |
| :--- | :--- | :--- |
| `DASHBOARD` | `dashboard/` | Complete (`SISWA`, `GURU` scoped, Staff/Admin, absence drill-down) |
| `STUDENTS` | `students/` | Complete (CRUD, `Guardian`, `ClassEnrollment`, CSV/XLSX import) |
| `TEACHERS` | `teachers/` | Complete (CRUD, `TeachingAssignment`, `Wali Kelas`) |
| `CLASSES` (under `STUDENTS`) | `classes/` | Complete (Class CRUD, Wali Kelas & bulk enrollment) |
| `EPOIN` | `epoin/` | Complete (`-100..+100` ledger, SP escalation, appeals, Rapor Poin PDF) |
| `ATTENDANCE` | `attendance/` | Complete (`DAILY`/`SUBJECT`, QR check-in + `jsqr`, semester & monthly subject analytics) |
| `CBT` | `cbt/` | Complete (Question bank, timed attempts, telemetry, auto-grade, essay grading) |
| `EJOURNAL` | `ejournal/` | Complete (Teaching logs, verification workflow) |
| `ERAPOR` | `erapor/` | Complete (Weighted grades, published lock, PDF export) |
| `ESURAT` | `esurat/` | Complete (Incoming/outgoing, templates, auto-numbering, PDF export) |
| `BUKU_INDUK` | `buku-induk/` | Complete (Longitudinal student archive snapshots) |
| `NOTIFICATIONS` | `notifications/` | Complete (In-app bell, announcements, non-blocking webhook hook) |
| `USERS_ROLES` | `users/` | Complete (Account provisioning, 6×14 RBAC matrix editor) |
| `SETTINGS` | `settings/`, `duty/` | Complete (School profile, AcademicYear/Semester, `DutyEvent`, `AuditLog`) |
| `REPORTS` | `reports/` | Complete (Async CSV/XLSX exports, Admin paper-recap dropzone) |

---

## 3. Proposed Architecture (`EduCore AI`)

```text
User (Admin / Wakasek / Staf TU / Guru / Pembina)
  → EduCore Frontend (/ai — Workspace, Approval Center, History, Reports)
  → Next.js Route Handlers (/api/v1/ai/*) + Zod + assertCsrf + requirePermission("EDUCORE_AI", ...)
  → EduCore AI Orchestrator (src/modules/ai/orchestrator.service.ts)
       ├── Context & Security Guard (derives userId, roleCode, schoolId, teacherId)
       ├── AiModelProvider (GeminiProvider | DeterministicPlannerProvider)
       ├── Workflow Engine (AiTask state machine + AiToolLog recording)
       ├── Typed Tool Registry (Zod-validated arguments → existing services & Supabase queries)
       └── Approval Engine (AiApproval + idempotent execute_approved_action + AiAuditLog)
```

---

## 4. Required Database Changes (`0005` & `0006`)

1. **`supabase/migrations/0005_educore_ai_enum.sql`**:
   - `ALTER TYPE "ModuleCode" ADD VALUE IF NOT EXISTS 'EDUCORE_AI';`
2. **`supabase/migrations/0006_educore_ai.sql`**:
   - New enums: `AiSessionStatus` (`ACTIVE`, `WAITING_APPROVAL`, `COMPLETED`, `FAILED`, `CANCELLED`), `AiMessageRole` (`USER`, `ASSISTANT`, `TOOL`, `SYSTEM`), `AiTaskStatus` (`PENDING`, `RUNNING`, `WAITING_APPROVAL`, `COMPLETED`, `PARTIAL`, `FAILED`, `CANCELLED`), `AiApprovalStatus` (`PENDING`, `APPROVED`, `REJECTED`, `EXECUTED`, `EXPIRED`, `FAILED`).
   - New tables (reusing `User`, `SchoolSetting`, `Student`, `TeacherStaff`, `ClassRoom`, `AttendanceSession`, `AttendanceRecord`, `Notification`, `AuditLog`):
     - `AiSession` (`id`, `userId`, `schoolId`, `title`, `status`, `providerMode`, `createdAt`, `updatedAt`)
     - `AiMessage` (`id`, `sessionId`, `role`, `content`, `metadata`, `createdAt`)
     - `AiTask` (`id`, `sessionId`, `stepOrder`, `taskType`, `description`, `status`, `result`, `errorMessage`, `createdAt`, `completedAt`)
     - `AiToolLog` (`id`, `sessionId`, `taskId`, `toolName`, `inputParameters`, `outputSummary`, `status`, `executionDurationMs`, `createdAt`)
     - `AiApproval` (`id`, `schoolId`, `sessionId`, `taskId`, `requestedBy`, `approvedBy`, `actionType`, `actionTitle`, `explanation`, `actionPayload`, `payloadHash`, `status`, `rejectionReason`, `createdAt`, `approvedAt`, `executedAt`, `expiresAt`)
     - `AiAuditLog` (`id`, `schoolId`, `userId`, `sessionId`, `actionType`, `resourceType`, `resourceId`, `result`, `metadata`, `createdAt` — immutable via trigger).
   - `RolePermission` inserts for `EDUCORE_AI`:
     - `ADMIN`, `WAKIL_KEPALA_SEKOLAH`: `READ`, `CREATE`, `APPROVE`, `EXPORT`
     - `STAF_TU`, `GURU`, `PEMBINA_ESKUL`: `READ`, `CREATE`
     - `SISWA`: **Denied** (no `EDUCORE_AI` rows).

---

## 5. Required Backend Changes

- `src/lib/enums.ts` & `src/lib/env.ts`: Add `EDUCORE_AI` to `ModuleCode`, add AI status enums, add optional `GEMINI_API_KEY` & `GEMINI_MODEL` (`gemini-2.5-flash`) & `AI_RATE_LIMIT_PER_MIN`.
- `src/lib/validators/ai.ts`: Strict Zod schemas for chat prompts, session IDs, tool inputs, approval decisions, and report exports.
- `src/modules/ai/`:
  - `provider.ts`: `AiModelProvider` interface + `GeminiProvider` (REST function calling, API key kept strictly server-side, PII minimization) + `DeterministicPlannerProvider` fallback.
  - `tools.ts`: 14 typed, RBAC-scoped backend tools (`get_attendance_data`, `get_attendance_summary`, `compare_class_attendance`, `identify_attendance_anomalies`, `get_student_information`, `get_class_information`, `get_class_schedule`, `get_teacher_information`, `generate_attendance_report`, `generate_class_comparison_report`, `generate_school_summary`, `draft_notification`, `request_approval`, `execute_approved_action`).
  - `workflow.service.ts` & `orchestrator.service.ts`: Multi-step planning, sequential/parallel read execution, timeout & error handling, task state tracking, and `AiToolLog` recording.
  - `approval.service.ts`: Approval lifecycle with server-side RBAC (`EDUCORE_AI:APPROVE`), expiry check, SHA-256 `payloadHash` integrity check, atomic idempotency guard (`executedAt IS NULL`), and `AiAuditLog` + `AuditLog` recording.
- Route Handlers (`src/app/api/v1/ai/`):
  - `GET / POST /api/v1/ai/sessions`
  - `GET / DELETE /api/v1/ai/sessions/[id]`
  - `POST /api/v1/ai/sessions/[id]/messages` (rate-limited)
  - `GET /api/v1/ai/approvals`
  - `POST /api/v1/ai/approvals/[id]/approve` & `POST /api/v1/ai/approvals/[id]/reject`
  - `GET /api/v1/ai/audit` & `GET /api/v1/ai/overview`

---

## 6. Required Frontend Changes

- Update `Sidebar.tsx` to include **"EduCore AI"** (`/ai`, `EDUCORE_AI`, hidden from `SISWA`).
- Build `src/app/(dashboard)/ai/page.tsx` and modular components under `src/components/ai/`:
  - **AI Overview Strip** (active sessions, pending approvals, tool runs, provider status)
  - **AI Assistant Workspace** (session sidebar, message thread distinguishing verified DB facts / calculated stats / AI interpretation / pending approvals, prompt composer, Indonesian & English suggested prompts)
  - **Task Execution Timeline** (real `AiTask` + `AiToolLog` steps & durations)
  - **Report Preview** (attendance summary, Recharts class comparison chart, class table, CSV export)
  - **Approval Center** (Pending, Approved, Rejected, Executed tabs with `Approve` / `Reject` reason modal)
  - **AI Activity History** (full `AiAuditLog` & tool execution trace).

---

## 7. Security Considerations

1. **Zero Arbitrary SQL**: Tools call validated TypeScript service functions and parameterized queries only.
2. **Server-Side RBAC & Role Scoping**: `GURU` queries are scoped to `getTeacherClassIds(auth)`; `SISWA` receives `403 FORBIDDEN` on all `/api/v1/ai/*` routes; only `ADMIN` and `WAKIL_KEPALA_SEKOLAH` hold `EDUCORE_AI:APPROVE`.
3. **Approval Integrity & Idempotency**: `payloadHash` ensures payload cannot change post-approval; `UPDATE ... WHERE status = 'APPROVED' AND "executedAt" IS NULL` inside `withPgTransaction` prevents duplicate execution.
4. **Prompt Injection & PII Minimization**: User prompts and DB text fields are isolated from system instructions; student NIK/phone/address/parent contacts are never sent to the LLM provider.
5. **Rate Limiting & Secret Protection**: Sliding-window rate limit on `/api/v1/ai/sessions/*/messages`; `GEMINI_API_KEY` read solely server-side via `process.env`.

---

## 8. Implementation Phases

- **Phase 0**: Repository Audit & `EDUCORE_AI_IMPLEMENTATION_PLAN.md` *(Complete)*
- **Phase 1**: AI Database Migrations (`0005` & `0006`), Enums, `AiModelProvider` (`GeminiProvider` + `DeterministicPlannerProvider`), Session Service & `/api/v1/ai/sessions` *(Complete)*
- **Phase 2**: 12 Phase-2 School Data, Reporting & Drafting Tools (`attendance`, `student`, `class`, `schedule`, `teacher`, `reporting`, `draft_notification`) *(Complete)*
- **Phase 3**: Multi-Step Agentic Workflow Engine (`orchestrator.service.ts`) & `AiToolLog` Orchestration *(Complete)*
- **Phase 4**: Human Approval System (`draft_notification`, `request_approval`, `execute_approved_action`, `/api/v1/ai/approvals/*`, `AiAuditLog`) *(Complete)*
- **Phase 5**: EduCore AI Frontend Workspace (`/ai`, `TaskTimeline`, `ReportPreviewCard`, `ApprovalCenter`, `AiHistoryPanel`) *(Complete)*
- **Phase 6**: Comprehensive Testing & Hardening (Unit, Integration, Security/Injection, E2E scenario — `25` Vitest files / `157` tests passing & `tsc --noEmit` clean) *(Complete)*
- **Phase 7**: Competition Demo Seed Verification (`supabase/seed.ts`) & Final Documentation (`README.md`, `EDUCORE_AI_ARCHITECTURE.md`, `EDUCORE_AI_API_DOCUMENTATION.md`, `EDUCORE_AI_SECURITY.md`, `EDUCORE_AI_DEMO_GUIDE.md`) *(Complete)*

---

## 9. Testing Strategy

- **Unit Tests**: Deterministic attendance/anomaly calculations, Zod tool parameter validation, `payloadHash` integrity, prompt-injection sanitization, and multi-step planner decomposition.
- **Integration Tests**: Full `/api/v1/ai/*` RBAC (`SISWA` -> `403`, `GURU` class-scoped, `ADMIN`/`WAKIL_KEPALA_SEKOLAH` approve), approval expiry/idempotency (`409` on duplicate execute), missing data & provider failure fallbacks, and end-to-end multi-step scenario (*"Analisis absensi siswa selama satu minggu terakhir..."* -> report + draft notifications + pending approvals + no auto-send before approval + execution after approval).
