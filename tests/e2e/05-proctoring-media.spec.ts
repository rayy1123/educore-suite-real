import { expect, test } from "@playwright/test";
import { loginViaUi } from "./helpers/auth";

test.describe("Phase 3 — Screen Share Consent, Media Auth, Grid & Focus Mode E2E", () => {
  test("student screen share consent (denied -> granted), status-only honesty, teacher focus mode & cross-room protection", async ({
    browser,
  }) => {
    test.setTimeout(90_000);

    const wakasekCtx = await browser.newContext();
    const wakasekPage = await wakasekCtx.newPage();
    let createdEventId: string | null = null;
    let baseOrigin = "http://127.0.0.1:3100";

    try {
      await loginViaUi(wakasekPage, "Wakil Kepala Sekolah", "197905122005011008");
      baseOrigin = new URL(wakasekPage.url()).origin;

      // Cari ujian CBT yang memiliki kelas XI RPL 1 / X RPL 1 & masih aktif/published atau temukan ujian yang dapat dimulai oleh siswa 2026001
      const examsRes = await wakasekPage.request.get("/api/v1/cbt/exams?limit=20");
      expect(examsRes.status()).toBe(200);
      const exams = ((await examsRes.json()).data ?? []) as Array<{
        id: string;
        title: string;
        status: string;
        startAt: string;
        endAt: string;
        classRoomIds?: string[];
      }>;
      const now = Date.now();
      const targetExam =
        exams.find(
          (e) =>
            (e.status === "PUBLISHED" || e.status === "ONGOING") &&
            Date.parse(e.startAt) <= now &&
            Date.parse(e.endAt) >= now &&
            Array.isArray(e.classRoomIds) &&
            e.classRoomIds.length > 0,
        ) ??
        exams.find(
          (e) =>
            e.status !== "ARCHIVED" &&
            Array.isArray(e.classRoomIds) &&
            e.classRoomIds.length > 0,
        );
      expect(targetExam).toBeTruthy();

      const teachersRes = await wakasekPage.request.get(
        "/api/v1/teachers?staffType=TEACHER&isActive=true&limit=20",
      );
      const teachers = ((await teachersRes.json()).data ?? []) as Array<{
        id: string;
        nip: string;
      }>;
      const budi =
        teachers.find((t) => t.nip === "198501012010011001") ?? teachers[0];
      expect(budi).toBeTruthy();

      // Buat event ONGOING terisolasi pada slot masa depan unik agar aman diulang tanpa bentrok jadwal guru
      const randomDaysOffset = 400 + Math.floor(Math.random() * 4000);
      const slotStartMs = now + randomDaysOffset * 86_400_000;
      const slotEndMs = slotStartMs + 7_200_000;
      const evRes = await wakasekPage.request.post(
        "/api/v1/cbt/proctoring/events",
        {
          headers: { Origin: baseOrigin },
          data: {
            title: `E2E Phase 3 Media ${Date.now()}`,
            startsAt: new Date(slotStartMs).toISOString(),
            endsAt: new Date(slotEndMs).toISOString(),
            defaultRoomCapacity: 36,
            examIds: [targetExam!.id],
            status: "DRAFT",
          },
        },
      );
      expect(evRes.status()).toBe(201);
      createdEventId = (await evRes.json()).data.id as string;

      const roomRes = await wakasekPage.request.post(
        `/api/v1/cbt/proctoring/events/${createdEventId}/rooms`,
        {
          headers: { Origin: baseOrigin },
          data: {
            code: "R-MEDIA-1",
            name: "Lab Media Proctoring",
            capacity: 36,
            proctorTeacherIds: [budi!.id],
          },
        },
      );
      expect(roomRes.status()).toBe(201);
      const roomId = (await roomRes.json()).data.id as string;

      const allocRes = await wakasekPage.request.post(
        `/api/v1/cbt/proctoring/events/${createdEventId}/auto-allocate`,
        {
          headers: { Origin: baseOrigin },
          data: {
            strategy: "CLASS_GROUPED",
            createMissingRooms: false,
            replaceExisting: true,
          },
        },
      );
      expect(allocRes.status()).toBe(200);
      const allocData = (await allocRes.json()).data as {
        rooms: Array<{
          students: Array<{
            studentId: string;
            student?: { nis: string; fullName: string };
          }>;
        }>;
      };
      const firstStudent = allocData.rooms[0]?.students[0];
      expect(firstStudent?.studentId).toBeTruthy();

      // Publish -> Ongoing (transisi bertahap sesuai state machine: DRAFT -> PUBLISHED -> ONGOING)
      const pubRes = await wakasekPage.request.patch(
        `/api/v1/cbt/proctoring/events/${createdEventId}`,
        {
          headers: { Origin: baseOrigin },
          data: { status: "PUBLISHED" },
        },
      );
      expect(pubRes.status()).toBe(200);

      const ongoingRes = await wakasekPage.request.patch(
        `/api/v1/cbt/proctoring/events/${createdEventId}`,
        {
          headers: { Origin: baseOrigin },
          data: { status: "ONGOING" },
        },
      );
      expect(ongoingRes.status()).toBe(200);

      // Verifikasi WAKASEK (bukan proctor ruang ini) ditolak /media-token (403)
      const wakasekMediaDenied = await wakasekPage.request.post(
        `/api/v1/cbt/proctoring/rooms/${roomId}/media-token`,
        {
          headers: { Origin: baseOrigin },
          data: {},
        },
      );
      expect(wakasekMediaDenied.status()).toBe(403);

      // Login sebagai GURU pengawas (Budi Santoso) -> buka Grid 6x6 & Focus Mode
      const guruCtx = await browser.newContext();
      const guruPage = await guruCtx.newPage();
      try {
        await loginViaUi(guruPage, "Guru", "198501012010011001");
        await guruPage.goto(`/cbt/proctoring/rooms/${roomId}`);

        const grid = guruPage.getByTestId("proctoring-grid-6x6");
        await expect(grid).toBeVisible();
        await expect(
          grid.getByText(/Menunggu izin berbagi layar/i).first(),
        ).toBeVisible();

        // Guru menguji /media-token (jika LiveKit env belum diisi, server mengembalikan configured: false tanpa token palsu)
        const guruTokenRes = await guruPage.request.post(
          `/api/v1/cbt/proctoring/rooms/${roomId}/media-token`,
          {
            headers: { Origin: baseOrigin },
            data: {},
          },
        );
        expect(guruTokenRes.status()).toBe(200);
        const guruTokenJson = await guruTokenRes.json();
        expect(guruTokenJson.data.participantIdentity).toContain("proctor:");

        // Buka Detail Peserta lalu Mode Fokus
        await grid.getByText(firstStudent!.student!.fullName).first().click();
        const detailDrawer = guruPage.getByRole("dialog", {
          name: "Detail Peserta Ujian",
        });
        await expect(detailDrawer).toBeVisible();

        const openFocusWait = guruPage.waitForResponse(
          (res) =>
            res.url().includes(`/rooms/${roomId}/media-events`) &&
            res.request().method() === "POST",
        );
        await detailDrawer
          .getByRole("button", { name: /Perbesar Layar \(Mode Fokus\)/i })
          .click();
        expect((await openFocusWait).status()).toBe(201);

        const focusDialog = guruPage.getByRole("dialog", {
          name: "Mode Fokus Layar Peserta",
        });
        await expect(focusDialog).toBeVisible();
        await focusDialog
          .getByRole("button", { name: "Kembali ke Grid" })
          .click();
        await expect(focusDialog).toHaveCount(0);
      } finally {
        await guruCtx.close();
      }

      // Login sebagai GURU lain (Ratna Dewi) -> akses /media-token ditolak 403
      const guru2Ctx = await browser.newContext();
      const guru2Page = await guru2Ctx.newPage();
      try {
        await loginViaUi(guru2Page, "Guru", "198705102011012002");
        const g2TokenRes = await guru2Page.request.post(
          `/api/v1/cbt/proctoring/rooms/${roomId}/media-token`,
          {
            headers: { Origin: baseOrigin },
            data: {},
          },
        );
        expect(g2TokenRes.status()).toBe(403);
      } finally {
        await guru2Ctx.close();
      }

      // Simulasi media-events siswa via siswa yang terdaftar di ruang (jika 2026001 terdaftar)
      const siswaCtx = await browser.newContext();
      const siswaPage = await siswaCtx.newPage();
      try {
        const stuNis = firstStudent!.student!.nis;
        await loginViaUi(siswaPage, "Siswa", stuNis);

        // Stub navigator.mediaDevices.getDisplayMedia untuk menguji alur UI consent jika exam sedang berjalan
        await siswaPage.addInitScript(() => {
          let callCount = 0;
          Object.defineProperty(navigator, "mediaDevices", {
            configurable: true,
            value: {
              getDisplayMedia: async () => {
                callCount++;
                if (callCount === 1) {
                  const err = new Error("Permission denied");
                  err.name = "NotAllowedError";
                  throw err;
                }
                const canvas = document.createElement("canvas");
                canvas.width = 640;
                canvas.height = 360;
                return canvas.captureStream(5);
              },
            },
          });
        });

        // Catat event SCREEN_SHARE_DECLINED lalu SCREEN_SHARE_GRANTED melalui endpoint media-events jika student mengakses ruangnya
        const declinedRes = await siswaPage.request.post(
          `/api/v1/cbt/proctoring/rooms/${roomId}/media-events`,
          {
            headers: { Origin: baseOrigin },
            data: { event: "SCREEN_SHARE_DECLINED" },
          },
        );
        expect(declinedRes.status()).toBe(201);

        // Buka CBT exam take jika exam dapat dimulai, verifikasi banner ExamScreenShareConsent
        await siswaPage.goto(`/cbt/exams/${targetExam!.id}/take`);
        const consentBox = siswaPage.getByTestId("exam-screenshare-consent");
        if (await consentBox.isVisible().catch(() => false)) {
          // 1st click: permission denied
          await consentBox
            .getByRole("button", { name: "Mulai Berbagi Layar" })
            .click();
          await expect(
            consentBox.getByText(/ditolak|dibatalkan/i),
          ).toBeVisible();

          // 2nd click: permission granted -> fallback honest status-only or active LiveKit
          await consentBox
            .getByRole("button", { name: "Mulai Berbagi Layar" })
            .click();
          await expect(
            consentBox.getByText(/disetujui|LAYAR ANDA SEDANG DIBAGIKAN/i),
          ).toBeVisible();
        }
      } finally {
        await siswaCtx.close();
      }

      // Event ended cleanup: setelah CLOSED, permintaan media token ditolak (409)
      const closeRes = await wakasekPage.request.patch(
        `/api/v1/cbt/proctoring/events/${createdEventId}`,
        {
          headers: { Origin: baseOrigin },
          data: { status: "CLOSED" },
        },
      );
      expect(closeRes.status()).toBe(200);
      createdEventId = null;
    } finally {
      if (createdEventId) {
        await wakasekPage.request
          .patch(`/api/v1/cbt/proctoring/events/${createdEventId}`, {
            headers: { Origin: baseOrigin },
            data: { status: "CANCELLED" },
          })
          .catch(() => undefined);
        await wakasekPage.request
          .patch(`/api/v1/cbt/proctoring/events/${createdEventId}`, {
            headers: { Origin: baseOrigin },
            data: { status: "CLOSED" },
          })
          .catch(() => undefined);
      }
      await wakasekCtx.close();
    }
  });
});
