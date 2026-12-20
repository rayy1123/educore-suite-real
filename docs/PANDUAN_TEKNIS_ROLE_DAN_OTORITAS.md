# Panduan Teknis Pengoperasian & Matriks Otoritas Role — EduCore Suite

**Versi Dokumen:** 1.0 (Sinkron dengan Implementasi Aktual Production)  
**Target Aplikasi:** EduCore Suite — *SMK Negeri 64 Jakarta* (`https://educore-suite-smkn64.vercel.app`)  
**Kata Sandi Semua Akun Demo:** `EduCore2026!`

---

## 1. Ringkasan Arsitektur Hak Akses (RBAC & Isolasi Data)

EduCore Suite menerapkan kontrol akses berlapis di sisi **backend** (`src/modules/auth/rbac.guard.ts`), **middleware**, serta **navigasi UI** (`src/components/layout/Sidebar.tsx`):

1. **Autentikasi JWT + Sesi Database:** Cookie `HttpOnly` (`educore_session`, algoritma HS256) divalidasi terhadap tabel `Session` dan `User` pada setiap permintaan API.
2. **6 Role Aktif + Delegasi Kontekstual:** Sistem memiliki 6 peran login utama (`SISWA`, `GURU`, `PEMBINA_ESKUL`, `STAF_TU`, `WAKIL_KEPALA_SEKOLAH`, `ADMIN`), ditambah otoritas kontekstual berbasis penugasan aktif (*tanpa perlu membuat akun baru*):
   * **Wali Kelas** (`ClassRoom.homeroomTeacherId`),
   * **Guru Mata Pelajaran** (`TeachingAssignment`),
   * **Guru Piket Sementara** (`DutyEvent` berstatus `ACTIVE` dan masih dalam rentang waktu `startsAt..endsAt`),
   * **Guru Pengawas Ruang Ujian** (`ExamRoomProctor` dalam `ExamEvent` `PUBLISHED`/`ONGOING`).
   *(Catatan teknis: role database `GURU_PIKET` telah digantikan oleh pola delegasi `GURU` + `DutyEvent` yang dikelola `WAKIL_KEPALA_SEKOLAH` / `ADMIN`.)*
3. **Proteksi Mutasi & Audit:** Setiap mutasi (`POST`, `PUT`, `PATCH`, `DELETE`) mewajibkan validasi `assertCsrf` (*Origin/Referer*), validasi skema **Zod**, transaksi PostgreSQL (`withPgTransaction`), dan pencatatan permanen ke `AuditLog` (serta `AiAuditLog` khusus modul AI).

---

## 2. Daftar Akun Demo & Cara Login Cepat

Pada halaman `/login`, tersedia panel **Akun Demo Pengujian** untuk mengisi kredensial secara otomatis dalam 1 klik. Kata sandi seluruh akun demo: **`EduCore2026!`**

| Role (`RoleCode`) | Label di Halaman Login | Identifier (`Username` / `NIP` / `NIS`) | Nama Akun Sintetis | Cakupan Utama Saat Uji Coba |
| :--- | :--- | :--- | :--- | :--- |
| **`ADMIN`** | Admin | `admin` | System Administrator | Akses penuh 15 modul, manajemen user/role, persetujuan AI & pengaturan sekolah |
| **`WAKIL_KEPALA_SEKOLAH`** | Wakil Kepala Sekolah | `197905122005011008` | Drs. Wahyu Pratama, M.Pd. | Manajemen Event CBT Proctoring, Event Piket, persetujuan E-Poin/E-Jurnal, Approval Center AI, Agenda rapat |
| **`GURU`** | Guru | `198501012010011001` | Budi Santoso, S.Kom., M.T. | Wali Kelas `XI RPL 1`, Guru Mapel, CBT & Ruang Pengawas yang ditugaskan, Input Nilai E-Rapor, EduCore AI |
| **`STAF_TU`** | Staf TU/TAS | `198803152012012003` | Siti Aminah, S.E. | CRUD Siswa, Kelas, Guru & Staf, E-Surat, Buku Induk, Ekspor & Import Massal Excel/CSV |
| **`PEMBINA_ESKUL`** | Pembina Eskul | `199011052015031005` | Rizky Pratama, S.Pd. | Catat prestasi E-Poin, E-Jurnal pembinaan, Pengumuman untuk Siswa, EduCore AI |
| **`SISWA`** | Siswa | `2026001` / `2026010` | Naufal Hidayat / Iqbal Maulana | Dashboard pribadi, Training Muka & Absensi GPS/QR, CBT + Screen Share, Banding E-Poin, E-Rapor |

