# User Flows — EduCore-Suite

## 1. Unified Multi-Role SSO Login
1. Pengguna membuka `/login`.
2. Pengguna dapat mengubah mode Light/Dark atau Accent Theme (`indigo`, `emerald`, `sky`, `amber`, `rose`).
3. Pengguna memilih role (`SISWA`, `GURU`, `STAF_TU`, `WAKIL_KEPALA_SEKOLAH`, `PEMBINA_ESKUL`, atau `ADMIN`). *(Role lama `GURU_PIKET` telah dipensiunkan).*
4. Label identifier menyesuaikan secara dinamis (`NIS` untuk `SISWA`, `NIP / NUPTK / Username` untuk staf, `Username` untuk `ADMIN`).
5. Pengguna memasukkan identifier & password lalu menekan **Masuk**.
6. `POST /api/v1/auth/login` memeriksa rate limit, memverifikasi `roleCode` + hash Argon2id, membuat record `Session`, menyetel cookie JWT `HttpOnly`, dan mengarahkan ke `/` (Dashboard sesuai role).
   - *Jalur error*: Kredensial salah mengembalikan `401` dengan pesan generik tanpa membocorkan status akun.

---

## 2. Student Dashboard, Reactive Guidance, & Self-Service (`SISWA`)
1. Siswa masuk ke `/` (`DASHBOARD`).
2. `GET /api/v1/dashboard/summary` memuat saldo E-Poin (`-100..+100` dari `computeNetScoreAndTier`), badge Guidance Tier (`TELADAN`..`SP_3`), Daily Discipline Tip, ringkasan absensi Semester 1/2 (`HADIR`, `IZIN`, `SAKIT`, `ALPHA`), serta komponen `StudentReactiveGuidance` yang memandu siswa menuju menu aksi yang tepat.
3. Siswa dapat memilih tab kategori/aktivitas poin di `/epoin`, mengajukan **Banding E-Poin** apabila menilai catatan pelanggaran tidak relevan, serta mengunduh Rapor Poin PDF (`GET /api/v1/epoin/students/:studentId/pdf`).
4. Di `/attendance`, siswa dapat melakukan check-in **Absen QR Kelas** melalui kamera (`jsqr`) atau input token QR dari guru, lalu melihat riwayat absensinya.

---

## 3. Recording E-Poin, Appeals, QR Attendance & Duty Events (`GURU`, `WAKIL_KEPALA_SEKOLAH`, `ADMIN`)

### 3A. Pencatatan E-Poin, Banding & Eskalasi SP
1. `GURU`, `PEMBINA_ESKUL`, `WAKIL_KEPALA_SEKOLAH`, atau `ADMIN` membuka `/epoin` → **+ Catat Poin**.
2. `POST /api/v1/epoin/records`:
   - Jika aktor `GURU` atau `PEMBINA_ESKUL`: record tersimpan `PENDING` dan menunggu persetujuan.
   - Jika aktor `WAKIL_KEPALA_SEKOLAH` atau `ADMIN`: record langsung berstatus `APPROVED`.
   - `GURU` yang sedang terjadwal di `DutyEvent` aktif dapat menyetujui/menolak record `PENDING` maupun `PointAppeal` melalui `/api/v1/epoin/records/:id/approve` dan `/api/v1/epoin/appeals/:id/review`.
3. Pada status `APPROVED`, server menghitung ulang `netScore` & `guidanceTier` memakai `computeNetScoreAndTier`. Jika tier memburuk ke `SP_1` (`<= -20`), `SP_2` (`<= -40`), atau `SP_3` (`<= -70`), server membuat/memperbarui `SanctionCase` dan mengirim notifikasi ke `SISWA`, `Wali Kelas`, dan pimpinan terkait.

