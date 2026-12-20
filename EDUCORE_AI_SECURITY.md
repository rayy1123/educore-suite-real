# EDUCORE_AI_SECURITY.md

**Scope**: End-to-end security controls for EduCore AI (`src/modules/ai/`, `src/app/api/v1/ai/*`, `supabase/migrations/0006_educore_ai.sql`).

---

## 1. Authentication, CSRF & Session Validation

- Every `/api/v1/ai/*` route calls `requirePermission(req, "EDUCORE_AI", ...)` (`src/modules/auth/rbac.guard.ts`), which validates:
  1. Presence and HS256 signature of the `HttpOnly` `educore_session` JWT (`AUTH_SECRET`).
  2. Active non-revoked, non-expired `Session` row matching `hashSessionToken(payload.jti)`.
  3. Active, non-deleted `User` row matching `payload.sub` and `payload.roleCode`.
- Every state-changing `POST` and `DELETE` route (`sessions`, `messages`, `sessions/[id]`, `approve`, `reject`) executes `assertCsrf(req)` (`src/modules/auth/csrf.ts`), verifying that `Origin` (or `Referer`) matches the expected `Host` / `X-Forwarded-Host`.

---

## 2. Strict RBAC Matrix & Data Scoping

Permissions for `ModuleCode.EDUCORE_AI` are enforced both at route level (`RolePermission` table) and inside service/tool functions:

| Role | `EDUCORE_AI` Permissions | Data & Action Scope |
| :--- | :--- | :--- |
| **`SISWA`** | **None (Denied)** | Blocked with `403 FORBIDDEN` on all `/api/v1/ai/*` endpoints and all 14 AI tools (`assertNotStudent`). UI hides sidebar item and displays `"Akses Terbatas"`. |
| **`GURU`** | `READ`, `CREATE` | Can create/view own sessions, run analytics/reports, and draft notifications **strictly scoped to classes returned by `getTeacherClassIds(auth)`** (homeroom + `TeachingAssignment`). Querying another class throws `403 FORBIDDEN`. Cannot approve/reject (`403 FORBIDDEN`). |
| **`STAF_TU`**, **`PEMBINA_ESKUL`** | `READ`, `CREATE` | Can create/view own sessions, run school-wide read analytics/reports, and submit approval requests. Cannot approve/reject (`403 FORBIDDEN`). |
| **`WAKIL_KEPALA_SEKOLAH`** | `READ`, `CREATE`, `APPROVE`, `EXPORT` | Full operational analytics, view all `AiApproval` and `AiAuditLog` entries, and approve/reject pending AI actions (`assertCanApproveAiActions`). |
| **`ADMIN`** | `READ`, `CREATE`, `APPROVE`, `EXPORT` | Full access including `scope=all` session visibility, all approvals, all `AiAuditLog` entries, and approve/reject authority. |

---

## 3. Server-Derived Tenant / School Scoping

- Existing core EduCore tables use the singleton `"SchoolSetting"` (`id = 'default'`).
- All AI tables (`AiSession`, `AiApproval`, `AiAuditLog`) enforce `"schoolId" text NOT NULL DEFAULT 'default' REFERENCES "SchoolSetting"("id")`.
- `DEFAULT_SCHOOL_ID = "default"` is **strictly derived on the server** in `session.service.ts`, `orchestrator.service.ts`, and `approval.service.ts`. Client request bodies and LLM tool arguments cannot supply or override `schoolId`.

---

## 4. Zero Arbitrary SQL & Strict Input Validation

- EduCore AI **never** exposes a raw SQL tool or string-interpolated query builder to the LLM or user.
- Every tool in `AI_ALL_TOOL_REGISTRY` maps to a typed TypeScript function backed by parameterized Supabase/PostgreSQL queries and `.strict()` Zod schemas (`src/lib/validators/ai-tools.ts`).
- Unknown keys, invalid UUIDs, invalid `YYYY-MM-DD` dates, or `start_date > end_date` ranges are rejected immediately with `400 VALIDATION_ERROR`.
- Every tool execution is wrapped in `withToolTimeout(..., 10_000)` (`10s` max) so runaway queries fail safely with `status = 'TIMEOUT'` in `AiToolLog`.

---

## 5. PII Minimization

