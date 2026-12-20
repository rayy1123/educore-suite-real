# Security Specification — EduCore Suite

## 1. Authentication & Session Security
- **Unified SSO Login**:
  - Users authenticate at `/login` with `(roleCode, identifier, password)`.
  - Server verifies `User.roleCode === roleCode` and `User.isActive === true` and `User.deletedAt === null`.
  - Generic error message `"Invalid credentials or role"` returned on failure to prevent account/role enumeration.
- **Password Hashing**:
  - **Argon2id** (`argon2` npm package) with `memoryCost: 65536` (64 MB), `timeCost: 3`, `parallelism: 1`.
  - Minimum password policy: 8+ characters, checked via Zod on creation/reset.
- **Session Management**:
  - Signed JWT (`HS256` via `jose`, 256-bit `AUTH_SECRET`) stored in an `HttpOnly`, `Secure` (prod), `SameSite=Lax` cookie (`educore_session`).
  - Every JWT contains `sid` (Session ID) and `jti`. Middleware/guard validates `sid` against PostgreSQL `Session` (`revokedAt IS NULL AND expiresAt > NOW()`), enabling instant remote logout and password-reset session invalidation.
  - Default TTL: `12 hours` (staff/admin) or `24 hours` (student), sliding refresh when `< 2 hours` remain.

---

## 2. RBAC Permission Matrix (6 Roles × 14 Modules)

Legend: **R** = Read, **C** = Create, **U** = Update, **D** = Delete, **A** = Approve/Verify/Publish, **E** = Export, **Self** = Own records only, **Class** = Assigned/Homeroom classes only, **Duty*** = Temporary server-enforced elevation via active `DutyEventAssignment`.

| Module (`ModuleCode`) | `SISWA` | `GURU` | `STAF_TU` | `WAKIL_KEPALA_SEKOLAH` | `PEMBINA_ESKUL` | `ADMIN` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| 1. `DASHBOARD` | R (Self) | R | R | R | R | R |
| 2. `STUDENTS` | R (Self) | R | R, C, U, E | R | R | R, C, U, D, E |
| 3. `TEACHERS` | — | R (Self) | R, C, U | R | R | R, C, U, D |
| 4. `EPOIN` | R (Self + Catalog) | R, C (Pending), A (Duty*) | R, E | R, C, U, A, E | R, C (Achievement) | R, C, U, D, A, E |
| 5. `ATTENDANCE` | R (Self) | R, C, U (Class) | R, E | R, C, U, E | R | R, C, U, D, E |
| 6. `CBT` | R (Take Exam) | R, C, U, D (Own) | R | R | — | R, C, U, D, E |
| 7. `EJOURNAL` | — | R, C, U (Own), A (Duty*) | R | R, A | R, C (Own) | R, C, U, D, A, E |
| 8. `ERAPOR` | R (Self Published) | R, C, U (Assigned) | R, E | R | — | R, C, U, D, A, E |
| 9. `ESURAT` | R (Own Letters) | R | R, C, U, E | R, C (SP Letter) | R | R, C, U, D, E |
| 10. `BUKU_INDUK` | — | — | R, C, U, E | R | — | R, C, U, D, E |
| 11. `NOTIFICATIONS` | R (Self) | R, C (Class) | R, C | R, C | R, C | R, C, U, D |
| 12. `USERS_ROLES` | — | — | — | — | — | R, C, U, D |
| 13. `SETTINGS` | — | R (Own DutyEvent) | R | R (+ Manage `DutyEvent`) | — | R, C, U (+ Manage `DutyEvent`) |
| 14. `REPORTS` | — | R, E (Class) | R, E | R, E | R, E (Eskul) | R, E |

> **Server-Side Enforcement & Dynamic Duty Delegation**:
> - Every Route Handler calls `requirePermission(req, moduleCode, action)` (or `requireAuth(req)` + role guard in `duty.service.ts` for `/settings/duty-events*`) and applies row-level scoping (`studentId = session.studentId` for `SISWA`; `classRoomId IN teacherClassIds` for `GURU` where applicable). UI hiding is never relied upon for security.
> - `GURU_PIKET` is retired as a static `RoleCode` (migrated to `GURU` + `WAKIL_KEPALA_SEKOLAH`). Temporary piket privileges (`EPOIN:APPROVE`, `EJOURNAL:APPROVE`) for a `GURU` are gated by `requireActiveDutyAssignment()` in `src/modules/auth/rbac.guard.ts`, requiring an active `DutyEvent` (`status = 'ACTIVE'` and `startsAt <= now() < endsAt`).

---

## 3. Input Validation, CSRF & Rate Limiting
- **Input Validation**: All request bodies, query params, and path IDs are parsed with strict Zod schemas (`z.object(...).strict()`). Unknown fields are stripped/rejected.
- **CSRF Protection**:
  - `SameSite=Lax` session cookie + `Origin` / `Referer` header verification on all state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`).
- **Rate Limiting**:
  - Sliding-window rate limiter on `/api/v1/auth/login` (`5 req / 15 min` per IP + identifier) and `/api/v1/cbt/attempts/*/answer` (`60 req / min` per user).
- **Security Headers** (via `next.config.ts` / middleware):
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Content-Security-Policy` restricting scripts/styles/frames to `'self'`.

---

## 4. File Upload Validation
- Allowed MIME types verified by **magic bytes** (not just file extension):
  - Images (photos, evidence): `image/jpeg`, `image/png`, `image/webp` (max `2 MB`).
  - Documents (E-Surat, sick notes): `application/pdf` (max `5 MB`).
  - Bulk import: `.xlsx`, `.csv` (max `5 MB`).
- Files stored outside `public/` — via `LocalStorageAdapter` (`./storage/` locally, `/tmp/educore-storage` fallback in serverless) or persistent **Supabase Storage (`educore-files` private bucket)** accessed server-side with `SUPABASE_SERVICE_ROLE_KEY` — and served only through authenticated download routes (`/api/v1/files/:id`) with `X-Content-Type-Options: nosniff` and `Content-Disposition: attachment` for non-image files.

---

## 5. Audit Logging & Student Privacy
- **Immutable Audit Trail (`AuditLog`)**:
  - Automatically records: logins/logouts, user/role/permission changes, E-Poin creation/approval/rejection, `SanctionCase` updates, CBT score overrides, E-Rapor publication, E-Surat issuance, and bulk exports.
  - `AuditLog` has **no** `UPDATE` or `DELETE` API endpoints.
- **Student Privacy & Data Minimization**:
  - `SISWA` role can never query other students' `PointRecord`, `AttendanceRecord`, `SanctionCase`, `ReportCard`, or `Guardian` phone numbers.
  - E-Poin Leaderboard exposes only `fullName`, `className`, and `achievementPoints` (never violation details or negative scores).
