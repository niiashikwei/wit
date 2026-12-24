// History's summary (ARCH-27): one server-side ranking (`rankFindings`), the three-part headline, the
// range's label, and six fixed sections (Architecture, Design, Tests, API, Data, Infra) with A → B
// counts or "No change"; API, Data and Infra by path class, "by file"; the Tests section's coverage.
// The ranking is checked against the range-truth oracle (test/sim/lifecycle.ts), which works out the
// order rankFindings must give from a scenario's declarations alone. And every Code metric's time
// class (ARCH-29), one of four.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Attribution, headline, pathClass, rankFindings, type RangeItem, regressions, SECTIONS, summarize, type SummaryInput } from "../src/analyze/history/summary.ts";
import { CODE_METRICS, TIME_CLASSES, timeClassOf, timeLabel } from "../src/analyze/time-classes.ts";
import { DEFINITIONS } from "../src/core/definitions.ts";
import { defaultRange, mainLine, type RangeFinding, ranges, rangeTruth } from "./sim/lifecycle.ts";
import type { Scenario } from "./sim/scenario-types.ts";
import { rangeRule1 } from "./sim/scenarios/range-rule1.ts";
import { rangeRule2 } from "./sim/scenarios/range-rule2.ts";
import { rangeRule3 } from "./sim/scenarios/range-rule3.ts";
import { releases } from "./sim/scenarios/releases.ts";

const NONE: Attribution = { mark: "none", label: "no AI mark", basis: null };
const AI: Attribution = { mark: "ai", label: "AI (Claude Code)", basis: "trailer" };
const MIXED: Attribution = { mark: "mixed", label: "AI (Claude Code) in 1 of 10 side commits", basis: "via merge", sides: { marked: 1, of: 10 } };

let n = 0;
const item = (more: Partial<RangeItem> = {}): RangeItem => ({
  fid: `f${String(++n).padStart(3, "0")}`,
  class: "introduced",
  family: "complexity",
  rule: "cyclomatic",
  severity: 1,
  blame: "exact",
  event: false,
  subjects: ["src/a.ts"],
  commit: { sha: "a1b2c3d4e5f6a7b8c9d0", subject: "feat: a", attribution: NONE },
  ...more,
});
const end = (sha: string, tag: string | null = null) => ({ sha, tag });
const input = (more: Partial<SummaryInput> = {}): SummaryInput => ({
  range: { from: end("0".repeat(40), "v2.10.1"), to: end("f".repeat(40), "v2.11.1"), rule: 2, n: 10 },
  findings: [],
  commits: [],
  files: { a: [], b: [], changed: [] },
  coverage: { lines: { a: null, b: null }, changedCode: null },
  ...more,
});

// ---------------------------------------------------------------- rankFindings

