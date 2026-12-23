// The browser tests' own tooling, checked in Node (test/e2e/fixtures.ts): the visitor a test's pages
// are opened as, the bookkeeping of the paused-clock helpers, and the rule that a spec never waits on
// page timers after it has paused the page's clock.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { waitsAfterPause } from "./helpers/pausedClock.ts";
import { DESIGN_NOTICE, MERGE_NOTICE, nudgeLine, type Round, settleRounds, stepsWith, visitorScript } from "./e2e/fixtures.ts";

/** Runs a visitor script against a stand-in localStorage holding `held`; returns what it holds after. */
function runVisitor(script: string, held: Record<string, string>) {
  const store = new Map(Object.entries(held));
  const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) };
  new Function("localStorage", script)(localStorage);
  return Object.fromEntries(store);
}

// @req QUAL-11
test("a returning visitor has dismissed the merge notice and a first visitor has not, set once per browser context so the page's own change stands", () => {
  assert.equal(MERGE_NOTICE, "wit-merge-notice");
  const returning = runVisitor(visitorScript("returning"), {});
  assert.equal(returning[MERGE_NOTICE], "1");
  const first = runVisitor(visitorScript("first"), { [MERGE_NOTICE]: "1" });
  assert.equal(first[MERGE_NOTICE], undefined, "a first visit clears a dismissal");
  // The script runs before every document the context loads: after its first run it leaves the key to the page.
  const dismissed = runVisitor(visitorScript("first"), { ...first, [MERGE_NOTICE]: "1" });
  assert.equal(dismissed[MERGE_NOTICE], "1", "a first visitor who dismissed the card keeps it dismissed on reload");
  const cleared = runVisitor(visitorScript("returning"), { ...returning, [MERGE_NOTICE]: "" });
  assert.equal(cleared[MERGE_NOTICE], "", "nor is a returning visitor's key put back once the page changed it");
});

// @req QUAL-11 UX-29
test("a returning visitor has dismissed the removed-design notice too and a first visitor has not, under its own key", () => {
  assert.equal(DESIGN_NOTICE, "wit-design-notice");
  assert.notEqual(DESIGN_NOTICE, MERGE_NOTICE, "its own key");
  assert.equal(runVisitor(visitorScript("returning"), {})[DESIGN_NOTICE], "1");
  const first = runVisitor(visitorScript("first"), { [DESIGN_NOTICE]: "1" });
  assert.equal(first[DESIGN_NOTICE], undefined, "a first visit clears a dismissal");
  assert.equal(runVisitor(visitorScript("first"), { ...first, [DESIGN_NOTICE]: "1" })[DESIGN_NOTICE], "1", "and leaves the page's own dismissal after");
});

/** What Date says in a child process preloaded with the e2e clock, now and 60 ms later, under `mode` (WIT_E2E_CLOCK). */
function clockIn(mode: string | undefined) {
  const code = `const a = Date.now(); const d = new Date().getTime(); const s = Date(); const fixed = new Date(0).getTime();
await new Promise((r) => setTimeout(r, 60));
console.log(JSON.stringify({ a, d, s, fixed, b: Date.now(), e: new Date().getTime() }));`;
  const env: Record<string, string | undefined> = { ...process.env, WIT_E2E_NOW: "2026-06-01T12:00:00Z", WIT_E2E_CLOCK: mode };
  if (mode === undefined) delete env.WIT_E2E_CLOCK;
  const r = spawnSync(process.execPath, ["--no-warnings", "--import", join(import.meta.dirname, "e2e", "clock.ts"), "--input-type=module", "-e", code], { env, encoding: "utf8" });
  return { status: r.status, stderr: r.stderr, out: r.status === 0 ? JSON.parse(r.stdout) : null };
}

// @req DEF-6
test("the e2e server's clock is frozen at WIT_E2E_NOW unless WIT_E2E_CLOCK=running, which starts it there and lets it run on", () => {
  const NOW = Date.parse("2026-06-01T12:00:00Z");
  for (const mode of [undefined, "fixed"]) {
    const { out } = clockIn(mode);
    assert.deepEqual([out.a, out.b, out.d, out.e], [NOW, NOW, NOW, NOW], `frozen (${mode})`);
    assert.equal(out.s, new Date(NOW).toString());
    assert.equal(out.fixed, 0, "a Date with arguments is unchanged");
  }
  const { out } = clockIn("running");
  assert.ok(out.a >= NOW && out.a < NOW + 5_000, "it starts at NOW");
  assert.ok(out.b - out.a >= 50, `and runs on: ${out.b - out.a} ms after a 60 ms wait`);
  assert.ok(out.d >= out.a && out.e >= out.b, "new Date() follows it");
  assert.ok(Date.parse(out.s) >= NOW - 1_000 && Date.parse(out.s) < NOW + 5_000, "and so does Date()");
  assert.equal(out.fixed, 0);
  const bad = clockIn("sideways");
  assert.notEqual(bad.status, 0, "an unknown mode is an error, not a frozen clock");
  assert.match(bad.stderr, /WIT_E2E_CLOCK/);
});

