/**
 * How the browser tests start Chrome, in one place: playwright.config.ts, the tdd:evidence Playwright
 * config (scripts/tdd-evidence.playwright.config.ts) and the sim bench (test/sim/bench.ts) all launch
 * with LAUNCH. The installed Chrome is used, nothing is downloaded: CHROME_PATH first, then the usual places.
 * E2E_DIR is where the browser tests are, for the Playwright configs and tdd:evidence alike.
 */
import { existsSync } from "node:fs";

/** The browser tests' folder, relative to the repository. */
export const E2E_DIR = "plugins/wit/test/e2e";

export const CHROME = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].find((p) => p && existsSync(p));
export const NO_CHROME = "no Chrome or Chromium found (set CHROME_PATH to run the browser tests)";

/** Playwright's launch options for every browser test run. */
export const LAUNCH = { executablePath: CHROME, args: ["--no-first-run", "--no-default-browser-check"] };
