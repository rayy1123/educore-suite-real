# SHOT LIST & 3D PIPELINE — EduCore Suite 3D WebGL (`v1` • Suara Asli Orus & Kore)

Dokumentasi produksi video iklan **True 3D Stylized WebGL (`Three.js r174`)** (`9:16` · `1080×1920` · `30 FPS` · `69.20s`) dengan suara natural **Orus & Kore** (Gemini TTS dari edisi 2D) dan *cover* **Anti-Crop `3:4`** (`1080×1440`).

---

## 1. Arsitektur 3D WebGL 2.0 + Cel/Toon Hybrid

- **Engine**: `Three.js r174` (`WebGLRenderer` + `PCFSoftShadowMap` + `ACESFilmicToneMapping`) dijalankan via GPU hardware `ANGLE AMD Radeon Graphics Direct3D11` di Chromium headless.
- **2D-in-3D Cel-Shading (`MeshToonMaterial` + Ink Outline)**: Shader 4-tahap `DataTexture` (`NearestFilter`) + cangkang *inverted-hull outline* (`THREE.BackSide` `#070b14`) untuk garis tepi ilustrasi 2D yang tajam di seluruh sudut kamera 3D.
- **Post-Processing**: `EffectComposer` -> `RenderPass` -> `UnrealBloomPass` (`threshold 0.90`, `strength 0.34`) -> `OutputPass`.
- **Suara Narasi**: Menggabungkan 7 klip suara asli **Orus & Kore** (*human-like expressive voices*) beserta efek suara prosedural dan musik latar dinamis.

---

## 2. Daftar Shot & Koreografi Kamera Kontinu (`69.20s`)

| Shot | Waktu Mulai | Aksi Kamera & Objek 3D | Narasi Audio (`Orus` & `Kore`) |
| :--- | :---: | :--- | :--- |
| **Scene 1 — Menara Kertas BAAK (`21:15 WIB`)** | `0.00s` | Kamera mengelilingi diorama kantor BAAK (`z = 0`): tiga menara tumpukan berkas PMB/KHS/UKT miring bergetar mengitari terminal **SIAKAD Manual** yang mengetik lambat. | **Orus**: *"Jam sembilan malam di ruang akademik. Masih ketik manual berkas PMB, input KHS, dan rekap administrasi mahasiswa satu per satu."* |
| **Scene 2 — Aksi `Ctrl+T` Mahasiswa (`z = -24`)** | `12.71s` | Kamera terbang menuju meja mahasiswa: tangan 3D *cel-shaded* menekan tombol mekanis **`CTRL + T`** tepat pada `17.36s`, membuka tab merah *"Cari Jawaban..."* di layar laptop. | **Kore**: *"Ditambah saat ujian seleksi PMB atau UTS online, bagaimana jika peserta diam-diam membuka tab lain untuk mencari jawaban?"* |
| **Scene 3 — Terowongan Data & Kubah `6×6` (`z = -58`)** | `21.13s` | Kamera menembus layar laptop melewati terowongan cincin heksagonal 3D menuju kubah **Ruang Pengawas 6×6**, lalu kubus **`#084 Dimas F.`** melesat maju dengan cincin alarm merah berputar pada `24.53s`. | **Orus**: *"Dengan Ruang Pengawas enam kali enam EduCore Suite, peserta yang berpindah tab langsung terdeteksi otomatis secara real-time."* |
| **Scene 4 — Gelombang Kejut Voice Note AI (`z = -84`)** | `29.91s` | Smartphone kaca 3D **EduCore-AI v1** muncul dengan *16 batang waveform 3D*; tiga gelombang cincin `TorusGeometry` meledak pada `32.66s` menata validasi PMB & draf KHS dari database riil. | **Kore**: *"Cukup ketik perintah atau kirim Voice Note ke EduCore AI—validasi PMB hingga draf KHS langsung tersusun dari database kampus nyata."* |
| **Scene 5 — 4 Pulau Diorama Kampus Terpadu (`z = -106`)** | `39.09s` | Kamera mengorbit melintasi **4 pulau 3D mengambang** (*PMB Terpadu*, *KRS, KHS & IPK*, *UKT & Surat*, *Vermuk & BKD*) yang tersambung jembatan cahaya `TubeGeometry`. | **Orus**: *"Dari penerimaan PMB, KRS dan KHS otomatis, keuangan UKT, surat kuliah, hingga presensi dan jurnal dosen, semua terhubung tanpa halusinasi."* |
| **Scene 6 — Gerbang Persetujuan 3D BAAK (`z = -128`)** | `51.52s` | Kartu persetujuan 3D melayang; kursor panah 3D menekan tombol fisik menonjol **`✓ Izinkan & Jalankan`** pada `54.42s` hingga terkunci **`AuditLog SHA-256`**. | **Orus**: *"Setiap keputusan tetap menunggu klik persetujuan BAAK atau dosen, agar sore hari seluruh urusan kampus tuntas dengan rapi."* |
| **Scene 7 — Finale Logo 3D Tanpa Background & CTA (`z = -152`)** | `63.12s` | Logo resmi `educore-suite` besar tanpa background berputar lembut di antara dua cincin orbital bercahaya + tombol **Berlangganan EduCore Suite Sekarang**. | **Kore**: *"Berlangganan EduCore Suite sekarang."* |

---

## 3. Deliverables

- **Video 3D WebGL (`9:16` · `1080×1920`)**: `marketing/educore-ai-ad/educore_suite_3d_v1.mp4`
- **Cover Anti-Crop (`3:4` · `1080×1440`)**: `marketing/educore-ai-ad/educore_suite_3d_v1_cover.jpg`
- **Dokumentasi Shot List**: `marketing/educore-ai-ad/SHOT_LIST_3D_V1.md`