### 3B. Absensi Massal & QR Kelas
1. Guru / `WAKIL_KEPALA_SEKOLAH` / `ADMIN` membuka `/attendance`, memilih `Scope` (`DAILY` khusus Senin–Jumat atau `SUBJECT`), `ClassRoom`, dan tanggal, lalu mengisi atau menyimpan sesi secara atomik (`POST /api/v1/attendance/sessions`).
2. Untuk absensi mandiri berbasis QR, guru/staf membuat token QR sesi kelas (`POST /api/v1/attendance/qr`), yang kemudian dipindai siswa lewat `/attendance` (`POST /api/v1/attendance/qr/scan`).
3. Rekap absensi dapat diunduh sebagai PDF melalui `GET /api/v1/attendance/pdf` (otomatis ter-scope per hak akses kelas/siswa).

### 3C. Absen Harian Mandiri Vermuk (`06:30–07:30 WIB`), Pop-up Verifikasi & Routing Piket/Walas
1. Pada kunjungan pertama ke `/attendance` atau `/profile`, siswa melakukan **Training Wajah 3 Pose** (`FRONT`, `LEFT`, `RIGHT`) pada `FaceEnrollmentWizard`. Indikator oval berubah **Merah** (`"Tolong posisikan muka Anda..."`) saat wajah belum sinkron, dan **Hijau** (`"Posisi muka sesuai — Siap dipotret!"`) saat pas.
2. Begitu 3 pose tersimpan, sistem langsung mengalihkan siswa ke **Pop-up Verifikasi Muka (`VermukVerificationModal`)** untuk memotret verifikasi liveness anti-joki.
3. Pada hari Senin–Jumat pukul `06:30–07:30 WIB` dan GPS berada di dalam radius sekolah, siswa menekan **Absen Hadir Mandiri Sekarang** (`POST /api/v1/attendance/self-checkin`).
4. Data check-in langsung masuk lebih dulu ke **Guru Piket Aktif** & **Wali Kelas** (notifikasi + antrean `GET /api/v1/attendance/self-checkin`). Jika melewati jam batas, sistem mengarahkan siswa melapor ke Guru Piket / mengajukan keterangan pada tab **Surat Izin & Edu-Info**.

---

## 4. CBT Exam Taking & Result Export (`SISWA` & `GURU`)
1. `GURU` / `ADMIN` membuat `QuestionBank`, menambahkan soal (`MULTIPLE_CHOICE`, `TRUE_FALSE`, `ESSAY`), menjadwalkan `Exam`, dan memublikasikannya (`PUBLISHED`).
2. `SISWA` membuka `/cbt`, klik **Mulai Ujian** → `POST /api/v1/cbt/exams/:id/start` membuat `ExamAttempt` (`IN_PROGRESS`) dengan `expiresAt` terikat di server.
3. Jawaban siswa disimpan otomatis (`PUT /api/v1/cbt/attempts/:attemptId/answer`) disertai telemetri tab/fullscreen (`POST /api/v1/cbt/attempts/:attemptId/telemetry`).
4. Setelah submit (`POST /api/v1/cbt/attempts/:attemptId/submit`) dan penilaian esai jika ada (`PATCH /api/v1/cbt/attempts/:attemptId/grade`), `GURU` / `ADMIN` dapat mengunduh rekap nilai & berita acara ujian dalam format PDF (`GET /api/v1/cbt/exams/:id/pdf`).

### 4A. EduCore Exam Proctoring (`WAKIL_KEPALA_SEKOLAH`, `GURU`, & `SISWA`)
1. **Perencanaan Event & Ruang (Phase 1)**: `WAKIL_KEPALA_SEKOLAH` atau `ADMIN` membuka `/cbt/proctoring`, membuat `ExamEvent` & mengaitkan `Exam`, menambahkan `ExamRoom`, menjalankan auto-alokasi siswa (`POST /api/v1/cbt/proctoring/events/:eventId/auto-allocate`), menetapkan guru pengawas tanpa jadwal bentrok, lalu mengunduh PDF jadwal ruang (`GET /api/v1/cbt/proctoring/events/:eventId/schedule/pdf`).
2. **Pengawasan Grid 6 × 6 & Telemetri (Phase 2)**: Saat ujian berlangsung, `SISWA` mengirim heartbeat berkala (`POST /api/v1/cbt/attempts/:attemptId/heartbeat`). `GURU` yang terdaftar di `ExamRoomProctor` membuka `/cbt/proctoring/rooms/:roomId` untuk memantau hingga 36 siswa per halaman, memfilter peserta (`Offline`, `Tidak Berbagi Layar`, `Perlu Diperiksa`, dll.), membuka detail peserta, mencatat observasi, atau menandai peserta (`POST .../flag`).
3. **Berbagi Layar Transparan & Adaptive Stream (Phase 3)**: Pada `/cbt/exams/:id/take`, `SISWA` mengeklik **Mulai Berbagi Layar**, menyetujui dialog browser (`getDisplayMedia`), memperoleh token LiveKit publish-only (`POST .../media-token`), dan melihat banner permanen bahwa layar sedang dibagikan. Pengawas yang ditugaskan menerima token subscribe-only dan melihat preview resolusi rendah pada grid 6 × 6 atau resolusi lebih tinggi saat membuka **Mode Fokus** satu peserta (atau fallback status-only jika env LiveKit belum aktif / perangkat `UNSUPPORTED`).

