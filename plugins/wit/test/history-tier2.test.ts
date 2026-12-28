// Tier 2 in the filler's work (DATA-15): a Tier 2 job runs the metadata pass and Tier 0 first, then
// scans and folds from the default range's A, one commit per piece (each piece asking for the blobs its
// commit needs first, read with `cat-file --batch`): the whole history to the tip for the background
// step, to the range's B for a request. Its last piece drops the scans an older HISTORY_SCAN_VERSION
// left. A Tier 0 job reads no blob content and folds nothing. HISTORY_VERSION is raised for it, so the
// steps slice 2's empty work marked done at Tier 2 are done again.
import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { test } from "node:test";
import { edgesAt, FOLD_BASE, FOLDED, symbolsAt } from "../src/analyze/history/fold.ts";
import type { Job } from "../src/collect/fill.ts";
import { catBlobs, runGit } from "../src/collect/gitrun.ts";
import { HISTORY_SCAN_VERSION } from "../src/collect/history-scan.ts";
import { freeBytesBeside, MIN_FREE_BYTES } from "../src/collect/history-tier2.ts";
import { classify, FillBlocked } from "../src/collect/fillBlocked.ts";
import { currentRange, historyWork, type Tier0Deps } from "../src/collect/history-tier0.ts";
import { normalise } from "../src/core/config.ts";
import { HISTORY_VERSION, openHistory } from "../src/core/history.ts";
import { LIMITS } from "../src/core/limits.ts";
import { getMeta } from "../src/core/store.ts";
import { HOUR, Repo, tmp } from "./sdlc-helpers.ts";

const T0 = Date.UTC(2026, 3, 1);
let roots = 0;
const LIM = { ...LIMITS, horizon: 14 };
const job = (kind: Job["kind"], tier: Job["tier"]): Job => ({ kind, tier, ids: [], payload: {} });

/** 14 commits: src/b.ts at c0, src/a.ts importing it changed by each, and v1.0.0 at c2 (with a horizon of 14, the default range is since it). */
function project() {
  const r = new Repo();
  const c = [r.commit("feat: start", { "src/b.ts": "export function b(xs) {\n  return xs.length;\n}\n", "README.md": "readme\n" }, T0)];
  for (let i = 1; i < 14; i++) {
    c.push(r.commit(`feat: a${i}`, { "src/a.ts": `import { b } from "./b";\nexport function a${i}(xs) {\n  return b(xs) + ${i};\n}\n` }, T0 + i * HOUR));
    if (i === 2) r.tag("v1.0.0", T0 + i * HOUR);
  }
  return { r, c };
}

/** Runs `j` on a new history.db as the filler would, each piece in a transaction, until done; the db and how many pieces it took. */
async function run(root: string, j: Job, before?: (db: DatabaseSync) => void, cfg = normalise({}), extra: Partial<Tier0Deps> = {}, path: string | null = null) {
  const db = openHistory(`/work/tier2-${roots++}`, { path, filler: true }).db;
  before?.(db);
  const work = historyWork({ root, db, git: runGit, cfg, ...extra });
  let pieces = 0;
  try {
    for (;;) {
      const c = work.run(j, { git: runGit, limits: LIM, now: Date.now() });
      pieces++;
      db.exec("begin immediate");
      c.write?.();
      db.exec("commit");
      if (c.done) break;
      if (c.wait) await c.wait;
    }
  } finally {
    await work.close();
  }
  return { db, pieces };
}

// @req DATA-15 QUAL-14
test("a Tier 2 job scans and folds from the default range's A to the tip, and its last piece drops older scan versions; a Tier 0 job folds nothing", async () => {
  const { r } = project();
  const { db } = await run(r.root, job("background", 2), (db) => {
    db.prepare("insert into blobs (oid, size, available) values ('old', 1, 'read')").run();
    db.prepare("insert into scans (blob_id, history_scan_version, payload) values ((select id from blobs where oid = 'old'), 2, '{}')").run();
  });
  const range = currentRange({ root: r.root, db, git: runGit, cfg: normalise({}) }, LIM)!;
  assert.equal(range.from.tag, "v1.0.0");
  assert.equal(getMeta(db, FOLD_BASE), String(range.from.pos), "from A");
  assert.equal(getMeta(db, FOLDED), "13", "to the tip");
  assert.deepEqual(edgesAt(db, 13).map((e) => `${e.from} > ${e.to}`), ["src/a.ts > src/b.ts"]);
  assert.deepEqual(symbolsAt(db, 13).map((s) => `${s.path}#${s.name}`).sort(), ["src/a.ts#a13", "src/b.ts#b"]);
  assert.deepEqual(symbolsAt(db, range.from.pos - 1), [], "nothing below A");
  // a's function is renamed at each commit (same body, same parameters): one lineage.
  assert.equal((db.prepare("select count(distinct symbol_lineage) as n from symbol_spans s where s.name like 'a%'").get() as { n: number }).n, 1);
  assert.deepEqual(db.prepare("select distinct history_scan_version as v from scans").all().map((x) => x.v), [HISTORY_SCAN_VERSION]);

  const zero = await run(r.root, job("background", 0));
  assert.equal(getMeta(zero.db, FOLDED), null);
  assert.deepEqual({ ...zero.db.prepare("select count(*) as n from scans").get() }, { n: 0 });
});

