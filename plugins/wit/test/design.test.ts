// SOLID's free layer: git proxies for focus, large-file growth, extension and 30-day survival (PRAC-15, QUAL-2).
import assert from "node:assert/strict";
import { test } from "node:test";
import { designHistory, designIn, designProxies, LARGE_FILE } from "../src/analyze/design.ts";
import { practicesReport } from "../src/analyze/practices.ts";
import { REWORK_WINDOW } from "../src/analyze/quality.ts";
import { openStore } from "../src/core/store.ts";

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 10, 1);

function repo() {
  const db = openStore(":memory:");
  const c = db.prepare("insert into commits (sha, at, authored_at, ai, is_merge) values (?, ?, ?, ?, ?)");
  const f = db.prepare("insert into commit_files (sha, path, added, deleted) values (?, ?, ?, ?)");
  const commit = (sha: string, day: number, ai: boolean, files: [string, number, number][], merge = false) => {
    c.run(sha, T0 + day * DAY, T0 + day * DAY, ai ? 1 : 0, merge ? 1 : 0);
    for (const [p, a, d] of files) f.run(sha, p, a, d);
  };
  // big.ts is 500 lines today; new.ts is created by c2; tests and docs don't count.
  commit("c1", 0, false, [["src/big.ts", 450, 0]]);
  commit("c2", 1, true, [["src/big.ts", 50, 0], ["src/new.ts", 100, 0], ["test/new.test.ts", 80, 0], ["README.md", 5, 0]]);
  commit("c3", 5, false, [["src/new.ts", 0, 20], ["src/gone.ts", 10, 0]]);
  commit("m1", 6, false, [["src/big.ts", 999, 999]], true);
  return db;
}
const sizes: Record<string, number> = { "src/big.ts": 500, "src/new.ts": 80 };

// @req PRAC-15
test("the proxies: files per commit, new code in new files, growth of large files, survival by author", () => {
  const d = designProxies(repo(), "/nowhere", T0 + DAY, T0 + 10 * DAY, (p) => sizes[p] ?? 0);
  assert.equal(d.commits, 2, "merges and commits outside the range are left out");
  assert.equal(d.filesPerCommit, 2);
  assert.equal(d.newFileShare, 110 / 160, "new.ts and gone.ts were created");
  assert.ok(LARGE_FILE === 400 && d.largeFileGrowth === 50 / 160, "big.ts was 450 lines before c2");
  assert.equal(d.survivalAi, 1 - 20 / 150, "20 of the 150 AI lines were redone");
  assert.equal(d.survivalOther, 1);
});

// @req PRAC-15 TARGET-2 PERF-7
test("one read of the history answers any window: the proxies designProxies gives, each file's size asked once", () => {
  const db = repo();
  const asked: string[] = [];
  const h = designHistory(db, "/nowhere", (p) => (asked.push(p), sizes[p] ?? 0));
  for (const [from, to] of [[T0 + DAY, T0 + 10 * DAY], [T0, T0 + DAY / 2], [T0 + 20 * DAY, T0 + 30 * DAY]] as const)
    assert.deepEqual(designIn(h, from, to), designProxies(db, "/nowhere", from, to, (p) => sizes[p] ?? 0), `the window from day ${(from - T0) / DAY}`);
  assert.deepEqual(asked.sort(), ["src/big.ts", "src/gone.ts", "src/new.ts"], "once each, sources only, whatever the windows asked");
});

// @req PRAC-15 QUAL-2
test("no commits gives no proxies, not zeros; the rework window is 30 days", () => {
  assert.equal(REWORK_WINDOW, 30 * DAY);
  assert.deepEqual(designProxies(openStore(":memory:"), "/nowhere", 0, T0), { commits: 0, filesPerCommit: null, newFileShare: null, largeFileGrowth: null, survivalAi: null, survivalOther: null });
  const d = designProxies(repo(), "/nowhere", T0, T0 + 10 * DAY);
  assert.equal(d.largeFileGrowth, 0, "sizes unknown on disk: nothing counts as large");
});

// @req PRAC-15
test("the SOLID card carries the proxies when the project's folder is known", () => {
  const db = repo();
  const r = practicesReport(db, T0 + 10 * DAY, false, "/nowhere");
  assert.equal(r.cards.find((c) => c.id === "solid")!.proxies!.commits, 3);
  assert.equal(r.cards.find((c) => c.id === "tdd")!.proxies, null);
  assert.equal(practicesReport(db, T0 + 10 * DAY).cards.find((c) => c.id === "solid")!.proxies, null);
});
