# Checklist Persiapan Submisi & Orisinalitas — Tech League 2026 (Software Development)

Dokumen ini merangkum seluruh persyaratan administratif dan non-kode dari **Guidebook Tech League 2026 GDG on Campus IPB University** yang perlu dilengkapi tim sebelum batas pengumpulan **6 Januari 2027 (23.59 WIB)**.

---

## 1. Syarat Keanggotaan Tim & Pendaftaran (Hal. 6, 11–14)
- [ ] **Jumlah anggota wajib 2–4 orang** (tidak diperbolehkan peserta individu/1 orang; boleh lintas sekolah/universitas untuk jenjang sepadan SMA/SMK atau D3/D4/S1).
- [ ] Tentukan **Nama Tim** dan **Nama Ketua Tim** resmi untuk format penamaan seluruh berkas (`SoftDev_<Nama Tim>_<Nama Ketua Tim>_<Jenis>`).
- [ ] Kumpulkan scan **Kartu Pelajar / Surat Keterangan Aktif** semua anggota tim.
- [ ] Setiap anggota wajib mengikuti Instagram `@gdgoc.ipb` dan mengunggah Twibbon resmi (`ipb.link/twibbon-tech-league`).
- [ ] Registrasi melalui portal resmi `league.gdgocipb.com` (Early Bird: 7–9 Des 2026 Rp69.000/tim; Reguler: 10 Des 2026 – 4 Jan 2027 Rp79.000/tim).

---

## 2. Pengaturan Live Deployment & AI Provider (Hal. 17)
- [ ] **Tambahkan `GEMINI_API_KEY`** pada Environment Variables **Vercel Production** (`educore-suite-smkn64`) lalu lakukan redeploy agar `EduCore AI` berjalan menggunakan **`GeminiProvider` (`gemini-2.5-flash`)** dengan *function calling* LLM sungguhan, bukan `DeterministicPlannerProvider`.
- [ ] *(Opsional disarankan)* Pasang `NOTIFICATION_WEBHOOK_URL` (misal endpoint webhook uji coba / Discord / Slack / webhook receiver) agar alur eksekusi *Human-in-the-Loop* benar-benar memicu integrasi eksternal pihak ketiga saat didemonstrasikan.
- [ ] Pastikan `https://educore-suite-smkn64.vercel.app` aktif minimal hingga **19 Januari 2027 23.59 WIB** (disarankan sampai **30 Januari 2027**).
- [ ] Pastikan seluruh data yang tampil di production adalah **data sintetis/dummy** (tidak ada NIS/NIP/nomor HP/foto siswa asli).

---

## 3. Publikasi Repositori GitHub (Hal. 17)
- [ ] Buat repositori **Public** di GitHub (`wulingstorage-by-ray` atau akun tim) dan push source code proyek bersih (pastikan `.env`, `.env.local`, `.vercel`, `storage`, `test-results` tetap diabaikan oleh `.gitignore`).
- [ ] Verifikasi di GitHub bahwa **9 komponen `README.md`** tampil rapi dan file `LICENSE` terbaca oleh GitHub.

---

## 4. Berkas Wajib Pengumpulan Preliminary (Maks. 6 Januari 2027 23.59 WIB)

### A. Proposal Teknis (`SoftDev_<Nama Tim>_<Nama Ketua Tim>_Proposal.pdf`)
- [ ] Unduh template **Cover Proposal Resmi** di `ipb.link/cover-proposal-tech-league` dan jadikan halaman 1 sebelum menggabungkannya dengan isi proposal dari [Proposal_Teknis_EduCore_Suite.md](./Proposal_Teknis_EduCore_Suite.md) (atau PDF draf yang dihasilkan).
- [ ] Isi identitas tim (`Nama Tim`, `Nama Ketua`, `Anggota 1–3`, `Asal Sekolah/Institusi`) di bagian Rencana Pengerjaan & Cover.
- [ ] Cek ulang seluruh batasan format (Hal. 16):
  - Ukuran file PDF **≤ 10 MB**
  - A4 Portrait, Margin **Kiri 4 cm, Atas 3 cm, Kanan 3 cm, Bawah 3 cm**
  - Font **Times New Roman** (Judul 14 pt, Teks isi 12 pt, spasi **1,5**, rata *justified*, istilah asing cetak *miring*)
  - Panjang bagian isi (A–F): **maksimal 10 halaman** (di luar cover, daftar pustaka, dan lampiran)
  - Daftar Pustaka: **maksimal 1 halaman**, gaya **IEEE**
  - Lampiran: **maksimal 5 halaman** (3–6 screenshot + caption 1 baris; cuplikan kode opsional Courier New 10pt maks 10 baris/blok)

