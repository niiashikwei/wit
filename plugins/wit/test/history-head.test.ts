// What a frames answer asks of the page about HEAD (ARCH-25, UX-26; web/src/history/head.js): a range to HEAD (to=HEAD,
// or from alone) names its commit once read, so it never moves on its own; HEAD as the range was first read is kept,
// and when commits land after a B that was HEAD then, the extend line is said once per new HEAD. Effects are passed in.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHead } from "../web/src/history/head.js";

const SHA = (i: number) => `${String(i).padStart(2, "0")}${"ab".repeat(19)}`;
const strip = { tags: [], cols: { pos: [10, 11, 12, 13, 14], sha: [10, 11, 12, 13, 14].map((i) => SHA(i).slice(0, 12)) } };
const frames = (b: number, head: number) => ({ range: { from: { sha: SHA(10), tag: null }, to: { sha: SHA(b), tag: null } }, head: { sha: SHA(head) }, strip });

function harness() {
  const pinned: string[] = [];
  const said: string[] = [];
  const head = createHead({ pin: (sha: string) => pinned.push(sha), say: (text: string) => said.push(text) });
  return { head, pinned, said };
}

// @req ARCH-25
test("a range to HEAD (to=HEAD, or from alone) names B's commit once read, by 12 characters; a range that names its end is left as it is", () => {
  const { head, pinned } = harness();
  assert.equal(head.frames(frames(12, 12), { from: "v1", to: "HEAD" }), true, "pinned: the link changes, nothing else to do");
  assert.equal(head.frames(frames(12, 12), { from: "v1", to: "head" }), true);
  assert.equal(head.frames(frames(12, 12), { from: "v1", to: null }), true, "from alone names its commit");
  assert.deepEqual(pinned, [SHA(12).slice(0, 12), SHA(12).slice(0, 12), SHA(12).slice(0, 12)]);
  assert.equal(head.frames(frames(12, 12), { from: "v1", to: SHA(12).slice(0, 12) }), false);
  assert.equal(head.frames({ range: { to: {} } }, { from: "v1", to: null }), false, "no B read yet: nothing to name");
  assert.equal(pinned.length, 3);
});

// @req ARCH-25 UX-26
test("HEAD as the range was first read is kept per range; once HEAD moves past a B that was HEAD then, the extend line is said once per new HEAD, and never for a range that ended before HEAD", () => {
  const { head, said } = harness();
  const link = { from: "v1", to: SHA(12).slice(0, 12) };
  head.frames(frames(12, 12), link);
  assert.equal(head.openHead(link), SHA(12));
  assert.equal(head.openHead({ from: "v1", to: "other" }), null, "another range: none");
  assert.deepEqual(said, [], "HEAD hasn't moved");
  head.frames(frames(12, 14), link);
  assert.equal(head.openHead(link), SHA(12), "the first read's HEAD stays");
  assert.deepEqual(said, [`2 new commits since ${SHA(12).slice(0, 7)}: extend?`]);
  head.frames(frames(12, 14), link);
  assert.equal(said.length, 1, "said once per new HEAD");
  head.frames({ ...frames(12, 13), strip: { ...strip, cols: { pos: strip.cols.pos.slice(0, 4), sha: strip.cols.sha.slice(0, 4) } } }, link);
  assert.deepEqual(said.at(-1), `1 new commit since ${SHA(12).slice(0, 7)}: extend?`, "another new HEAD: said again");
  head.frames({ ...frames(12, 14), strip: undefined }, link);
  assert.equal(said.length, 2, "no strip: nothing said");
  const older = harness();
  const ended = { from: "v1", to: SHA(11).slice(0, 12) };
  older.head.frames(frames(11, 12), ended);
  older.head.frames(frames(11, 14), ended);
  assert.deepEqual(older.said, [], "B wasn't HEAD when the range was first read");
});

// @req ARCH-25
test("a link naming only its end is a range of its own; a frames answer with a strip but no HEAD read yet keeps none and says nothing", () => {
  const { head, said } = harness();
  const toOnly = { to: SHA(12).slice(0, 12) };
  head.frames({ ...frames(12, 12), head: undefined }, toOnly);
  assert.equal(head.openHead(toOnly), null, "no HEAD read: none kept");
  assert.deepEqual(said, [], "and nothing said");
  head.frames(frames(12, 12), toOnly);
  assert.equal(head.openHead(toOnly), SHA(12));
  assert.equal(head.openHead({ from: null, to: SHA(12).slice(0, 12) }), SHA(12), "a missing from and a null one are the same range");
});
