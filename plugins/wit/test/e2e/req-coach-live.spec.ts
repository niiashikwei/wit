/**
 * The Coach while it calibrates, and live (COACH-4, COACH-6), in headless Chrome: a project with only
 * a few prompts shows "Calibrating (n/10)" in place of a score; a prompt written to the transcript
 * while the page is open shows up in the list, scored, and moves the count on, without a reload. The
 * page's clock runs on from NOW, so the live stream's reads come due as they do for a person.
 * Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test req-coach-live
 */
import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { INTENT_LABEL as LABELS } from "../../web/src/views.js";
import { answersFor, apiQuiet, openPage, uiTest, type Suite } from "./fixtures.ts";
import { ago, dropDefaultSessions, projectDir, sessionLines, writeSession } from "./req-coach-seed.ts";

const INTENT_LABEL = LABELS as Record<string, string>;
const FIRST = [
  "add a --json flag to src/cli.ts and run npm test",
  "fix the off-by-one in src/range.ts so the last page shows",
  "how is the cache in src/cache.ts invalidated?",
  "rename `loadConfig` to `readConfig` in src/config.ts",
];
const test = uiTest("wit-req-coach-live", {
  extra: (root, tmp) => {
    dropDefaultSessions(root, tmp);
    writeSession(root, tmp, "k1", FIRST.map((prompt, i) => ({ at: ago(60 - i * 5), prompt })));
  },
}, "running");

type Coach = { calibrating: boolean; scored: number; needed: number; sentence: string; prompts: { session: string; at: number; intent: string; score: number | null; excerpt: string }[] };
const coach = (S: Suite) => answersFor(S, [["wit_prompts", { range: "7d" }]])[0] as Coach;

// @req COACH-4 COACH-6
test("with fewer than 10 prompts the Coach says Calibrating (n/10); a new prompt in the transcript shows live, scored, and counts on, with no reload", async ({ S }) => {
  const c = coach(S);
  assert.deepEqual([c.calibrating, c.scored, c.needed], [true, FIRST.length, 10]);
  const watched = await openPage(S, "#coach?details=1");
  const { page, errors } = watched;
  assert.equal(await page.$eval("#sum-coach .headline", (h) => h.textContent), `Calibrating (${FIRST.length}/10): a few more prompts and the Coach has a score.`);
  assert.equal(await page.$eval('#sum-coach [data-metric="coach.promptScore"] .num-val', (v) => v.textContent), `Calibrating ${FIRST.length}/10`);
  assert.equal(await page.$$eval("#v-coach .ptl-row", (r) => r.length), FIRST.length);
  await page.evaluate(() => { (window as unknown as { kept: number }).kept = 1; });
  // The server watches the transcripts while a page listens: wait until a line it is told about comes
  // back as a changed event (an assistant line, which adds no prompt), so the watch is surely up.
  const file = join(projectDir(S.root, S.tmp), "k1.jsonl");
  await page.evaluate(() => { const w = window as unknown as { seen: number }; w.seen = 0; new EventSource("/api/stream").addEventListener("changed", (e) => { if (JSON.parse((e as MessageEvent).data).lines) w.seen++; }); });
  for (let n = 0; !(await page.evaluate(() => (window as unknown as { seen: number }).seen)) && n < 40; n++) {
    appendFileSync(file, `${JSON.stringify({ sessionId: "k1", cwd: S.root, gitBranch: "main", type: "assistant", timestamp: new Date(ago(50)).toISOString(), uuid: `k1-warm-${n}`, message: { model: "claude-sonnet-4-5", role: "assistant", usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: "ok" }] } })}\n`);
    await page.waitForFunction(() => (window as unknown as { seen: number }).seen > 0, undefined, { timeout: 1500 }).catch(() => {});
  }
  // The page read its views again on that event; a change within 3 s of a read waits for the next one
  // (a busy session writes every second), so let the page's clock move past that before the prompt.
  await apiQuiet(watched, 300);
  await page.clock.fastForward(4000);
  // A new prompt, as Claude Code appends it to the session's transcript.
  const text = "rename parseRange to parseSpan in src/parse.ts and run npm test";
  const at = ago(5);
  appendFileSync(file, sessionLines("k1", S.root, [{ at, prompt: text }]).map((l) => l.replace(/k1-([urat])0/g, "k1-live-$1")).join("\n") + "\n");
  const row = `#v-coach .ptl-row[data-session="k1"][data-at="${at}"]`;
  // Well inside the page's 30-second refresh: the stream's changed event brings it.
  await page.waitForSelector(row, { state: "attached", timeout: 15_000 });
  assert.equal(await page.evaluate(() => (window as unknown as { kept?: number }).kept), 1, "no reload");
  assert.equal(await page.$eval("#v-coach .ptl-row", (r) => (r as HTMLElement).dataset.at), String(at), "newest first");
  const after = coach(S);
  const p = after.prompts.find((x) => x.at === at)!;
  assert.ok(p.score != null, "scored as it arrives");
  assert.equal(await page.$eval(`${row} .ptl-t`, (t) => t.textContent), text);
  assert.equal(Number(await page.$eval(`${row} .sdot`, (d) => d.firstChild!.textContent)), p.score);
  assert.match((await page.$eval(`${row} .meta`, (m) => m.textContent))!, new RegExp(`^${INTENT_LABEL[p.intent]} · `));
  await page.waitForFunction((n) => document.querySelector('#sum-coach [data-metric="coach.promptScore"] .num-val')?.textContent === `Calibrating ${n}/10`, FIRST.length + 1, { timeout: 30_000 });
  assert.deepEqual(errors, []);
  await page.close();
});
