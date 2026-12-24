// Each flag in a range (ARCH-26): introduced, reintroduced, worse (with worse since), carried or fixed,
// read from the fold's spans, with its blame (exact, bounded or pending) and the commit it names. The
// pure classifier over spans first; then the range items an answer is built from, over history.db and
// the overlay, checked against the range-truth oracle (test/sim/lifecycle.ts) on the default-range and
// releases seeds: every range ranges(s) names, read from the first commit and, for the default range,
// from A (bounded blame).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { lifecycles, type SpanRow, spansFor } from "../src/analyze/history/lifecycle.ts";
import { openHistory } from "../src/core/history.ts";
import { flagsNamed, rangeItems } from "../src/analyze/history/answer.ts";
import type { RangeItem } from "../src/analyze/history/summary.ts";
import { ingestGit } from "../src/collect/git.ts";
import { linkTasks } from "../src/collect/tasklink.ts";
import { ingestReports } from "../src/collect/testreports.ts";
import { DEFAULTS, loadConfig } from "../src/core/config.ts";
import { openStore } from "../src/core/store.ts";
import { counting, flagged, foldAll, prepared, RULES_CFG } from "./history-helpers.ts";
import { HOUR, Repo } from "./sdlc-helpers.ts";
import { buildCached } from "./sim/build/scenario.ts";
import { defaultRange, type RangeFinding, ranges, rangeTruth } from "./sim/lifecycle.ts";
import type { Scenario } from "./sim/scenario-types.ts";
import { rangeRule1 } from "./sim/scenarios/range-rule1.ts";
import { rangeRule2 } from "./sim/scenarios/range-rule2.ts";
import { rangeRule3 } from "./sim/scenarios/range-rule3.ts";
import { releases } from "./sim/scenarios/releases.ts";

const span = (fid: string, f: number, t: number | null, severity = 1, more: Partial<SpanRow> = {}): SpanRow => ({ fid, family: "complexity", rule: "cyclomatic", severity, attrs: "{}", f, t, ...more });
const brief = (A: number, B: number, spans: SpanRow[]) => lifecycles(spans, A, B).map((l) => [l.fid, l.class, l.at, l.severity, l.worseSince ?? null]);

// @req ARCH-26
test("a flag's class in (A, B] from its spans: a lifetime is spans joined end to start; introduced, reintroduced after a lifetime closed in the range, worse since its latest rise, carried, fixed at the commit that ended it; one held at neither end is none", () => {
  const spans = [
    span("new", 6, null),
    span("back", 1, 5), span("back", 7, null, 2), // held at A, closed at 5, back at 7
    span("back-old", 1, 2), span("back-old", 6, null), // closed at 2, before A: introduced again, not reintroduced
    span("worse", 0, 3), span("worse", 3, 6, 2), span("worse", 6, 8, 3), span("worse", 8, null, 3, { attrs: '{"file":1}' }),
    span("calm", 0, 6, 2), span("calm", 6, null, 1), // lower at B: carried
    span("fixed", 1, 3), span("fixed", 3, 7, 2),
    span("fixed2", 1, 5), span("fixed2", 5, 8, 2), // its lifetime runs on past A, then ends
    span("gone", 5, 6), // came and went inside the range
    span("later", 11, null), // after B
  ];
  assert.deepEqual(brief(4, 10, spans), [
    ["back", "reintroduced", 7, 2, null],
    ["back-old", "introduced", 6, 1, null],
    ["calm", "carried", 0, 1, null],
    ["fixed", "fixed", 7, 2, null],
    ["fixed2", "fixed", 8, 1, null],
    ["new", "introduced", 6, 1, null],
    ["worse", "worse", 0, 3, 6],
  ]);
  assert.deepEqual(brief(4, 4, spans), [["back", "carried", 1, 1, null], ["calm", "carried", 0, 2, null], ["fixed", "carried", 1, 2, null], ["fixed2", "carried", 1, 1, null], ["worse", "carried", 0, 2, null]], "A equal to B carries what holds there");
  assert.deepEqual(brief(2, 3, [span("edge", 3, null)]), [["edge", "introduced", 3, 1, null]], "opened at B");
  // A cycle the fold mints a new fid when it opens again with the same members: one flag, under its latest fid.
  const cycle = (fid: string, f: number, t: number | null, attrs: string) => span(fid, f, t, 1, { family: "cycles", rule: "file-cycle", attrs });
  const again = [cycle("s1", 1, 5, '{"members":[3,2]}'), cycle("s9", 7, null, '{"members":[2,3]}'), cycle("s4", 6, 8, '{"members":[2,4]}')];
  assert.deepEqual(brief(4, 10, again), [["s9", "reintroduced", 7, 1, null]], "s4 came and went inside the range");
  const mods = (fid: string, f: number, t: number | null) => span(fid, f, t, 1, { family: "cycles", rule: "module-cycle", attrs: '{"modules":["src/b","src/a"]}' });
  assert.deepEqual(brief(5, 10, [mods("m1", 1, 3), mods("m2", 6, 7), mods("m3", 8, null)]), [["m3", "reintroduced", 8, 1, null]], "m2 opened and closed inside the range");
  // Before any fold there is no module key: the file findings' spans alone.
  assert.deepEqual(spansFor(openHistory("/work/lifecycle-empty", { path: null, filler: true }).db, 0, 5), []);
});

