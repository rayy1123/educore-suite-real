# Software Requirement Specification (SRS) — EduCore-Suite

## 1. Functional Requirements (FR) by Module

### 1.1 Authentication, Session & RBAC (`AUTH`)
- **FR-AUTH-01**: Layar masuk terpadu (`/login`) mewajibkan pemilihan role (`SISWA`, `GURU`, `STAF_TU`, `WAKIL_KEPALA_SEKOLAH`, `PEMBINA_ESKUL`, `ADMIN`), identifier (`NIS` untuk `SISWA`; `NIP`/`NUPTK`/`Username` untuk staf; `Username` untuk `ADMIN`), dan password. *(Catatan: `GURU_PIKET` telah dipensiunkan sebagai role statis pada migrasi `0003` & `0004`).*
- **FR-AUTH-02**: Kata sandi diverifikasi terhadap hash **Argon2id**. Kegagalan login dibatasi oleh rate limiter (`max 5` percobaan dalam jendela waktu konfigurasi).
- **FR-AUTH-03**: Login berhasil menyimpan record `Session` di PostgreSQL dan menerbitkan cookie JWT bertanda `HttpOnly`, `SameSite=Lax` (dan `Secure` di production) dengan sliding session refresh.
- **FR-AUTH-04**: Pengguna dapat mengganti mode Light/Dark dan tema aksen pada halaman login maupun `/profile`, tersimpan pada `localStorage` dan `User.themePreference`.
- **FR-AUTH-05 (Duty Event Delegation)**: Pengguna `GURU` hanya memperoleh izin sementara `EPOIN:APPROVE` dan `EJOURNAL:APPROVE` ketika terhubung pada `DutyEvent` berstatus `ACTIVE` dalam rentang `startsAt <= now < endsAt` (`requireActiveDutyAssignment` di `src/modules/auth/rbac.guard.ts`).

### 1.2 Module 1: Dashboard & Analytics (`DASHBOARD`)
- **FR-DASH-01**: Dashboard `SISWA` menampilkan saldo E-Poin (`-100..+100`), badge Guidance Tier (`TELADAN`, `NORMAL`, `SP_1`, `SP_2`, `SP_3`), Daily Discipline Tip, ringkasan absensi per semester (`HADIR`, `IZIN`, `SAKIT`, `ALPHA`), ringkasan prestasi vs pelanggaran, aktivitas terbaru, dan panduan reaktif (`StudentReactiveGuidance`).
- **FR-DASH-02**: Dashboard staf/pimpinan (`StaffDashboard`) menampilkan KPI sesuai role (total siswa aktif, kehadiran dengan drilldown per kelas terbanyak izin/sakit/alpha, antrean persetujuan E-Poin, status ujian CBT, agenda `DutyEvent`, serta shortcut laporan).

### 1.3 Module 2: Student & Class Management (`STUDENTS`)
- **FR-STU-01**: Mendukung CRUD `Student` (`nis`, `nisn`, `fullName`, `gender`, `birthPlace`, `birthDate`, `address`, `phone`, `status`, `entryYear`) dan minimal 1 data wali (`Guardian`).
- **FR-STU-02**: Mendukung impor massal siswa CSV/XLSX (`/api/v1/students/import`) dengan validasi baris dan pratinjau sebelum simpan.
- **FR-STU-03**: Mendukung CRUD rombongan belajar (`ClassRoom`, `/classes`), penetapan `homeroomTeacherId`, serta pengelolaan anggota kelas (`ClassEnrollment`) per `AcademicYear`.
- **FR-STU-04**: Mendukung unduhan PDF Biodata & Profil Siswa (`GET /api/v1/students/:id/pdf`), Rekap Daftar Siswa (`GET /api/v1/students/pdf`), dan Daftar Anggota Kelas (`GET /api/v1/classes/:id/pdf`) dengan penegakan isolasi siswa/kelas di backend.

### 1.4 Module 3: Teacher & Staff Management (`TEACHERS`)
- **FR-TCH-01**: Mendukung CRUD `TeacherStaff` (`nip`, `nuptk`, `fullName`, `staffType`, `phone`, `email`, `isActive`) dengan isolasi profil `GURU` pada `getTeacherById` / `listTeachers`.
- **FR-TCH-02**: Mendukung penugasan wali kelas (`ClassRoom.homeroomTeacherId`), penugasan mengajar (`TeachingAssignment`), dan unduhan PDF Rekap Pendidik (`GET /api/v1/teachers/pdf`).

