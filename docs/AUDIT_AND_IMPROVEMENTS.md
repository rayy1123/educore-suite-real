# Audit Perubahan & Rencana Pengembangan Realistis — EduCore Suite (SMKN 64 Jakarta)

Tanggal Audit: 11 Desember 2026  
Status Kode Lokal: `npx tsc --noEmit` (0 error), `npm run lint` (0 error/warning), `npm test` (18 file test, 102/102 test lulus)

---

## 1. Hasil Audit Perubahan Terkini (11 Desember 2026)

### A. Temuan Kritis — Sinkronisasi Database Live & Deployment
1. **Database Supabase Live Belum Termigrasi (`0003` & `0004`)**:
   - Di kode lokal terdapat migrasi baru `supabase/migrations/0003_duty-event-role-transition.sql` (`ALTER TYPE "RoleCode" ADD VALUE 'WAKIL_KEPALA_SEKOLAH'`) dan `0004_duty-events.sql` (`DutyEvent`, `DutyEventAssignment`, migrasi `GURU_PIKET` → `GURU`).
   - Hasil inspeksi ke Supabase live (`glgijymwkhofkxkwthnk`): tabel `"DutyEvent"` **belum ada** (`PGRST205`) dan akun `198207202009021004` masih ber-role `GURU_PIKET`.
   - **Dampak**: Karena `src/modules/auth/session.service.ts` memanggil `getActiveDutyAssignment()` untuk role `GURU`, login/sesi `GURU` dan `WAKIL_KEPALA_SEKOLAH` akan gagal pada DB live sampai migrasi `0003` & `0004` dijalankan dan Vercel di-deploy ulang.
2. **Vercel Deployment Protection Aktif & Belum Redeploy**:
   - Build terakhir di `https://educore-suite-smkn64.vercel.app` masih versi `10 Des 2026` dan terlindungi `vercel_authentication` sehingga siswa/guru belum bisa mengakses langsung.
3. **Dokumentasi Belum Sinkron**:
   - `docs/PRD.md`, `docs/SECURITY.md`, `docs/DATABASE.md`, dan `docs/API.md` masih mencantumkan `GURU_PIKET` dan belum mendokumentasikan `WAKIL_KEPALA_SEKOLAH` + `DutyEvent`.

### B. Temuan UI/UX Dashboard Siswa & Mobile (`StudentDashboard.tsx`, `EpoinGaugeCard.tsx`, `AttendanceDonutCard.tsx`, `SchoolAgenda.tsx`)
1. **Redundansi Kartu & Scroll Berlebihan di HP (`< 640px`)**:
   - `SchoolAgenda` (`src/app/(dashboard)/page.tsx`) tampil besar di atas `EpoinGaugeCard`, lalu diikuti 4 KPI card yang bertumpuk 1 kolom (`grid-cols-1`), sehingga di layar HP pengguna harus scroll jauh untuk melihat *Aktivitas Terbaru* atau *Kategori Poin*.
   - Informasi **Total Poin & Tier** tampil ganda (di `EpoinGaugeCard` dan di kartu KPI pertama `Total Poin`).
2. **Ketidakseragaman Bahasa Visual**:
   - `SchoolAgenda` menggunakan warna hardcoded `#e8f1f9` / `#153653` (biru muda statis) yang tidak mengikuti accent theme aktif (`indigo`, `emerald`, `sky`, `amber`, `rose`) pada `globals.css`.
3. **Label Skala Gauge E-Poin Tidak Proporsional**:
   - `EpoinGaugeCard.tsx` memakai `flex justify-between` rata untuk 7 angka (`-100`, `-70`, `-40`, `-20`, `0`, `+50`, `+100`), padahal lebar segmen bar sebenarnya adalah `15% / 15% / 10% / 35% / 25%`.
4. **Kurang Akses Cepat di Mobile**:
   - Siswa harus membuka drawer navigasi setiap kali ingin **Scan QR Absensi**, **Ajukan Banding E-Poin**, atau **Buka Ujian CBT**.

### C. Temuan Teknis Lainnya
1. **Penyimpanan File Sementara di Vercel**: `LocalStorageAdapter` (`src/lib/storage/index.ts`) memakai `/tmp/educore-storage` saat `VERCEL=1`, sehingga foto profil dan lampiran surat akan hilang saat cold start.
2. **Tampilan Nama Aktor di E-Poin UI**: `src/app/(dashboard)/epoin/page.tsx` masih memodelkan `recordedByUser.username` / `approvedByUser.username` (kode NIP/NIS) alih-alih nama lengkap.

---

## 2. Rencana Pengembangan Realistis (Siap Diimplementasikan)

### Prioritas 1 — Sinkronisasi Operasional & Deployment (Wajib / Cepat)
- Jalankan `npm run db:migrate` dan `npm run db:seed` agar `0003` & `0004` (`DutyEvent`, `WAKIL_KEPALA_SEKOLAH`) aktif di Supabase live.
- Redeploy versi terbaru ke Vercel (`vercel --prod`) dan matikan Deployment Protection (di dashboard Vercel) bila siap dibuka untuk siswa/guru.

### Prioritas 2 — Perbaikan Spacing, Hierarki Visual & Mobile UX Dashboard Siswa
- **Ringkas Hero & Hilangkan Redundansi**: Satukan salam/agenda singkat dan shortcut aksi cepat (**Scan QR Absensi**, **Banding E-Poin**, **Ujian CBT**, **Profil**) ke dalam strip kompak yang selaras dengan `--accent` (hapus warna hardcoded `#e8f1f9`).
- **Grid KPI 2×2 di Mobile (`grid-cols-2 xl:grid-cols-4`)**: Menghemat tinggi layar HP hingga ~50% dan lebih proporsional.
- **Perbaiki Skala Proporsional Gauge E-Poin**: Posisikan angka batas (`-100`, `-70`, `-40`, `-20`, `0`, `+50`, `+100`) tepat sesuai persentase lebar segmen bar, serta buat ringkas di layar sempit.
- **Tab/Accordion Ringkas di Mobile**: Pada layar kecil, buat *Aktivitas Terbaru* dan *Kategori Poin* lebih ringkas (mis. max 5 item + tombol *"Lihat semua"* ke `/epoin`) agar halaman beranda terasa ringan dan terstruktur.

### Prioritas 3 — Penyempurnaan Fitur Inti Sekolah (Nilai Tambah Tinggi)
- **Migrasi Upload ke Supabase Storage**: Simpan foto profil, bukti poin, dan lampiran absensi di bucket privat Supabase Storage agar permanen di Vercel.
- **Nama Lengkap Aktor di Seluruh Tabel E-Poin**: Resolve `recordedByUser` & `approvedByUser` ke `TeacherStaff.fullName` / `Student.fullName` di `epoin.service.ts` dan `epoin/page.tsx`.
- **Cetak Rapor Poin Ringkas (PDF) & Rekap Absensi per Mapel per Bulan**: Melengkapi paritas fitur yang ada di situs referensi (`rapor_poin_ringkas.php` & tab `Rekap Mapel per Bulan` di `absensi.php`).
- **Sinkronisasi Dokumentasi**: Perbarui `docs/PRD.md`, `docs/DATABASE.md`, `docs/API.md`, dan `docs/SECURITY.md` agar mencerminkan `WAKIL_KEPALA_SEKOLAH` dan `DutyEvent`.