// ---------------------------------------------------------------- against the oracle

type Seeded = { h: DatabaseSync; store: DatabaseSync; dir: string; pos: Map<string, number>; step: Map<string, string> };
const seeded = new Map<string, Promise<Seeded>>();
/** A seed built, its history.db read and folded from `base` (a step; the first commit by default), and its main store ingested. */
function seed(s: Scenario, base?: string): Promise<Seeded> {
  const key = `${s.name}@${base ?? ""}`;
  if (!seeded.has(key))
    seeded.set(
      key,
      (async () => {
        const { dir, shas } = buildCached(s);
        const h = await prepared(dir);
        const posOf = new Map((h.prepare("select sha, pos from commits_pos").all() as { sha: string; pos: number }[]).map((r) => [r.sha, r.pos]));
        const pos = new Map(Object.entries(shas).filter(([, sha]) => posOf.has(sha)).map(([id, sha]) => [id, posOf.get(sha)!]));
        const last = (h.prepare("select max(pos) as n from commits_pos").get() as { n: number }).n;
        // The repo's own wit.json: its layer rules are the fold's.
        foldAll(h, dir, base === undefined ? 0 : pos.get(base)!, last, false, loadConfig(dir));
        const store = openStore(":memory:");
        const cfg = { ...DEFAULTS, deploy: "tag:none-*" };
        ingestGit(store, dir, cfg);
        ingestReports(store, dir, cfg);
        linkTasks(store, dir);
        return { h, store, dir, pos, step: new Map(Object.entries(shas).map(([id, sha]) => [sha, id])) };
      })(),
    );
  return seeded.get(key)!;
}

/** A range item as the oracle states it: its class, blame step (with via), exactness, worse since, severity and subjects. */
const said = (x: Seeded, f: RangeItem) => ({
  class: f.class,
  blame: f.commit ? `${f.blame === "bounded" ? "≤ " : ""}${x.step.get(f.commit.sha)}${f.commit.via ? ` via ${x.step.get(f.commit.via)}` : ""}` : null,
  exact: f.blame === "exact",
  worseSince: f.worseSince ? x.step.get(f.worseSince) : undefined,
  severity: f.severity,
  event: f.event,
  subjects: [...f.subjects].sort(),
});
/** The oracle's finding as History can know it: a lifetime from at or below the lowest commit read is "at or before" that commit. */
const truth = (f: RangeFinding, base?: string) => ({
  class: f.class,
  blame: f.blame.exact ? `${f.blame.step}${f.blame.via ? ` via ${f.blame.via}` : ""}` : `≤ ${base}`,
  exact: f.blame.exact,
  worseSince: f.worseSince,
  severity: f.severity,
  event: f.event,
  subjects: [...f.subjects].sort(),
});
/** Each finding by its rule and subjects (an event by its commit too). */
const keyed = <T extends { event: boolean; subjects: string[]; blame: string | null }>(rule: string, t: T) => `${rule} ${t.subjects.join(",")}${t.event ? ` @${t.blame}` : ""}`;

