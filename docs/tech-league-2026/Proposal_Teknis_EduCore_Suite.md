# DRAF PROPOSAL TEKNIS — TECH LEAGUE 2026 (SOFTWARE DEVELOPMENT)

> **Catatan Format (Guidebook Hal. 16):**  
> Unduh dan sisipkan halaman sampul resmi dari `ipb.link/cover-proposal-tech-league` sebagai Halaman 1 sebelum menggabungkan PDF ini. Bagian isi (A–F) maksimal **10 halaman**, Daftar Pustaka maksimal **1 halaman** (gaya IEEE), dan Lampiran maksimal **5 halaman**.

---

## A. Latar Belakang Masalah

Transformasi digital di sektor ekonomi dan layanan pendidikan di Indonesia menghadapi ketimpangan adopsi yang nyata antara perusahaan rintisan perkotaan dengan unit operasional pendidikan vokasi (*vocational schools*) dan lembaga pelatihan kerja (*edtech institutions*) [1]. Sebagai bagian dari penggerak *digital economy* di sektor *Educational Technology (EdTech) Software-as-a-Service (SaaS)*, institusi sekolah menengah kejuruan mengelola ribuan transaksi administratif, kehadiran, asesmen berbasis komputer, tata persuratan, dan pembinaan karakter setiap bulannya.

Berdasarkan observasi operasional pada lingkungan sekolah menengah kejuruan negeri di Jakarta (disimulasikan melalui profil sintetis *SMK Negeri 64 Jakarta*), terdapat tiga permasalahan mendasar:

1. **Fragmentasi Sistem & Tingginya Biaya Koordinasi Manual:** Data absensi siswa, kedisiplinan (*E-Poin*), nilai rapor (*E-Rapor*), ujian komputer (*Computer Based Test / CBT*), serta persuratan (*E-Surat*) tersebar di aplikasi atau berkas spreadsheet yang terpisah. Rekapitulasi mingguan antarwali kelas dan wakil kepala sekolah memakan waktu berjam-jam secara manual.
2. **Keterlambatan Deteksi Anomali Operasional:** Ketiadaan mekanisme analitik terpadu menyebabkan pola ketidakhadiran (*alpha* atau keterlambatan berulang) serta inkonsistensi pencatatan sesi absensi antarkelas baru disadari di akhir semester, bukan secara proaktif per minggu.
3. **Risiko Kepatuhan & Otonomi AI Tak Terkendali:** Penerapan otomasi AI generatif biasa (*chatbot* berbasis teks) tanpa akses data *real-time*, kontrol akses (*Role-Based Access Control / RBAC*), dan verifikasi manusia berisiko menghasilkan informasi fiktif (*hallucination*) serta memicu eksekusi aksi sensitif (seperti pengiriman peringatan massal) secara keliru.

**Target Pelanggan Utama (*Primary Target Customer*):**  
Fokus segmen pelanggan tunggal kami adalah **Pengelola Operasional Sekolah Menengah Kejuruan (SMK) dan Lembaga Vokasi (Wakil Kepala Sekolah Bidang Kurikulum/Kesiswaan & Kepala Tata Usaha)** dalam model adopsi B2B *EdTech SaaS*. Segmen ini membutuhkan efisiensi waktu administrasi, tata kelola data terpadu siap audit, dan dukungan asisten AI yang tunduk pada otoritas struktural sekolah.

**Batasan Masalah:**  
Prototipe kompetisi menggunakan **100% data sintetis/dummy** tanpa memaparkan data pribadi nyata peserta didik maupun pegawai, dengan fokus pada orkestrasi *Agentic AI* berbasis *tool calling* serta gerbang *human-in-the-loop* untuk operasi sekolah.

---

## B. Solusi yang Ditawarkan

Kami menghadirkan **EduCore Suite**, sebuah platform *web-based SaaS modular monolith* (*The Agentic Operating System for Schools*) dengan modul unggulan **EduCore AI** sebagai asisten operasional berbasis agen yang terintegrasi penuh dengan basis data transaksional sekolah.

