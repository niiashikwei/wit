/**
 * Savings (SAVE-3), in headless Chrome on a frozen store that opts in to GitHub data with a stand-in
 * `gh` on the server's PATH (it answers `gh run list` with 24 successful CI runs, 300 s a run before
 * a change a week ago and 200 s after; everything else is empty), two experiments in .claude/wit.json
 * (the adopted CI change and one with no runs) and the token optimizer's 30-day savings. The
 * Improvements view shows developer hours saved, counting only the adopted experiment, beside the
 * tokens saved. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test req-cost-savings
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { DEFINITIONS } from "../../src/core/definitions.ts";
import { fmtNum } from "../../web/src/format.js";
import { keyNumbers } from "../../web/src/nav.js";
import { DAY } from "../sim/time.ts";
import { NOW, uiTest } from "./fixtures.ts";
import { answers, barsOf, squash, view } from "./req-cost-helpers.ts";

const CHANGE = NOW - 7 * DAY;
const PATH = process.env.PATH;
const TOKENS_SAVED = 12_345;
/** 12 runs in the week before the change at about 300 s, 12 after at about 200 s. */
const RUNS = Array.from({ length: 24 }, (_, i) => {
  const after = i >= 12;
  const at = after ? CHANGE + (i - 12 + 0.5) * (7 * DAY) / 12 : CHANGE - (12 - i - 0.5) * (7 * DAY) / 12;
  const secs = (after ? 200 : 300) + (i % 3);
  return { databaseId: 1000 + i, workflowName: "ci", createdAt: new Date(at).toISOString(), updatedAt: new Date(at + secs * 1000).toISOString(), conclusion: "success", status: "completed", headSha: `sha${i}`, headBranch: "main", event: "push", attempt: 1 };
});

const test = uiTest("wit-req-savings", {
  extra: (root, tmp) => {
    writeFileSync(join(root, ".claude", "wit.json"), JSON.stringify({ gh: true, experiments: [{ name: "cache deps", at: new Date(CHANGE).toISOString(), workflow: "ci" }, { name: "faster lint", at: new Date(CHANGE).toISOString(), workflow: "lint" }] }));
    const bin = join(tmp, "bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "runs.json"), JSON.stringify(RUNS));
    writeFileSync(join(bin, "gh"), `#!/bin/sh\nif [ "$1 $2" = "run list" ]; then cat "${join(bin, "runs.json")}"; else echo "[]"; fi\n`);
    chmodSync(join(bin, "gh"), 0o755);
    // The server is started with the worker's environment just after this: only it gets the stand-in.
    process.env.PATH = `${bin}:${PATH}`;
    mkdirSync(join(tmp, "data"), { recursive: true });
    writeFileSync(join(tmp, "data", "tuning.json"), JSON.stringify({ savings: { last_30d: TOKENS_SAVED, last_session: 0 } }));
  },
});
// Once the server is running, the worker's own PATH goes back to what it was.
test.beforeAll(async ({ served }) => {
  assert.ok(served);
  process.env.PATH = PATH;
});

type Improvements = { experiments: { name: string; verdict: { kind: string; before: number; after: number }; runsPerWeek: number }[]; savings: { tokens: { last_30d: number } | null; developerHours: { perWeek: number; allTime: number } } };

// @req SAVE-3
test("Developer hours saved count only the adopted CI experiment (seconds saved a run × runs a week since the change), shown beside the tokens saved", async ({ S }) => {
  const o = await view(S, "#improvements?metric=savings.developerHours&pic=trials&details=1");
  const [imp] = answers<Improvements>(S, o, "wit_improvements");
  const [adopted, none] = imp.experiments;
  assert.deepEqual([adopted!.name, adopted!.verdict.kind, none!.name, none!.verdict.kind], ["cache deps", "adopt", "faster lint", "inconclusive"]);
  // 12 runs in the week since the change, each about 100 s faster: per week and in all (one week so far).
  assert.equal(adopted!.runsPerWeek, 12);
  const perWeek = Math.round(((adopted!.verdict.before - adopted!.verdict.after) * adopted!.runsPerWeek / 3600) * 10) / 10;
  assert.deepEqual(imp.savings.developerHours, { perWeek, allTime: perWeek });
  assert.ok(perWeek > 0);
  // The key number, and its Why?: the tokens saved beside the developer hours.
  const tile = squash(await o.page.locator('#sum-improvements button[data-act=why][data-metric="savings.developerHours"]').innerText());
  const shown = (keyNumbers("improvements", { wit_improvements: imp }, DEFINITIONS, "trials") as { id: string; display: string }[]).find((n) => n.id === "savings.developerHours")!.display;
  assert.equal(shown, `${perWeek.toFixed(2)} h`);
  assert.ok(tile.startsWith(`Developer hours saved ${shown}`), tile);
  await expect(o.page.locator("#why-panel")).toBeVisible();
  assert.deepEqual(await barsOf(o.page.locator("#why-panel")), [["Tokens saved, 30 days", fmtNum(TOKENS_SAVED)], ["Developer hours, all time", fmtNum(perWeek)]]);
  assert.equal(imp.savings.tokens!.last_30d, TOKENS_SAVED);
  assert.deepEqual(o.errors, []);
  await o.page.close();
});
