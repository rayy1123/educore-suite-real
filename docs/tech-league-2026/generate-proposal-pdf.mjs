import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const OUTPUT_PDF = path.resolve(
  process.cwd(),
  "docs/tech-league-2026/SoftDev_orang BAEK_Rayvanes Arrasyid_Proposal_DRAFT.pdf"
);

function resolveBrowserExecutable() {
  if (process.env.PLAYWRIGHT_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_EXECUTABLE_PATH;
  }
  const bundled = chromium.executablePath();
  if (bundled && fs.existsSync(bundled)) return bundled;
  if (process.env.LOCALAPPDATA) {
    const cached = path.join(
      process.env.LOCALAPPDATA,
      "ms-playwright",
      "chromium-1248",
      "chrome-win64",
      "chrome.exe"
    );
    if (fs.existsSync(cached)) return cached;
  }
  const edge =
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
  if (fs.existsSync(edge)) return edge;
  return undefined;
}

function imgDataUri(relPath) {
  const full = path.resolve(process.cwd(), relPath);
  if (!fs.existsSync(full)) return "";
  return `data:image/png;base64,${fs.readFileSync(full).toString("base64")}`;
}

async function main() {
  const shot1 = imgDataUri("docs/tech-league-2026/screenshots/01-login-demo.png");
  const shot2 = imgDataUri("docs/tech-league-2026/screenshots/02-educore-ai.png");
  const shot3 = imgDataUri("docs/tech-league-2026/screenshots/03-approval-center.png");
  const shot4 = imgDataUri("docs/tech-league-2026/screenshots/04-proctoring.png");

  const html = `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Proposal Teknis EduCore Suite — Tech League 2026</title>
<style>
  @page {
    size: A4 portrait;
    margin: 3cm 3cm 3cm 4cm;
  }
  body {
    font-family: "Times New Roman", Times, serif;
    font-size: 12pt;
    line-height: 1.5;
    text-align: justify;
    color: #111111;
    margin: 0;
    padding: 0;
  }
  h1, h2 {
    font-family: "Times New Roman", Times, serif;
    font-size: 14pt;
    font-weight: bold;
    text-align: left;
    margin-top: 14pt;
    margin-bottom: 6pt;
    page-break-after: avoid;
  }
  h3 {
    font-family: "Times New Roman", Times, serif;
    font-size: 12pt;
    font-weight: bold;
    text-align: left;
    margin-top: 10pt;
    margin-bottom: 4pt;
    page-break-after: avoid;
  }
  p {
    margin-top: 0;
    margin-bottom: 8pt;
  }
  ul, ol {
    margin-top: 2pt;
    margin-bottom: 8pt;
    padding-left: 18pt;
  }
  li {
    margin-bottom: 4pt;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 6pt;
    margin-bottom: 10pt;
    font-size: 11pt;
    line-height: 1.35;
  }
  th, td {
    border: 1px solid #333333;
    padding: 5pt 6pt;
    vertical-align: top;
    text-align: left;
  }
  th {
    background-color: #f1f5f9;
    font-weight: bold;
  }
  pre {
    font-family: "Courier New", Courier, monospace;
    font-size: 10pt;
    line-height: 1.25;
    background: #f8fafc;
    border: 1px solid #cbd5e1;
    padding: 6pt 8pt;
    white-space: pre-wrap;
    text-align: left;
    page-break-inside: avoid;
  }
  .notice {
    border: 1px dashed #64748b;
    padding: 6pt 8pt;
    font-size: 10.5pt;
    margin-bottom: 10pt;
    background: #f8fafc;
  }
  .page-break {
    page-break-before: always;
  }
  .figure {
    border: 1px solid #cbd5e1;
    padding: 6pt;
    margin-bottom: 10pt;
    text-align: center;
    page-break-inside: avoid;
  }
  .figure img {
    max-width: 100%;
    max-height: 7.4cm;
    object-fit: contain;
    display: block;
    margin: 0 auto 4pt auto;
  }
  .caption {
    font-size: 11pt;
    text-align: center;
    margin: 0;
  }
  .ref-item {
    text-align: left;
    margin-bottom: 8pt;
    padding-left: 22pt;
    text-indent: -22pt;
  }
</style>
</head>
<body>

<div class="notice">
  <strong>Panduan Gabung Sampul:</strong> Sisipkan halaman sampul resmi dari
  <em>ipb.link/cover-proposal-tech-league</em> sebagai halaman ke-1 sebelum PDF draf ini.
  Lengkapi nama tim dan daftar anggota pada Bagian D sebelum unggah final.
</div>

<h2>A. Latar Belakang Masalah</h2>
<p>
Transformasi digital di sektor ekonomi dan layanan pendidikan Indonesia masih menghadapi kesenjangan operasional yang nyata pada unit pendidikan vokasi (<em>vocational schools</em>) serta lembaga pelatihan kerja (<em>edtech institutions</em>) [1]. Sebagai penggerak <em>digital economy</em> di sektor <em>Educational Technology (EdTech) Software-as-a-Service (SaaS)</em>, institusi Sekolah Menengah Kejuruan (SMK) mengelola ribuan aktivitas akademik, presensi harian, pembinaan karakter, ujian berbasis komputer, nilai rapor, serta persuratan setiap bulannya.
</p>
<p>
Berdasarkan observasi operasional pada lingkungan SMK (disimulasikan dengan data sintetis <em>SMK Negeri 64 Jakarta</em>), ditemukan tiga hambatan utama. Pertama, fragmentasi sistem memicu biaya koordinasi tinggi karena data absensi, poin kedisiplinan, nilai rapor, dan ujian tersebar di aplikasi terpisah. Kedua, ketiadaan analitik otomatis membuat pola anomali kehadiran antarkelas terlambat terdeteksi hingga akhir semester. Ketiga, penerapan <em>AI chatbot</em> konvensional tanpa akses data <em>real-time</em>, kontrol akses (<em>Role-Based Access Control / RBAC</em>), dan persetujuan manusia berisiko memunculkan <em>hallucination</em> serta tindakan administratif sepihak.
</p>
<p>
<strong>Target Pelanggan Utama (<em>Primary Target Customer</em>):</strong> Pengelola Operasional SMK dan Lembaga Vokasi (Wakil Kepala Sekolah Bidang Kurikulum/Kesiswaan serta Kepala Tata Usaha) melalui model distribusi B2B <em>EdTech SaaS</em>. <strong>Batasan Masalah:</strong> Prototipe kompetisi menggunakan 100% data sintetis tanpa memaparkan data pribadi nyata, dengan penekanan pada orkestrasi agen AI berbasis <em>tool calling</em> dan gerbang <em>human-in-the-loop</em>.
</p>

<h2>B. Solusi yang Ditawarkan</h2>
<p>
Tim mengembangkan <strong>EduCore Suite</strong> (<em>The Agentic Operating System for Schools</em>), platform web <em>SaaS modular monolith</em> dengan modul utama <strong>EduCore AI</strong> yang menghubungkan kecerdasan buatan langsung ke basis data transaksional dan prosedur persetujuan sekolah. Lima fitur inti yang ditawarkan meliputi:
</p>
<ol>
  <li><strong>EduCore AI (<em>Agentic Operations Assistant</em>):</strong> Memahami instruksi bahasa Indonesia maupun Inggris, memecah tugas (<em>task decomposition</em>), mengeksekusi <em>tool calling</em> ke PostgreSQL, serta menghasilkan grafik analitik <em>Recharts</em> dan ekspor CSV.</li>
  <li><strong><em>Human-in-the-Loop Approval Center</em>:</strong> Setiap aksi tulis berisiko (<em>SEND_NOTIFICATION</em> dan <em>CREATE_ANNOUNCEMENT</em>) dikunci <em>hash</em> SHA-256 (<em>AiApproval</em>) dan baru dieksekusi secara atomik setelah otorisasi eksplisit oleh <em>ADMIN</em> atau <em>WAKIL_KEPALA_SEKOLAH</em> [2].</li>
  <li><strong>Absensi Digital Terverifikasi &amp; <em>E-Poin</em>:</strong> Presensi QR dinamis, validasi radius lokasi sekolah (<em>geofencing</em>), verifikasi wajah 3 sudut, serta buku poin karakter dengan perhitungan kanonis <em>computeNetScoreAndTier</em> dan alur banding siswa.</li>
  <li><strong><em>CBT</em> &amp; <em>EduCore Exam Proctoring</em>:</strong> Ujian daring dengan telemetri tab/layar penuh, grid pengawasan 6&times;6 per ruang, dan berbagi layar berbasis persetujuan melalui <em>LiveKit SFU WebRTC</em> [3].</li>
  <li><strong>Tata Kelola Akademik Terpadu:</strong> Mencakup <em>E-Jurnal</em>, <em>E-Rapor</em> (jadwal mengajar dan input nilai guru), <em>E-Surat</em>, <em>Buku Induk</em>, serta unggah massal CSV/XLSX.</li>
</ol>
<p>
<strong>Pembagian Peran AI dan Manusia:</strong> Agen AI berperan mengumpulkan data terotorisasi, menghitung statistik deterministik, mengidentifikasi anomali, dan menyusun draf tindak lanjut. Manusia berperan sebagai validator fakta anomali serta pemutus akhir pada gerbang persetujuan sebelum komunikasi resmi dikirim.
</p>

<h2>C. Rancangan Teknis</h2>
<h3>1. Diagram Arsitektur Sistem</h3>
<pre>[Browser Multi-Role: Next.js 15 + React Query + Tailwind v4]
        |  HTTPS + HttpOnly JWT + CSRF Origin Validation
        v
[API Route Handlers (/api/v1/*) + RBAC Guard + Rate Limiter]
   |                                |
   v                                v
[Domain Services]      [EduCore AI Orchestrator]
 Absensi, E-Poin,       |- Prompt Injection Guard
 CBT, E-Rapor,          |- GeminiProvider / Deterministic Fallback
 Proctoring             |- 15 Typed Zod Tools -&gt; PostgreSQL
                        '- Approval Center (SHA-256 HITL Gate)
   |                                |
   '--------------.-----------------'
                  v
[Supabase PostgreSQL 16 (withPgTransaction + Migrasi 0001..0013)]
                  '--&gt; LiveKit SFU WebRTC (Media Server Terpisah)</pre>

<h3>2. Alur Kerja Pengguna dan Agen (<em>Agent Workflow</em>)</h3>
<p>
Pengguna berotoritas mengirimkan perintah melalui <em>/ai</em> (peran <em>SISWA</em> ditolak dengan kode <em>403 FORBIDDEN</em>) [4], [6]. Setelah lolos <em>Prompt Injection Guard</em>, <em>Orchestrator</em> menyusun urutan tugas pada tabel <em>AiTask</em> (pemahaman niat &rarr; kueri paralel &rarr; kalkulasi analitik &rarr; penyusunan laporan &rarr; pengajuan persetujuan) dengan pencatatan durasi milidetik di <em>AiToolLog</em>. Jika membutuhkan pengiriman pesan massal, agen memanggil <em>draft_notification</em> dan <em>request_approval</em> berstatus <em>PENDING</em>. Pimpinan sekolah memeriksa draf pada <em>Pusat Persetujuan</em> dan menekan tombol persetujuan guna menjalankan transaksi PostgreSQL, <em>webhook</em> opsional, serta pencatatan permanen <em>AiAuditLog</em>.
</p>

<h3>3. Spesifikasi Integrasi AI dan <em>Tools</em></h3>
<p>
Orkestrator memanfaatkan <em>Google Gemini API</em> (<em>gemini-2.5-flash</em> pada kelas <em>GeminiProvider</em>) dengan skema <em>function calling</em> [2] dan <em>fallback</em> deterministik saat kunci API belum disetel. Tersedia 15 <em>typed tools</em> bervalidasi Zod: <em>get_attendance_data</em>, <em>get_attendance_summary</em>, <em>compare_class_attendance</em>, <em>identify_attendance_anomalies</em>, <em>get_student_information</em>, <em>get_class_information</em>, <em>get_class_schedule</em>, <em>get_teacher_information</em>, <em>get_epoin_overview</em>, <em>generate_attendance_report</em>, <em>generate_class_comparison_report</em>, <em>generate_school_summary</em>, <em>draft_notification</em>, <em>request_approval</em>, dan <em>execute_approved_action</em>.
</p>

<h3>4. <em>Tech Stack</em> dan Pustaka Utama</h3>
<table>
  <thead>
    <tr><th>Lapisan</th><th>Teknologi, Versi &amp; Pustaka</th></tr>
  </thead>
  <tbody>
    <tr><td><em>Frontend</em></td><td>Next.js 15.3.0 (<em>App Router</em>), React 19.0.0, TypeScript 5.8.2 (<em>strict</em>), Tailwind CSS 4.1.3, TanStack React Query 5.71.0, Zustand 5.0.3, Recharts 2.15.2, Lucide React 0.487.0.</td></tr>
    <tr><td><em>Backend &amp; Keamanan</em></td><td>Zod 3.24.2, Argon2id (<em>argon2</em> 0.43.0), HS256 JWT (<em>jose</em> 6.0.10), validasi <em>CSRF</em>, pembatas laju (<em>rate limiter</em>), serta <em>AuditLog</em> &amp; <em>AiAuditLog</em>.</td></tr>
    <tr><td><em>Basis Data &amp; Media</em></td><td>Supabase PostgreSQL 16 (<em>@supabase/supabase-js</em> 2.49.4, <em>pg</em> 8.14.1), LiveKit SFU (<em>livekit-client</em> 2.26.3, <em>livekit-server-sdk</em> 2.20.2) [3], [5].</td></tr>
    <tr><td><em>Dokumen &amp; Pengujian</em></td><td><em>@react-pdf/renderer</em> 4.3.0, <em>exceljs</em> 4.4.0, <em>papaparse</em> 5.5.2, <em>qrcode</em> 1.5.4, <em>jsqr</em> 1.4.0, Vitest 3.1.1, Playwright 1.51.1.</td></tr>
  </tbody>
</table>

<h2>D. Rencana Pengerjaan dan Deklarasi Karya Pra-Lomba</h2>
<p><strong>Tim Peserta:</strong> <em>orang BAEK</em> (Kategori Software Development &mdash; 2 Anggota)</p>
<table>
  <thead>
    <tr><th>Peran Anggota</th><th>Tanggung Jawab Utama</th></tr>
  </thead>
  <tbody>
    <tr><td><strong>Rayvanes Arrasyid</strong> &mdash; Ketua Tim (<em>System Architect, AI &amp; Full-Stack Engineer</em>)</td><td>Orkestrator <em>EduCore AI</em>, arsitektur <em>backend</em> &amp; skema Supabase PostgreSQL, keamanan <em>RBAC/CSRF</em>, <em>EduCore Exam Proctoring</em>, dan <em>deployment</em> produksi.</td></tr>
    <tr><td><strong>Alvian Irhamsyah</strong> &mdash; Anggota (<em>Frontend UI/UX, QA &amp; Product Operations</em>)</td><td>Pengujian alur pengguna lintas peran, audit antarmuka &amp; aksesibilitas <em>WCAG 2.1 AA</em>, skenario data sintetis, serta penyusunan materi poster dan demonstrasi.</td></tr>
  </tbody>
</table>
<p>
<strong>Deklarasi Karya Pra-Lomba (7 Desember 2026 &ndash; 6 Januari 2027):</strong> Fondasi modul administrasi sekolah (<em>Student, Teacher, E-Poin, Attendance, CBT, E-Rapor, E-Surat, Buku Induk</em>) merupakan pengembangan awal pra-lomba yang belum pernah memenangkan kompetisi. Selama periode lomba, tim membangun dan menyempurnakan integrasi <em>EduCore AI</em>, <em>Approval Center</em> SHA-256, modul <em>Exam Proctoring</em>, panel akun demo juri, serta penyelarasan menuju sektor B2B <em>EdTech SaaS</em> pada minggu ke-1 s.d. ke-4 hingga tahap <em>code freeze</em> 6 Januari 2027.
</p>

<h2>E. Dampak dan Keberlanjutan</h2>
<p>
Dari sisi efisiensi ekonomi operasional, EduCore Suite memangkas waktu rekapitulasi absensi dan pelaporan kedisiplinan antarkelas dari pekerjaan manual harian menjadi hitungan detik dalam satu kueri agen yang teraudit. Keamanan keputusan kritis tetap terjaga melalui verifikasi <em>human-in-the-loop</em>. Ke depan, arsitektur ini siap direplikasi ke sekolah kejuruan dan lembaga pelatihan lain sebagai layanan berlangganan <em>SaaS multi-tenant</em> dengan tambahan modul pembayaran digital berpersetujuan pimpinan dan sinkronisasi data pokok pendidikan.
</p>

<h2>F. Kesimpulan dan Saran</h2>
<p>
<strong>EduCore Suite</strong> menunjukkan kolaborasi manusia dan agen AI yang aman, terukur, dan berorientasi produksi untuk layanan administrasi pendidikan vokasi di era ekonomi digital. Untuk implementasi skala luas, pengelola disarankan menggunakan kunci <em>Gemini API</em> khusus organisasi, menyediakan server LiveKit terpisah untuk sesi ujian serentak, serta menghubungkan pembatas laju (<em>rate limiter</em>) dengan penyimpan terdistribusi seperti Redis.
</p>

<div class="page-break"></div>
<h2>G. Daftar Pustaka</h2>
<p class="ref-item">[1] World Economic Forum, <em>Schools of the Future: Defining New Models of Education for the Fourth Industrial Revolution</em>. Geneva: World Economic Forum, 2020.</p>
<p class="ref-item">[2] Google AI for Developers, &ldquo;Function Calling with the Gemini API,&rdquo; Google, 2025. [Daring]. Tersedia pada: https://ai.google.dev/gemini-api/docs/function-calling</p>
<p class="ref-item">[3] LiveKit, &ldquo;Selective Forwarding Unit (SFU) Architecture &amp; Adaptive Streaming Documentation,&rdquo; LiveKit Docs, 2025. [Daring]. Tersedia pada: https://docs.livekit.io/</p>
<p class="ref-item">[4] Vercel Inc., &ldquo;Next.js 15 App Router &amp; Route Handlers Documentation,&rdquo; Vercel, 2025. [Daring]. Tersedia pada: https://nextjs.org/docs</p>
<p class="ref-item">[5] Supabase Inc., &ldquo;PostgreSQL Row Level Security and Database Architecture Guide,&rdquo; Supabase, 2025. [Daring]. Tersedia pada: https://supabase.com/docs</p>
<p class="ref-item">[6] R. S. Sandhu, E. J. Coyne, H. L. Feinstein, and C. E. Youman, &ldquo;Role-Based Access Control Models,&rdquo; <em>Computer</em>, vol. 29, no. 2, pp. 38&ndash;47, Feb. 1996.</p>

<div class="page-break"></div>
<h2>H. Lampiran</h2>

${shot1 ? `<div class="figure"><img src="${shot1}" alt="Portal Login SSO &amp; Akun Demo" /><p class="caption">Gambar 1. Portal SSO <em>EduCore Suite</em> beserta panel akun demo pengujian satu klik untuk dewan juri.</p></div>` : ""}
${shot2 ? `<div class="figure"><img src="${shot2}" alt="Ruang Kerja EduCore AI" /><p class="caption">Gambar 2. Eksekusi agen <em>EduCore AI</em> dengan fakta basis data terverifikasi, grafik analitik, dan kartu persetujuan.</p></div>` : ""}
${shot3 ? `<div class="figure"><img src="${shot3}" alt="Pusat Persetujuan Human-in-the-Loop" /><p class="caption">Gambar 3. Gerbang <em>Human-in-the-Loop Approval Center</em> berkunci <em>hash</em> SHA-256 sebelum eksekusi aksi.</p></div>` : ""}
${shot4 ? `<div class="figure"><img src="${shot4}" alt="Dashboard Exam Proctoring" /><p class="caption">Gambar 4. Modul <em>EduCore Exam Proctoring</em> untuk pemantauan ruang ujian 6&times;6 oleh guru pengawas.</p></div>` : ""}

<h3>Cuplikan Kode Gerbang Persetujuan (<em>orchestrator.service.ts</em>)</h3>
<pre>// Never allow autonomous execution of approved actions from chat turns
if (toolName === "execute_approved_action") {
  const errMsg = "execute_approved_action tidak dapat dijalankan otomatis dari percakapan;"
    + " persetujuan harus dilakukan secara eksplisit oleh ADMIN/WAKIL_KEPALA_SEKOLAH.";
  return { name: toolName, ok: false, error: errMsg, durationMs: 0 };
}</pre>

</body>
</html>`;

  const executablePath = resolveBrowserExecutable();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle" });
    await page.pdf({
      path: OUTPUT_PDF,
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
    });
    const sizeKb = (fs.statSync(OUTPUT_PDF).size / 1024).toFixed(1);
    console.log(`Proposal PDF generated: ${OUTPUT_PDF} (${sizeKb} KB)`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