// @req ARCH-27
test("rankFindings: introduced, reintroduced and worse; then carried; then fixed; then cycles and layer breaks first; then severity; then exact blame before bounded, bounded before pending", () => {
  const f = {
    fixedCycle: item({ class: "fixed", family: "cycles", rule: "file-cycle", severity: 3 }),
    carried: item({ class: "carried", severity: 3 }),
    newLow: item({ severity: 1 }),
    newHigh: item({ severity: 2 }),
    worseCycle: item({ class: "worse", family: "cycles", rule: "module-cycle" }),
    backBreak: item({ class: "reintroduced", family: "coupling", rule: "layer-break", blame: "bounded" }),
    newBreak: item({ family: "coupling", rule: "layer-break" }),
    event: item({ family: "tdd", rule: "no-test", event: true, severity: 2, blame: "pending" }),
    eventExact: item({ family: "tdd", rule: "no-test", event: true, severity: 2 }),
  };
  const ranked = rankFindings({ findings: Object.values(f) });
  const name = new Map(Object.entries(f).map(([k, v]) => [v.fid, k]));
  assert.deepEqual(ranked.map((r) => name.get(r.fid)), ["worseCycle", "newBreak", "backBreak", "newHigh", "eventExact", "event", "newLow", "carried", "fixedCycle"]);
  assert.deepEqual(ranked.map((r) => r.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  // Equal on every key: by fid, so the order is the same on every call.
  const ties = [item({ fid: "b" }), item({ fid: "a" })];
  assert.deepEqual(rankFindings({ findings: ties }).map((r) => r.fid), ["a", "b"]);
  assert.deepEqual(regressions(ranked).map((r) => name.get(r.fid)), ["worseCycle", "newBreak", "backBreak", "newHigh", "eventExact", "event", "newLow"], "only=new: the regressions, in rank order");
});

/** The oracle's findings as the server's range items: one per declared finding, its blame exact or bounded. */
const asItems = (fs: RangeFinding[]): RangeItem[] =>
  fs.map((f) => item({ fid: f.id, class: f.class, family: f.family, rule: f.rule, severity: f.severity, blame: f.blame.exact ? "exact" : "bounded", event: f.event, subjects: f.subjects }));

// @req ARCH-27 DEF-6
test("the server's order equals the lifecycle oracle's on the releases and default-range seeds: every range checked, read from the first commit and from A", () => {
  let checked = 0;
  for (const s of [releases, rangeRule1, rangeRule2, rangeRule3] as Scenario[]) {
    const def = defaultRange(s);
    const { steps } = mainLine(s);
    for (const [from, to] of [[def.from, def.to] as [string, string], ...ranges(s)]) {
      for (const folded of [steps[0]!.id, from]) {
        const truth = rangeTruth(s, from, to, { folded });
        const got = rankFindings({ findings: asItems(truth.findings) }).map((r) => r.fid);
        // Each tier of equal rank is its ids in any order.
        let at = 0;
        for (const tier of truth.order) {
          assert.deepEqual(got.slice(at, at + tier.length).sort(), tier, `${s.name} ${from}..${to} read from ${folded}`);
          at += tier.length;
        }
        assert.equal(at, got.length);
        checked++;
      }
    }
  }
  assert.ok(checked > 100, `${checked} ranges`);
  // The releases seed's v2.11 by hand: the billing cycle, then the four TDD breaks, then the carried api cycle.
  const v211 = rankFindings({ findings: asItems(rangeTruth(releases, "c11", "c21").findings) }).map((r) => r.fid);
  assert.deepEqual([v211[0], v211.slice(1, 5).sort(), v211[5]], ["k-billing", ["e-c14", "e-c15", "e-c18", "e-c19"], "k-api"]);
});

// ---------------------------------------------------------------- the headline

// @req ARCH-27
test("the headline's first part is the net direction with the number fixed: more added than fixed, more fixed than added, as many, or none", () => {
  const net = (fs: RangeItem[]) => headline(input({ findings: fs })).net;
  const added = [item(), item({ class: "reintroduced" }), item({ event: true, family: "tdd", rule: "no-test" })];
  assert.equal(net([...added, item({ class: "fixed" }), item({ class: "carried" }), item({ class: "worse" })]), "v2.10.1 → v2.11.1: 2 more flags than were fixed");
  assert.equal(net([item(), item({ class: "fixed" })]), "v2.10.1 → v2.11.1: as many flags fixed as added (1)");
  assert.equal(net([item({ class: "fixed" }), item({ class: "fixed" }), item()]), "v2.10.1 → v2.11.1: 1 more flag fixed than added");
  assert.equal(net([item({ class: "fixed" }), item({ class: "fixed" }), item({ class: "fixed" })]), "v2.10.1 → v2.11.1: 3 more flags fixed than added");
  assert.equal(net([item(), item({ class: "carried" })]), "v2.10.1 → v2.11.1: 1 more flag than were fixed");
  assert.equal(net([item({ class: "carried" })]), "v2.10.1 → v2.11.1: no flags added or fixed");
  // An end with no tag is named by its short SHA.
  assert.equal(headline(input({ range: { from: end("a".repeat(40)), to: end("b".repeat(40)), rule: null, n: 3 } })).net, "aaaaaaa → bbbbbbb: no flags added or fixed");
});

// @req ARCH-27
test("the headline's second part is the top story: the first regression by rank (else the first fix), in words, with its commit and blame", () => {
  const story = (fs: RangeItem[]) => headline(input({ findings: fs })).story;
  const sha = "a1b2c3d4e5f6a7b8c9d0";
  assert.equal(story([item(), item({ family: "cycles", rule: "module-cycle", subjects: ["src/api", "src/store"] })]), "a cycle between src/api and src/store introduced in a1b2c3d");
  assert.equal(story([item({ family: "cycles", rule: "file-cycle", subjects: ["a.ts", "b.ts", "c.ts"], class: "reintroduced" })]), "a cycle through a.ts, b.ts and c.ts reintroduced in a1b2c3d");
  assert.equal(story([item({ class: "worse", worseSince: "9".repeat(40), severity: 3 })]), "complexity over 10 in src/a.ts worse since 9999999");
  assert.equal(story([item({ class: "carried" }), item({ class: "fixed", family: "coupling", rule: "layer-break", subjects: ["src/ui/x.ts", "src/db/y.ts"] })]), "a layer break from src/ui/x.ts to src/db/y.ts fixed in a1b2c3d");
  assert.equal(story([item({ blame: "bounded" })]), "complexity over 10 in src/a.ts introduced at or before a1b2c3d");
  assert.equal(story([item({ blame: "pending", commit: null })]), "complexity over 10 in src/a.ts introduced (blame pending)");
  assert.equal(story([item({ commit: { sha, via: "c".repeat(40), subject: null, attribution: NONE } })]), "complexity over 10 in src/a.ts introduced in a1b2c3d (via merge of ccccccc)");
  assert.equal(story([item({ class: "carried" })]), null, "nothing new and nothing fixed: no story");
  // Each rule has its words; one without any is named by its rule.
  const words = [
    ["hub", "a hub at src/a.ts"],
    ["no-test", "code changed with no test in src/a.ts"],
    ["test-after", "a test that came after its code in src/a.ts"],
    ["no-red", "no failing test before the code change in src/a.ts"],
    ["large-file", "new code piled into a large file in src/a.ts"],
    ["tests.assertions-kept", "assertions removed in src/a.ts"],
    ["tests.not-skipped", "tests skipped in src/a.ts"],
    ["something-new", "something-new in src/a.ts"],
  ];
  for (const [rule, said] of words) assert.equal(story([item({ rule })]), `${said} introduced in a1b2c3d`, rule);
  assert.equal(story([item({ family: "cycles", rule: "file-cycle", subjects: ["a.ts"] })]), "a cycle through a.ts introduced in a1b2c3d");
});

// @req ARCH-27 PRIV-8
test("the headline's third part is attribution as a rate with its base, left out when either side has fewer than 5 commits; mixed merges are counted apart, never compared", () => {
  const commit = (i: number, attribution: Attribution) => ({ pos: i, sha: `${String(i).padStart(2, "0")}${"0".repeat(38)}`, subject: `change ${i}`, attribution });
  const commits = [...Array.from({ length: 5 }, (_, i) => commit(i, AI)), ...Array.from({ length: 10 }, (_, i) => commit(5 + i, NONE)), commit(15, MIXED), commit(16, MIXED)];
  const on = (i: number, more: Partial<RangeItem> = {}) => item({ commit: { sha: commits[i]!.sha, subject: null, attribution: commits[i]!.attribution }, ...more });
  // 2 flags in AI-marked commits, 2 in others, 1 in a mixed merge (not compared), and a fix and a carried flag (no new flag).
  const findings = [on(0), on(1, { event: true, family: "tdd", rule: "no-test" }), on(5), on(6, { class: "reintroduced" }), on(15), on(7, { class: "fixed" }), on(8, { class: "carried" }), on(9, { class: "worse" })];
  const h = headline(input({ findings, commits }));
  assert.equal(h.attribution, "0.4 flags per AI-marked commit vs 0.2 per other commit (5 AI-marked commits and 10 others; 2 mixed merges not compared)");
  assert.equal(h.text, `${h.net}; ${h.story}; ${h.attribution}`);
  // Fewer than 5 on either side: no rate at all, so never one without its base.
  for (const few of [commits.slice(1), commits.filter((_, i) => i < 5 || i >= 11)]) {
    const g = headline(input({ findings, commits: few }));
    assert.equal(g.attribution, null);
    assert.equal(g.text, `${g.net}; ${g.story}`);
  }
  const plain = headline(input({ findings: findings.slice(0, 4), commits: commits.slice(0, 15) }));
  assert.match(plain.attribution!, /per AI-marked commit vs .* per other commit \(5 AI-marked commits and 10 others\)$/);
  // Whenever a rate is given, its base is beside it.
  for (let k = 0; k <= commits.length; k++) {
    const a = headline(input({ findings, commits: commits.slice(0, k) })).attribution;
    if (a !== null) assert.match(a, /\(\d+ AI-marked commits and \d+ others/);
  }
  assert.equal(headline(input({ findings: [item({ class: "carried" })] })).text, "v2.10.1 → v2.11.1: no flags added or fixed");
});

// ---------------------------------------------------------------- sections

// @req ARCH-27
test("six fixed sections in order, each with its A → B count or No change: Architecture (cycles, coupling), Design (complexity, SOLID), Tests (TDD and guardrail events)", () => {
  assert.deepEqual(SECTIONS.map((s) => s.title), ["Architecture", "Design", "Tests", "API", "Data", "Infra"]);
  const findings = [
    item({ family: "cycles", rule: "file-cycle", class: "carried" }),
    item({ family: "coupling", rule: "layer-break" }),
    item({ family: "coupling", rule: "hub", class: "fixed" }),
    item({ family: "cycles", rule: "module-cycle", class: "worse" }),
    item({ class: "carried" }),
    item({ family: "solid", rule: "large-file", event: true }),
    item({ family: "tdd", rule: "no-test", event: true }),
    item({ family: "tests", rule: "tests.assertions-kept", event: true }),
  ];
  const s = summarize(input({ findings }));
  const by = Object.fromEntries(s.sections.map((x) => [x.id, x]));
  assert.deepEqual([by.architecture!.a, by.architecture!.b, by.architecture!.change], [3, 3, "3 → 3"], "a fixed and an introduced: the same count, but changed");
  assert.deepEqual(by.architecture!.items.map((i) => i.rule), ["layer-break", "module-cycle", "file-cycle", "hub"], "in rank order");
  assert.deepEqual([by.design!.a, by.design!.b, by.design!.events, by.design!.change], [1, 1, 1, "1 → 1"]);
  assert.deepEqual([by.tests!.a, by.tests!.b, by.tests!.events, by.tests!.change], [0, 0, 2, "0 → 0"]);
  const quiet = summarize(input({ findings: [item({ class: "carried" })] }));
  assert.deepEqual(quiet.sections.map((x) => x.change), ["No change", "No change", "No change", "No change", "No change", "No change"]);
  assert.deepEqual(quiet.sections.map((x) => x.a), [0, 1, 0, 0, 0, 0]);
  assert.deepEqual(s.findings.map((f) => f.rank), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(s.findings.map((f) => f.section), ["architecture", "architecture", "design", "tests", "tests", "architecture", "design", "architecture"]);
  assert.throws(() => summarize(input({ findings: [item({ family: "astrology" })] })), /No section for family astrology/);
});

// @req ARCH-27
test("API, Data and Infra come from path classes, by file: openapi.*; migrations/, *.sql, schema.prisma; .github/workflows, Dockerfile, compose", () => {
  const cls = {
    api: ["openapi.yaml", "api/openapi.json", "docs/openapi.yml"],
    data: ["migrations/001_init.sql", "db/migrations/002.ts", "queries/report.sql", "prisma/schema.prisma"],
    infra: [".github/workflows/ci.yml", "Dockerfile", "web/Dockerfile.dev", "app.Dockerfile", "docker-compose.yml", "compose.yaml", "docker-compose.prod.yml"],
    none: ["src/a.ts", "README.md", "openapi-notes.md", "src/sql.ts", "workflows/ci.yml", "Dockerfiles/README"],
  };
  for (const [want, paths] of Object.entries(cls)) for (const p of paths) assert.equal(pathClass(p), want === "none" ? null : want, p);
  const at = (sha: string) => ({ sha, subject: "chore: infra token=abcdef0123456789abcdef", attribution: AI });
  const s = summarize(
    input({
      files: {
        a: ["src/a.ts", "Dockerfile", "migrations/001.sql", "openapi.yaml"],
        b: ["src/a.ts", "Dockerfile", "compose.yaml", "migrations/001.sql", "migrations/002.sql", "openapi.yaml"],
        changed: [
          { path: "compose.yaml", change: "added", ...at("1".repeat(40)) },
          { path: "Dockerfile", change: "modified", ...at("2".repeat(40)) },
          { path: "migrations/002.sql", change: "added", ...at("3".repeat(40)) },
          { path: "src/a.ts", change: "modified", ...at("4".repeat(40)) },
        ],
      },
    }),
  );
  const by = Object.fromEntries(s.sections.map((x) => [x.id, x]));
  assert.deepEqual([by.infra!.a, by.infra!.b, by.infra!.change, by.infra!.byFile], [1, 2, "1 → 2", true]);
  assert.deepEqual(by.infra!.files!.map((f) => [f.path, f.change, f.sha.slice(0, 1)]), [["compose.yaml", "added", "1"], ["Dockerfile", "modified", "2"]]);
  assert.equal(by.infra!.files![0]!.subject, "chore: infra token=[masked]");
  assert.equal(by.infra!.files![0]!.attribution.label, "AI (Claude Code)");
  assert.deepEqual([by.data!.a, by.data!.b, by.data!.change], [1, 2, "1 → 2"]);
  assert.deepEqual([by.api!.a, by.api!.b, by.api!.change, by.api!.files], [1, 1, "No change", []]);
  // A file of a class changed with the count the same still changed.
  const edited = summarize(input({ files: { a: ["Dockerfile"], b: ["Dockerfile"], changed: [{ path: "Dockerfile", change: "modified", ...at("2".repeat(40)) }] } }));
  assert.equal(edited.sections.find((x) => x.id === "infra")!.change, "1 → 1");
  assert.equal(by.architecture!.byFile, false);
});

// @req ARCH-27
test("the Tests section carries coverage.lines A → B, each as of the report at or before its end, and coverage.changedCode with its provenance; not measured, never 0, with no report", () => {
  const tests = (c: SummaryInput["coverage"]) => summarize(input({ coverage: c })).sections.find((x) => x.id === "tests")!.coverage!;
  const t = tests({ lines: { a: { value: 0.8, sha: "a".repeat(40), before: 0 }, b: { value: 0.85, sha: "b".repeat(40), before: 3 } }, changedCode: { value: 0.7, sha: "b".repeat(40), before: 3 } });
  assert.deepEqual(t.lines, {
    a: { value: 0.8, label: "as of the report at A (aaaaaaa)" },
    b: { value: 0.85, label: "as of the report at or before B: from bbbbbbb, 3 commits before B" },
  });
  assert.deepEqual(t.changedCode, { value: 0.7, label: "(A, B], from bbbbbbb, 3 commits before B" });
  const none = tests({ lines: { a: null, b: { value: 0.5, sha: "b".repeat(40), before: 1 } }, changedCode: null });
  assert.deepEqual(none.lines.a, { value: null, label: "not measured at A" });
  assert.equal(none.lines.b.label, "as of the report at or before B: from bbbbbbb, 1 commit before B");
  assert.deepEqual(none.changedCode, { value: null, label: "not measured" });
  assert.deepEqual(tests({ lines: { a: null, b: null }, changedCode: { value: 0.9, sha: "c".repeat(40), before: 0 } }).changedCode, { value: 0.9, label: "(A, B], from the report at B (ccccccc)" });
  // Coverage that moved is a change in the section even with no flag.
  assert.equal(summarize(input({ coverage: { lines: { a: { value: 0.8, sha: "a".repeat(40), before: 0 }, b: { value: 0.85, sha: "b".repeat(40), before: 0 } }, changedCode: null } })).sections[2]!.change, "0 → 0");
});

// @req ARCH-27 ARCH-25
test("an answer echoes its range with its label: the default range's by its rule (rangeLabel), a range picked by name or commit as its ends", () => {
  const r = summarize(input()).range;
  assert.deepEqual(r, { from: { sha: "0".repeat(40), tag: "v2.10.1" }, to: { sha: "f".repeat(40), tag: "v2.11.1" }, rule: 2, label: "What v2.11 shipped (v2.10.1 → v2.11.1, 10 commits)" });
  assert.equal(summarize(input({ range: { from: end("0".repeat(40), "v2.11.1"), to: end("f".repeat(40)), rule: 1, n: 12 } })).range.label, "Since v2.11.1: 12 unreleased commits");
  assert.equal(summarize(input({ range: { from: end("0".repeat(40)), to: end("f".repeat(40)), rule: 3, n: 50 } })).range.label, "Last 50 commits");
  assert.equal(summarize(input({ range: { from: end("0".repeat(40), "v2.10.0"), to: end("f".repeat(40)), rule: null, n: 1 } })).range.label, "v2.10.0 → fffffff (1 commit)");
  assert.equal(summarize(input({ range: { from: end("0".repeat(40)), to: end("f".repeat(40), "v3.0.0"), rule: null, n: 7 } })).range.label, "0000000 → v3.0.0 (7 commits)");
  const s = summarize(input({ findings: [item()] }));
  assert.equal(s.headline.text, headline(input({ findings: [item()] })).text);
});

// ---------------------------------------------------------------- time classes

// @req ARCH-29
test("every Code metric is in exactly one of four time classes, each a metric the glossary defines, with its label", () => {
  const ids = new Set(DEFINITIONS.map((d) => d.id));
  const seen = new Map<string, string>();
  for (const [cls, list] of Object.entries(TIME_CLASSES)) {
    for (const id of list) {
      assert.ok(ids.has(id), `${id} is defined`);
      assert.ok(!seen.has(id), `${id} is in ${seen.get(id)} and ${cls}`);
      seen.set(id, cls);
    }
  }
  const missing = CODE_METRICS.filter((id) => !seen.has(id));
  assert.deepEqual(missing, [], "a Code metric with no time class");
  assert.ok(CODE_METRICS.length >= 30, `${CODE_METRICS.length} Code metrics`);
  for (const id of ["dora.deployFrequency", "dora.leadTime", "dora.changeFailureRate", "dora.timeToRestore", "ci.buildDuration", "ci.buildSuccess", "git.commitsToMain", "tests.flaky", "guardrails.ok", "ai.rework", "ai.commitShare"]) assert.equal(timeClassOf(id), "global", id);
  assert.deepEqual(["arch.cycles", "coverage.lines", "tests.failingShare", "coverage.changedCode", "code.patchCoverage"].map(timeClassOf), ["structural", "asOf", "asOf", "window", "window"]);
  assert.equal(timeClassOf("tokens.total"), null, "not a Code metric");
  assert.deepEqual(
    (["structural", "asOf", "window", "global"] as const).map((c) => timeLabel(c, { global: "the last 30 days" })),
    ["A → B", "as of the report at or before A / B", "(A, B], from the report at or before B", "Not per commit: shown for the last 30 days"],
  );
});
