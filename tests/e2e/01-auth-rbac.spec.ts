import { expect, test } from "@playwright/test";
import { loginViaUi } from "./helpers/auth";

test.describe("P0 — Authentication & Role-Based Access Control (E2E)", () => {
  test("redirects unauthenticated visitors on protected routes to /login", async ({
    page,
  }) => {
    await page.goto("/epoin");
    await page.waitForURL(/\/login/);
    await expect(page.getByRole("heading", { name: /Masuk ke Akun Anda/i })).toBeVisible();

    await page.goto("/ai");
    await page.waitForURL(/\/login/);
  });

  test("rejects wrong credentials with generic error message", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByRole("radio", { name: "Admin", exact: true }).click();
    await page.locator("#identifier").fill("wrong_e2e_user");
    await page.locator("#password").fill("WrongPassword123!");
    await page.getByRole("button", { name: "Masuk", exact: true }).click();

    const alert = page.locator('form [role="alert"]');
    await expect(alert).toBeVisible();
    await expect(alert).toContainText(
      /invalid credentials or role|identitas, kata sandi, atau peran tidak sesuai/i,
    );

    // Demo preset auto-fill works without requiring password memorization
    await page.getByRole("button", { name: /Wakil Kepsek/i }).click();
    await expect(page.locator("#identifier")).toHaveValue("197905122005011008");
    await expect(page.locator("#password")).toHaveValue("EduCore2026!");
  });

  test("SISWA logs in, sees Student Dashboard + Guidance, and is blocked from EduCore AI & Users", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    await loginViaUi(page, "Siswa", "2026001");
    await expect(page.getByText("Naufal Hidayat").first()).toBeVisible();

    // SISWA blocked from /api/v1/ai/overview and /api/v1/users with 403
    const aiRes = await page.request.get("/api/v1/ai/overview");
    expect(aiRes.status()).toBe(403);

    const usersRes = await page.request.get("/api/v1/users");
    expect(usersRes.status()).toBe(403);

    // UI restriction banner shown on /ai
    await page.goto("/ai");
    await expect(page.getByText(/Akses Terbatas/i).first()).toBeVisible();

    await context.close();
  });

  test("GURU logs in, views Staff Dashboard, and is blocked from admin-only /api/v1/users", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    await loginViaUi(page, "Guru", "198501012010011001");
    await expect(page.getByText(/Budi Santoso/i).first()).toBeVisible();

    const usersRes = await page.request.get("/api/v1/users");
    expect(usersRes.status()).toBe(403);

    await context.close();
  });

  test("ADMIN logs in, sees Administrasi & Sekolah group and Duty Events settings", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    await loginViaUi(page, "Admin", "admin");
    await expect(page.getByText("Administrasi & Sekolah").first()).toBeVisible();

    const usersRes = await page.request.get("/api/v1/users");
    expect(usersRes.status()).toBe(200);

    await page.goto("/settings/duty-events");
    await expect(page.getByRole("heading").first()).toBeVisible();

    await context.close();
  });
});
