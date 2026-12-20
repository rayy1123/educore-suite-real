# System Architecture — EduCore Suite

## 1. Architectural Style
**EduCore Suite** is a **TypeScript Modular Monolith** built on **Next.js App Router**. All 14 modules live inside a single deployable codebase with strict domain boundaries (`src/modules/<module>/`), sharing a unified PostgreSQL database, RBAC authorization layer, and audit logger. This eliminates distributed-system overhead while keeping modules cleanly decoupled and ready for future extraction if needed.

---

## 2. Tech Stack Selection

| Layer | Technology | Rationale |
| :--- | :--- | :--- |
| **Framework** | Next.js 15 (App Router, TypeScript strict) | Full-stack SSR/RSC, Route Handlers, middleware, zero-config routing. |
| **UI & Styling** | React 19, Tailwind CSS v4, shadcn/ui (Radix), Lucide Icons, Recharts | Accessible primitives, CSS-variable theming (5 accents + dark/light), crisp charts. |
| **Database & Client** | Supabase PostgreSQL 16 + `@supabase/supabase-js` | Strong relational integrity, versioned SQL migrations, typed PostgREST/RPC queries, server-side `supabaseAdmin` client. |
| **Validation** | Zod | Shared client/server schemas for forms, query params, and API payloads. |
| **Auth & Crypto** | `jose` (JWT/JWE), `argon2` (Argon2id hashing) | Stateless token signature + DB `Session` table for instant revocation. |
| **Documents & Export** | `@react-pdf/renderer`, `exceljs`, `papaparse` | Server-side PDF (E-Rapor, E-Surat) and XLSX/CSV exports. |
| **State & Data Fetching** | TanStack Query v5 + Zustand (UI/theme state only) | Server-state caching, optimistic updates, pagination, and minimal client state. |
| **Testing** | Vitest + Testing Library + Playwright | Fast unit/integration tests for domain services + E2E browser flows. |

---

## 3. Folder Structure

```text
educore-suite/
├── supabase/
│   ├── migrations/
│   │   ├── 0001_init.sql                   # Unified PostgreSQL schema, enums, indexes, RLS/immutability rules
│   │   ├── 0002_enhancements.sql           # PointAppeal & QrAttendanceToken
│   │   ├── 0003_duty-event-role-transition.sql # Add WAKIL_KEPALA_SEKOLAH enum value
│   │   └── 0004_duty-events.sql            # DutyEvent, DutyEventAssignment, GURU_PIKET -> GURU transition
│   └── seed.ts                     # Idempotent seed (roles, permissions, default categories, demo school)
├── src/
│   ├── app/
│   │   ├── (auth)/login/           # Unified multi-role SSO login page
│   │   ├── (dashboard)/            # Authenticated shell (Sidebar + Topbar)
│   │   │   ├── page.tsx            # Role-aware Dashboard (Module 1)
│   │   │   ├── students/           # Module 2
│   │   │   ├── teachers/           # Module 3
│   │   │   ├── epoin/              # Module 4
│   │   │   ├── attendance/         # Module 5
│   │   │   ├── cbt/                # Module 6
│   │   │   ├── ejournal/           # Module 7
│   │   │   ├── erapor/             # Module 8
│   │   │   ├── esurat/             # Module 9
│   │   │   ├── buku-induk/         # Module 10
│   │   │   ├── notifications/      # Module 11
│   │   │   ├── users/              # Module 12
│   │   │   ├── settings/           # Module 13 (incl. duty-events/)
│   │   │   └── reports/            # Module 14
│   │   └── api/v1/                 # REST Route Handlers (see API.md)
│   ├── modules/                    # Domain-driven modular monolith boundaries
│   │   ├── auth/                   # session.service.ts, rbac.guard.ts, audit.service.ts
│   │   ├── students/               # student.service.ts, student.repo.ts
│   │   ├── teachers/
│   │   ├── epoin/                  # epoin.service.ts (score calc + SP escalation)
│   │   ├── attendance/
│   │   ├── cbt/                    # cbt.service.ts (timer, auto-grade, anti-cheat)
│   │   ├── ejournal/
│   │   ├── erapor/                 # erapor.service.ts (weighted calc + PDF)
│   │   ├── esurat/
│   │   ├── buku-induk/
│   │   ├── duty/                   # Dynamic DutyEvent & piket delegation
│   │   ├── notifications/
│   │   ├── users/
│   │   ├── settings/
│   │   └── reports/
│   ├── components/
│   │   ├── ui/                     # shadcn/ui base primitives
│   │   ├── layout/                 # AppShell, Sidebar, Topbar, ThemeSwitcher
│   │   ├── data-table/             # Reusable server-paginated DataTable
│   │   └── charts/                 # E-Poin gauge, Attendance bar/donut
│   └── lib/
│       ├── db.ts                   # Server-side supabaseAdmin (@supabase/supabase-js + SUPABASE_SERVICE_ROLE_KEY)
│       ├── validators/             # Zod schemas per module
│       ├── storage/                # StorageAdapter (LocalStorageAdapter dev/fallback; target Supabase Storage `educore-files` private bucket)
│       ├── api-response.ts         # Standard JSON envelope & error handler
│       └── env.ts                  # Validated environment variables
├── storage/                        # Local dev uploads & generated exports
└── tests/
    ├── unit/                       # Vitest domain logic (E-Poin, E-Rapor, CBT)
    ├── integration/                # API Route Handler + DB tests
    └── e2e/                        # Playwright critical user journeys
```

