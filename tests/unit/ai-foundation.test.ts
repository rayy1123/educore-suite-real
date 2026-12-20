import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "../helpers/supabase-mock";

const db = vi.hoisted(() => ({
  value: null as ReturnType<typeof createSupabaseMock> | null,
}));

vi.mock("@/lib/db", () => ({
  get supabaseAdmin() {
    return db.value!.supabaseAdmin;
  },
}));

import { resetEnvCache } from "@/lib/env";
import {
  aiApprovalDecisionSchema,
  aiSessionListQuerySchema,
  createAiSessionSchema,
  sendAiMessageSchema,
} from "@/lib/validators/ai";
import {
  DeterministicPlannerProvider,
  GeminiProvider,
  extractClassName,
  getAiProvider,
} from "@/modules/ai/provider";
import {
  cancelOrDeleteAiSession,
  createAiSession,
  getAiSessionDetail,
  listAiSessions,
} from "@/modules/ai/session.service";
import type { AuthenticatedContext } from "@/modules/auth/rbac.guard";
import { aiMessageRateLimiter } from "@/modules/auth/rate-limit";

describe("EduCore AI Phase 1 Foundation", () => {
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  const originalGeminiModel = process.env.GEMINI_MODEL;

  beforeEach(() => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
    resetEnvCache();
    aiMessageRateLimiter.reset();
    db.value = createSupabaseMock();
  });

  afterEach(() => {
    if (originalGeminiKey !== undefined) {
      process.env.GEMINI_API_KEY = originalGeminiKey;
    } else {
      delete process.env.GEMINI_API_KEY;
    }
    if (originalGeminiModel !== undefined) {
      process.env.GEMINI_MODEL = originalGeminiModel;
    } else {
      delete process.env.GEMINI_MODEL;
    }
    resetEnvCache();
    vi.restoreAllMocks();
  });

  describe("getAiProvider & GeminiProvider", () => {
    it("falls back to DeterministicPlannerProvider when GEMINI_API_KEY is unset", () => {
      const provider = getAiProvider();
      expect(provider).toBeInstanceOf(DeterministicPlannerProvider);
      expect(provider.providerMode).toBe("deterministic-fallback");
    });

    it("returns GeminiProvider when GEMINI_API_KEY is configured", () => {
      process.env.GEMINI_API_KEY = "test-gemini-secret-key-value";
      process.env.GEMINI_MODEL = "gemini-3.5-flash-lite";
      resetEnvCache();

      const provider = getAiProvider();
      expect(provider).toBeInstanceOf(GeminiProvider);
      expect(provider.providerMode).toBe("gemini");
      expect(provider.modelName).toBe("gemini-3.5-flash-lite");
    });

    it("sends x-goog-api-key header without leaking key in URL or error messages", async () => {
      const secretKey = "AIzaSySecretKeyShouldNeverLeak";
      const fetchMock = vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        text: async () =>
          JSON.stringify({
            error: {
              message: `API key ${secretKey} is invalid`,
            },
          }),
      });
      vi.stubGlobal("fetch", fetchMock);

      const provider = new GeminiProvider(secretKey, "gemini-3.5-flash-lite");

      await expect(
        provider.generateTurn({
          systemInstruction: "You are EduCore AI.",
          prompt: "Ringkasan absensi minggu ini",
          tools: [],
        }),
      ).rejects.toThrow(/\[REDACTED\]/);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, options] = fetchMock.mock.calls[0] as [
        string,
        RequestInit & { headers: Record<string, string> },
      ];
      expect(url).toBe(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
      );
      expect(url).not.toContain(secretKey);
      expect(options.headers["x-goog-api-key"]).toBe(secretKey);
    });

    it("preserves thoughtSignature across multi-turn functionCall and functionResponse replay", async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        functionCall: {
                          name: "get_attendance_summary",
                          args: { start_date: "2026-12-08", end_date: "2026-12-14" },
                        },
                        thoughtSignature: "sig_test_123",
                      },
                    ],
                  },
                },
              ],
            }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [{ text: "Ringkasan siap." }],
                  },
                },
              ],
            }),
        });
      vi.stubGlobal("fetch", fetchMock);

      const provider = new GeminiProvider("test-key", "gemini-3.5-flash-lite");
      const turn1 = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "Ringkasan absensi minggu ini",
        tools: [],
      });

      expect(turn1.toolCalls).toHaveLength(1);
      expect(turn1.toolCalls[0]?.thoughtSignature).toBe("sig_test_123");

      const turn2 = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "",
        history: [
          { role: "user", content: "Ringkasan absensi minggu ini" },
          { role: "assistant", content: turn1.text, toolCalls: turn1.toolCalls },
          {
            role: "tool",
            content: "",
            toolResults: [{ name: "get_attendance_summary", ok: true, data: { hadir: 10 } }],
          },
        ],
        tools: [],
      });

      expect(turn2.text).toBe("Ringkasan siap.");
      const secondCallBody = JSON.parse(
        String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body),
      ) as { contents: Array<{ role: string; parts: Array<Record<string, unknown>> }> };
      const modelPart = secondCallBody.contents.find((c) => c.role === "model")?.parts[0];
      expect(modelPart?.thoughtSignature).toBe("sig_test_123");
    });
  });

  describe("DeterministicPlannerProvider intent recognition", () => {
    it("recognizes multi-step Indonesian attendance, comparison, anomaly, report, and notification intents", async () => {
      const provider = new DeterministicPlannerProvider();
      const result = await provider.generateTurn({
        systemInstruction: "System",
        prompt:
          "Analisis absensi siswa selama satu minggu terakhir, bandingkan antar kelas, identifikasi anomali, buat ringkasan laporan, dan siapkan draft notifikasi untuk wali kelas.",
        tools: [],
      });

      expect(result.providerMode).toBe("deterministic-fallback");
      expect(result.finishReason).toBe("tool_calls");

      const toolNames = result.toolCalls.map((c) => c.name);
      expect(toolNames).toContain("get_attendance_summary");
      expect(toolNames).toContain("compare_class_attendance");
      expect(toolNames).toContain("identify_attendance_anomalies");
      expect(toolNames).toContain("generate_class_comparison_report");
      expect(toolNames).toContain("draft_notification");
    });

    it("recognizes English student, schedule, and attendance anomaly intents", async () => {
      const provider = new DeterministicPlannerProvider();
      const result = await provider.generateTurn({
        systemInstruction: "System",
        prompt:
          "Compare class attendance for the last month, detect attendance anomalies, and show the class schedule for X RPL 1.",
        tools: [],
      });

      const toolNames = result.toolCalls.map((c) => c.name);
      expect(toolNames).toContain("get_attendance_summary");
      expect(toolNames).toContain("compare_class_attendance");
      expect(toolNames).toContain("identify_attendance_anomalies");
      expect(toolNames).toContain("get_class_schedule");

      const scheduleCall = result.toolCalls.find(
        (c) => c.name === "get_class_schedule",
      );
      expect(scheduleCall?.args.className).toBe("X RPL 1");
    });

    it("summarizes real tool observations without fabricating database outputs", async () => {
      const provider = new DeterministicPlannerProvider();
      const result = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "Analisis absensi hari ini",
        tools: [],
        toolObservations: [
          {
            name: "get_attendance_summary",
            ok: true,
            data: { totalStudents: 120, hadir: 115 },
          },
          {
            name: "identify_attendance_anomalies",
            ok: false,
            error: "No attendance sessions found",
          },
        ],
      });

      expect(result.finishReason).toBe("stop");
      expect(result.toolCalls).toHaveLength(0);
      expect(result.text).toContain("get_attendance_summary");
      expect(result.text).toContain("identify_attendance_anomalies");
    });

    it("politely declines out-of-scope prompts without calling any tools", async () => {
      const provider = new DeterministicPlannerProvider();
      const idResult = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "messi atau ronaldo",
        tools: [],
      });

      expect(idResult.finishReason).toBe("stop");
      expect(idResult.toolCalls).toHaveLength(0);
      expect(idResult.text).toMatch(/maaf|di luar cakupan/i);

      const enResult = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "Who won the World Cup?",
        tools: [],
      });
      expect(enResult.finishReason).toBe("stop");
      expect(enResult.toolCalls).toHaveLength(0);
    });

    it("resolves multi-turn follow-up context, E-Poin intents, and specific queries without over-triggering", async () => {
      const provider = new DeterministicPlannerProvider();

      // 1. E-Poin intent with SP tier
      const epoinResult = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "Bagaimana status E-Poin, pelanggaran, prestasi, dan sanksi SP 1?",
        tools: [],
      });
      expect(epoinResult.finishReason).toBe("tool_calls");
      expect(epoinResult.toolCalls.map((c) => c.name)).toContain("get_epoin_overview");
      const epoinCall = epoinResult.toolCalls.find((c) => c.name === "get_epoin_overview");
      expect(epoinCall?.args.guidance_tier).toBe("SP_1");

      // 2. Specific Wali Kelas query does not trigger generate_school_summary
      const waliResult = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "Siapa wali kelas X DKV 1?",
        tools: [],
      });
      expect(waliResult.toolCalls.map((c) => c.name)).toEqual(["get_class_information"]);
      expect(waliResult.toolCalls[0]?.args.className).toBe("X DKV 1");

      // 3. Follow-up "siapa wali kelasnya?" inherits class context from history
      const followUpWali = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "siapa wali kelasnya?",
        history: [
          { role: "user", content: "Cek absensi kelas X DKV 1 minggu ini" },
          { role: "assistant", content: "Ringkasan kehadiran kelas X DKV 1..." },
        ],
        tools: [],
      });
      expect(followUpWali.toolCalls.map((c) => c.name)).toEqual(["get_class_information"]);
      expect(followUpWali.toolCalls[0]?.args.className).toBe("X DKV 1");

      // 4. Follow-up "bagaimana dengan X DKV 1?" inherits prior topic
      const followUpClassSwap = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "bagaimana dengan X DKV 1?",
        history: [
          { role: "user", content: "Tampilkan ringkasan E-Poin kelas X RPL 1" },
          { role: "assistant", content: "Ringkasan E-Poin X RPL 1..." },
        ],
        tools: [],
      });
      expect(followUpClassSwap.toolCalls.map((c) => c.name)).toEqual(["get_epoin_overview"]);
      expect(followUpClassSwap.toolCalls[0]?.args.className).toBe("X DKV 1");

      // 5. Follow-up "detailnya?" inherits prior class and topic
      const followUpDetail = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "detailnya?",
        history: [
          { role: "user", content: "Tampilkan E-Poin kelas X DKV 1" },
          { role: "assistant", content: "Ringkasan E-Poin..." },
        ],
        tools: [],
      });
      expect(followUpDetail.toolCalls.map((c) => c.name)).toEqual(["get_epoin_overview"]);
      expect(followUpDetail.toolCalls[0]?.args.className).toBe("X DKV 1");

      // 6. Out-of-scope query still refuses even with school history
      const outOfScopeWithHistory = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "messi atau ronaldo",
        history: [
          { role: "user", content: "Cek absensi kelas X DKV 1" },
          { role: "assistant", content: "Kehadiran X DKV 1..." },
        ],
        tools: [],
      });
      expect(outOfScopeWithHistory.finishReason).toBe("stop");
      expect(outOfScopeWithHistory.toolCalls).toHaveLength(0);
    });

    it("extracts full class names (XI/XII/X) without prefix truncation or trailing stopwords", () => {
      expect(extractClassName("saya data kelas xi rpl 1")).toBe("xi rpl 1");
      expect(extractClassName("detail kelas xii rpl 1 kemarin")).toBe("xii rpl 1");
      expect(extractClassName("cek kelas X DKV 1 minggu ini")).toBe("X DKV 1");
      expect(extractClassName("info kelas XI TKJ 1 dong")).toBe("XI TKJ 1");
      expect(extractClassName("kelas XI RPL.1 hari ini")).toBe("XI RPL 1");
      expect(extractClassName("bagaimana dengan xi rpl 1?")).toBe("xi rpl 1");
      expect(extractClassName("kalau x dkv 1?")).toBe("x dkv 1");
    });

    it("plans scoped Class Dossier tools for general class queries and crisp tools for natural Indonesian queries", async () => {
      const provider = new DeterministicPlannerProvider();

      // 1. General class dossier query: "saya data kelas xi rpl 1"
      const dossierResult = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "saya data kelas xi rpl 1",
        tools: [],
      });
      expect(dossierResult.finishReason).toBe("tool_calls");
      const dossierTools = dossierResult.toolCalls.map((c) => c.name);
      expect(dossierTools).toEqual([
        "get_class_information",
        "get_student_information",
        "get_attendance_summary",
        "get_class_schedule",
        "get_epoin_overview",
      ]);
      for (const call of dossierResult.toolCalls) {
        expect(call.args.className).toBe("xi rpl 1");
      }

      // 2. Narrow student list query: "siapa saja siswa di X DKV 1?"
      const studentListResult = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "siapa saja siswa di X DKV 1?",
        tools: [],
      });
      expect(studentListResult.toolCalls.map((c) => c.name)).toEqual([
        "get_class_information",
        "get_student_information",
      ]);
      for (const call of studentListResult.toolCalls) {
        expect(call.args.className).toBe("X DKV 1");
      }

      // 3. Attendance status query: "siapa yang alpha minggu ini?"
      const alphaResult = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "siapa yang alpha minggu ini?",
        tools: [],
      });
      expect(alphaResult.toolCalls.map((c) => c.name)).toEqual([
        "get_attendance_summary",
        "get_attendance_data",
      ]);
      const rawAttCall = alphaResult.toolCalls.find(
        (c) => c.name === "get_attendance_data",
      );
      expect(rawAttCall?.args.attendance_status).toBe("ALPHA");

      // 4. Class teachers / subjects query: "guru siapa saja yang mengajar di XI RPL 1?"
      const classTeachResult = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "guru siapa saja yang mengajar di XI RPL 1?",
        tools: [],
      });
      expect(classTeachResult.toolCalls.map((c) => c.name)).toEqual([
        "get_class_schedule",
      ]);
      expect(classTeachResult.toolCalls[0]?.args.className).toBe("XI RPL 1");

      // 5. E-Poin SP 1 & Teladan queries
      const sp1Result = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "siapa yang kena sp 1?",
        tools: [],
      });
      expect(sp1Result.toolCalls.map((c) => c.name)).toEqual(["get_epoin_overview"]);
      expect(sp1Result.toolCalls[0]?.args.guidance_tier).toBe("SP_1");

      const teladanResult = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "siapa siswa teladan?",
        tools: [],
      });
      expect(teladanResult.toolCalls.map((c) => c.name)).toEqual(["get_epoin_overview"]);
      expect(teladanResult.toolCalls[0]?.args.guidance_tier).toBe("TELADAN");

      // 6. Follow-up after Class Dossier inherits dossier intent for new class
      const dossierFollowUp = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "kalau x dkv 1?",
        history: [
          { role: "user", content: "saya data kelas xi rpl 1" },
          { role: "assistant", content: "Profil kelas XI RPL 1..." },
        ],
        tools: [],
      });
      expect(dossierFollowUp.toolCalls.map((c) => c.name)).toEqual([
        "get_class_information",
        "get_student_information",
        "get_attendance_summary",
        "get_class_schedule",
        "get_epoin_overview",
      ]);
      for (const call of dossierFollowUp.toolCalls) {
        expect(call.args.className).toBe("x dkv 1");
      }
    });
  });

  describe("Zod validators in src/lib/validators/ai.ts", () => {
    it("validates createAiSessionSchema strictly", () => {
      expect(createAiSessionSchema.parse({})).toEqual({});
      expect(createAiSessionSchema.parse({ title: "  Analisis Mingguan  " })).toEqual({
        title: "Analisis Mingguan",
      });
      expect(() => createAiSessionSchema.parse({ title: "" })).toThrow();
      expect(() =>
        createAiSessionSchema.parse({ title: "OK", schoolId: "other" }),
      ).toThrow();
    });

    it("validates sendAiMessageSchema strictly", () => {
      expect(
        sendAiMessageSchema.parse({ prompt: "  Cek absensi hari ini  " }),
      ).toEqual({ prompt: "Cek absensi hari ini" });
      expect(() => sendAiMessageSchema.parse({ prompt: "   " })).toThrow();
      expect(() =>
        sendAiMessageSchema.parse({ prompt: "a".repeat(4001) }),
      ).toThrow();
      expect(() =>
        sendAiMessageSchema.parse({ prompt: "Hello", extra: 1 }),
      ).toThrow();
    });

    it("validates aiSessionListQuerySchema defaults and scope", () => {
      expect(aiSessionListQuerySchema.parse({})).toEqual({
        page: 1,
        limit: 20,
        scope: "own",
      });
      expect(
        aiSessionListQuerySchema.parse({
          page: "2",
          limit: "50",
          status: "ACTIVE",
          scope: "all",
        }),
      ).toEqual({
        page: 2,
        limit: 50,
        status: "ACTIVE",
        scope: "all",
      });
      expect(() =>
        aiSessionListQuerySchema.parse({ scope: "invalid" }),
      ).toThrow();
    });

    it("validates aiApprovalDecisionSchema strictly", () => {
      expect(aiApprovalDecisionSchema.parse({})).toEqual({});
      expect(
        aiApprovalDecisionSchema.parse({ reason: "  Disetujui untuk dikirim  " }),
      ).toEqual({ reason: "Disetujui untuk dikirim" });
      expect(() => aiApprovalDecisionSchema.parse({ reason: "  " })).toThrow();
      expect(() =>
        aiApprovalDecisionSchema.parse({ reason: "OK", unexpected: true }),
      ).toThrow();
    });
  });

  describe("aiMessageRateLimiter", () => {
    it("allows up to 20 requests per minute per userId and blocks the 21st", () => {
      const now = 1_700_000_000_000;
      const userKey = "user-ai-1";

      for (let i = 0; i < 20; i++) {
        const res = aiMessageRateLimiter.check(userKey, now + i * 100);
        expect(res.allowed).toBe(true);
        expect(res.remaining).toBe(19 - i);
      }

      const blocked = aiMessageRateLimiter.check(userKey, now + 5_000);
      expect(blocked.allowed).toBe(false);
      expect(blocked.remaining).toBe(0);
      expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);

      // Different user has independent quota
      const otherUser = aiMessageRateLimiter.check("user-ai-2", now + 5_000);
      expect(otherUser.allowed).toBe(true);
      expect(otherUser.remaining).toBe(19);

      // After 61 seconds window slides and allows requests again
      const afterWindow = aiMessageRateLimiter.check(userKey, now + 61_000);
      expect(afterWindow.allowed).toBe(true);
    });
  });

  describe("AI Session Service scoping and ownership", () => {
    const guruAuth: AuthenticatedContext = {
      userId: "11111111-1111-4111-8111-111111111111",
      username: "guru1",
      roleCode: "GURU",
      sessionId: "sess-auth-1",
      studentId: null,
      teacherId: "teacher-1",
    };
    const adminAuth: AuthenticatedContext = {
      userId: "22222222-2222-4222-8222-222222222222",
      username: "admin",
      roleCode: "ADMIN",
      sessionId: "sess-auth-2",
      studentId: null,
      teacherId: null,
    };
    const siswaAuth: AuthenticatedContext = {
      userId: "33333333-3333-4333-8333-333333333333",
      username: "siswa1",
      roleCode: "SISWA",
      sessionId: "sess-auth-3",
      studentId: "student-1",
      teacherId: null,
    };
    const sessionId = "44444444-4444-4444-8444-444444444444";

    it("denies SISWA across all session service operations", async () => {
      await expect(
        listAiSessions(siswaAuth, { page: 1, limit: 20, scope: "own" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(createAiSession(siswaAuth, "Test")).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(
        getAiSessionDetail(siswaAuth, sessionId),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        cancelOrDeleteAiSession(siswaAuth, sessionId),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(db.value!.calls).toHaveLength(0);
    });

    it("scopes listAiSessions to own userId + default schoolId unless ADMIN with scope=all", async () => {
      db.value!.queueResult("AiSession", { data: [], error: null, count: 0 });
      await listAiSessions(guruAuth, { page: 1, limit: 20, scope: "all" });

      const guruFilters = db.value!.calls[0]!.filters;
      expect(guruFilters).toContainEqual({
        method: "eq",
        args: ["schoolId", "default"],
      });
      expect(guruFilters).toContainEqual({
        method: "eq",
        args: ["userId", guruAuth.userId],
      });

      db.value!.reset();
      db.value!.queueResult("AiSession", { data: [], error: null, count: 0 });
      await listAiSessions(adminAuth, { page: 1, limit: 20, scope: "all" });

      const adminFilters = db.value!.calls[0]!.filters;
      expect(adminFilters).toContainEqual({
        method: "eq",
        args: ["schoolId", "default"],
      });
      expect(
        adminFilters.some(
          (f) => f.method === "eq" && f.args[0] === "userId",
        ),
      ).toBe(false);
    });

    it("enforces ownership on getAiSessionDetail and allows ADMIN read", async () => {
      db.value!.queueResult("AiSession", {
        data: {
          id: sessionId,
          userId: adminAuth.userId,
          schoolId: "default",
          title: "Admin Session",
          status: "ACTIVE",
          providerMode: "deterministic-fallback",
          createdAt: "2026-12-12T00:00:00Z",
          updatedAt: "2026-12-12T00:00:00Z",
        },
        error: null,
      });

      await expect(
        getAiSessionDetail(guruAuth, sessionId),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      db.value!.queueResult("AiSession", {
        data: {
          id: sessionId,
          userId: guruAuth.userId,
          schoolId: "default",
          title: "Guru Session",
          status: "ACTIVE",
          providerMode: "deterministic-fallback",
          createdAt: "2026-12-12T00:00:00Z",
          updatedAt: "2026-12-12T00:00:00Z",
        },
        error: null,
      });
      db.value!.queueResult("AiMessage", { data: [], error: null });
      db.value!.queueResult("AiTask", { data: [], error: null });
      db.value!.queueResult("AiToolLog", { data: [], error: null });
      db.value!.queueResult("AiApproval", { data: [], error: null });

      const detail = await getAiSessionDetail(adminAuth, sessionId);
      expect(detail.session.id).toBe(sessionId);
      expect(detail.messages).toEqual([]);
      expect(detail.tasks).toEqual([]);
      expect(detail.toolLogs).toEqual([]);
      expect(detail.approvals).toEqual([]);
    });

    it("plans person and newest-student lookups without leaking off-topic queries", async () => {
      const provider = new DeterministicPlannerProvider();

      const siapaIqbal = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "siapa itu iqbal",
        tools: [],
      });
      expect(siapaIqbal.finishReason).toBe("tool_calls");
      expect(siapaIqbal.toolCalls.map((c) => c.name)).toEqual([
        "get_student_information",
        "get_teacher_information",
      ]);
      expect(siapaIqbal.toolCalls[0]?.args.query).toBe("iqbal");
      expect(siapaIqbal.toolCalls[1]?.args.search).toBe("iqbal");

      const apakahIqbalMurid = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "apakah iqbal murid sekolah disini",
        tools: [],
      });
      expect(apakahIqbalMurid.finishReason).toBe("tool_calls");
      expect(
        apakahIqbalMurid.toolCalls.find((c) => c.name === "get_student_information")?.args
          .query,
      ).toBe("iqbal");

      const siapaNauval = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "siapa itu nauval",
        tools: [],
      });
      expect(siapaNauval.finishReason).toBe("tool_calls");
      expect(siapaNauval.toolCalls[0]?.args.query).toBe("nauval");

      const newestStudent = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "siapa siswa terbaru yang baru ditambahkan",
        tools: [],
      });
      expect(newestStudent.finishReason).toBe("tool_calls");
      expect(newestStudent.toolCalls.map((c) => c.name)).toEqual([
        "get_student_information",
      ]);
      expect(newestStudent.toolCalls[0]?.args.sort_by).toBe("newest");

      const offTopicPerson = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "siapa itu messi",
        tools: [],
      });
      expect(offTopicPerson.finishReason).toBe("stop");
      expect(offTopicPerson.toolCalls).toHaveLength(0);

      // Bare person names without "siapa", and standalone person queries ignoring prior class context
      const siapaNaufalAfterClass = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "siapa naufal",
        history: [
          { role: "user", content: "saya data kelas x dkv 1" },
          { role: "assistant", content: "Profil kelas X DKV 1..." },
        ],
        tools: [],
      });
      expect(siapaNaufalAfterClass.toolCalls[0]?.args.className).toBeUndefined();
      expect(siapaNaufalAfterClass.toolCalls[0]?.args.query).toBe("naufal");

      const bareFullName = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "naufal hidayat",
        tools: [],
      });
      expect(bareFullName.finishReason).toBe("tool_calls");
      expect(bareFullName.toolCalls.map((c) => c.name)).toEqual([
        "get_student_information",
        "get_teacher_information",
      ]);
      expect(bareFullName.toolCalls[0]?.args.query).toBe("naufal hidayat");

      const bareFirstName = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "iqbal",
        tools: [],
      });
      expect(bareFirstName.finishReason).toBe("tool_calls");
      expect(bareFirstName.toolCalls[0]?.args.query).toBe("iqbal");

      const teacherSubject = await provider.generateTurn({
        systemInstruction: "System",
        prompt: "siapa guru matematika",
        tools: [],
      });
      expect(teacherSubject.toolCalls.map((c) => c.name)).toEqual([
        "get_teacher_information",
      ]);
      expect(teacherSubject.toolCalls[0]?.args.search).toBe("matematika");
    });
  });
});
