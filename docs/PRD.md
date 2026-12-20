# Product Requirement Document (PRD) — EduCore Suite

## 1. Product Vision & Identity
**EduCore Suite** is an original, modern, modular **School Management Suite** designed for secondary and vocational schools (SMA/SMK/MA). It unifies student discipline & achievement tracking (E-Poin), digital attendance, computer-based testing (CBT), teaching journals, report cards (E-Rapor), digital correspondence (E-Surat), and longitudinal student archives (Buku Induk) under a single **Single Sign-On (SSO)** workspace.

- **Product Name**: EduCore Suite
- **Tagline**: *Integrated School Operations, Discipline & Learning Platform*
- **Target Market**: Indonesian high schools & vocational schools (SMA/SMK/MA) seeking a unified, audit-ready, role-scoped digital campus platform.
- **Core Value Proposition**: Eliminates fragmented spreadsheets and disconnected apps by connecting daily student behavior, attendance, assessments, and administrative records in real time.

---

## 2. User Personas & Canonical Roles

| Role Code | Display Name | Primary Identifier (SSO) | Primary Goals |
| :--- | :--- | :--- | :--- |
| `SISWA` | Siswa (Student) | `NIS` | Track E-Poin balance (`-100..+100`), SP status, semester attendance, take CBT exams, and view E-Rapor. |
| `GURU` | Guru (Teacher) | `NIP` / `NUPTK` / `Username` | Record class/subject attendance, submit E-Journal entries, manage CBT exams, input grades, submit E-Poin nominations. |
| `STAF_TU` | Staf TU/TAS (Admin Staff) | `NIP` / `Username` | Manage student/teacher master data, Buku Induk, E-Surat incoming/outgoing letters, print E-Rapor & transcripts. |
| `WAKIL_KEPALA_SEKOLAH` | Wakil Kepala Sekolah | `NIP` / `Username` | Manage `DutyEvent` piket schedules & teacher assignments; oversee attendance, E-Poin approvals, journal verification, and guidance workflows. |
| `PEMBINA_ESKUL` | Pembina Eskul / Sekretaris | `NIP` / `Username` | Record extracurricular achievements, submit club journals, and post announcements. |
| `ADMIN` | Admin (System Admin) | `Username` | Full system configuration, academic year/semester setup, RBAC user/role management, audit logs, backups, cross-module reports. |

---

## 3. Product Scope & Acceptance Criteria (14 Modules)

### Module 1: Dashboard & Analytics (`DASHBOARD`)
- **Scope**: Role-tailored landing dashboard with KPI cards, E-Poin gauge (`-100` to `+100`), semester attendance breakdown, recent activity feed, and daily discipline tips.
- **Acceptance Criteria**:
  - `SISWA` sees personal E-Poin balance, guidance tier (*Jenjang Pembinaan*), Semester 1/2 attendance toggle, and upcoming CBT exams.
  - `GURU` / `WAKIL_KEPALA_SEKOLAH` / `ADMIN` see school-wide or class-scoped metrics, pending E-Poin approvals, and daily attendance summary.

### Module 2: Student Management (`STUDENTS`)
- **Scope**: Student CRUD, class/major assignment, parent/guardian contacts, bulk CSV/XLSX import, status lifecycle (`ACTIVE`, `GRADUATED`, `TRANSFERRED`, `SUSPENDED`).
- **Acceptance Criteria**:
  - Unique `NIS` and `NISN` validation; automatic `User` account provisioning option with `SISWA` role.
  - Class promotion/transfer tool between academic years.

### Module 3: Teacher & Staff Management (`TEACHERS`)
- **Scope**: Teacher/staff profiles (`NIP`, `NUPTK`, role type), homeroom (*Wali Kelas*) assignment, subject teaching assignments.
- **Acceptance Criteria**:
  - Prevents duplicate `NIP` or `email`; supports assigning a teacher to multiple subjects/classes per semester.

### Module 4: E-Poin — Discipline & Achievement (`EPOIN`)
- **Scope**: Violation & achievement catalogs with point weights, `-100` to `+100` net ledger, approval queue (`WAKIL_KEPALA_SEKOLAH`, `ADMIN`, or `GURU` with an active `DutyEventAssignment`), automatic SP escalation (`SP 1`, `SP 2`, `SP 3`), guidance tiers, student leaderboard, appeals, and *Rapor Poin Ringkas* PDF export.
- **Acceptance Criteria**:
  - Net score is deterministically computed from approved records and clamped to `[-100, +100]`.
  - Crossing SP thresholds automatically flags a `SanctionCase` and notifies Wali Kelas, Wakil Kepala Sekolah, and Student.
  - Printable *Rapor Poin Ringkas* PDF summary available per student via `GET /epoin/students/:studentId/pdf`.

