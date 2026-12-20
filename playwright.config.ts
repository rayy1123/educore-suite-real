import fs from "node:fs";
import path from "node:path";
import { defineConfig, devices, chromium } from "@playwright/test";

if (!process.env.NO_PROXY) {
  process.env.NO_PROXY = "127.0.0.1,localhost";
}
if (!process.env.no_proxy) {
  process.env.no_proxy = "127.0.0.1,localhost";
}

const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:3100";

function resolveLaunchOptions(): {
  channel?: string;
  executablePath?: string;
} {
  if (process.env.PLAYWRIGHT_EXECUTABLE_PATH) {
    return { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH };
  }
  const bundledPath = chromium.executablePath();
  if (bundledPath && fs.existsSync(bundledPath)) {
    return {};
  }
  if (process.env.LOCALAPPDATA) {
    const cached1248 = path.join(
      process.env.LOCALAPPDATA,
      "ms-playwright",
      "chromium-1248",
      "chrome-win64",
      "chrome.exe",
    );
    if (fs.existsSync(cached1248)) {
      return { executablePath: cached1248 };
    }
  }
  const edgePath =
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
  if (fs.existsSync(edgePath)) {
    return { channel: "msedge" };
  }
  return {};
}

const launchOptions = resolveLaunchOptions();

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: {
    timeout: 12_000,
  },
  reporter: [["list"]],
  use: {
    baseURL,
    trace: "off",
    screenshot: "only-on-failure",
    ...(launchOptions.channel ? { channel: launchOptions.channel } : {}),
    launchOptions: {
      ...(launchOptions.executablePath
        ? { executablePath: launchOptions.executablePath }
        : {}),
      args: ["--proxy-bypass-list=127.0.0.1;localhost;<-loopback>"],
    },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "npx next start -H 127.0.0.1 -p 3100",
        url: "http://127.0.0.1:3100/login",
        reuseExistingServer: false,
        timeout: 120_000,
      },
});
