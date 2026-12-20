# Dokumentasi Produksi — Video Cerita Sekolah & CTA Berlangganan (**EduCore Suite × EduCore-AI**)

File deliverable utama:
- **Video Utama (`9:16` Vertical Reels / TikTok / Shorts)**: `educore_suite_story_v1.mp4` (`1080×1920`, 30 FPS, ~67.7 detik)
- **Cover Anti-Crop (`3:4` Safe Grid)**: `educore_suite_story_v1_cover.jpg` (`1080×1440`, seluruh konten utama terkunci di zona aman tengah `1:1`)

---

## 1. Penerapan 5 Skill Animasi & Storytelling

1. **`pro-motion` (Audio-First Motion)**
   - Narasi suara berbahasa Indonesia dirender terlebih dahulu menggunakan Gemini Neural TTS (`Kore` & `Orus`), lalu durasi aktual masing-masing baris suara dipakai untuk mengunci `story_timeline.json`, ketukan jam dinding, notifikasi, *sunrise whoosh*, *approval chime*, dan sorotan subtitle karaoke per kata.
2. **`film-crew` (Sinematografi, Continuity Bible, & Lighting)**
   - **Protagonis Terkunci (*Continuity Bible*)**: **Bu Sari**, guru SMK Indonesia mengenakan batik cokelat-emas kerah putih, rambut cepol rapi, anting emas kecil, dan ID pengajar.
   - **Shot List**: *Wide Push-In* malam kelelahan (`0.0s`) $\rightarrow$ *Zoom-In + Dutch Tilt* `-2.5°` saat pesan dan ketakutan halusinasi memuncak (`14.9s`) $\rightarrow$ *Match-Cut Tirai Cahaya Pagi* (`24.2s`) $\rightarrow$ *Tracking Koridor* penuh kehidupan (`34.2s`) $\rightarrow$ *Hero Close-Up* klik persetujuan (`45.1s`) $\rightarrow$ *Golden Hour Pull-Back* tutup laptop pukul `16:05` (`55.4s`).
3. **`emotional-arc-designer` (Kurva Emosi: Lelah $\rightarrow$ Cemas $\rightarrow$ Lega $\rightarrow$ Aksi Berlangganan)**
   - **Masuk (`0–24s`)**: Empati terhadap guru yang masih lembur malam (`20:42 WIB`) karena rekap ujian, absen, jurnal, dan kekhawatiran AI gratisan yang mengarang data.
   - **Titik Balik & Puncak (`24–55s`)**: Transisi pagi cerah di koridor (`07:15 WIB`), *Voice Note* berjalan mulus, pantauan *CBT 6×6* & *Vermuk GPS*, memuncak pada klik **"✓ Izinkan & Jalankan"** (*Approval Center* berbasis database nyata + *AuditLog SHA-256*).
   - **Keluar (`55–67.7s`)**: Kelegaan nyata (`16:05 WIB`, laptop tertutup rapi) berujung langsung pada ajakan **"Berlangganan EduCore Suite Sekarang"**.
4. **`visual-emotion-engineer` (Hierarki Warna & Cover Anti-Crop)**
   - **Malam Stres**: Navy gelap `#070d1c`, lampu meja oranye redup `#f59e0b`, merah peringatan `#f43f5e`.
   - **Pagi Lega & Aksi**: Krem pagi cerah `#fef3c7`, teal AI `#2dd4bf`, hijau zamrud konversi `#10b981`, dan kuning emas `#facc15` untuk kata kunci fokus & CTA.
5. **`design-how-make-motion` (Kontrol Kualitas Bertahap)**
   - Timeline audio dikunci -> 8 *preview stills* (`still_01`..`still_08`) diperiksa untuk membereskan tumpang tindih kartu CTA & anatomi karakter sebelum *render* MP4 penuh -> verifikasi akhir `ffprobe` & kontak *sheet* MP4.

---

## 2. Naskah Voiceover Lengkap

1. **(`0.65s`, Suara Guru — Lelah Lembur)**:
   *"Jam setengah sembilan malam. Di rumah, keluarga sudah menunggu... tapi di meja guru, berkas ujian, absen harian, dan draf E-Jurnal masih menumpuk."*
2. **(`15.28s`, Suara Guru — Cemas Halusinasi)**:
   *"Besok ada ujian CBT, khawatir siswa membuka tab lain. Tanya AI biasa? Jawabannya malah mengarang data sendiri."*
3. **(`24.82s`, Narator — Titik Balik Pagi Cerah)**:
   *"Bayangkan besok pagi berbeda. Dengan EduCore Suite yang ditenagai EduCore AI, seluruh alur sekolah menyatu dalam satu atap."*
4. **(`34.55s`, Suara Guru — Koridor Hidup + Voice Note)**:
   *"Absensi vermuk radius sekolah berjalan otomatis, ruang CBT enam kali enam terpantau jelas, lalu cukup rekam Voice Note sambil berjalan di koridor."*
5. **(`45.39s`, Narator — Momen Puncak Approval)**:
   *"AI langsung menyusunnya dari database nyata, dan baru dijalankan setelah Anda klik Izinkan. Cepat, aman, tanpa halusinasi."*
6. **(`55.89s`, Narator — Golden Hour & CTA Berlangganan)**:
   *"Jam empat sore, laptop tertutup. Waktunya pulang ke rumah dengan tenang. Berlangganan EduCore Suite sekarang, untuk sekolah yang lebih hidup."*