---

## 3. Matriks Otoritas Lintas Modul (`RolePermission` + Guard Khusus)

Legenda aksi: **R** = Read (Baca), **C** = Create (Buat), **U** = Update (Ubah), **D** = Delete (Hapus), **A** = Approve (Setujui), **E** = Export (Ekspor/PDF).

| Modul (`ModuleCode`) | Route UI | `SISWA` | `GURU` | `PEMBINA_ESKUL` | `STAF_TU` | `WAKIL_KEPALA_SEKOLAH` | `ADMIN` |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **`DASHBOARD`** | `/` | R *(pribadi)* | R | R | R | R | R |
| **`EDUCORE_AI`** | `/ai` | **Diblokir (403)** | R, C *(scoped)* | R, C | R, C | R, C, **A**, E | R, C, **A**, E |
| **`STUDENTS`** | `/students`, `/classes` | R *(profil sendiri)* | R *(kelas ampu, PII disensor)* | R *(PII disensor)* | R, C, U, E | R | R, C, U, D, E |
| **`TEACHERS`** | `/teachers` | **Diblokir** | **Disembunyikan** | **Disembunyikan** | R, C, U | R | R, C, U, D |
| **`EPOIN`** | `/epoin` | R *(+ ajukan banding milik sendiri)* | R, C *(+ A saat Piket aktif)* | R, C *(prestasi saja)* | R, E | R, C, U, **A**, E | R, C, U, D, **A**, E |
| **`ATTENDANCE`** | `/attendance` | R *(+ check-in mandiri & training wajah)* | R, C, U *(kelas ampu/jadwal)* | R | R, E | R, C, U, E | R, C, U, D, E |
| **`CBT`** | `/cbt`, `/cbt/proctoring` | R *(kerjakan ujian)* | R, C, U, D *(+ pengawas ruang tugas)* | **Diblokir** | R | R *(+ kelola Event & Ruang Proctoring)* | R, C, U, D, E *(+ kelola Proctoring)* |
| **`EJOURNAL`** | `/ejournal` | **Diblokir** | R, C, U *(+ A saat Piket aktif)* | R, C | R | R, **A** | R, C, U, D, **A**, E |
| **`ERAPOR`** | `/erapor` | R *(hanya jika `PUBLISHED`)* | R, C, U *(mapel & kelas yang diampu)* | **Diblokir** | R, E | R | R, C, U, D, **A**, E |
| **`ESURAT`** | `/esurat` | R *(surat terkait diri)* | R | **Diblokir** | R, C, U, E | R, C | R, C, U, D, E |
| **`BUKU_INDUK`** | `/buku-induk` | **Diblokir** | **Diblokir** | **Diblokir** | R, C, U, E | R | R, C, U, D, E |
| **`NOTIFICATIONS`** | `/notifications` | R *(+ agenda publik)* | R, C *(hanya ke `SISWA`)* | R, C *(hanya ke `SISWA`)* | R, C *(kecuali Wakasek/Admin)* | R, C *(semua role)* + Agenda | R, C, U, D *(semua role)* + Agenda |
| **`REPORTS`** | `/reports` | **Diblokir** | R, E *(kelas ampu)* | R, E | R, E *(+ Recap Import)* | R, E | R, E *(+ Recap Import)* |
| **`USERS_ROLES`** | `/users` | **Diblokir** | **Diblokir** | **Diblokir** | **Diblokir** | **Diblokir** | R, C, U, D *(+ Bulk Import)* |
| **`SETTINGS`** | `/settings`, `/settings/duty-events` | **Diblokir** | **Diblokir** *(hanya baca daftar piket tugasnya)* | **Diblokir** | R *(`/settings`)* | R *(`/settings/duty-events`)* | R, C, U *(semua pengaturan & audit)* |

