// Earlier history for a selected file's flags (ARCH-26, plan §3; web/src/history/asker.js): opening a file whose flag's
// blame stops at the range's start, the history before it not read yet, asks wit_evolution with flag=<fid> once per
// flag and range; a failed request is tried again on the loader's ladder. Fake timers and fetch.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createAsker } from "../web/src/history/asker.js";
import { LOADER } from "../web/src/history/loader.js";

const flush = () => new Promise<void>((r) => setImmediate(r));
const flag = (fid: string, more: Record<string, unknown> = {}) => ({ fid, subjects: ["src/a.ts"], blame: "bounded", ...more });
const MAP = { flags: [flag("f1"), flag("f2", { horizon: true }), flag("f3", { progress: { reading: true } }), flag("f4", { blame: "exact" }), flag("f5", { subjects: ["src/b.ts"] })], fixed: [], changes: [], extra: [] };

function harness() {
  let t = 0;
  const timers: { at: number; fn: () => void; dead: boolean }[] = [];
  const calls: { args: Record<string, unknown>; ok: () => Promise<void>; fail: () => Promise<void> }[] = [];
  const asker = createAsker({
    fetch: (args: Record<string, unknown>) => new Promise((resolve, reject) => {
      calls.push({ args, ok: async () => { resolve({}); await flush(); }, fail: async () => { reject(new Error("HTTP 500")); await flush(); } });
    }),
    schedule: (fn: () => void, ms: number) => { const x = { at: t + ms, fn, dead: false }; timers.push(x); return () => { x.dead = true; }; },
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
  return { asker, calls, advance };
}

// @req ARCH-26
test("opening a file asks once per bounded flag and range: only its flags bounded short of History's first commit with no filler reading them, with the range's ends as the link gives them", () => {
  const { asker, calls } = harness();
  asker.ask({ from: "v2.10.1", to: "abc123abc123" }, MAP, "src/a.ts");
  assert.deepEqual(calls.map((c) => c.args), [{ from: "v2.10.1", to: "abc123abc123", flag: "f1", detail: "state" }]);
  asker.ask({ from: "v2.10.1", to: "abc123abc123" }, MAP, "src/a.ts");
  assert.equal(calls.length, 1, "once per flag and range");
  asker.ask({ from: "v2.10.1", to: null }, MAP, "src/a.ts");
  assert.deepEqual(calls[1]!.args, { from: "v2.10.1", flag: "f1", detail: "state" }, "another range asks again; an end the link lacks is left out");
  asker.ask({ from: null, to: null }, MAP, null);
  asker.ask({ from: null, to: null }, undefined, "src/a.ts");
  assert.equal(calls.length, 2, "nothing without a selection or a map");
  asker.ask({ from: null, to: "HEAD" }, MAP, "src/b.ts");
  assert.deepEqual(calls[2]!.args, { to: "HEAD", flag: "f5", detail: "state" });
});

// @req ARCH-26
test("a failed request is tried again on the loader's ladder, for the range and file still shown; once it lands it is not asked again; a retry for a range left behind asks nothing", async () => {
  const { asker, calls, advance } = harness();
  const range = { from: "v2.10.1", to: "abc123abc123" };
  asker.ask(range, MAP, "src/a.ts");
  await calls[0]!.fail();
  assert.equal(calls.length, 1);
  await advance(LOADER.ladder[0]!);
  assert.deepEqual(calls.map((c) => c.args.flag), ["f1", "f1"], "asked again after the ladder's first wait");
  await calls[1]!.fail();
  await advance(LOADER.ladder[1]! - 1);
  assert.equal(calls.length, 2, "the second wait is the ladder's second");
  await advance(1);
  assert.equal(calls.length, 3);
  await calls[2]!.ok();
  await advance(60_000);
  asker.ask(range, MAP, "src/a.ts");
  assert.equal(calls.length, 3, "landed: never again for this range");
  // A failure whose range is left before the retry comes asks nothing for the old range.
  const other = harness();
  other.asker.ask(range, MAP, "src/a.ts");
  await other.calls[0]!.fail();
  other.asker.ask({ from: "v2.11.0", to: null }, MAP, "src/b.ts");
  assert.deepEqual(other.calls.map((c) => c.args.flag), ["f1", "f5"]);
  await other.advance(60_000);
  assert.deepEqual(other.calls.map((c) => [c.args.from, c.args.flag]), [["v2.10.1", "f1"], ["v2.11.0", "f5"]], "the retry was dropped with the range");
});

// @req ARCH-26
test("a request that fails once the range has changed is dropped: no retry for the range left behind", async () => {
  const { asker, calls, advance } = harness();
  asker.ask({ from: "v2.10.1", to: "abc123abc123" }, MAP, "src/a.ts");
  asker.ask({ from: "v2.11.0", to: "abc123abc123" }, MAP, "src/a.ts");
  assert.equal(calls.length, 2);
  await calls[0]!.fail();
  await advance(60_000);
  assert.equal(calls.length, 2, "the old range's failure asks nothing");
});
