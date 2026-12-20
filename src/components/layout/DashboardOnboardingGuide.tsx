"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  CheckCircle2,
  Compass,
  ExternalLink,
  MousePointerClick,
  Play,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { RoleCode } from "@/lib/enums";
import { cn } from "@/lib/utils";

type GuidePersona = "STUDENT" | "TEACHER" | "LEADERSHIP";

interface OnboardingStep {
  title: string;
  badge: string;
  href?: string;
  hrefLabel?: string;
  description: string;
  aiNote: string;
  highlights: string[];
  hasVideoToggle?: boolean;
  /** Ordered CSS selectors for the UI element to spotlight & unblur */
  targetSelectors?: string[];
  targetHint?: string;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function getPersona(roleCode?: RoleCode): GuidePersona {
  if (roleCode === "SISWA") return "STUDENT";
  if (roleCode === "GURU" || roleCode === "PEMBINA_ESKUL") return "TEACHER";
  return "LEADERSHIP";
}

function getPersonaLabel(roleCode?: RoleCode): string {
  if (roleCode === "SISWA") return "Panduan Siswa";
  if (roleCode === "GURU") return "Panduan Bapak/Ibu Guru";
  if (roleCode === "PEMBINA_ESKUL") return "Panduan Pembina Eskul";
  if (roleCode === "WAKIL_KEPALA_SEKOLAH") return "Panduan Wakil Kepala Sekolah";
  if (roleCode === "STAF_TU") return "Panduan Tata Usaha";
  return "Panduan Pimpinan & Admin";
}

function normalizeGuideRoute(pathname: string): string {
  const clean = (pathname || "/").split("?")[0] || "/";
  if (clean.startsWith("/cbt/proctoring/rooms/")) return "/cbt/proctoring";
  if (clean.startsWith("/cbt/exams/")) return "/cbt";
  if (clean.startsWith("/students/")) return "/students";
  return clean === "/" ? "/" : clean.replace(/\/+$/, "");
}

function getStepsForHome(
  roleCode?: RoleCode,
  hasClassOfficer = false,
): OnboardingStep[] {
  const persona = getPersona(roleCode);

  if (persona === "STUDENT") {
    return [
      {
        title: "1. Mulai Cepat dari Aksi Cepat Kamu",
        badge: "Panduan Siswa • Beranda",
        targetSelectors: ['[data-tour="student-quick-actions"]', "#agenda-title"],
        targetHint: "Klik menu tujuanmu di sini",
        hasVideoToggle: true,
        description:
          "Hai! Selamat datang di EduCore Suite SMK Nusantara Jakarta. Supaya nggak bingung, langsung aja klik tombol Aksi Cepat di kotak ini buat Absensi QR, cek Tugas Siswa, Banding E-Poin, atau masuk ke Ujian CBT.",
        aiNote:
          "Edu AI: Kalau kamu butuh ulang tutorial ini di halaman mana pun, tinggal klik tombol 'Panduan' di pojok kanan atas ya!",
        highlights: [
          "Absensi QR & Vermuk buat catat kehadiran kamu tiap hari sekolah (Senin–Jumat).",
          "Tugas Siswa buat download materi guru dan kumpulin foto, PDF, atau link tugas.",
        ],
      },
      {
        title: "2. Bingung Cari Menu? Tanya Petunjuk Ini",
        badge: "Panduan Siswa • Arah Cepat",
        targetSelectors: [
          '[data-tour="student-guidance-toggle"]',
          '[aria-label="Menu utama"]',
        ],
        targetHint: "Klik 'Mau melakukan apa?'",
        description:
          "Kalau kamu lupa suatu fitur ada di mana, klik tombol 'Mau melakukan apa?' di kartu ini lalu ketik kata kunci (misalnya 'banding', 'rapor', atau 'vermuk').",
        aiNote:
          "Edu AI: Di setiap halaman lain (Absensi, Tugas, E-Poin, CBT, E-Rapor, E-Surat), aku juga bakal muncul mengarahkan tombol yang perlu kamu pencet.",
        highlights: [
          hasClassOfficer
            ? "Kamu aktif sebagai Pengurus Kelas—kamu juga punya akses tambahan ke Manajemen Kelas & E-Jurnal."
            : "Tampilan khusus siswa dibuat ringkas supaya kamu fokus ke tugas, absen, poin, dan ujianmu saja.",
        ],
      },
      {
        title: "3. Pindah Modul Lewat Menu Kiri atau Topbar",
        badge: "Panduan Siswa • Navigasi",
        targetSelectors: ['a[href="/tasks"]', 'a[href="/attendance"]', 'nav[aria-label="Menu utama"]'],
        targetHint: "Pilih modul di sidebar kiri",
        href: "/tasks",
        hrefLabel: "Coba Buka Tugas Siswa",
        description:
          "Semua menu belajarmu tersusun rapi di sebelah kiri: mulai dari E-Poin, Absensi Digital, Tugas Siswa, CBT / Ujian, E-Rapor, sampai E-Surat resmi.",
        aiNote:
          "Edu AI: Lonceng di kanan atas bakal langsung bunyi/nyala kalau ada tugas baru, nilai masuk, atau surat izin yang sudah disetujui wali kelas.",
        highlights: [
          "Sebelum absen Vermuk pertama kali, daftarkan dulu 3 pose wajahmu di menu Profil Saya.",
        ],
      },
    ];
  }

  if (persona === "TEACHER") {
    return [
      {
        title: "1. Fokus Kelas & Jadwal Mengajar Bapak/Ibu",
        badge: "Panduan Guru • Beranda",
        targetSelectors: [
          'section[aria-label="Kelas atau tindakan utama"]',
          'section[aria-label="Target mengajar minggu ini"]',
        ],
        targetHint: "Klik Absensi QR / Input Nilai",
        hasVideoToggle: true,
        description:
          "Selamat bertugas, Bapak/Ibu Guru. Kartu biru di atas menampilkan kelas yang sedang atau akan Bapak/Ibu ajar beserta tombol pintasan langsung untuk membuka Absensi QR maupun Input Nilai mapel.",
        aiNote:
          "Edu AI: Target sesi mengajar mingguan di kartu sebelahnya membantu memantau keterlaksanaan pertemuan Senin–Sabtu secara real-time.",
        highlights: [
          "Bapak/Ibu juga dapat menekan tombol pencarian Ctrl+K di atas untuk melompat cepat antar modul.",
        ],
      },
      {
        title: "2. Periksa & Atur Nilai Tugas Langsung di Sini",
        badge: "Panduan Guru • Antrean Tugas",
        targetSelectors: ['section[aria-label="Antrean penilaian tugas"]'],
        targetHint: "Atur skor cepat atau Tolak",
        description:
          "Setelah murid mengumpulkan tugas pada menu Tugas Siswa, Bapak/Ibu langsung bisa memeriksa lampirannya, memilih skor cepat (85/90/95) atau angka manual, memberi catatan, maupun menolak pengumpulan untuk revisi tepat dari Beranda ini.",
        aiNote:
          "Edu AI: Nilai yang disimpan dan penolakan beserta alasannya otomatis mengirimkan notifikasi ke akun siswa bersangkutan.",
        highlights: [
          "Gunakan filter 'Menunggu Nilai', 'Sudah Dinilai', atau 'Ditolak / Revisi' untuk menuntaskan antrean lebih cepat.",
        ],
      },
      {
        title: "3. EduCore AI & Agent Mode Asisten Pendidik",
        badge: "Panduan Guru • EduCore AI",
        targetSelectors: ['a[href="/ai"]', 'nav[aria-label="Menu utama"]'],
        targetHint: "Buka EduCore AI di sidebar",
        href: "/ai",
        hrefLabel: "Buka EduCore AI",
        description:
          "Menu EduCore AI mengenali akun, kelas perwalian, dan jadwal mengajar Bapak/Ibu. Jika Agent Mode diaktifkan oleh admin, Bapak/Ibu dapat menyusun E-Jurnal mingguan maupun E-Poin melalui perintah teks atau Voice Note.",
        aiNote:
          "Edu AI: Setiap aksi penulisan tetap menunggu konfirmasi tombol 'Izinkan & Jalankan' dari Bapak/Ibu terlebih dahulu sebelum tersimpan ke database.",
        highlights: [
          "Data E-Poin yang Bapak/Ibu catat langsung masuk sistem; siswa tetap berhak mengajukan banding ke Wakabid Kesiswaan.",
        ],
      },
    ];
  }

  // LEADERSHIP: WAKIL_KEPALA_SEKOLAH, ADMIN, STAF_TU
  return [
    {
      title: "1. Ringkasan Eksekutif & Kehadiran Sekolah",
      badge: `${getPersonaLabel(roleCode)} • Beranda`,
      targetSelectors: [
        'section[aria-label="Kehadiran hari ini"]',
        'section[aria-label="Kelas atau tindakan utama"]',
      ],
      targetHint: "Pantau metrik harian sekolah",
      hasVideoToggle: true,
      description:
        roleCode === "WAKIL_KEPALA_SEKOLAH"
          ? "Selamat datang, Bapak/Ibu Wakil Kepala Sekolah. Dari Beranda Eksekutif ini Anda dapat memantau ketercapaian kehadiran harian sekolah, progres penilaian, serta pintasan pengawasan kurikulum & kesiswaan."
          : roleCode === "STAF_TU"
            ? "Selamat bertugas, Staf Tata Usaha. Beranda merangkum kehadiran harian, penerbitan E-Surat, Data Siswa/PTK, serta dropzone rekap spreadsheet administrasi."
            : "Selamat datang, Administrator. Pantau KPI operasional sekolah, antrean persetujuan, alert keamanan EduCore AI, dan akses penuh lintas seluruh modul tata kelola.",
      aiNote:
        "Edu AI: Gunakan panduan sorot fokus ini pada tiap modul untuk meninjau fungsi pengawasan dan validasi berjenjang sesuai kewenangan pimpinan.",
      highlights: [
        "Gunakan panel Agenda & Rapat di Beranda untuk menerbitkan, mengedit, atau memperbarui jadwal teknis guru.",
      ],
    },
    {
      title: "2. Tata Kelola Event Piket, Proctoring & Persetujuan",
      badge: `${getPersonaLabel(roleCode)} • Otoritas`,
      targetSelectors: [
        'a[href="/settings/duty-events"]',
        'a[href="/cbt/proctoring"]',
        'a[href="/esurat"]',
        'nav[aria-label="Menu utama"]',
      ],
      targetHint: "Menu kendali kebijakan & tata kelola",
      href: roleCode === "STAF_TU" ? "/esurat" : "/cbt/proctoring",
      hrefLabel: roleCode === "STAF_TU" ? "Buka E-Surat" : "Buka Ruang & Pengawas",
      description:
        roleCode === "STAF_TU"
          ? "Kelola registri E-Surat, template dinamis berkop resmi SMK Nusantara Jakarta, Buku Induk siswa, serta direktori siswa & PTK."
          : "Sebagai pimpinan sekolah, Anda berwenang mendelegasikan Guru Piket berbatas waktu lewat Event Piket, membagi ruang & pengawas CBT (maks. 36 peserta/ruang), serta memutus pengajuan banding E-Poin.",
      aiNote:
        "Edu AI: Seluruh keputusan persetujuan, penerbitan surat, maupun reset sesi tercatat permanen dalam AuditLog sistem.",
      highlights: [
        roleCode === "ADMIN"
          ? "Akses menu Monitor Server & Audit di sidebar bawah untuk memeriksa kuota AI, uji API, dan log keamanan."
          : "Manajemen Kelas tersedia dalam mode audit read-only bagi Wakil Kepala Sekolah Bidang Kurikulum.",
      ],
    },
  ];
}

function getStepsForPage(
  pathname: string,
  roleCode?: RoleCode,
  hasClassOfficer = false,
): OnboardingStep[] {
  const route = normalizeGuideRoute(pathname);
  const persona = getPersona(roleCode);
  const badgePrefix = getPersonaLabel(roleCode);

  if (route === "/") {
    return getStepsForHome(roleCode, hasClassOfficer);
  }

  switch (route) {
    case "/attendance":
      if (persona === "STUDENT") {
        return [
          {
            title: "1. Pastikan Lokasi Kamu di Radius Sekolah",
            badge: `${badgePrefix} • Absen Mandiri`,
            targetSelectors: ['[data-tour="attendance-gps-card"]'],
            targetHint: "Klik Ambil Lokasi GPS",
            description:
              "Pertama, klik tombol GPS di kotak ini untuk memastikan HP atau laptop kamu berada di dalam radius area SMK Nusantara Jakarta.",
            aiNote:
              "Edu AI: Absensi harian otomatis ditutup di hari Sabtu & Minggu ya, jadi cek GPS hanya pada hari Senin sampai Jumat.",
            highlights: [
              "Badge hijau 'Di Dalam Area' menandakan lokasi kamu sudah lolos verifikasi.",
            ],
          },
          {
            title: "2. Ambil Selfie Vermuk (Anti-Joki)",
            badge: `${badgePrefix} • Verifikasi Wajah`,
            targetSelectors: ['[data-tour="attendance-vermuk-card"]'],
            targetHint: "Klik Buka Kamera Vermuk",
            description:
              "Selanjutnya, pilih pose yang diminta lalu tekan 'Buka Kamera Vermuk' dan ambil foto wajahmu di pencahayaan yang terang.",
            aiNote:
              "Edu AI: Belum daftar 3 pose wajah? Daftarkan dulu di menu Profil Saya supaya sistem bisa mengenali wajahmu dengan akurat.",
            highlights: [
              "Setelah lokasi & wajah siap, tombol hijau 'Absen Hadir Mandiri Sekarang' akan aktif untuk kamu klik.",
            ],
          },
          {
            title: "3. Scan QR Kelas atau Ajukan Surat Izin",
            badge: `${badgePrefix} • QR & Izin`,
            targetSelectors: [
              '[data-tour="attendance-self-checkin-btn"]',
              '[data-tour="attendance-qr-student"]',
            ],
            targetHint: "Klik Absen Sekarang / Scan QR",
            description:
              "Kalau guru membagikan QR Code di depan kelas, gunakan scanner QR di bagian bawah. Jika berhalangan hadir, buka tab Surat Sakit/Izin untuk mengirim bukti ke Guru Piket & Wali Kelas.",
            aiNote:
              "Edu AI: Surat izinmu otomatis diteruskan dari Guru Piket ke Wali Kelasmu untuk disetujui.",
            highlights: [
              "Riwayat lengkap Hadir, Sakit, Izin, dan Alpha kamu per semester tercatat rapi di halaman ini.",
            ],
          },
        ];
      }
      if (persona === "TEACHER") {
        return [
          {
            title: "1. Pilih Tab Tugas Kehadiran Anda",
            badge: `${badgePrefix} • Absensi Digital`,
            targetSelectors: ['[data-tour="attendance-tabs"]'],
            targetHint: "Pilih tab Input, QR, atau Piket",
            description:
              "Bapak/Ibu dapat berpindah antar tab sesuai kebutuhan: mengisi absensi tatap muka kelas yang diampu, membuat token QR kelas, memeriksa izin siswa, atau menjalankan Mode Guru Piket (bila sedang ditugaskan).",
            aiNote:
              "Edu AI: Sesi Harian (DAILY) hanya aktif Senin–Jumat dan khusus Wali Kelas/Pimpinan, sedangkan guru mapel menggunakan sesi Mata Pelajaran sesuai jadwal.",
            highlights: [
              "Penugasan Guru Piket mengikuti Event Piket aktif yang dibuat Wakil Kepala Sekolah.",
            ],
          },
          {
            title: "2. Simpan Absensi atau Buat QR Kelas",
            badge: `${badgePrefix} • Aksi Kelas`,
            targetSelectors: [
              '[data-tour="attendance-bulk-save-btn"]',
              '[data-tour="attendance-qr-create-btn"]',
            ],
            targetHint: "Klik Simpan Absensi",
            description:
              "Setelah memilih kelas dan menyesuaikan status siswa (Hadir, Izin, Sakit, Alpha), tekan tombol ini untuk menyimpan rekaman kehadiran secara resmi ke database.",
            aiNote:
              "Edu AI: Bila menggunakan tab QR Absensi, siswa memindai kode dengan syarat radius sekolah dan Vermuk wajah sehingga mencegah titip absen.",
            highlights: [
              "Surat izin yang telah diteruskan Guru Piket dapat Bapak/Ibu Wali Kelas setujui pada tab Perizinan.",
            ],
          },
        ];
      }
      return [
        {
          title: "1. Navigasi Supervisi Kehadiran & Piket",
          badge: `${badgePrefix} • Absensi Digital`,
          targetSelectors: ['[data-tour="attendance-tabs"]'],
          targetHint: "Pilih tab supervisi atau ekspor",
          description:
            "Sebagai pimpinan/tata usaha sekolah, gunakan baris tab ini untuk memantau keterisian absensi lintas kelas, memeriksa surat izin siswa, meninjau catatan keterlambatan piket, serta mengakses analitik bulanan.",
          aiNote:
            "Edu AI: Kebijakan absensi harian (DAILY) otomatis dinonaktifkan pada akhir pekan (Sabtu & Minggu) guna menjaga akurasi tingkat kehadiran.",
          highlights: [
            "Ekspor laporan kehadiran PDF berkop sekolah dan Excel terklasifikasi tersedia pada tab Rekap / Laporan.",
          ],
        },
        {
          title: "2. Pencatatan & Validasi Kehadiran Terpusat",
          badge: `${badgePrefix} • Pengendalian Data`,
          targetSelectors: [
            '[data-tour="attendance-bulk-save-btn"]',
            '[data-tour="attendance-qr-create-btn"]',
          ],
          targetHint: "Tombol eksekusi sesi kehadiran",
          description:
            "Gunakan panel utama ini apabila pimpinan/staf berwenang perlu melakukan input koreksi kehadiran kelas atau menerbitkan sesi QR pengawasan.",
          aiNote:
            "Edu AI: Pengaturan titik koordinat GPS dan batas radius sekolah dapat disesuaikan sewaktu-waktu pada menu Pengaturan.",
          highlights: [
            "Setiap perubahan absensi dan persetujuan surat izin tercatat dalam jejak AuditLog.",
          ],
        },
      ];

    case "/tasks":
      if (persona === "STUDENT") {
        return [
          {
            title: "1. Cari & Saring Daftar Tugasmu",
            badge: `${badgePrefix} • Tugas Saya`,
            targetSelectors: ['[data-tour="tasks-filter-bar"]'],
            targetHint: "Filter tugas yang belum selesai",
            description:
              "Ketik nama mapel atau guru di sini, lalu pilih status 'Belum Dikumpulkan / Draf' atau 'Ditolak / Perlu Revisi' supaya kamu tahu tugas mana yang perlu segera dikerjakan.",
            aiNote:
              "Edu AI: Perhatikan badge waktu di kanan setiap kartu—kalau kuning atau merah berarti tenggat sudah dekat atau terlewat.",
            highlights: [
              "Unduh materi PDF/Excel/Word/link dari guru langsung di tiap kartu tugas.",
            ],
          },
          {
            title: "2. Kirim Tugas & Bisa Batal Kirim untuk Cek Ulang",
            badge: `${badgePrefix} • Kumpul Jawaban`,
            targetSelectors: ['article button.btn-primary', '[data-tour="tasks-filter-bar"]'],
            targetHint: "Klik Kerjakan & Kumpulkan",
            description:
              "Tekan tombol 'Kerjakan & Kumpulkan' di kartu tugas untuk upload foto, PDF, dokumen, dan link hasil kerjamu. Sudah kirim tapi masih ragu? Kamu bisa tekan 'Batal Mengirim (Cek Ulang)' sebelum dinilai guru!",
            aiNote:
              "Edu AI: File dan catatanmu tetap aman tersimpan di mode Draf saat dibatalkan, jadi tinggal periksa ulang lalu klik 'Kirim Ulang Tugas'.",
            highlights: [
              "Jika tugas ditolak guru, baca alasan perbaikannya berwarna merah lalu kirim ulang jawaban revisimu.",
            ],
          },
        ];
      }
      if (persona === "TEACHER") {
        return [
          {
            title: "1. Terbitkan Tugas & Materi Baru",
            badge: `${badgePrefix} • Penugasan`,
            targetSelectors: ['[data-tour="tasks-create-btn"]'],
            targetHint: "Klik untuk buat tugas baru",
            description:
              "Klik tombol 'Buat Tugas Baru' untuk membuat penugasan kelas. Bapak/Ibu dapat langsung mengisi kelas dan mapel dari dropdown Jadwal Mengajar, mengatur tenggat WIB, serta melampirkan materi PDF, Excel, Word, gambar, maupun link.",
            aiNote:
              "Edu AI: Siswa di kelas tujuan otomatis menerima notifikasi di akunnya begitu tugas diterbitkan.",
            highlights: [
              "Bapak/Ibu juga dapat mengatur izin pengumpulan terlambat serta menutup/membuka kembali tugas kapan saja.",
            ],
          },
          {
            title: "2. Periksa Jawaban, Nilai (0–100), atau Tolak",
            badge: `${badgePrefix} • Pemeriksaan`,
            targetSelectors: ['article button.btn-primary', '[data-tour="tasks-filter-bar"]'],
            targetHint: "Klik Periksa & Nilai di kartu",
            description:
              "Klik 'Periksa & Nilai' pada kartu tugas untuk membuka roster siswa, mengecek lampiran foto/PDF/link, menginput nilai 0–100, atau menolak tugas yang perlu diperbaiki siswa (dan dapat diatur langsung dari Beranda Guru).",
            aiNote:
              "Edu AI: Siswa tidak dapat membatalkan atau menimpa jawaban setelah Bapak/Ibu menetapkan status 'GRADED', namun dapat merevisi bila ditolak.",
            highlights: [
              "Progres jumlah siswa yang sudah mengumpulkan dan dinilai terlihat ringkas di bagian bawah setiap kartu.",
            ],
          },
        ];
      }
      return [
        {
          title: "1. Pantau & Kelola Tugas Lintas Kelas",
          badge: `${badgePrefix} • Penugasan Sekolah`,
          targetSelectors: ['[data-tour="tasks-create-btn"]', '[data-tour="tasks-filter-bar"]'],
          targetHint: "Filter kelas atau buat penugasan",
          description:
            "Sebagai Pimpinan Sekolah, Anda dapat mengaudit tingkat penyelesaian tugas per kelas melalui filter kelas/status serta membuat tugas koordinasi bila diperlukan.",
          aiNote:
            "Edu AI: Data keterlambatan, penolakan revisi, dan progres penilaian tiap tugas juga dirangkum langsung di panel Antrean Beranda.",
          highlights: [
            "Seluruh mutasi pembuatan, penolakan, dan penilaian tugas tercatat dalam AuditLog modul CBT/Penugasan.",
          ],
        },
      ];

    case "/epoin":
      if (persona === "STUDENT") {
        return [
          {
            title: "1. Pantau Poin & Ajukan Banding kalau Keliru",
            badge: `${badgePrefix} • E-Poin`,
            targetSelectors: ['[data-tour="epoin-tabs"]'],
            targetHint: "Cek tab Riwayat & Banding",
            description:
              "Di tab Catatan Poin, kamu bisa cek semua poin prestasi (+) dan pelanggaran (-) yang memengaruhi skor bersihmu. Jika ada catatan pelanggaran yang nggak sesuai, klik tombol 'Ajukan Banding' ya!",
            aiNote:
              "Edu AI: Banding yang kamu kirim bakal ditinjau langsung oleh Wakil Kepala Sekolah Bidang Kesiswaan.",
            highlights: [
              "Kamu juga bisa cetak PDF Rapor Poin resmimu di bagian ringkasan skor.",
            ],
          },
        ];
      }
      if (persona === "TEACHER") {
        return [
          {
            title: "1. Catat Prestasi atau Pelanggaran Siswa",
            badge: `${badgePrefix} • E-Poin`,
            targetSelectors: ['[data-tour="epoin-create-btn"]'],
            targetHint: "Klik + Catat Poin",
            description:
              "Seluruh Bapak/Ibu Guru berwenang mencatat poin prestasi maupun pelanggaran siswa secara langsung melalui tombol '+ Catat Poin'.",
            aiNote:
              "Edu AI: Setiap pencatatan otomatis mengirim notifikasi ke siswa, dan siswa berhak mengajukan banding resmi bila dirasa kurang tepat.",
            highlights: [
              "Gunakan tab 'Inspeksi' dan tombol PDF untuk mencetak Rapor Poin per siswa.",
            ],
          },
          {
            title: "2. Telusuri Sanksi, Kategori & Leaderboard",
            badge: `${badgePrefix} • Pembinaan`,
            targetSelectors: ['[data-tour="epoin-tabs"]'],
            targetHint: "Jelajahi tab pembinaan",
            description:
              "Beralih ke tab lain untuk meninjau daftar Kasus Sanksi (SP), referensi bobot Kategori Poin, dan Leaderboard keaktifan siswa.",
            aiNote:
              "Edu AI: Skor bersih memakai standar perhitungan kanonis yang konsisten dengan Beranda dan Buku Induk.",
            highlights: [
              "Rekap Excel E-Poin multi-sheet tersedia pada menu Laporan & Export.",
            ],
          },
        ];
      }
      return [
        {
          title: "1. Supervisi Antrean Banding & Tindak Lanjut SP",
          badge: `${badgePrefix} • Kesiswaan`,
          targetSelectors: ['[data-tour="epoin-tabs"]', '[data-tour="epoin-create-btn"]'],
          targetHint: "Tinjau tab Antrean & Sanksi SP",
          description:
            "Pimpinan Sekolah dan Admin menggunakan tab 'Antrean Banding' serta 'Kasus Sanksi (SP)' untuk memutus keberatan siswa atas poin guru dan mengesahkan tindak lanjut SP 1–3.",
          aiNote:
            "Edu AI: Putusan persetujuan/penolakan banding langsung menghitung ulang skor bersih siswa serta mengirim notifikasi otomatis.",
          highlights: [
            "Gunakan pencatatan '+ Catat Poin' atau ekspor Excel E-Poin di menu Laporan & Export untuk evaluasi kesiswaan berkala.",
          ],
        },
      ];

    case "/cbt":
      if (persona === "STUDENT") {
        return [
          {
            title: "1. Pilih Ujian atau Ulangan Harian Aktif",
            badge: `${badgePrefix} • CBT / Ujian`,
            targetSelectors: [
              '[data-tour="cbt-student-exams"] button.btn-primary',
              '[data-tour="cbt-student-exams"]',
              '#main-content table',
            ],
            targetHint: "Klik Mulai Ujian pada jadwal aktif",
            description:
              "Cek nama mata pelajaran, jam mulai, dan durasi ujianmu di halaman ini. Saat waktu ujian sudah dibuka, klik tombol mulai untuk masuk ke ruang pengerjaan soal.",
            aiNote:
              "Edu AI: Kalau ujian memakai Ruang & Pengawas, pastikan kamu klik 'Mulai Berbagi Layar' dengan opsi Entire Screen agar soal terbuka.",
            highlights: [
              "Jawabanmu tersimpan otomatis setiap kali memilih opsi—tetap tenang kalau koneksi sempat melambat.",
            ],
          },
        ];
      }
      if (persona === "TEACHER") {
        return [
          {
            title: "1. Kelola Ulangan Harian & Paket Ujian CBT",
            badge: `${badgePrefix} • Evaluasi CBT`,
            targetSelectors: ['[data-tour="cbt-create-btn"]'],
            targetHint: "Klik Buat Ujian",
            description:
              "Bapak/Ibu Guru berwenang membuat paket Ulangan Harian untuk mata pelajaran yang diampu melalui tombol 'Buat Ujian', termasuk mengimpor butir soal serta membuka ulang ujian yang telah ditutup.",
            aiNote:
              "Edu AI: Hasil nilai ulangan harian otomatis terlapor ke Wakil Kepala Sekolah Bidang Kurikulum.",
            highlights: [
              "Buka tab 'Hasil & Penilaian Esai' untuk menilai uraian esai dan mengunduh PDF rekap nilai.",
            ],
          },
          {
            title: "2. Akses Dashboard Pengawasan Ruang (Proctoring)",
            badge: `${badgePrefix} • Pengawas`,
            targetSelectors: ['[data-tour="cbt-proctoring-link"]'],
            targetHint: "Klik Ruang & Pengawas",
            description:
              "Jika Bapak/Ibu ditugaskan mengawasi Event Ujian Besar, klik tombol 'Ruang & Pengawas' untuk membuka grid pengawasan 6×6 ruang ujian tugas Anda.",
            aiNote:
              "Edu AI: Guru pengawas hanya dapat memantau ruang yang secara resmi ditetapkan oleh Wakil Kurikulum.",
            highlights: [
              "Tersedia pemantauan status koneksi, perpindahan tab, catatan pengawas, dan berbagi layar adaptif.",
            ],
          },
        ];
      }
      return [
        {
          title: "1. Tata Kelola Event Ujian & Reset Sesi Peserta",
          badge: `${badgePrefix} • Pengendalian CBT`,
          targetSelectors: ['[data-tour="cbt-create-btn"]', '[data-tour="cbt-proctoring-link"]'],
          targetHint: "Kelola Ujian atau Ruang Proctoring",
          description:
            "Pimpinan Kurikulum dan Admin mengendalikan penjadwalan Ujian Besar, mengaudit Laporan Ulangan Harian dari seluruh guru mapel, serta membuka kembali atau mereset sesi peserta bila terjadi kendala teknis.",
          aiNote:
            "Edu AI: Untuk pembagian ruang maks. 36 siswa dan penugasan guru pengawas anti-bentrok, lanjutkan ke menu 'Ruang & Pengawas'.",
          highlights: [
            "Ekspor hasil CBT resmi tersedia dalam format PDF maupun Excel.",
          ],
        },
      ];

    case "/cbt/proctoring":
      return persona === "TEACHER"
        ? [
            {
              title: "1. Buka Ruang Pengawasan Tugas Bapak/Ibu",
              badge: `${badgePrefix} • Ruang & Pengawas`,
              targetSelectors: ['#main-content a[href*="/cbt/proctoring/rooms/"]', '#main-content button.btn-primary'],
              targetHint: "Masuk ke Dashboard Grid 6×6",
              description:
                "Halaman ini menampilkan hanya ruang ujian yang ditugaskan kepada Bapak/Ibu. Klik untuk masuk ke dashboard pemantauan grid 6×6 (maksimal 36 peserta per ruang).",
              aiNote:
                "Edu AI: Klik salah satu kotak siswa di dalam ruang untuk menaikkan resolusi layar fokus serta memberi catatan atau tanda flag pemeriksaan.",
              highlights: [
                "Koneksi siswa terputus tidak otomatis dianggap pelanggaran—evaluasi selalu dilakukan oleh pengawas.",
              ],
            },
          ]
        : [
            {
              title: "1. Pengaturan Event Ujian, Alokasi Ruang & Anti-Bentrok",
              badge: `${badgePrefix} • Proctoring`,
              targetSelectors: ['#main-content button.btn-primary', '#main-content form'],
              targetHint: "Buat Event, Alokasi & PDF Jadwal",
              description:
                "Wakil Kepala Sekolah Bidang Kurikulum dan Admin membuat Event Ujian Besar, menetapkan ruang (kapasitas dijaga database maks. 36 peserta), menjalankan auto-alokasi bebas duplikasi, serta menugaskan pengawas tanpa jadwal bentrok.",
              aiNote:
                "Edu AI: Unduh jadwal pengawas dan daftar ruang resmi dalam format PDF langsung dari panel detail event.",
              highlights: [
                "Akses melihat layar peserta hanya diberikan kepada pengawas yang terdaftar aktif pada ruang terkait.",
              ],
            },
          ];

    case "/erapor":
      if (persona === "STUDENT") {
        return [
          {
            title: "1. Cek & Unduh PDF E-Rapor Kamu",
            badge: `${badgePrefix} • E-Rapor`,
            targetSelectors: ['#main-content table', '#main-content a, #main-content button'],
            targetHint: "Klik tombol PDF di baris rapormu",
            description:
              "Halaman ini khusus menampilkan daftar E-Rapor milikmu per semester beserta nilai rata-rata dan tombol unduh PDF resmi.",
            aiNote:
              "Edu AI: Rapor berstatus 'Diterbitkan (PUBLISHED)' sudah dilengkapi catatan dari guru mapel serta tanda tangan resmi Wali Kelas dan Kepala Sekolah.",
            highlights: [
              "Simpan PDF rapormu untuk arsip belajar maupun konsultasi dengan orang tua.",
            ],
          },
        ];
      }
      if (persona === "TEACHER") {
        return [
          {
            title: "1. Input Nilai, Catatan Mapel & Materi Bulanan",
            badge: `${badgePrefix} • E-Rapor`,
            targetSelectors: ['#main-content [role="tablist"]', '[data-tour="erapor-generate-btn"]'],
            targetHint: "Pilih tab Input Nilai atau Materi Excel",
            description:
              "Bapak/Ibu Guru menggunakan tab 'Input Nilai & Catatan Mapel' untuk memasukkan nilai dan deskripsi capaian siswa di kelas ampu, serta tab 'Materi Bulanan (Excel)' untuk menyimpan unggahan materi pembelajaran bulanan.",
            aiNote:
              "Edu AI: Wali Kelas juga dapat mengunggah tanda tangan digitalnya pada tab Template & TTD sesuai penugasan semester aktif.",
            highlights: [
              "Nilai tersimpan otomatis sebagai draf sebelum Wali Kelas/Wakasek menerbitkan rapor.",
            ],
          },
        ];
      }
      return [
        {
          title: "1. Generate Rapor Kelas, Template & Pengesahan TTD",
          badge: `${badgePrefix} • Tata Kelola E-Rapor`,
          targetSelectors: ['[data-tour="erapor-generate-btn"]', '#main-content [role="tablist"]'],
          targetHint: "Klik Generate Rapor atau atur Template",
          description:
            "Pimpinan Kurikulum dan Admin mengatur komponen bobot nilai, mengunggah template E-Rapor sekolah, mengelola event Wali Kelas tiap tahun ajaran, mengunggah tanda tangan Kepala Sekolah, serta memvalidasi penerbitan rapor.",
          aiNote:
            "Edu AI: Pastikan seluruh guru mapel telah menuntaskan input nilai & materi bulanan sebelum menekan 'Terbitkan Rapor'.",
          highlights: [
            "PDF E-Rapor otomatis menggabungkan nilai mapel, rekap absensi, E-Poin kanonis, dan tanda tangan resmi.",
          ],
        },
      ];

    case "/esurat":
      if (persona === "STUDENT") {
        return [
          {
            title: "1. Lihat & Unduh Surat Resmi untuk Kamu",
            badge: `${badgePrefix} • E-Surat`,
            targetSelectors: ['#main-content input[type="search"]', '#main-content table'],
            targetHint: "Cari surat & klik tombol PDF",
            description:
              "Di sini cuma tampil surat resmi dari sekolah yang memang ditujukan buat kamu (seperti Surat Keterangan Siswa Aktif). Cukup ketik perihal surat lalu klik tombol PDF untuk mengunduhnya.",
            aiNote:
              "Edu AI: Seluruh surat resmi sudah memakai kop dan penomoran sekolah yang sah.",
            highlights: [
              "Butuh surat keterangan baru? Kamu bisa mengajukan permohonannya ke Staf Tata Usaha sekolah.",
            ],
          },
        ];
      }
      return [
        {
          title: "1. Penerbitan Surat Resmi & Template Dinamis",
          badge: `${badgePrefix} • Administrasi E-Surat`,
          targetSelectors: ['[data-tour="esurat-create-btn"]', '#main-content [role="tablist"]'],
          targetHint: "Klik Buat / Terbitkan Surat",
          description:
            "Gunakan tombol 'Buat / Terbitkan Surat' untuk menyusun surat resmi berkop SMK Nusantara Jakarta lengkap dengan pratinjau langsung dan integrasi otomatis biodata siswa atau sanksi E-Poin.",
          aiNote:
            "Edu AI: Gunakan tab 'Template Surat' untuk menyiapkan format baku memakai placeholder {{studentName}}, {{nis}}, {{className}}, {{spLevel}}, dan {{date}}.",
          highlights: [
            "Setiap penerbitan dan ekspor PDF tercatat dalam AuditLog administrasi sekolah.",
          ],
        },
      ];

    case "/ai":
      return [
        {
          title: "1. Gunakan Tab Asisten AI & Voice Note",
          badge: `${badgePrefix} • EduCore AI`,
          targetSelectors: ['[aria-label="Navigasi ruang kerja EduCore AI"]', '#main-content header'],
          targetHint: "Pilih Asisten AI atau Riwayat Aktivitas",
          description:
            persona === "TEACHER"
              ? "Tanyakan analisis absensi kelas, rekap E-Poin, pencarian siswa/guru, atau aktifkan Agent Mode di kolom ketik untuk menyusun E-Jurnal mingguan secara otomatis. Hasil selalu bersumber dari tool database terverifikasi."
              : "Gunakan EduCore AI untuk analisis lintas kelas, deteksi anomali kehadiran, perbandingan performa, hingga penyiapan draf surat/pengumuman resmi sekolah dengan validasi tool database.",
          aiNote:
            "Edu AI: Klik 'Proses Penalaran' pada setiap jawaban untuk memverifikasi daftar tool database yang dijalankan di balik layar.",
          highlights: [
            "Riwayat chat di panel kiri bersifat privat per akun, sementara audit penuh dapat dipantau Administrator pada Monitor Server.",
          ],
        },
      ];

    case "/ejournal":
      return [
        {
          title: "1. Catat Jurnal Pembelajaran & Ekspor PDF",
          badge: `${badgePrefix} • E-Jurnal`,
          targetSelectors: [
            '[data-tour="ejournal-create-btn"]',
            '[data-tour="ejournal-pdf-btn"]',
            '[data-tour="ejournal-filters"]',
            '#main-content table',
          ],
          targetHint:
            persona === "TEACHER"
              ? "Tulis jurnal atau unduh PDF"
              : "Saring jurnal & unduh PDF",
          description:
            persona === "STUDENT"
              ? "Sebagai Pengurus Kelas aktif, kamu membantu guru mencatat ringkasan kegiatan KBM harian kelasmu di halaman ini."
              : persona === "TEACHER"
                ? "Bapak/Ibu Guru mencatat tanggal KBM, kelas, mapel, materi pokok, serta refleksi pembelajaran, lalu mengunduh rekap PDF E-Jurnal resmi."
                : "Pantau keterisian jurnal KBM seluruh kelas dan mata pelajaran, saring per rentang tanggal, serta unduh laporan PDF berkop sekolah.",
          aiNote:
            "Edu AI: Bapak/Ibu Guru juga dapat menyusun draf jurnal mingguan melalui Agent Mode EduCore AI sesuai jadwal mengajar aktual.",
          highlights: [
            "Absensi harian akhir pekan (Sabtu/Minggu) dikecualikan agar catatan tetap rapi.",
          ],
        },
      ];

    case "/classes":
      return [
        {
          title: "1. Kelola Kelas, Roster & Pengurus Kelas",
          badge: `${badgePrefix} • Manajemen Kelas`,
          targetSelectors: [
            '#main-content button.btn-primary',
            '#main-content a[href*="/pdf"]',
            '#main-content button.btn-secondary',
            '#main-content table',
            '#main-content .glass-panel',
          ],
          targetHint: "Pilih kelas / atur pengurus",
          description:
            persona === "STUDENT"
              ? "Lihat daftar anggota kelasmu serta susunan Pengurus Kelas resmi (Ketua, Wakil, Sekretaris, Bendahara) yang ditetapkan oleh Wali Kelas."
              : roleCode === "WAKIL_KEPALA_SEKOLAH"
                ? "Bapak/Ibu Wakil Kepala Sekolah dapat melakukan audit read-only daftar kelas, wali kelas, struktur pengurus kelas, serta mencetak PDF Roster Kelas."
                : "Kelola struktur rombel, penetapan Pengurus Kelas oleh Wali Kelas/Admin, keterhubungan jadwal mengajar, serta ekspor PDF Roster Kelas.",
          aiNote:
            "Edu AI: Pengurus kelas yang ditetapkan di sini otomatis tampil di Beranda para Guru dan Pimpinan Sekolah.",
          highlights: [
            "Gunakan tombol Ekspor PDF Roster untuk mencetak daftar siswa resmi per kelas.",
          ],
        },
      ];

    case "/students":
      return [
        {
          title: "1. Direktori Siswa, Import Excel & Cetak PDF",
          badge: `${badgePrefix} • Data Siswa`,
          targetSelectors: ['#main-content button.btn-primary', '#main-content input[type="search"]'],
          targetHint: "Cari, tambah, atau import Excel siswa",
          description:
            "Kelola biodata lengkap peserta didik, saring per kelas/status aktif, lakukan import massal dari Excel, serta unduh PDF Direktori maupun Profil Individu siswa.",
          aiNote:
            "Edu AI: Perubahan penempatan kelas di sini langsung tersinkron ke Absensi Digital, Tugas Siswa, E-Poin, CBT, dan E-Rapor.",
          highlights: [
            "Klik baris atau detail siswa untuk meninjau profil wali murid serta riwayat lengkapnya.",
          ],
        },
      ];

    case "/teachers":
      return [
        {
          title: "1. Direktori PTK & Jadwal Penugasan Mengajar",
          badge: `${badgePrefix} • Data Guru & Staf`,
          targetSelectors: ['#main-content button.btn-primary', '#main-content table'],
          targetHint: "Atur guru & jadwal mapel",
          description:
            "Kelola data kepegawaian Guru & Staf TU/TAS, tetapkan Wali Kelas, atur slot hari & jam penugasan mengajar, serta cetak PDF direktori PTK.",
          aiNote:
            "Edu AI: Jadwal mengajar yang Anda tetapkan di sini langsung mengaktifkan tombol cepat di Beranda Guru & Absensi Digital.",
          highlights: [
            "Halaman ini terlindungi khusus otoritas Admin, Wakil Kepala Sekolah, dan Staf TU.",
          ],
        },
      ];

    case "/buku-induk":
      return [
        {
          title: "1. Arsip Permanen & Cetak PDF Buku Induk",
          badge: `${badgePrefix} • Buku Induk`,
          targetSelectors: [
            '[data-tour="buku-induk-snapshot-btn"]',
            '[data-tour="buku-induk-filters"]',
            '#main-content table',
            '#main-content input',
          ],
          targetHint: "Cari arsip siswa atau buat snapshot",
          description:
            "Telusuri riwayat permanen peserta didik lintas semester, perbarui snapshot nilai & kehadiran, lalu cetak PDF Buku Induk resmi.",
          aiNote:
            "Edu AI: Rekap poin E-Poin pada Buku Induk memakai formula kanonis yang identik dengan Beranda.",
          highlights: [
            "Memuat data identitas, catatan kehadiran, E-Poin, dan nilai rapor tiap semester.",
          ],
        },
      ];

    case "/reports":
      return [
        {
          title: "1. Unduh Laporan Excel Multi-Sheet & CSV",
          badge: `${badgePrefix} • Laporan & Export`,
          targetSelectors: ['#main-content button.btn-primary', '#main-content select'],
          targetHint: "Pilih modul lalu Ekspor",
          description:
            "Pilih modul (`E-Poin`, `Absensi`, `CBT`, `E-Rapor`, `Buku Induk`, `Siswa`) beserta format XLSX/CSV untuk menghasilkan laporan terklasifikasi siap cetak/audit.",
          aiNote:
            "Edu AI: Ekspor XLSX Absensi & E-Poin menghasilkan 2 sheet rapi lengkap dengan ringkasan klasifikasi dan auto-filter.",
          highlights: [
            "Riwayat berkas hasil ekspor tersedia di tabel daftar di bawahnya.",
          ],
        },
      ];

    case "/notifications":
      return [
        {
          title: "1. Kotak Masuk Real-Time & Pengumuman Sekolah",
          badge: `${badgePrefix} • Notifikasi`,
          targetSelectors: [
            '[data-tour="notifications-tabs"]',
            '[data-tour="notifications-create-btn"]',
            '#main-content button.btn-primary',
            '#main-content ul',
          ],
          targetHint: "Pilih tab notifikasi atau pengumuman",
          description:
            persona === "STUDENT"
              ? "Cek seluruh pemberitahuan masuk buat kamu (tugas baru, nilai, revisi, status surat izin, E-Poin) dan pengumuman resmi sekolah di tab sebelah."
              : "Pantau notifikasi pekerjaan secara real-time serta lihat atau terbitkan pengumuman sekolah sesuai kewenangan jabatan Anda.",
          aiNote:
            "Edu AI: Otoritas penerbitan pengumuman mengikuti hierarki sekolah agar pesan resmi tetap tervalidasi.",
          highlights: [
            "Klik salah satu item notifikasi untuk langsung melompat ke halaman modul terkait.",
          ],
        },
      ];

    case "/profile":
      return [
        {
          title:
            persona === "STUDENT"
              ? "1. Latih 3 Pose Wajah Vermuk & Ganti Kata Sandi"
              : "1. Identitas Akun & Ubah Kata Sandi",
          badge: `${badgePrefix} • Profil Saya`,
          targetSelectors:
            persona === "STUDENT"
              ? [
                  '[data-tour="profile-face-wizard"]',
                  '[data-tour="profile-tabs"]',
                  '[data-tour="profile-password-form"]',
                  '#main-content dl',
                ]
              : [
                  '[data-tour="profile-tabs"]',
                  '[data-tour="profile-password-form"]',
                  '#main-content dl',
                  '#main-content form',
                ],
          targetHint:
            persona === "STUDENT"
              ? "Daftarkan 3 pose wajah & keamanan akun"
              : "Tab Profil & Keamanan (Ubah Sandi)",
          description:
            persona === "STUDENT"
              ? "Pastikan kamu mendaftarkan 3 pose wajah (Depan, Samping Kiri, Samping Kanan) dengan cahaya jelas di sini agar absensi Vermuk-mu selalu berhasil."
              : "Periksa informasi jabatan dan akun Anda, serta lakukan pembaruan kata sandi secara berkala untuk menjaga keamanan akses.",
          aiNote:
            "Edu AI: Anda juga dapat mengubah mode Terang/Gelap dan 5 tema aksen melalui ikon palet di Topbar atas.",
          highlights: [
            "Perubahan password langsung mengamankan sesi aktif akun Anda.",
          ],
        },
      ];

    case "/users":
      return [
        {
          title: "1. Manajemen Akun RBAC & Import Massal Excel",
          badge: `${badgePrefix} • User & Role`,
          targetSelectors: ['#main-content button.btn-primary', '#main-content button.btn-secondary'],
          targetHint: "Tambah / Import User Excel",
          description:
            "Kelola seluruh akun pengguna (`SISWA`, `GURU`, `STAF_TU`, `PEMBINA_ESKUL`, `WAKIL_KEPALA_SEKOLAH`, `ADMIN`), reset kata sandi, atau unggah akun massal melalui template Excel multi-role.",
          aiNote:
            "Edu AI: Setiap reset kata sandi otomatis mencabut seluruh sesi JWT aktif akun tersebut demi keamanan.",
          highlights: [
            "Gunakan dialog Import Massal untuk drag-and-drop file Excel tervalidasi.",
          ],
        },
      ];

    case "/settings":
      return [
        {
          title: "1. Identitas Sekolah, Semester & Radius GPS Vermuk",
          badge: `${badgePrefix} • Pengaturan Inti`,
          targetSelectors: ['#main-content button.btn-primary', '#main-content form'],
          targetHint: "Simpan konfigurasi sekolah",
          description:
            "Atur profil SMK Nusantara Jakarta, aktivasi Tahun Ajaran & Semester aktif, koordinat titik pusat & radius GPS absensi siswa, serta tinjau riwayat AuditLog.",
          aiNote:
            "Edu AI: Perubahan pada pengaturan sekolah langsung diterapkan di Beranda, Kop PDF, dan validasi geofence absensi.",
          highlights: [
            "Halaman ini dibatasi khusus untuk Administrator dan Staf Tata Usaha.",
          ],
        },
      ];

    case "/settings/duty-events":
      return [
        {
          title: "1. Delegasi Event Piket Guru Berbatas Waktu",
          badge: `${badgePrefix} • Event Piket`,
          targetSelectors: ['#main-content button.btn-primary', '#main-content form'],
          targetHint: "Buat Event Piket Guru",
          description:
            "Wakil Kepala Sekolah dan Admin menetapkan jadwal Event Piket beserta penugasan Guru sebagai Guru Piket sementara tanpa menambah role permanen baru.",
          aiNote:
            "Edu AI: Guru yang ditugaskan otomatis memperoleh hak akses panel Piket di Absensi Digital selama rentang waktu event aktif.",
          highlights: [
            "Hak piket otomatis berakhir begitu durasi event selesai atau dinonaktifkan.",
          ],
        },
      ];

    case "/server-monitor":
      return [
        {
          title: "1. Kesehatan API, Saklar Agent Mode & Audit AI",
          badge: `${badgePrefix} • Monitor Server`,
          targetSelectors: ['#main-content button.btn-primary', '#main-content [role="switch"]'],
          targetHint: "Atur Agent Mode atau Jalankan Probe",
          description:
            "Administrator memantau status kesehatan endpoint API, pemakaian kuota token harian EduCore-AI, peringatan query berisiko, saklar aktivasi Agent Mode per role, serta arsip penuh sesi AI.",
          aiNote:
            "Edu AI: Sesi percakapan yang disembunyikan pengguna tetap tercatat lengkap di sini dengan penanda auditedHiddenFlag.",
          highlights: [
            "Khusus otoritas Administrator Sistem.",
          ],
        },
      ];

    default:
      return getStepsForHome(roleCode, hasClassOfficer);
  }
}

interface DashboardOnboardingGuideProps {
  userId?: string;
  roleCode?: RoleCode;
  displayName?: string;
  hasClassOfficer?: boolean;
}

export function DashboardOnboardingGuide({
  userId,
  roleCode,
  displayName,
  hasClassOfficer = false,
}: DashboardOnboardingGuideProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [showVideo, setShowVideo] = useState(false);
  const [muted, setMuted] = useState(true);
  const [targetRect, setTargetRect] = useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = useState({ width: 1280, height: 800 });
  const [cardHeight, setCardHeight] = useState(330);
  const [modalBlocking, setModalBlocking] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const lastScrolledTargetRef = useRef<{ key: string; el: HTMLElement | null }>({
    key: "",
    el: null,
  });
  const lastAutoScrollAtRef = useRef<number>(0);

  const normalizedRoute = normalizeGuideRoute(pathname);
  const storageKey =
    userId && roleCode
      ? `educore_guide_v4_${userId}_${roleCode}_${normalizedRoute}`
      : null;

  useEffect(() => {
    setStepIdx(0);
    setShowVideo(false);
    lastScrolledTargetRef.current = { key: "", el: null };
    if (!storageKey) return;
    try {
      const done = window.localStorage.getItem(storageKey);
      if (!done) {
        setClosing(false);
        setOpen(true);
      } else {
        setOpen(false);
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, [storageKey, normalizedRoute]);

  useEffect(() => {
    const onManualOpen = () => {
      lastScrolledTargetRef.current = { key: "", el: null };
      setStepIdx(0);
      setClosing(false);
      setOpen(true);
    };
    window.addEventListener("educore:open-onboarding", onManualOpen);
    return () => window.removeEventListener("educore:open-onboarding", onManualOpen);
  }, []);

  const steps = getStepsForPage(pathname, roleCode, hasClassOfficer);
  const current = steps[stepIdx] ?? steps[0]!;
  const isLast = stepIdx >= steps.length - 1;
  const persona = getPersona(roleCode);

  const dismiss = useCallback(() => {
    if (storageKey) {
      try {
        window.localStorage.setItem(storageKey, new Date().toISOString());
      } catch {
        // Ignore storage errors
      }
    }
    setClosing(true);
    setTimeout(() => {
      setOpen(false);
      setClosing(false);
    }, 180);
  }, [storageKey]);

  // Allow pressing Escape to skip tutorial at any time
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, dismiss]);

  // Locate & track the focused DOM element for spotlight cutout + blurred surroundings
  const measureTarget = useCallback(
    (allowScroll = false) => {
      if (typeof window === "undefined") return;
      setViewport((prev) =>
        prev.width === window.innerWidth && prev.height === window.innerHeight
          ? prev
          : { width: window.innerWidth, height: window.innerHeight },
      );

      const selectors = current.targetSelectors ?? [];
      let found: HTMLElement | null = null;
      for (const sel of selectors) {
        try {
          const candidates = Array.from(document.querySelectorAll<HTMLElement>(sel));
          const visible = candidates.find((el) => {
            const rect = el.getBoundingClientRect();
            return rect.width > 8 && rect.height > 8;
          });
          if (visible) {
            found = visible;
            break;
          }
        } catch {
          // Ignore invalid selector edge cases
        }
      }

      if (!found) {
        setTargetRect((prev) => (prev === null ? prev : null));
        return;
      }

      const stepKey = `${normalizedRoute}:${stepIdx}`;
      const r = found.getBoundingClientRect();
      const targetChanged =
        lastScrolledTargetRef.current.key !== stepKey ||
        lastScrolledTargetRef.current.el !== found;
      const nowMs = Date.now();
      const isTallTarget = r.height > window.innerHeight * 0.48;
      const inComfortBand = isTallTarget
        ? r.top >= 84 && r.top <= 168
        : r.top >= 88 && r.bottom <= window.innerHeight - 100;

      if (
        allowScroll &&
        targetChanged &&
        nowMs - lastAutoScrollAtRef.current > 350
      ) {
        lastScrolledTargetRef.current = { key: stepKey, el: found };
        if (!inComfortBand) {
          lastAutoScrollAtRef.current = nowMs;
          try {
            found.style.scrollMarginTop = "92px";
            found.style.scrollMarginBottom = "92px";
            if (typeof found.scrollIntoView === "function") {
              found.scrollIntoView({
                behavior: "smooth",
                block: isTallTarget ? "start" : "center",
                inline: "nearest",
              });
            }
          } catch {
            // Ignore scroll edge cases
          }
        }
      }

      const rect = found.getBoundingClientRect();
      const pad = 8;
      const top = Math.round(Math.max(4, rect.top - pad));
      const left = Math.round(Math.max(4, rect.left - pad));
      const right = Math.round(Math.min(window.innerWidth - 4, rect.right + pad));
      const bottom = Math.round(Math.min(window.innerHeight - 4, rect.bottom + pad));
      const nextWidth = Math.max(0, right - left);
      const nextHeight = Math.max(0, bottom - top);

      setTargetRect((prev) =>
        prev &&
        prev.top === top &&
        prev.left === left &&
        prev.width === nextWidth &&
        prev.height === nextHeight
          ? prev
          : {
              top,
              left,
              width: nextWidth,
              height: nextHeight,
            },
      );
      if (cardRef.current && cardRef.current.offsetHeight > 0) {
        const nextCardH = cardRef.current.offsetHeight;
        setCardHeight((prev) => (prev === nextCardH ? prev : nextCardH));
      }
    },
    [current.targetSelectors, normalizedRoute, stepIdx],
  );

  useEffect(() => {
    if (!open) {
      setTargetRect(null);
      setModalBlocking(false);
      return;
    }

    const checkDialogOpen = () => {
      const hasDialog = Boolean(document.querySelector('[role="dialog"]'));
      setModalBlocking((prev) => (prev === hasDialog ? prev : hasDialog));
    };
    checkDialogOpen();

    lastScrolledTargetRef.current = { key: "", el: null };
    const initialTimer = window.setTimeout(() => measureTarget(true), 80);
    const settleTimer1 = window.setTimeout(() => measureTarget(false), 320);
    const settleTimer2 = window.setTimeout(() => measureTarget(true), 680);

    let rafId = 0;
    const scheduleMeasure = () => {
      checkDialogOpen();
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => measureTarget(false));
    };

    const scheduleDelayedScrollMeasure = () => {
      checkDialogOpen();
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        const needsFirstTarget = !lastScrolledTargetRef.current.key;
        measureTarget(needsFirstTarget);
      });
    };

    window.addEventListener("resize", scheduleMeasure);
    window.addEventListener("scroll", scheduleMeasure, true);
    const mainRoot = document.getElementById("main-content");
    const observer = new MutationObserver(scheduleDelayedScrollMeasure);
    if (mainRoot) {
      observer.observe(mainRoot, { childList: true, subtree: true });
    }
    const bodyModalObserver = new MutationObserver(checkDialogOpen);
    bodyModalObserver.observe(document.body, { childList: true, subtree: false });

    return () => {
      window.clearTimeout(initialTimer);
      window.clearTimeout(settleTimer1);
      window.clearTimeout(settleTimer2);
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", scheduleMeasure);
      window.removeEventListener("scroll", scheduleMeasure, true);
      observer.disconnect();
      bodyModalObserver.disconnect();
    };
  }, [open, measureTarget]);

  if (!open || modalBlocking) return null;

  // Compute safe popover coordinates right near the spotlight target (never overlapping it)
  const cardWidth = Math.min(430, Math.max(300, viewport.width - 24));
  const estCardHeight = Math.min(
    Math.max(cardHeight, current.hasVideoToggle && showVideo ? 430 : 310),
    viewport.height - 32,
  );
  let cardTop = 88;
  let cardLeft = Math.max(12, Math.round((viewport.width - cardWidth) / 2));
  let cardMaxHeight = Math.max(220, viewport.height - 32);

  if (targetRect && viewport.width >= 640) {
    const spaceBelow = viewport.height - (targetRect.top + targetRect.height);
    const spaceAbove = targetRect.top;
    const spaceRight = viewport.width - (targetRect.left + targetRect.width);
    const spaceLeft = targetRect.left;

    if (spaceBelow >= estCardHeight + 20) {
      cardTop = targetRect.top + targetRect.height + 16;
      cardLeft = Math.min(
        Math.max(12, targetRect.left),
        viewport.width - cardWidth - 12,
      );
      cardMaxHeight = Math.max(220, spaceBelow - 24);
    } else if (spaceAbove >= estCardHeight + 38) {
      cardTop = Math.max(12, targetRect.top - estCardHeight - 36);
      cardLeft = Math.min(
        Math.max(12, targetRect.left),
        viewport.width - cardWidth - 12,
      );
      cardMaxHeight = Math.max(220, spaceAbove - 40);
    } else if (spaceLeft >= cardWidth + 24) {
      cardLeft = targetRect.left - cardWidth - 16;
      cardTop = Math.min(
        Math.max(16, targetRect.top),
        viewport.height - estCardHeight - 16,
      );
    } else if (spaceRight >= cardWidth + 24) {
      cardLeft = targetRect.left + targetRect.width + 16;
      cardTop = Math.min(
        Math.max(16, targetRect.top),
        viewport.height - estCardHeight - 16,
      );
    } else if (spaceBelow >= spaceAbove && spaceBelow >= 180) {
      cardTop = targetRect.top + targetRect.height + 14;
      cardLeft = Math.min(
        Math.max(12, targetRect.left),
        viewport.width - cardWidth - 12,
      );
      cardMaxHeight = Math.max(170, spaceBelow - 22);
    } else if (spaceAbove >= 180) {
      cardMaxHeight = Math.max(170, spaceAbove - 22);
      cardTop = Math.max(12, targetRect.top - cardMaxHeight - 14);
      cardLeft = Math.min(
        Math.max(12, targetRect.left),
        viewport.width - cardWidth - 12,
      );
    } else {
      cardTop = Math.max(16, viewport.height - estCardHeight - 16);
      cardLeft = Math.max(12, viewport.width - cardWidth - 16);
    }
  } else if (targetRect) {
    // Mobile placement: place cleanly at bottom or top away from spotlight target
    cardTop =
      targetRect.top > viewport.height * 0.48
        ? 16
        : Math.max(16, viewport.height - estCardHeight - 16);
    cardLeft = Math.max(12, Math.round((viewport.width - cardWidth) / 2));
  } else if (normalizedRoute === "/ai") {
    // Keep /ai composer + Send button completely clear if no target mounted yet
    cardTop = 76;
    cardLeft = Math.max(12, Math.round((viewport.width - cardWidth) / 2));
  }

  const progressPct = Math.round(((stepIdx + 1) / steps.length) * 100);
  const cutoutRight = targetRect ? targetRect.left + targetRect.width : 0;
  const cutoutBottom = targetRect ? targetRect.top + targetRect.height : 0;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[60]"
      role="region"
      aria-label="Tutorial Fokus EduCore Suite"
    >
      {/* Blurred Spotlight Surroundings: single contiguous cutout with zero seams */}
      {targetRect ? (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 bg-slate-950/45 backdrop-blur-[5px] transition-opacity duration-200"
            style={{
              clipPath: `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${targetRect.left}px ${targetRect.top}px, ${targetRect.left}px ${cutoutBottom}px, ${cutoutRight}px ${cutoutBottom}px, ${cutoutRight}px ${targetRect.top}px, ${targetRect.left}px ${targetRect.top}px)`,
            }}
          />

          {/* Crisp Glow Frame around the target element */}
          <div
            aria-hidden="true"
            className="pointer-events-none fixed rounded-2xl border-2 border-[var(--accent)] shadow-[0_0_0_4px_var(--accent-soft),0_0_28px_var(--accent-glow)]"
            style={{
              top: `${targetRect.top}px`,
              left: `${targetRect.left}px`,
              width: `${targetRect.width}px`,
              height: `${targetRect.height}px`,
            }}
          >
            <span
              className={cn(
                "absolute right-0 inline-flex max-w-[280px] items-center gap-1 truncate rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-[10px] font-bold text-white shadow-md",
                targetRect.top >= 36 ? "-top-7" : "-bottom-7",
              )}
            >
              <MousePointerClick className="h-3 w-3" />
              {current.targetHint ?? "Fokus langkah ini"}
            </span>
          </div>
        </>
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 bg-slate-950/35 backdrop-blur-[4px] transition-opacity duration-300"
        />
      )}

      {/* Interactive Tutorial Card */}
      <aside
        ref={cardRef}
        aria-label="Panduan Interaktif EduCore Suite"
        style={{
          top: `${cardTop}px`,
          left: `${cardLeft}px`,
          width: `${cardWidth}px`,
          maxHeight: `${cardMaxHeight}px`,
        }}
        className={cn(
          "pointer-events-auto fixed overflow-y-auto rounded-3xl border border-[var(--glass-border)] bg-[var(--glass-bg-modal)] shadow-2xl backdrop-blur-2xl transition-opacity duration-150",
          closing ? "animate-blow-out" : "animate-blow-in",
        )}
      >
        {/* Top Progress Bar (UserGuiding-inspired) */}
        <div className="h-1.5 w-full bg-[var(--accent-soft)]">
          <div
            className="h-full bg-[var(--accent)] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-2.5 border-b border-[var(--border-default)] px-4 pt-3.5 pb-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={cn(
                "inline-flex size-9 shrink-0 items-center justify-center rounded-2xl text-white shadow-sm",
                persona === "STUDENT"
                  ? "bg-sky-600"
                  : persona === "TEACHER"
                    ? "bg-[var(--accent)]"
                    : "bg-slate-800 dark:bg-[var(--accent)]",
              )}
            >
              {persona === "STUDENT" ? (
                <Sparkles className="h-4 w-4" />
              ) : (
                <Compass className="h-4 w-4" />
              )}
            </span>
            <div className="min-w-0">
              <p className="truncate text-[10px] font-bold uppercase tracking-wider text-[var(--accent)]">
                {current.badge} • {stepIdx + 1}/{steps.length}
                {displayName && stepIdx === 0 ? ` • ${displayName}` : ""}
              </p>
              <h2 className="font-display text-sm font-extrabold leading-snug text-[var(--text-primary)]">
                {current.title}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={dismiss}
            aria-label="Tutup panduan"
            title="Lewati tutorial (Esc)"
            className="shrink-0 rounded-full p-1.5 text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div key={`${normalizedRoute}-${stepIdx}`} className="animate-blow-in space-y-2.5 p-4">
          <p className="text-xs leading-relaxed text-[var(--text-primary)]">
            {current.description}
          </p>

          <div className="rounded-2xl border border-[var(--accent)]/25 bg-[var(--accent-soft)]/70 p-3">
            <p className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--accent)]">
              <Bot className="h-3.5 w-3.5 shrink-0" />
              Catatan Edu AI
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-primary)]">
              {current.aiNote}
            </p>
          </div>

          {current.highlights.length > 0 && (
            <ul className="space-y-1.5 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/65 p-3">
              {current.highlights.map((item, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2 text-[11px] leading-relaxed text-[var(--text-secondary)]"
                >
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}

          {current.hasVideoToggle && (
            <div>
              {!showVideo ? (
                <button
                  type="button"
                  onClick={() => setShowVideo(true)}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--accent)] hover:underline"
                >
                  <Play className="h-3 w-3" />
                  Putar Video Pengantar Edu AI
                </button>
              ) : (
                <div className="animate-blow-in relative overflow-hidden rounded-2xl border border-[var(--border-default)] bg-slate-950">
                  <video
                    ref={videoRef}
                    src="/videos/educore-onboarding.mp4"
                    autoPlay
                    loop
                    muted={muted}
                    playsInline
                    className="h-32 w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setMuted((m) => !m)}
                    className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-full bg-black/75 px-2.5 py-1 text-[10px] font-semibold text-white"
                  >
                    {muted ? (
                      <>
                        <VolumeX className="h-3 w-3" />
                        Suara
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3 w-3" />
                        Bisukan
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-default)] bg-[var(--bg-subtle)]/40 px-4 py-3">
          <button
            type="button"
            onClick={dismiss}
            className="rounded-full px-3 py-1.5 text-[11px] font-semibold text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            Lewati Tutorial
          </button>

          <div className="flex items-center gap-1.5">
            {current.href && current.href !== normalizedRoute && (
              <button
                type="button"
                onClick={() => {
                  dismiss();
                  router.push(current.href!);
                }}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
              >
                <ExternalLink className="h-3 w-3" />
                {current.hrefLabel ?? "Buka"}
              </button>
            )}
            {stepIdx > 0 && (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border-default)] bg-[var(--bg-surface-solid)] px-3 py-1.5 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
              >
                <ArrowLeft className="h-3 w-3" />
                Kembali
              </button>
            )}
            {isLast ? (
              <button
                type="button"
                onClick={dismiss}
                className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3.5 py-1.5 text-[11px] font-bold text-white shadow-sm hover:bg-emerald-700"
              >
                <CheckCircle2 className="h-3 w-3" />
                Selesai
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-[11px] font-semibold text-[var(--accent-foreground)] shadow-sm hover:bg-[var(--accent-hover)]"
              >
                Lanjut
                <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
