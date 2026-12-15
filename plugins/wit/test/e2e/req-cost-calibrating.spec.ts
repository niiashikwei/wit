/**
 * Model fit before it has a score (MODEL-6): a project whose only Claude Code session is the Opus
 * feature session of req-cost-seed.ts (the harness's two Sonnet sessions removed), so fewer than ten
 * prompts are judged and the Coach says it is calibrating instead of showing a score. Skips with a
 * message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test req-cost-calibrating
 */
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { uiTest } from "./fixtures.ts";
import { answers, squash, view } from "./req-cost-helpers.ts";
import { PAY1, projectsDir, richSessions } from "./req-cost-seed.ts";

const test = uiTest("wit-req-calib", {
  extra: (root, tmp) => {
    for (const s of ["s1", "s2"]) rmSync(join(projectsDir(root, tmp), `${s}.jsonl`));
    richSessions(root, tmp, [PAY1]);
  },
});

// @req MODEL-6
test("Until ten prompts are judged, the Coach's model fit says Calibrating (n/10) instead of a score", async ({ S }) => {
  const o = await view(S, "#coach?metric=model.fit");
  const [p] = answers<{ modelFit: { calibrating: boolean; judged: number; needed: number; score: number | null; sentence: string } }>(S, o, "wit_prompts");
  const m = p.modelFit;
  // pay1's status question and feature are judged; its two go-aheads continue the task before them and are not.
  assert.deepEqual([m.calibrating, m.judged, m.needed, m.score], [true, 2, 10, null]);
  assert.equal(m.sentence, `Calibrating (${m.judged}/${m.needed}): a few more prompts and model fit has a score.`);
  const tile = squash(await o.page.locator('#sum-coach button[data-act=why][data-metric="model.fit"]').innerText());
  assert.match(tile, new RegExp(`^Model fit Calibrating ${m.judged}/${m.needed}`));
  assert.deepEqual(o.errors, []);
  await o.page.close();
});
