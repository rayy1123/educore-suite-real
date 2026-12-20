# SHOT LIST & PRODUCTION DOC — EduCore Suite Edisi Universitas (`v1`)

Dokumentasi produksi reel cerita pendek **2.5D Animation** (`9:16` · `1080×1920` · `30 FPS` · `69.255s`) dan cover **Anti-Crop `3:4`** (`1080×1440`) khusus ekosistem **Perguruan Tinggi / Universitas** — **EduCore Suite (Ditenagai EduCore-AI v1)**.

---

## 1. Lima Skill Animasi & Storytelling yang Diterapkan

| Skill | Penerapan Teknis pada Edisi Universitas |
| :--- | :--- |
| **`pro-motion`** | **Audio-First Sync**: seluruh narasi 7 segmen (`Orus` & `Kore` dari `audio/kampus_timeline.json`) dikunci terlebih dahulu dengan *word timestamps* untuk mendorong keyframe pengetikan, *tab-switch flash*, dan *pulse* UI. |
| **`film-crew`** | **Continuity Bible & Camera Blocking**: konsistensi karakter **Pak Raka** (staf BAAK/dosen berkacamata, blazer biru, dasi hijau) melintasi latar 2.5D perspektif 3 bidang (*sky/dome `-260px`*, *BAAK office / campus colonnade `-80px`*, *meja kerja & kartu 3D `0px/+72px`*). |
| **`emotional-arc-designer`** | **Kurva Emosi 7 Babak**: Lelah lembur malam (`21:15 WIB`) -> curiga & cemas saat seleksi PMB/UTS -> tegas & terkendali saat CBT `6×6` aktif -> kagum atas efisiensi EduCore-AI Voice Note -> lega setelah klik persetujuan BAAK (`16:00 WIB`) -> ajakan berlangganan. |
| **`visual-emotion-engineer`** | **Hierarki Warna & Anti-Crop `3:4`**: palet malam `#050914`/`#17254a` untuk beban kerja manual, `#f43f5e` (crimson alert) untuk peserta `#084` yang berpindah tab, `#10b981`/`#0284c7` & cahaya pagi untuk kejelasan sistem kampus, plus *safe-zone `3:4`* di cover. |
| **`design-how-make-motion`** | **Gate Produksi Bertahap**: penyusunan timeline dari master WAV -> render & inspeksi visual 7 *preview stills* -> perbaikan kurasi opasitas finale -> render MP4 penuh + verifikasi `ffprobe` & *contact sheet*. |

---

## 2. Daftar Shot & Sinkronisasi Narasi (`69.255s`)

| Shot | Waktu Mulai | Deskripsi Visual 2.5D & Aksi Nyata | Narasi Audio (`kampus_timeline.json`) |
| :--- | :---: | :--- | :--- |
| **Scene 1 — Lembur Ruang BAAK (`21:15 WIB`)** | `0.00s` | Pak Raka mengetik manual di SIAKAD (`420 berkas camaba Gel.2...`, `Input manual 180 nilai SKS`, `Cek tunggakan UKT & Surat...`) di bawah lampu meja malam dengan tumpukan berkas PMB & KHS serta siluet kubah rektorat. | *"Jam sembilan malam di ruang akademik. Masih ketik manual berkas PMB, input KHS, dan rekap administrasi mahasiswa satu per satu."* |
| **Scene 2 — Skenario Buka Tab Saat PMB / UTS (`12.76s`)** | `12.76s` | Tampilan browser peserta ujian PMB/UTS online; kursor mengklik tab baru *"Cari Jawaban..."* pada `17.41s`, memicu peringatan merah `visibilitychange`. | *"Ditambah saat ujian seleksi PMB atau UTS online, bagaimana jika peserta diam-diam membuka tab lain untuk mencari jawaban?"* |
| **Scene 3 — Ruang Pengawas Kampus `6×6` (`21.18s`)** | `21.18s` | Transisi siang cerah ke koridor kampus; grid **Ruang Pengawas CBT Kampus 6×6** menampilkan 36 peserta sekaligus. Pada `24.13s`, tile `#08` menyala merah: `#084 Dimas F. membuka tab lain (1x)`. | *"Dengan Ruang Pengawas enam kali enam EduCore Suite, peserta yang berpindah tab langsung terdeteksi otomatis secara real-time."* |
| **Scene 4 — EduCore-AI Kampus + Voice Note (`29.96s`)** | `29.96s` | Pak Raka mengangkat smartphone mengirim **Voice Note** (*10-bar waveform* aktif) dan mengetik perintah *"Validasi PMB gelombang 2, hitung IPK & terbitkan draf KHS semester ini."* lalu muncul verifikasi berbasis database riil (anti-halusinasi). | *"Cukup ketik perintah atau kirim Voice Note ke EduCore AI—validasi PMB hingga draf KHS langsung tersusun dari database kampus nyata."* |
| **Scene 5 — Ekosistem Universitas 4-in-1 (`39.14s`)** | `39.14s` | Kartu Bento 2.5D menampilkan 4 pilar kampus terhubung: **PMB Terpadu**, **KRS, KHS & Transkrip**, **Administrasi & UKT**, serta **Presensi & Jurnal Dosen**. | *"Dari penerimaan PMB, KRS dan KHS otomatis, keuangan UKT, surat kuliah, hingga presensi dan jurnal dosen, semua terhubung tanpa halusinasi."* |
| **Scene 6 — Human-in-the-Loop Approval (`51.57s`)** | `51.57s` | Modal persetujuan *"Izinkan EduCore AI menerbitkan KHS & kelulusan PMB resmi?"*; kursor mengklik **`Izinkan & Jalankan`** pada `54.12s`, status berubah `DISETUJUI • AUDITLOG SHA-256`, jam menunjukkan `16:00 WIB • Kampus Tuntas`. | *"Setiap keputusan tetap menunggu klik persetujuan BAAK atau dosen, agar sore hari seluruh urusan kampus tuntas dengan rapi."* |
| **Scene 7 — Finale Logo Tanpa Background & CTA (`63.17s`)** | `63.17s` | Logo resmi `educore-suite` besar tanpa background (`470px`), badge *Ditenagai EduCore-AI v1 • Edisi Universitas*, headline *Kampus Lebih Tertib, Akademik Lebih Maju*, dan tombol *Berlangganan EduCore Suite Sekarang*. | *"Berlangganan EduCore Suite sekarang."* |

---

## 3. Deliverables Edisi Universitas

- **Video Reel (`9:16` · `1080×1920`)**: `marketing/educore-ai-ad/educore_suite_kampus_v1.mp4`
- **Cover Anti-Crop (`3:4` · `1080×1440`)**: `marketing/educore-ai-ad/educore_suite_kampus_v1_cover.jpg`
- **Dokumentasi Shot List**: `marketing/educore-ai-ad/SHOT_LIST_KAMPUS_V1.md`
