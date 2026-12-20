/**
 * EduCore-AI v1 Grounding Guard
 *
 * Prevents the language model from answering school-data questions
 * (people, classes, attendance, E-Poin, schedules, reports) from memory.
 * Every school fact must come from a typed backend tool executed in the
 * current turn. Identifiers (NIS / NISN / NIP) quoted in the final answer
 * must exist in the tool outputs or the requester's own verified profile.
 */

export type GroundingReason = "PERSON_LOOKUP" | "SCHOOL_DATA" | null;

export interface GroundingRequirement {
  required: boolean;
  reason: GroundingReason;
  /** Tools the model should call for this question (empty if no tool covers it). */
  suggestedTools: string[];
  /** Visible menu names for topics that have no read tool in chat. */
  uncoveredTopics: string[];
}

/** Catalog of read tools the system provides, used for prompt context. */
export const SCHOOL_TOOL_CATALOG: Array<{ topic: string; tools: string[] }> = [
  {
    topic: "Identitas siswa (nama, NIS, NISN, kelas, siswa terbaru)",
    tools: ["get_student_information"],
  },
  {
    topic: "Identitas guru/staf (nama, NIP, mapel diampu, wali kelas)",
    tools: ["get_teacher_information"],
  },
  {
    topic: "Kelas, wali kelas, jumlah siswa per kelas",
    tools: ["get_class_information"],
  },
  { topic: "Jadwal pelajaran per kelas", tools: ["get_class_schedule"] },
  {
    topic: "Absensi / kehadiran / keterlambatan / anomali absensi",
    tools: [
      "get_attendance_summary",
      "get_attendance_data",
      "compare_class_attendance",
      "identify_attendance_anomalies",
    ],
  },
  {
    topic: "E-Poin, prestasi, pelanggaran, sanksi SP",
    tools: ["get_epoin_overview"],
  },
  {
    topic: "Laporan & ringkasan sekolah",
    tools: [
      "generate_attendance_report",
      "generate_class_comparison_report",
      "generate_school_summary",
    ],
  },
];

const SELF_IDENTITY_REGEX =
  /\b(siapa\s+(?:saya|aku)|aku\s+siapa|saya\s+siapa|profil\s+(?:saya|aku)|otoritas\s+(?:saya|aku)|wewenang\s+(?:saya|aku)|pekerjaan\s+(?:saya|aku)|jabatan\s+(?:saya|aku)|who\s+am\s+i|my\s+(?:role|authority|responsibilit\w*))\b/i;

