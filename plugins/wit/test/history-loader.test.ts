// History's loader (web/src/history/loader.js): the frames and the page of the range History shows, read
// apart from live.js, polled on a ladder only while below the target tier, else read again only on History's
// own event when what it reads moved; a new range drops the reads of the old. Fake clock, timers and fetch.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createLoader, createProbe, HX_LOADS, LOADER, hxReached } from "../web/src/history/loader.js";

const flush = () => new Promise<void>((r) => setImmediate(r));

/** A loader over a fake clock, timers and visibility, and a fetch whose answers the test hands out. */
function harness() {
  let t = 0;
  let vis = true;
  const timers: { at: number; fn: () => void; dead: boolean }[] = [];
  const calls: { tool: string; args: Record<string, unknown>; ok: (v: unknown) => Promise<void>; fail: (e: unknown) => Promise<void>; done?: boolean }[] = [];
  const data: [string, unknown][] = [];
  const errors: string[] = [];
  const loader = createLoader({
    fetch: (tool: string, args: Record<string, unknown>) => new Promise((resolve, reject) => {
      const c = { tool, args } as (typeof calls)[number];
      c.ok = async (v) => { c.done = true; resolve(v); await flush(); await flush(); };
      c.fail = async (e) => { c.done = true; reject(e); await flush(); await flush(); };
      calls.push(c);
    }),
    visible: () => vis,
    schedule: (fn: () => void, ms: number) => { const x = { at: t + ms, fn, dead: false }; timers.push(x); return () => { x.dead = true; }; },
    onData: (tool: string, payload: unknown) => data.push([tool, payload]),
    onError: (tool: string) => errors.push(tool),
  });
  const advance = async (ms: number) => {
    const end = t + ms;
    for (;;) {
      const next = timers.filter((x) => !x.dead && x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      t = next.at;
      next.dead = true;
      next.fn();
      await flush();
    }
    t = end;
  };
  const open = () => calls.filter((c) => !c.done);
  const answer = async (frames: unknown, page: unknown = { page: true }) => {
    for (const c of open()) await c.ok(c.tool === "wit_evolution_frames" ? frames : page);
  };
  return { loader, calls, open, data, errors, advance, answer, hide: () => { vis = false; }, show: () => { vis = true; }, at: () => t };
}

const reading = { ready: false, reason: null, readiness: "tier0", inputs_version: "v1", head: { sha: "h", refsHash: "r" }, horizon: { filled: 25, total: 25 }, frames: { pos: [5, 6, 7] } };
const done = { ...reading, ready: true, readiness: "complete" };

// @req UI-27 ARCH-28
test("the loader reads the range's frames and page together, and polls 1, 2, 5, 10 then every 30 s only while History is below the target tier", async () => {
  assert.deepEqual(HX_LOADS, ["wit_evolution_frames", "wit_evolution_page"]);
  assert.deepEqual(LOADER.ladder, [1000, 2000, 5000, 10_000, 30_000]);
  assert.deepEqual([hxReached(reading), hxReached(done), hxReached({ ...reading, reason: "empty_range" }), hxReached(undefined)], [false, true, true, false]);
  const h = harness();
  h.loader.open({ from: "v1", to: "v2" });
  await flush();
  assert.deepEqual(h.open().map((c) => [c.tool, c.args]), [["wit_evolution_frames", { from: "v1", to: "v2" }], ["wit_evolution_page", { from: "v1", to: "v2" }]]);
  const when: number[] = [];
  for (let i = 0; i < 6; i++) {
    await h.answer(reading);
    const before = h.calls.length;
    while (h.calls.length === before) await h.advance(500);
    when.push(h.at());
  }
  assert.deepEqual(when.map((x, i) => x - (i ? when[i - 1]! : 0)), [1000, 2000, 5000, 10_000, 30_000, 30_000]);
  await h.answer(done);
  await h.advance(5 * 60_000);
  assert.equal(h.open().length, 0, "reached: no more polling");
  assert.deepEqual(h.loader.get("wit_evolution_frames"), done);
  assert.deepEqual(h.data.at(-1), ["wit_evolution_page", { page: true }]);
});

// @req UI-27 ARCH-28
test("History's event reads the range again only when inputs_version or the head moved, or the fold passed B while below target; the same range opened again reads nothing", async () => {
  const h = harness();
  h.loader.open({ from: "v1", to: "v2" });
  await flush();
  await h.answer(done);
  const n = h.calls.length;
  h.loader.history({ inputs_version: "v1", head: { sha: "h", refsHash: "r" }, folded_pos: 9 });
  h.loader.open({ to: "v2", from: "v1" });
  await flush();
  assert.equal(h.calls.length, n, "nothing moved");
  h.loader.history({ inputs_version: "v2", head: { sha: "h", refsHash: "r" }, folded_pos: 9 });
  await flush();
  assert.equal(h.calls.length, n + 2, "inputs_version moved");
  await h.answer({ ...done, inputs_version: "v2" });
  h.loader.history({ inputs_version: "v2", head: { sha: "h2", refsHash: "r" }, folded_pos: 9 });
  await flush();
  assert.equal(h.calls.length, n + 4, "HEAD moved");
  await h.answer({ ...done, inputs_version: "v2" });
  h.loader.history({ inputs_version: "v2", head: { sha: "h2", refsHash: "r2" }, folded_pos: 9 });
  await flush();
  assert.equal(h.calls.length, n + 6, "the refs moved");
  await h.answer({ ...reading, inputs_version: "v2" });
  h.loader.history({ inputs_version: "v2", head: { sha: "h2", refsHash: "r2" }, folded_pos: 6 });
  await flush();
  assert.equal(h.calls.length, n + 6, "below target, the fold short of B (7): the ladder reads it");
  h.loader.history({ inputs_version: "v2", head: { sha: "h2", refsHash: "r2" }, folded_pos: 7 });
  await flush();
  assert.equal(h.calls.length, n + 8, "the fold reached B");
  h.loader.history({ inputs_version: "v3", head: null, folded_pos: null });
  await flush();
  assert.equal(h.calls.length, n + 8, "a read in flight is not doubled");
  await h.answer({ ...reading, inputs_version: "v3", frames: null });
  h.loader.history({ inputs_version: "v3", head: { sha: "h2", refsHash: "r2" }, folded_pos: 99 });
  await flush();
  assert.equal(h.calls.length, n + 8, "a range not yet held has no B: the ladder reads it");
});

// @req UI-27 ARCH-28
test("History's first event after the range was read reads it again when the commits History holds moved (a commit landed: the signal's filled is not the answer's), with no event before it to compare the head with", async () => {
  const h = harness();
  h.loader.open({ from: "v1", to: "v2" });
  await flush();
  await h.answer(done);
  const n = h.calls.length;
  h.loader.history({ inputs_version: "v1", head: { sha: "h3", main: "m3", refsHash: "r" }, filled: 26, total: 26, folded_pos: 7 });
  await flush();
  assert.equal(h.calls.length, n + 2, "a commit landed");
  await h.answer({ ...done, horizon: { filled: 26, total: 26 } });
  h.loader.close();
  h.loader.open({ from: "v1", to: "v3" });
  await flush();
  await h.answer({ ...done, horizon: { filled: 26, total: 26 } });
  const m = h.calls.length;
  h.loader.history({ inputs_version: "v1", head: { sha: "h3", main: "m3", refsHash: "r" }, filled: 26, total: 26, folded_pos: 7 });
  await flush();
  assert.equal(h.calls.length, m, "the same commits held: nothing moved");
});

// @req UI-27 ARCH-28
test("a new range drops the old range's reads in flight; closing History stops every read; a failure retries on the ladder; hidden, the ladder waits until the page is shown", async () => {
  const h = harness();
  h.loader.open({ from: "v1", to: "v2" });
  await flush();
  h.loader.open({ from: "v1", to: "v3" });
  await flush();
  await h.answer(done);
  assert.deepEqual(h.data.map(([tool]) => tool), ["wit_evolution_frames", "wit_evolution_page"], "only the new range's answers");
  assert.equal(h.loader.get("wit_evolution_frames"), done);
  h.loader.close();
  assert.equal(h.loader.get("wit_evolution_frames"), undefined);
  h.loader.history({ inputs_version: "v9", head: null, folded_pos: null });
  await flush();
  assert.equal(h.open().length, 0, "closed: History's event reads nothing");
  h.loader.open({ from: "v1", to: "v4" });
  await flush();
  for (const c of h.open()) await c.fail(new Error("down"));
  assert.deepEqual(h.errors, ["wit_evolution_frames", "wit_evolution_page"]);
  h.loader.history({ inputs_version: "v9", head: null, folded_pos: null });
  await flush();
  assert.equal(h.open().length, 0, "after a failure History's event leaves the retry to the ladder");
  await h.advance(1000);
  assert.equal(h.open().length, 2, "retried on the ladder");
  h.hide();
  await h.answer(reading);
  await h.advance(60_000);
  assert.equal(h.open().length, 0, "nothing while hidden");
  h.show();
  h.loader.visibility();
  await flush();
  assert.equal(h.open().length, 2, "shown again: read at once");
  await h.answer(done);
  h.loader.visibility();
  await flush();
  assert.equal(h.open().length, 0, "reached: showing the page again reads nothing");
  h.loader.stop();
  h.loader.open({ from: "a", to: "b" });
  await flush();
  assert.equal(h.open().length, 0, "stopped");
});

// @req UI-32 ARCH-28
test("with no event stream (the desktop app's page), one probe every 30 s asks wit_evolution's version (when the page is shown) and passes on History's signal only when it moved; a failed probe waits for the next", async () => {
  let t = 0;
  let vis = true;
  const timers: { at: number; fn: () => void; dead: boolean }[] = [];
  const answers: (Record<string, unknown> | Error)[] = [];
  const asked: unknown[] = [];
  const sigs: unknown[] = [];
  const probe = createProbe({
    fetch: (args: Record<string, unknown>) => { asked.push(args); const a = answers.shift()!; return a instanceof Error ? Promise.reject(a) : Promise.resolve(a); },
    visible: () => vis,
    schedule: (fn: () => void, ms: number) => { const x = { at: t + ms, fn, dead: false }; timers.push(x); return () => { x.dead = true; }; },
    onSignal: (s: unknown) => sigs.push(s),
  });
  const advance = async (ms: number) => {
    const end = t + ms;
    for (;;) {
      const next = timers.filter((x) => !x.dead && x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      t = next.at;
      next.dead = true;
      next.fn();
      await flush();
      await flush();
    }
    t = end;
  };
  const v = (iv: string, filled: number, head: string) => ({ ready: true, inputs_version: iv, horizon: { filled, total: filled }, head: { sha: head }, folded_pos: filled - 1, range: { from: "a", to: "b" } });
  answers.push(v("v1", 10, "h1"), v("v1", 10, "h1"), v("v1", 11, "h2"), new Error("down"), v("v2", 11, "h2"));
  probe.start();
  await advance(LOADER.probe - 1);
  assert.equal(asked.length, 0, "not before 30 s");
  await advance(1);
  assert.deepEqual(asked, [{ detail: "version" }]);
  assert.deepEqual(sigs, [], "the first probe only notes where History is");
  await advance(LOADER.probe);
  assert.deepEqual(sigs, [], "nothing moved");
  await advance(LOADER.probe);
  assert.deepEqual(sigs, [{ inputs_version: "v1", filled: 11, head: { sha: "h2" }, folded_pos: 10 }], "a commit landed: the event's shape");
  await advance(LOADER.probe);
  assert.equal(sigs.length, 1, "a failed probe passes nothing on");
  vis = false;
  await advance(LOADER.probe);
  assert.equal(asked.length, 4, "a hidden page isn't probed");
  vis = true;
  await advance(LOADER.probe);
  assert.deepEqual(sigs.at(-1), { inputs_version: "v2", filled: 11, head: { sha: "h2" }, folded_pos: 10 });
  probe.stop();
  await advance(LOADER.probe * 3);
  assert.equal(asked.length, 5, "stopped: no more probes");
});