### 1.5 Module 4: E-Poin — Discipline & Achievement (`EPOIN`)
- **FR-EPN-01**: Katalog `PointCategory` (`ACHIEVEMENT` | `VIOLATION`, `code`, `name`, `points`, `severityLevel`, `isActive`).
- **FR-EPN-02**: **Formula Kanonis (`computeNetScoreAndTier` pada `src/modules/dashboard/dashboard.service.ts`)**:
  $$\text{netScore} = \text{clamp}\left(\sum \text{Achievement}_{\text{APPROVED}} - \sum \text{Violation}_{\text{APPROVED}}, -100, +100\right)$$
- **FR-EPN-03**: **Aturan Tier Pembinaan & Eskalasi SP** (dipakai seragam oleh Dashboard, E-Poin, PDF Profil, Buku Induk, dan EduCore AI):
  - `netScore >= 50` → `TELADAN`
  - `-19 <= netScore <= 49` → `NORMAL`
  - `-39 <= netScore <= -20` → `SP_1`
  - `-69 <= netScore <= -40` → `SP_2`
  - `-100 <= netScore <= -70` → `SP_3`
- **FR-EPN-04**: Catatan poin oleh `GURU` atau `PEMBINA_ESKUL` berstatus awal `PENDING`; oleh `WAKIL_KEPALA_SEKOLAH` atau `ADMIN` langsung berstatus `APPROVED` (`getInitialApprovalStatus`).
- **FR-EPN-05**: Apabila status tier memburuk ke `SP_1`–`SP_3`, server otomatis membentuk/memperbarui `SanctionCase` dan mengirim notifikasi. Siswa dapat mengajukan **Banding E-Poin (`PointAppeal`)** atas catatan pelanggaran untuk ditinjau pihak berwenang (`WAKIL_KEPALA_SEKOLAH`, `ADMIN`, atau `GURU` bertugas `DutyEvent` aktif).
- **FR-EPN-06**: Mendukung Leaderboard prestasi dan ekspor Rapor Poin PDF (`GET /api/v1/epoin/students/:studentId/pdf`).

### 1.6 Module 5: Digital Attendance, QR & Vermuk (`ATTENDANCE`)
- **FR-ATT-01**: Mendukung sesi `DAILY` (Senin–Jumat; akhir pekan Sabtu/Minggu dinonaktifkan otomatis) dan `SUBJECT` dengan status `HADIR`, `IZIN`, `SAKIT`, `ALPHA`.
- **FR-ATT-02**: Mendukung input absensi massal kelas dalam transaksi database (`submitBulkSession`), pembuatan & pemindaian **QR Absensi Per Kelas** (`/api/v1/attendance/qr`, `/api/v1/attendance/qr/scan`), serta **Training Wajah 3 Pose (`FRONT`, `LEFT`, `RIGHT`) + Pop-up Verifikasi Muka Live (Vermuk)** dengan deteksi kesesuaian posisi oval merah/hijau (`evaluateLiveFaceSync`), liveness anti-joki, dan geofence radius area sekolah (`SchoolSetting.attendanceRadiusMeters`).
- **FR-ATT-03 (Self Check-in Window & Routing)**: Absensi harian mandiri (`POST /api/v1/attendance/self-checkin`) dibuka pukul `06:30 WIB` dan ditutup 1 jam setelahnya (`07:30 WIB`) via `evaluateSelfCheckinWindow` (dapat dikonfigurasi di `/settings`). Setiap absen mandiri yang sah langsung mengirim notifikasi dan masuk ke antrean `GET /api/v1/attendance/self-checkin` untuk **Guru Piket Aktif** dan **Wali Kelas**.
- **FR-ATT-04**: Mendukung alur surat keterangan izin/sakit/dispensasi (`/api/v1/attendance/permits`), keterlambatan piket (`/api/v1/attendance/piket-late`), serta analitik & ekspor PDF (`/api/v1/attendance/pdf`) sesuai batasan role.

