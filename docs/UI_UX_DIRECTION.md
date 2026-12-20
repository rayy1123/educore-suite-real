# UI/UX Direction — EduCore Suite

## Arah visual

EduCore menggunakan bahasa visual **agenda sekolah**: tenang, terstruktur, dan
jelas untuk tindakan berikutnya. Produk ini tidak memakai dashboard yang penuh
kartu seragam, gradient dekoratif, atau copy yang terdengar seperti promosi.

- **Warna:** biru kabut untuk konteks kerja, permukaan netral untuk data, dan
  accent pengguna untuk status aktif serta tindakan utama.
- **Tipografi:** display tetap dipakai untuk judul agar memiliki karakter;
  teks isi menggunakan ukuran nyaman untuk pekerjaan administrasi.
- **Bentuk:** radius sedang hanya untuk wadah penting; tabel, daftar, dan
  pembatas memakai ritme garis supaya informasi tidak terasa seperti kumpulan
  kartu.
- **Gerak:** hanya untuk respons tindakan dan transisi yang membantu; animasi
  loading menghormati `prefers-reduced-motion`.

## Prinsip pengalaman

1. **Tugas sebelum statistik.** Beranda menampilkan hal yang perlu dicek,
   bukan hanya angka ringkasan.
2. **Guidance on demand.** Panduan singkat berada di dekat tindakan dan dapat
   dibuka saat diperlukan, tanpa mengambil ruang dari pekerjaan utama.
3. **Satu istilah untuk satu tindakan.** Tombol memakai kata kerja yang sama
   dengan hasilnya, misalnya “Terbitkan” → “Surat diterbitkan”.
4. **State menjelaskan langkah berikutnya.** Loading, kosong, error, dan data
   berhasil selalu memberi konteks serta aksi pemulihan yang jelas.
5. **Mobile bukan versi kecil desktop.** Navigasi memakai drawer native,
   target sentuh minimum 44px, dan konten utama tidak dipaksa menjadi tabel
   padat di layar kecil.
6. **E-Voting ditiadakan.** Fitur ini tidak masuk navigasi, acceptance test,
   atau roadmap produk. Sisa tabel/migrasi lama diperlakukan sebagai legacy
   sampai ada keputusan migrasi database terpisah.

## Guidance yang perlu diteruskan

- Tambahkan bantuan kontekstual pada formulir impor siswa, pencatatan absensi,
  persetujuan E-Poin, pengisian E-Jurnal, dan penerbitan E-Surat.
- Gunakan format: **apa yang sedang dilakukan → aturan penting → langkah
  berikutnya**.
- Hindari tooltip untuk instruksi panjang; gunakan panel atau disclosure yang
  dapat dibuka keyboard dan pembaca layar.
