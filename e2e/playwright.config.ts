import { defineConfig } from "@playwright/test";

// Each journey launches the released desktop app as a brand-new user, so journeys are slow
// and run one at a time: the app and its bundled host share one display and one machine.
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
  use: { actionTimeout: 15_000 },
});