const PERSON_LOOKUP_REGEX =
  /\b(?:siapa(?:\s+(?:itu|sih|nama|namanya))?\s+(?!(?:saya|aku|kamu|anda|kau|engkau)\b)[a-z][a-z'.-]+|apakah\s+.{2,40}?\s+(?:murid|siswa|guru|staf|pegawai)\b|(?:data|profil|biodata|informasi|info|detail)\s+(?:siswa|murid|guru|staf)\b|(?:nis|nisn|nip)\b|who\s+is\s+[a-z])/i;

const STUDENT_TOPIC = /\b(siswa|murid|peserta\s*didik|student\w*|nis|nisn|anak\s+baru)\b/i;
const TEACHER_TOPIC = /\b(guru|staf|pegawai|ptk|nip|wali\s*kelas|teacher\w*|pengajar)\b/i;
const CLASS_TOPIC = /\b(kelas\s+(?:x|xi|xii|10|11|12)\b|wali\s*kelas|jumlah\s+kelas|daftar\s+kelas|rombel)/i;
const SCHEDULE_TOPIC = /\b(jadwal|schedule|jam\s+pelajaran)\b/i;
const ATTENDANCE_TOPIC = /\b(absen\w*|kehadiran|presensi|attendance|terlambat|alpha|alpa|bolos)\b/i;
const EPOIN_TOPIC = /\b(e-?poin|poin|pelanggaran|prestasi|sanksi|sp\s*[123])\b/i;
const REPORT_TOPIC = /\b(laporan|rekap\w*|ringkasan\s+sekolah|statistik|report\w*|summary)\b/i;

/** Topics stored in other modules that chat cannot read yet. */
const UNCOVERED_TOPICS: Array<{ pattern: RegExp; menu: string }> = [
  { pattern: /\b(nilai|rapor|e-?rapor|ranking|peringkat)\b/i, menu: "Menu E-Rapor" },
  { pattern: /\b(tugas\s+siswa|pengumpulan\s+tugas|tenggat)\b/i, menu: "Menu Tugas Siswa" },
  { pattern: /\b(cbt|ujian|ulangan|bank\s+soal)\b/i, menu: "Menu CBT / Ujian" },
  { pattern: /\b(e-?jurnal|jurnal\s+mengajar)\b/i, menu: "Menu E-Jurnal" },
  { pattern: /\b(e-?surat|surat\s+(?:keluar|masuk|keterangan))\b/i, menu: "Menu E-Surat" },
  { pattern: /\b(buku\s*induk)\b/i, menu: "Menu Buku Induk" },
];

const HOW_TO_REGEX =
  /\b(cara|bagaimana\s+(?:cara|caranya)|gimana\s+(?:cara|caranya)|langkah|panduan|tutorial|fungsi\s+(?:menu|fitur)|di\s*mana\s+(?:menu|fitur|tempat))\b/i;
const SPECIFIC_DATA_MARKER =
  /\b(siapa|berapa|daftar|list|minggu\s+ini|hari\s+ini|kemarin|bulan\s+ini|semester\s+ini|tanggal|kelas\s+(?:x|xi|xii|10|11|12))\b|\d{4,}/i;

export function assessGroundingRequirement(prompt: string): GroundingRequirement {
  const text = prompt.trim();
  const none: GroundingRequirement = {
    required: false,
    reason: null,
    suggestedTools: [],
    uncoveredTopics: [],
  };
  if (!text) return none;

  const isSelfIdentityOnly =
    SELF_IDENTITY_REGEX.test(text) &&
    !STUDENT_TOPIC.test(text.replace(SELF_IDENTITY_REGEX, "")) &&
    !ATTENDANCE_TOPIC.test(text) &&
    !EPOIN_TOPIC.test(text);
  if (isSelfIdentityOnly) return none;

  // Pure "how do I use the app" questions are answered from the menu catalog.
  if (HOW_TO_REGEX.test(text) && !SPECIFIC_DATA_MARKER.test(text)) return none;

  const tools = new Set<string>();
  const isPersonLookup = PERSON_LOOKUP_REGEX.test(text);
  if (isPersonLookup) {
    if (TEACHER_TOPIC.test(text) && !STUDENT_TOPIC.test(text)) {
      tools.add("get_teacher_information");
    } else if (STUDENT_TOPIC.test(text) && !TEACHER_TOPIC.test(text)) {
      tools.add("get_student_information");
    } else {
      tools.add("get_student_information");
      tools.add("get_teacher_information");
    }
  }
  if (STUDENT_TOPIC.test(text)) tools.add("get_student_information");
  if (TEACHER_TOPIC.test(text)) tools.add("get_teacher_information");
  if (CLASS_TOPIC.test(text)) tools.add("get_class_information");
  if (SCHEDULE_TOPIC.test(text)) tools.add("get_class_schedule");
  if (ATTENDANCE_TOPIC.test(text)) {
    tools.add("get_attendance_summary");
    tools.add("identify_attendance_anomalies");
  }
  if (EPOIN_TOPIC.test(text)) tools.add("get_epoin_overview");
  if (REPORT_TOPIC.test(text)) tools.add("generate_school_summary");

  const isWriteRequest =
    /\b(buat|buatkan|tulis|tuliskan|catat|catatkan|tambah|tambahkan|susun|susunkan|jadwalkan|siapkan|kirim|input|isi|isikan)\b/i.test(
      text,
    );
  // Write/agent requests are routed through agent tools + inline approval, not read grounding
  const uncoveredTopics = isWriteRequest
    ? []
    : UNCOVERED_TOPICS.filter((t) => t.pattern.test(text)).map((t) => t.menu);

  if (tools.size === 0 && uncoveredTopics.length === 0) return none;

  return {
    required: true,
    reason: isPersonLookup ? "PERSON_LOOKUP" : "SCHOOL_DATA",
    suggestedTools: Array.from(tools),
    uncoveredTopics,
  };
}

const IDENTIFIER_REGEX = /\b(NISN|NIS|NIP|NUPTK)\b\s*[:：=]?\s*\**\s*(\d{5,20})/gi;

/**
 * Returns identifiers (NIS/NISN/NIP/NUPTK numbers) cited in the answer that
 * do not appear in any tool output or the requester's verified profile.
 */
export function findUngroundedIdentifiers(answer: string, groundTruth: string): string[] {
  if (!answer) return [];
  const missing: string[] = [];
  const truth = groundTruth ?? "";
  for (const match of answer.matchAll(IDENTIFIER_REGEX)) {
    const value = match[2];
    if (value && !truth.includes(value) && !missing.includes(value)) {
      missing.push(value);
    }
  }
  return missing;
}

/** True when an answer produced without any tool looks like it quotes school records. */
export function looksLikeFabricatedSchoolRecord(answer: string): boolean {
  if (!answer) return false;
  const hasIdentifier = /\b(NISN|NIS|NIP|NUPTK)\b\s*[:：=]?\s*\**\s*\d{5,20}/i.test(answer);
  const hasClassAssignment = /\bkelas\s*\**\s*[:：]?\s*\**\s*(?:X|XI|XII)\s+[A-Z]{2,4}\s*\d/i.test(answer);
  return hasIdentifier || hasClassAssignment;
}

export function buildGroundingReminder(
  requirement: GroundingRequirement,
  locale: "id" | "en",
): string {
  const toolList = requirement.suggestedTools.length
    ? requirement.suggestedTools.join(", ")
    : "-";
  const uncovered = requirement.uncoveredTopics.join(", ");
  if (locale === "en") {
    return [
      "[SYSTEM GROUNDING ENFORCEMENT] Your previous draft answered a school-data question WITHOUT calling any tool and was discarded.",
      `Call the provided system tools now before answering: ${toolList}.`,
      "Base every name, NIS/NIP, class, number, and date ONLY on tool results. If a tool returns no match, say clearly that the record was not found in the school database.",
      uncovered
        ? `No chat tool covers: ${uncovered}. For those, say the data cannot be read by EduCore-AI v1 and direct the user to that menu — never guess values.`
        : "",
    ]
      .filter(Boolean)
      .join("\n");
  }
  return [
    "[PENEGAKAN GROUNDING SISTEM] Draf jawaban sebelumnya menjawab pertanyaan data sekolah TANPA memanggil tool dan telah dibuang.",
    `Panggil tool sistem berikut sekarang sebelum menjawab: ${toolList}.`,
    "Setiap nama, NIS/NIP, kelas, angka, dan tanggal WAJIB berasal dari hasil tool. Jika tool tidak menemukan data, nyatakan dengan jelas bahwa data tidak ditemukan di database sekolah.",
    uncovered
      ? `Belum ada tool chat untuk: ${uncovered}. Untuk topik itu, sampaikan bahwa EduCore-AI v1 belum dapat membaca datanya dan arahkan ke menu tersebut — jangan menebak nilai apa pun.`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildUncoveredTopicAnswer(
  requirement: GroundingRequirement,
  locale: "id" | "en",
): string {
  const menus = requirement.uncoveredTopics.join(", ");
  return locale === "en"
    ? `EduCore-AI v1 cannot read that data through its system tools yet, so it will not guess any values. Please open ${menus} to see the verified records.`
    : `EduCore-AI v1 belum dapat membaca data tersebut melalui tool sistem, sehingga tidak akan menebak nilai apa pun. Silakan buka ${menus} untuk melihat data terverifikasi.`;
}
