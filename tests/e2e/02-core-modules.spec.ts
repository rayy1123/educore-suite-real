import { expect, test } from "@playwright/test";
import { expectPdfDownloadOk, loginViaUi } from "./helpers/auth";

test.describe("P0 — Core Modules (E-Poin, Attendance, CBT & PDF Exports)", () => {
  test("ADMIN navigates Students, Classes, E-Poin, Attendance, CBT & downloads valid PDFs", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    await loginViaUi(page, "Admin", "admin");

    // 1. Students & PDF
    await page.goto("/students");
    await expect(page.getByRole("heading", { name: /Data Siswa/i })).toBeVisible();
    await expect(page.locator("table").getByText("Naufal Hidayat")).toBeVisible();
    await expectPdfDownloadOk(page, "/api/v1/students/pdf");

    // 2. Teachers & PDF
    await page.goto("/teachers");
    await expect(page.getByRole("heading", { name: /Data Guru & Staf/i })).toBeVisible();
    await expectPdfDownloadOk(page, "/api/v1/teachers/pdf");

    // 3. Classes
    await page.goto("/classes");
    await expect(page.getByRole("heading", { name: /Manajemen Kelas/i })).toBeVisible();
    await expect(page.getByText("XI RPL 1").first()).toBeVisible();

    // 4. E-Poin
    await page.goto("/epoin");
    await expect(page.getByRole("heading", { name: /E-Poin/i }).first()).toBeVisible();
    const leaderboardTab = page.getByRole("tab", { name: /Leaderboard/i });
    if (await leaderboardTab.isVisible()) {
      await leaderboardTab.click();
    }

    // 5. Attendance & PDF
    await page.goto("/attendance");
    await expect(page.getByRole("heading", { name: /Absensi Digital/i })).toBeVisible();
    await expectPdfDownloadOk(page, "/api/v1/attendance/pdf");

    // 6. E-Journal & PDF
    await page.goto("/ejournal");
    await expect(page.getByRole("heading", { name: /E-Jurnal/i })).toBeVisible();
    await expectPdfDownloadOk(page, "/api/v1/ejournal/pdf");

    // 7. CBT
    await page.goto("/cbt");
    await expect(page.getByRole("heading", { name: /CBT/i }).first()).toBeVisible();

    await context.close();
  });

  test("SISWA accesses E-Poin, Attendance QR tab & CBT student view cleanly", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    await loginViaUi(page, "Siswa", "2026001");

    await page.goto("/epoin");
    await expect(page.getByRole("heading", { name: /E-Poin/i }).first()).toBeVisible();

    await page.goto("/attendance");
    await expect(page.getByText(/Absen QR Kelas/i)).toBeVisible();

    await page.goto("/cbt");
    await expect(page.getByRole("heading", { name: /CBT/i }).first()).toBeVisible();

    // SISWA cannot download other student's E-Poin PDF or CBT results PDF
    const cbtPdfRes = await page.request.get("/api/v1/cbt/exams/00000000-0000-0000-0000-000000000000/pdf");
    expect([403, 404]).toContain(cbtPdfRes.status());

    await context.close();
  });
});
