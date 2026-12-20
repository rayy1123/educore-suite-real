// @vitest-environment jsdom
import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { connectMock, publishTrackMock, disconnectMock } = vi.hoisted(() => ({
  connectMock: vi.fn().mockResolvedValue(undefined),
  publishTrackMock: vi.fn().mockResolvedValue(undefined),
  disconnectMock: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "exam-gate-1" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/components/layout/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", null, children),
}));

vi.mock("livekit-client", () => {
  class MockRoom {
    localParticipant = { publishTrack: publishTrackMock };
    on = vi.fn();
    connect = connectMock;
    disconnect = disconnectMock;
  }
  return {
    Room: MockRoom,
    RoomEvent: {
      Reconnecting: "reconnecting",
      Reconnected: "reconnected",
      Disconnected: "disconnected",
    },
    Track: { Source: { ScreenShare: "screen_share" } },
  };
});

import TakeExamPage from "@/app/(dashboard)/cbt/exams/[id]/take/page";

describe("CBT Pre-Exam Screen Share Gate, Entire Screen Guard & Fullscreen Exit", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/start")) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            data: {
              attempt: {
                id: "att-gate-1",
                examId: "exam-gate-1",
                examRoomId: "room-gate-1",
                status: "IN_PROGRESS",
                startedAt: new Date().toISOString(),
                expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
                tabSwitchCount: 0,
                fullscreenExitCount: 0,
                serverNow: new Date().toISOString(),
              },
              exam: {
                id: "exam-gate-1",
                title: "Ujian Proctoring Gate",
                subject: { id: "sub-1", code: "WEB", name: "Pemrograman Web" },
                durationMinutes: 60,
                showResultImmediately: true,
              },
              questions: [
                {
                  questionId: "q-1",
                  orderIndex: 1,
                  type: "MULTIPLE_CHOICE",
                  prompt: "Soal rahasia ujian hanya boleh tampil setelah share screen.",
                  imageUrl: null,
                  points: 100,
                  options: [
                    { id: "opt-a", text: "A" },
                    { id: "opt-b", text: "B" },
                  ],
                },
              ],
              savedAnswers: [],
              proctoring: {
                roomId: "room-gate-1",
                roomCode: "R-LIVE-01",
                roomName: "Lab Live XI RPL 1",
                eventId: "ev-1",
                eventTitle: "Event Uji",
                eventStatus: "ONGOING",
                liveKitConfigured: true,
              },
            },
          }),
        };
      }
      if (url.endsWith("/media-token")) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            data: {
              configured: true,
              url: "wss://educore-suite.livekit.cloud",
              token: "lk-jwt-token",
              roomName: "exam:ev-1:room:room-gate-1",
            },
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          success: true,
          data: { tabSwitchCount: 0, fullscreenExitCount: 1, active: true },
        }),
      };
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("blocks questions behind share-screen notification, rejects browser-tab shares, locks stop button until submit, and re-locks on native browser Stop sharing", async () => {
    const stopMock = vi.fn();
    let clickCount = 0;
    const monitorTrack: {
      stop: typeof stopMock;
      onended: (() => void) | null;
      getSettings: () => { displaySurface: string };
    } = {
      stop: stopMock,
      onended: null,
      getSettings: () => ({ displaySurface: "monitor" }),
    };
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getDisplayMedia: vi.fn().mockImplementation(async () => {
          clickCount++;
          if (clickCount === 1) {
            return {
              getTracks: () => [{ stop: stopMock }],
              getVideoTracks: () => [
                {
                  stop: stopMock,
                  onended: null,
                  getSettings: () => ({ displaySurface: "browser" }),
                },
              ],
            };
          }
          return {
            getTracks: () => [monitorTrack],
            getVideoTracks: () => [monitorTrack],
          };
        }),
      },
    });

    render(<TakeExamPage />);

    // Gate visible, question hidden before sharing
    await waitFor(() => {
      expect(screen.getByTestId("exam-pre-share-gate")).toBeTruthy();
    });
    expect(
      screen.queryByText(/Soal rahasia ujian hanya boleh tampil/i),
    ).toBeNull();

    // Attempt 1: user picked only a browser tab -> stopped & rejected, gate stays locked
    fireEvent.click(
      screen.getByRole("button", { name: "Mulai Berbagi Layar" }),
    );
    await waitFor(() => {
      expect(
        screen.getByText(/Wajib memilih 'Entire Screen \/ Seluruh Layar'/i),
      ).toBeTruthy();
    });
    expect(stopMock).toHaveBeenCalled();
    expect(screen.getByTestId("exam-pre-share-gate")).toBeTruthy();
    expect(
      screen.queryByText(/Soal rahasia ujian hanya boleh tampil/i),
    ).toBeNull();

    // Attempt 2: user picked Entire Screen (monitor) -> LiveKit connects & exam question unlocks
    fireEvent.click(
      screen.getByRole("button", { name: "Mulai Berbagi Layar" }),
    );
    await waitFor(() => {
      expect(
        screen.getByText(/Soal rahasia ujian hanya boleh tampil/i),
      ).toBeTruthy();
    });
    expect(screen.queryByTestId("exam-pre-share-gate")).toBeNull();
    expect(connectMock).toHaveBeenCalled();

    // App stop-share button is locked/disabled while exam is still in progress
    const lockedBtn = screen.getByRole("button", {
      name: /Berbagi Layar Terkunci Hingga Ujian Selesai/i,
    }) as HTMLButtonElement;
    expect(lockedBtn.disabled).toBe(true);
    expect(
      screen.queryByRole("button", { name: /^Hentikan Berbagi Layar$/i }),
    ).toBeNull();

    // If student clicks browser native "Stop sharing" bar (track.onended), questions lock again & SCREEN_SHARE_STOPPED logs
    expect(typeof monitorTrack.onended).toBe("function");
    monitorTrack.onended?.();

    await waitFor(() => {
      expect(screen.getByTestId("exam-pre-share-gate")).toBeTruthy();
      expect(
        screen.queryByText(/Soal rahasia ujian hanya boleh tampil/i),
      ).toBeNull();
    });
  });

  it("records FULLSCREEN_EXIT telemetry reliably when leaving DOM fullscreen", async () => {
    let fsEl: Element | null = null;
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      get: () => fsEl,
    });
    Object.defineProperty(document.documentElement, "requestFullscreen", {
      configurable: true,
      value: vi.fn().mockImplementation(async () => {
        fsEl = document.documentElement;
        document.dispatchEvent(new Event("fullscreenchange"));
      }),
    });
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {},
    });

    render(<TakeExamPage />);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /Layar Penuh/i }),
      ).toBeTruthy();
    });

    // Enter fullscreen
    fireEvent.click(screen.getByRole("button", { name: /Layar Penuh/i }));
    await waitFor(() => {
      expect(document.documentElement.requestFullscreen).toHaveBeenCalled();
    });
    // Allow async requestFullscreen() continuation & passive useEffect to settle before exiting
    await new Promise((r) => setTimeout(r, 20));

    // Exit fullscreen (e.g. Esc)
    fsEl = null;
    document.dispatchEvent(new Event("fullscreenchange"));

    await waitFor(() => {
      const telemetryCall = fetchMock.mock.calls.find(([u]) =>
        String(u).endsWith("/telemetry"),
      );
      expect(telemetryCall).toBeTruthy();
      expect(String(telemetryCall?.[1]?.body)).toContain("FULLSCREEN_EXIT");
    });
  });
});
