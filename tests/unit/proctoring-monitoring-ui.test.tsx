// @vitest-environment jsdom
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useParams: () => ({ roomId: "11111111-1111-4111-8111-111111111111" }),
  usePathname: () => "/cbt/proctoring/rooms/11111111-1111-4111-8111-111111111111",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) =>
    React.createElement("a", { href, ...props }, children),
}));

vi.mock("@/components/layout/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", null, children),
  useWorkspaceSession: () => ({
    data: {
      success: true,
      data: {
        user: {
          id: "u-guru-1",
          username: "budi.guru",
          roleCode: "GURU",
          teacherStaff: { id: "teacher-1" },
        },
      },
    },
    isLoading: false,
  }),
}));

import ProctorRoomMonitoringPage from "@/app/(dashboard)/cbt/proctoring/rooms/[roomId]/page";

describe("ProctorRoomMonitoringPage UI & Subscription Cleanup", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: {
          serverNow: "2026-12-15T08:00:00.000Z",
          heartbeatTimeoutSeconds: 45,
          room: {
            id: "11111111-1111-4111-8111-111111111111",
            code: "R-01",
            name: "Lab RPL 1",
            location: "Lt 2",
            capacity: 36,
            proctors: [{ teacherId: "teacher-1", isLeadProctor: true, fullName: "Budi Santoso", nip: "1985" }],
          },
          event: {
            id: "22222222-2222-4222-8222-222222222222",
            title: "PAS RPL",
            status: "ONGOING",
            startsAt: "2026-12-15T07:00:00.000Z",
            endsAt: "2026-12-15T09:00:00.000Z",
            exams: [],
          },
          summary: {
            totalParticipants: 1,
            notStarted: 0,
            inProgress: 1,
            online: 1,
            disconnected: 0,
            submitted: 0,
            flagged: 0,
            expired: 0,
          },
          pagination: { page: 1, limit: 36, total: 1, totalPages: 1 },
          participants: [
            {
              studentId: "44444444-4444-4444-8444-444444444444",
              seatNumber: 1,
              participantNumber: "01",
              nis: "2026001",
              fullName: "Naufal Hidayat",
              className: "XI RPL 1",
              attemptId: "att-1",
              examId: "33333333-3333-4333-8333-333333333333",
              examTitle: "Ujian Web",
              totalQuestions: 20,
              startedAt: "2026-12-15T07:30:00.000Z",
              expiresAt: "2026-12-15T09:00:00.000Z",
              submittedAt: null,
              remainingSeconds: 3600,
              workStatus: "IN_PROGRESS",
              connectionStatus: "ONLINE",
              displayStatus: "IN_PROGRESS",
              flaggedForReview: false,
              flagReason: null,
              flaggedAt: null,
              flaggedByTeacherName: null,
              lastHeartbeatAt: "2026-12-15T07:59:50.000Z",
              lastActivityAt: "2026-12-15T07:59:50.000Z",
              tabSwitchCount: 0,
              fullscreenExitCount: 0,
            },
          ],
        },
      }),
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders 6x6 participant grid and cleans up visibility/network listeners on unmount", async () => {
    const addDocSpy = vi.spyOn(document, "addEventListener");
    const remDocSpy = vi.spyOn(document, "removeEventListener");
    const addWinSpy = vi.spyOn(window, "addEventListener");
    const remWinSpy = vi.spyOn(window, "removeEventListener");

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { unmount } = render(
      React.createElement(
        QueryClientProvider,
        { client: qc },
        React.createElement(ProctorRoomMonitoringPage),
      ),
    );

    await waitFor(() => {
      expect(screen.getByText("Naufal Hidayat")).toBeTruthy();
    });
    expect(screen.getByTestId("proctoring-grid-6x6")).toBeTruthy();
    expect(screen.getByText(/Live Polling 5 dtk/i)).toBeTruthy();

    expect(addDocSpy).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
    expect(addWinSpy).toHaveBeenCalledWith("online", expect.any(Function));
    expect(addWinSpy).toHaveBeenCalledWith("offline", expect.any(Function));

    unmount();
    qc.clear();

    expect(remDocSpy).toHaveBeenCalledWith("visibilitychange", expect.any(Function));
    expect(remWinSpy).toHaveBeenCalledWith("online", expect.any(Function));
    expect(remWinSpy).toHaveBeenCalledWith("offline", expect.any(Function));
  });
});