---

## 4. Panduan Teknis Operasional Per Role

### 4.1. `ADMIN` (Administrator Sistem / Kepala Sekolah)
* **Akun Demo:** `admin` / `EduCore2026!`
* **Menu Sidebar yang Tampil:** Seluruh 15 modul (Beranda, EduCore AI, Profil Saya, Data Siswa, Manajemen Kelas, Data Guru & Staf, E-Poin, Absensi Digital, CBT / Ujian, Ruang & Pengawas, E-Jurnal, E-Rapor, E-Surat, Buku Induk, Notifikasi & Pengumuman, Laporan & Export, Manajemen User & Role, Pengaturan, Event Piket).
* **Otoritas Khusus:**
  1. **User & RBAC (`/users`):** Membuat/mengubah akun, reset kata sandi (otomatis mencabut seluruh `Session` aktif pengguna), mengubah matriks izin `RolePermission` 6×15, serta **Bulk Import Excel** untuk Siswa, Tendik, Wakil Kepala Sekolah, dan Kepala Sekolah (`/api/v1/users/import`).
  2. **Pengaturan Sekolah (`/settings`):** Mengatur profil sekolah, **koordinat GPS radius sekolah (`geofence`)**, kebijakan wajib verifikasi wajah (`vermuk`), tahun ajaran/semester aktif, serta meninjau **AuditLog**.
  3. **Human-in-the-Loop AI (`/ai`):** Melihat seluruh sesi AI (`scope=all`), serta menyetujui/menolak permintaan `AiApproval` ber-hash SHA-256 sebelum notifikasi/pengumuman dikirim.
  4. **Penuh di Akademik & Administrasi:** Dapat membuat/menghapus/menyetujui di E-Poin (tanpa status `PENDING`), E-Jurnal, E-Rapor (`publishReportCard`), CBT Proctoring (`createEvent`, `autoAllocate`, `assignProctor`), Pengumuman ke **semua peran**, serta **Agenda/Jadwal Rapat** (`/api/v1/agendas`).
  5. **Catatan Keamanan Streaming CBT:** Hak melihat *live screen sharing* peserta ujian (`issueRoomMediaToken`) tetap hanya terbuka jika akun guru tersebut juga ditugaskan sebagai pengawas aktif di `ExamRoomProctor` (Admin tidak otomatis mengintip layar siswa tanpa penugasan ruang).

---

### 4.2. `WAKIL_KEPALA_SEKOLAH` (Wakasek Kurikulum / Kesiswaan)
* **Akun Demo:** `197905122005011008` / `EduCore2026!` *(Drs. Wahyu Pratama, M.Pd.)*
* **Menu Sidebar yang Tampil:** Beranda, EduCore AI, Profil Saya, Data Guru & Staf, E-Poin, Absensi Digital, CBT / Ujian, Ruang & Pengawas, E-Jurnal, E-Rapor, E-Surat, Buku Induk, Notifikasi & Pengumuman, Laporan & Export, Event Piket. *(Menu `/students`, `/classes`, `/users`, `/settings` tidak ditampilkan di sidebar).*
* **Alur Kerja & Otoritas Utama:**
  1. **Orkestrasi CBT Proctoring (`/cbt/proctoring`):**
     * Membuat **Event Ujian** (`DRAFT` → `PUBLISHED` → `ONGOING` → `CLOSED`).
     * Menautkan ujian CBT, membuat ruang ujian (kapasitas default `36` kursi/ruang dengan proteksi trigger PostgreSQL `0008`), menjalankan **Alokasi Otomatis Siswa**, serta menugaskan **Guru Pengawas** lengkap dengan deteksi bentrok jadwal.
     * Melihat ringkasan status seluruh ruang ujian dan mengunduh PDF jadwal pengawasan.
  2. **Delegasi Guru Piket (`/settings/duty-events`):** Membuat dan mengaktifkan `DutyEvent` berbatas waktu bagi guru tertentu agar guru tersebut memperoleh wewenang sementara mencatat keterlambatan piket (`PKT-LATE`) dan approval tertentu.
  3. **Pembinaan Karakter & Jurnal:**
     * Catatan E-Poin yang dibuat Wakasek langsung berstatus **`APPROVED`**.
     * Berwenang **menyetujui/menolak** catatan E-Poin dari Guru/Pembina Eskul, menangani **pengajuan banding siswa (`PointAppeal`)**, dan memverifikasi **E-Jurnal**.
  4. **Penyetuju EduCore AI (`/ai`):** Bersama `ADMIN`, menjadi **validator wajib** pada tab **Pusat Persetujuan** (`ApprovalCenter`) untuk menyetujui atau menolak aksi AI.
  5. **Agenda Rapat & Pengumuman (`/notifications`):** Dapat mengirim pengumuman ke seluruh peran termasuk guru dan siswa, serta membuat agenda/jadwal rapat pimpinan & guru.

