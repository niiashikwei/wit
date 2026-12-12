// The web server's shared answers and warm-up (src/surfaces/warm.ts): fake clock and timers only.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { cacheKey, QUIET_MS, resultCache, SLOW_TOOLS, WARM_DELAY_MS, WARM_INPUTS, warmer } from "../src/surfaces/warm.ts";
import { TOOLS } from "../src/surfaces/api.ts";

/** A manual timer queue over a fake clock: `next()` runs the earliest timer, moving the clock to it. */
function clock() {
  let t = 1_000;
  const q: { at: number; fn: () => void; dead: boolean }[] = [];
  return {
    now: () => t,
    tick: (ms: number) => { t += ms; },
    schedule: (fn: () => void, ms: number) => { const x = { at: t + ms, fn, dead: false }; q.push(x); return () => { x.dead = true; }; },
    pending: () => q.filter((x) => !x.dead).length,
    next() {
      const x = q.filter((y) => !y.dead).sort((a, b) => a.at - b.at)[0];
      if (!x) return false;
      x.dead = true;
      t = Math.max(t, x.at);
      x.fn();
      return true;
    },
    drain(max = 1000) { let n = 0; while (n < max && this.next()) n++; return n; },
  };
}

// @req PERF-5
test("a cache key is the tool, its project and the rest of its input in any order; the default project and its path are the same", () => {
  const root = "/tmp/proj";
  assert.equal(cacheKey("wit_tasks", { range: "7d", sort: "tokens" }, root), cacheKey("wit_tasks", { sort: "tokens", range: "7d", project: root }, root));
  assert.equal(cacheKey("wit_tasks", {}, root), cacheKey("wit_tasks", { project: "" }, root));
  assert.notEqual(cacheKey("wit_tasks", { range: "7d" }, root), cacheKey("wit_tasks", { range: "30d" }, root));
  assert.notEqual(cacheKey("wit_tasks", {}, root), cacheKey("wit_tasks", { project: "/tmp/other" }, root));
  assert.ok(cacheKey("wit_tasks", {}, "rel").includes(JSON.stringify(resolve("rel"))));
});

// @req PERF-5
test("the slow tools kept and warmed are read-only tools that exist, warmed with the dashboard's own default inputs", () => {
  for (const name of SLOW_TOOLS) {
    const t = TOOLS.find((x) => x.name === name);
    assert.ok(t, name);
    assert.ok(!t.write, `${name} is read-only`);
  }
  assert.ok(!SLOW_TOOLS.includes("wit_resources"), "resource samples are never kept: Setup samples them every 5 s");
  assert.ok(!SLOW_TOOLS.includes("wit_status"), "status is cheap and read every 10 s");
  assert.deepEqual(SLOW_TOOLS, WARM_INPUTS.map(([n]) => n), "the slow tools are the warmed ones, in their order: one list");
  assert.equal(new Set(SLOW_TOOLS).size, SLOW_TOOLS.length, "each warmed once");
  for (const [, input] of WARM_INPUTS) for (const v of Object.values(input)) assert.equal(typeof v, "string", "inputs as a query string gives them");
});

