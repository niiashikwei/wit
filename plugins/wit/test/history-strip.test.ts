// The timeline strip's rows (ARCH-28): its domain, columns and overview bucketed by pure functions, and the
// frames answer carrying the strip on the releases seed, read from Tier 0's rows alone.
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { test } from "node:test";
import { FRAMES_MAX } from "../src/analyze/history/evolution.ts";
import { OVERVIEW_COLS, overviewOf, STRIP_COLS, STRIP_MARKS, STRIP_SECTIONS, stripDomain, stripEnds, stripOf, stripSection } from "../src/analyze/history/strip.ts";
import { historyFill } from "../src/collect/filler.ts";
import { historyPath, openHistory } from "../src/core/history.ts";
import { answer, project } from "../src/surfaces/api.ts";
import { closeHistories } from "../src/surfaces/evolution.ts";
import { buildCached } from "./sim/build/scenario.ts";
import { defaultRange as truthRange, mainLine } from "./sim/lifecycle.ts";
import { releases } from "./sim/scenarios/releases.ts";

const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v));

// @req ARCH-28
test("the strip's domain runs from 10% of the range before A (never below the first commit) to the later of B and B₀; its columns are every commit up to STRIP_COLS, else buckets with A, B and B₀ always an end", () => {
  assert.deepEqual(stripDomain({ first: 0, from: 11, to: 21, b0: 24 }), { from: 10, to: 24 });
  assert.deepEqual(stripDomain({ first: 5, from: 6, to: 200, b0: 200 }), { from: 5, to: 200 }, "never below the first commit held");
  assert.deepEqual(stripDomain({ first: 0, from: 100, to: 101, b0: 90 }), { from: 99, to: 101 }, "a range of one commit still has a margin; B past B₀ ends it");
  assert.deepEqual(stripEnds({ from: 10, to: 14 }, [11, 13]), [10, 11, 12, 13, 14]);
  const big = stripEnds({ from: 0, to: 5_000 }, [1_234, 4_321, 9_999]);
  assert.ok(big.length <= STRIP_COLS + 3, `${big.length} columns`);
  assert.ok([0, 1_234, 4_321, 5_000].every((p) => big.includes(p)) && !big.includes(9_999), "A and B kept, a position outside the domain not");
  assert.deepEqual(big, [...big].sort((a, b) => a - b));
  assert.equal(new Set(big).size, big.length);
});

// @req ARCH-28
test("a changed file's section in the histogram: API, Data and Infra by path class, then tests, then code; the overview band buckets the whole horizon's files changed", () => {
  assert.deepEqual(["api/openapi.yaml", "db/migrations/001.sql", ".github/workflows/ci.yml", "src/a.test.ts", "src/a.ts", "README.md"].map(stripSection), ["api", "data", "infra", "tests", "code", "code"]);
  assert.deepEqual(STRIP_SECTIONS, ["code", "tests", "api", "data", "infra"]);
  assert.deepEqual(overviewOf([{ pos: 0, files: 2 }, { pos: 1, files: 1 }, { pos: 4, files: 3 }, { pos: 9, files: 5 }], 0, 4, 2), { bucket: 3, pos: [2, 4], n: [3, 3] });
  const wide = overviewOf([], 0, 19_999);
  assert.deepEqual([wide.pos.length <= OVERVIEW_COLS, wide.pos.at(-1), wide.n.every((n) => n === 0)], [true, 19_999, true]);
});

