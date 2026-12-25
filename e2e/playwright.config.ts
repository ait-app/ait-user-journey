import { defineConfig } from "@playwright/test";

// Desktop journeys share a display. Keep the default run serial even though the
// Direct connection journeys can use isolated hosts and browser contexts in parallel.
export default defineConfig({
  testDir: "journeys",
  globalSetup: "./support/release.ts",
  timeout: 5 * 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  retries: 0,
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "../runs/e2e-report" }],
    ["./support/summary-reporter.ts"],
  ],
  outputDir: "../runs/e2e-results",
  use: { actionTimeout: 15_000, launchOptions: { executablePath: process.env.AIT_CHROMIUM } },
});
