import { NextRequest } from "next/server";
import { z } from "zod";
import { AppError, apiSuccess, handleApiError } from "@/lib/api-response";
import { getEnv } from "@/lib/env";
import { assertCsrf } from "@/modules/auth/csrf";
import { setSessionCookie } from "@/modules/auth/jwt.service";
import { aiMessageRateLimiter } from "@/modules/auth/rate-limit";
import { requirePermission } from "@/modules/auth/rbac.guard";

const voiceTranscribeSchema = z.object({
  audioBase64: z.string().min(20).max(8_000_000),
  mimeType: z
    .string()
    .regex(/^audio\/(webm|ogg|mp4|mpeg|wav|aac)/i, "Format audio tidak didukung")
    .default("audio/webm"),
  locale: z.enum(["id", "en"]).default("id"),
});

export async function POST(req: NextRequest) {
  try {
    assertCsrf(req);
    const auth = await requirePermission(req, "EDUCORE_AI", "CREATE");
    if (auth.roleCode === "SISWA") {
      throw new AppError("FORBIDDEN", "Siswa tidak memiliki akses ke EduCore AI");
    }

    aiMessageRateLimiter.check(auth.userId);

    const body = voiceTranscribeSchema.parse(await req.json());
    const env = getEnv();
    const apiKey = env.GEMINI_API_KEY?.trim();

    if (!apiKey) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Transkripsi Voice Note audio membutuhkan konfigurasi EduCore-AI v1 aktif. Gunakan Browser Voice Input atau isi teks langsung.",
      );
    }

    const base64Clean = body.audioBase64.includes(",")
      ? (body.audioBase64.split(",")[1] ?? "")
      : body.audioBase64;
    const model = env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);

    try {
      const geminiRes = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  text:
                    body.locale === "en"
                      ? "Transcribe this voice note accurately into plain text only, without extra commentary."
                      : "Transkripsikan rekaman suara (Voice Note) ini ke dalam teks Bahasa Indonesia secara akurat tanpa komentar tambahan.",
                },
                {
                  inlineData: {
                    mimeType: body.mimeType.split(";")[0] ?? "audio/webm",
                    data: base64Clean,
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 512,
          },
        }),
        signal: controller.signal,
      });

      const rawText = await geminiRes.text();
      if (!geminiRes.ok) {
        throw new AppError(
          "VALIDATION_ERROR",
          geminiRes.status === 429
            ? "Kuota Voice Note EduCore-AI v1 sedang terbatas. Silakan ulangi sesaat lagi."
            : "Gagal mentranskripsi rekaman Voice Note.",
        );
      }

      const parsed = JSON.parse(rawText) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const transcript = (parsed.candidates?.[0]?.content?.parts ?? [])
        .map((p) => p.text ?? "")
        .join(" ")
        .trim();

      const res = apiSuccess({ transcript });
      if (auth.refreshedToken && auth.refreshedTtlSeconds) {
        setSessionCookie(res, auth.refreshedToken, auth.refreshedTtlSeconds);
      }
      return res;
    } finally {
      clearTimeout(timeout);
    }
  } catch (error) {
    return handleApiError(error);
  }
}
