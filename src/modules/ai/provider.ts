import crypto from "node:crypto";
import { toJakartaIsoDate } from "@/lib/utils";
import { getEnv } from "@/lib/env";

export type AiProviderMode = "gemini" | "deterministic-fallback";

export class GeminiQuotaError extends Error {
  statusCode: number;
  quotaCode: string;

  constructor(message: string, statusCode = 429, quotaCode = "RESOURCE_EXHAUSTED") {
    super(message);
    this.name = "GeminiQuotaError";
    this.statusCode = statusCode;
    this.quotaCode = quotaCode;
  }
}

export function isGeminiQuotaFailure(status: number, message: string): boolean {
  if (status === 429) return true;
  return /RESOURCE_EXHAUSTED|quota|rate.?limit|token.?limit|exhausted|billing/i.test(
    message,
  );
}

export interface AiToolParameterProperty {
  type: "string" | "number" | "integer" | "boolean" | "array" | "object";
  description?: string;
  enum?: string[];
  items?: AiToolParameterProperty;
}

export interface AiToolDeclaration {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, AiToolParameterProperty>;
    required?: string[];
  };
}

export interface AiToolCallRequest {
  id: string;
  name: string;
  args: Record<string, unknown>;
  thoughtSignature?: string;
}

export interface AiToolExecutionResult {
  toolCallId?: string;
  name: string;
  ok: boolean;
  data?: unknown;
  error?: string;
}

export interface AiModelTurnMessage {
  role: "user" | "assistant" | "tool";
  content: string;
  toolCalls?: AiToolCallRequest[];
  toolResults?: AiToolExecutionResult[];
}

export interface AiModelTurnInput {
  systemInstruction: string;
  prompt: string;
  history?: AiModelTurnMessage[];
  tools: AiToolDeclaration[];
  toolObservations?: AiToolExecutionResult[];
  locale?: "id" | "en";
}

export interface AiModelTurnResult {
  providerMode: AiProviderMode;
  modelName: string;
  text: string;
  toolCalls: AiToolCallRequest[];
  finishReason: "tool_calls" | "stop" | "error";
  usage?: {
    promptTokens?: number;
    candidateTokens?: number;
    totalTokens?: number;
  };
}

export interface AiModelProvider {
  readonly providerMode: AiProviderMode;
  readonly modelName: string;
  generateTurn(input: AiModelTurnInput): Promise<AiModelTurnResult>;
}

const GEMINI_TIMEOUT_MS = 20_000;

interface GeminiPart {
  text?: string;
  thoughtSignature?: string;
  functionCall?: {
    name?: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    name: string;
    response: Record<string, unknown>;
  };
}

interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

interface GeminiApiResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

function redactSecret(message: string, secret: string): string {
  if (!secret) return message;
  return message.split(secret).join("[REDACTED]");
}

function buildGeminiContents(input: AiModelTurnInput): GeminiContent[] {
  const contents: GeminiContent[] = [];

  for (const msg of input.history ?? []) {
    if (msg.role === "user") {
      contents.push({
        role: "user",
        parts: [{ text: msg.content }],
      });
    } else if (msg.role === "assistant") {
      const parts: GeminiPart[] = [];
      if (msg.content) {
        parts.push({ text: msg.content });
      }
      for (const call of msg.toolCalls ?? []) {
        parts.push({
          functionCall: {
            name: call.name,
            args: call.args,
          },
          ...(call.thoughtSignature ? { thoughtSignature: call.thoughtSignature } : {}),
        });
      }
      if (parts.length > 0) {
        contents.push({ role: "model", parts });
      }
    } else if (msg.role === "tool" && msg.toolResults && msg.toolResults.length > 0) {
      contents.push({
        role: "user",
        parts: msg.toolResults.map((obs) => ({
          functionResponse: {
            name: obs.name,
            response: {
              ok: obs.ok,
              ...(obs.data !== undefined ? { data: obs.data } : {}),
              ...(obs.error !== undefined ? { error: obs.error } : {}),
            },
          },
        })),
      });
    }
  }

  if (input.prompt.trim().length > 0) {
    contents.push({
      role: "user",
      parts: [{ text: input.prompt }],
    });
  }

  if (input.toolObservations && input.toolObservations.length > 0) {
    contents.push({
      role: "user",
      parts: input.toolObservations.map((obs) => ({
        functionResponse: {
          name: obs.name,
          response: {
            ok: obs.ok,
            ...(obs.data !== undefined ? { data: obs.data } : {}),
            ...(obs.error !== undefined ? { error: obs.error } : {}),
          },
        },
      })),
    });
  }

  return contents;
}

export class GeminiProvider implements AiModelProvider {
  public readonly providerMode: AiProviderMode = "gemini";
  public readonly modelName: string;
  private readonly apiKey: string;

  constructor(apiKey: string, modelName = "gemini-3.5-flash-lite") {
    if (!apiKey || apiKey.trim().length === 0) {
      throw new Error("GEMINI_API_KEY is required for GeminiProvider");
    }
    this.apiKey = apiKey.trim();
    this.modelName = modelName.trim() || "gemini-3.5-flash-lite";
  }

