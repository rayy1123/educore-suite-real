import { expect, test } from "@playwright/test";
import { loginViaUi } from "./helpers/auth";

test.describe("Phase 2 — Live Monitoring Grid 6x6, Notes & Flags E2E", () => {
  test("GURU monitors assigned room 6x6 grid, filters/searches, adds note & flag, while other GURU is blocked", async ({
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

      const examsRes = await wakasekPage.request.get("/api/v1/cbt/exams?limit=20");
      expect(examsRes.status()).toBe(200);
      const exams = ((await examsRes.json()).data ?? []) as Array<{
        id: string;
        status: string;
        classRoomIds?: string[];
      }>;
      const exam =
        exams.find(
          (e) =>
            e.status !== "ARCHIVED" &&
            Array.isArray(e.classRoomIds) &&
            e.classRoomIds.length > 0,
        ) ?? exams[0];
      expect(exam).toBeTruthy();

      const teachersRes = await wakasekPage.request.get(
        "/api/v1/teachers?staffType=TEACHER&isActive=true&limit=20",
      );
      expect(teachersRes.status()).toBe(200);
      const teachers = ((await teachersRes.json()).data ?? []) as Array<{
        id: string;
        nip: string;
        fullName: string;
      }>;
      const budi =
        teachers.find((t) => t.nip === "198501012010011001") ?? teachers[0];
      expect(budi).toBeTruthy();

      // Setup event terisolasi untuk Phase 2 monitoring E2E
      const evRes = await wakasekPage.request.post(
        "/api/v1/cbt/proctoring/events",
        {
          headers: { Origin: baseOrigin },
          data: {
            title: `E2E Phase 2 Monitoring ${Date.now()}`,
            startsAt: "2027-08-15T08:00:00.000Z",
            endsAt: "2027-08-15T10:00:00.000Z",
            defaultRoomCapacity: 36,
            examIds: [exam!.id],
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
            code: "R-MON-1",
            name: "Lab Monitoring 6x6",
            location: "Lantai 2",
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
          id: string;
          students: Array<{
            studentId: string;
            student?: { fullName: string };
          }>;
        }>;
      };
      const firstStudent = allocData.rooms[0]?.students[0];
      expect(firstStudent?.student?.fullName).toBeTruthy();
      const targetStudentId = firstStudent!.studentId;
      const targetStudentName = firstStudent!.student!.fullName;

      // Publish event so assigned GURU can monitor
      const pubRes = await wakasekPage.request.patch(
        `/api/v1/cbt/proctoring/events/${createdEventId}`,
        {
          headers: { Origin: baseOrigin },
          data: { status: "PUBLISHED" },
        },
      );
      expect(pubRes.status()).toBe(200);

      // 1. Login sebagai guru pengawas (Budi Santoso)
      const guru1Ctx = await browser.newContext();
      const guru1Page = await guru1Ctx.newPage();
      try {
        await loginViaUi(guru1Page, "Guru", "198501012010011001");
        await guru1Page.goto("/cbt/proctoring");

        await expect(
          guru1Page.getByRole("link", { name: /Buka Monitoring Ruang 6×6/i }),
        ).toBeVisible();
        await guru1Page.goto(`/cbt/proctoring/rooms/${roomId}`);

        // 2. Lihat grid peserta 6x6
        const grid = guru1Page.getByTestId("proctoring-grid-6x6");
        await expect(grid).toBeVisible();
        await expect(grid.getByText(targetStudentName).first()).toBeVisible();

        // 3. Filter status (dibatasi ke grup filter status)
        const filterGroup = guru1Page.getByRole("group", {
          name: "Filter status peserta",
        });
        await filterGroup.getByRole("button", { name: /Perlu Diperiksa \(0\)/i }).click();
        await expect(
          guru1Page.getByText(/Tidak Ada Peserta Cocok/i),
        ).toBeVisible();

        await filterGroup.getByRole("button", { name: /^Semua/i }).click();
        await expect(grid.getByText(targetStudentName).first()).toBeVisible();

        // 4. Cari siswa lewat kotak pencarian
        const searchBox = guru1Page.getByLabel("Cari peserta ruang ujian");
        await searchBox.fill(targetStudentName);
        await expect(grid.getByText(targetStudentName).first()).toBeVisible();

        // 5. Buka detail peserta
        await grid.getByText(targetStudentName).first().click();
        const drawer = guru1Page.getByRole("dialog", {
          name: "Detail Peserta Ujian",
        });
        await expect(drawer).toBeVisible();
        await expect(drawer.getByText(/Status Pengerjaan/i)).toBeVisible();

        // 6. Buat catatan pengawas
        const noteContent = `E2E Catatan Pengawas ${Date.now()}`;
        await drawer.locator("#proctor-note-input").fill(noteContent);
        await drawer.getByRole("button", { name: "Simpan Catatan" }).click();
        await expect(drawer.getByText(noteContent)).toBeVisible();

        // 7. Berikan flag aktivitas
        const flagReason = "E2E Perlu verifikasi koneksi & perpindahan tab";
        await drawer.locator("#flag-reason-input").fill(flagReason);
        await drawer
          .getByRole("button", { name: "Tandai Perlu Diperiksa" })
          .click();
        await expect(drawer.getByText("Sedang Ditandai")).toBeVisible();
        await expect(drawer.getByText(`Alasan: ${flagReason}`)).toBeVisible();

        // Tutup drawer dan verifikasi chip Perlu Diperiksa bertambah
        await drawer.getByLabel("Tutup detail peserta").click();
        await expect(
          filterGroup.getByRole("button", { name: /Perlu Diperiksa \(1\)/i }),
        ).toBeVisible();
      } finally {
        await guru1Ctx.close();
      }

      // 8. Verifikasi guru lain (Ratna Dewi) tidak dapat mengakses ruang tersebut
      const guru2Ctx = await browser.newContext();
      const guru2Page = await guru2Ctx.newPage();
      try {
        await loginViaUi(guru2Page, "Guru", "198705102011012002");
        await guru2Page.goto(`/cbt/proctoring/rooms/${roomId}`);
        await expect(
          guru2Page.getByText(/Gagal Memuat Ruang Monitoring/i),
        ).toBeVisible();

        const apiMonDenied = await guru2Page.request.get(
          `/api/v1/cbt/proctoring/rooms/${roomId}/monitoring`,
        );
        expect(apiMonDenied.status()).toBe(403);

        const apiDetailDenied = await guru2Page.request.get(
          `/api/v1/cbt/proctoring/rooms/${roomId}/participants/${targetStudentId}`,
        );
        expect(apiDetailDenied.status()).toBe(403);

        const apiNoteDenied = await guru2Page.request.post(
          `/api/v1/cbt/proctoring/rooms/${roomId}/participants/${targetStudentId}/notes`,
          {
            headers: { Origin: baseOrigin },
            data: { note: "Unauthorized cross-room note" },
          },
        );
        expect(apiNoteDenied.status()).toBe(403);

        const apiFlagDenied = await guru2Page.request.post(
          `/api/v1/cbt/proctoring/rooms/${roomId}/participants/${targetStudentId}/flag`,
          {
            headers: { Origin: baseOrigin },
            data: { flagged: true, reason: "Unauthorized flag" },
          },
        );
        expect(apiFlagDenied.status()).toBe(403);
      } finally {
        await guru2Ctx.close();
      }
    } finally {
      if (createdEventId) {
        await wakasekPage.request
          .patch(`/api/v1/cbt/proctoring/events/${createdEventId}`, {
            headers: { Origin: baseOrigin },
            data: { status: "CANCELLED" },
          })
          .catch(() => undefined);
      }
      await wakasekCtx.close();
    }
  });
});
