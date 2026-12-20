# Skrip Video Demonstrasi One-Take — EduCore Suite (Tech League 2026)

**Target Durasi:** `2 menit 15 detik` (135 detik — ideal di rentang wajib **90 detik s.d. 3 menit**)  
**Resolusi Minimal:** `1080p` / minimal `720p`, `30 fps`, rasio `16:9`  
**Aturan Wajib (Guidebook Hal. 18):**
- Rekaman layar **berkelanjutan (*one-take*)** — dilarang memotong (*cut*) untuk menyembunyikan *error* atau jeda proses sistem.
- Tampilkan produk yang **persis sama** dengan repositori publik & *deployment* Vercel (`https://educore-suite-smkn64.vercel.app`).
- Gunakan **100% data sintetis/dummy** (tidak ada NIK/NIS/foto pribadi asli).
- Urutan wajib terlihat: **(1) Alur inti *end-to-end* → (2) Eksekusi agen AI nyata (*tool calling* & kueri database) → (3) Titik kendali *human-in-the-loop* sebelum aksi kritis**.

---

## Persiapan Sebelum Rekam (Pre-Flight Checklist)
1. Buka tab Chrome baru (`1280×720` atau `1920×1080`), *zoom* `100%`, tutup bookmark bar & notifikasi OS (*Do Not Disturb*).
2. Pastikan URL yang dibuka adalah `https://educore-suite-smkn64.vercel.app/login` (pastikan `GEMINI_API_KEY` sudah aktif di Vercel agar lencana status di `/ai` tampil sebagai **Gemini** dan bukan *Local Fallback*).
3. Siapkan mikrofon yang jernih (rekam audio narasi bersamaan dengan layar agar benar-benar *one-take*).
4. Pastikan ada minimal 1 sesi di `/ai` atau langsung mulai dengan prompt bersih pada sesi baru.

---

## Timeline & Narasi One-Take (00:00 – 02:15)

| Waktu | Aksi di Layar | Narasi Suara (Voice-over) |
| :--- | :--- | :--- |
| **00:00 – 00:18** *(18 dtk)* | Buka `https://educore-suite-smkn64.vercel.app/login`. Tunjukkan panel **Akun Demo Pengujian** di bawah form login. Klik tombol demo **Siswa (`2026001`)** lalu klik **Masuk**. Tunjukkan sekilas Dashboard Siswa, lalu ketik manual `/ai` di address bar untuk memperlihatkan layar **"Akses Terbatas"**, lalu klik **Keluar**. | *"Halo dewan juri Tech League 2026. Kami memperkenalkan EduCore Suite, Agentic Operating System untuk efisiensi operasional institusi pendidikan vokasi di ekonomi digital. Pertama, kami buktikan kontrol akses RBAC: akun Siswa hanya melihat portal akademiknya dan otomatis diblokir saat mencoba mengakses EduCore AI."* |
| **00:18 – 00:38** *(20 dtk)* | Kembali ke `/login`. Klik preset demo **Wakil Kepsek (`197905122005011008`)** dan klik **Masuk**. Tunjukkan Dashboard pimpinan (KPI kehadiran, E-Poin, kelas) lalu klik menu **EduCore AI** (`/ai`) di sidebar kiri. | *"Sekarang kami masuk sebagai Wakil Kepala Sekolah Bidang Kurikulum menggunakan akun demo. Di Dashboard utama terlihat ringkasan operasional sekolah secara real-time. Mari kita buka modul inti kami: EduCore AI."* |
| **00:38 – 01:12** *(34 dtk)* | Klik **Sesi Baru** di `/ai`. Ketik/tempel prompt:<br>`Analisis absensi siswa 7 hari terakhir, bandingkan tingkat kehadiran setiap kelas, identifikasi anomali data, lalu siapkan draf notifikasi untuk wali kelas.`<br>Klik **Kirim**. Biarkan indikator penalaran (*reasoning steps*) berjalan secara nyata tanpa di-cut sampai jawaban muncul. | *"Di sini EduCore AI bekerja bukan sebagai chatbot biasa, melainkan agen operasional yang memecah instruksi tingkat tinggi menjadi sub-tugas terstruktur. Terlihat proses dekomposisi tugas: agen memanggil tool backend tervalidasi untuk mengambil data presensi PostgreSQL, menghitung statistik tiap kelas, mendeteksi anomali, menyusun laporan visual, hingga menyiapkan draf tindak lanjut."* |
| **01:12 – 01:35** *(23 dtk)* | Gulir perlahan hasil **Fakta Database Terverifikasi**, grafik **Perbandingan Kelas** (Recharts), tombol **Export CSV**, dan kartu **Menunggu Persetujuan (`PENDING`)**. Buka tab **Timeline Tugas & Tool** (atau akordeon langkah) sebentar untuk memperlihatkan durasi eksekusi `ms` tiap tool nyata. | *"Seluruh angka dihitung deterministik dari basis data Supabase PostgreSQL lengkap dengan log eksekusi tiap tool dalam milidetik. Perhatikan kartu di bawah: agen tidak mengirim notifikasi secara sepihak—ia berhenti pada gerbang Human-in-the-Loop."* |
| **01:35 – 02:02** *(27 dtk)* | Klik tab **Pusat Persetujuan** (`ApprovalCenter`). Perlihatkan rincian aksi `SEND_NOTIFICATION`, alasan operasional, dan hash integritas **SHA-256**. Klik **Setujui & Jalankan**. Tunggu toast sukses muncul dan item berpindah ke tab **Dieksekusi**. Klik **Riwayat Aktivitas** (`AiAuditLog`) & tunjukkan ikon Lonceng Notifikasi di pojok kanan atas. | *"Melalui Pusat Persetujuan, Wakil Kepala Sekolah memvalidasi isi draf beserta payload hash SHA-256 sebelum memberi otorisasi eksekusi. Saat tombol Setujui & Jalankan diklik, sistem baru menulis notifikasi resmi ke database dalam satu transaksi atomik dan mencatatnya ke AiAuditLog yang permanen."* |
| **02:02 – 02:15** *(13 dtk)* | Klik sebentar menu **Ruang & Pengawas** (`/cbt/proctoring`) untuk memperlihatkan kesiapan modul operasional tambahan (Grid 6×6 & Event Ujian), lalu akhiri dengan salam penutup. | *"Seluruh modul EduCore Suite—mulai dari absensi geofence-vermuk hingga EduCore Exam Proctoring—terintegrasi dalam satu ekosistem SaaS siap produksi. Terima kasih."* |

---

## Checklist Upload Video (Guidebook Hal. 18)
- [ ] Durasi final berada tepat di **90 detik – 3 menit** (target **2 menit 05 detik – 2 menit 25 detik**).
- [ ] Video **one-take** (tanpa pemotongan penyembunyian error).
- [ ] Diunggah ke **YouTube (Unlisted)** atau **Google Drive (Anyone with the link can view)**.
- [ ] Tautan QR Code pada Poster Karya dapat langsung mengakses preview/video demo tanpa login.
