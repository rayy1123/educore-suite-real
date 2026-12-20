# EduCore Suite — The Agentic Operating System for Schools

**EduCore Suite** is a multi-role, auditable SaaS School Operations & EdTech Management Platform built with Next.js 15 App Router, TypeScript strict mode, Supabase PostgreSQL, LiveKit WebRTC SFU, and **EduCore AI** — an RBAC-governed, tool-calling, Human-in-the-Loop (HITL) agentic operations assistant.

Demonstrated with **100% synthetic academic data** (simulated vocational school profile: *SMK Negeri 64 Jakarta*), EduCore Suite reduces administrative overhead and operational leakage across vocational and secondary schools by unifying **15 integrated modules** under a single Sign-On (SSO) and audit architecture.

---

## Key Features

| # | Module (`ModuleCode`) | UI Route | Key Capabilities |
| :-: | :--- | :--- | :--- |
| 1 | **`EDUCORE_AI`** | `/ai` | **Agentic School Operations Assistant**: Gemini tool-calling & deterministic planner fallback, multi-step `AiTask` decomposition, real PostgreSQL query tools (`15` typed Zod tools), structured Recharts analytics + CSV export, SHA-256 **Human-in-the-Loop Approval Center**, prompt-injection guard, and immutable `AiAuditLog` |
| 2 | `DASHBOARD` | `/` | Role-scoped operational dashboards (`SISWA`, `GURU`, `STAF_TU`, `PEMBINA_ESKUL`, `WAKIL_KEPALA_SEKOLAH`, `ADMIN`) with weekly teacher schedule, class officers, and attendance drill-downs |
| 3 | `STUDENTS` | `/students`, `/classes` | Student & guardian CRUD, `ClassRoom`, `ClassEnrollment`, and Excel/CSV bulk user import |
| 4 | `TEACHERS` | `/teachers` | Teacher & staff directory, `TeachingAssignment`, `Wali Kelas`, and meeting/agenda governance |
| 5 | `EPOIN` | `/epoin` | `-100..+100` merit/violation ledger (`computeNetScoreAndTier`), SP1–SP3 escalation, `PointAppeal`, Rapor Poin PDF |
| 6 | `ATTENDANCE` | `/attendance` | `DAILY` & `SUBJECT` attendance, QR code check-in (`qrcode` + `jsqr`), **school-radius geofencing**, and **3-angle facial verification** (`vermuk`) |
| 7 | `CBT` | `/cbt`, `/cbt/proctoring` | Question bank, timed exams (`MULTIPLE_CHOICE`, `TRUE_FALSE`, `ESSAY`), telemetry, **EduCore Exam Proctoring** (6 × 6 proctor grid, heartbeat monitoring, and consent-based LiveKit SFU live screen sharing) |
| 8 | `EJOURNAL` | `/ejournal` | Daily teaching journals and supervisor verification workflow |
| 9 | `ERAPOR` | `/erapor` | Subject grade weighting & teacher grading input, report card finalization/publish lock, PDF export |
| 10 | `ESURAT` | `/esurat` | Incoming/outgoing official letters, reusable templates, automatic numbering, PDF export |
| 11 | `BUKU_INDUK` | `/buku-induk` | Longitudinal student archive snapshots (`StudentArchiveRecord`) & PDF generation |
| 12 | `NOTIFICATIONS` | `/notifications` | Role-targeted announcements, notification bell, and non-blocking webhook dispatch (`NOTIFICATION_WEBHOOK_URL`) |
| 13 | `USERS_ROLES` | `/users` | Account provisioning, password resets (revoking active sessions), 6×15 RBAC matrix editor |
| 14 | `SETTINGS` | `/settings` | School profile (`SchoolSetting`), `AcademicYear` / `Semester`, `DutyEvent` piket elevation, `AuditLog` |
| 15 | `REPORTS` | `/reports` | Async CSV/XLSX exports and administrative paper-recap dropzone |

---

## Tech Stack