### Fitur Utama Terfokus
1. **EduCore AI (*Agentic Operations Assistant*):** Memahami instruksi bahasa alami (Indonesia dan Inggris), melakukan dekomposisi tugas (*AiTask*), mengeksekusi *tool calling* tervalidasi ke basis data PostgreSQL, serta menyajikan fakta terverifikasi beserta grafik analitik (*Recharts*) dan ekspor CSV.
2. **Human-in-the-Loop Approval Center:** Setiap aksi tulis berisiko (*SEND_NOTIFICATION* dan *CREATE_ANNOUNCEMENT*) tidak pernah dieksekusi otomatis dari percakapan AI. Agen menyusun draf berkunci *hash* SHA-256 (`AiApproval`), menunggu validasi dan persetujuan eksplisit dari *ADMIN* atau *WAKIL_KEPALA_SEKOLAH*, baru dijalankan secara atomik beserta *webhook* opsional dan pencatatan *AiAuditLog* [2].
3. **Absensi Digital Terverifikasi & E-Poin:** Presensi QR dinamis, pembatasan radius lokasi sekolah (*geofencing*), dan verifikasi wajah 3 sudut (*vermuk*), terintegrasi langsung ke perhitungan skor karakter `computeNetScoreAndTier` dan pengajuan banding siswa.
4. **CBT & EduCore Exam Proctoring:** Penyelenggaraan ujian berbasis web dengan *telemetri* perpindahan tab dan *fullscreen*, pengawasan *grid* 6×6 per ruang, serta *live screen sharing* berbasis izin eksplisit melalui LiveKit SFU WebRTC [3].
5. **Tata Kelola Akademik & Administrasi Terpadu:** Mencakup *E-Jurnal*, *E-Rapor* (input nilai guru mapel & jadwal mingguan), *E-Surat*, *Buku Induk*, serta import massal CSV/XLSX.

### Pembagian Peran AI vs Manusia (*Human-in-the-Loop*)
* **Peran Agen AI:** Memahami tujuan tingkat tinggi, memecah langkah analisis, mengambil data terotorisasi (mengikuti *RBAC* peran pengguna), menghitung metrik deterministik, mendeteksi anomali, dan menyiapkan rekomendasi beserta draf aksi.
* **Peran Manusia (*Validator & Final Decision Maker*):** Menentukan kebijakan pembinaan, meninjau temuan anomali AI (yang secara eksplisit ditandai memerlukan verifikasi manusia), serta menyetujui atau menolak eksekusi notifikasi/pengumuman di *Approval Center*.

---

## C. Rancangan Teknis

### 1. Arsitektur Sistem
EduCore Suite dibangun dengan arsitektur *modular monolith* di atas **Next.js 15 App Router** dan **Supabase PostgreSQL**, memisahkan beban aplikasi inti, *agent orchestrator*, dan *media server* WebRTC (LiveKit SFU):

```
[ Browser Multi-Role (Next.js 15 + React Query + Tailwind v4) ]
                 |  HTTPS + HttpOnly JWT + CSRF Origin Check
                 v
[ REST API Route Handlers (/api/v1/*) + RBAC Guard + Rate Limiter ]
       |                              |
       v                              v
[ Domain Services ]        [ EduCore AI Orchestrator ]
 (Absensi, E-Poin,          |-- Prompt Injection Guard
  CBT, E-Rapor,             |-- Provider Abstraction: GeminiProvider /
  E-Surat, Proctoring)      |   DeterministicPlannerProvider
       |                    |-- 15 Zod-Validated Backend Tools
       |                    '-- Human Approval Center (SHA-256 Gate)
       v                              |
[ Supabase PostgreSQL 16 (withPgTransaction + 0001..0013 SQL Migrations) ]
       |
       '--> LiveKit SFU WebRTC (Terpisah untuk Streaming Layar Proctoring)
```

### 2. Alur Kerja Pengguna & Agen (*User & Agent Workflow*)
1. Pengguna berwenang (misalnya *WAKIL_KEPALA_SEKOLAH* atau *GURU*) membuka modul `/ai` (peran *SISWA* diblokir di sisi *UI* dan *API* `403 FORBIDDEN`).
2. Pengguna mengirimkan instruksi operasional, misalnya analisis absensi 7 hari terakhir dan penyusunan draf tindak lanjut ke wali kelas.
3. *Prompt Injection Guard* menyaring pola manipulatif (seperti upaya eksekusi *arbitrary SQL* atau *bypass approval*).
4. *Orchestrator* membentuk rencana kerja (*AiTask* berurutan: pemahaman niat → pengambilan data → analisis → pelaporan → penyiapan persetujuan) dan memanggil *backend tools* yang masing-masing tercatat waktunya (*ms*) ke *AiToolLog*.
5. Seluruh keluaran numerik dihitung di *backend* menggunakan fungsi deterministik agar bebas *hallucination*.
6. Jika terdapat niat mengirim notifikasi/pengumuman, agen hanya memanggil `draft_notification` lalu `request_approval` (status *PENDING*).
7. Pimpinan sekolah meninjau kartu persetujuan di *Pusat Persetujuan*, mengecek integritas `payloadHash`, lalu menekan **Setujui & Jalankan**, memicu transaksi atomik ke tabel `Notification`, `Announcement`, *webhook* eksternal opsional, dan `AiAuditLog`.