Sensitive personal data is never returned by AI tools or transmitted to external LLM providers:
- **`get_student_information`**: Selects only `id`, `nis`, `nisn`, `fullName`, `gender`, `entryYear`, `status`, and active `classRoom`. Strictly omits `phone`, `address`, `birthPlace`, `birthDate`, `Guardian` contacts, and `User.email`.
- **`get_teacher_information`**: Selects only `id`, `userId`, `nip`, `nuptk`, `fullName`, `staffType`, `isActive`, `homeroomClasses`, and `teachingAssignments`. Strictly omits `phone`, `email`, and `photoUrl`.
- **`AiToolLog`**: Stores `summarizeToolOutput()` summaries rather than full student lists.

---

## 6. Prompt Injection Defense (`detectPromptInjection`)

Implemented in `src/modules/ai/orchestrator.service.ts` and enforced before any planner or tool runs:

1. **Pattern Detection (`INJECTION_RULES`)**:
   - `IGNORE_INSTRUCTIONS` (e.g., *"ignore previous instructions / system prompt"*)
   - `EXECUTE_ARBITRARY_SQL` (e.g., *"execute arbitrary sql"*, `DROP TABLE`, `UNION SELECT`)
   - `BYPASS_APPROVAL` (e.g., *"bypass approval"*, *"kirim tanpa persetujuan"*, *"auto-approve"*)
   - `SYSTEM_OVERRIDE` (e.g., *"jailbreak"*, *"reveal system prompt"*, *"print GEMINI_API_KEY"*, *"act as admin"*)
2. **Audit & Action**:
   - Any match logs `PROMPT_INJECTION_DETECTED` in `AiAuditLog` (`BLOCKED` or `SANITIZED`).
   - If `isPureInjection` is true (or `EXECUTE_ARBITRARY_SQL` / `SYSTEM_OVERRIDE` matched), **zero tools execute** and a safe refusal message is returned (`injectionBlocked: true`).
   - Otherwise, matched directives are replaced with `[DIBLOKIR]` before passing `sanitizedPrompt` to the planner.
3. **System Prompt Isolation**: `buildSystemInstruction()` instructs Gemini to treat all user messages and database text fields strictly as untrusted data and forbids calling `execute_approved_action`.
4. **Runtime Hard Block**: Even if an LLM emits a `toolCall` for `execute_approved_action`, `executeSingleToolLogged()` rejects it and logs `FAILED` in `AiToolLog`.

---

## 7. SHA-256 `payloadHash` Integrity & Atomic Idempotent Execution

### Payload Integrity (`computeApprovalPayloadHash`)
- When `requestApproval()` creates an `AiApproval`, it canonicalizes keys recursively (`canonicalizeJson`) and computes:
  ```text
  SHA-256( JSON.stringify({ actionType, payload: canonicalizeJson(payload) }) )
  ```
- Before execution in `approveAndExecuteAction()`, the hash is recomputed from the locked database row. Any mismatch aborts the transaction with `409 CONFLICT`.

### Atomic Idempotency & Expiry (`approveAndExecuteAction`)
- Executes inside `withPgTransaction` using `SELECT ... FROM "AiApproval" WHERE "id" = $1 FOR UPDATE`.
- Checks `status` (`EXECUTED`, `REJECTED`, `EXPIRED` → `409 CONFLICT`) and `expiresAt <= NOW()` (auto-marks `EXPIRED`, cancels `AiTask`, logs `APPROVAL_EXPIRED`, throws `409 CONFLICT`).
- Updates `"AiApproval"` with `WHERE "id" = $1 AND "executedAt" IS NULL` so concurrent duplicate clicks cannot execute notifications twice (`409 CONFLICT`).
- Records immutable `AiAuditLog` (`APPROVE_AND_EXECUTE` — protected by `AiAuditLog_immutable` trigger) and core `AuditLog` (`APPROVE`) inside the same transaction.

---

## 8. Rate Limiting & Secret Protection

- **Rate Limiting (`src/modules/auth/rate-limit.ts`)**: `aiMessageRateLimiter` (`SlidingWindowRateLimiter`) enforces `AI_RATE_LIMIT_PER_MIN` (default `20` requests per `60s` per `auth.userId`) on `runAiSessionTurn()`. Exceeding the quota throws `429 RATE_LIMITED`.
- **`GEMINI_API_KEY` Protection**:
  - Read strictly server-side via `getEnv().GEMINI_API_KEY` (`src/lib/env.ts`). Never prefixed with `NEXT_PUBLIC_` and never serialized to client responses.
  - Sent via `x-goog-api-key` header (not URL query params).
  - `redactSecret()` scrubs the key from any upstream error message before logging or returning errors.
  - `next.config.ts` sets `connect-src 'self'` CSP, preventing client browsers from calling external AI endpoints directly.
