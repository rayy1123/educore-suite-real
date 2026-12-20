import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const sbMock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("../helpers/supabase-mock");
  return createSupabaseMock();
});

vi.mock("@/lib/db", () => ({
  supabaseAdmin: sbMock.supabaseAdmin,
  withPgTransaction: sbMock.withPgTransaction,
}));

import { GET as sessionsGet, POST as sessionsPost } from "@/app/api/v1/ai/sessions/route";
import { GET as sessionDetailGet } from "@/app/api/v1/ai/sessions/[id]/route";
import { POST as sessionMessagesPost } from "@/app/api/v1/ai/sessions/[id]/messages/route";
import { GET as approvalsGet } from "@/app/api/v1/ai/approvals/route";
import { POST as approvalApprovePost } from "@/app/api/v1/ai/approvals/[id]/approve/route";
import { POST as approvalRejectPost } from "@/app/api/v1/ai/approvals/[id]/reject/route";
import { GET as overviewGet } from "@/app/api/v1/ai/overview/route";
import { GET as auditGet } from "@/app/api/v1/ai/audit/route";
import { hashSessionToken, signSessionJwt } from "@/modules/auth/jwt.service";
import { aiMessageRateLimiter } from "@/modules/auth/rate-limit";
import type { RoleCode } from "@/lib/enums";

interface StatefulStore {
  sessions: Array<Record<string, unknown>>;
  messages: Array<Record<string, unknown>>;
  tasks: Array<Record<string, unknown>>;
  toolLogs: Array<Record<string, unknown>>;
  approvals: Array<Record<string, unknown>>;
  aiAuditLogs: Array<Record<string, unknown>>;
  auditLogs: Array<Record<string, unknown>>;
  notifications: Array<Record<string, unknown>>;
  users: Array<{ id: string; username: string; roleCode: RoleCode; fullName: string }>;
}

