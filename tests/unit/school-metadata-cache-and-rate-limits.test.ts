import { afterEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "../helpers/supabase-mock";

const db = vi.hoisted(() => ({
  value: null as ReturnType<typeof createSupabaseMock> | null,
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  return {
    ...actual,
    get supabaseAdmin() {
      return db.value!.supabaseAdmin;
    },
    get withPgTransaction() {
      return db.value!.withPgTransaction;
    },
  };
});

import { resolvePgConnectionOptions } from "@/lib/db";
import {
  createTtlCache,
  getActiveAcademicContextCached,
  getActiveAnnouncementsCached,
  getActivePointCategoriesCached,
  getRolePermissionsByRoleCached,
  invalidateActiveAcademicContextCache,
  invalidateActiveAnnouncementsCache,
  invalidatePointCategoriesCache,
  invalidateRolePermissionsByRoleCache,
} from "@/lib/cache/school-metadata-cache";
import {
  aiApprovalActionRateLimiter,
  attendanceQrScanRateLimiter,
  bulkImportRateLimiter,
  cbtAnswerRateLimiter,
  cbtSubmitRateLimiter,
  cbtTelemetryRateLimiter,
  enforceRateLimit,
  exportPdfRateLimiter,
  faceEnrollRateLimiter,
  fileUploadRateLimiter,
  permitMutationRateLimiter,
  serverProbeRateLimiter,
} from "@/modules/auth/rate-limit";
import {
  invalidateExamQuestionCache,
  saveAttemptAnswer,
} from "@/modules/cbt/cbt.service";
import { listMyNotifications } from "@/modules/notifications/notification.service";

describe("School Metadata TTL Cache & Extended Rate Limiters", () => {
  const prevVitest = process.env.VITEST;

  afterEach(() => {
    process.env.VITEST = prevVitest;
    invalidateActiveAcademicContextCache();
    invalidateActiveAnnouncementsCache();
    invalidatePointCategoriesCache();
    invalidateRolePermissionsByRoleCache();
    invalidateExamQuestionCache();
    cbtAnswerRateLimiter.reset();
    attendanceQrScanRateLimiter.reset();
    permitMutationRateLimiter.reset();
    bulkImportRateLimiter.reset();
    exportPdfRateLimiter.reset();
    fileUploadRateLimiter.reset();
    faceEnrollRateLimiter.reset();
    cbtTelemetryRateLimiter.reset();
    cbtSubmitRateLimiter.reset();
    aiApprovalActionRateLimiter.reset();
    serverProbeRateLimiter.reset();
  });

  it("coalesces concurrent cold loads (single-flight) and honors invalidate when cache is enabled", async () => {
    delete process.env.VITEST;
    let loadCount = 0;
    const cache = createTtlCache<number>(60_000, async () => {
      loadCount += 1;
      await new Promise((r) => setTimeout(r, 10));
      return loadCount * 10;
    });

    const concurrent = await Promise.all(
      Array.from({ length: 8 }, () => cache.get()),
    );
    expect(concurrent).toEqual([10, 10, 10, 10, 10, 10, 10, 10]);
    expect(loadCount).toBe(1);

    // Subsequent warm read hits cache
    expect(await cache.get()).toBe(10);
    expect(loadCount).toBe(1);

    // Invalidation forces fresh reload
    cache.invalidate();
    expect(await cache.get()).toBe(20);
    expect(loadCount).toBe(2);
  });

  it("caches active semester, unexpired announcements, and active point categories outside VITEST", async () => {
    delete process.env.VITEST;
    db.value = createSupabaseMock();

    db.value.setTableHandler("Semester", () => ({
      data: {
        id: "sem-1",
        number: 1,
        name: "Ganjil",
        academicYearId: "ay-1",
        academicYear: { id: "ay-1", name: "2026/2027" },
      },
      error: null,
    }));

    const futureIso = new Date(Date.now() + 60_000).toISOString();
    const pastIso = new Date(Date.now() - 1_000).toISOString();
    db.value.setTableHandler("Announcement", () => ({
      data: [
        {
          id: "ann-live",
          title: "Live",
          body: "Aktif",
          isPinned: true,
          publishedAt: futureIso,
          targetRoles: [],
          expiresAt: futureIso,
        },
        {
          id: "ann-expired",
          title: "Expired",
          body: "Kedaluwarsa",
          isPinned: false,
          publishedAt: pastIso,
          targetRoles: [],
          expiresAt: pastIso,
        },
      ],
      error: null,
    }));

    db.value.setTableHandler("PointCategory", () => ({
      data: [
        {
          id: "pc-1",
          code: "PKT-LATE",
          name: "Terlambat",
          type: "VIOLATION",
          points: 5,
          description: null,
        },
      ],
      error: null,
    }));

    const semA = await getActiveAcademicContextCached();
    const semB = await getActiveAcademicContextCached();
    expect(semA.activeSemester?.academicYearName).toBe("2026/2027");
    expect(semB).toEqual(semA);
    expect(db.value.calls.filter((c) => c.table === "Semester")).toHaveLength(1);

    const anns = await getActiveAnnouncementsCached();
    expect(anns.map((a) => a.id)).toEqual(["ann-live"]);

    const catsA = await getActivePointCategoriesCached();
    const catsB = await getActivePointCategoriesCached();
    expect(catsA).toHaveLength(1);
    expect(catsB).toHaveLength(1);
    expect(
      db.value.calls.filter((c) => c.table === "PointCategory"),
    ).toHaveLength(1);
  });

  it("enforces 429 + Retry-After for QR scan, permit, bulk import, and PDF export limiters", () => {
    for (let i = 0; i < 30; i++) {
      expect(
        enforceRateLimit(attendanceQrScanRateLimiter, "qr-scan:u1"),
      ).toBeNull();
      expect(
        enforceRateLimit(exportPdfRateLimiter, "pdf-export:u1"),
      ).toBeNull();
    }
    const qrLimited = enforceRateLimit(attendanceQrScanRateLimiter, "qr-scan:u1");
    expect(qrLimited?.status).toBe(429);
    expect(Number(qrLimited?.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);

    const pdfLimited = enforceRateLimit(exportPdfRateLimiter, "pdf-export:u1");
    expect(pdfLimited?.status).toBe(429);

    for (let i = 0; i < 20; i++) {
      expect(
        enforceRateLimit(permitMutationRateLimiter, "permit-create:u1"),
      ).toBeNull();
    }
    expect(
      enforceRateLimit(permitMutationRateLimiter, "permit-create:u1")?.status,
    ).toBe(429);

    for (let i = 0; i < 15; i++) {
      expect(
        enforceRateLimit(bulkImportRateLimiter, "users-import:u1"),
      ).toBeNull();
    }
    expect(
      enforceRateLimit(bulkImportRateLimiter, "users-import:u1")?.status,
    ).toBe(429);

    const limiterCases = [
      { limiter: fileUploadRateLimiter, key: "file-upload:u1", limit: 30 },
      { limiter: faceEnrollRateLimiter, key: "face-enroll:u1", limit: 20 },
      { limiter: cbtTelemetryRateLimiter, key: "cbt-telemetry:u1", limit: 60 },
      { limiter: cbtSubmitRateLimiter, key: "cbt-submit:u1", limit: 15 },
      { limiter: aiApprovalActionRateLimiter, key: "ai-approval:u1", limit: 30 },
      { limiter: serverProbeRateLimiter, key: "server-probe:u1", limit: 10 },
    ];
    for (const tc of limiterCases) {
      for (let i = 0; i < tc.limit; i++) {
        expect(enforceRateLimit(tc.limiter, tc.key)).toBeNull();
      }
      const blocked = enforceRateLimit(tc.limiter, tc.key);
      expect(blocked?.status).toBe(429);
      expect(Number(blocked?.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);
    }
  });

  it("caches ExamQuestion IDs across saveAttemptAnswer autosaves and rejects unknown questions", async () => {
    delete process.env.VITEST;
    db.value = createSupabaseMock();

    db.value.setTableHandler("ExamAttempt", () => ({
      data: {
        id: "att-1",
        examId: "exam-1",
        studentId: "stu-1",
        examRoomId: "room-1",
        status: "IN_PROGRESS",
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
      },
      error: null,
    }));
    db.value.setTableHandler("ExamQuestion", () => ({
      data: [{ questionId: "q-1" }, { questionId: "q-2" }],
      error: null,
    }));
    db.value.setTableHandler("ExamAnswer", (call) => ({
      data: {
        id: "ans-1",
        questionId: (call.payload as { questionId: string }).questionId,
        selectedOptionId: "opt-A",
        essayText: null,
        updatedAt: new Date().toISOString(),
      },
      error: null,
    }));
    db.value.setTableHandler("ProctorParticipantState", () => ({
      data: null,
      error: null,
    }));

    const auth = {
      userId: "u-stu-1",
      username: "2026001",
      roleCode: "SISWA" as const,
      sessionId: "sess-1",
      studentId: "stu-1",
      teacherId: null,
    };

    const first = await saveAttemptAnswer(auth, "att-1", {
      questionId: "q-1",
      selectedOptionId: "opt-A",
    });
    expect(first.questionId).toBe("q-1");

    const second = await saveAttemptAnswer(auth, "att-1", {
      questionId: "q-2",
      selectedOptionId: "opt-A",
    });
    expect(second.questionId).toBe("q-2");

    // Warm ExamQuestion cache serves q-2 and unknown-q without re-querying DB
    expect(
      db.value.calls.filter((c) => c.table === "ExamQuestion"),
    ).toHaveLength(1);
    expect(
      db.value.calls.filter((c) => c.table === "ProctorParticipantState"),
    ).toHaveLength(2);

    await expect(
      saveAttemptAnswer(auth, "att-1", {
        questionId: "q-invalid",
        selectedOptionId: "opt-A",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    invalidateExamQuestionCache("exam-1");
    await saveAttemptAnswer(auth, "att-1", {
      questionId: "q-1",
      selectedOptionId: "opt-A",
    });
    expect(
      db.value.calls.filter((c) => c.table === "ExamQuestion"),
    ).toHaveLength(2);
  });

  it("avoids duplicate unread count query when listMyNotifications uses unreadOnly=true", async () => {
    db.value = createSupabaseMock();
    db.value.setTableHandler("Notification", () => ({
      data: [
        { id: "n-1", userId: "u-1", title: "Baru", isRead: false, createdAt: "2026-12-16T00:00:00Z" },
      ],
      count: 1,
      error: null,
    }));

    const unreadRes = await listMyNotifications(
      {
        userId: "u-1",
        username: "admin",
        roleCode: "ADMIN",
        sessionId: "sess-1",
        studentId: null,
        teacherId: null,
      },
      { page: 1, limit: 10, unreadOnly: true },
    );

    expect(unreadRes.unreadCount).toBe(1);
    expect(unreadRes.meta.total).toBe(1);
    expect(
      db.value.calls.filter((c) => c.table === "Notification"),
    ).toHaveLength(1);
  });

  it("caches RolePermission list per role outside VITEST and clears cleanly on invalidate", async () => {
    delete process.env.VITEST;
    db.value = createSupabaseMock();
    db.value.setTableHandler("RolePermission", () => ({
      data: [{ id: "rp-1", permission: { module: "DASHBOARD", action: "READ" } }],
      error: null,
    }));

    const first = await getRolePermissionsByRoleCached("GURU");
    const second = await getRolePermissionsByRoleCached("GURU");
    expect(first).toEqual([{ module: "DASHBOARD", action: "READ" }]);
    expect(second).toEqual(first);
    expect(
      db.value.calls.filter((c) => c.table === "RolePermission"),
    ).toHaveLength(1);

    invalidateRolePermissionsByRoleCache("GURU");
    await getRolePermissionsByRoleCached("GURU");
    expect(
      db.value.calls.filter((c) => c.table === "RolePermission"),
    ).toHaveLength(2);
  });

  it("upgrades Supabase session pooler (:5432) to transaction pooler (:6543) with production max=4", () => {
    const prodOpts = resolvePgConnectionOptions(
      "postgresql://postgres.proj:pw@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres",
      { nodeEnv: "production" },
    );
    expect(new URL(prodOpts.connectionString).port).toBe("6543");
    expect(prodOpts.max).toBe(4);
    expect(prodOpts.idleTimeoutMillis).toBe(20_000);
    expect(prodOpts.connectionTimeoutMillis).toBe(8_000);
    expect(prodOpts.allowExitOnIdle).toBe(true);
    expect(prodOpts.ssl).toEqual({ rejectUnauthorized: false });

    const localOpts = resolvePgConnectionOptions(
      "postgresql://postgres:postgres@localhost:5432/mypoin",
      { nodeEnv: "development", poolMax: 6 },
    );
    expect(new URL(localOpts.connectionString).port).toBe("5432");
    expect(localOpts.max).toBe(6);
    expect(localOpts.ssl).toBeUndefined();
  });
});