### 1.7 Module 6: Computer Based Test (`CBT`) & Penugasan Siswa (`/tasks`)
- **FR-CBT-01**: Bank soal mendukung `MULTIPLE_CHOICE`, `TRUE_FALSE`, dan `ESSAY`.
- **FR-CBT-02**: Siklus `Exam`: `DRAFT` → `PUBLISHED` → `ONGOING` → `CLOSED` → `ARCHIVED`; siklus `ExamAttempt`: `IN_PROGRESS` → `SUBMITTED` → `GRADED` (atau `EXPIRED` via cron `autoCloseExpiredAttempts`).
- **FR-CBT-03**: Mencatat `tabSwitchCount` dan `fullscreenExitCount` sebagai telemetri anti-cheat, penilaian esai manual, dan ekspor PDF Berita Acara & Hasil Nilai Ujian (`GET /api/v1/cbt/exams/:id/pdf`, dibatasi hanya untuk staf berwenang — `SISWA` ditolak `403`).
- **FR-CBT-04 (EduCore Exam Proctoring Phase 1–3)**: `WAKIL_KEPALA_SEKOLAH` dan `ADMIN` mengelola `ExamEvent`, `ExamRoom`, penempatan siswa (`ExamRoomStudent`) dengan auto-alokasi & trigger proteksi kapasitas PostgreSQL (`0008_exam_proctoring_capacity_guard.sql`), serta penugasan pengawas anti-bentrok (`ExamRoomProctor`) dan unduhan PDF jadwal ruang. `GURU` yang ditugaskan mengakses grid 6 × 6 (`/cbt/proctoring/rooms/:roomId`, maks 36 siswa per halaman) dengan filter status (`ALL`, `NOT_STARTED`, `IN_PROGRESS`, `DISCONNECTED`, `OFFLINE`, `NOT_SHARING`, `SUBMITTED`, `FLAGGED`, `EXPIRED`), heartbeat idempoten (`/attempts/:attemptId/heartbeat`), catatan pengawas, dan flag verifikasi manual. Berbagi layar siswa (`/cbt/exams/:id/take`) bersifat sukarela dan transparan via `navigator.mediaDevices.getDisplayMedia()` + LiveKit SFU token berumur pendek (`/media-token`) tanpa perekaman otomatis, tanpa remote control, serta jatuh ke mode status-only / `UNSUPPORTED` jika `LIVEKIT_*` belum dikonfigurasi atau perangkat (seperti iOS browser) tidak mendukung.
- **FR-CBT-05 (Student Tasks Workflow `/tasks`)**: Seluruh guru berwenang membuat tugas dengan lampiran materi (PDF, Excel, file, link) dan tenggat waktu (`POST /api/v1/tasks`); siswa mengumpulkan hasil kerja berupa foto/PDF/link/catatan (`POST /api/v1/tasks/:id/submit`) dan dapat membatalkan pengiriman sebelum dinilai (`DELETE /api/v1/tasks/:id/submit`); guru dapat menilai (`GRADED`) atau menolak untuk revisi siswa (`REJECTED`) melalui `POST /api/v1/tasks/:id/submissions/:submissionId/grade`.

### 1.8 Module 7: E-Journal (`EJOURNAL`)
- **FR-EJN-01**: Guru mencatat `TeachingJournal` per `TeachingAssignment` dan tanggal (`topic`, `learningMethod`, `notes`, `absentCount`).
- **FR-EJN-02**: Supervisor (`WAKIL_KEPALA_SEKOLAH`, `ADMIN`, atau `GURU` dalam `DutyEvent` aktif) dapat memverifikasi `VERIFIED` / `REVISION_NEEDED`, serta mengekspor rekap PDF (`GET /api/v1/ejournal/pdf`).

### 1.9 Module 8: E-Rapor (`ERAPOR`)
- **FR-ERP-01**: Konfigurasi bobot `GradeComponent` per mata pelajaran & semester (total bobot = `100%`), input/sinkronisasi nilai CBT ke `StudentGrade`, generasi `ReportCard` (`DRAFT` → `FINALIZED` → `PUBLISHED`), dan unduhan PDF (`GET /api/v1/erapor/cards/:id/pdf`).

### 1.10 Module 9: Digital Correspondence — E-Surat (`ESURAT`)
- **FR-ESR-01**: Surat `INCOMING` dan `OUTGOING` dengan nomor surat otomatis, dukungan `LetterTemplate` berbasis placeholder, tautan ke `SanctionCase`, dan unduhan PDF (`GET /api/v1/esurat/letters/:id/pdf`).

### 1.11 Module 10: Student Master Database — Buku Induk (`BUKU_INDUK`)
- **FR-BKI-01**: Snapshot arsip longitudinal (`StudentArchiveRecord`) memuat biodata, riwayat kelas, riwayat E-Rapor, serta ringkasan E-Poin akhir memakai `computeNetScoreAndTier`.
- **FR-BKI-02**: Pencarian terfilter (dibatasi `assertStudentAccess` untuk `SISWA`) dan ekspor Buku Induk PDF (`GET /api/v1/buku-induk/:studentId/pdf`).

### 1.12 Module 11: EduCore AI & Approval Center (`EDUCORE_AI`)
*(Menggantikan E-Voting yang telah dihapus dari aplikasi).*
- **FR-AI-01**: Workspace AI (`/ai`) terhubung ke orchestrator backend (`/api/v1/ai/sessions`, `/messages`, `/approvals`, `/audit`) memakai `GeminiProvider` (ketika `GEMINI_API_KEY` aktif) dan fallback otomatis `DeterministicPlannerProvider`.
- **FR-AI-02**: Seluruh akses data dilakukan melalui tool backend tervalidasi Zod tanpa SQL bebas; data sensitif PII siswa diminimalkan dan `SISWA` diblokir (`403 FORBIDDEN`).
- **FR-AI-03**: Tindakan yang mengubah data atau mengirim notifikasi wajib dibuat sebagai draf dan menunggu persetujuan manusia (*human-in-the-loop*) di `AiApproval` Center dengan verifikasi hash SHA-256 payload, idempotensi, dan `AiAuditLog`.