// @req DATA-15
test("a Tier 2 request folds to the default range's B, every commit from A", async () => {
  const { r } = project();
  const { db } = await run(r.root, job("intent", 2));
  const range = currentRange({ root: r.root, db, git: runGit, cfg: normalise({}) }, LIM)!;
  assert.equal(getMeta(db, FOLDED), String(range.to.pos));
  // Each commit from A to B folded: a span of a's function opens at each.
  const opened = db.prepare("select from_pos from symbol_spans where name like 'a%' order by from_pos").all().map((x) => x.from_pos);
  assert.deepEqual(opened, Array.from({ length: range.to.pos - range.from.pos + 1 }, (_, i) => range.from.pos + i));
});

// @req DATA-15
test("a Tier 2 request stops at the range's B when B is behind the tip (the last release, under rule 2)", async () => {
  const { r, c } = project();
  r.git("tag", "v1.1.0", c[5]!);
  const { db } = await run(r.root, job("intent", 2));
  const range = currentRange({ root: r.root, db, git: runGit, cfg: normalise({}) }, LIM)!;
  assert.deepEqual([range.rule, range.from.tag, range.to.tag, range.to.pos], [2, "v1.0.0", "v1.1.0", 5]);
  assert.equal(getMeta(db, FOLDED), "5", "B, not the tip at 13");
});

// @req DATA-15
test("Tier 2 reads blobs through the reader its deps give (catBlobs by default)", async () => {
  const { r } = project();
  const asked: number[] = [];
  const { db } = await run(r.root, job("intent", 2), undefined, normalise({}), {
    readBlobs: (oids) => {
      asked.push(oids.length);
      return catBlobs(r.root, oids);
    },
  });
  assert.ok(asked.length > 0 && asked.every((n) => n > 0), "every blob read went through it");
  assert.notEqual(getMeta(db, FOLDED), null);
});

// @req DATA-15
test("Tier 2 checks the free disk space beside history.db before each piece: under 64 MB it stops as disk_full, with nothing scanned or folded", async () => {
  const { r } = project();
  let db: DatabaseSync | undefined;
  await assert.rejects(
    run(r.root, job("intent", 2), (d) => void (db = d), normalise({}), { freeBytes: () => MIN_FREE_BYTES - 1 }),
    (e: unknown) => e instanceof FillBlocked && classify(e) === "disk_full" && /disk/.test(e.message),
  );
  assert.equal(MIN_FREE_BYTES, 64 * 1024 * 1024);
  assert.equal(getMeta(db!, FOLDED), null);
  assert.deepEqual({ ...db!.prepare("select count(*) as n from scans").get() }, { n: 0 });
  // By default it asks the file system holding history.db (statfsSync); in memory there is no file to ask.
  const file = await run(r.root, job("intent", 2), undefined, normalise({}), {}, join(tmp(), "h.history.db"));
  assert.notEqual(getMeta(file.db, FOLDED), null);
  const free = freeBytesBeside(file.db);
  assert.ok(free !== null && free > 0, "a file's file system has room");
  assert.equal(freeBytesBeside(openHistory("/work/tier2-free", { path: null, filler: true }).db), null, "a database in memory has no file system");
  // Needing more than any disk holds, the default check (no freeBytes given) stops a file's fill, and never one in memory.
  const all = { minFreeBytes: Number.MAX_SAFE_INTEGER };
  await assert.rejects(run(r.root, job("intent", 2), undefined, normalise({}), all, join(tmp(), "h.history.db")), (e: unknown) => e instanceof FillBlocked && classify(e) === "disk_full");
  assert.notEqual(getMeta((await run(r.root, job("intent", 2), undefined, normalise({}), all)).db, FOLDED), null);
});

// @req DATA-15
test("with no main branch there is no range, and a Tier 2 job is done with nothing folded", async () => {
  const { r } = project();
  const { db } = await run(r.root, job("background", 2), undefined, normalise({ mainBranch: "nope" }));
  assert.equal(getMeta(db, FOLDED), null);
});

// @req DATA-14 QUAL-14
test("History's version is raised for the fold, so what slice 2's empty work marked done at Tier 2 is done again", () => {
  assert.equal(HISTORY_VERSION, 4, "4 (2.15): the fold writes symbol_changes and line_age (ARCH-45), so a fold made before is made again; the blobs it names are scanned again under HISTORY_SCAN_VERSION 5 (line hashes and ARCH-9's owner as each function's type), which SCAN_PASS names");
});
