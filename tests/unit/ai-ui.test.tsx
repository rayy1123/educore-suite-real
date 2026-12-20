// @vitest-environment jsdom
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("recharts", async () => {
  const actual = await vi.importActual<typeof import("recharts")>("recharts");
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div style={{ width: 600, height: 240 }}>
        {React.isValidElement(children)
          ? React.cloneElement(
              children as React.ReactElement<{ width?: number; height?: number }>,
              { width: 600, height: 240 },
            )
          : children}
      </div>
    ),
  };
});

import { AiOverviewStrip } from "@/components/ai/AiOverviewStrip";
import { AiWorkspace } from "@/components/ai/AiWorkspace";
import { ApprovalCenter } from "@/components/ai/ApprovalCenter";
import { ReportPreviewCard } from "@/components/ai/ReportPreviewCard";
import { TaskTimeline } from "@/components/ai/TaskTimeline";
import { ToastContainer } from "@/components/ui/states";
import type {
  AiApprovalItem,
  AiGeneratedReport,
  AiOverviewData,
  AiTaskItem,
  AiToolLogItem,
} from "@/components/ai/types";

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("EduCore AI Phase 6 — Frontend Component Unit Tests", () => {
  describe("TaskTimeline", () => {
    it("renders empty state when tasks and toolLogs are empty", () => {
      render(<TaskTimeline tasks={[]} toolLogs={[]} />);
      expect(screen.getByText("Belum ada langkah eksekusi")).toBeTruthy();
    });

    it("renders tasks sorted by stepOrder and expands tool log details on click", () => {
      const tasks: AiTaskItem[] = [
        {
          id: "task-2",
          sessionId: "sess-1",
          stepOrder: 2,
          taskType: "RETRIEVE_DATA",
          description: "Mengambil data absensi kelas",
          status: "COMPLETED",
          result: { count: 12 },
          errorMessage: null,
          createdAt: "2026-12-12T08:01:00.000Z",
          completedAt: "2026-12-12T08:01:02.000Z",
        },
        {
          id: "task-1",
          sessionId: "sess-1",
          stepOrder: 1,
          taskType: "UNDERSTAND_INTENT",
          description: "Memahami maksud pengguna",
          status: "COMPLETED",
          result: null,
          errorMessage: null,
          createdAt: "2026-12-12T08:00:00.000Z",
          completedAt: "2026-12-12T08:00:01.000Z",
        },
      ];

      const toolLogs: AiToolLogItem[] = [
        {
          id: "log-1",
          sessionId: "sess-1",
          taskId: "task-2",
          toolName: "get_attendance_summary",
          inputParameters: { start_date: "2026-12-05", end_date: "2026-12-12" },
          outputSummary: { total_records: 48, attendance_percentage: 93.8 },
          status: "SUCCESS",
          executionDurationMs: 42,
          createdAt: "2026-12-12T08:01:01.000Z",
        },
      ];

      render(<TaskTimeline tasks={tasks} toolLogs={toolLogs} />);

      expect(screen.getByText("Memahami Maksud & Perencanaan")).toBeTruthy();
      expect(screen.getByText("Pengambilan Data Database")).toBeTruthy();
      expect(screen.getByText("get_attendance_summary")).toBeTruthy();
      expect(screen.getByText("42 ms")).toBeTruthy();

      const toggleBtn = screen.getByRole("button", {
        name: /get_attendance_summary/i,
      });
      expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");

      fireEvent.click(toggleBtn);
      expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
      expect(screen.getByText("Parameter Input")).toBeTruthy();
      expect(screen.getByText("Ringkasan Output")).toBeTruthy();
    });
  });

  describe("ReportPreviewCard", () => {
    it("renders summary metrics, class breakdown, observations, limitations, and Export CSV button", () => {
      const report: AiGeneratedReport = {
        report_type: "CLASS_COMPARISON_REPORT",
        reporting_period: {
          start_date: "2026-12-05",
          end_date: "2026-12-12",
        },
        data_source: ["AttendanceSession", "AttendanceRecord"],
        generated_at: "2026-12-12T09:00:00.000Z",
        statistical_summary: {
          overall_attendance_percentage: 91.5,
          total_classes: 2,
          total_records: 60,
          absent_count: 3,
          anomaly_count: 1,
        },
        relevant_observations: [
          "X RPL 1 mencatat kehadiran tertinggi sebesar 96.7%.",
        ],
        data_limitations: [
          "1 sesi harian pada XI DKV 1 belum diverifikasi.",
        ],
        details: {
          classes: [
            {
              classRoomId: "cls-1",
              className: "X RPL 1",
              gradeLevel: 10,
              majorCode: "RPL",
              majorName: "Rekayasa Perangkat Lunak",
              enrolledStudents: 30,
              total_records: 30,
              present_count: 29,
              absent_count: 0,
              excused_count: 1,
              sick_count: 0,
              attendance_percentage: 96.7,
            },
            {
              classRoomId: "cls-2",
              className: "XI DKV 1",
              gradeLevel: 11,
              majorCode: "DKV",
              majorName: "Desain Komunikasi Visual",
              enrolledStudents: 30,
              total_records: 30,
              present_count: 26,
              absent_count: 3,
              excused_count: 0,
              sick_count: 1,
              attendance_percentage: 86.7,
            },
          ],
        },
      };

      render(<ReportPreviewCard report={report} />);

      expect(screen.getByText("Perbandingan Kehadiran Antar Kelas")).toBeTruthy();
      expect(screen.getByText("2026-12-05 s.d. 2026-12-12")).toBeTruthy();
      expect(screen.getByText("91.5%")).toBeTruthy();
      expect(screen.getByText("60")).toBeTruthy();
      expect(screen.getByText("3 / 1")).toBeTruthy();
      expect(screen.getAllByText("X RPL 1").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("XI DKV 1").length).toBeGreaterThanOrEqual(1);
      expect(
        screen.getByText("X RPL 1 mencatat kehadiran tertinggi sebesar 96.7%."),
      ).toBeTruthy();
      expect(
        screen.getByText("1 sesi harian pada XI DKV 1 belum diverifikasi."),
      ).toBeTruthy();
      expect(screen.getByRole("button", { name: /Export CSV/i })).toBeTruthy();
    });
  });

  describe("ApprovalCenter", () => {
    const sampleApproval: AiApprovalItem = {
      id: "appr-1",
      schoolId: "default",
      sessionId: "sess-1",
      taskId: "task-5",
      requestedBy: "user-tu",
      approvedBy: null,
      requestedByName: "Pak Hendra TU",
      approvedByName: null,
      actionType: "SEND_NOTIFICATION",
      actionTitle: "Tindak Lanjut Kehadiran Siswa",
      explanation: "Menyiapkan pemberitahuan ke wali kelas untuk verifikasi alpha.",
      actionPayload: {
        title: "Notifikasi Kehadiran Mingguan",
        message: "Mohon cek siswa alpha di kelas X RPL 1.",
        target_role: "GURU",
        recipients: [
          { userId: "guru-1", roleCode: "GURU", label: "Ratna Dewi, S.Pd." },
        ],
      },
      payloadHash: "a".repeat(64),
      status: "PENDING",
      rejectionReason: null,
      createdAt: "2026-12-12T08:00:00.000Z",
      approvedAt: null,
      executedAt: null,
      expiresAt: "2026-12-14T08:00:00.000Z",
    };

    function renderApprovalCenter(roleCode: string) {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          success: true,
          data: [sampleApproval],
          meta: { page: 1, limit: 15, total: 1, totalPages: 1 },
        }),
      });
      vi.stubGlobal("fetch", fetchMock);

      const queryClient = new QueryClient({
        defaultOptions: {
          queries: { retry: false },
        },
      });

      return render(
        <QueryClientProvider client={queryClient}>
          <ApprovalCenter roleCode={roleCode} />
        </QueryClientProvider>,
      );
    }

    it("shows approve and reject buttons when canApprove=true (WAKIL_KEPALA_SEKOLAH)", async () => {
      renderApprovalCenter("WAKIL_KEPALA_SEKOLAH");

      await waitFor(() => {
        expect(screen.getByText("Tindak Lanjut Kehadiran Siswa")).toBeTruthy();
      });

      expect(screen.queryByText(/Kebijakan Otoritas Persetujuan AI/i)).toBeNull();
      const approveBtn = screen.getByRole("button", {
        name: /Setujui & Jalankan/i,
      });
      const rejectBtn = screen.getByRole("button", { name: /^Tolak$/i });
      expect(approveBtn).toBeTruthy();
      expect(rejectBtn).toBeTruthy();

      fireEvent.click(rejectBtn);
      expect(screen.getByRole("dialog")).toBeTruthy();
      expect(screen.getByText("Tolak Tindakan AI")).toBeTruthy();
    });

    it("hides approve and reject buttons and shows read-only notice when canApprove=false (GURU)", async () => {
      renderApprovalCenter("GURU");

      await waitFor(() => {
        expect(screen.getByText("Tindak Lanjut Kehadiran Siswa")).toBeTruthy();
      });

      expect(screen.getByText("Kebijakan Otoritas Persetujuan AI")).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: /Setujui & Jalankan/i }),
      ).toBeNull();
      expect(screen.queryByRole("button", { name: /^Tolak$/i })).toBeNull();
    });
  });

  describe("AiOverviewStrip", () => {
    it("renders provider badge and operational metrics for gemini and deterministic-fallback modes", () => {
      const geminiOverview: AiOverviewData = {
        activeProviderMode: "gemini",
        modelName: "gemini-3.5-flash-lite",
        recentSessions: [],
        pendingApprovalsCount: 2,
        executedActionsCount: 5,
        totalToolRuns: 20,
        successfulToolRuns: 19,
        toolSuccessRate: 95,
      };

      const { rerender } = render(
        <AiOverviewStrip
          overview={geminiOverview}
          totalSessionsCount={8}
          isLoading={false}
        />,
      );

      expect(screen.getByText("EduCore-AI v1")).toBeTruthy();
      expect(screen.getByText("(educore-ai-v1)")).toBeTruthy();
      expect(screen.getByText("8")).toBeTruthy();
      expect(screen.getByText("2")).toBeTruthy();
      expect(screen.getByText("5")).toBeTruthy();
      expect(screen.getByText("95%")).toBeTruthy();
      expect(screen.getByText("19/20 eksekusi tool")).toBeTruthy();

      const fallbackOverview: AiOverviewData = {
        ...geminiOverview,
        activeProviderMode: "deterministic-fallback",
        modelName: "deterministic-local-planner",
        pendingApprovalsCount: 0,
      };

      rerender(
        <AiOverviewStrip
          overview={fallbackOverview}
          totalSessionsCount={4}
          isLoading={false}
        />,
      );

      expect(screen.getByText("EduCore-AI Local")).toBeTruthy();
      expect(screen.getByText("(deterministic-local-planner)")).toBeTruthy();
      expect(screen.getByText("Tidak ada antrean tertunda")).toBeTruthy();
    });

    it("renders error banner with retry callback when error is passed", () => {
      const onRetry = vi.fn();
      render(
        <AiOverviewStrip
          isLoading={false}
          error={new Error("Koneksi terputus")}
          onRetry={onRetry}
        />,
      );

      expect(screen.getByRole("alert")).toBeTruthy();
      expect(screen.getByText("Koneksi terputus")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: /Coba lagi/i }));
      expect(onRetry).toHaveBeenCalledTimes(1);
    });
  });

  describe("AiWorkspace (Thinking UI & Proses Penalaran)", () => {
    it("renders collapsible Proses Penalaran pill on assistant messages and toggles reasoning steps", async () => {
      const session = {
        id: "sess-ui-1",
        userId: "user-admin",
        schoolId: "default",
        title: "Analisis Wali Kelas & E-Poin",
        status: "COMPLETED",
        providerMode: "deterministic-fallback",
        createdAt: "2026-12-12T08:00:00.000Z",
        updatedAt: "2026-12-12T08:01:00.000Z",
      };

      const detail = {
        session,
        messages: [
          {
            id: "msg-u1",
            sessionId: session.id,
            role: "USER",
            content: "Siapa wali kelas X DKV 1?",
            metadata: null,
            createdAt: "2026-12-12T08:00:00.000Z",
          },
          {
            id: "msg-a1",
            sessionId: session.id,
            role: "ASSISTANT",
            content: "Untuk kelas X DKV 1, wali kelasnya adalah Ibu Ratna Dewi, S.Pd.",
            metadata: {
              providerMode: "deterministic-fallback",
              toolLogsCount: 1,
              verifiedFacts: ["X DKV 1 — Wali Kelas: Ibu Ratna Dewi, S.Pd. (32 siswa aktif)"],
              interpretation:
                "Untuk kelas X DKV 1, wali kelasnya adalah Ibu Ratna Dewi, S.Pd. dengan total 32 siswa aktif.",
              reasoningDurationMs: 420,
              reasoningSteps: [
                {
                  step: "Memahami Maksud & Konteks Percakapan",
                  detail: "Mendeteksi pertanyaan wali kelas untuk X DKV 1.",
                  status: "done",
                },
                {
                  step: "Memilih Tool & Validasi Otoritas RBAC",
                  detail: "Menyiapkan get_class_information dengan cakupan ADMIN.",
                  status: "done",
                },
                {
                  step: "Mengambil & Memverifikasi Data Database",
                  detail: "Menjalankan 1 pemanggilan tool: 1 berhasil.",
                  status: "done",
                },
                {
                  step: "Menyusun Jawaban Terstruktur",
                  detail: "Menyusun 1 fakta terverifikasi (420 ms).",
                  status: "done",
                },
              ],
            },
            createdAt: "2026-12-12T08:00:01.000Z",
          },
        ],
        tasks: [],
        toolLogs: [
          {
            id: "log-ui-1",
            sessionId: session.id,
            taskId: "task-ui-1",
            toolName: "get_class_information",
            inputParameters: {},
            outputSummary: { total_classes: 1 },
            status: "SUCCESS",
            executionDurationMs: 38,
            createdAt: "2026-12-12T08:00:01.000Z",
          },
        ],
        approvals: [],
      };

      const fetchMock = vi.fn().mockImplementation(async (url: string) => {
        if (url.includes("/api/v1/ai/sessions?")) {
          return {
            ok: true,
            json: async () => ({
              success: true,
              data: [session],
              meta: { page: 1, limit: 30, total: 1, totalPages: 1 },
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({ success: true, data: detail }),
        };
      });
      vi.stubGlobal("fetch", fetchMock);

      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });

      render(
        <QueryClientProvider client={queryClient}>
          <AiWorkspace />
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText("Proses Penalaran")).toBeTruthy();
      });

      expect(screen.getByText("4 langkah • 420 ms")).toBeTruthy();
      const toggleBtn = screen.getByRole("button", {
        name: /Proses Penalaran/i,
      });
      expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
      expect(
        screen.queryByText("Mendeteksi pertanyaan wali kelas untuk X DKV 1."),
      ).toBeNull();

      fireEvent.click(toggleBtn);
      expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
      expect(
        screen.getByText("Mendeteksi pertanyaan wali kelas untuk X DKV 1."),
      ).toBeTruthy();
      expect(screen.getByText(/get_class_information \(38 ms\)/)).toBeTruthy();
    });

    it("renders live in-thread thinking card with stages and suggested E-Poin/Wali Kelas prompts while pending", async () => {
      const session = {
        id: "sess-ui-2",
        userId: "user-admin",
        schoolId: "default",
        title: "Sesi EduCore AI",
        status: "ACTIVE",
        providerMode: "deterministic-fallback",
        createdAt: "2026-12-12T08:00:00.000Z",
        updatedAt: "2026-12-12T08:00:00.000Z",
      };

      let resolvePost!: (val: unknown) => void;
      const pendingPostPromise = new Promise((resolve) => {
        resolvePost = resolve;
      });

      const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        if (url.includes("/api/v1/ai/sessions?")) {
          return {
            ok: true,
            json: async () => ({
              success: true,
              data: [session],
              meta: { page: 1, limit: 30, total: 1, totalPages: 1 },
            }),
          };
        }
        if (url.includes("/messages") && init?.method === "POST") {
          return pendingPostPromise;
        }
        return {
          ok: true,
          json: async () => ({
            success: true,
            data: { session, messages: [], tasks: [], toolLogs: [], approvals: [] },
          }),
        };
      });
      vi.stubGlobal("fetch", fetchMock);

      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });

      render(
        <QueryClientProvider client={queryClient}>
          <AiWorkspace />
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(
          screen.getByText("Ringkasan E-Poin, Prestasi & Sanksi SP"),
        ).toBeTruthy();
        expect(screen.getByText("Daftar Kelas & Wali Kelas Aktif")).toBeTruthy();
      });

      const input = screen.getByPlaceholderText(/Tulis perintah/i);
      fireEvent.change(input, {
        target: { value: "Tampilkan ringkasan E-Poin sekolah" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Kirim/i }));

      await waitFor(() => {
        expect(screen.getByText("EduCore AI sedang bernalar...")).toBeTruthy();
        expect(
          screen.getByText("Memahami maksud & konteks percakapan"),
        ).toBeTruthy();
        expect(
          screen.getByText("Memilih tool & memvalidasi otoritas RBAC"),
        ).toBeTruthy();
      });

      // Clean up pending promise so mutation settles cleanly
      resolvePost({
        ok: true,
        json: async () => ({
          success: true,
          data: { session, messages: [], tasks: [], toolLogs: [], approvals: [] },
        }),
      });
    });

    it("renders inline Permintaan Akses notification above composer and supports instant remove + Urungkan toast", async () => {
      const session = {
        id: "sess-ui-3",
        userId: "user-admin",
        schoolId: "default",
        title: "Buat E-Jurnal XI RPL 1",
        status: "WAITING_APPROVAL",
        providerMode: "gemini",
        createdAt: "2026-12-15T06:00:00.000Z",
        updatedAt: "2026-12-15T06:00:00.000Z",
      };
      const session2 = {
        ...session,
        id: "sess-ui-4",
        title: "Analisis Absensi Kelas X",
        status: "COMPLETED",
      };
      const pendingApproval: AiApprovalItem = {
        id: "appr-inline-1",
        schoolId: "default",
        sessionId: session.id,
        taskId: "task-inline-1",
        requestedBy: "user-guru",
        approvedBy: null,
        requestedByName: "Budi Santoso, S.Kom.",
        approvedByName: null,
        actionType: "CREATE_EJOURNAL",
        actionTitle: "E-Jurnal XI RPL 1 — Basis Data",
        explanation: "Menyiapkan E-Jurnal sesuai jadwal mengajar.",
        actionPayload: {},
        payloadHash: "b".repeat(64),
        status: "PENDING",
        rejectionReason: null,
        createdAt: "2026-12-15T06:00:00.000Z",
        approvedAt: null,
        executedAt: null,
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      };

      const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        if (url.includes("/api/v1/ai/sessions?")) {
          return {
            ok: true,
            json: async () => ({
              success: true,
              data: [session, session2],
              meta: { page: 1, limit: 30, total: 2, totalPages: 1 },
            }),
          };
        }
        if (url.includes("/api/v1/ai/approvals?status=PENDING")) {
          return {
            ok: true,
            json: async () => ({
              success: true,
              data: [pendingApproval],
            }),
          };
        }
        if (url.endsWith("/api/v1/ai/sessions") && init?.method === "PATCH") {
          return {
            ok: true,
            json: async () => ({
              success: true,
              data: { updatedCount: 2, ids: [session.id, session2.id] },
            }),
          };
        }
        if (url.includes(`/api/v1/ai/sessions/${session.id}`) && init?.method === "PATCH") {
          return {
            ok: true,
            json: async () => ({
              success: true,
              data: session,
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            success: true,
            data: { session, messages: [], tasks: [], toolLogs: [], approvals: [] },
          }),
        };
      });
      vi.stubGlobal("fetch", fetchMock);

      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });

      render(
        <QueryClientProvider client={queryClient}>
          <AiWorkspace roleCode="ADMIN" userId="user-admin" userName="Administrator" />
          <ToastContainer />
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText("Permintaan Akses EduCore AI")).toBeTruthy();
        expect(
          screen.getByText(/Izinkan EduCore AI membuat & menerbitkan E-Jurnal mengajar\?/i),
        ).toBeTruthy();
      });

      const hideBtn = screen.getByRole("button", {
        name: /Hapus riwayat sesi Buat E-Jurnal XI RPL 1/i,
      });
      fireEvent.click(hideBtn);

      await waitFor(() => {
        expect(screen.getByText("Riwayat chat dihapus")).toBeTruthy();
        expect(screen.getByRole("button", { name: "Urungkan" })).toBeTruthy();
      });

      const undoBtn = screen.getByRole("button", { name: "Urungkan" });
      fireEvent.click(undoBtn);

      await waitFor(() => {
        expect(screen.getAllByRole("button", { name: /^Bersihkan$/i }).length).toBeGreaterThan(0);
      });

      const bulkClearBtn = screen.getAllByRole("button", { name: /^Bersihkan$/i })[0]!;
      fireEvent.click(bulkClearBtn);

      await waitFor(() => {
        expect(
          fetchMock.mock.calls.some(
            ([u, opts]) =>
              typeof u === "string" &&
              u.endsWith("/api/v1/ai/sessions") &&
              (opts as RequestInit | undefined)?.method === "PATCH",
          ),
        ).toBe(true);
      });
    });
  });
});
