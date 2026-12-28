/**
 * Dev only (not shipped): where tdd:evidence's browser specs live and where their Playwright run writes
 * its report, shared by tdd-evidence-lib.ts and tdd-evidence.playwright.config.ts. Kept apart from the
 * lib so the config, which Playwright's loader recompiles, never loads Wit's replay core with it.
 */
import { E2E_DIR } from "../plugins/wit/test/e2e/launch.ts";

/** Where the browser specs live (playwright.config.ts testDir, from launch.ts), repo-relative: changed specs there run in Playwright, not node --test. */
export { E2E_DIR };
/** Where a temporary worktree's Playwright run writes its JSON report (scripts/tdd-evidence.playwright.config.ts). */
export const SPEC_REPORT = "test-results/tdd-evidence.json";
