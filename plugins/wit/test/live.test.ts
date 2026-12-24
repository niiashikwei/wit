// The dashboard's live data manager (web/src/live.js): every view's answers prefetched once and kept
// fresh in the background, read from memory when a tab is clicked. Fake clock, timers and fetch only.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createLive, LIVE, liveKey, prefetchOrder } from "../web/src/live.js";

const VIEWS = ["a", "b", "c", "d", "e"];
/** One tool per view (a has two), and one tool every view needs first. */
const ENTRIES = [
  { tool: "t1", args: { range: "7d" }, views: ["a"] },
  { tool: "t2", args: {}, views: ["a"] },
  { tool: "t3", args: {}, views: ["b"] },
  { tool: "t4", args: {}, views: ["c"] },
  { tool: "t5", args: {}, views: ["d"] },
  { tool: "t6", args: {}, views: ["e"] },
];

const flush = () => new Promise<void>((r) => setImmediate(r));

type Call = { tool: string; args: Record<string, unknown>; ok: (v: unknown) => Promise<void>; fail: (e: unknown) => Promise<void> };

/** A manager over a fake clock, fake timers and a fetch whose answers the test hands out. */
function harness(over: Record<string, unknown> = {}) {
  let t = 1_000_000;
  let vis = true;
  let scheduled = 0;
  const timers: { at: number; fn: () => void; dead: boolean }[] = [];
  const schedule = (fn: () => void, ms: number) => {
    scheduled++;
    const x = { at: t + ms, fn, dead: false };
    timers.push(x);
    return () => { x.dead = true; };
  };
  const calls: Call[] = [];
  const open = () => calls.filter((c) => !(c as Call & { done?: boolean }).done);
  const fetch = (tool: string, args: Record<string, unknown>) =>
    new Promise((resolve, reject) => {
      const c = { tool, args } as Call & { done?: boolean };
      c.ok = async (v) => { c.done = true; resolve(v); await flush(); };
      c.fail = async (e) => { c.done = true; reject(e); await flush(); };
      calls.push(c);
    });
  const data: { tool: string; payload: unknown; at: number }[] = [];
  const errors: { tool: string; error: unknown }[] = [];
  const live = createLive({
    fetch, now: () => t, visible: () => vis, schedule, views: VIEWS,
    onData: (tool: string, _args: unknown, payload: unknown, at: number) => data.push({ tool, payload, at }),
    onError: (tool: string, _args: unknown, error: unknown) => errors.push({ tool, error }),
    ...over,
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
    await flush();
  };
  /** Answers every open call for `tool` (or every open call). */
  const answer = async (tool?: string, payload: unknown = { ok: true }) => {
    for (const c of open().filter((c) => !tool || c.tool === tool)) await c.ok(payload ?? { from: c.tool });
  };
  return {
    live, calls, open, data, errors, advance, answer,
    tools: () => calls.map((c) => c.tool),
    openTools: () => open().map((c) => c.tool),
    hide: () => { vis = false; },
    show: () => { vis = true; },
    scheduled: () => scheduled,
  };
}

// @req UI-26
test("a key names a tool and its input whatever the order of the input's keys", () => {
  assert.equal(liveKey("wit_tasks", { range: "7d", sort: "tokens" }), liveKey("wit_tasks", { sort: "tokens", range: "7d" }));
  assert.notEqual(liveKey("wit_tasks", { range: "7d" }), liveKey("wit_tasks", { range: "30d" }));
  assert.equal(liveKey("wit_status"), liveKey("wit_status", {}));
});

// @req UI-26
test("prefetch order: what every view needs, then the current view's tools, then its neighbours in tab order, then the rest", () => {
  const all = [...ENTRIES, { tool: "defs", args: {}, views: ["e"], always: true }, { tool: "lost", args: {}, views: ["nowhere"] }, { tool: "none", args: {}, views: [] }];
  assert.deepEqual(prefetchOrder(all, VIEWS, "c").map((e) => e.tool), ["defs", "t4", "t3", "t5", "t1", "t2", "t6", "lost", "none"]);
  assert.deepEqual(prefetchOrder(all, VIEWS, "a").map((e) => e.tool), ["defs", "t1", "t2", "t3", "t4", "t5", "t6", "lost", "none"]);
  // A tool two views read ranks by the nearer one; with no current view, registration order.
  assert.deepEqual(prefetchOrder([{ tool: "x", args: {}, views: ["a"] }, { tool: "y", args: {}, views: ["e", "b"] }], VIEWS, "c").map((e) => e.tool), ["y", "x"]);
  assert.deepEqual(prefetchOrder(ENTRIES, VIEWS, null).map((e) => e.tool), ENTRIES.map((e) => e.tool));
});

// @req UI-26 PERF-6
test("the current view's tools go first; the rest wait for its first answers, then go two at a time in priority order", async () => {
  const h = harness();
  h.live.set(ENTRIES);
  h.live.focus("c");
  await flush();
  assert.deepEqual(h.calls, [], "nothing before start");
  h.live.start();
  await flush();
  assert.deepEqual(h.openTools(), ["t4"], "the background waits for the current view's first answers");
  await h.answer("t4");
  assert.deepEqual(h.openTools(), ["t3", "t5"], "then the neighbours, two at a time");
  await h.answer("t3");
  assert.deepEqual(h.openTools(), ["t5", "t1"]);
  await h.answer();
  await h.answer();
  await h.answer();
  assert.deepEqual(h.tools(), ["t4", "t3", "t5", "t1", "t2", "t6"], "each tool once, in priority order");
  assert.deepEqual(h.data.map((d) => d.tool), ["t4", "t3", "t5", "t1", "t2", "t6"]);
  const got = h.live.get("t1", { range: "7d" });
  assert.deepEqual(got, { payload: { ok: true }, at: h.data[3]!.at, error: null });
  assert.equal(h.live.get("t1", { range: "30d" }), undefined);
  h.live.start();
  await flush();
  assert.equal(h.calls.length, 6, "starting twice changes nothing");
});

// @req UI-26 PERF-6
test("a slow background tool never holds up the current view: its tools have their own lane", async () => {
  const many = [{ tool: "c1", args: {}, views: ["c"] }, { tool: "c2", args: {}, views: ["c"] }, { tool: "c3", args: {}, views: ["c"] }, { tool: "c4", args: {}, views: ["c"] }, ...ENTRIES];
  const h = harness();
  h.live.set(many);
  h.live.focus("c");
  h.live.start();
  await flush();
  assert.deepEqual(h.openTools(), ["c1", "c2", "c3"], `at most ${LIVE.foreground} at once for the current view`);
  await h.answer("c1");
  assert.deepEqual(h.openTools(), ["c2", "c3", "c4"]);
  await h.answer("c2"); await h.answer("c3"); await h.answer("c4"); await h.answer("t4");
  assert.deepEqual(h.openTools(), ["t3", "t5"], "two slow background reads in flight");
  // The person opens view a: its tools start at once, beside the two slow ones.
  h.live.focus("a");
  await flush();
  assert.deepEqual(h.openTools(), ["t3", "t5", "t1", "t2"]);
});

// @req UI-26
test("one read per tool and input: duplicates, repeated refreshes and a tab clicked again share the read in flight", async () => {
  const h = harness();
  h.live.set([...ENTRIES, { tool: "t4", args: {}, views: ["b"] }, { tool: "t4", args: {}, views: ["c"] }]);
  h.live.focus("c");
  h.live.start();
  await flush();
  h.live.refresh("t4", {});
  h.live.refresh("t4", {});
  h.live.focus("c");
  await flush();
  assert.deepEqual(h.tools(), ["t4"]);
  await h.answer("t4");
  // A forced refresh while it was in flight reads once more after it (the answer may predate the change).
  assert.deepEqual(h.openTools().filter((t) => t === "t4"), ["t4"]);
  await h.answer("t4");
  assert.equal(h.tools().filter((t) => t === "t4").length, 2);
  // Clicking the tab again soon after does not read again; a refresh of an unknown tool does nothing.
  h.live.focus("c");
  h.live.refresh("nope", {});
  await flush();
  assert.equal(h.tools().filter((t) => t === "t4").length, 2);
});

// @req UI-26
test("a failure is retried with growing waits, keeps the last good answer, and never blocks the others", async () => {
  const h = harness();
  h.live.set(ENTRIES);
  h.live.focus("c");
  h.live.start();
  await flush();
  await h.answer("t4", { n: 1 });
  await h.advance(LIVE.staleAfter + LIVE.tick);
  assert.deepEqual(h.openTools().includes("t4"), true, "read again once old");
  await h.open().find((c) => c.tool === "t4")!.fail({ code: "tool_error", message: "boom" });
  assert.deepEqual(h.errors.map((e) => e.tool), ["t4"]);
  assert.deepEqual(h.live.get("t4", {}), { payload: { n: 1 }, at: h.data[0]!.at, error: { code: "tool_error", message: "boom" } }, "the last good answer stays, marked");
  const before = h.tools().filter((t) => t === "t4").length;
  await h.advance(LIVE.retry[0]! - 1);
  assert.equal(h.tools().filter((t) => t === "t4").length, before, "not before its wait");
  await h.advance(1);
  assert.equal(h.tools().filter((t) => t === "t4").length, before + 1, "retried after 1 s");
  await h.open().find((c) => c.tool === "t4")!.fail(new Error("again"));
  await h.advance(LIVE.retry[1]! - 1);
  assert.equal(h.tools().filter((t) => t === "t4").length, before + 1);
  await h.advance(1);
  assert.equal(h.tools().filter((t) => t === "t4").length, before + 2, "then after 2 s");
  // Others carried on meanwhile.
  while (h.open().length) await h.answer();
  for (const t of ["t1", "t2", "t3", "t5", "t6"]) assert.ok(h.live.get(t, t === "t1" ? { range: "7d" } : {})?.payload, t);
  assert.equal(h.live.get("t4", {})!.error, null, "a good answer clears the mark");
  // A tool that never answers well: waits stop growing at the last step.
  const g = harness({ onError: undefined });
  g.live.set([{ tool: "bad", args: {}, views: ["c"] }, { tool: "good", args: {}, views: ["d"] }]);
  g.live.focus("c");
  g.live.start();
  await flush();
  for (let i = 0; i < LIVE.retry.length + 2; i++) {
    await g.open().find((c) => c.tool === "bad")!.fail(new Error("no"));
    await g.answer("good");
    await g.advance(LIVE.retry.at(-1)!);
  }
  assert.equal(g.live.get("bad", {})!.at, null, "never had a good answer");
  assert.ok(g.live.get("good", {})!.payload, "the failing current-view tool did not hold the background back");
});

// @req UI-27
test("a changed signal refreshes every view's answers once (debounced); the current view's just read are read once they reach the minimum age, never dropped", async () => {
  const h = harness();
  h.live.set(ENTRIES);
  h.live.focus("c");
  h.live.start();
  await flush();
  for (let i = 0; i < 4; i++) await h.answer();
  assert.equal(h.calls.length, 6);
  // Within the minimum age nothing is read at once, but the current view's answer is read when it reaches it (the change is not lost); the others wait.
  h.live.changed();
  await h.advance(LIVE.debounce);
  assert.equal(h.calls.length, 6);
  await h.advance(LIVE.minAge - LIVE.debounce - 1);
  assert.equal(h.calls.length, 6, "not before the minimum age");
  await h.advance(1);
  assert.deepEqual(h.tools().slice(6), ["t4"]);
  await h.answer();
  // Past the current view's minimum age, only its tools; past the background's, all of them; a burst counts once.
  await h.advance(LIVE.minAge);
  h.live.changed(); h.live.changed(); h.live.changed();
  await h.advance(LIVE.debounce - 1);
  assert.equal(h.calls.length, 7, "debounced");
  await h.advance(1);
  assert.deepEqual(h.tools().slice(7), ["t4"]);
  await h.answer();
  await h.advance(LIVE.backgroundMinAge);
  h.live.changed();
  await h.advance(LIVE.debounce);
  await h.answer(); await h.answer(); await h.answer(); await h.answer();
  assert.deepEqual(h.tools().slice(8).sort(), ["t1", "t2", "t3", "t4", "t5", "t6"]);
  // A change while the current view's read is in flight reads it again after; a background one waits for the next.
  await h.advance(LIVE.backgroundMinAge);
  h.live.refresh();
  await flush();
  const n = h.calls.length;
  h.live.changed();
  await h.advance(LIVE.debounce);
  while (h.open().length) await h.answer();
  const more = h.tools().slice(n);
  assert.deepEqual([more.filter((t) => t === "t4").length, more.filter((t) => t === "t3" || t === "t5").length], [1, 0], "the current view's tool once more, the background ones in flight not");
});

// @req UI-27
test("at least every 30 s each answer is read again, while the page is visible", async () => {
  const h = harness();
  h.live.set(ENTRIES);
  h.live.focus("a");
  h.live.start();
  await flush();
  for (let i = 0; i < 4; i++) await h.answer();
  assert.equal(h.calls.length, 6);
  await h.advance(LIVE.staleAfter - 1);
  assert.equal(h.calls.length, 6, "not before it is old");
  await h.advance(LIVE.every - LIVE.staleAfter + 1);
  assert.ok(h.calls.length > 6);
  while (h.open().length) await h.answer();
  assert.equal(h.calls.length, 12, "every one once more within 30 s");
});

// @req UI-27
test("hidden, nothing is read; shown again, answers older than 25 s are read and newer ones are not", async () => {
  const h = harness();
  h.live.set(ENTRIES);
  h.live.focus("c");
  h.live.start();
  await flush();
  await h.answer("t4");
  h.hide();
  await h.answer(); // the two in flight finish
  h.live.changed();
  h.live.refresh();
  await h.advance(5 * LIVE.every);
  assert.deepEqual(h.openTools(), [], "nothing new while hidden");
  const n = h.calls.length;
  h.live.visibility();
  await flush();
  assert.equal(h.calls.length, n, "still hidden");
  h.show();
  h.live.set([...ENTRIES, { tool: "fresh", args: {}, views: ["c"] }]);
  await h.answer("fresh");
  h.hide();
  await h.advance(LIVE.staleAfter - 1000);
  h.show();
  h.live.visibility();
  await flush();
  while (h.open().length) await h.answer();
  assert.equal(h.tools().filter((t) => t === "fresh").length, 1, "an answer read 24 s ago is not read again");
  const after = h.tools().slice(n);
  assert.deepEqual([...new Set(after.filter((t) => t !== "fresh"))].sort(), ["t1", "t2", "t3", "t4", "t5", "t6"]);
});

// @req UI-26
test("a scope change drops every answer, ignores reads still in flight, and prefetches the new scope in the same order", async () => {
  const h = harness();
  h.live.set(ENTRIES);
  h.live.focus("c");
  h.live.start();
  await flush();
  await h.answer("t4");
  const stale = h.open();
  const next = ENTRIES.map((e) => (e.tool === "t1" ? { ...e, args: { range: "30d" } } : e));
  h.live.invalidate(next);
  await flush();
  assert.equal(h.live.get("t4", {}), undefined, "nothing kept from the old scope");
  await stale[0]!.ok({ old: true });
  await stale[1]!.fail(new Error("old"));
  assert.ok(!h.data.some((d) => (d.payload as { old?: boolean }).old), "late answers from the old scope are ignored");
  assert.deepEqual(h.errors, [], "and so are late failures");
  assert.deepEqual(h.openTools()[0], "t4");
  while (h.open().length) await h.answer();
  assert.deepEqual(h.tools().slice(3), ["t4", "t3", "t5", "t1", "t2", "t6"]);
  assert.deepEqual(h.calls.at(-3)!.args, { range: "30d" });
  // A narrower change (one tool's input) keeps the rest and reads only the new one; a dropped entry's late answer is ignored.
  h.live.set(next.map((e) => (e.tool === "t2" ? { ...e, args: { path: "x" } } : e)));
  await flush();
  const t2 = h.open().find((c) => c.tool === "t2")!;
  h.live.set(next);
  await t2.ok({ dropped: true });
  assert.ok(!h.data.some((d) => (d.payload as { dropped?: boolean }).dropped));
  assert.ok(h.live.get("t4", {})?.payload, "the others kept their answers");
});

// @req UI-28
test("a snapshot reads each answer once from the page and never again: no timers, no refresh, no retry", async () => {
  const h = harness({ static: true });
  h.live.set(ENTRIES);
  h.live.focus("c");
  h.live.start();
  await flush();
  await h.answer("t4");
  await h.open()[0]!.fail(new Error("Not in this snapshot."));
  while (h.open().length) await h.answer();
  assert.equal(h.calls.length, 6);
  h.live.changed();
  h.live.refresh();
  h.live.focus("a");
  h.live.visibility();
  await h.advance(10 * LIVE.every);
  assert.equal(h.calls.length, 6, "nothing read again");
  assert.equal(h.scheduled(), 0, "no timer at all");
  h.live.stop();
});

// @req UI-27
test("stop cancels the timers and the reads that would follow", async () => {
  const h = harness();
  h.live.set(ENTRIES);
  h.live.focus("c");
  h.live.start();
  await flush();
  await h.open()[0]!.fail(new Error("x"));
  h.live.changed();
  h.live.stop();
  await h.advance(5 * LIVE.every);
  while (h.open().length) await h.answer();
  assert.equal(h.calls.length, 3, "only what was already in flight");
  h.live.refresh();
  await flush();
  assert.equal(h.calls.length, 3);
});

// @req UI-26 UI-27
test("a lazy entry (History's teaser) is read last, after every other answer, and one lazy entry at a time; until its `until` holds the tick and a changed signal read it again, after that neither they nor showing the page do, and History's own event re-arms it", async () => {
  const until = (p: { ready?: boolean } | undefined) => !!p?.ready;
  const h = harness();
  h.live.set([...ENTRIES, { tool: "teaser", args: { detail: "teaser" }, views: ["a"], lazy: true, until, on: "history" }, { tool: "lazy2", args: {}, views: ["b"], lazy: true, until, on: "history" }]);
  h.live.focus("a");
  h.live.start();
  await flush();
  assert.deepEqual(h.openTools(), ["t1", "t2"]);
  await h.answer("t1");
  await h.answer("t2");
  assert.ok(!h.openTools().includes("teaser"), "not while another answer is still to read");
  const eager = (t: string) => /^t\d$/.test(t);
  while (h.openTools().some(eager)) await h.answer(h.openTools().find(eager));
  assert.deepEqual(h.openTools(), ["teaser"], "then the lazy ones, one at a time");
  await h.answer("teaser", { ready: false });
  assert.deepEqual(h.openTools(), ["lazy2"]);
  await h.answer("lazy2", { ready: true });
  const reads = (t: string) => h.tools().filter((x) => x === t).length;
  await h.advance(LIVE.every);
  while (h.open().length) await h.answer(undefined, { ready: false });
  assert.equal(reads("teaser"), 2, "not reached: the tick reads it again");
  h.live.changed();
  await h.advance(LIVE.debounce + LIVE.minAge);
  while (h.open().length) await h.answer(undefined, { ready: true });
  assert.equal(reads("teaser"), 3, "and a changed signal");
  assert.equal(reads("lazy2"), 1, "reached: neither reads it");
  const n = reads("teaser");
  await h.advance(3 * LIVE.every);
  h.live.changed();
  await h.advance(LIVE.debounce);
  h.hide();
  h.show();
  h.live.visibility();
  h.live.focus("a");
  await flush();
  while (h.open().length) await h.answer(undefined, { ready: true });
  assert.equal(reads("teaser"), n, "reached: the tick, a changed signal, the page shown again and a click on its tab leave it");
  h.live.history();
  await flush();
  assert.deepEqual(h.openTools(), ["teaser"], "History's event re-arms one lazy entry at a time");
  await h.answer("teaser", { ready: true });
  assert.deepEqual(h.openTools(), ["lazy2"]);
  await h.answer("lazy2", { ready: true });
  assert.equal(reads("teaser"), n + 1);
});

// @req UI-27
test("History's event reads again only the entries that say they follow it (on: \"history\"): another lazy entry, or an eager one, is left to its own signals", async () => {
  const until = (p: { ready?: boolean } | undefined) => !!p?.ready;
  const h = harness();
  h.live.set([{ tool: "t1", args: {}, views: ["a"] }, { tool: "teaser", args: {}, views: ["a"], lazy: true, until, on: "history" }, { tool: "other", args: {}, views: ["a"], lazy: true, until }]);
  h.live.focus("a");
  h.live.start();
  await flush();
  while (h.open().length) await h.answer(undefined, { ready: true });
  const reads = (t: string) => h.tools().filter((x) => x === t).length;
  assert.deepEqual([reads("t1"), reads("teaser"), reads("other")], [1, 1, 1]);
  h.live.history();
  await flush();
  while (h.open().length) await h.answer(undefined, { ready: true });
  assert.deepEqual([reads("t1"), reads("teaser"), reads("other")], [1, 2, 1], "only the teaser follows History's event");
  h.live.set([{ tool: "t1", args: {}, views: ["a"] }, { tool: "teaser", args: {}, views: ["a"], lazy: true, until }, { tool: "other", args: {}, views: ["a"], lazy: true, until, on: "history" }]);
  h.live.history();
  await flush();
  while (h.open().length) await h.answer(undefined, { ready: true });
  assert.deepEqual([reads("t1"), reads("teaser"), reads("other")], [1, 2, 2], "a kept entry takes the list's new on");
});

// @req UI-27
test("History's event while the teaser is being read reads it once more after; a snapshot's never does", async () => {
  const until = (p: { ready?: boolean } | undefined) => !!p?.ready;
  const h = harness();
  h.live.set([{ tool: "teaser", args: {}, views: ["a"], lazy: true, until, on: "history" }]);
  h.live.focus("a");
  h.live.start();
  await flush();
  assert.deepEqual(h.openTools(), ["teaser"]);
  h.live.history();
  await h.answer("teaser", { ready: true });
  assert.deepEqual(h.openTools(), ["teaser"], "read once more after the read in flight");
  await h.answer("teaser", { ready: true });
  const snap = harness({ static: true });
  snap.live.set([{ tool: "teaser", args: {}, views: ["a"], lazy: true, until, on: "history" }]);
  snap.live.start();
  await flush();
  await snap.answer("teaser", { ready: false });
  snap.live.history();
  await flush();
  assert.equal(snap.calls.length, 1);
});