---

### 4.3. `GURU` (Guru Mapel, Wali Kelas, Pengawas CBT, atau Piket Sementara)
* **Akun Demo:** `198501012010011001` / `EduCore2026!` *(Budi Santoso, S.Kom., M.T. — Wali Kelas `XI RPL 1`)*
* **Menu Sidebar yang Tampil:** Beranda, EduCore AI, Profil Saya, E-Poin, Absensi Digital, CBT / Ujian, Ruang & Pengawas, E-Jurnal, E-Rapor, E-Surat (baca), Notifikasi & Pengumuman, Laporan & Export. *(Menu `Data Siswa`, `Manajemen Kelas`, `Data Guru & Staf`, `Buku Induk`, `User`, `Pengaturan`, dan `Event Piket` disembunyikan).*
* **Pembatasan & Otoritas Kontekstual Guru:**
  1. **Isolasi Data Kelas (*Teacher Scoping*):** Guru hanya mengakses siswa, absensi, laporan, dan AI untuk **kelas di mana ia menjadi Wali Kelas atau memiliki `TeachingAssignment`**. PII sensitif wali murid pada data siswa otomatis disensor (`redactGuardianPii`).
  2. **Dashboard & Jadwal Mengajar (`/`)**: Melihat jadwal mengajar mingguan sesuai hari, daftar pengurus kelas (Ketua Kelas dll.), dan agenda rapat sekolah.
  3. **Absensi Digital (`/attendance`):** Membuat sesi absensi harian/mapel dan **QR Absensi Per Kelas** khusus kelas yang diampu/dijadwalkan.
  4. **CBT & Pengawas Ruang (`/cbt` & `/cbt/proctoring`):**
     * Membuat Bank Soal, Ujian CBT, mempublikasikan/membuka kembali ujian, dan menilai soal esai.
     * Pada `/cbt/proctoring`, **hanya melihat ruang ujian yang ditugaskan kepadanya** (`ExamRoomProctor`). Akses ke ruang guru lain ditolak `403 FORBIDDEN`. Di ruang tugasnya, pengawas dapat memantau grid 6×6, menandai peserta (`FLAG`), mencatat catatan pengawas, dan melihat *live screen sharing* (bila LiveKit aktif).
  5. **E-Rapor (`/erapor`):** Mengatur bobot komponen (`100%`) dan menginput nilai siswa (`grades/bulk`) **khusus pada mata pelajaran & kelas yang diampu**. *(Penerbitan final rapor/`publish` tetap memerlukan otoritas `ERAPOR:APPROVE` milik `ADMIN`).*
  6. **E-Poin (`/epoin`):** Dapat mencatat prestasi atau pelanggaran, namun berstatus **`PENDING`** menunggu persetujuan `WAKIL_KEPALA_SEKOLAH` / `ADMIN`.
  7. **Delegasi Sementara Guru Piket (`DutyEvent`):** Hanya jika sedang ditugaskan pada `DutyEvent` berstatus `ACTIVE` dan jam berjalan masuk `startsAt..endsAt`, Guru memperoleh akses mencatat keterlambatan piket (`/attendance` tab Piket) serta akses `EPOIN:APPROVE` / `EJOURNAL:APPROVE`.
  8. **Komunikasi & AI:** Pengumuman oleh guru hanya boleh ditujukan ke peran **`SISWA`** (diblokir jika menargetkan atasan/rekan). Di `/ai`, guru bisa menganalisis data kelas ampu dan membuat *draf* notifikasi, tetapi **tidak dapat menyetujui** `AiApproval`.