/** A round source that plays `rounds` back in order (the last repeating), on a clock that moves `msEach` per round. */
function played(rounds: Partial<Round>[], msEach = 16) {
  let i = 0;
  let t = 0;
  return {
    round: async (): Promise<Round> => { t += msEach; return { records: 0, inflight: 0, buffering: false, ...rounds[Math.min(i++, rounds.length - 1)] }; },
    now: () => t,
    count: () => i,
  };
}

// @req QUAL-11
test("a paused page is settled after 3 rounds in a row with no mutation, no API read in flight and nothing buffering; any busy round starts the count again", async () => {
  const quiet = {};
  const p = played([quiet, quiet, { records: 2 }, quiet, { inflight: 1 }, quiet, { buffering: true }, quiet, quiet, quiet, { records: 9 }]);
  assert.equal(await settleRounds(p.round, p.now), 10);
  const at = played([quiet]);
  assert.equal(await settleRounds(at.round, at.now), 3, "a page already quiet takes 3 rounds");
});

// @req QUAL-11
test("a paused page that never settles fails after the real-time cap, saying what was still busy", async () => {
  const p = played([{ records: 1, inflight: 2, buffering: true }], 1_000);
  await assert.rejects(settleRounds(p.round, p.now), /not settled after 10000 ms: 1 mutation record, 2 API reads in flight, buffering/);
  assert.equal(p.count(), 10, "it gave up once 10 s had passed");
  const q = played([{ inflight: 1 }], 1_000);
  await assert.rejects(settleRounds(q.round, q.now, 3_000), /not settled after 3000 ms: 0 mutation records, 1 API read in flight$/);
});

// @req QUAL-11
test("stepping n times moves the clock one step, settles, then reads where the page is, and returns what it read at each step", async () => {
  const log: string[] = [];
  let at = 0;
  const seq = await stepsWith(3, {
    advance: async () => { log.push("advance"); at++; },
    settle: async () => { log.push("settle"); },
    at: async () => { log.push("at"); return at === 2 ? null : `c${at}`; },
  });
  assert.deepEqual(seq, ["c1", null, "c3"]);
  assert.deepEqual(log, ["advance", "settle", "at", "advance", "settle", "at", "advance", "settle", "at"]);
  assert.deepEqual(await stepsWith(0, { advance: async () => assert.fail(), settle: async () => assert.fail(), at: async () => assert.fail() }), []);
});

// @req QUAL-11
test("a nudge's transcript line is an assistant reply in the project's session, new each time, so the server reads it as a line", () => {
  const a = JSON.parse(nudgeLine("/w/proj", 1, 1_000));
  const b = JSON.parse(nudgeLine("/w/proj", 2, 2_000));
  assert.equal(a.type, "assistant");
  assert.equal(a.cwd, "/w/proj");
  assert.equal(a.sessionId, "s1");
  assert.equal(a.timestamp, new Date(1_000).toISOString());
  assert.notEqual(a.uuid, b.uuid);
  assert.ok(!nudgeLine("/w/proj", 1, 1_000).includes("\n"), "one line");
});

// @req QUAL-11
test("the paused-clock rule finds settle, ready or stableAria called after pauseAt in the same test, and nothing else", () => {
  const spec = [
    'test("drifts", async ({ S }) => {',
    '  await ready(page, "code");',
    "  await page.clock.pauseAt(at + 1);",
    "  await settle(page);",
    "  if (x) { await stableAria(page.locator(\"#main\")); }",
    "  await ready(page, `code`);",
    "});",
    "test(`fine ${n} (paused)`, async ({ S }) => {",
    "  await settle(page);",
    "  await page.clock.pauseAt(at + 1);",
    "  // then settle(page) would hang, and \"ready(\" is only words here",
    "  await settlePaused(page, w);",
    "  const s = `${f({ a: 1 })} settle(`;",
    "});",
    "test.only('again', async () => { await page.clock.pauseAt(1); await stableAria(x); });",
    "test('not paused', async () => { await ready(page, 'x'); });",
  ].join("\n");
  assert.deepEqual(waitsAfterPause(spec), [
    "line 4: settle( after pauseAt( on line 3",
    "line 5: stableAria( after pauseAt( on line 3",
    "line 6: ready( after pauseAt( on line 3",
    "line 15: stableAria( after pauseAt( on line 15",
  ]);
  assert.deepEqual(waitsAfterPause('test("clean", async () => { await settle(page); });'), []);
});

// @req QUAL-11
test("no browser test waits on page timers after pausing the page's clock", () => {
  const dir = join(import.meta.dirname, "e2e");
  const specs = readdirSync(dir).filter((f) => f.endsWith(".spec.ts"));
  assert.ok(specs.length > 40);
  for (const f of specs) assert.deepEqual(waitsAfterPause(readFileSync(join(dir, f), "utf8")), [], f);
});
