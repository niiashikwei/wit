// The Map at the playhead's frames (web/src/history/frames.js): wit_evolution_page's map detail, one read a commit for
// the range shown and what its page read (inputs_version, readiness, the commits held). A read answered for another
// range or page state is dropped; a failed read is tried again on the loader's ladder, and asked again at once when
// the playhead or the page moves; the last frame shown stays drawn while the next is read. Fake timers and fetch.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createFrames } from "../web/src/history/frames.js";
import { LOADER } from "../web/src/history/loader.js";

const flush = () => new Promise<void>((r) => setImmediate(r));
const PAGE = { ready: true, inputs_version: "v1", readiness: "complete", horizon: { filled: 40, total: 40 } };

function harness() {
  let t = 0;
  const timers: { at: number; fn: () => void; dead: boolean }[] = [];
  const calls: { args: Record<string, unknown>; ok: (v: unknown) => Promise<void>; fail: () => Promise<void> }[] = [];
  const came: (string | null)[] = [];
  const frames = createFrames({
    fetch: (args: Record<string, unknown>) => new Promise((resolve, reject) => {
      calls.push({ args, ok: async (v) => { resolve(v); await flush(); }, fail: async () => { reject(new Error("HTTP 500")); await flush(); } });
    }),
    schedule: (fn: () => void, ms: number) => { const x = { at: t + ms, fn, dead: false }; timers.push(x); return () => { x.dead = true; }; },
    onFrame: (at: string | null) => came.push(at),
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
  return { frames, calls, came, advance };
}

// @req ARCH-29
test("a frame is read once a commit for the range and its page: the link's ends as given (from only, to only, both), at= the commit (none for B), detail map; nothing before the page is ready", async () => {
  const { frames, calls, came } = harness();
  frames.page({ from: "v1", to: null }, { ...PAGE, ready: false });
  frames.ask("c3");
  assert.equal(calls.length, 0, "the page isn't ready");
  frames.page({ from: "v1", to: null }, PAGE);
  frames.ask("c3");
  frames.ask("c3");
  frames.ask(null);
  assert.deepEqual(calls.map((c) => c.args), [{ from: "v1", at: "c3", detail: "map" }, { from: "v1", detail: "map" }], "once each; B has no at=");
  await calls[0]!.ok({ map: "at c3" });
  assert.deepEqual(frames.get("c3"), { map: "at c3" });
  assert.deepEqual(came, ["c3"]);
  assert.equal(frames.get(null), undefined, "B not answered yet");
  frames.page({ from: null, to: "v2" }, PAGE);
  frames.ask(null);
  assert.deepEqual(calls.at(-1)!.args, { to: "v2", detail: "map" });
  frames.page({ from: "v1", to: "v2" }, PAGE);
  frames.ask("c4");
  assert.deepEqual(calls.at(-1)!.args, { from: "v1", to: "v2", at: "c4", detail: "map" });
});

// @req ARCH-29 ARCH-31
test("what the page read moving (a mute raising inputs_version, the readiness, the commits held) drops the frames and reads the playhead's again; a read answered for the page before is dropped", async () => {
  const { frames, calls, came } = harness();
  const range = { from: "v1", to: "v2" };
  frames.page(range, PAGE);
  frames.ask("c3");
  await calls[0]!.ok({ map: 1 });
  frames.ask("c4");
  frames.page(range, { ...PAGE });
  frames.ask("c3");
  assert.equal(calls.length, 2, "the same page state keeps its frames");
  for (const moved of [{ inputs_version: "v2" }, { readiness: "tier1" }, { horizon: { filled: 41, total: 41 } }]) {
    frames.page(range, { ...PAGE, ...moved });
    assert.equal(frames.get("c3"), undefined, JSON.stringify(moved));
    frames.ask("c3");
  }
  assert.equal(calls.length, 5, "read again under each");
  await calls[1]!.ok({ map: "for the page before" });
  assert.equal(frames.get("c4"), undefined, "dropped");
  assert.deepEqual(came, ["c3"]);
  await calls[4]!.ok({ map: 2 });
  assert.deepEqual(frames.get("c3"), { map: 2 });
});

// @req ARCH-29 ARCH-28
test("a frame read by a tag or short SHA is found again by its commit's SHA (the strip's 12 characters, or 7 or more), as its answer echoes it, and isn't read again under it; a frame with no echo, or a ref under 7 characters, is found only as asked", async () => {
  const { frames, calls, came } = harness();
  const FULL = "17ab".repeat(10);
  frames.page({ from: "v1", to: "v2" }, PAGE);
  frames.ask("v2.11.0");
  await calls[0]!.ok({ range: { at: FULL }, map: "at the tag" });
  for (const ref of ["v2.11.0", FULL.slice(0, 12), FULL.slice(0, 7), FULL]) assert.deepEqual(frames.get(ref), { range: { at: FULL }, map: "at the tag" }, ref);
  assert.equal(frames.get(FULL.slice(0, 6)), undefined, "under 7 characters: not a SHA");
  assert.deepEqual(frames.shown(FULL.slice(0, 12)), { range: { at: FULL }, map: "at the tag" });
  frames.ask(FULL.slice(0, 12));
  assert.equal(calls.length, 1, "held already: not read again");
  frames.ask("c5");
  await calls[1]!.ok({ map: "no echo" });
  assert.deepEqual(frames.get("c5"), { map: "no echo" });
  assert.equal(frames.get("c5c5c5c"), undefined);
  assert.deepEqual(came, ["v2.11.0", "c5"]);
});

// @req ARCH-29
test("another range drops every frame and the one shown, and a read answered for the old range is dropped; leaving History (no page) asks nothing", async () => {
  const { frames, calls, came } = harness();
  frames.page({ from: "v1", to: "v2" }, PAGE);
  frames.ask("c3");
  frames.ask("c4");
  await calls[0]!.ok({ map: 3 });
  assert.deepEqual(frames.shown("c3"), { map: 3 });
  assert.deepEqual(frames.shown("c4"), { map: 3 }, "the last shown while c4 is read");
  assert.deepEqual(frames.shown(null), { map: 3 }, "and while B is");
  frames.page({ from: "v2", to: "v3" }, undefined);
  assert.equal(frames.shown("c4"), undefined);
  frames.ask("c4");
  await calls[1]!.ok({ map: 4 });
  assert.equal(frames.get("c4"), undefined);
  assert.equal(calls.length, 2);
  assert.deepEqual(came, ["c3"]);
});

// @req ARCH-29
test("a failed read is tried again on the loader's ladder (1, 2, 5, 10 then 30 s) until it is read; the playhead moving back to it asks at once; another range stops the retries", async () => {
  const { frames, calls, advance } = harness();
  frames.page({ from: "v1", to: "v2" }, PAGE);
  frames.ask("c3");
  for (const [i, wait] of LOADER.ladder.slice(0, 3).entries()) {
    await calls[i]!.fail();
    await advance(wait - 1);
    assert.equal(calls.length, i + 1, `not before ${wait} ms`);
    await advance(1);
    assert.equal(calls.length, i + 2, `again after ${wait} ms`);
  }
  await calls[3]!.ok({ map: 5 });
  await advance(60_000);
  assert.equal(calls.length, 4, "read: no more tries");
  // A failure, then the playhead comes back before the ladder's wait: asked at once, the scheduled try dropped.
  frames.ask("c5");
  await calls[4]!.fail();
  frames.ask("c5");
  assert.equal(calls.length, 6);
  await calls[5]!.ok({ map: 6 });
  await advance(60_000);
  assert.equal(calls.length, 6);
  // Another range: the old range's retry never runs.
  frames.ask("c6");
  await calls[6]!.fail();
  frames.page({ from: "v9", to: null }, undefined);
  await advance(60_000);
  assert.equal(calls.length, 7);
  // A read that fails once the page has moved is the old page's: no try for it.
  frames.page({ from: "v1", to: "v2" }, PAGE);
  frames.ask("c8");
  frames.page({ from: "v1", to: "v2" }, { ...PAGE, inputs_version: "v3" });
  await calls[7]!.fail();
  await advance(60_000);
  assert.equal(calls.length, 8);
});

// @req ARCH-29 PERF-8
test("a frame comes with each commit once (map.commits, each flag's commit its index there, so the large sim's 881 flags fit the page's 400 KB) and is kept as the panel reads it: each flag with its commit again", async () => {
  const { frames, calls } = harness();
  frames.page({ from: "v1", to: null }, PAGE);
  frames.ask("c3");
  const commit = { pos: 7, sha: "a".repeat(40), subject: "feat: b", attribution: { mark: "none", label: "no AI mark", basis: null } };
  const packed = { range: { at: "c".repeat(40) }, map: { changes: [], extra: [], edges: [], edgesCut: 0, commits: [commit], flags: [{ fid: "f1", commit: 0 }, { fid: "f2", commit: null }], fixed: [{ fid: "x1", commit: 0 }] } };
  await calls[0]!.ok(packed);
  const d = frames.get("c3") as { map: { flags: { commit: unknown }[]; fixed: { commit: unknown }[]; commits?: unknown } };
  assert.deepEqual([d.map.flags.map((f) => f.commit), d.map.fixed[0]!.commit], [[commit, null], commit]);
  assert.equal(d.map.commits, undefined, "the table is gone once read");
  // An answer with no map (History not ready) is kept as it came.
  frames.ask("c4");
  await calls[1]!.ok({ range: null, map: null });
  assert.deepEqual(frames.get("c4"), { range: null, map: null });
});