### B. Poster Karya (`SoftDev_<Nama Tim>_<Nama Ketua Tim>_Poster.png` / `.jpg`)
- [ ] Perbarui **Nama Tim / Anggota** dan tautan **QR Code** pada generator poster (`docs/tech-league-2026/generate-poster.mjs`) agar mengarah ke **tautan preview karya tanpa login** (disarankan URL **Video Demo YouTube Unlisted** atau halaman overview publik).
- [ ] Verifikasi dimensi tepat **1080 × 1350 px (4:5)** dan ukuran file **≤ 5 MB**.

### C. Surat Pernyataan Orisinalitas (`SoftDev_<Nama Tim>_<Nama Ketua Tim>_Orisinalitas.pdf`)
- [ ] Unduh template resmi dari `ipb.link/orisinalitas-tech-league`.
- [ ] Bubuhkan **meterai**, **tanda tangan digital**, nama lengkap, NIM/NISN, dan tanggal penandatanganan.
- [ ] Wajib menyertakan **2 deklarasi eksplisit** (Hal. 12, 19, 20):
  1. **Deklarasi Alat Bantu AI:** Menyatakan penggunaan *AI coding assistant* selama pengembangan (dan penggunaan Google Gemini API sebagai model agen AI di dalam produk EduCore AI) telah melalui validasi, pengawasan, dan pengujian mandiri oleh tim.
  2. **Deklarasi Kode Pra-Lomba:**
     > *"Sebagian arsitektur dasar manajemen sekolah EduCore Suite (autentikasi RBAC, manajemen siswa/guru/kelas, E-Poin, E-Rapor, dan E-Surat) merupakan fondasi proyek pra-lomba yang belum pernah memenangkan kompetisi serupa, sedangkan integrasi modul Agentic AI (`EduCore AI`), repositori dokumentasi & penyesuaian akses juri Tech League 2026, serta penyelarasan solusi menuju efisiensi operasional EdTech SaaS pada ekonomi digital dikembangkan/disempurnakan pada rentang waktu kompetisi (7 Desember 2026 – 6 Januari 2027)."*
- [ ] Pastikan ukuran file **≤ 2 MB**.

### D. Video Demonstrasi
- [ ] Rekam **one-take** berdurasi **90 detik – 3 menit** menggunakan [Script_Video_Demo_OneTake.md](./Script_Video_Demo_OneTake.md), upload ke YouTube (Unlisted) / Google Drive (Anyone with link).

---

## 5. Persiapan Tahap Final (Jika Lolos Top 5 — 11–17 Januari 2027)
- [ ] **Code Freeze** sejak **6 Januari 2027 23.59 WIB** (hanya boleh restart server, top-up API key, reset data demo, atau redeploy commit yang sama).
- [ ] **Pitch Deck (`SoftDev_<Nama Tim>_<Nama Ketua Tim>_PitchDeck.pdf`):** Maksimal **15 slide** (di luar cover & lampiran), **≤ 20 MB**, dikumpulkan maks **16 Januari 2027 23.59 WIB**. Wajib menyertakan **daftar library/dependency & lisensinya** (dari `package.json`) serta **deklarasi penggunaan AI**.
- [ ] Siapkan video cadangan (*backup video*) saat sesi presentasi Zoom tanggal **17 Januari 2027** (10 menit demo + 10 menit tanya jawab tanpa mentor).
