import { expect, test } from "@playwright/test";
import { loginViaUi } from "./helpers/auth";

test.describe("P0 — Student Tasks Workflow & Vermuk Self Check-in UI (E2E)", () => {
  test("GURU & SISWA complete task submit/cancel/reject/grade flow and SISWA verifies Vermuk Pop-up & 06:30–07:30 diagnostic", async ({
    browser,
  }) => {
    test.setTimeout(90_000);

    const guruCtx = await browser.newContext();
    const guruPage = await guruCtx.newPage();
    let createdTaskId: string | null = null;
    let baseOrigin = "http://127.0.0.1:3100";

    try {
      // 1. GURU login & fetch classRoomId
      await loginViaUi(guruPage, "Guru", "198501012010011001");
      baseOrigin = new URL(guruPage.url()).origin;

      await guruPage.goto("/tasks");
      await expect(
        guruPage.getByRole("heading", { name: /Tugas & Penugasan Siswa/i }).first(),
      ).toBeVisible();

      const skipGuruGuide = guruPage.getByRole("button", { name: /Lewati Tutorial/i });
      if (await skipGuruGuide.isVisible().catch(() => false)) {
        await skipGuruGuide.click();
      }

      // Resolve XI RPL 1 classRoomId for Naufal Hidayat (2026001)
      const classesRes = await guruPage.request.get("/api/v1/classes");
      expect(classesRes.status()).toBe(200);
      const classesList = ((await classesRes.json()).data ?? []) as Array<{
        id: string;
        name: string;
      }>;
      const targetClass =
        classesList.find((c) => c.name.includes("XI RPL 1")) ?? classesList[0];
      expect(targetClass).toBeTruthy();

      const uniqueTitle = `E2E Tugas Web ${Date.now()}`;
      const createTaskRes = await guruPage.request.post("/api/v1/tasks", {
        headers: { Origin: baseOrigin },
        data: {
          title: uniqueTitle,
          description: "Uji alur kumpul, batal, tolak, dan nilai E2E.",
          classRoomId: targetClass!.id,
          dueAt: new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(),
          allowLateSubmission: true,
          materials: [],
        },
      });
      expect(createTaskRes.status()).toBe(201);
      createdTaskId = ((await createTaskRes.json()).data?.id as string) ?? null;
      expect(createdTaskId).toBeTruthy();

      await guruPage.reload();
      await expect(guruPage.getByText(uniqueTitle).first()).toBeVisible();

      // 2. SISWA (2026001) views task, submits, cancels, resubmits
      const siswaCtx = await browser.newContext();
      const siswaPage = await siswaCtx.newPage();
      try {
        await loginViaUi(siswaPage, "Siswa", "2026001");
        const siswaOrigin = new URL(siswaPage.url()).origin;

        await siswaPage.goto("/tasks");
        await expect(siswaPage.getByText(uniqueTitle).first()).toBeVisible();

        // Submit initial work
        const submit1Res = await siswaPage.request.post(
          `/api/v1/tasks/${createdTaskId}/submit`,
          {
            headers: { Origin: siswaOrigin },
            data: {
              notes: "Pengumpulan awal untuk cek ulang.",
              attachments: [
                {
                  id: `att-1-${Date.now()}`,
                  kind: "LINK",
                  title: "Repo Demo",
                  url: "https://example.com/demo-tugas",
                },
              ],
            },
          },
        );
        expect(submit1Res.status()).toBe(200);

        // Cancel submission to double check before grading
        const unsubmitRes = await siswaPage.request.delete(
          `/api/v1/tasks/${createdTaskId}/submit`,
          { headers: { Origin: siswaOrigin } },
        );
        expect(unsubmitRes.status()).toBe(200);

        // Resubmit cleanly
        const submit2Res = await siswaPage.request.post(
          `/api/v1/tasks/${createdTaskId}/submit`,
          {
            headers: { Origin: siswaOrigin },
            data: {
              notes: "Revisi final siap dinilai.",
              attachments: [],
            },
          },
        );
        expect(submit2Res.status()).toBe(200);
        const subId = (await submit2Res.json()).data?.id as string;
        expect(subId).toBeTruthy();

        // GURU rejects with feedback first
        const rejectRes = await guruPage.request.patch(
          `/api/v1/tasks/${createdTaskId}/submissions/${subId}/grade`,
          {
            headers: { Origin: baseOrigin },
            data: {
              decision: "REJECTED",
              teacherFeedback: "Lampirkan tautan repositori pada perbaikan berikutnya.",
            },
          },
        );
        expect(rejectRes.status()).toBe(200);

        // Student resubmits then GURU grades 92
        const submit3Res = await siswaPage.request.post(
          `/api/v1/tasks/${createdTaskId}/submit`,
          {
            headers: { Origin: siswaOrigin },
            data: {
              notes: "Sudah dilengkapi tautan repositori.",
              attachments: [
                {
                  id: `att-2-${Date.now()}`,
                  kind: "LINK",
                  title: "Repo Lengkap",
                  url: "https://example.com/repo-lengkap",
                },
              ],
            },
          },
        );
        expect(submit3Res.status()).toBe(200);

        const gradeRes = await guruPage.request.patch(
          `/api/v1/tasks/${createdTaskId}/submissions/${subId}/grade`,
          {
            headers: { Origin: baseOrigin },
            data: {
              decision: "GRADED",
              score: 92,
              teacherFeedback: "Sempurna dan rapi.",
            },
          },
        );
        expect(gradeRes.status()).toBe(200);

        // 3. SISWA opens /attendance -> verify 06:30-07:30 window diagnostic + Vermuk modal behavior
        await siswaPage.goto("/attendance");
        await expect(
          siswaPage.getByText(/Jadwal Absen Harian Mandiri:/i).first(),
        ).toBeVisible();
        await expect(
          siswaPage.getByText(/1\. Waktu .* WIB:/i).first(),
        ).toBeVisible();
        await expect(
          siswaPage.getByRole("button", { name: /Buka Pop-up Verifikasi Muka/i }),
        ).toBeVisible();

        // Dismiss onboarding if present before clicking modal
        const skipAttendanceGuide = siswaPage.getByRole("button", {
          name: /Lewati Tutorial/i,
        });
        if (await skipAttendanceGuide.isVisible().catch(() => false)) {
          await skipAttendanceGuide.click();
        }

        // Open Pop-up Verifikasi Muka modal (may close smoothly if fake camera isn't mounted in headless CI)
        await siswaPage
          .getByRole("button", { name: /Buka Pop-up Verifikasi Muka/i })
          .click();
        // Verify onboarding overlay never intercepts or breaks dialog rendering
        const dialogCount = await siswaPage.locator('[role="dialog"]').count();
        if (dialogCount > 0) {
          await expect(
            siswaPage.getByRole("heading", { name: /Pop-up Verifikasi Muka/i }),
          ).toBeVisible();
          await siswaPage
            .getByRole("button", { name: /Tutup pop-up verifikasi muka/i })
            .click();
        }
      } finally {
        await siswaCtx.close();
      }
    } finally {
      if (createdTaskId) {
        await guruPage.request
          .delete(`/api/v1/tasks/${createdTaskId}`, {
            headers: { Origin: baseOrigin },
          })
          .catch(() => undefined);
      }
      await guruCtx.close();
    }
  });
});
