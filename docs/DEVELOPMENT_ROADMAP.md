# Development Roadmap — EduCore Suite

This roadmap defines the 10-phase implementation sequence for the engineering team (Gemini). Each phase has concrete deliverables and a verification gate before moving to the next phase.

---

## Phase 1: Project Foundation & Infrastructure
- **Tasks**:
  1. Initialize Next.js 15 (App Router, TypeScript strict), Tailwind CSS v4, shadcn/ui, Lucide React, Zod, TanStack Query, Zustand, Vitest, and Playwright.
  2. Configure `src/lib/env.ts`, `src/lib/db.ts` (Prisma singleton), `src/lib/api-response.ts`, and `src/lib/storage/`.
  3. Author complete `prisma/schema.prisma` matching `DATABASE.md` and run initial migration (`prisma migrate dev --name init`).
  4. Write idempotent `prisma/seed.ts` (6 `RoleCode`s, 15-module `Permission` matrix, default `SchoolSetting`, active `AcademicYear`/`Semester`, sample `PointCategory` catalog, and 1 `ADMIN` + demo accounts).
  5. Build Design System foundation: CSS variables for 5 accent themes (`indigo`, `emerald`, `sky`, `amber`, `rose`), Light/Dark mode toggle, `AppShell` (Sidebar + Topbar), and reusable `DataTable` + Skeleton/Empty/Error/Toast components.
- **Gate**: `npm run build`, `prisma migrate dev`, and `prisma db seed` succeed cleanly.

## Phase 2: Authentication, SSO & RBAC
- **Tasks**:
  1. Implement `argon2` hashing, `jose` JWT signing, `Session` DB store, and `educore_session` cookie helpers in `src/modules/auth/`.
  2. Build `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`, and `PATCH /api/v1/auth/me/preferences` with rate limiting and `AuditLog`.
  3. Implement `requirePermission(req, moduleCode, action)` guard and row-level scoping helpers.
  4. Build `/login` unified multi-role SSO UI with role pills, dynamic identifier label, password toggle, and theme switcher.
- **Gate**: Vitest integration tests pass for login, invalid credentials (`401`), RBAC enforcement (`403`), and session revocation.

## Phase 3: Main Dashboard & Analytics (`DASHBOARD`)
- **Tasks**:
  1. Implement `GET /api/v1/dashboard/summary` returning role-scoped data (`SISWA` vs Staff/Admin).
  2. Build `SISWA` dashboard: E-Poin `-100..+100` gauge, Guidance Tier badge, Daily Discipline Tip, Semester 1/2 Attendance card, Point Summary, Category Browser, and Activity Feed.
  3. Build Staff/Admin dashboard: school KPI cards, pending E-Poin approvals widget, daily attendance chart, and recent activity.
- **Gate**: Dashboard renders all 4 states (loading, empty, error, success) across mobile, tablet, and desktop.

## Phase 4: Student Management (`STUDENTS`)
- **Tasks**:
  1. Implement `src/modules/students/` service + `/api/v1/students/*` routes (CRUD, `Guardian`, `ClassEnrollment`, soft-delete, XLSX/CSV bulk import).
  2. Build `/students` DataTable, create/edit Sheet, student detail page, and bulk import modal with dry-run preview.
- **Gate**: CRUD + bulk import dry-run tests pass; `SISWA` cannot view other students (`403`).

## Phase 5: Teacher & Staff Management (`TEACHERS`)
- **Tasks**:
  1. Implement `src/modules/teachers/` + `/api/v1/teachers/*` routes, plus Academic structure management (`Major`, `ClassRoom`, `Subject`, `TeachingAssignment`).
  2. Build `/teachers` DataTable, profile Sheet, and `TeachingAssignment` / `Wali Kelas` assignment UI.
- **Gate**: Teacher creation provisions `User` account; duplicate `NIP` returns `409`.

## Phase 6: E-Poin — Discipline & Achievement (`EPOIN`)
- **Tasks**:
  1. Implement `src/modules/epoin/` with deterministic `netScore` clamping (`[-100, +100]`), `ApprovalStatus` workflow, and automatic `SanctionCase` escalation (`SP_1`, `SP_2`, `SP_3`).
  2. Implement `/api/v1/epoin/*` routes (categories, records, approval, student summary, sanctions, leaderboard).
  3. Build `/epoin` pages: Point Ledger, Approval Queue (`GURU_PIKET`/`ADMIN`), Sanction Cases, Category Catalog, and Leaderboard.
- **Gate**: Vitest unit tests cover all SP threshold boundaries (`-19`, `-20`, `-39`, `-40`, `-69`, `-70`, `-100`, `+50`, `+100`).

## Phase 7: Digital Attendance (`ATTENDANCE`)
- **Tasks**:
  1. Implement `src/modules/attendance/` + `/api/v1/attendance/*` (atomic bulk session submission & semester analytics).
  2. Build `/attendance` bulk class marking UI (`HADIR`, `IZIN`, `SAKIT`, `ALPHA`), Piket daily log, and student semester breakdown view.
- **Gate**: Bulk attendance saves atomically; semester toggle accurately reflects counts.

## Phase 8: Computer Based Test (`CBT`)
- **Tasks**:
  1. Implement `src/modules/cbt/` + `/api/v1/cbt/*` (QuestionBank, Exam scheduling, server-timed `ExamAttempt`, answer auto-save, telemetry logging, objective auto-grader, essay grading).
  2. Build `/cbt` teacher builder (Question Bank + Exam wizard) and student exam runner (countdown timer, question navigator, auto-save indicator, anti-cheat warning).
- **Gate**: Unit tests verify objective auto-grading and server `expiresAt` enforcement; Playwright E2E verifies full exam submission.

## Phase 9: Remaining Modules (`EJOURNAL`, `ERAPOR`, `ESURAT`, `BUKU_INDUK`, `NOTIFICATIONS`, `USERS_ROLES`, `SETTINGS`, `REPORTS`)
- **Tasks**:
  1. **E-Journal**: Lesson log CRUD + supervisor verification workflow (`/ejournal`).
  2. **E-Rapor**: Weighted `GradeComponent` setup, CBT grade sync, `ReportCard` generation, `PUBLISHED` lock, and `@react-pdf/renderer` PDF export (`/erapor`).
  3. **E-Surat**: Incoming/outgoing letter registry, `LetterTemplate` placeholder engine, auto-numbering, SP letter linking, and PDF export (`/esurat`).
  4. **Buku Induk**: Longitudinal `StudentArchiveRecord` snapshot generator & archive search (`/buku-induk`).
  5. **Notifications, Users/Roles, Settings & Reports**: In-app bell + announcements (`/notifications`), RBAC matrix editor (`/users`), School/Semester settings + `AuditLog` viewer (`/settings`), and async `ExportJob` CSV/XLSX/PDF center (`/reports`).
- **Gate**: All 15 modules accessible via role-filtered sidebar and backed by Zod-validated `/api/v1/*` endpoints.

## Phase 10: QA, Security Hardening & Verification
- **Tasks**:
  1. Run full Vitest suite (unit + integration) and Playwright E2E suite (SSO Login, Student Portal, E-Poin SP escalation, and CBT Exam).
  2. Security audit: verify `requirePermission` on every Route Handler, test `SISWA` horizontal privilege escalation (`403`), verify CSRF `Origin` checks, magic-byte upload validation, and security headers.
  3. Responsive & A11y check across `375px`, `768px`, `1280px+` in both Light and Dark modes.
- **Gate**: 0 TypeScript errors, 0 ESLint errors, all unit/integration/E2E tests passing, and production `next build` green.