---

### 4.4. `STAF_TU` (Staf Tata Usaha / TAS)
* **Akun Demo:** `198803152012012003` / `EduCore2026!` *(Siti Aminah, S.E.)*
* **Menu Sidebar yang Tampil:** Beranda, EduCore AI, Profil Saya, Data Siswa, Manajemen Kelas, Data Guru & Staf, E-Poin, Absensi Digital, CBT / Ujian, E-Jurnal, E-Rapor, E-Surat, Buku Induk, Notifikasi & Pengumuman, Laporan & Export, Pengaturan. *(Tidak tampil: `Ruang & Pengawas`, `Manajemen User & Role`, `Event Piket`).*
* **Alur Kerja & Otoritas Utama:**
  1. **Induk Akademik (`/students`, `/classes`, `/teachers`):** Mengelola data master siswa/wali, penempatan rombongan belajar (`ClassRoom`, `ClassEnrollment`), penetapan **Pengurus Kelas (`ClassOfficer`)**, import massal CSV/XLSX siswa, serta direktori & penugasan mengajar guru/staf. *(Catatan: penghapusan permanen/soft-delete siswa & guru dibatasi hanya untuk `ADMIN`).*
  2. **Persuratan & Arsip (`/esurat`, `/buku-induk`):** Meregistrasi surat masuk/keluar dengan penomoran otomatis dan cetak PDF resmi, serta menyusun/memperbarui snapshot **Buku Induk** longitudinal siswa dan ekspor PDF.
  3. **Laporan & Rekap Kertas (`/reports`):** Mengunggah file rekap kertas administrasi (*dropzone*) dan mengekspor laporan CSV/XLSX serta PDF.
  4. **Batasan:** Tidak memiliki otoritas menyetujui E-Poin/E-Jurnal/Rapor/AI (`APPROVE`), tidak dapat mengelola akun user (`USERS_ROLES`), dan pengumuman tidak boleh ditujukan ke `WAKIL_KEPALA_SEKOLAH` atau `ADMIN`.

---

### 4.5. `PEMBINA_ESKUL` (Pembina Ekstrakurikuler)
* **Akun Demo:** `199011052015031005` / `EduCore2026!` *(Rizky Pratama, S.Pd.)*
* **Menu Sidebar yang Tampil:** Beranda, EduCore AI, Profil Saya, E-Poin, Absensi Digital (baca), E-Jurnal, Notifikasi & Pengumuman, Laporan & Export.
* **Alur Kerja & Otoritas Utama:**
  1. **Pencatatan Prestasi E-Poin (`/epoin`):** Sesuai aturan bisnis `epoin.service.ts` baris 508, `PEMBINA_ESKUL` **hanya diizinkan mencatat poin bertipe `ACHIEVEMENT` (prestasi)** dan otomatis berstatus `PENDING` untuk divalidasi Wakasek/Admin *(pencatatan pelanggaran ditolak backend)*.
  2. **Jurnal Pembinaan (`/ejournal`):** Membuat dan memperbarui jurnal kegiatan ekstrakurikuler.
  3. **Pengumuman (`/notifications`):** Hanya dapat mengirim pengumuman kepada **`SISWA`**.
  4. **Batasan:** Tidak memiliki akses ke CBT, E-Rapor, E-Surat, Buku Induk, maupun manajemen Data Guru/Siswa/Kelas, dan PII wali murid pada lookup siswa disensor.

---