### Module 5: Digital Attendance (`ATTENDANCE`)
- **Scope**: Daily homeroom/duty-event (piket) attendance and per-subject session attendance (`HADIR`, `IZIN`, `SAKIT`, `ALPHA`), QR attendance check-in, semester analytics, and daily absence log.
- **Acceptance Criteria**:
  - Teachers can mark an entire class in bulk in `< 30 seconds`.
  - Semester toggle accurately aggregates `HADIR`, `IZIN`, `SAKIT`, `ALPHA` counts and percentages.

### Module 6: Computer Based Test (`CBT`)
- **Scope**: Question bank (MCQ, True/False, Essay), timed exam sessions, question/option randomization, auto-grading for objective questions, session lock/anti-cheat logging, and score release.
- **Acceptance Criteria**:
  - Server-enforced exam timer; answers auto-saved per question/interval.
  - Objective questions auto-graded immediately upon submission; Essay questions queued for teacher grading.

### Module 7: E-Journal (`EJOURNAL`)
- **Scope**: Teacher daily lesson logs (date, class, subject, topic, teaching method, absent students summary, notes) and supervisor/admin verification.
- **Acceptance Criteria**:
  - Linked to `TeachingAssignment` and optionally `AttendanceSession`.
  - Principal/Admin can filter unverified journals by week/teacher.

### Module 8: E-Rapor (`ERAPOR`)
- **Scope**: Weighted grade aggregation (Assignments, CBT/Midterm, Final Exam, Attendance/Attitude), Wali Kelas narrative notes, and official PDF report card generation.
- **Acceptance Criteria**:
  - Configurable grade weights per subject/academic year.
  - Locked/published report cards become immutable snapshots viewable by `SISWA` and printable as PDF.

### Module 9: Digital Correspondence — E-Surat (`ESURAT`)
- **Scope**: Incoming & outgoing letter registry, reusable letter templates (SP 1/2/3 letters, permission letters, active student certificates), auto-numbering, and PDF export.
- **Acceptance Criteria**:
  - Sequential reference number generation per letter category/year.
  - One-click generation of SP letter from an active `SanctionCase`.

### Module 10: Student Master Database — Buku Induk (`BUKU_INDUK`)
- **Scope**: Permanent longitudinal record per student combining identity, enrollment history, annual grade summaries, E-Poin summary, and graduation/alumni status.
- **Acceptance Criteria**:
  - Read-only historical snapshots preserved even after student graduation or transfer.

### Module 11: Notification Center (`NOTIFICATIONS`)
- **Scope**: In-app notification bell, school/role-targeted announcements, and optional webhook hooks (e.g., WhatsApp gateway) for critical alerts (SP escalation, CBT schedule).
- **Acceptance Criteria**:
  - Unread badge updates; mark-as-read single or bulk; role-scoped announcements.

### Module 12: User & Role Management (`USERS_ROLES`)
- **Scope**: Account provisioning, role assignment, granular permission matrix overrides, password reset, and account suspension.
- **Acceptance Criteria**:
  - Only `ADMIN` can modify role permissions or elevate privileges; all changes written to `AuditLog`.

### Module 13: System Settings (`SETTINGS`)
- **Scope**: School profile (name, NPSN, address, logo), active `AcademicYear` & `Semester`, dynamic `DutyEvent` / `DutyEventAssignment` scheduling (temporary piket delegation for `GURU`), E-Poin threshold/reset policy, default theme, and `AuditLog` viewer.
- **Acceptance Criteria**:
  - Switching active semester updates default filters across Dashboard, Attendance, E-Journal, and E-Rapor.
  - `WAKIL_KEPALA_SEKOLAH` and `ADMIN` can schedule `DutyEvent` windows and assign `GURU` teachers; delegated piket privileges automatically expire outside `[startsAt, endsAt)` or when status is not `ACTIVE`.

### Module 14: Reports & Export (`REPORTS`)
- **Scope**: Cross-module export center (CSV, XLSX, PDF) for E-Poin, Attendance, CBT results, E-Rapor ledger, and Buku Induk with role-scoped data filtering.
- **Acceptance Criteria**:
  - Asynchronous `ExportJob` tracking for large datasets; role-based row filtering enforced server-side.
