import { defineConfig } from "@playwright/test";

// Prepared labs may display device codes, invite links or external identities.
// Avoid retaining Web snapshots and detailed action arguments for these runs.
const lab = Boolean(process.env.AIT_JOURNEY_LAB || process.env.AIT_JOURNEY_CENTER);
if (lab) process.env.PLAYWRIGHT_NO_COPY_PROMPT = "1";

// Desktop journeys share a display. Keep the default run serial even though the
// Direct connection journeys can use isolated hosts and browser contexts in parallel.
export default defineConfig({
  testDir: "journeys",
  globalSetup: "./support/release.ts",
  timeout: 5 * 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  retries: 0,
  reporter: lab ? [["./support/summary-reporter.ts"]] : [
    ["list"],
    ["html", { open: "never", outputFolder: "../runs/e2e-report" }],
    ["./support/summary-reporter.ts"],
  ],
  outputDir: "../runs/e2e-results",
  preserveOutput: lab ? "never" : "always",
  // Use xterm's DOM renderer so we can read the visible terminal rows even on GPU-equipped runners.
  use: { actionTimeout: 15_000, launchOptions: { executablePath: process.env.AIT_CHROMIUM, args: ["--disable-webgl"] } },
});