| Layer | Technology & Version |
| :--- | :--- |
| **Framework** | Next.js `15.3.0` (App Router), React `19.0.0`, TypeScript `5.8.2` (strict mode, `noUncheckedIndexedAccess`) |
| **Styling & UI** | Tailwind CSS `4.1.3` (`@tailwindcss/postcss`), Glassmorphism design system, `5` accent themes + Light/Dark, `lucide-react` `0.487.0`, `recharts` `2.15.2` |
| **State & Data Fetching** | TanStack React Query `5.71.0`, Zustand `5.0.3` |
| **Backend & Validation** | Modular Monolith (`src/modules/<domain>/`) behind REST Route Handlers (`src/app/api/v1/**`), Zod `3.24.2`, unified response envelopes |
| **Database & Storage** | Supabase PostgreSQL (`@supabase/supabase-js` `2.49.4` + `pg` `8.14.1` via `withPgTransaction`), SQL migrations (`0001`–`0013` via `tsx supabase/migrate.ts`), Supabase Storage / local adapter |
| **AI & Real-time Media** | Google Gemini API (`gemini-3.5-flash-lite` via `GeminiProvider` + `DeterministicPlannerProvider` fallback), LiveKit SFU (`livekit-client` `2.26.3`, `livekit-server-sdk` `2.20.2`) |
| **Security & Auth** | Argon2id (`argon2` `0.43.0`), HS256 JWT (`jose` `6.0.10`) in `HttpOnly` cookie backed by `Session` table, 6-role × 15-module RBAC, `assertCsrf` Origin check, rate limiters, `AuditLog` & `AiAuditLog` |
| **Documents & Export** | `@react-pdf/renderer` `4.3.0`, `exceljs` `4.4.0`, `papaparse` `5.5.2`, `qrcode` `1.5.4`, `jsqr` `1.4.0` |
| **Testing** | Vitest `3.1.1` (unit & integration suite) + Playwright `1.51.1` (E2E & WCAG 2.1 AA contrast/keyboard suite) |

---

## System Prerequisites