// @req PERF-5
test("the result cache shares one computation within its window, recomputes after it, and is cleared on demand", () => {
  const c = clock();
  const cache = resultCache({ ttlMs: 10_000, now: c.now });
  let n = 0;
  const work = () => ({ n: ++n });
  assert.equal(cache.fresh("a"), false);
  assert.deepEqual(cache.get("a", work), { n: 1 });
  assert.equal(cache.fresh("a"), true, "kept");
  c.tick(9_999);
  assert.deepEqual(cache.get("a", work), { n: 1 }, "the second caller within the window shares the first answer");
  assert.equal(n, 1);
  assert.deepEqual(cache.get("b", work), { n: 2 }, "another key computes its own");
  c.tick(1);
  assert.equal(cache.fresh("a"), false, "out of its window");
  assert.deepEqual(cache.get("a", work), { n: 3 }, "after the window, computed again");
  cache.clear();
  assert.deepEqual(cache.get("a", work), { n: 4 }, "cleared: computed again");
  assert.deepEqual(cache.get("b", work), { n: 5 });
  // A failure is not kept: the next caller tries again.
  assert.throws(() => cache.get("x", () => { throw new Error("boom"); }), /boom/);
  assert.deepEqual(cache.get("x", work), { n: 6 });
  // A window of 0 keeps nothing.
  const none = resultCache({ ttlMs: 0, now: c.now });
  none.get("a", work);
  none.get("a", work);
  assert.equal(n, 8);
  // The default clock is the wall clock.
  const real = resultCache({ ttlMs: 60_000 });
  real.get("r", work);
  real.get("r", work);
  assert.equal(n, 9);
});

// @req PERF-5
test("warm-up primes each step once, one at a time with a gap, waiting while the server is busy", () => {
  const c = clock();
  const ran: string[] = [];
  let busy = false;
  const w = warmer({ steps: [["a", {}], ["b", { range: "7d" }], ["c", {}]], run: (tool) => { ran.push(tool); }, busy: () => busy, schedule: c.schedule, now: c.now });
  w.start();
  assert.deepEqual(ran, [], "nothing runs inside start: the first request is never held up by it");
  c.next();
  assert.deepEqual(ran, ["a"]);
  busy = true;
  c.next(); c.next(); c.next();
  assert.deepEqual(ran, ["a"], "while a request is in flight, warm-up waits");
  busy = false;
  c.drain();
  assert.deepEqual(ran, ["a", "b", "c"]);
  assert.equal(c.pending(), 0, "done: nothing left scheduled");
  // Started again (a change): from the top, the earlier round dropped.
  w.start();
  c.next();
  w.start();
  c.drain();
  assert.deepEqual(ran.slice(3), ["a", "a", "b", "c"]);
  w.start();
  w.stop();
  assert.equal(c.drain(), 0, "stopped: nothing runs");
  w.stop();
  // A busy session sends a change every second: a round starts at most every 10 s, however often it is asked for.
  const r = clock();
  const at: number[] = [];
  const v = warmer({ steps: [["a", {}]], run: () => { at.push(r.now()); }, busy: () => false, schedule: r.schedule, now: r.now });
  v.start(1000);
  r.drain();
  for (let i = 0; i < 5; i++) { r.tick(1000); v.start(); }
  r.drain();
  assert.deepEqual(at.map((t) => t - at[0]!), [0, 10_000], "the first after its delay, then one more 10 s later");
});

// @req PERF-5
test("warm-up is time-boxed: a round stops at its budget, a step over its own budget is not warmed again, and a failing step is skipped", () => {
  const c = clock();
  const ran: string[] = [];
  const cost: Record<string, number> = { slow: 6_000, quick: 10 };
  const w = warmer({
    steps: [["boom", {}], ["slow", {}], ["quick", {}], ["quick", { more: "1" }]],
    run: (tool) => { ran.push(tool); if (tool === "boom") throw new Error("no"); c.tick(cost[tool]!); },
    busy: () => false, schedule: c.schedule, now: c.now, gapMs: 50, stepBudgetMs: 5_000, budgetMs: 6_120,
  });
  w.start();
  c.drain();
  assert.deepEqual(ran, ["boom", "slow", "quick"], "the round's budget ran out after the slow step's 6 s and a quick one");
  assert.deepEqual(w.skipped(), ["slow"]);
  w.start();
  c.drain();
  assert.deepEqual(ran.slice(3), ["boom", "quick", "quick"], "the slow tool is left to be computed when asked");
});

// @req PERF-5
test("warm-up waits 200 ms after a request and begins 1 s after start: the values the server uses", () => {
  assert.equal(QUIET_MS, 200);
  assert.equal(WARM_DELAY_MS, 1000);
});