### 3. Spesifikasi Integrasi AI
* **Model & Penyedia (*Provider*):** Menggunakan *Google Gemini API* (`gemini-2.5-flash`) dengan antarmuka *function calling* pada `GeminiProvider` (`src/modules/ai/provider.ts`), dilengkapi mekanisme *fail-safe* ke `DeterministicPlannerProvider` saat lingkungan tanpa kunci API agar sistem tetap dapat diuji deterministik terhadap basis data riil.
* **Daftar *Tools* Terdaftar (`15` *Typed Tools* Zod):**
  1. `get_attendance_data`, `get_attendance_summary`, `compare_class_attendance`, `identify_attendance_anomalies`
  2. `get_student_information`, `get_class_information`, `get_class_schedule`, `get_teacher_information`
  3. `get_epoin_overview` (terintegrasi helper kanonis `computeNetScoreAndTier`)
  4. `generate_attendance_report`, `generate_class_comparison_report`, `generate_school_summary`
  5. `draft_notification`, `request_approval`, `execute_approved_action` (diblokir dari eksekusi otomatis dalam obrolan; khusus melalui gerbang *Approval Center* oleh peran berwenang).

### 4. *Tech Stack* & Daftar Pustaka Perangkat Lunak
* **Frontend & Framework:** Next.js `15.3.0` (App Router), React `19.0.0`, TypeScript `5.8.2` (*strict mode*, `noUncheckedIndexedAccess`), Tailwind CSS `4.1.3`, TanStack React Query `5.71.0`, Zustand `5.0.3`, Recharts `2.15.2`, Lucide React `0.487.0`.
* **Backend, Keamanan & Database:** Zod `3.24.2`, `@supabase/supabase-js` `2.49.4`, `pg` `8.14.1` (`withPgTransaction`), Argon2id (`argon2` `0.43.0`), JWT HS256 (`jose` `6.0.10`), LiveKit (`livekit-client` `2.26.3`, `livekit-server-sdk` `2.20.2`).
* **Dokumen & Pengujian:** `@react-pdf/renderer` `4.3.0`, `exceljs` `4.4.0`, `papaparse` `5.5.2`, `qrcode` `1.5.4`, `jsqr` `1.4.0`, Vitest `3.1.1`, Playwright `1.51.1`.

---

## D. Rencana Pengerjaan, Pembagian Peran & Deklarasi Pra-Lomba

### Pembagian Peran Tim (`orang BAEK` — 2 Anggota)
* **Rayvanes Arrasyid (Ketua Tim — *System Architect, AI & Full-Stack Engineer*):** Orkestrator *EduCore AI*, arsitektur *backend* & skema *Supabase PostgreSQL*, keamanan *RBAC/JWT/CSRF*, *EduCore Exam Proctoring*, dan *deployment* produksi.
* **Alvian Irhamsyah (Anggota — *Frontend UI/UX, QA & Product Operations*):** Pengujian alur pengguna lintas peran, audit antarmuka & aksesibilitas *WCAG 2.1 AA*, validasi data sintetis, serta penyusunan materi poster dan demonstrasi.