function createStatefulAiDb(): StatefulStore {
  let idSeq = 1;
  const nextUuid = (prefix: string) =>
    `${prefix}0000-0000-4000-8000-${String(idSeq++).padStart(12, "0")}`;

  const today = new Date().toISOString().slice(0, 10);

  const store: StatefulStore = {
    sessions: [],
    messages: [],
    tasks: [],
    toolLogs: [],
    approvals: [],
    aiAuditLogs: [],
    auditLogs: [],
    notifications: [],
    users: [
      {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        username: "wakasek",
        roleCode: "WAKIL_KEPALA_SEKOLAH",
        fullName: "Ibu Sari Wakasek",
      },
      {
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        username: "staf_tu",
        roleCode: "STAF_TU",
        fullName: "Pak Hendra TU",
      },
      {
        id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        username: "guru_wali_1",
        roleCode: "GURU",
        fullName: "Pak Budi Wali Kelas",
      },
      {
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        username: "siswa_1",
        roleCode: "SISWA",
        fullName: "Andi Siswa",
      },
    ],
  };

  const applyFilter = (
    rows: Array<Record<string, unknown>>,
    filters: Array<{ method: string; args: unknown[] }>,
  ) => {
    let out = [...rows];
    for (const f of filters) {
      if (f.method === "eq") {
        const [col, val] = f.args as [string, unknown];
        out = out.filter((r) => r[col] === val);
      } else if (f.method === "in") {
        const [col, vals] = f.args as [string, unknown[]];
        out = out.filter((r) => vals.includes(r[col]));
      }
    }
    return out;
  };

  sbMock.setTableHandler("AiSession", (call) => {
    if (call.op === "insert") {
      const row = {
        id: nextUuid("1111"),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        ...(call.payload as Record<string, unknown>),
      };
      store.sessions.push(row);
      return { data: { ...row }, error: null };
    }
    if (call.op === "update") {
      const idFilter = call.filters.find((f) => f.method === "eq" && f.args[0] === "id");
      const targetId = idFilter?.args[1];
      let updated: Record<string, unknown> | null = null;
      for (let i = 0; i < store.sessions.length; i++) {
        if (store.sessions[i]!.id === targetId) {
          store.sessions[i] = {
            ...store.sessions[i],
            ...(call.payload as Record<string, unknown>),
            updatedAt: new Date().toISOString(),
          };
          updated = { ...store.sessions[i]! };
        }
      }
      return { data: updated, error: null };
    }
    const filtered = applyFilter(store.sessions, call.filters);
    const hasIdEq = call.filters.some((f) => f.method === "eq" && f.args[0] === "id");
    if (hasIdEq) {
      return { data: filtered[0] ?? null, error: null };
    }
    return { data: filtered, error: null, count: filtered.length };
  });

  sbMock.setTableHandler("AiMessage", (call) => {
    if (call.op === "insert") {
      const row = {
        id: nextUuid("2222"),
        createdAt: new Date().toISOString(),
        ...(call.payload as Record<string, unknown>),
      };
      store.messages.push(row);
      return { data: row, error: null };
    }
    const filtered = applyFilter(store.messages, call.filters);
    return { data: filtered, error: null };
  });

  sbMock.setTableHandler("AiTask", (call) => {
    if (call.op === "insert") {
      const row = {
        id: nextUuid("3333"),
        createdAt: new Date().toISOString(),
        completedAt: null,
        result: null,
        errorMessage: null,
        ...(call.payload as Record<string, unknown>),
      };
      store.tasks.push(row);
      return { data: { ...row }, error: null };
    }
    if (call.op === "update") {
      const idFilter = call.filters.find((f) => f.method === "eq" && f.args[0] === "id");
      const targetId = idFilter?.args[1];
      for (let i = 0; i < store.tasks.length; i++) {
        if (store.tasks[i]!.id === targetId) {
          store.tasks[i] = {
            ...store.tasks[i],
            ...(call.payload as Record<string, unknown>),
          };
        }
      }
      return { data: null, error: null };
    }
    const filtered = applyFilter(store.tasks, call.filters);
    const descOrder = call.filters.some(
      (f) =>
        f.method === "order" &&
        f.args[0] === "stepOrder" &&
        (f.args[1] as { ascending?: boolean } | undefined)?.ascending === false,
    );
    if (descOrder) {
      const sorted = [...filtered].sort(
        (a, b) => Number(b.stepOrder) - Number(a.stepOrder),
      );
      return { data: sorted.slice(0, 1), error: null };
    }
    return {
      data: [...filtered].sort((a, b) => Number(a.stepOrder) - Number(b.stepOrder)),
      error: null,
    };
  });

  sbMock.setTableHandler("AiToolLog", (call) => {
    if (call.op === "insert") {
      const row = {
        id: nextUuid("4444"),
        createdAt: new Date().toISOString(),
        ...(call.payload as Record<string, unknown>),
      };
      store.toolLogs.push(row);
      return { data: row, error: null };
    }
    let filtered = [...store.toolLogs];
    for (const f of call.filters) {
      if (f.method === "eq") {
        const [col, val] = f.args as [string, unknown];
        if (col === "session.schoolId") {
          filtered = filtered.filter((r) => {
            const sess = store.sessions.find((s) => s.id === r.sessionId);
            return sess?.schoolId === val;
          });
        } else if (col === "session.userId") {
          filtered = filtered.filter((r) => {
            const sess = store.sessions.find((s) => s.id === r.sessionId);
            return sess?.userId === val;
          });
        } else {
          filtered = filtered.filter((r) => r[col] === val);
        }
      }
    }
    return { data: filtered, error: null };
  });

  sbMock.setTableHandler("AiApproval", (call) => {
    if (call.op === "insert") {
      const row = {
        id: nextUuid("5555"),
        createdAt: new Date().toISOString(),
        approvedBy: null,
        approvedAt: null,
        executedAt: null,
        rejectionReason: null,
        ...(call.payload as Record<string, unknown>),
      };
      store.approvals.push(row);
      return { data: { ...row }, error: null };
    }
    const filtered = applyFilter(store.approvals, call.filters);
    return { data: filtered, error: null, count: filtered.length };
  });

  sbMock.setTableHandler("AiAuditLog", (call) => {
    if (call.op === "insert") {
      const row = {
        id: nextUuid("6666"),
        createdAt: new Date().toISOString(),
        ...(call.payload as Record<string, unknown>),
      };
      store.aiAuditLogs.push(row);
      return { data: row, error: null };
    }
    const filtered = applyFilter(store.aiAuditLogs, call.filters);
    return {
      data: [...filtered].reverse(),
      error: null,
      count: filtered.length,
    };
  });

  sbMock.setTableHandler("User", (call) => {
    const roleFilter = call.filters.find(
      (f) => f.method === "eq" && f.args[0] === "roleCode",
    );
    const inFilter = call.filters.find(
      (f) => f.method === "in" && f.args[0] === "id",
    );
    let matched = store.users;
    if (roleFilter) {
      matched = matched.filter((u) => u.roleCode === roleFilter.args[1]);
    }
    if (inFilter) {
      const ids = inFilter.args[1] as string[];
      matched = matched.filter((u) => ids.includes(u.id));
    }
    return {
      data: matched.map((u) => ({
        id: u.id,
        username: u.username,
        roleCode: u.roleCode,
        teacherStaff: { fullName: u.fullName },
      })),
      error: null,
    };
  });

  sbMock.setTableHandler("ClassRoom", () => ({
    data: [
      {
        id: "cls-rpl-1",
        name: "X RPL 1",
        gradeLevel: 10,
        major: { id: "maj-1", code: "RPL", name: "Rekayasa Perangkat Lunak" },
        academicYear: { id: "ay-1", name: "2026/2027", isActive: true },
        enrollments: [{ id: "enr-1", studentId: "stu-a", isActive: true }],
      },
      {
        id: "cls-rpl-2",
        name: "X RPL 2",
        gradeLevel: 10,
        major: { id: "maj-1", code: "RPL", name: "Rekayasa Perangkat Lunak" },
        academicYear: { id: "ay-1", name: "2026/2027", isActive: true },
        enrollments: [{ id: "enr-2", studentId: "stu-b", isActive: true }],
      },
    ],
    error: null,
  }));

  sbMock.setTableHandler("AttendanceSession", () => ({
    data: [
      { id: "att-s-1", classRoomId: "cls-rpl-1", scope: "DAILY", date: today },
      { id: "att-s-2", classRoomId: "cls-rpl-2", scope: "DAILY", date: today },
    ],
    error: null,
  }));

  sbMock.setTableHandler("AttendanceRecord", () => ({
    data: [
      {
        id: "att-r-1",
        studentId: "stu-a",
        status: "HADIR",
        notes: null,
        student: { id: "stu-a", nis: "1001", fullName: "Siswa A" },
        session: {
          id: "att-s-1",
          scope: "DAILY",
          date: today,
          classRoomId: "cls-rpl-1",
          classRoom: { id: "cls-rpl-1", name: "X RPL 1", gradeLevel: 10 },
        },
      },
      {
        id: "att-r-2",
        studentId: "stu-b",
        status: "ALPHA",
        notes: null,
        student: { id: "stu-b", nis: "1002", fullName: "Siswa B" },
        session: {
          id: "att-s-2",
          scope: "DAILY",
          date: today,
          classRoomId: "cls-rpl-2",
          classRoom: { id: "cls-rpl-2", name: "X RPL 2", gradeLevel: 10 },
        },
      },
    ],
    error: null,
  }));

  sbMock.setTableHandler("PointRecord", () => ({ data: [], error: null }));
  sbMock.setTableHandler("Notification", (call) => {
    if (call.op === "insert") {
      const payload = Array.isArray(call.payload)
        ? call.payload
        : [call.payload];
      for (const p of payload) {
        store.notifications.push({
          id: nextUuid("7777"),
          ...(p as Record<string, unknown>),
        });
      }
    }
    return { data: [...store.notifications], error: null };
  });

  // Stateful PostgreSQL transaction handler for approval.service.ts
  sbMock.pgQuery.mockImplementation(async (sql: string, params: unknown[] = []) => {
    const normalized = sql.replace(/\s+/g, " ").trim();

    if (normalized.startsWith('SELECT "id", "schoolId"') && normalized.includes('FROM "AiApproval"')) {
      const id = params[0];
      const found = store.approvals.find((a) => a.id === id);
      return { rows: found ? [{ ...found }] : [] };
    }

    if (normalized.startsWith('UPDATE "AiApproval" SET "status" = \'EXPIRED\'')) {
      const id = params[0];
      const row = store.approvals.find((a) => a.id === id);
      if (row) {
        row.status = "EXPIRED";
        return { rows: [{ ...row }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }

    if (normalized.startsWith('UPDATE "AiApproval" SET "status" = \'APPROVED\'')) {
      const [id, approvedBy] = params;
      const row = store.approvals.find(
        (a) => a.id === id && a.status === "PENDING" && a.executedAt === null,
      );
      if (row) {
        row.status = "APPROVED";
        row.approvedBy = approvedBy;
        row.approvedAt = new Date().toISOString();
        return { rows: [{ ...row }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }

    if (normalized.startsWith('INSERT INTO "Notification"')) {
      const inserted: Array<{ id: string }> = [];
      for (let i = 0; i < params.length; i += 5) {
        const row = {
          id: nextUuid("7777"),
          userId: params[i],
          module: params[i + 1],
          title: params[i + 2],
          message: params[i + 3],
          actionUrl: params[i + 4],
          isRead: false,
          createdAt: new Date().toISOString(),
        };
        store.notifications.push(row);
        inserted.push({ id: row.id });
      }
      return { rows: inserted, rowCount: inserted.length };
    }

    if (normalized.startsWith('UPDATE "AiApproval" SET "status" = \'EXECUTED\'')) {
      const [id, approvedBy] = params;
      const row = store.approvals.find(
        (a) => a.id === id && a.executedAt === null,
      );
      if (row) {
        row.status = "EXECUTED";
        row.approvedBy = row.approvedBy ?? approvedBy;
        row.approvedAt = row.approvedAt ?? new Date().toISOString();
        row.executedAt = new Date().toISOString();
        return { rows: [{ ...row }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }

    if (normalized.startsWith('UPDATE "AiApproval" SET "status" = \'REJECTED\'')) {
      const [id, approvedBy, reason] = params;
      const row = store.approvals.find(
        (a) => a.id === id && a.status === "PENDING" && a.executedAt === null,
      );
      if (row) {
        row.status = "REJECTED";
        row.approvedBy = approvedBy;
        row.approvedAt = new Date().toISOString();
        row.rejectionReason = reason;
        return { rows: [{ ...row }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }

    if (normalized.startsWith('UPDATE "AiTask"')) {
      const taskId = params[0];
      const task = store.tasks.find((t) => t.id === taskId);
      if (task) {
        if (normalized.includes("COMPLETED")) {
          task.status = "COMPLETED";
          task.completedAt = new Date().toISOString();
        } else if (normalized.includes("CANCELLED")) {
          task.status = "CANCELLED";
          task.completedAt = new Date().toISOString();
          if (params[1]) task.errorMessage = params[1];
        }
      }
      return { rows: [], rowCount: task ? 1 : 0 };
    }

    if (normalized.startsWith('SELECT COUNT(*)::int AS cnt FROM "AiApproval"')) {
      const [sessionId, excludeId] = params;
      const cnt = store.approvals.filter(
        (a) =>
          a.sessionId === sessionId &&
          a.status === "PENDING" &&
          a.id !== excludeId,
      ).length;
      return { rows: [{ cnt }] };
    }

    if (normalized.startsWith('UPDATE "AiSession" SET "status" = \'COMPLETED\'')) {
      const sessionId = params[0];
      const sess = store.sessions.find(
        (s) => s.id === sessionId && s.status === "WAITING_APPROVAL",
      );
      if (sess) {
        sess.status = "COMPLETED";
      }
      return { rows: [], rowCount: sess ? 1 : 0 };
    }

    if (normalized.startsWith('INSERT INTO "AiAuditLog"')) {
      store.aiAuditLogs.push({
        id: nextUuid("6666"),
        schoolId: params[0],
        userId: params[1],
        sessionId: params[2],
        actionType: normalized.includes("APPROVE_AND_EXECUTE")
          ? "APPROVE_AND_EXECUTE"
          : normalized.includes("REJECT_APPROVAL")
            ? "REJECT_APPROVAL"
            : "APPROVAL_EXPIRED",
        resourceType: "AiApproval",
        resourceId: params[3],
        result: normalized.includes("APPROVE_AND_EXECUTE")
          ? "EXECUTED"
          : normalized.includes("REJECT_APPROVAL")
            ? "REJECTED"
            : "EXPIRED",
        metadata: JSON.parse(String(params[4] ?? "{}")),
        createdAt: new Date().toISOString(),
      });
      return { rows: [], rowCount: 1 };
    }

    if (normalized.startsWith('INSERT INTO "AuditLog"')) {
      store.auditLogs.push({
        id: nextUuid("8888"),
        actorUserId: params[0],
        actorRole: params[1],
        module: "EDUCORE_AI",
        action: normalized.includes("'APPROVE'") ? "APPROVE" : "REJECT",
        entityType: "AiApproval",
        entityId: params[2],
        createdAt: new Date().toISOString(),
      });
      return { rows: [], rowCount: 1 };
    }

    return { rows: [], rowCount: 0 };
  });

  return store;
}

describe("EduCore AI Phase 3 & 4 — End-to-End API Integration Tests", () => {
  let store: StatefulStore;
  const sessionRegistry = new Map<string, Record<string, unknown>>();

  beforeAll(() => {
    process.env.AUTH_SECRET =
      "educore-super-secret-jwt-key-32-chars-minimum-2026";
    process.env.DATABASE_URL =
      "postgresql://postgres:postgres@localhost:5432/educore";
    process.env.CRON_SECRET = "cron-secret-1234";
    delete process.env.GEMINI_API_KEY;
  });

  beforeEach(() => {
    vi.clearAllMocks();
    sbMock.reset();
    sessionRegistry.clear();
    aiMessageRateLimiter.reset();
    store = createStatefulAiDb();

    sbMock.setTableHandler("Session", (call) => {
      const idFilter = call.filters.find(
        (f) => f.method === "eq" && f.args[0] === "id",
      );
      const sid = String(idFilter?.args[1] ?? "");
      return {
        data: sessionRegistry.get(sid) ?? null,
        error: null,
      };
    });

    sbMock.setTableHandler("RolePermission", (call) => {
      const roleFilter = call.filters.find(
        (f) => f.method === "eq" && f.args[0] === "roleCode",
      );
      const actionFilter = call.filters.find(
        (f) => f.method === "eq" && f.args[0] === "Permission.action",
      );
      const role = String(roleFilter?.args[1] ?? "");
      const action = String(actionFilter?.args[1] ?? "");

      const matrix: Record<string, string[]> = {
        ADMIN: ["READ", "CREATE", "APPROVE", "EXPORT"],
        WAKIL_KEPALA_SEKOLAH: ["READ", "CREATE", "APPROVE", "EXPORT"],
        STAF_TU: ["READ", "CREATE"],
        GURU: ["READ", "CREATE"],
        PEMBINA_ESKUL: ["READ", "CREATE"],
        SISWA: [],
      };
      const allowed = (matrix[role] ?? []).includes(action);
      return {
        data: allowed ? { id: `rp-${role}-${action}` } : null,
        error: null,
      };
    });
  });

  async function issueCookieFor(
    roleCode: RoleCode,
    userId: string,
    opts?: { allowPermission?: boolean; teacherId?: string | null; studentId?: string | null },
  ) {
    const sid = `sid-${roleCode}-${userId}`;
    const jti = `jti-${roleCode}-${userId}`;
    const token = await signSessionJwt(
      { sid, jti, sub: userId, roleCode },
      3600,
    );

    sessionRegistry.set(sid, {
      id: sid,
      userId,
      tokenHash: hashSessionToken(jti),
      expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
      revokedAt: null,
      user: {
        id: userId,
        username: roleCode.toLowerCase(),
        roleCode,
        isActive: true,
        deletedAt: null,
        student: opts?.studentId ? { id: opts.studentId } : null,
        teacherStaff: opts?.teacherId ? { id: opts.teacherId } : null,
      },
    });

    return token;
  }

  function authedReq(
    url: string,
    token: string,
    init?: { method?: string; body?: unknown; omitOrigin?: boolean },
  ) {
    const method = init?.method ?? "GET";
    const headers: Record<string, string> = {
      host: "localhost:3000",
      cookie: `educore_session=${token}`,
    };
    if (method !== "GET" && !init?.omitOrigin) {
      headers.origin = "http://localhost:3000";
    }
    if (init?.body !== undefined) {
      headers["content-type"] = "application/json";
    }
    return new NextRequest(url, {
      method,
      headers,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  }

  it("executes full end-to-end attendance analysis -> report -> PENDING approval -> WAKIL_KEPALA_SEKOLAH approval -> Notification sent -> 409 on duplicate approve", async () => {
    const stafTuId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const wakasekId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const guruId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const siswaId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

    // 1. SISWA gets 403 on all AI endpoints
    const siswaToken = await issueCookieFor("SISWA", siswaId, {
      allowPermission: false,
      studentId: "stu-1",
    });
    const siswaSessRes = await sessionsGet(
      authedReq("http://localhost:3000/api/v1/ai/sessions", siswaToken),
    );
    expect(siswaSessRes.status).toBe(403);
    const siswaOvRes = await overviewGet(
      authedReq("http://localhost:3000/api/v1/ai/overview", siswaToken),
    );
    expect(siswaOvRes.status).toBe(403);

    // 2. STAF_TU creates session
    const stafToken = await issueCookieFor("STAF_TU", stafTuId);
    const createRes = await sessionsPost(
      authedReq("http://localhost:3000/api/v1/ai/sessions", stafToken, {
        method: "POST",
        body: { title: "Evaluasi Absensi Mingguan" },
      }),
    );
    expect(createRes.status).toBe(201);
    const createBody = (await createRes.json()) as {
      success: boolean;
      data: { id: string; status: string };
    };
    const sessionId = createBody.data.id;
    expect(createBody.data.status).toBe("ACTIVE");

    // 3. STAF_TU runs full multi-step prompt
    const msgRes = await sessionMessagesPost(
      authedReq(
        `http://localhost:3000/api/v1/ai/sessions/${sessionId}/messages`,
        stafToken,
        {
          method: "POST",
          body: {
            prompt:
              "Analisis absensi siswa selama satu minggu terakhir, bandingkan setiap kelas, identifikasi data yang perlu diverifikasi, buatkan laporan, dan siapkan pemberitahuan kepada wali kelas",
          },
        },
      ),
      { params: Promise.resolve({ id: sessionId }) },
    );

    expect(msgRes.status).toBe(200);
    const msgBody = (await msgRes.json()) as {
      success: boolean;
      data: {
        session: { status: string };
        messages: Array<{ role: string; content: string; metadata: Record<string, unknown> }>;
        tasks: Array<{ taskType: string; status: string }>;
        toolLogs: Array<{ toolName: string; status: string }>;
        approvals: Array<{ id: string; status: string; actionType: string }>;
      };
    };

    expect(msgBody.data.session.status).toBe("WAITING_APPROVAL");
    expect(msgBody.data.tasks.map((t) => t.taskType)).toEqual([
      "UNDERSTAND_INTENT",
      "RETRIEVE_DATA",
      "ANALYZE_DATA",
      "GENERATE_REPORT",
      "PREPARE_APPROVAL",
    ]);
    const toolNames = msgBody.data.toolLogs.map((t) => t.toolName);
    expect(toolNames).toContain("get_attendance_summary");
    expect(toolNames).toContain("compare_class_attendance");
    expect(toolNames).toContain("identify_attendance_anomalies");
    expect(toolNames).toContain("generate_class_comparison_report");
    expect(toolNames).toContain("draft_notification");
    expect(toolNames).toContain("request_approval");

    expect(msgBody.data.approvals).toHaveLength(1);
    const approvalId = msgBody.data.approvals[0]!.id;
    expect(msgBody.data.approvals[0]!.status).toBe("PENDING");

    // Verify ZERO Notification records sent before human approval!
    expect(store.notifications).toHaveLength(0);

    // 4. GURU tries to approve -> 403 FORBIDDEN (even if RolePermission check is bypassed, service enforces role)
    const guruToken = await issueCookieFor("GURU", guruId, {
      allowPermission: false,
      teacherId: "tch-1",
    });
    const guruApproveRes = await approvalApprovePost(
      authedReq(
        `http://localhost:3000/api/v1/ai/approvals/${approvalId}/approve`,
        guruToken,
        { method: "POST", body: {} },
      ),
      { params: Promise.resolve({ id: approvalId }) },
    );
    expect(guruApproveRes.status).toBe(403);
    expect(store.notifications).toHaveLength(0);

    // 5. WAKIL_KEPALA_SEKOLAH lists approvals & sees resolved requestedByName
    const wakasekToken = await issueCookieFor("WAKIL_KEPALA_SEKOLAH", wakasekId);
    const listApprRes = await approvalsGet(
      authedReq(
        "http://localhost:3000/api/v1/ai/approvals?status=PENDING",
        wakasekToken,
      ),
    );
    expect(listApprRes.status).toBe(200);
    const listApprBody = (await listApprRes.json()) as {
      data: Array<{ id: string; requestedByName: string | null }>;
    };
    expect(listApprBody.data).toHaveLength(1);
    expect(listApprBody.data[0]!.requestedByName).toBe("Pak Hendra TU");

    // 6. WAKIL_KEPALA_SEKOLAH approves -> Notification sent & AiApproval becomes EXECUTED
    const approveRes = await approvalApprovePost(
      authedReq(
        `http://localhost:3000/api/v1/ai/approvals/${approvalId}/approve`,
        wakasekToken,
        { method: "POST", body: {} },
      ),
      { params: Promise.resolve({ id: approvalId }) },
    );
    expect(approveRes.status).toBe(200);
    const approveBody = (await approveRes.json()) as {
      data: { approval: { status: string; executedAt: string }; execution: { notificationsSent: number } };
    };
    expect(approveBody.data.approval.status).toBe("EXECUTED");
    expect(approveBody.data.approval.executedAt).toBeTruthy();
    expect(approveBody.data.execution.notificationsSent).toBe(1);
    expect(store.notifications).toHaveLength(1);
    expect(store.notifications[0]!.userId).toBe(guruId);
    expect(store.notifications[0]!.module).toBe("EDUCORE_AI");

    // Session & Task transitioned to COMPLETED
    const sessionAfter = await sessionDetailGet(
      authedReq(
        `http://localhost:3000/api/v1/ai/sessions/${sessionId}`,
        stafToken,
      ),
      { params: Promise.resolve({ id: sessionId }) },
    );
    const sessionAfterBody = (await sessionAfter.json()) as {
      data: { session: { status: string } };
    };
    expect(sessionAfterBody.data.session.status).toBe("COMPLETED");

    // Both AiAuditLog and AuditLog recorded
    expect(
      store.aiAuditLogs.some((a) => a.actionType === "APPROVE_AND_EXECUTE"),
    ).toBe(true);
    expect(
      store.auditLogs.some((a) => a.module === "EDUCORE_AI" && a.action === "APPROVE"),
    ).toBe(true);

    // 7. Duplicate approve returns 409 CONFLICT and does NOT send duplicate notifications
    const dupRes = await approvalApprovePost(
      authedReq(
        `http://localhost:3000/api/v1/ai/approvals/${approvalId}/approve`,
        wakasekToken,
        { method: "POST", body: {} },
      ),
      { params: Promise.resolve({ id: approvalId }) },
    );
    expect(dupRes.status).toBe(409);
    expect(store.notifications).toHaveLength(1);

    // 8. Overview and Audit endpoints return accurate summary & logs
    const ovRes = await overviewGet(
      authedReq("http://localhost:3000/api/v1/ai/overview", wakasekToken),
    );
    expect(ovRes.status).toBe(200);
    const ovBody = (await ovRes.json()) as {
      data: {
        pendingApprovalsCount: number;
        executedActionsCount: number;
        totalToolRuns: number;
      };
    };
    expect(ovBody.data.pendingApprovalsCount).toBe(0);
    expect(ovBody.data.executedActionsCount).toBe(1);
    expect(ovBody.data.totalToolRuns).toBeGreaterThanOrEqual(5);

    const auditRes = await auditGet(
      authedReq("http://localhost:3000/api/v1/ai/audit", wakasekToken),
    );
    expect(auditRes.status).toBe(200);
    const auditBody = (await auditRes.json()) as {
      data: Array<{ actionType: string; userDisplayName: string | null }>;
    };
    expect(auditBody.data.length).toBeGreaterThanOrEqual(3);
  });

  it("blocks tampered payloadHash, expired approvals, rejected approvals, and enforces rate limit & CSRF", async () => {
    const wakasekId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const stafTuId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const wakasekToken = await issueCookieFor("WAKIL_KEPALA_SEKOLAH", wakasekId);
    const stafToken = await issueCookieFor("STAF_TU", stafTuId);

    // Create a session
    const sessRes = await sessionsPost(
      authedReq("http://localhost:3000/api/v1/ai/sessions", stafToken, {
        method: "POST",
        body: { title: "Security Checks" },
      }),
    );
    const sessionId = ((await sessRes.json()) as { data: { id: string } }).data.id;

    // 1. CSRF rejection
    const noOriginRes = await sessionMessagesPost(
      authedReq(
        `http://localhost:3000/api/v1/ai/sessions/${sessionId}/messages`,
        stafToken,
        { method: "POST", body: { prompt: "Ringkasan hari ini" }, omitOrigin: true },
      ),
      { params: Promise.resolve({ id: sessionId }) },
    );
    expect(noOriginRes.status).toBe(403);

    // 2. Tampered approval payload -> 409 CONFLICT
    const tamperedId = "99999999-9999-4999-8999-999999999991";
    store.approvals.push({
      id: tamperedId,
      schoolId: "default",
      sessionId,
      taskId: null,
      requestedBy: stafTuId,
      approvedBy: null,
      actionType: "SEND_NOTIFICATION",
      actionTitle: "Tampered Test",
      explanation: "Test",
      actionPayload: { title: "Changed Title", message: "Tampered" },
      payloadHash: "0".repeat(64),
      status: "PENDING",
      rejectionReason: null,
      createdAt: new Date().toISOString(),
      approvedAt: null,
      executedAt: null,
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    });

    const tamperedRes = await approvalApprovePost(
      authedReq(
        `http://localhost:3000/api/v1/ai/approvals/${tamperedId}/approve`,
        wakasekToken,
        { method: "POST", body: {} },
      ),
      { params: Promise.resolve({ id: tamperedId }) },
    );
    expect(tamperedRes.status).toBe(409);

    // 3. Expired approval -> updates to EXPIRED & returns 409 CONFLICT
    const expiredId = "99999999-9999-4999-8999-999999999992";
    store.approvals.push({
      id: expiredId,
      schoolId: "default",
      sessionId,
      taskId: null,
      requestedBy: stafTuId,
      approvedBy: null,
      actionType: "SEND_NOTIFICATION",
      actionTitle: "Expired Test",
      explanation: "Test",
      actionPayload: { title: "X", message: "Y" },
      payloadHash: "1".repeat(64),
      status: "PENDING",
      rejectionReason: null,
      createdAt: new Date(Date.now() - 100_000).toISOString(),
      approvedAt: null,
      executedAt: null,
      expiresAt: new Date(Date.now() - 1_000).toISOString(),
    });

    const expiredRes = await approvalApprovePost(
      authedReq(
        `http://localhost:3000/api/v1/ai/approvals/${expiredId}/approve`,
        wakasekToken,
        { method: "POST", body: {} },
      ),
      { params: Promise.resolve({ id: expiredId }) },
    );
    expect(expiredRes.status).toBe(409);
    expect(store.approvals.find((a) => a.id === expiredId)?.status).toBe("EXPIRED");

    // 4. Reject approval -> marks REJECTED and blocks subsequent approve with 409
    const rejectableId = "99999999-9999-4999-8999-999999999993";
    store.approvals.push({
      id: rejectableId,
      schoolId: "default",
      sessionId,
      taskId: null,
      requestedBy: stafTuId,
      approvedBy: null,
      actionType: "SEND_NOTIFICATION",
      actionTitle: "Rejectable Test",
      explanation: "Test",
      actionPayload: { title: "X", message: "Y" },
      payloadHash: "2".repeat(64),
      status: "PENDING",
      rejectionReason: null,
      createdAt: new Date().toISOString(),
      approvedAt: null,
      executedAt: null,
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    });

    const rejectRes = await approvalRejectPost(
      authedReq(
        `http://localhost:3000/api/v1/ai/approvals/${rejectableId}/reject`,
        wakasekToken,
        { method: "POST", body: { reason: "Belum perlu dikirim hari ini" } },
      ),
      { params: Promise.resolve({ id: rejectableId }) },
    );
    expect(rejectRes.status).toBe(200);
    expect(store.approvals.find((a) => a.id === rejectableId)?.status).toBe(
      "REJECTED",
    );

    const approveAfterReject = await approvalApprovePost(
      authedReq(
        `http://localhost:3000/api/v1/ai/approvals/${rejectableId}/approve`,
        wakasekToken,
        { method: "POST", body: {} },
      ),
      { params: Promise.resolve({ id: rejectableId }) },
    );
    expect(approveAfterReject.status).toBe(409);

    // 5. Rate limiter returns 429 RATE_LIMITED after 20 requests
    for (let i = 0; i < 20; i++) {
      aiMessageRateLimiter.check(stafTuId);
    }
    const rateRes = await sessionMessagesPost(
      authedReq(
        `http://localhost:3000/api/v1/ai/sessions/${sessionId}/messages`,
        stafToken,
        { method: "POST", body: { prompt: "Halo" } },
      ),
      { params: Promise.resolve({ id: sessionId }) },
    );
    expect(rateRes.status).toBe(429);
  });
});
