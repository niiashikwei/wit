/**
 * Wit's browser tests (plugins/wit/test/e2e/*.spec.ts) in the installed Chrome: no browser is
 * downloaded. CHROME_PATH first, then the usual places; with none found every test is skipped with a
 * message. Each worker seeds its own project and runs its own server (fixtures.ts). A test that
 * fails once and then passes is reported as flaky.
 * Run: npm run test:ui (WIT_UI_SHOTS=<dir> also saves screenshots; WIT_E2E_NOW moves the frozen instant).
 */
import { defineConfig } from "@playwright/test";
import { CHROME, E2E_DIR, LAUNCH, NO_CHROME } from "./plugins/wit/test/e2e/launch.ts";
import { isolateGit } from "./plugins/wit/test/helpers/gitIsolation.ts";

// Workers inherit this environment: a run from a git hook or `git bisect run` must not reach the repository GIT_DIR names.
isolateGit();

if (!CHROME) console.log(`# Browser tests skipped: ${NO_CHROME}.`);

export default defineConfig({
  testDir: E2E_DIR,
  testMatch: "*.spec.ts",
  snapshotPathTemplate: "{testDir}/__snapshots__/{testFileName}/{arg}{ext}",
  timeout: 10 * 60_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  forbidOnly: true,
  // One retry: a test that passes only on its retry is still reported as flaky, by name, never hidden.
  retries: 1,
  workers: process.env.WIT_UI_WORKERS ? Number(process.env.WIT_UI_WORKERS) : "50%",
  reporter: [["list"]],
  use: {
    headless: true,
    actionTimeout: 30_000,
    navigationTimeout: 30_000,
    launchOptions: LAUNCH,
  },
});