### Jadwal Pengerjaan & Deklarasi Kode Pra-Lomba (7 Desember 2026 – 6 Januari 2027)
Sesuai ketentuan kejujuran karya (Guidebook hal. 12 & 20), tim menyatakan secara terbuka bahwa fondasi manajemen administrasi sekolah (*Student, Teacher, E-Poin, Attendance, CBT, E-Rapor, E-Surat, Buku Induk*) berasal dari proyek pra-lomba yang belum pernah menjuarai kompetisi serupa. Selama periode lomba **7 Desember 2026 – 6 Januari 2027**, pengembangan difokuskan pada:
* **Minggu 1 (7–14 Des 2026):** Penyelarasan konsep efisiensi operasional *EdTech SaaS* dan pengembangan/penyempurnaan modul **EduCore AI** (*Agentic Orchestrator*, 15 *typed tools*, *Approval Center* SHA-256, dan *AiAuditLog*).
* **Minggu 2 (15–22 Des 2026):** Penambahan modul pengawasan ujian ruang terdistribusi (*EduCore Exam Proctoring* 6×6 & LiveKit SFU), verifikasi wajah 3 sudut & *geofencing* absensi, serta pembaruan antarmuka.
* **Minggu 3 (23–30 Des 2026):** Pengujian kualitas (*Vitest*, *Playwright E2E*, *WCAG 2.1 AA*), penyediaan panel akun demo di `/login`, serta sinkronisasi dokumentasi publik GitHub.
* **Minggu 4 (31 Des 2026 – 6 Jan 2027):** Aktivasi *Gemini API* produksi, perekaman video demonstrasi *one-take*, finalisasi poster 4:5 dan Proposal Teknis.

---

## E. Dampak dan Keberlanjutan

* **Tolak Ukur Terukur:** Mengeliminasi proses rekapitulasi absensi manual mingguan lintas kelas menjadi satu instruksi AI dalam hitungan detik, menjaga akurasi perhitungan E-Poin melalui satu fungsi kanonis, dan menekan risiko kesalahan penyebaran pengumuman massal berkat verifikasi manusia 100% sebelum eksekusi.
* **Potensi Implementasi Nyata & Model Bisnis *Digital Economy*:** Dirancang dengan arsitektur *multi-module RBAC* dan konfigurasi sekolah yang siap direplikasi sebagai layanan berlangganan **B2B SaaS** bagi SMK/SMA dan lembaga pelatihan di Indonesia.
* **Roadmap Pasca-Lomba:** Penambahan *multi-tenant school onboarding* otomatis, integrasi *gateway* pembayaran SPP/administrasi sekolah dengan *human approval*, serta perluasan *tool calling* untuk pelaporan Dapodik otomatis.

---

## F. Kesimpulan dan Saran

**EduCore Suite** membuktikan bahwa kolaborasi *Human-AI* di era agen otonom tidak harus mengorbankan keamanan maupun kendali tata kelola. Dengan menggabungkan dekomposisi tugas, *tool calling* tervalidasi ke PostgreSQL, serta gerbang *Human-in-the-Loop Approval Center* berkunci SHA-256, platform ini siap menjadi sistem operasi sekolah modern yang aman dan teruji. Untuk implementasi skala penuh antarsekolah, disarankan mengaktifkan kunci *Gemini API* khusus organisasi, mengonfigurasi server media LiveKit terpisah, serta memperluas *rate limiter* berbasis Redis untuk replikasi horizontal.

---

## G. Daftar Pustaka

[1] World Economic Forum, *Schools of the Future: Defining New Models of Education for the Fourth Industrial Revolution*, Geneva: WEF, 2020.  
[2] Google AI for Developers, "Function Calling with the Gemini API," Google, 2025. [Online]. Available: https://ai.google.dev/gemini-api/docs/function-calling  
[3] LiveKit, "Selective Forwarding Unit (SFU) Architecture & Adaptive Streaming Documentation," LiveKit Docs, 2025. [Online]. Available: https://docs.livekit.io/  
[4] Vercel Inc., "Next.js 15 App Router & Route Handlers Documentation," Vercel, 2025. [Online]. Available: https://nextjs.org/docs  
[5] Supabase Inc., "PostgreSQL Row Level Security and Database Functions Guide," Supabase, 2025. [Online]. Available: https://supabase.com/docs  
[6] R. S. Sandhu, E. J. Coyne, H. L. Feinstein, and C. E. Youman, "Role-Based Access Control Models," *Computer*, vol. 29, no. 2, pp. 38–47, Feb. 1996.

---

## H. Lampiran

*(Pada PDF hasil generate di folder ini, Lampiran berisi screenshot antarmuka live aplikasi EduCore Suite beserta keterangan singkat dan cuplikan kode inti sesuai batas maksimal 5 halaman.)*
