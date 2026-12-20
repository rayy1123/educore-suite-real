import { expect, type Page } from "@playwright/test";

export type DemoRoleLabel =
  | "Siswa"
  | "Guru"
  | "Staf TU/TAS"
  | "Wakil Kepala Sekolah"
  | "Pembina Eskul"
  | "Admin";

export async function loginViaUi(
  page: Page,
  roleLabel: DemoRoleLabel,
  identifier: string,
  password = process.env.E2E_DEMO_PASSWORD ?? "EduCore2026!",
) {
  await page.goto("/login");
  await page.getByRole("radio", { name: roleLabel, exact: true }).click();
  await page.locator("#identifier").fill(identifier);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.waitForURL((url) => url.pathname === "/", { timeout: 20_000 });
}

export async function expectPdfDownloadOk(
  page: Page,
  path: string,
): Promise<{ status: number; contentType: string; byteLength: number }> {
  const response = await page.request.get(path);
  const body = await response.body();
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("application/pdf");
  expect(body.subarray(0, 5).toString("utf8")).toBe("%PDF-");
  return {
    status: response.status(),
    contentType: response.headers()["content-type"] ?? "",
    byteLength: body.byteLength,
  };
}
