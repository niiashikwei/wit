// What the stage's one polite status region says (UX-26; web/src/history/said.js): a discrete step's commit, its place
// in the range and its change (files changed, flags introduced, reintroduced, worse and fixed between the frames
// before and after it); the play state when play starts or doubles; reaching B or A; a pause where it stopped, at a
// chapter or on a hidden page; waiting for a frame once a buffering episode; and A or B set at the playhead.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SAID_STOPPED, SAID_WAITING, saidChanges, saidEnd, saidLevel, saidMoved, saidPause, saidPlay, saidSet, saidStep } from "../web/src/history/said.js";

const DAY = 86_400;
const T0 = Date.UTC(2026, 4, 30) / 1000;
/** A strip of commits 10–20, one column each; A is column 0 and B column 10. */
const strip = {
  domain: { from: 10, to: 20 },
  bucket: 1,
  tags: [],
  cols: {
    pos: Array.from({ length: 11 }, (_, i) => 10 + i),
    sha: Array.from({ length: 11 }, (_, i) => `${String(10 + i).padStart(2, "0")}${"cd".repeat(5)}`),
    t: Array.from({ length: 11 }, (_, i) => T0 + i * DAY),
    subject: Array.from({ length: 11 }, (_, i) => `chore: work ${10 + i}`),
  },
};
const pc = { a: 0, b: 10 };
const flag = (fid: string, cls: string, subjects = ["a.ts"]) => ({ fid, class: cls, family: "cycles", subjects });
const before = { changes: [{ path: "a.ts", change: "modified" }], flags: [flag("k1", "introduced"), flag("k2", "carried")], fixed: [] };
const after = {
  changes: [{ path: "a.ts", change: "modified" }, { path: "b.ts", change: "added" }],
  flags: [flag("k1", "introduced"), flag("k3", "introduced", ["b.ts"]), flag("k4", "reintroduced", ["b.ts"]), flag("k5", "worse", ["c.ts"])],
  fixed: [{ fid: "k2", subjects: ["a.ts"] }],
};

// @req UX-26
test("a step's change: files changed, then flags introduced, reintroduced, worse and fixed between the two frames; nothing when nothing moved; unknown without a frame before", () => {
  assert.equal(saidChanges(before, after), "3 files changed, 1 flag introduced, 1 reintroduced, 1 worse, 1 fixed");
  assert.equal(saidChanges(after, after), "no change to files or flags");
  assert.equal(saidChanges({ changes: [], flags: [], fixed: [] }, { changes: [{ path: "x.ts", change: "added" }], flags: [flag("a", "introduced"), flag("b", "introduced")], fixed: [] }), "2 files changed, 2 flags introduced");
  assert.equal(saidChanges(undefined, after), null);
  assert.equal(saidChanges(before, undefined), null);
  // A flag carried in both frames that turns worse at this step counts as worse.
  assert.equal(saidChanges({ changes: [], flags: [flag("w", "carried")], fixed: [] }, { changes: [], flags: [flag("w", "worse")], fixed: [] }), "1 file changed, 1 flag worse");
});

// @req UX-26
test("a step's line: the column as its slider says it, its place in (A, B] and its change; the place alone without both frames", () => {
  assert.equal(saidStep(strip, pc, 3, before, after), "13cdcdc 'chore: work 13' 2 Jun 2026, 3 of 10: 3 files changed, 1 flag introduced, 1 reintroduced, 1 worse, 1 fixed");
  assert.equal(saidStep(strip, pc, 10, undefined, after), "20cdcdc 'chore: work 20' 9 Jun 2026, 10 of 10");
});

// @req UX-26
test("the play state: the direction and speed when play starts or doubles; the end reached (B forwards, A backwards); a pause where it stopped, at a chapter, or on a hidden page; waiting once per buffering episode; A or B set; play stopped by leaving the range or the tab, or Back", () => {
  assert.equal(saidPlay(1, 1), "Playing forwards at 1×");
  assert.equal(saidPlay(-1, 0.5), "Playing backwards at ½×");
  assert.equal(saidPlay(1, 4), "Playing forwards at 4×");
  assert.equal(saidEnd(strip, 10, 1), "Reached B: 20cdcdc 'chore: work 20' 9 Jun 2026.");
  assert.equal(saidEnd(strip, 1, -1), "Reached A: 11cdcdc 'chore: work 11' 31 May 2026.");
  assert.equal(saidPause(strip, 4), "Paused at 14cdcdc 'chore: work 14' 3 Jun 2026.");
  assert.equal(saidPause(strip, 4, { title: "v2.11.0" }), "Paused at a chapter: v2.11.0, 14cdcdc 'chore: work 14' 3 Jun 2026.");
  assert.equal(saidPause(strip, 4, null, true), "Paused at 14cdcdc 'chore: work 14' 3 Jun 2026 (the page was hidden).");
  assert.equal(SAID_WAITING, "Waiting for history…");
  assert.equal(SAID_STOPPED, "Play stopped.");
  assert.equal(saidSet("from", "v2.11.0"), "Range start (A) set to v2.11.0.");
  assert.equal(saidSet("to", "abcdef123456"), "Range end (B) set to abcdef1.");
});

// @req UX-26
test("a range the keys or the brush moved: each end that moved from the range the link held is said once, A before B; both when no range was held yet; nothing when neither moved", () => {
  const held = { from: { sha: `${strip.cols.sha[2]}${"0".repeat(28)}` }, to: { sha: `${strip.cols.sha[8]}${"0".repeat(28)}` } };
  assert.equal(saidMoved(strip, held, { a: 2, b: 9 }), `Range end (B) set to ${strip.cols.sha[9]!.slice(0, 7)}.`, "only B moved");
  assert.equal(saidMoved(strip, held, { a: 1, b: 8 }), `Range start (A) set to ${strip.cols.sha[1]!.slice(0, 7)}.`, "only A moved");
  assert.equal(saidMoved(strip, held, { a: 0, b: 10 }), `Range start (A) set to ${strip.cols.sha[0]!.slice(0, 7)}. Range end (B) set to ${strip.cols.sha[10]!.slice(0, 7)}.`, "both moved");
  assert.equal(saidMoved(strip, held, { a: 2, b: 8 }), null, "neither moved");
  assert.equal(saidMoved(strip, undefined, { a: 2, b: 8 }), `Range start (A) set to ${strip.cols.sha[2]!.slice(0, 7)}. Range end (B) set to ${strip.cols.sha[8]!.slice(0, 7)}.`, "no range held yet");
  const tagged = { ...strip, tags: [{ name: "v2.11.0", pos: 13 }] };
  assert.equal(saidMoved(tagged, held, { a: 3, b: 8 }), "Range start (A) set to v2.11.0.", "a column ending at a tag says the tag");
});

// @req UX-26
test("the level after a drill or a level up: its badge's word, its focus (the project at the system level), its items and how many are flagged", () => {
  assert.equal(saidLevel("Module", "src/billing", 12, 3), "Module: src/billing, 12 items, 3 flagged");
  assert.equal(saidLevel("System", "", 1, 0), "System: the project, 1 item, 0 flagged");
  assert.equal(saidLevel("File", "src/billing/tax.ts", 4, 1), "File: src/billing/tax.ts, 4 items, 1 flagged");
});
