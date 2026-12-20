import { expect, test } from "@playwright/test";
import { expectPdfDownloadOk, loginViaUi } from "./helpers/auth";

test.describe("Phase 1 — EduCore Exam Proctoring E2E Validation", () => {
  test("full WAKASEK -> GURU -> SISWA proctoring workflow, conflict guards, PDF & RBAC isolation", async ({
    browser,
  }) => {
    test.setTimeout(90_000);

    const wakasekCtx = await browser.newContext();
    const wakasekPage = await wakasekCtx.newPage();

    const createdEventIds: string[] = [];

    try {
      // 1. Login sebagai WAKIL_KEPALA_SEKOLAH (Drs. Wahyu Pratama, M.Pd.)
      await loginViaUi(wakasekPage, "Wakil Kepala Sekolah", "197905122005011008");
      const baseOrigin = new URL(wakasekPage.url()).origin;

      // 2. Buka halaman /cbt/proctoring
      await wakasekPage.goto("/cbt/proctoring");
      await expect(
        wakasekPage.getByRole("heading", { name: /Ruang & Pengawas/i }).first(),
      ).toBeVisible();

      const skipGuideBtn = wakasekPage.getByRole("button", { name: /Lewati Tutorial/i });
      if (await skipGuideBtn.isVisible().catch(() => false)) {
        await skipGuideBtn.click();
      }

      // Ambil informasi ujian CBT & guru yang tersedia secara aman (read-only)
      const examsRes = await wakasekPage.request.get("/api/v1/cbt/exams?limit=20");
      expect(examsRes.status()).toBe(200);
      const examsJson = await examsRes.json();
      const exams = (examsJson.data ?? []) as Array<{
        id: string;
        title: string;
        status: string;
        classRoomIds?: string[];
      }>;
      const eligibleExam =
        exams.find(
          (e) =>
            e.status !== "ARCHIVED" &&
            Array.isArray(e.classRoomIds) &&
            e.classRoomIds.length > 0,
        ) ?? exams[0];
      expect(eligibleExam, "Seed CBT exam must exist for E2E test").toBeTruthy();

      const teachersRes = await wakasekPage.request.get(
        "/api/v1/teachers?staffType=TEACHER&isActive=true&limit=20",
      );
      expect(teachersRes.status()).toBe(200);
      const teachersJson = await teachersRes.json();
      const teachers = (teachersJson.data ?? []) as Array<{
        id: string;
        nip: string;
        fullName: string;
      }>;
      const budiTeacher =
        teachers.find((t) => t.nip === "198501012010011001") ?? teachers[0];
      const ratnaTeacher =
        teachers.find((t) => t.nip === "198705102011012002") ?? teachers[1];
      expect(budiTeacher && ratnaTeacher, "At least 2 active teachers needed").toBeTruthy();

      // Gunakan slot tanggal unik di masa depan agar tidak pernah bentrok dengan sisa run sebelumnya
      const uniqueTag = Date.now();
      const eventTitle = `E2E Proctoring Validasi ${uniqueTag}`;
      const futureDay = new Date(
        Date.UTC(2028, 0, 1 + (uniqueTag % 250), 8, 0, 0),
      );
      const yyyy = futureDay.getUTCFullYear();
      const mm = String(futureDay.getUTCMonth() + 1).padStart(2, "0");
      const dd = String(futureDay.getUTCDate()).padStart(2, "0");
      const startIsoLocal = `${yyyy}-${mm}-${dd}T08:00`;
      const endIsoLocal = `${yyyy}-${mm}-${dd}T10:00`;

      // 3 & 4. Buat event ujian + tautkan ujian CBT melalui UI Modal
      await wakasekPage.getByRole("button", { name: "Buat Event Ujian" }).click();
      await wakasekPage.locator("#ev-title").fill(eventTitle);
      await wakasekPage.locator("#ev-start").fill(startIsoLocal);
      await wakasekPage.locator("#ev-end").fill(endIsoLocal);
      await wakasekPage.locator("#ev-cap").fill("2");

      // Pilih ujian CBT di modal
      const examPickerBtn = wakasekPage
        .locator("form button")
        .filter({ hasText: eligibleExam!.title })
        .first();
      await examPickerBtn.click();

      const createEvWait = wakasekPage.waitForResponse(
        (res) =>
          res.url().includes("/api/v1/cbt/proctoring/events") &&
          res.request().method() === "POST",
      );
      await wakasekPage.getByRole("button", { name: "Simpan Event Draft" }).click();
      const createEvRes = await createEvWait;
      expect(createEvRes.status()).toBe(201);
      const createdEvJson = await createEvRes.json();
      const eventId = createdEvJson.data.id as string;
      createdEventIds.push(eventId);

      await expect(wakasekPage.getByText(eventTitle).first()).toBeVisible();

      // 5 & 9. Buat beberapa ruang ujian manual + tetapkan guru pengawas awal
      // Ruang 1 -> Budi Santoso
      await wakasekPage.getByRole("button", { name: "Tambah Ruang Manual" }).click();
      await wakasekPage.locator("#rm-code").fill("R-E2E-1");
      await wakasekPage.locator("#rm-name").fill("Lab E2E Satu");
      await wakasekPage.locator("#rm-cap").fill("2");
      await wakasekPage
        .locator("form button")
        .filter({ hasText: budiTeacher!.fullName })
        .first()
        .click();

      const room1Wait = wakasekPage.waitForResponse(
        (res) =>
          res.url().includes(`/events/${eventId}/rooms`) &&
          res.request().method() === "POST",
      );
      await wakasekPage.getByRole("button", { name: "Simpan Ruang" }).click();
      const room1Res = await room1Wait;
      expect(room1Res.status()).toBe(201);
      const room1Id = (await room1Res.json()).data.id as string;

      // Ruang 2 -> Ratna Dewi
      await wakasekPage.getByRole("button", { name: "Tambah Ruang Manual" }).click();
      await wakasekPage.locator("#rm-code").fill("R-E2E-2");
      await wakasekPage.locator("#rm-name").fill("Lab E2E Dua");
      await wakasekPage.locator("#rm-cap").fill("2");
      await wakasekPage
        .locator("form button")
        .filter({ hasText: ratnaTeacher!.fullName })
        .first()
        .click();

      const room2Wait = wakasekPage.waitForResponse(
        (res) =>
          res.url().includes(`/events/${eventId}/rooms`) &&
          res.request().method() === "POST",
      );
      await wakasekPage.getByRole("button", { name: "Simpan Ruang" }).click();
      const room2Res = await room2Wait;
      expect(room2Res.status()).toBe(201);
      const room2Id = (await room2Res.json()).data.id as string;

      // 6. Alokasikan peserta secara otomatis melalui UI
      const allocWait = wakasekPage.waitForResponse(
        (res) =>
          res.url().includes(`/events/${eventId}/auto-allocate`) &&
          res.request().method() === "POST",
      );
      await wakasekPage
        .getByRole("button", { name: "Generate Alokasi Otomatis" })
        .click();
      const allocRes = await allocWait;
      expect(allocRes.status()).toBe(200);
      const allocJson = await allocRes.json();

      // 7 & 8. Pastikan tidak ada siswa terduplikasi & kapasitas ruang tidak terlampaui
      const allocatedRooms = (allocJson.data.rooms ?? []) as Array<{
        id: string;
        code: string;
        capacity: number;
        students: Array<{ studentId: string }>;
        proctors: Array<{ teacherId: string }>;
      }>;
      expect(allocatedRooms.length).toBeGreaterThanOrEqual(2);
      const allStudentIds: string[] = [];
      for (const r of allocatedRooms) {
        expect(r.students.length).toBeLessThanOrEqual(r.capacity);
        for (const s of r.students) {
          allStudentIds.push(s.studentId);
        }
      }
      expect(allStudentIds.length).toBeGreaterThan(0);
      expect(new Set(allStudentIds).size).toBe(allStudentIds.length);

      // 10. Uji konflik jadwal pengawas (2 skenario: same-event & overlapping event)
      // 10a. Coba tetapkan Budi Santoso ke R-E2E-2 pada event yang sama -> 409 CONFLICT
      const sameEventConflict = await wakasekPage.request.put(
        `/api/v1/cbt/proctoring/rooms/${room2Id}/roster`,
        {
          headers: { Origin: baseOrigin },
          data: { proctorTeacherIds: [budiTeacher!.id] },
        },
      );
      expect(sameEventConflict.status()).toBe(409);

      // 10b. Buat event kedua di waktu bertabrakan & coba tugaskan Budi Santoso -> 409 CONFLICT
      const overlapEvRes = await wakasekPage.request.post(
        "/api/v1/cbt/proctoring/events",
        {
          headers: { Origin: baseOrigin },
          data: {
            title: `E2E Overlap Check ${uniqueTag}`,
            startsAt: allocJson.data.startsAt,
            endsAt: allocJson.data.endsAt,
            defaultRoomCapacity: 36,
            examIds: [eligibleExam!.id],
            status: "DRAFT",
          },
        },
      );
      expect(overlapEvRes.status()).toBe(201);
      const overlapEventId = (await overlapEvRes.json()).data.id as string;
      createdEventIds.push(overlapEventId);

      const overlapCheckRes = await wakasekPage.request.post(
        `/api/v1/cbt/proctoring/events/${overlapEventId}/rooms`,
        {
          headers: { Origin: baseOrigin },
          data: {
            code: "R-OVL-1",
            name: "Ruang Overlap",
            capacity: 36,
            proctorTeacherIds: [budiTeacher!.id],
          },
        },
      );
      expect(overlapCheckRes.status()).toBe(409);

      // Publikasikan event utama agar guru pengawas dapat mengakses ruang tugasnya
      const pubWait = wakasekPage.waitForResponse(
        (res) =>
          res.url().includes(`/api/v1/cbt/proctoring/events/${eventId}`) &&
          res.request().method() === "PATCH",
      );
      await wakasekPage.getByRole("button", { name: "Publikasikan" }).click();
      const pubRes = await pubWait;
      expect(pubRes.status()).toBe(200);

      // 11. Unduh dan verifikasi PDF jadwal
      await expectPdfDownloadOk(
        wakasekPage,
        `/api/v1/cbt/proctoring/events/${eventId}/schedule/pdf`,
      );

      // 12, 13, 14. Login sebagai GURU (Budi Santoso -> pengawas R-E2E-1)
      const guruCtx = await browser.newContext();
      const guruPage = await guruCtx.newPage();
      try {
        await loginViaUi(guruPage, "Guru", "198501012010011001");
        await guruPage.goto("/cbt/proctoring");
        await expect(
          guruPage.getByRole("heading", { name: /Ruang Pengawasan Ujian Saya/i }),
        ).toBeVisible();

        // Guru melihat ruang tugasnya (Lab E2E Satu / R-E2E-1) dan TIDAK melihat Lab E2E Dua
        await expect(guruPage.getByText("Lab E2E Satu").first()).toBeVisible();
        await expect(guruPage.getByText("Lab E2E Dua")).toHaveCount(0);

        // Akses API ruang sendiri -> 200
        const ownRoomApi = await guruPage.request.get(
          `/api/v1/cbt/proctoring/rooms/${room1Id}`,
        );
        expect(ownRoomApi.status()).toBe(200);

        // Coba akses ruang milik guru lain (room2Id -> Ratna Dewi) -> 403 FORBIDDEN
        const otherRoomApi = await guruPage.request.get(
          `/api/v1/cbt/proctoring/rooms/${room2Id}`,
        );
        expect(otherRoomApi.status()).toBe(403);

        // Guru tidak bisa membuat event ujian -> 403 FORBIDDEN
        const guruCreateEv = await guruPage.request.post(
          "/api/v1/cbt/proctoring/events",
          {
            headers: { Origin: baseOrigin },
            data: {
              title: "Unauthorized Event",
              startsAt: "2027-06-01T08:00:00.000Z",
              endsAt: "2027-06-01T10:00:00.000Z",
              examIds: [eligibleExam!.id],
            },
          },
        );
        expect(guruCreateEv.status()).toBe(403);
      } finally {
        await guruCtx.close();
      }

      // 15. Login sebagai SISWA dan pastikan akses manajemen ditolak
      const siswaCtx = await browser.newContext();
      const siswaPage = await siswaCtx.newPage();
      try {
        await loginViaUi(siswaPage, "Siswa", "2026001");
        await siswaPage.goto("/cbt/proctoring");
        await expect(siswaPage.getByText(/Akses Terbatas/i).first()).toBeVisible();

        const siswaEventsRes = await siswaPage.request.get(
          "/api/v1/cbt/proctoring/events",
        );
        expect(siswaEventsRes.status()).toBe(403);

        const siswaMyRoomsRes = await siswaPage.request.get(
          "/api/v1/cbt/proctoring/my-rooms",
        );
        expect(siswaMyRoomsRes.status()).toBe(403);

        const siswaRoomRes = await siswaPage.request.get(
          `/api/v1/cbt/proctoring/rooms/${room1Id}`,
        );
        expect(siswaRoomRes.status()).toBe(403);
      } finally {
        await siswaCtx.close();
      }
    } finally {
      // Cleanup: batalkan event E2E sementara (menjaga AuditLog & tidak merusak data asli)
      const cleanupOrigin = (() => {
        try {
          return new URL(wakasekPage.url()).origin;
        } catch {
          return "http://127.0.0.1:3100";
        }
      })();
      for (const evId of createdEventIds) {
        await wakasekPage.request
          .patch(`/api/v1/cbt/proctoring/events/${evId}`, {
            headers: { Origin: cleanupOrigin },
            data: { status: "CANCELLED" },
          })
          .catch(() => undefined);
      }
      await wakasekCtx.close();
    }
  });
});
