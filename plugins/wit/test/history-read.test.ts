// What one History read decides (ARCH-32, §6), pure: the reason a history.db can't answer, the frame,
// the range's echo and the requests a read records. surfaces/evolution.ts reads and writes around them;
// history-evolution.test.ts runs them over the real fill.
import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_HEAD, NO_RANGE } from "../src/analyze/history/evolution.ts";
import { blockedBy, echoOf, frameOf, requestsFor } from "../src/analyze/history/read.ts";
import type { Resolved } from "../src/analyze/history/refs.ts";

const record = (failures: number, cls: string | null) => ({ failures, class: cls, at: 1, head: null, fix: null }) as Parameters<typeof blockedBy>[0]["record"];
const never = () => assert.fail("commits not counted");

// @req ARCH-32
test("why a history.db can't answer: a newer Wit's first, then git too old, three failures, no filler yet, and its commits; none when it can", () => {
  const why = (state: Parameters<typeof blockedBy>[0]["state"], rec: ReturnType<typeof record> | null, commits: () => number = never) => blockedBy({ state, record: rec, commits });
  assert.deepEqual(why("newer", record(3, "git_too_old")), { reason: "needs_newer_wit", retry: null });
  assert.deepEqual(why("ready", record(1, "git_too_old")), { reason: "git_too_old", retry: null });
  assert.deepEqual(why("ready", record(3, "disk_full")), { reason: "fill_failed:disk_full", retry: 300 });
  assert.deepEqual([why(undefined, record(2, "disk_full")), why("rebuilding", null)], [{ reason: "rebuilding", retry: 2 }, { reason: "rebuilding", retry: 2 }]);
  assert.deepEqual([why("ready", null, () => 0), why("ready", null, () => 1), why("ready", null, () => 2)], [{ reason: "empty_repo", retry: null }, { reason: "single_commit", retry: null }, null]);
});

const range = (n: number): Resolved => ({ from: { pos: 1, tag: "v1" }, to: { pos: 1 + n, tag: null }, at: 1 + n, rule: null, n, notice: null });
const base = { stop: null, range: range(3), ready: "complete" as const, read: 100, teaser: false, intent: true, head: null, inputs_version: "v", horizon: { filled: 1, total: 2 } };

// @req ARCH-32
test("the frame: ready at complete, a teaser at tier0 until the repo's intent is set; an empty range is empty_range; a reason keeps its retry, still reading retries in 2 s; the share of the range read (\"reading… k%\")", () => {
  const f = (over: Partial<Parameters<typeof frameOf>[0]>) => frameOf({ ...base, ...over });
  assert.deepEqual(f({}), { ready: true, reason: null, retry_after_s: null, readiness: "complete", read: 100, inputs_version: "v", horizon: { filled: 1, total: 2 }, head: NO_HEAD });
  assert.deepEqual([f({ ready: "tier2", read: 40 }).read, f({ range: null, ready: null, read: null }).read], [40, null]);
  assert.deepEqual([f({ ready: "tier0" }).ready, f({ ready: "tier0", teaser: true, intent: false }).ready, f({ ready: "tier0", teaser: true }).ready], [false, true, false]);
  assert.deepEqual([f({ ready: "tier2" }).retry_after_s, f({ ready: null }).retry_after_s], [2, 2]);
  assert.deepEqual([f({ range: range(0), ready: null }).reason, f({ range: range(0), ready: null }).retry_after_s], ["empty_range", null]);
  assert.deepEqual([f({ stop: { reason: "rebuilding", retry: 2 }, range: null, ready: null }).reason, f({ stop: { reason: "rebuilding", retry: 2 } }).ready], ["rebuilding", false]);
  const head = { sha: "b", refsHash: "r", branch: null, aheadOfMain: 0 };
  assert.equal(f({ head }).head, head);
});

// @req ARCH-32
test("the range echoed by SHA and tag, labelled as the summary labels it; none without a range", () => {
  const sha = (pos: number) => String(pos).repeat(40);
  assert.deepEqual(echoOf(range(2), sha), { from: { sha: sha(1), tag: "v1" }, to: { sha: sha(3), tag: null }, at: sha(3), rule: null, n: 2, label: "v1 → 3333333 (2 commits)", notice: null });
  assert.equal(echoOf({ ...range(1), rule: 3 }, sha).label, "Last 1 commit");
  assert.equal(echoOf(null, sha), NO_RANGE);
});

// @req ARCH-32
test("the requests a read records: the range's intent below complete, the repo's flag alone while unset, nothing once both hold; once complete, a priority request for each named flag bounded short of the horizon, once", () => {
  const echo = echoOf(range(2), (pos) => String(pos).repeat(40));
  const asked = (over: Partial<Parameters<typeof requestsFor>[0]>) => requestsFor({ echo, complete: true, intent: true, named: [], bounded: () => true, ...over });
  assert.deepEqual(asked({ complete: false, named: ["f1"] }), [{ kind: "intent", payload: { range: { from: "1".repeat(40), to: "3".repeat(40) }, repo: true } }]);
  assert.deepEqual(asked({ complete: false, echo: NO_RANGE }), [{ kind: "intent", payload: { repo: true } }]);
  assert.deepEqual(asked({ intent: false }), [{ kind: "intent", payload: { repo: true } }]);
  assert.deepEqual(asked({}), []);
  assert.deepEqual(asked({ named: ["f1", "f2", "f1"], bounded: (fid) => fid === "f1" }), [{ kind: "priority", payload: { flag: "f1", source: "mcp" } }]);
});