---

## 5. E-Rapor, E-Surat, Buku Induk & Ekspor PDF Terpadu
1. **E-Rapor**: `GURU` mengatur bobot `GradeComponent` (`100%`) dan menyinkronkan nilai ke `StudentGrade`; Wali Kelas / `ADMIN` membuat `ReportCard` (`POST /api/v1/erapor/generate`), memublikasikan (`PATCH /api/v1/erapor/cards/:id/publish`), lalu `SISWA` / staf mengunduh PDF via `GET /api/v1/erapor/cards/:id/pdf`.
2. **E-Surat**: `STAF_TU`, `WAKIL_KEPALA_SEKOLAH`, atau `ADMIN` memilih `LetterTemplate` (termasuk surat SP terhubung ke `SanctionCase`), menerbitkan nomor surat berurutan (`POST /api/v1/esurat/letters`), dan mengunduh PDF (`GET /api/v1/esurat/letters/:id/pdf`).
3. **Buku Induk & Data Master**: Staf/Guru berwenang dapat mengunduh Profil Siswa PDF (`/api/v1/students/:id/pdf`), Rekap Siswa PDF (`/api/v1/students/pdf`), Rekap Guru PDF (`/api/v1/teachers/pdf`), Anggota Kelas PDF (`/api/v1/classes/:id/pdf`), Rekap E-Jurnal PDF (`/api/v1/ejournal/pdf`), dan Snapshot Buku Induk PDF (`/api/v1/buku-induk/:studentId/pdf`).

---

## 6. EduCore AI Workspace & Approval Center (`EDUCORE_AI`)
*(Tersedia untuk staf/guru/pimpinan berwenang; diblokir untuk role `SISWA`).*
1. Pengguna membuka `/ai`, membuat sesi baru (`POST /api/v1/ai/sessions`), lalu mengirim instruksi operasional dalam Bahasa Indonesia atau Inggris (`POST /api/v1/ai/sessions/:id/messages`).
2. `runAiSessionTurn` memindai indikasi *prompt injection*, merencanakan langkah via `GeminiProvider` atau `DeterministicPlannerProvider`, dan memanggil backend tools terotorisasi (seperti `get_attendance_summary`, `compare_class_attendance`, `identify_attendance_anomalies`, `get_student_information`, `get_teacher_information`, `get_class_information`, `get_class_schedule`, `get_epoin_overview`).
3. Jawaban menampilkan *Verified Database Facts*, *Calculated Statistics*, *AI Interpretation*, dan timeline *Proses Penalaran*.
4. Jika instruksi memerlukan pengiriman pemberitahuan/aksi sensitif, agent memanggil `draft_notification` + `request_approval` dan menyimpan antrean `PENDING` ke tabel `AiApproval`.
5. Pimpinan berwenang meninjau pada tab **Approval Center** (`/ai`) dan menyetujui (`POST /api/v1/ai/approvals/:id/approve`) atau menolak (`POST /api/v1/ai/approvals/:id/reject`), dengan verifikasi integritas SHA-256 dan pencatatan `AiAuditLog`.