---

## 4. Module Boundaries & Dependency Rules
1. **Strict Layering inside each module**:
   `Route Handler (HTTP + Zod + RBAC)` → `Service (Business Logic + RPC/Transactions + Audit)` → `Repository (supabaseAdmin)`.
2. **No Cross-Module Direct DB Mutations**: Module A must never mutate Module B's tables directly; it calls Module B's exported service function (e.g., `epoin.service` calls `notifications.service.dispatch()` and `esurat.service` reads `SanctionCase` via `epoin.service`).
3. **Shared Kernel (`src/modules/auth/`, `src/lib/`)**: Only `auth`, `db`, `validators`, `storage`, and `api-response` are shared across all modules.

---

## 5. State Management & Data Flow
- **Server State**: TanStack Query (`useQuery`, `useMutation`) handles caching, background refetching, pagination, and optimistic UI updates against `/api/v1/*`.
- **Client UI State**: Zustand stores sidebar collapse state, active theme (`indigo`..`rose`), and color mode (`light` | `dark`), synced with `localStorage`.
- **URL State**: Search, filter, sort, and pagination parameters live in URL `searchParams` so views are shareable and bookmarkable.

---

## 6. Background Jobs & Webhooks
- **In-Process Async Queue + Cron Endpoint**:
  - `ExportJob` (CSV/XLSX/PDF bulk exports) runs asynchronously via a lightweight worker or background promise with status polling (`GET /api/v1/reports/jobs/:id`).
  - `POST /api/v1/internal/cron/cbt-auto-close` (secured by `CRON_SECRET`) auto-expires overdue `ExamAttempt` records every minute.
- **Outbound Webhooks**:
  - `Notification` dispatcher supports optional webhook delivery (e.g., WhatsApp/SMS gateway) with exponential backoff retry (max 3 attempts) and non-blocking execution.

---

## 7. Testing Strategy
- **Unit Tests (Vitest)**: 90%+ coverage on pure domain logic — E-Poin net score clamping & SP threshold transitions, E-Rapor weighted grade calculation, CBT objective auto-grading, and RBAC permission evaluator.
- **Integration Tests (Vitest + Test PostgreSQL / Supabase Local)**: Test `/api/v1/*` Route Handlers for auth, RBAC 403 enforcement, Zod 400 validation, and PostgreSQL transactions/RPCs.
- **E2E Tests (Playwright)**: Cover SSO Login, Student E-Poin & Attendance view, Wakil Kepala Sekolah / delegated `DutyEvent` piket point recording + SP trigger, and CBT exam submission.