- **Node.js** `20+` (LTS recommended) and **npm** `10+`
- **PostgreSQL 16** / **Supabase** project (with `DATABASE_URL` direct/pooler connection string + service role key)
- Optional for full LLM reasoning: **Google Gemini API Key** (`GEMINI_API_KEY`)
- Optional for Live Screen Sharing Proctoring: **LiveKit Cloud / SFU** credentials (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`)

---

## Environment Variables

Copy `.env.example` to `.env` before starting. **Never commit `.env` or `.env.local`.**

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `NODE_ENV` | No | `development` | `development` \| `test` \| `production` |
| `NEXT_PUBLIC_SUPABASE_URL` | **Yes** | — | Supabase project URL (`https://<ref>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **Yes** | — | Supabase public anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | **Yes** | — | Server-only Supabase service role key |
| `DATABASE_URL` | **Yes** | — | PostgreSQL connection string used by `pg` (`withPgTransaction`) and `db:migrate` |
| `AUTH_SECRET` | **Yes** | — | HS256 JWT signing secret (**minimum 32 characters**) |
| `CRON_SECRET` | **Yes** | — | Secret token for scheduled/cron endpoints (minimum 8 chars) |
| `NEXT_PUBLIC_APP_NAME` | No | `EduCore Suite` | Display name in metadata/UI |
| `STORAGE_DRIVER` | No | auto | `supabase` or `local` file storage adapter |
| `STORAGE_ROOT` | No | `./storage` | Local fallback directory for `LocalStorageAdapter` |
| `SUPABASE_STORAGE_BUCKET` | No | `educore-files` | Private Supabase Storage bucket name |
| `GEMINI_API_KEY` | No | *(empty)* | Server-side Gemini API key. When omitted/empty, EduCore AI automatically switches to `DeterministicPlannerProvider` (`deterministic-fallback`) with real PostgreSQL tool execution |
| `GEMINI_MODEL` | No | `gemini-3.5-flash-lite` | Gemini model ID used by `GeminiProvider` |
| `AI_RATE_LIMIT_PER_MIN` | No | `20` | Sliding-window per-user rate limit on `POST /api/v1/ai/sessions/[id]/messages` |
| `LIVEKIT_URL` | No | *(empty)* | LiveKit SFU WebSocket URL for Phase 3 live screen proctoring |
| `LIVEKIT_API_KEY` | No | *(empty)* | LiveKit server API key |
| `LIVEKIT_API_SECRET` | No | *(empty)* | LiveKit server API secret |
| `LIVEKIT_TOKEN_TTL_SECONDS` | No | `600` | Short-lived LiveKit participant JWT lifetime (seconds) |
| `NEXT_PUBLIC_CBT_HEARTBEAT_INTERVAL_MS` | No | `20000` | Student CBT telemetry heartbeat interval (ms) |
| `PROCTOR_HEARTBEAT_TIMEOUT_SECONDS` | No | `45` | Server threshold before marking a student proctoring session `DISCONNECTED` |
| `PROCTORING_RATE_LIMIT_PER_MIN` | No | `40` | Rate limit on proctoring control mutations |
| `CBT_HEARTBEAT_RATE_LIMIT_PER_MIN` | No | `12` | Rate limit on student CBT heartbeat requests |
| `NOTIFICATION_WEBHOOK_URL` | No | *(empty)* | Optional external webhook URL dispatched asynchronously after approved notifications |

---

## Getting Started

### 1. Clone & Install Dependencies
```bash
npm install
```

### 2. Configure Environment
```bash
cp .env.example .env
# Edit .env with your Supabase, AUTH_SECRET, CRON_SECRET, and optional GEMINI_API_KEY / LIVEKIT_* values
```

### 3. Run Database Migrations & Seed Synthetic Data
Migrations `0001_init.sql` through `0013_student_face_enrollment.sql` are executed transactionally and tracked in `_migrations`:
```bash
npm run db:migrate
npm run db:seed
```

### 4. Start Development Server
```bash
npm run dev
```
Open `http://localhost:3000/login` (or click any **Akun Demo Pengujian** preset on the login screen).

### 5. Run Verification Commands
```bash
npm run typecheck   # tsc --noEmit
npm run lint        # next lint
npm test            # vitest run
npm run build       # next build
npm run test:e2e    # playwright test
```

---

## Usage Example (Agentic AI + Human-in-the-Loop Flow)

1. Sign in as **Wakil Kepala Sekolah** (`197905122005011008`) or **Admin** (`admin`) and navigate to `/ai`.
2. Enter an operational instruction in Indonesian or English:
   > *"Analisis absensi siswa selama satu minggu terakhir, bandingkan tingkat kehadiran setiap kelas, identifikasi anomali data, lalu siapkan draf notifikasi untuk wali kelas."*
3. **Multi-Step Execution (`AiTask` + `AiToolLog`):**
   - `EduCore AI` decomposes the goal and executes real backend tools: `get_attendance_summary`, `compare_class_attendance`, `identify_attendance_anomalies`, `generate_class_comparison_report`, `draft_notification`, and `request_approval`.
   - The UI displays **Verified Database Facts**, computed KPIs, a Recharts class-comparison chart (with CSV export), and a **`PENDING` Human Approval Card**.
4. **Human-in-the-Loop Gate (`ApprovalCenter`):**
   - Zero notifications are dispatched until an authorized reviewer (`WAKIL_KEPALA_SEKOLAH` or `ADMIN`) opens **Pusat Persetujuan** and clicks **Setujui & Jalankan**.
   - `approveAndExecuteAction` validates the SHA-256 `payloadHash`, executes inside a PostgreSQL transaction, records immutable `AiAuditLog` entries, and dispatches in-app notifications (plus optional webhook).

---

## Demo Credentials (100% Synthetic Data)

All demo accounts share password **`EduCore2026!`** and are also selectable via 1-click presets directly on `/login`:

| Role (`RoleCode`) | Identifier (`NIS` / `NIP` / `Username`) | Synthetic Name | Scope in Demo |
| :--- | :--- | :--- | :--- |
| **`ADMIN`** | `admin` | System Administrator | Full access across all 15 modules, `AiApproval` execution, audit logs |
| **`WAKIL_KEPALA_SEKOLAH`** | `197905122005011008` | Drs. Wahyu Pratama, M.Pd. | Curriculum governance, Exam Proctoring setup, Human Approval reviewer |
| **`GURU`** | `198501012010011001` | Budi Santoso, S.Kom., M.T. | Homeroom `XI RPL 1`, subject grading, 6×6 Exam Proctoring monitor |
| **`STAF_TU`** | `198803152012012003` | Siti Aminah, S.E. | Student administration, `E-Surat`, and `Buku Induk` |
| **`PEMBINA_ESKUL`** | `199011052015031005` | Rizky Pratama, S.Pd. | Extracurricular discipline/merit (`E-Poin`) and activity journals |
| **`SISWA`** | `2026001` | Naufal Hidayat | Student dashboard, CBT + screen-share consent, face/QR attendance, RBAC guard test (`/ai` blocked `403`) |

---

## License & Acknowledgments

- **License:** Released under the [MIT License](./LICENSE).
- **Acknowledgments & Third-Party Libraries:**
  - Built with Next.js, React, Tailwind CSS, TanStack React Query, Zustand, Zod, `@supabase/supabase-js`, `pg`, Argon2, Jose, Recharts, `@react-pdf/renderer`, ExcelJS, PapaParse, LiveKit SDKs, `qrcode`, `jsqr`, Vitest, and Playwright.
  - AI capabilities powered optionally by Google Gemini API (`gemini-3.5-flash-lite`) with a deterministic local planner fallback.
  - Designed and documented for transparent human-AI collaboration in school operations (GDG on Campus IPB University Tech League 2026 readiness).
