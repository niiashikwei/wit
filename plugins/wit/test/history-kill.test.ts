// A commit's fold is atomic (DATA-15): its rows and the move of folded_pos are one transaction, run
// only once every blob it needs is scanned, and a filler started again rebuilds what it held from the
// rows. So a filler killed after any transaction (or inside the next, its writes never committed) and
// started again leaves at every commit the state the from-scratch oracle gives, with no constraint
// error. Pieces are small here, so a commit's scans span several transactions.
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { commitFacts, stateAt } from "../src/analyze/history/facts.ts";
import { findingsOf, type StateFinding } from "../src/analyze/history/findings.ts";
import { folder } from "../src/analyze/history/fold.ts";
import { catBlobs } from "../src/collect/gitrun.ts";
import { type ReadBlobs, scanPiece } from "../src/collect/history-scan.ts";
import { openHistory } from "../src/core/history.ts";
import { getMeta } from "../src/core/store.ts";
import { flagged, foldAll, prepared, RULES_CFG } from "./history-helpers.ts";
import { tmp } from "./sdlc-helpers.ts";

/**
 * Scans and folds the history.db at `path` from 0 to `to` as a filler would, a transaction a piece, a
 * scan piece reading at most 3 blobs and a fold piece folding one commit. With `killAt`, the first filler dies after that many transactions
 * (with `inside`, part way into the next, never committed) and a second one, with nothing in memory,
 * finishes. The scans held after each of the first filler's transactions.
 */
function fill(path: string, to: number, read: ReadBlobs, killAt = Infinity, inside = false): number[] {
  const scans: number[] = [];
  for (let life = 0, done = false; !done; life++) {
    const db = openHistory("/work/kill", { path, filler: true }).db;
    const f = folder(db, RULES_CFG);
    try {
      for (;;) {
        const s = f.steps(0, to, { budgetMs: 0 });
        if (s.kind === "done") {
          done = true;
          break;
        }
        db.exec("begin immediate");
        (s.kind === "scan" ? scanPiece(db, s.needs, read, { max: 3, chunk: 3 }) : s).write();
        if (life === 0 && scans.length === killAt && inside) break;
        db.exec("commit");
        if (life === 0) scans.push((db.prepare("select count(*) as n from scans").get() as { n: number }).n);
        if (life === 0 && scans.length === killAt) break;
      }
    } finally {
      db.close();
    }
  }
  return scans;
}

// @req DATA-15 ARCH-26
test("a filler killed after any transaction, or inside the next, then started again, leaves the oracle's state at every commit", async () => {
  const { r, c } = flagged();
  const last = c.length - 1;
  // The oracle: findingsOf over each commit's facts in a history.db filled with that commit alone.
  const oracle: StateFinding<number>[][] = [];
  for (let C = 0; C <= last; C++) {
    const alone = await prepared(r.root);
    foldAll(alone, r.root, C, C, false, RULES_CFG);
    oracle.push(findingsOf(commitFacts(alone, C, RULES_CFG)!));
  }
  // The metadata pass and Tier 0 once, kept as a file every filler starts from; blobs read once.
  const dir = tmp();
  const start = join(dir, "start.history.db");
  (await prepared(r.root)).exec(`vacuum into '${start}'`);
  const bytes = new Map<string, Buffer | null>();
  const read: ReadBlobs = (oids) => {
    const want = oids.filter((o) => !bytes.has(o));
    if (want.length) for (const [o, b] of catBlobs(r.root, want)!) bytes.set(o, b);
    return new Map(oids.map((o) => [o, bytes.get(o)!]));
  };
  const copy = (name: string) => {
    const db = openHistory("/work/kill", { path: start, filler: true }).db;
    const path = join(dir, name);
    db.exec(`vacuum into '${path}'`);
    db.close();
    return path;
  };
  const scans = fill(copy("whole.history.db"), last, read);
  const read3 = scans.map((n, i) => n - (scans[i - 1] ?? 0)).filter((n) => n > 0);
  assert.ok(read3.length >= 5 && read3.every((n) => n <= 3), `the first commit's blobs are scanned 3 a transaction: ${read3}`);
  assert.ok(scans.length >= read3.length + last + 1, "and each commit folded in its own");
  for (let k = 1; k < scans.length; k++) {
    for (const inside of [false, true]) {
      const path = copy(`k${k}${inside ? "i" : ""}.history.db`);
      fill(path, last, read, k, inside);
      const db = openHistory("/work/kill", { path, filler: true }).db;
      assert.equal(getMeta(db, "folded_pos"), String(last), `k ${k}`);
      for (let C = 0; C <= last; C++) assert.deepEqual(stateAt(db, C).map(({ fid: _f, ...f }) => f), oracle[C], `killed after ${k}${inside ? " (inside the next)" : ""}, at ${C}`);
      db.close();
    }
  }
});
