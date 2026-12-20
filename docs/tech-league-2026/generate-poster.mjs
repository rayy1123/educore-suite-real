import fs from "node:fs";
import path from "node:path";
import QRCode from "qrcode";
import { Resvg } from "@resvg/resvg-js";

const OUTPUT_PATH = path.resolve(
  process.cwd(),
  "docs/tech-league-2026/SoftDev_orang BAEK_Rayvanes Arrasyid_Poster.png"
);

const QR_TARGET_URL =
  process.env.POSTER_QR_URL || "https://educore-suite-smkn64.vercel.app";
const TEAM_NAME = process.env.POSTER_TEAM_NAME || "Tim orang BAEK";
const TEAM_MEMBERS =
  process.env.POSTER_TEAM_MEMBERS ||
  "Rayvanes Arrasyid (Ketua) • Alvian Irhamsyah (Anggota)";

function loadImageDataUri(relPath) {
  const full = path.resolve(process.cwd(), relPath);
  if (!fs.existsSync(full)) return null;
  const buf = fs.readFileSync(full);
  return `data:image/png;base64,${buf.toString("base64")}`;
}

function escapeXml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

async function main() {
  const qrDataUrl = await QRCode.toDataURL(QR_TARGET_URL, {
    width: 240,
    margin: 1,
    color: {
      dark: "#0f172a",
      light: "#ffffff",
    },
  });

  const educoreLogo = loadImageDataUri("public/images/educore-logo.png");
  const uiLoginShot = loadImageDataUri(
    "docs/tech-league-2026/screenshots/01-login-demo.png"
  );
  const uiAiShot = loadImageDataUri(
    "docs/tech-league-2026/screenshots/02-educore-ai.png"
  );

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b1120"/>
      <stop offset="55%" stop-color="#111c38"/>
      <stop offset="100%" stop-color="#0f172a"/>
    </linearGradient>
    <linearGradient id="accentGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#4f46e5"/>
      <stop offset="50%" stop-color="#06b6d4"/>
      <stop offset="100%" stop-color="#10b981"/>
    </linearGradient>
    <linearGradient id="cardGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1e293b" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="#0f172a" stop-opacity="0.95"/>
    </linearGradient>
  </defs>

  <rect width="1080" height="1350" fill="url(#bgGrad)"/>
  <circle cx="960" cy="110" r="240" fill="#4f46e5" opacity="0.16"/>
  <circle cx="120" cy="1220" r="260" fill="#06b6d4" opacity="0.12"/>

  <!-- Top Competition Header -->
  <rect x="48" y="42" width="984" height="54" rx="14" fill="#1e293b" stroke="#334155" stroke-width="1.5"/>
  <text x="72" y="76" fill="#38bdf8" font-family="Segoe UI, Arial, sans-serif" font-size="18" font-weight="700">TECH LEAGUE 2026 • GDG ON CAMPUS IPB UNIVERSITY</text>
  <text x="1008" y="76" text-anchor="end" fill="#cbd5e1" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="600">SOFTWARE DEVELOPMENT</text>

  <!-- Hero Title & Logo -->
  ${
    educoreLogo
      ? `<rect x="48" y="122" width="96" height="96" rx="22" fill="#ffffff"/>
         <image href="${educoreLogo}" x="56" y="130" width="80" height="80"/>`
      : ""
  }
  <text x="${educoreLogo ? 166 : 48}" y="158" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="46" font-weight="800">EduCore Suite</text>
  <text x="${educoreLogo ? 166 : 48}" y="198" fill="#38bdf8" font-family="Segoe UI, Arial, sans-serif" font-size="22" font-weight="700">The Agentic Operating System for Vocational Schools</text>
  <text x="${educoreLogo ? 166 : 48}" y="226" fill="#94a3b8" font-family="Segoe UI, Arial, sans-serif" font-size="17">Platform EdTech SaaS terintegrasi dengan EduCore AI (Tool Calling &amp; Human-in-the-Loop)</text>

  <rect x="48" y="250" width="984" height="5" rx="2.5" fill="url(#accentGrad)"/>

  <!-- Left Column: Problem + Target + Core Features -->
  <rect x="48" y="278" width="474" height="190" rx="18" fill="url(#cardGrad)" stroke="#334155" stroke-width="1.5"/>
  <text x="72" y="314" fill="#34d399" font-family="Segoe UI, Arial, sans-serif" font-size="19" font-weight="800">MASALAH &amp; TARGET DIGITAL ECONOMY</text>
  <text x="72" y="348" fill="#e2e8f0" font-family="Segoe UI, Arial, sans-serif" font-size="16">• Data absensi, E-Poin, CBT, E-Rapor &amp; E-Surat</text>
  <text x="86" y="372" fill="#cbd5e1" font-family="Segoe UI, Arial, sans-serif" font-size="16">masih terpisah, boros biaya &amp; lambat audit.</text>
  <text x="72" y="406" fill="#e2e8f0" font-family="Segoe UI, Arial, sans-serif" font-size="16">• Target Pelanggan: Wakil Kurikulum &amp; TU</text>
  <text x="86" y="430" fill="#cbd5e1" font-family="Segoe UI, Arial, sans-serif" font-size="16">SMK / Lembaga Vokasi (Model B2B EdTech SaaS).</text>

  <rect x="48" y="486" width="474" height="270" rx="18" fill="url(#cardGrad)" stroke="#334155" stroke-width="1.5"/>
  <text x="72" y="522" fill="#60a5fa" font-family="Segoe UI, Arial, sans-serif" font-size="19" font-weight="800">4 KRITERIA AGENTIC AI TERPENUHI</text>
  <text x="72" y="558" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="700">1. Beyond Text Generation</text>
  <text x="72" y="580" fill="#cbd5e1" font-family="Segoe UI, Arial, sans-serif" font-size="15">   Eksekusi analitik nyata &amp; generator laporan CSV.</text>
  <text x="72" y="614" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="700">2. Tool Calling (15 Typed Zod Tools)</text>
  <text x="72" y="636" fill="#cbd5e1" font-family="Segoe UI, Arial, sans-serif" font-size="15">   Kueri PostgreSQL/Supabase real-time &amp; webhook.</text>
  <text x="72" y="670" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="700">3. Reasoning &amp; Task Decomposition</text>
  <text x="72" y="692" fill="#cbd5e1" font-family="Segoe UI, Arial, sans-serif" font-size="15">   Dekomposisi AiTask bertahap + AiToolLog (ms).</text>
  <text x="72" y="726" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="700">4. Human-in-the-Loop (SHA-256 Gate)</text>
  <text x="72" y="746" fill="#cbd5e1" font-family="Segoe UI, Arial, sans-serif" font-size="15">   Aksi tulis tertahan sampai disetujui Pimpinan.</text>

  <!-- Right Column: Visual UI Preview -->
  <rect x="546" y="278" width="486" height="478" rx="18" fill="url(#cardGrad)" stroke="#334155" stroke-width="1.5"/>
  <text x="570" y="314" fill="#a5b4fc" font-family="Segoe UI, Arial, sans-serif" font-size="19" font-weight="800">ANTARMUKA APLIKASI BERJALAN</text>
  ${
    uiAiShot
      ? `<image href="${uiAiShot}" x="570" y="330" width="438" height="236" preserveAspectRatio="xMidYMid slice"/>
         <rect x="570" y="330" width="438" height="236" fill="none" stroke="#475569" stroke-width="1.5"/>`
      : `<rect x="570" y="330" width="438" height="236" rx="10" fill="#0f172a" stroke="#475569"/>
         <text x="789" y="452" text-anchor="middle" fill="#94a3b8" font-family="Segoe UI, Arial, sans-serif" font-size="18">EduCore AI Workspace &amp; Approval Center</text>`
  }
  ${
    uiLoginShot
      ? `<image href="${uiLoginShot}" x="570" y="580" width="438" height="156" preserveAspectRatio="xMidYMid slice"/>
         <rect x="570" y="580" width="438" height="156" fill="none" stroke="#475569" stroke-width="1.5"/>`
      : `<rect x="570" y="580" width="438" height="156" rx="10" fill="#0f172a" stroke="#475569"/>
         <text x="789" y="662" text-anchor="middle" fill="#94a3b8" font-family="Segoe UI, Arial, sans-serif" font-size="18">Unified SSO Portal + 15 Integrated Modules</text>`
  }

  <!-- Architecture Strip -->
  <rect x="48" y="776" width="984" height="218" rx="18" fill="url(#cardGrad)" stroke="#334155" stroke-width="1.5"/>
  <text x="72" y="812" fill="#f59e0b" font-family="Segoe UI, Arial, sans-serif" font-size="19" font-weight="800">ARSITEKTUR &amp; ALUR HUMAN-AI COLLABORATION</text>

  <rect x="72" y="834" width="212" height="132" rx="12" fill="#0f172a" stroke="#4f46e5" stroke-width="1.5"/>
  <text x="178" y="868" text-anchor="middle" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="17" font-weight="700">1. Multi-Role UI</text>
  <text x="178" y="896" text-anchor="middle" fill="#cbd5e1" font-family="Segoe UI, Arial, sans-serif" font-size="14">Next.js 15 App Router</text>
  <text x="178" y="918" text-anchor="middle" fill="#cbd5e1" font-family="Segoe UI, Arial, sans-serif" font-size="14">JWT + Argon2id + RBAC</text>
  <text x="178" y="940" text-anchor="middle" fill="#94a3b8" font-family="Segoe UI, Arial, sans-serif" font-size="13">6 Role × 15 Modul</text>

  <text x="300" y="906" text-anchor="middle" fill="#38bdf8" font-family="Segoe UI, Arial, sans-serif" font-size="28" font-weight="800">→</text>

  <rect x="316" y="834" width="224" height="132" rx="12" fill="#0f172a" stroke="#06b6d4" stroke-width="1.5"/>
  <text x="428" y="868" text-anchor="middle" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="17" font-weight="700">2. AI Orchestrator</text>
  <text x="428" y="896" text-anchor="middle" fill="#cbd5e1" font-family="Segoe UI, Arial, sans-serif" font-size="14">Gemini 2.5 Flash</text>
  <text x="428" y="918" text-anchor="middle" fill="#cbd5e1" font-family="Segoe UI, Arial, sans-serif" font-size="14">Prompt-Injection Guard</text>
  <text x="428" y="940" text-anchor="middle" fill="#94a3b8" font-family="Segoe UI, Arial, sans-serif" font-size="13">15 Tool + CSV Report</text>

  <text x="556" y="906" text-anchor="middle" fill="#38bdf8" font-family="Segoe UI, Arial, sans-serif" font-size="28" font-weight="800">→</text>

  <rect x="572" y="834" width="212" height="132" rx="12" fill="#0f172a" stroke="#f59e0b" stroke-width="1.5"/>
  <text x="678" y="868" text-anchor="middle" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="17" font-weight="700">3. HITL Gate</text>
  <text x="678" y="896" text-anchor="middle" fill="#cbd5e1" font-family="Segoe UI, Arial, sans-serif" font-size="14">Approval Center</text>
  <text x="678" y="918" text-anchor="middle" fill="#cbd5e1" font-family="Segoe UI, Arial, sans-serif" font-size="14">SHA-256 Payload Hash</text>
  <text x="678" y="940" text-anchor="middle" fill="#94a3b8" font-family="Segoe UI, Arial, sans-serif" font-size="13">Validator Pimpinan</text>

  <text x="800" y="906" text-anchor="middle" fill="#38bdf8" font-family="Segoe UI, Arial, sans-serif" font-size="28" font-weight="800">→</text>

  <rect x="816" y="834" width="192" height="132" rx="12" fill="#0f172a" stroke="#10b981" stroke-width="1.5"/>
  <text x="912" y="868" text-anchor="middle" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="17" font-weight="700">4. Data &amp; Media</text>
  <text x="912" y="896" text-anchor="middle" fill="#cbd5e1" font-family="Segoe UI, Arial, sans-serif" font-size="14">Supabase Postgres</text>
  <text x="912" y="918" text-anchor="middle" fill="#cbd5e1" font-family="Segoe UI, Arial, sans-serif" font-size="14">AuditLog + Webhook</text>
  <text x="912" y="940" text-anchor="middle" fill="#94a3b8" font-family="Segoe UI, Arial, sans-serif" font-size="13">LiveKit SFU Proctoring</text>

  <!-- Tech Stack Badges & QR Footer -->
  <rect x="48" y="1014" width="690" height="288" rx="18" fill="url(#cardGrad)" stroke="#334155" stroke-width="1.5"/>
  <text x="72" y="1052" fill="#38bdf8" font-family="Segoe UI, Arial, sans-serif" font-size="19" font-weight="800">KEUNGGULAN PRODUK &amp; STACK PRODUKSI</text>
  <text x="72" y="1090" fill="#e2e8f0" font-family="Segoe UI, Arial, sans-serif" font-size="16">✓ 15 Modul Sekolah + EduCore AI dalam satu SSO &amp; Audit Trail</text>
  <text x="72" y="1122" fill="#e2e8f0" font-family="Segoe UI, Arial, sans-serif" font-size="16">✓ Absensi Geofencing Radius Sekolah + Vermuk 3 Sudut &amp; QR Dinamis</text>
  <text x="72" y="1154" fill="#e2e8f0" font-family="Segoe UI, Arial, sans-serif" font-size="16">✓ CBT Exam Proctoring Grid 6×6 + Live Screen Sharing (LiveKit SFU)</text>
  <text x="72" y="1186" fill="#e2e8f0" font-family="Segoe UI, Arial, sans-serif" font-size="16">✓ Next.js 15 • TypeScript Strict • Supabase PostgreSQL • Gemini API</text>

  <line x1="72" y1="1212" x2="714" y2="1212" stroke="#334155" stroke-width="1"/>
  <text x="72" y="1244" fill="#94a3b8" font-family="Segoe UI, Arial, sans-serif" font-size="14" font-weight="700">IDENTITAS TIM</text>
  <text x="72" y="1272" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-size="19" font-weight="800">${escapeXml(TEAM_NAME)}</text>
  <text x="72" y="1294" fill="#cbd5e1" font-family="Segoe UI, Arial, sans-serif" font-size="15">${escapeXml(TEAM_MEMBERS)}</text>

  <!-- QR Card -->
  <rect x="758" y="1014" width="274" height="288" rx="18" fill="#ffffff"/>
  <text x="895" y="1048" text-anchor="middle" fill="#0f172a" font-family="Segoe UI, Arial, sans-serif" font-size="17" font-weight="800">PINDAI PREVIEW KARYA</text>
  <image href="${qrDataUrl}" x="795" y="1058" width="200" height="200"/>
  <text x="895" y="1274" text-anchor="middle" fill="#334155" font-family="Segoe UI, Arial, sans-serif" font-size="12" font-weight="600">Akses tanpa login / Demo Video</text>
  <text x="895" y="1292" text-anchor="middle" fill="#4f46e5" font-family="Segoe UI, Arial, sans-serif" font-size="11">${escapeXml(QR_TARGET_URL.slice(0, 42))}</text>
</svg>`;

  const resvg = new Resvg(svg, {
    fitTo: {
      mode: "width",
      value: 1080,
    },
  });
  const pngData = resvg.render();
  const pngBuffer = pngData.asPng();
  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, pngBuffer);
  console.log(`Poster generated: ${OUTPUT_PATH} (${(pngBuffer.length / 1024).toFixed(1)} KB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
