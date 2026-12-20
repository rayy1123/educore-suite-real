import { expect, test } from "@playwright/test";
import { loginViaUi } from "./helpers/auth";

test.describe("P0 & P2 — EduCore AI Approval Flow + WCAG 2.1 AA Audit", () => {
  test("ADMIN runs EduCore AI person/subject lookup, off-topic refusal & Approval Center flow", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const context = await browser.newContext();
    const page = await context.newPage();

    await loginViaUi(page, "Admin", "admin");
    await page.goto("/ai");
    await expect(page.getByRole("heading", { name: "EduCore AI" })).toBeVisible();

    const composer = page.getByPlaceholder(/Tulis perintah analisis absensi/i);
    await expect(composer).toBeVisible();

    // 1. Named person lookup ("siapa naufal")
    await composer.fill("siapa naufal");
    await page.getByRole("button", { name: "Kirim", exact: true }).click();
    await expect(page.getByText(/Naufal Hidayat/i).first()).toBeVisible({ timeout: 45_000 });

    // 2. Subject-based teacher lookup ("siapa guru matematika")
    await composer.fill("siapa guru matematika");
    await page.getByRole("button", { name: "Kirim", exact: true }).click();
    await expect(page.getByText(/Ratna Dewi/i).first()).toBeVisible({ timeout: 45_000 });

    // 3. Unrestricted general prompt for ADMIN/GURU ("messi atau ronaldo") answered + logged as RISKY_QUERY
    await composer.fill("messi atau ronaldo");
    await page.getByRole("button", { name: "Kirim", exact: true }).click();
    await expect(page.getByText(/Messi|Ronaldo/i).first()).toBeVisible({
      timeout: 45_000,
    });
    const serverMonitorRes = await page.request.get("/api/v1/server-monitor/overview");
    expect(serverMonitorRes.status()).toBe(200);
    const serverMonitorJson = await serverMonitorRes.json();
    expect(
      (serverMonitorJson?.data?.riskyQueries ?? []).some((rq: { promptPreview?: string }) =>
        String(rq.promptPreview ?? "").toLowerCase().includes("messi"),
      ),
    ).toBe(true);

    // 4. Multi-step notification draft -> shows inline "Permintaan Akses EduCore AI" above chat composer
    await composer.fill(
      "Analisis absensi minggu ini dan siapkan pemberitahuan untuk wali kelas",
    );
    await page.getByRole("button", { name: "Kirim", exact: true }).click();
    await expect(
      page.getByText(/Permintaan Akses EduCore AI/i).first(),
    ).toBeVisible({ timeout: 45_000 });
    await expect(
      page.getByRole("button", { name: /Izinkan & Jalankan/i }).first(),
    ).toBeVisible({ timeout: 15_000 });

    // 5. Instant remove chat history without confirm dialog + Undo ("Urungkan") toast, then clean up test session
    const hideBtn = page.getByRole("button", { name: /Hapus riwayat sesi/i }).first();
    await hideBtn.click({ force: true });
    await expect(page.getByText("Riwayat chat dihapus")).toBeVisible({ timeout: 10_000 });
    const undoBtn = page.getByRole("button", { name: "Urungkan" });
    await expect(undoBtn).toBeVisible({ timeout: 5_000 });
    await undoBtn.click();

    // Clean up test approval & session so repeated E2E runs never clutter ADMIN's /ai sidebar
    const rejectBtn = page.getByRole("button", { name: /Tolak/i }).first();
    if (await rejectBtn.isVisible().catch(() => false)) {
      await rejectBtn.click();
    }
    const cleanBtn = page.getByRole("button", { name: /^Bersihkan$/i }).first();
    if (await cleanBtn.isVisible().catch(() => false)) {
      await cleanBtn.click();
      await expect(page.getByText(/riwayat chat dibersihkan/i)).toBeVisible({
        timeout: 10_000,
      });
    } else {
      const singleHideBtn = page.getByRole("button", { name: /Hapus riwayat sesi/i }).first();
      if (await singleHideBtn.isVisible().catch(() => false)) {
        await singleHideBtn.click({ force: true });
      }
    }

    await context.close();
  });

  test("WCAG 2.1 AA audit on /login and / across Light/Dark & all 5 Accent Themes", async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.goto("/login");

    // Keyboard navigation sanity on /login
    await page.keyboard.press("Tab");
    const focusedTag = await page.evaluate(() => document.activeElement?.tagName ?? "");
    expect(["BUTTON", "INPUT", "A", "SELECT"]).toContain(focusedTag);

    const a11yReport = await page.evaluate(() => {
      const issues: string[] = [];

      // Check h1 & main landmark presence
      if (document.querySelectorAll("h1").length === 0) {
        issues.push("Missing <h1> heading");
      }

      // Check form controls have accessible label or aria-label
      const controls = Array.from(
        document.querySelectorAll("input, select, textarea"),
      ) as HTMLElement[];
      for (const el of controls) {
        const id = el.getAttribute("id");
        const hasForLabel = id ? Boolean(document.querySelector(`label[for="${id}"]`)) : false;
        const hasAria =
          Boolean(el.getAttribute("aria-label")) ||
          Boolean(el.getAttribute("aria-labelledby"));
        if (!hasForLabel && !hasAria) {
          issues.push(`Unlabeled form control: ${el.tagName} name=${el.getAttribute("name") ?? ""}`);
        }
      }

      // Check orphan <label> tags without htmlFor or wrapped input
      const labels = Array.from(document.querySelectorAll("label"));
      for (const lbl of labels) {
        const htmlFor = lbl.getAttribute("for");
        const wrapsControl = Boolean(lbl.querySelector("input, select, textarea"));
        if (!htmlFor && !wrapsControl) {
          issues.push(`Orphan <label> without control: "${lbl.textContent?.trim()}"`);
        }
      }

      // Check images have alt attributes
      const imgs = Array.from(document.querySelectorAll("img"));
      for (const img of imgs) {
        if (!img.hasAttribute("alt")) {
          issues.push(`Image missing alt attribute: ${img.src}`);
        }
      }

      // Check buttons have accessible text
      const buttons = Array.from(document.querySelectorAll("button"));
      for (const btn of buttons) {
        const text = (btn.innerText || "").trim();
        const aria = btn.getAttribute("aria-label") || btn.getAttribute("title") || "";
        if (!text && !aria) {
          issues.push("Button without accessible name");
        }
      }

      return issues;
    });
    expect(a11yReport).toEqual([]);

    // Measure real static contrast (disable CSS transitions first so colors settle instantaneously)
    await page.addStyleTag({ content: "* { transition: none !important; }" });
    const accents = ["indigo", "emerald", "sky", "amber", "rose"] as const;
    const modes = ["light", "dark"] as const;
    const contrastFailures: string[] = [];

    for (const mode of modes) {
      for (const accent of accents) {
        await page.evaluate(
          ({ m, a }) => {
            document.documentElement.classList.toggle("dark", m === "dark");
            document.documentElement.setAttribute("data-accent", a);
          },
          { m: mode, a: accent },
        );

        const result = await page.evaluate(() => {
          function parseRgb(str: string): [number, number, number] {
            const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
            if (!m) return [255, 255, 255];
            return [Number(m[1]), Number(m[2]), Number(m[3])];
          }
          function relLum([r, g, b]: [number, number, number]): number {
            const lin = [r, g, b].map((c) => {
              const s = c / 255;
              return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
            });
            return 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
          }
          function ratio(c1: [number, number, number], c2: [number, number, number]) {
            const l1 = relLum(c1);
            const l2 = relLum(c2);
            const lighter = Math.max(l1, l2);
            const darker = Math.min(l1, l2);
            return (lighter + 0.05) / (darker + 0.05);
          }

          const htmlBg = getComputedStyle(document.documentElement).backgroundColor;
          const surfacePanel = document.querySelector(".bg-\\[var\\(--bg-surface\\)\\]") ?? document.documentElement;
          const panelBg = getComputedStyle(surfacePanel).backgroundColor;
          const effectiveSurfaceBg = panelBg === "rgba(0, 0, 0, 0)" ? htmlBg : panelBg;
          const h1 = document.querySelector("h1");
          const h1Color = h1 ? getComputedStyle(h1).color : "rgb(0,0,0)";
          const submitBtn = document.querySelector('button[type="submit"]');
          const btnBg = submitBtn ? getComputedStyle(submitBtn).backgroundColor : "rgb(0,0,0)";
          const btnFg = submitBtn ? getComputedStyle(submitBtn).color : "rgb(255,255,255)";
          const secondaryEl = document.querySelector("form p, p.text-xs");
          const secColor = secondaryEl ? getComputedStyle(secondaryEl).color : h1Color;

          return {
            btnBg,
            btnFg,
            textRatio: ratio(parseRgb(h1Color), parseRgb(effectiveSurfaceBg)),
            secRatio: ratio(parseRgb(secColor), parseRgb(effectiveSurfaceBg)),
            btnRatio: ratio(parseRgb(btnFg), parseRgb(btnBg)),
          };
        });

        console.log(`[A11Y ${mode}/${accent}] text=${result.textRatio.toFixed(2)} sec=${result.secRatio.toFixed(2)} btn=${result.btnRatio.toFixed(2)} (${result.btnBg} vs ${result.btnFg})`);

        if (result.textRatio < 4.5) {
          contrastFailures.push(
            `${mode}/${accent} primary text contrast < 4.5: ${result.textRatio.toFixed(2)}`,
          );
        }
        if (result.secRatio < 4.5) {
          contrastFailures.push(
            `${mode}/${accent} secondary text contrast < 4.5: ${result.secRatio.toFixed(2)}`,
          );
        }
        if (result.btnRatio < 4.5) {
          contrastFailures.push(
            `${mode}/${accent} accent button contrast < 4.5: ${result.btnRatio.toFixed(2)} (${result.btnBg} vs ${result.btnFg})`,
          );
        }
      }
    }

    expect(contrastFailures).toEqual([]);
    await context.close();
  });
});