// @req ARCH-26 DEF-6
test("the range items History builds equal the lifecycle oracle on the default-range and releases seeds: every range ranges(s) names, read from the first commit, and the default range read from A, its lifetimes from A bounded", async () => {
  let checked = 0;
  for (const s of [rangeRule1, rangeRule2, rangeRule3, releases] as Scenario[]) {
    const def = defaultRange(s);
    const reads: [string, string, string | undefined][] = [...ranges(s).map(([a, b]): [string, string, undefined] => [a, b, undefined]), [def.from, def.to, def.from]];
    for (const [from, to, base] of reads) {
      const x = await seed(s, base);
      const items = rangeItems({ history: x.h, store: x.store, root: x.dir }, { from: x.pos.get(from)!, to: x.pos.get(to)! }, { reading: false });
      const got = Object.fromEntries(items.map((f) => { const v = said(x, f); return [keyed(f.rule, v), v]; }));
      const want = Object.fromEntries(rangeTruth(s, from, to, base === undefined ? {} : { folded: base }).findings.map((f) => { const v = truth(f, base); return [keyed(f.rule, v), v]; }));
      assert.deepEqual(got, want, `${s.name} ${from}..${to}${base ? ` from ${base}` : ""}`);
      checked++;
    }
  }
  assert.ok(checked > 100, `${checked} ranges`);
});

