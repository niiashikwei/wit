/**
 * Dev only (not shipped): the Playwright config tdd:evidence (scripts/tdd-evidence-lib.ts) runs a changed
 * browser spec's tests with, in one temporary worktree named by WIT_TDD_WORKTREE. WIT_TDD_SIDE says which
 * side: "parent" (the parent's code with the commit's tests laid over it) or "commit".
 *
 * It is the root playwright.config.ts (same launch options, timeouts and snapshots) with: the worktree's
 * e2e folder; an outputDir inside the worktree, since Playwright empties it on every run; no retries, so
 * a failure is red the first time; one worker; a JSON report (each test's file and line) beside it. Against
 * the parent an expect gives up after 2 s, so a red test ends fast; at the commit it keeps the usual 20 s.
 */
import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import { join } from "node:path";
import root from "../playwright.config.ts";
import { E2E_DIR, SPEC_REPORT } from "./tdd-evidence-paths.ts";

export const tddConfig = (worktree: string, side: "parent" | "commit"): PlaywrightTestConfig => ({
  ...root,
  testDir: join(worktree, E2E_DIR),
  outputDir: join(worktree, "test-results", "tdd-evidence"),
  retries: 0,
  workers: 1,
  reporter: [["json", { outputFile: join(worktree, SPEC_REPORT) }]],
  expect: side === "parent" ? { ...root.expect, timeout: 2_000 } : root.expect,
});

const worktree = process.env.WIT_TDD_WORKTREE;
if (!worktree) throw new Error("WIT_TDD_WORKTREE is not set: this config is run by npm run tdd:evidence");
export default defineConfig(tddConfig(worktree, process.env.WIT_TDD_SIDE === "parent" ? "parent" : "commit"));