  async generateTurn(input: AiModelTurnInput): Promise<AiModelTurnResult> {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.modelName)}:generateContent`;

    const requestBody: Record<string, unknown> = {
      systemInstruction: {
        parts: [{ text: input.systemInstruction }],
      },
      contents: buildGeminiContents(input),
      generationConfig: {
        temperature: 0.2,
      },
    };

    if (input.tools.length > 0) {
      requestBody.tools = [
        {
          functionDeclarations: input.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            parameters: tool.parameters,
          })),
        },
      ];
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      const rawText = await response.text();
      let parsed: GeminiApiResponse | null = null;
      try {
        parsed = rawText ? (JSON.parse(rawText) as GeminiApiResponse) : null;
      } catch {
        parsed = null;
      }

      if (!response.ok) {
        const apiErrMsg = parsed?.error?.message
          ? redactSecret(parsed.error.message, this.apiKey)
          : `HTTP ${response.status}`;
        if (isGeminiQuotaFailure(response.status, apiErrMsg)) {
          throw new GeminiQuotaError(
            `Gemini quota error (${response.status}): ${apiErrMsg}`,
            response.status,
            "RESOURCE_EXHAUSTED",
          );
        }
        throw new Error(`Gemini provider error (${response.status}): ${apiErrMsg}`);
      }

      const parts = parsed?.candidates?.[0]?.content?.parts ?? [];
      const textChunks: string[] = [];
      const toolCalls: AiToolCallRequest[] = [];

      for (const part of parts) {
        if (typeof part.text === "string" && part.text.trim().length > 0) {
          textChunks.push(part.text.trim());
        }
        if (part.functionCall?.name) {
          toolCalls.push({
            id: crypto.randomUUID(),
            name: part.functionCall.name,
            args:
              part.functionCall.args &&
              typeof part.functionCall.args === "object" &&
              !Array.isArray(part.functionCall.args)
                ? part.functionCall.args
                : {},
            ...(typeof part.thoughtSignature === "string" &&
            part.thoughtSignature.length > 0
              ? { thoughtSignature: part.thoughtSignature }
              : {}),
          });
        }
      }

      return {
        providerMode: this.providerMode,
        modelName: this.modelName,
        text: textChunks.join("\n\n"),
        toolCalls,
        finishReason: toolCalls.length > 0 ? "tool_calls" : "stop",
        usage: parsed?.usageMetadata
          ? {
              promptTokens: parsed.usageMetadata.promptTokenCount,
              candidateTokens: parsed.usageMetadata.candidatesTokenCount,
              totalTokens: parsed.usageMetadata.totalTokenCount,
            }
          : undefined,
      };
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new Error(
          `Gemini provider request timed out after ${GEMINI_TIMEOUT_MS / 1000}s`,
        );
      }
      if (error instanceof Error) {
        throw new Error(redactSecret(error.message, this.apiKey));
      }
      throw new Error("Gemini provider request failed");
    } finally {
      clearTimeout(timeoutId);
    }
  }
}

function detectLocale(prompt: string, explicitLocale?: "id" | "en"): "id" | "en" {
  if (explicitLocale) return explicitLocale;
  const lower = prompt.toLowerCase();
  const englishSignals = [
    "attendance",
    "student",
    "teacher",
    "schedule",
    "summary",
    "compare",
    "anomal",
    "report",
    "notify",
    "notification",
    "last week",
    "today",
    "please",
    "show me",
    "points",
    "epoin",
    "sanction",
    "violation",
    "achievement",
    "homeroom",
  ];
  const indonesianSignals = [
    "absen",
    "kehadiran",
    "siswa",
    "guru",
    "kelas",
    "jadwal",
    "ringkasan",
    "banding",
    "anomali",
    "laporan",
    "notifikasi",
    "minggu",
    "hari ini",
    "bulan",
    "wali",
    "tolong",
    "tampilkan",
    "analisis",
    "poin",
    "epoin",
    "pelanggaran",
    "prestasi",
    "sanksi",
    "teladan",
  ];

  const enScore = englishSignals.filter((k) => lower.includes(k)).length;
  const idScore = indonesianSignals.filter((k) => lower.includes(k)).length;
  return enScore > idScore ? "en" : "id";
}

function formatIsoDate(date: Date): string {
  return toJakartaIsoDate(date);
}

function extractDateRange(lowerPrompt: string, now = new Date()): {
  startDate: string;
  endDate: string;
} {
  const end = new Date(now);
  const start = new Date(now);

  if (/\b(hari ini|today)\b/i.test(lowerPrompt)) {
    return { startDate: formatIsoDate(start), endDate: formatIsoDate(end) };
  }
  if (/\b(kemarin|yesterday)\b/i.test(lowerPrompt)) {
    start.setUTCDate(start.getUTCDate() - 1);
    end.setUTCDate(end.getUTCDate() - 1);
    return { startDate: formatIsoDate(start), endDate: formatIsoDate(end) };
  }
  if (/\b(bulan|30\s*hari|last month|this month|monthly)\b/i.test(lowerPrompt)) {
    start.setUTCDate(start.getUTCDate() - 30);
    return { startDate: formatIsoDate(start), endDate: formatIsoDate(end) };
  }
  if (/\b(semester|90\s*hari)\b/i.test(lowerPrompt)) {
    start.setUTCDate(start.getUTCDate() - 90);
    return { startDate: formatIsoDate(start), endDate: formatIsoDate(end) };
  }

  // Default 7-day window (matches weekly attendance analysis)
  start.setUTCDate(start.getUTCDate() - 6);
  return { startDate: formatIsoDate(start), endDate: formatIsoDate(end) };
}

const CLASS_STOP_WORDS = new Set([
  "minggu",
  "hari",
  "bulan",
  "semester",
  "tahun",
  "tolong",
  "mohon",
  "adalah",
  "ya",
  "dong",
  "nih",
  "deh",
  "sih",
  "kan",
  "kemarin",
  "besok",
  "sekarang",
  "tadi",
  "ini",
  "itu",
  "yang",
  "saja",
  "aja",
  "bagaimana",
  "gimana",
  "siapa",
  "apa",
  "berapa",
  "kenapa",
  "mengapa",
  "untuk",
  "di",
  "ke",
  "dari",
  "dan",
  "atau",
  "dengan",
  "pada",
  "dalam",
  "tentang",
  "mengenai",
  "cek",
  "info",
  "data",
  "detail",
  "profil",
  "absen",
  "absensi",
  "kehadiran",
  "presensi",
  "jadwal",
  "guru",
  "pengajar",
  "wali",
  "siswa",
  "murid",
  "pelajar",
  "poin",
  "epoin",
  "sanksi",
  "sp",
  "teladan",
  "alpha",
  "alpa",
  "alfa",
  "izin",
  "ijin",
  "sakit",
  "hadir",
  "terlambat",
  "pelanggaran",
  "prestasi",
  "mapel",
  "pelajaran",
  "last",
  "week",
  "month",
  "today",
  "yesterday",
  "please",
]);

function normalizeExtractedClassName(raw: string): string {
  return raw
    .replace(/[.]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[?!,;:\s]+$/, "")
    .trim();
}

export function extractClassName(prompt: string): string | undefined {
  const match = prompt.match(
    /\b(?:kelas|class)\s+((?:XII|XI|X|12|11|10)\b(?:[\s.]+[A-Za-z0-9-]+){1,3})/i,
  );
  if (match?.[1]) {
    const normalized = normalizeExtractedClassName(match[1]);
    const parts = normalized.split(" ").filter(Boolean);
    if (parts.length >= 2) {
      const kept: string[] = [parts[0]!];
      for (let i = 1; i < parts.length; i++) {
        const token = parts[i]!.replace(/[?.!,]+$/, "");
        if (!token || CLASS_STOP_WORDS.has(token.toLowerCase())) {
          break;
        }
        kept.push(token);
      }
      if (kept.length >= 2) {
        return kept.join(" ");
      }
    }
  }

  const shortMatch = prompt.match(
    /\b((?:XII|XI|X|12|11|10)\b[\s.-]+(?:RPL|TKJ|TJKT|MM|DKV|AKL|OTKP|MPLB|BDP|PM|IPA|IPS)(?:[\s.-]+[0-9]+)?)\b/i,
  );
  if (shortMatch?.[1]) {
    return normalizeExtractedClassName(shortMatch[1]);
  }
  return undefined;
}

function extractAttendanceStatus(
  lowerPrompt: string,
): "HADIR" | "IZIN" | "SAKIT" | "ALPHA" | undefined {
  const hasAlpha =
    /\b(alpha|alpa|alfa|tidak\s+masuk|tanpa\s+keterangan|bolos)\b/i.test(
      lowerPrompt,
    );
  const hasIzin = /\b(izin|ijin)\b/i.test(lowerPrompt);
  const hasSakit = /\b(sakit)\b/i.test(lowerPrompt);
  const hasHadir = /\b(yang\s+hadir|status\s+hadir|daftar\s+hadir)\b/i.test(
    lowerPrompt,
  );
  const matches = [
    hasAlpha ? ("ALPHA" as const) : null,
    hasIzin ? ("IZIN" as const) : null,
    hasSakit ? ("SAKIT" as const) : null,
    hasHadir ? ("HADIR" as const) : null,
  ].filter((v): v is "ALPHA" | "IZIN" | "SAKIT" | "HADIR" => v !== null);

  return matches.length === 1 ? matches[0] : undefined;
}

function extractTeacherQuery(prompt: string): string | undefined {
  const namedMatch = prompt.match(
    /\b(?:guru|pengajar|teacher|mapel|mata\s+pelajaran)\s+(?:mata\s+pelajaran\s+|mapel\s+|bernama\s+|named\s+|pak\s+|bu\s+|ibu\s+|bapak\s+)?["']?([A-Za-z][A-Za-z\s.'&-]{2,45})["']?/i,
  );
  if (namedMatch?.[1]) {
    const candidate = namedMatch[1]
      .replace(
        /\b(?:yang\s+aktif|aktif|saat\s+ini|sekarang|disini|di\s+sini|sekolah\s+ini|di\s+sekolah|apa\s+saja|siapa\s+saja|siapa|apa|ya|dong|kah)\b/gi,
        " ",
      )
      .replace(/[?.!,]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (
      candidate &&
      !/^(yang|di|ke|dari|piket|mapel|mata\s+pelajaran|dan|atau|kelas|sekolah|semua|apa|siapa|saja|ada|terdaftar|mengajar)$/i.test(
        candidate,
      )
    ) {
      return candidate;
    }
  }
  return undefined;
}

function extractGuidanceTier(
  lowerPrompt: string,
  wantsEpoin: boolean,
): "TELADAN" | "NORMAL" | "SP_1" | "SP_2" | "SP_3" | undefined {
  if (/\bsp[\s_-]*3\b/i.test(lowerPrompt)) return "SP_3";
  if (/\bsp[\s_-]*2\b/i.test(lowerPrompt)) return "SP_2";
  if (/\bsp[\s_-]*1\b/i.test(lowerPrompt)) return "SP_1";
  if (/\bteladan\b/i.test(lowerPrompt)) return "TELADAN";
  if (wantsEpoin && /\bnormal\b/i.test(lowerPrompt)) return "NORMAL";
  return undefined;
}

interface SchoolIntentFlags {
  wantsAttendance: boolean;
  attendanceStatus?: "HADIR" | "IZIN" | "SAKIT" | "ALPHA";
  wantsCompare: boolean;
  wantsAnomalies: boolean;
  wantsRawAttendance: boolean;
  wantsReport: boolean;
  wantsSchoolSummary: boolean;
  wantsEpoin: boolean;
  wantsNotificationDraft: boolean;
  wantsWaliKelas: boolean;
  wantsClassInfo: boolean;
  wantsSpecificClassDossier: boolean;
  wantsSchedule: boolean;
  wantsTeacherInfo: boolean;
  wantsStudentInfo: boolean;
  wantsNewestStudents: boolean;
  wantsPersonLookup: boolean;
  hasExplicitTopic: boolean;
  hasAnyIntent: boolean;
}

const OFF_TOPIC_ENTITY_REGEX =
  /\b(messi|ronaldo|mbappe|neymar|haaland|yamal|bola|sepak\s*bola|fifa|world\s*cup|piala\s*dunia|ucl|liga|preset|presiden|wapres|menteri|politik|partai|pemilu|cuaca|hujan|gempa|bitcoin|crypto|kripto|saham|forex|resep|masak|film|drakor|anime|manga|lagu|musik|artis|selebriti|penyanyi|game|mlbb|valorant|pubg|minecraft|roblox|chatgpt|claude|won\s+the)\b/i;

const NON_PERSON_STOPWORDS_REGEX =
  /^(halo|hai|hello|hi|hey|ok|oke|siap|terima\s+kasih|makasih|thanks|thank\s+you|test|testing|pagi|siang|sore|malam|apa|kabar|bisa|tidak|bukan|iya|ya|tolong|bantu|bantuan|help|bagaimana|gimana|kenapa|mengapa|kapan|dimana|di\s*mana|siapa|berapa|mana|atau|dan|fitur|educore|sekolah|smk\s*nusantara|jakarta|detail(?:nya)?|rincian(?:nya)?|selengkapnya|lanjut(?:kan)?|siswanya|absennya|kehadirannya|poinnya|jadwalnya|sanksinya|prestasinya|pelanggarannya)$/i;

function cleanPersonQueryCandidate(raw: string): string | undefined {
  const cleaned = raw
    .replace(/[?.!,]+$/g, "")
    .replace(
      /\b(?:di\s*sini|disini|sekolah(?:\s+ini)?|smk\s*nusantara|terdaftar|aktif|sekarang|saat\s+ini|ya|kah|dong|sih|nih|tuh|tolong|coba|cek|carikan|cari)\b/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length < 2) return undefined;

  if (
    OFF_TOPIC_ENTITY_REGEX.test(cleaned) ||
    NON_PERSON_STOPWORDS_REGEX.test(cleaned) ||
    /\b(atau|dan|adalah|berapa|bagaimana|gimana|kenapa|mengapa|selama|dalam|yang|di|ke|dari|hari|minggu|bulan|ini|itu|kelas\w*|attendance|with|for|in|terbaru|baru|ditambahkan|masuk|daftar|terdaftar|semua|siapa|apa|mana|wali\w*|kepala|guru|murid|siswa|pelajar|anak|data|info|profil|nama|bernama|saja|ada|absen\w*|kehadiran|presensi|poin|epoin|jadwal|mapel|sanksi|pelanggaran|prestasi|summary|report|laporan|rekap|statistik)\b/i.test(
      cleaned,
    )
  ) {
    return undefined;
  }

  return cleaned;
}

function classifySchoolIntent(
  prompt: string,
  className?: string,
  studentQuery?: string,
): SchoolIntentFlags {
  const lower = prompt.toLowerCase();
  const isExplicitlyOffTopic = OFF_TOPIC_ENTITY_REGEX.test(lower);
  const attendanceStatus = extractAttendanceStatus(lower);

  const wantsAttendance =
    /\b(absen\w*|kehadiran|presensi|attendance|alpha|alpa|alfa|sakit|izin|ijin|terlambat|late|tidak\s+masuk|tanpa\s+keterangan|yang\s+hadir|daftar\s+hadir)\b/i.test(
      lower,
    );
  const wantsCompare =
    /\b(banding\w*|membanding\w*|perbandingan|antar\s*kelas|setiap\s*kelas|tiap\s*kelas|compare|comparison|ranking\s+kelas|urut\w*\s+kelas)\b/i.test(
      lower,
    );
  const wantsAnomalies =
    /\b(anomali\w*|anomalies|anomaly|perlu\s+(?:diperiksa|diverifikasi|dicek|ditinjau)|diperiksa|diverifikasi|bolos|alpha berulang|jarang masuk|masalah|drop|peringatan dini|flag\w*)\b/i.test(
      lower,
    );
  const wantsRawAttendance =
    /\b(daftar absen|data absen|attendance data|attendance records|riwayat absen|siapa\s+(?:saja\s+)?yang\s+(?:alpha|alpa|alfa|tidak\s+masuk|izin|ijin|sakit|hadir)|siapa\s+(?:siswa|murid)\s+yang\s+(?:alpha|alpa|alfa|tidak\s+masuk|izin|ijin|sakit|hadir))\b/i.test(
      lower,
    ) || Boolean(attendanceStatus);
  const wantsReport = /\b(laporan|ringkasan|rekap|report|summary|statistik)\b/i.test(lower);
  const wantsSchoolSummary =
    /\b(ringkasan sekolah|aktivitas sekolah|school summary|kondisi sekolah|overview sekolah|executive summary|laporan untuk kepala sekolah|jumlah siswa|total siswa|total guru|statistik sekolah|rekap sekolah)\b/i.test(
      lower,
    ) || /\b(ringkasan|laporan|overview|kondisi|statistik)\b.*\bsekolah\b/i.test(lower);
  const wantsEpoin =
    /\b(poin|e-?poin|epoin|pelanggaran|pelanggar|prestasi|berprestasi|sanksi|pembinaan|sp(?:[\s_-]*[123])?|teladan|banding|skors|point|sanction|violation|achievement|tata\s+tertib|disiplin)\b/i.test(
      lower,
    );
  const wantsNotificationDraft =
    /\b(notifikasi|kirim pesan|pemberitahuan|peringatan|kabari|beritahu|notify|notification|alert|draft|persetujuan|approval)\b/i.test(
      lower,
    );
  const wantsWaliKelas = /\b(wali\s*kelas(?:nya)?|homeroom)\b/i.test(lower);
  const wantsClassTeachingQuery =
    Boolean(className) &&
    /\b(mengajar|mapel|mata\s*pelajaran|pengampu)\b/i.test(lower);
  const wantsSchedule =
    /\b(jadwal|schedule|pelajaran|mata\s*pelajaran|mapel|mengajar|pengampu|timetable|roster|piket|duty)\b/i.test(
      lower,
    ) && !/^\s*(?:siapa|guru|cari)\b.*\b(?:guru|pengajar|teacher)\b/i.test(lower);
  const wantsNewestStudents =
    /\b(?:siswa|murid|anak|peserta\s+didik|data\s+siswa)\s+(?:yang\s+)?(?:baru(?:\s+saja)?|terbaru|terakhir)(?:\s+(?:ditambahkan|masuk|daftar|terdaftar|diinput|dibuat))?\b|\b(?:baru(?:\s+saja)?\s+ditambahkan|penambahan\s+(?:siswa|murid|anak)\s+terbaru|anak\s+baru|latest\s+students?|newest\s+students?)\b/i.test(
      lower,
    );
  const isBarePersonQuery =
    Boolean(studentQuery) &&
    /^\s*["']?[A-Za-z0-9][A-Za-z0-9\s.'-]{1,40}["']?\s*\??$/i.test(prompt) &&
    prompt.trim().split(/\s+/).length <= 3;
  const wantsPersonLookup =
    !isExplicitlyOffTopic &&
    Boolean(studentQuery) &&
    !isFollowUpPrompt(lower) &&
    !wantsWaliKelas &&
    !wantsAttendance &&
    !wantsEpoin &&
    !wantsSchedule &&
    !className &&
    !wantsNewestStudents &&
    (/^\s*(?:siapa(?:\s+itu|\s+sih)?|apakah|tolong\s+(?:cek|cari)|cek|cari|info(?:rmasi)?|data|profil|biodata|tentang|kenal(?:\s+dengan)?)\b/i.test(
      lower,
    ) ||
      /\b(?:kelas\s+(?:berapa|apa)|murid|siswa|poinnya|absennya)\b/i.test(lower) ||
      isBarePersonQuery);
  const wantsStudentInfo =
    ((/\b(siswa|murid|pelajar|anak|student|students|nis|nisn)\b/i.test(lower) ||
      wantsNewestStudents ||
      wantsPersonLookup) &&
      (!wantsAttendance || Boolean(studentQuery)) &&
      !wantsEpoin) ||
    wantsNewestStudents;
  const wantsTeacherInfo =
    ((/\b(guru|pengajar|teacher|teachers|staff|staf|nip|nuptk)\b/i.test(lower) &&
      !wantsNotificationDraft &&
      !wantsWaliKelas &&
      !wantsClassTeachingQuery) ||
      wantsPersonLookup) &&
    !wantsNewestStudents;

  const hasNarrowSingleTopic =
    wantsAttendance ||
    wantsRawAttendance ||
    wantsCompare ||
    wantsAnomalies ||
    wantsSchedule ||
    wantsStudentInfo ||
    wantsNewestStudents ||
    wantsPersonLookup ||
    wantsTeacherInfo ||
    wantsEpoin ||
    wantsWaliKelas ||
    wantsReport ||
    wantsSchoolSummary ||
    wantsNotificationDraft;

  const wantsDossierPhrase =
    /\b(data\s+kelas|info\s+kelas|detail\s+kelas|profil\s+kelas|cek\s+kelas|tentang\s+kelas)\b/i.test(
      lower,
    );

  const wantsSpecificClassDossier = Boolean(className) && !hasNarrowSingleTopic;

  const wantsExplicitClassInfo =
    /\b(info kelas|data kelas|detail kelas|profil kelas|cek kelas|tentang kelas|daftar kelas|semua kelas|class info|class information)\b/i.test(
      lower,
    ) ||
    (wantsWaliKelas && !wantsNotificationDraft);
  const wantsClassInfo =
    wantsExplicitClassInfo ||
    wantsSpecificClassDossier ||
    (wantsStudentInfo && Boolean(className));

  const hasExplicitTopic =
    wantsAttendance ||
    wantsRawAttendance ||
    wantsCompare ||
    wantsAnomalies ||
    wantsStudentInfo ||
    wantsNewestStudents ||
    wantsPersonLookup ||
    wantsExplicitClassInfo ||
    wantsDossierPhrase ||
    wantsSchedule ||
    wantsTeacherInfo ||
    wantsEpoin ||
    wantsSchoolSummary ||
    (wantsReport && (wantsCompare || wantsAttendance)) ||
    wantsNotificationDraft;

  const hasAnyIntent = hasExplicitTopic || wantsClassInfo;

  return {
    wantsAttendance,
    attendanceStatus,
    wantsCompare,
    wantsAnomalies,
    wantsRawAttendance,
    wantsReport,
    wantsSchoolSummary,
    wantsEpoin,
    wantsNotificationDraft,
    wantsWaliKelas,
    wantsClassInfo,
    wantsSpecificClassDossier,
    wantsSchedule,
    wantsTeacherInfo,
    wantsStudentInfo,
    wantsNewestStudents,
    wantsPersonLookup,
    hasExplicitTopic,
    hasAnyIntent,
  };
}

function isFollowUpPrompt(lowerPrompt: string): boolean {
  return /\b(bagaimana\s+dengan|gimana\s+dengan|bagaimana\s+kalau|gimana\s+kalau|kalau|kalo|detail(?:nya)?|rincian(?:nya)?|selengkapnya|lanjut(?:kan)?|yang\s+tadi|kelas\s+(?:itu|tersebut)|wali\s*kelasnya|siswanya|absennya|kehadirannya|poinnya|jadwalnya|sanksinya|prestasinya|pelanggarannya)\b/i.test(
    lowerPrompt,
  );
}

function extractStudentQuery(prompt: string): string | undefined {
  const nisMatch = prompt.match(/\b(?:nisn?|id)\s*[:#]?\s*([0-9]{4,20})\b/i);
  if (nisMatch?.[1]) {
    return nisMatch[1].trim();
  }

  // Pattern 1: "apakah <Nama> murid/siswa sekolah disini"
  const beforeRoleMatch = prompt.match(
    /(?:apakah|apa)\s+(?:si\s+)?["']?([A-Za-z][A-Za-z\s.'-]{1,40}?)["']?\s+(?:itu\s+)?(?:merupakan\s+|adalah\s+)?(?:siswa|murid|pelajar|anak\s+didik|student)\b/i,
  );
  if (beforeRoleMatch?.[1]) {
    const cleaned = cleanPersonQueryCandidate(beforeRoleMatch[1]);
    if (cleaned) return cleaned;
  }

  // Pattern 2: "siswa/murid atas nama / bernama <Nama>"
  const afterRoleMatch = prompt.match(
    /\b(?:siswa|murid|student|anak)\s+(?:yang\s+)?(?:atas\s+nama|bernama|nama|named)?\s*["']?([A-Za-z][A-Za-z\s.'-]{1,40})["']?/i,
  );
  if (afterRoleMatch?.[1]) {
    const cleaned = cleanPersonQueryCandidate(afterRoleMatch[1]);
    if (cleaned) return cleaned;
  }

  // Pattern 3: "siapa itu <Nama>" / "profil <Nama>" / "cek data <Nama>"
  const directPersonMatch = prompt.match(
    /^\s*(?:siapa(?:\s+itu|\s+sih)?|tolong\s+(?:cek|cari)|cek|cari|info(?:rmasi)?|data|profil|biodata|tentang|kenal(?:\s+dengan)?|apakah)\s+(?:si\s+)?["']?([A-Za-z][A-Za-z\s.'-]{1,40})["']?\s*\??$/i,
  );
  if (directPersonMatch?.[1]) {
    const cleaned = cleanPersonQueryCandidate(directPersonMatch[1]);
    if (cleaned) return cleaned;
  }

  // Pattern 4: "<Nama> kelas berapa" / "<Nama> itu siapa"
  const beforeQuestionMatch = prompt.match(
    /^\s*(?:siapa|info|profil)?\s*["']?([A-Za-z][A-Za-z\s.'-]{1,35}?)["']?\s+(?:kelas\s+(?:berapa|apa)|itu\s+siapa|poinnya\s+berapa|absennya)\b/i,
  );
  if (beforeQuestionMatch?.[1]) {
    const cleaned = cleanPersonQueryCandidate(beforeQuestionMatch[1]);
    if (cleaned) return cleaned;
  }

  // Pattern 5: Bare person name (1-3 words, e.g. "iqbal", "naufal hidayat", "budi santoso")
  const trimmedPrompt = prompt.trim().replace(/[?.!,]+$/g, "");
  if (
    trimmedPrompt.length >= 2 &&
    trimmedPrompt.length <= 42 &&
    trimmedPrompt.split(/\s+/).length <= 3 &&
    /^[A-Za-z][A-Za-z\s.'-]+$/.test(trimmedPrompt)
  ) {
    const cleaned = cleanPersonQueryCandidate(trimmedPrompt);
    if (cleaned) return cleaned;
  }

  return undefined;
}

export class DeterministicPlannerProvider implements AiModelProvider {
  public readonly providerMode: AiProviderMode = "deterministic-fallback";
  public readonly modelName = "deterministic-planner-v1";

  async generateTurn(input: AiModelTurnInput): Promise<AiModelTurnResult> {
    const locale = detectLocale(input.prompt, input.locale);

    // Turn 2+: Summarize real tool observations without inventing any data.
    if (input.toolObservations && input.toolObservations.length > 0) {
      const succeeded = input.toolObservations.filter((obs) => obs.ok);
      const failed = input.toolObservations.filter((obs) => !obs.ok);

      const lines: string[] = [];
      if (locale === "en") {
        lines.push(
          `Executed ${input.toolObservations.length} verified school tool(s) (${succeeded.length} succeeded, ${failed.length} failed).`,
        );
        for (const obs of succeeded) {
          lines.push(`- ${obs.name}: completed with verified database output.`);
        }
        for (const obs of failed) {
          lines.push(`- ${obs.name}: failed (${obs.error ?? "unknown error"}).`);
        }
      } else {
        lines.push(
          `Menjalankan ${input.toolObservations.length} alat terverifikasi (${succeeded.length} berhasil, ${failed.length} gagal).`,
        );
        for (const obs of succeeded) {
          lines.push(`- ${obs.name}: selesai dengan data terverifikasi dari database.`);
        }
        for (const obs of failed) {
          lines.push(`- ${obs.name}: gagal (${obs.error ?? "kesalahan tidak diketahui"}).`);
        }
      }

      return {
        providerMode: this.providerMode,
        modelName: this.modelName,
        text: lines.join("\n"),
        toolCalls: [],
        finishReason: "stop",
      };
    }

    const prompt = input.prompt.trim();
    const lower = prompt.toLowerCase();

    const isGreetingOnly =
      /^(halo|hai|hello|hi|selamat (pagi|siang|sore|malam)|apa yang bisa|what can you do|help|bantuan)[!?. ]*$/i.test(
        lower,
      );

    if (isGreetingOnly) {
      const text =
        locale === "en"
          ? "Hello! I am EduCore AI. I can help you analyze attendance, compare class attendance, detect attendance anomalies, inspect E-Poin records/sanctions, check student/class/teacher/schedule information, generate reports, and prepare notification drafts requiring human approval."
          : "Halo! Saya EduCore AI. Saya dapat membantu menganalisis absensi, membandingkan kehadiran antar kelas, mendeteksi anomali kehadiran, memeriksa ringkasan E-Poin (pelanggaran/prestasi/sanksi SP), memeriksa informasi siswa/kelas/guru/jadwal, membuat laporan, serta menyiapkan draf notifikasi yang memerlukan persetujuan pimpinan.";
      return {
        providerMode: this.providerMode,
        modelName: this.modelName,
        text,
        toolCalls: [],
        finishReason: "stop",
      };
    }

    const dateRange = extractDateRange(lower);
    const directClassName = extractClassName(prompt);
    const studentQuery = extractStudentQuery(prompt);
    const teacherQuery = extractTeacherQuery(prompt);
    const directIntents = classifySchoolIntent(
      prompt,
      directClassName,
      studentQuery,
    );

    const historyMessages = input.history ?? [];
    let inheritedClassName: string | undefined;
    let inheritedIntents: SchoolIntentFlags | undefined;

    for (let i = historyMessages.length - 1; i >= 0; i--) {
      const histMsg = historyMessages[i];
      if (!histMsg?.content) continue;
      if (!inheritedClassName) {
        inheritedClassName = extractClassName(histMsg.content);
      }
      if (histMsg.role === "user" && !inheritedIntents) {
        const prevClass = extractClassName(histMsg.content);
        const prevStudent = extractStudentQuery(histMsg.content);
        const prevFlags = classifySchoolIntent(
          histMsg.content,
          prevClass,
          prevStudent,
        );
        if (prevFlags.hasAnyIntent) {
          inheritedIntents = prevFlags;
        }
      }
      if (inheritedClassName && inheritedIntents) break;
    }

    const followUpSignal = isFollowUpPrompt(lower);
    const shouldInheritClass =
      followUpSignal ||
      (directIntents.wantsWaliKelas && !directClassName) ||
      (directIntents.hasAnyIntent &&
        !directIntents.hasExplicitTopic &&
        !directIntents.wantsPersonLookup);

    const className =
      directClassName ??
      (shouldInheritClass &&
      !directIntents.wantsPersonLookup &&
      !directIntents.wantsNewestStudents &&
      !directIntents.wantsSchoolSummary &&
      !directIntents.wantsCompare &&
      !directIntents.wantsTeacherInfo
        ? inheritedClassName
        : undefined);

    let intents = directIntents;
    if (
      followUpSignal &&
      inheritedIntents &&
      (!directIntents.hasAnyIntent || !directIntents.hasExplicitTopic)
    ) {
      intents = {
        ...inheritedIntents,
        wantsNotificationDraft: false,
        wantsRawAttendance:
          inheritedIntents.wantsRawAttendance ||
          (inheritedIntents.wantsAttendance && /\b(detail|rincian|selengkapnya)\b/i.test(lower)),
      };
    }

    const guidanceTier = extractGuidanceTier(lower, intents.wantsEpoin);
    const includeClassDossier =
      intents.wantsSpecificClassDossier && Boolean(className);
    const shouldFetchClassInfo = intents.wantsClassInfo || includeClassDossier;
    const shouldFetchStudentInfo =
      intents.wantsStudentInfo || includeClassDossier;
    const shouldFetchAttendanceSummary =
      intents.wantsAttendance || includeClassDossier;
    const shouldFetchSchedule = intents.wantsSchedule || includeClassDossier;
    const shouldFetchEpoin = intents.wantsEpoin || includeClassDossier;
    const plannedCalls: AiToolCallRequest[] = [];

    if (shouldFetchClassInfo) {
      plannedCalls.push({
        id: crypto.randomUUID(),
        name: "get_class_information",
        args: {
          ...(className ? { className } : {}),
        },
      });
    }

    if (shouldFetchStudentInfo) {
      plannedCalls.push({
        id: crypto.randomUUID(),
        name: "get_student_information",
        args: {
          ...(studentQuery ? { query: studentQuery } : {}),
          ...(className ? { className } : {}),
          ...(intents.wantsNewestStudents
            ? { sort_by: "newest", limit: 15 }
            : {}),
        },
      });
    }

    if (shouldFetchAttendanceSummary) {
      plannedCalls.push({
        id: crypto.randomUUID(),
        name: "get_attendance_summary",
        args: {
          startDate: dateRange.startDate,
          endDate: dateRange.endDate,
          ...(className ? { className } : {}),
        },
      });
    }

    if (intents.wantsRawAttendance) {
      plannedCalls.push({
        id: crypto.randomUUID(),
        name: "get_attendance_data",
        args: {
          startDate: dateRange.startDate,
          endDate: dateRange.endDate,
          ...(className ? { className } : {}),
          ...(intents.attendanceStatus
            ? { attendance_status: intents.attendanceStatus }
            : {}),
        },
      });
    }

    if (intents.wantsCompare) {
      plannedCalls.push({
        id: crypto.randomUUID(),
        name: "compare_class_attendance",
        args: {
          startDate: dateRange.startDate,
          endDate: dateRange.endDate,
        },
      });
    }

    if (intents.wantsAnomalies) {
      plannedCalls.push({
        id: crypto.randomUUID(),
        name: "identify_attendance_anomalies",
        args: {
          startDate: dateRange.startDate,
          endDate: dateRange.endDate,
          ...(className ? { className } : {}),
        },
      });
    }

    if (shouldFetchSchedule) {
      plannedCalls.push({
        id: crypto.randomUUID(),
        name: "get_class_schedule",
        args: {
          ...(className ? { className } : {}),
        },
      });
    }

    if (intents.wantsTeacherInfo) {
      const effectiveTeacherSearch = teacherQuery ?? (intents.wantsPersonLookup ? studentQuery : undefined);
      plannedCalls.push({
        id: crypto.randomUUID(),
        name: "get_teacher_information",
        args: {
          ...(effectiveTeacherSearch ? { search: effectiveTeacherSearch } : {}),
        },
      });
    }

    if (shouldFetchEpoin) {
      plannedCalls.push({
        id: crypto.randomUUID(),
        name: "get_epoin_overview",
        args: {
          ...(className ? { className } : {}),
          ...(guidanceTier ? { guidance_tier: guidanceTier } : {}),
        },
      });
    }

    if (intents.wantsSchoolSummary) {
      plannedCalls.push({
        id: crypto.randomUUID(),
        name: "generate_school_summary",
        args: {
          startDate: dateRange.startDate,
          endDate: dateRange.endDate,
        },
      });
    } else if (intents.wantsReport && intents.wantsCompare) {
      plannedCalls.push({
        id: crypto.randomUUID(),
        name: "generate_class_comparison_report",
        args: {
          startDate: dateRange.startDate,
          endDate: dateRange.endDate,
        },
      });
    } else if (intents.wantsReport && intents.wantsAttendance) {
      plannedCalls.push({
        id: crypto.randomUUID(),
        name: "generate_attendance_report",
        args: {
          startDate: dateRange.startDate,
          endDate: dateRange.endDate,
          ...(className ? { className } : {}),
        },
      });
    }

    if (intents.wantsNotificationDraft) {
      const targetRole = /\b(wali kelas|guru|homeroom|teacher)\b/i.test(lower)
        ? "GURU"
        : /\b(wakil|wakasek)\b/i.test(lower)
          ? "WAKIL_KEPALA_SEKOLAH"
          : "GURU";
      plannedCalls.push({
        id: crypto.randomUUID(),
        name: "draft_notification",
        args: {
          title:
            locale === "en"
              ? "Attendance & Follow-Up Notice"
              : "Pemberitahuan Tindak Lanjut Kehadiran",
          message:
            locale === "en"
              ? `Draft notification prepared for ${targetRole} based on verified period ${dateRange.startDate} to ${dateRange.endDate}.`
              : `Draf notifikasi disiapkan untuk ${targetRole} berdasarkan data terverifikasi periode ${dateRange.startDate} s.d. ${dateRange.endDate}.`,
          targetRole,
          ...(className ? { className } : {}),
          requiresApproval: true,
        },
      });
    }

    // Out-of-scope / non-school queries: politely refuse without running tools or inventing data
    if (plannedCalls.length === 0) {
      const refusalText =
        locale === "en"
          ? "Sorry, I can only assist with SMK Nusantara Jakarta school operations inside EduCore Suite (such as attendance analysis, class comparisons, attendance anomalies, E-Poin sanctions & achievements, student/class/teacher/schedule lookups, school reports, and notification drafts). I cannot answer questions outside school data and operations."
          : "Maaf, saya hanya dapat membantu urusan operasional sekolah SMK Nusantara Jakarta di EduCore Suite (seperti analisis absensi, perbandingan kehadiran kelas, deteksi anomali, ringkasan E-Poin/sanksi/prestasi, informasi siswa/kelas/guru/jadwal, pembuatan laporan, dan draf notifikasi). Saya tidak menjawab pertanyaan di luar cakupan data dan pengetahuan sistem sekolah.";

      return {
        providerMode: this.providerMode,
        modelName: this.modelName,
        text: refusalText,
        toolCalls: [],
        finishReason: "stop",
      };
    }

    const allowedToolNames = new Set(input.tools.map((t) => t.name));
    const filteredCalls =
      allowedToolNames.size > 0
        ? plannedCalls.filter((call) => allowedToolNames.has(call.name))
        : plannedCalls;

    return {
      providerMode: this.providerMode,
      modelName: this.modelName,
      text:
        locale === "en"
          ? `Prepared ${filteredCalls.length} deterministic tool step(s) for execution.`
          : `Menyiapkan ${filteredCalls.length} langkah alat deterministik untuk dieksekusi.`,
      toolCalls: filteredCalls,
      finishReason: filteredCalls.length > 0 ? "tool_calls" : "stop",
    };
  }
}

export function getAiProvider(): AiModelProvider {
  const env = getEnv();
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (apiKey) {
    return new GeminiProvider(apiKey, env.GEMINI_MODEL);
  }
  return new DeterministicPlannerProvider();
}

export function getFallbackAiProvider(): AiModelProvider {
  return new DeterministicPlannerProvider();
}