// @req ARCH-26 PRIV-8 PERF-8
test("each range item names its commit with its AI mark, never an author: a trailer, a linked session with its confidence, a merge's side commits; an event at a merge via its side commit, one on a deleted file by its last path; blame pending past the fold", async () => {
  const r = new Repo();
  const T = Date.UTC(2026, 6, 1);
  const test1 = 'import assert from "node:assert/strict";\nimport { a } from "../src/a.ts";\nassert.ok(a);\n';
  r.commit("feat: a", { "src/a.ts": "export const a = 0;\n", "test/a.test.ts": test1 }, T);
  const ai = r.commit("feat: a is 1\n\nCo-Authored-By: Claude <noreply@anthropic.com>", { "src/a.ts": "export const a = 1;\n" }, T + HOUR);
  r.git("checkout", "-q", "-b", "side");
  const side = r.commit("feat: b\n\nCo-Authored-By: Claude <noreply@anthropic.com>", { "src/b.ts": "export const b = 0;\n" }, T + 2 * HOUR);
  r.git("checkout", "-q", "main");
  const m = r.merge("side", "merge side", T + 3 * HOUR);
  r.git("rm", "-q", "test/a.test.ts");
  const gone = r.commit("test: a's test goes", {}, T + 4 * HOUR);
  const linked = r.commit("feat: c", { "src/c.ts": "export const c = 0;\n" }, T + 5 * HOUR);
  const h = await prepared(r.root);
  const last = (h.prepare("select max(pos) as n from commits_pos").get() as { n: number }).n;
  foldAll(h, r.root, 0, last);
  const store = openStore(":memory:");
  ingestGit(store, r.root, { ...DEFAULTS, deploy: "tag:none-*" });
  store.prepare("insert into prompts (session, at, text, product) values ('s1', ?, 'add c', 'codex')").run(T + 5 * HOUR - 600_000);
  store.prepare("insert into runs (id, kind, name, session, started_at, outcome, trigger) values ('r1', 'tool', 'Write', 's1', ?, 'ok', ?)").run(T + 5 * HOUR - 500_000, `${r.root}/src/c.ts`);
  linkTasks(store, r.root);
  const c = counting(h);
  const items = rangeItems({ history: c.db, store, root: r.root }, { from: 0, to: last }, { reading: false });
  // PERF-8: every file is read at the range's ends alone, not at each event's commit (xl has 100,000 files at each).
  assert.deepEqual(c.reads.filter((p) => p !== 0 && p !== last), []);
  const by = (sha: string) => items.filter((f) => f.commit?.sha === sha || f.commit?.via === sha).map((f) => `${f.rule} ${f.subjects.join(",")} ${f.commit!.via === sha ? "via" : "at"} ${f.commit!.attribution.label} (${f.commit!.attribution.basis})`);
  assert.deepEqual(by(ai), ["no-test src/a.ts at AI (Claude Code) (trailer)"]);
  assert.deepEqual(by(side), ["no-test src/b.ts via AI (Claude Code) (via merge)"], "the merge's own mark, from its one side commit");
  assert.equal(items.find((f) => f.commit?.via === side)!.commit!.sha, m);
  assert.deepEqual(by(gone), ["tests.assertions-kept test/a.test.ts at no AI mark (null)"], "a deleted test named by its last path");
  assert.deepEqual(by(linked), ["no-red src/c.ts at AI (Codex CLI) (linked session)"], "the session seen making it, no failing test first");
  assert.ok(!/"Dev"|dev@example\.com|author/i.test(JSON.stringify(items)), "no author");
  // Folded only to the merge: a flag held at B past the fold has its blame pending.
  const h2 = await prepared(r.root);
  const mPos = (h2.prepare("select pos from commits_pos where sha = ?").get(m) as { pos: number }).pos;
  foldAll(h2, r.root, 0, mPos);
  h2.prepare("insert into finding_spans (fid, family, rule, severity, attrs_json, from_pos, to_pos) values ('late', 'complexity', 'cyclomatic', 1, ?, ?, null)").run(JSON.stringify({ file: 1, symbol: 1 }), mPos);
  const late = rangeItems({ history: h2, store, root: r.root }, { from: 0, to: last }, { reading: true }).find((f) => f.fid === "late")!;
  assert.deepEqual([late.class, late.blame, late.commit], ["introduced", "pending", null]);
});

// @req ARCH-26 PERF-8
test("flagsNamed: the flags held at B whose subjects name a path (with or without a trailing slash), read through those subjects' paths alone, never every file at B (100,000 on xl, on every focused read)", async () => {
  const { r, c } = flagged();
  const h = await prepared(r.root);
  const last = c.length - 1;
  foldAll(h, r.root, 0, last, false, RULES_CFG);
  const counted = counting(h);
  const seen = new Set<string>();
  // Each B: the flags held there differ (the hub, the cycles, the complex function, through two folder renames).
  for (let to = 1; to <= last; to++) {
    const held = rangeItems({ history: h, store: openStore(":memory:"), root: r.root }, { from: 0, to }, { reading: false }).filter((f) => !f.event && f.class !== "fixed");
    const names = [...new Set(held.flatMap((f) => f.subjects))];
    names.forEach((n) => seen.add(n));
    for (const n of names) for (const focus of [n, `${n}/`]) assert.deepEqual(flagsNamed(counted.db, { from: 0, to }, focus).sort(), held.filter((f) => f.subjects.includes(n)).map((f) => f.fid).sort(), `${focus} at ${to}`);
    assert.deepEqual(flagsNamed(counted.db, { from: 0, to }, "src/nowhere.ts"), []);
  }
  assert.ok(seen.size >= 5, `flags on several files and modules: ${[...seen]}`);
  assert.deepEqual(counted.reads, []);
});