// @req ARCH-28 PRIV-8
test("on the releases seed the frames carry the strip: one column per commit from c10 to HEAD with its SHA, time, masked subject and files changed by section, every held tag, the overview, a deploy per release tag and a failed CI run's marker; within the frames' budget", async () => {
  const { dir, shas } = buildCached(releases);
  closeHistories();
  const path = historyPath(dir)!;
  for (const f of [path, `${path}-wal`, `${path}-shm`]) rmSync(f, { force: true });
  const p = project(dir, { db: ":memory:" });
  const ask = (name: string, args: Record<string, unknown> = {}) => answer(name, args, { root: dir, sdlcMinMs: 0 }) as Record<string, any>;
  ask("wit_evolution");
  await historyFill(dir);
  closeHistories();
  p.db.prepare("insert into ci_runs (id, workflow, at, duration_ms, conclusion, sha, attempt) values ('r1', 'ci', 1, 1, 'failure', ?, 1), ('r2', 'ci', 2, 1, 'success', ?, 1), ('r3', 'ci', 3, 1, 'failure', 'f00d', 1)").run(shas.c19!, shas.c20!);
  const frames = ask("wit_evolution_frames");
  const strip = frames.strip;
  const truth = truthRange(releases);
  const { pos } = mainLine(releases);
  const at = (id: string) => pos.get(id)!;
  assert.deepEqual([at(truth.from), at(truth.to)], [11, 21]);
  assert.deepEqual(strip.domain, { from: 10, to: 24 });
  assert.deepEqual(strip.cols.pos, [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]);
  assert.deepEqual(strip.cols.sha.slice(0, 2), [shas.c10!.slice(0, 12), shas.c11!.slice(0, 12)]);
  const c13 = strip.cols.pos.indexOf(13);
  assert.equal(strip.cols.subject[c13], "feat: tax reads invoices");
  assert.equal(strip.cols.t[c13], Math.round(releases.steps[13]!.at / 1000));
  // c13 changed src/billing/tax.ts and its test; a plain commit its work file and its test.
  assert.deepEqual(STRIP_SECTIONS.map((s) => strip.cols[s][c13]), [1, 1, 0, 0, 0]);
  assert.deepEqual(strip.tags.map((t: { name: string; pos: number }) => [t.name, t.pos]), [["v2.0.0", 2], ["v2.10.0", 8], ["v2.10.1", 11], ["v2.11.0", 17], ["v2.11.1", 21]]);
  assert.deepEqual(strip.horizon, { first: 0, b0: 24 });
  assert.equal(strip.overview.pos.at(-1), 24);
  assert.ok(strip.overview.n.reduce((a: number, b: number) => a + b, 0) > 0);
  const marks = strip.marks.map((m: { kind: string; pos: number }) => `${m.kind}@${m.pos}`);
  assert.ok(marks.includes("ci@19") && !marks.includes("ci@20"), "a failed run on c19, none for c20's success or a commit History doesn't hold");
  assert.ok(["deploy@2", "deploy@8", "deploy@11", "deploy@17", "deploy@21"].every((m) => marks.includes(m)), marks.join(" "));
  assert.ok(!/\bAda\b|ada@example/.test(JSON.stringify(strip)), "no author");
  assert.ok(bytes(frames) <= FRAMES_MAX);
});

// @req ARCH-28
test("the frames at their worst, strip included, fit FRAMES_MAX: 4,000 frame buckets beside a bucketed strip (no subjects), or a strip of a commit a column (its subjects at their longest) beside as many frames; the overview and STRIP_MARKS tags and markers in both", () => {
  const big = 99_999_999;
  const framesOf = (n: number) => ({ bucket: big, pos: Array(n).fill(big), sha: Array(n).fill("f".repeat(12)), held: Array(n).fill(big), opened: Array(n).fill(big), closed: Array(n).fill(big), events: Array(n).fill(big) });
  const c = STRIP_COLS + 3;
  const stripOf = (subject: string | null) => ({
    domain: { from: big, to: big }, bucket: big, cols: { pos: Array(c).fill(big), sha: Array(c).fill("f".repeat(12)), t: Array(c).fill(9_999_999_999), subject: Array(c).fill(subject), ...Object.fromEntries(STRIP_SECTIONS.map((s) => [s, Array(c).fill(big)])) },
    overview: { bucket: big, pos: Array(OVERVIEW_COLS).fill(big), n: Array(OVERVIEW_COLS).fill(big) }, horizon: { first: big, b0: big },
    tags: Array(STRIP_MARKS).fill({ name: "v".repeat(64), pos: big }), marks: Array(STRIP_MARKS).fill({ kind: "deploy", pos: big }),
  });
  const frame = { ready: true, reason: null, retry_after_s: null, readiness: "complete", inputs_version: "f".repeat(16), horizon: { filled: big, total: big }, head: { sha: "f".repeat(40), refsHash: "f".repeat(16), branch: "b".repeat(64), aheadOfMain: big }, range: {} };
  for (const worst of [{ ...frame, frames: framesOf(4_000), strip: stripOf(null) }, { ...frame, frames: framesOf(c), strip: stripOf("\\".repeat(72)) }]) assert.ok(bytes(worst) <= FRAMES_MAX, `${bytes(worst)} bytes`);
});

// @req ARCH-28
test("a strip bucketed past its columns: a bucket names its last commit with no subject, and counts every file changed in it", async () => {
  const { dir } = buildCached(releases);
  closeHistories();
  const path = historyPath(dir)!;
  for (const f of [path, `${path}-wal`, `${path}-shm`]) rmSync(f, { force: true });
  const p = project(dir, { db: ":memory:" });
  answer("wit_evolution", {}, { root: dir, sdlcMinMs: 0 });
  await historyFill(dir);
  closeHistories();
  const h = openHistory(dir)!;
  try {
    const one = stripOf(h.db, p.db, { from: 11, to: 21 }, { first: 0, b0: 24, tags: [] });
    const four = stripOf(h.db, p.db, { from: 11, to: 21 }, { first: 0, b0: 24, tags: [] }, 4);
    assert.ok(four.bucket > 1 && four.cols.subject.every((s) => s === null));
    assert.ok([11, 21, 24].every((x) => four.cols.pos.includes(x)));
    const total = (s: typeof one) => STRIP_SECTIONS.reduce((n, k) => n + s.cols[k].reduce((a, b) => a + b, 0), 0);
    assert.equal(total(four), total(one), "every change counted once, in the column ending at or after it");
  } finally {
    h.db.close();
  }
});