### 1.13 Module 12–15: Notifications, Users/Roles, Settings, & Reports
- **FR-NTF-01 (`NOTIFICATIONS`)**: Pengumuman tertarget role/kelas & notifikasi status dibaca per pengguna.
- **FR-USR-01 (`USERS_ROLES`)**: Manajemen user, penonaktifan akun, reset password (mencabut seluruh sesi aktif), dan konfigurasi `RolePermission`.
- **FR-SET-01 (`SETTINGS`)**: Pengaturan `SchoolSetting`, aktivasi `AcademicYear`/`Semester`, manajemen `DutyEvent` (`/settings/duty-events`), dan viewer `AuditLog`.
- **FR-RPT-01 (`REPORTS`)**: Ekspor CSV/XLSX/PDF via `ExportJob` dan *drop-import* rekap file kertas (`/api/v1/reports/recap-import`).

---

## 2. Non-Functional Requirements (NFR)
- **NFR-ARCH-01 (Database & Pool)**: Koneksi database menggunakan Supabase PostgreSQL client (`@supabase/supabase-js`) dan `pg` (`withPgTransaction`) dengan skema SQL migrations di `supabase/migrations/`. Pool serverless (`resolvePgConnectionOptions`) otomatis menormalisasi Supabase Session Pooler `:5432` ke **Transaction Pooler (`:6543` / PgBouncer)** dengan batas koneksi `max=4` per instance di production (`PG_POOL_MAX`), dan deployment fungsi Vercel ditempatkan di region `syd1` (`vercel.json`) sejajar dengan database `ap-southeast-2`.
- **NFR-SEC-01**: Seluruh endpoint mutasi terautentikasi menerapkan `assertCsrf`, validasi Zod, backend RBAC (`requirePermission`), sliding-window rate limiting (`enforceRateLimit` pada login, CBT answer/heartbeat/telemetry/submit, Proctoring, AI messages & approvals, self-checkin, QR scan, izin kehadiran, face-profile, file upload, bulk import Excel/CSV, tugas, E-Poin, agenda, server probe, dan ekspor PDF/Laporan), isolasi data siswa/kelas/guru, pencatatan `AuditLog` / `AiAuditLog`, serta security headers HTTP (`Strict-Transport-Security`, `Permissions-Policy`, `Content-Security-Policy` dengan `object-src 'none'` & `frame-ancestors 'none'`, `X-Frame-Options: DENY`).
- **NFR-PERF-01**: Metadata sekolah dan ujian berfrekuensi baca tinggi (`SchoolSetting`, `RolePermission` via `getRolePermissionsByRoleCached` pada `getCurrentSessionUser`, `Semester`/`AcademicYear` aktif, `Announcement` aktif, katalog `PointCategory`, dan set soal `ExamQuestion` per `examId`) memakai in-process single-flight TTL cache terinvalidasi otomatis pada setiap mutasi terkait, *single-flight* `Session` lookup pada `requireAuth` (0 ms staleness), paralelisasi `Promise.all` pada `getDashboardSummary` serta `saveAttemptAnswer` + `ProctorParticipantState`, eliminasi kueri ganda `ExamRoomStudent` pada `listExams`, penghindaran kueri ganda `unreadOnly` di `listMyNotifications`, *jitter* pada *heartbeat* CBT (`/cbt/exams/[id]/take`), dan *dynamic code-splitting* (`next/dynamic` & lazy `import("livekit-client")` / `import("jsqr")`) sehingga seluruh rute UI berada pada rentang `121–177 kB` First Load JS.
- **NFR-TEST-01**: Perubahan wajib lolos `npx tsc --noEmit`, `npm run lint`, unit & integration test suite (`vitest`), dan `npm run build` (`next build`).
- **NFR-UX-01**: Mendukung tampilan responsif *"Glass Bento"* desktop/tablet/mobile dengan tema terang/gelap dan 5 warna aksen, panduan fokus spotlight auto-scroll (`DashboardOnboardingGuide`) sesuai role yang otomatis terjeda saat modal dialog aktif, serta `scroll-padding-top: 92px` terhadap Topbar sticky. Uji beban skala besar (`scripts/load-test-cbt.mjs` maupun skenario target penuh) dan uji LiveKit SFU live server aktual dijalankan pada lingkungan uji terisolasi sebelum sertifikasi produksi skala penuh.