### 4.6. `SISWA` (Peserta Didik)
* **Akun Demo:** `2026001` *(Naufal Hidayat, XI RPL 1)* atau `2026010` *(Iqbal Maulana, XI RPL 1)* / `EduCore2026!`
* **Menu Sidebar yang Tampil:** Beranda, Profil Saya, E-Poin, Absensi Digital, CBT / Ujian, E-Rapor, E-Surat, Notifikasi & Pengumuman. *(Menu staf/admin dan `EduCore AI` disembunyikan sepenuhnya).*
* **Alur Kerja & Otoritas Utama:**
  1. **Isolasi Ketat (*Row-Level Isolation*):** Seluruh data dashboard, absensi, E-Poin, E-Rapor, dan E-Surat hanya menampilkan **milik siswa tersebut sendiri** (`assertStudentAccess`). Teman sekelas dan daftar seluruh siswa tidak ditampilkan.
  2. **Absensi Digital (`/attendance`):**
     * **Training Wajah 3 Sudut (`StudentFaceProfile`):** Merekam pose depan (`FRONT`), kiri (`LEFT`), dan kanan (`RIGHT`).
     * **Self Check-in & Scan QR Kelas:** Mengirim presensi dengan validasi **GPS radius lokasi sekolah (*geofencing*)** dan **foto kamera langsung (*vermuk*)**.
  3. **CBT / Ujian (`/cbt`):**
     * Melihat jadwal **Event Ujian & Ruang Pengawasan** beserta kursi dan pengawasnya.
     * Menjalankan ujian berjangka waktu; bila event proctoring LiveKit aktif, sistem mewajibkan izin **Berbagi Layar (*Entire Screen*)** via dialog browser sebelum soal terbuka dan merekam telemetri perpindahan tab/layar penuh.
  4. **E-Poin & Banding (`/epoin`):** Melihat skor bersih, tingkatan pembinaan (`TELADAN` / `NORMAL` / `SP 1–3`), unduh Rapor Poin PDF milik sendiri, dan mengajukan **Banding (`PointAppeal`)** atas catatan pelanggaran yang dirasa tidak relevan.
  5. **E-Rapor (`/erapor`):** Hanya dapat melihat dan mengunduh PDF rapor yang berstatus **`PUBLISHED`** (`DRAFT`/`FINALIZED` diblokir `403`).
  6. **Pemblokiran Eksplisit:** Ditolak `403 FORBIDDEN` pada seluruh endpoint `/api/v1/ai/*`, `/api/v1/users/*`, `/api/v1/cbt/proctoring/*` (manajemen/monitoring), `/api/v1/classes/*`, `/api/v1/teachers/*`, dan foto vermuk milik siswa lain.

---

## 5. Skenario Cepat Menguji Perbedaan Otoritas (3 Menit)

1. **Uji Isolasi Siswa:** Masuk sebagai `SISWA` (`2026001`) → akses `/ai` (ditampilkan *"Akses Terbatas"*), cek `/cbt` untuk melihat kartu Event & Ruang Ujian, dan ajukan banding di `/epoin`.
2. **Uji Ruang Terbatas Guru:** Masuk sebagai `GURU` (`198501012010011001`) → buka `/teachers` (menu tidak ada), buka `/cbt/proctoring` (hanya lihat ruang tugasnya), buka `/erapor` (hanya kelas & mapel ampu), buka `/ai` lalu buat draf notifikasi (tidak ada tombol eksekusi/approve).
3. **Uji Pimpinan & Human-in-the-Loop:** Masuk sebagai `WAKIL_KEPALA_SEKOLAH` (`197905122005011008`) → buka `/cbt/proctoring` (kelola seluruh event, ruang, alokasi, dan anti-bentrok pengawas), buka `/settings/duty-events` (beri delegasi piket), lalu buka `/ai` → tab **Pusat Persetujuan** untuk mengeksekusi draf AI yang dibuat sebelumnya.
4. **Uji Tata Usaha vs Admin:** Masuk sebagai `STAF_TU` (`198803152012012003`) untuk CRUD Siswa/Kelas/E-Surat/Buku Induk (tidak bisa hapus permanen siswa atau buka `/users`), lalu bandingkan dengan `ADMIN` (`admin`) yang memiliki kontrol penuh termasuk `/users` & `/settings`.
