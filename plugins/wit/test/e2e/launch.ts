/**
 * How the browser tests start Chrome, in one place: playwright.config.ts and the tdd:evidence Playwright
 * config (scripts/tdd-evidence.playwright.config.ts) launch with LAUNCH, and the sim bench (test/sim/bench.ts)
 * with GPU_LAUNCH, the same options on the machine's own GPU. The installed Chrome is used, nothing is downloaded: CHROME_PATH first, then the usual places.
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

/**
 * Chrome's software GPU, so every headless run has WebGL2 (the 3D city, ARCH-40) whatever the machine's GPU,
 * and draws the same way everywhere.
 */
export const SWIFTSHADER = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];

/**
 * Playwright's launch options on the machine's own GPU, for the sim bench's page timings (PERF-8): users have a
 * GPU, and under SwiftShader the CPU draws every frame (History's xl step read 3,420 ms, 46-65 ms on the GPU).
 */
export const GPU_LAUNCH = { executablePath: CHROME, args: ["--no-first-run", "--no-default-browser-check"] };

/** Playwright's launch options for every browser test run. */
export const LAUNCH = { ...GPU_LAUNCH, args: [...GPU_LAUNCH.args, ...SWIFTSHADER] };
