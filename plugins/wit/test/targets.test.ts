// Targets: what "good" means for this project, scored, and grading the health metrics they cover (TARGET-1..4).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { attainment, defaultTargetsFile, initTargets, loadProfile, type Measures, parseProfile, parseYaml, scoreTargets, TARGETS } from "../src/core/targets.ts";
import { measures, targetsWorkedOut, targetsReport } from "../src/analyze/targets.ts";
import { health } from "../src/analyze/health.ts";
import { openStore } from "../src/core/store.ts";
import { project, TOOLS } from "../src/surfaces/api.ts";
import { tmp } from "./sdlc-helpers.ts";
import { LEGACY_DIR } from "../src/core/paths.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 1);
const M = (o: Partial<Measures> = {}): Measures => ({
  tdd: { testFirstRate: 0.9, redGreenRate: 0.3, verifiedRate: null },
  design: { filesPerCommit: 4, newFileShare: 0.3, largeFileGrowth: 0.5, survivalAi: 0.9 },
  testTouchAi: 0.5, cacheHit: 0.7, spend: 30, days: 30, costPerPrompt: 0.2, toolErrorRate: 0.1, ...o,
});

// @req TARGET-1
test("the targets file is a small YAML subset; every problem names its line", () => {
  assert.deepEqual(parseYaml("# c\ncache_hit:  # why\n  target: 0.9\n  weight: 2\nmonthly_spend: 400\nname: 'x # y'\nflag: true\nq: \"a\"\n"), { cache_hit: { target: 0.9, weight: 2 }, monthly_spend: 400, name: "x # y", flag: true, q: "a" });
  assert.throws(() => parseYaml("- a"), /line 1: lists/);
  assert.throws(() => parseYaml("a b"), /line 1: expected/);
  assert.throws(() => parseYaml("  target: 1"), /line 1: indented line with no section/);
  assert.throws(() => parseYaml("a:\n  b:\n"), /line 2: only one level/);
  assert.throws(() => parseYaml("a: 1\n  b: 2"), /line 2: indented/);
});

// @req TARGET-1
test("a profile: the file's targets, warnings for unknown ones, the defaults with no file or a broken one", () => {
  const p = parseProfile("cache_hit: 0.9\nmonthly_spend:\n  target: 400\n  weight: 3\ncost_per_prompt:\n  weight: 2\nnope: 1\ntdd_test_first:\n  target: x\n");
  assert.deepEqual(p.targets.map((t) => [t.def.id, t.target, t.weight]), [["cache_hit", 0.9, 1], ["monthly_spend", 400, 3], ["tdd_test_first", 0.8, 3]]);
  assert.match(p.warnings.join("\n"), /unknown target "nope"/);
  assert.match(p.warnings.join("\n"), /"cost_per_prompt" needs a numeric target/);
  const none = parseProfile(null);
  assert.equal(none.from, null);
  assert.equal(none.targets.length, TARGETS.filter((t) => t.defaultTarget !== null).length);
  const bad = parseProfile("- x");
  assert.equal(bad.targets.length, none.targets.length);
  assert.match(bad.warnings[0]!, /using the default targets/);
});

// @req TARGET-1
test("the project's file is .claude/wit/goals.yml, else the legacy folder's goals.yml; init writes it only when missing", () => {
  const root = tmp();
  assert.equal(loadProfile(root).from, null);
  mkdirSync(join(root, LEGACY_DIR));
  writeFileSync(join(root, LEGACY_DIR, "goals.yml"), "cache_hit: 0.5\n");
  assert.equal(loadProfile(root).from, join(LEGACY_DIR, "goals.yml"));
  assert.deepEqual(initTargets(root).written, true);
  assert.equal(loadProfile(root).from, join(".claude", "wit", "goals.yml"));
  assert.equal(readFileSync(join(root, ".claude", "wit", "goals.yml"), "utf8"), defaultTargetsFile());
  assert.equal(initTargets(root).written, false);
  assert.match(defaultTargetsFile(), /# monthly_spend:\n#   target: 400/);
  assert.equal(parseProfile(defaultTargetsFile()).warnings.length, 0, "the written file reads back cleanly");
});

// @req TARGET-2 DEF-6
test("each target is scored by how much of it is reached: met, close, missed or no data", () => {
  assert.equal(attainment(0.4, 0.8, "higher"), 0.5);
  assert.equal(attainment(1, 0, "higher"), 1);
  assert.equal(attainment(10, 5, "lower"), 0.5);
  assert.equal(attainment(3, 5, "lower"), 1);
  const r = scoreTargets(parseProfile("tdd_test_first: 0.8\ntdd_red_green: 0.6\ntests_verified: 0.9\ncache_hit: 0.8\nmonthly_spend: 40\n"), M(), M({ cacheHit: 0.5 }));
  assert.deepEqual(r.targets.map((t) => t.status), ["met", "missed", "no-data", "close", "met"]);
  assert.deepEqual([r.met, r.measured, r.total], [2, 4, 5]);
  assert.equal(r.targets.find((t) => t.id === "cache_hit")!.previous, 0.5);
  // On the 0-to-100 scale its definition (targets.score) gives, as health.score is.
  assert.ok(r.score! > 70 && r.score! < 90, String(r.score));
  assert.equal(scoreTargets(parseProfile("tests_verified: 0.9"), M(), null).score, null);
  for (const t of TARGETS) t.value(M({ spend: null, days: 0 }));
  assert.equal(TARGETS.find((t) => t.id === "monthly_spend")!.value(M({ spend: 10, days: 15 })), 20);
});

// @req TARGET-2
test("the measures come from the sessions, git and usage of the window; unpriced spend is never $0", () => {
  const db = openStore(":memory:");
  db.prepare("insert into commits (sha, at, authored_at, ai, tests) values ('a', ?, ?, 1, 1), ('b', ?, ?, 1, 0)").run(NOW - DAY, NOW - DAY, NOW - DAY, NOW - DAY);
  db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values ('s', 'm', ?, 'claude-sonnet-4-5', 100, 10, 300)").run(NOW - DAY);
  db.prepare("insert into prompts (session, at, text) values ('s', ?, 'hi'), ('s', ?, 'more')").run(NOW - DAY, NOW - DAY + 1);
  db.prepare("insert into runs (id, kind, name, session, started_at, outcome) values ('r1', 'tool', 'Read', 's', ?, 'ok'), ('r2', 'tool', 'Read', 's', ?, 'error')").run(NOW - DAY, NOW - DAY);
  const m = measures(db, "/nowhere", NOW - 30 * DAY, NOW, [{ at: NOW - DAY, tdd: { episodes: 2, testFirst: 1, redFirst: 1, verified: 2, refactors: 0 } }, { at: NOW - DAY }]);
  assert.deepEqual([m.testTouchAi, m.cacheHit, m.toolErrorRate, m.days, m.tdd.testFirstRate], [0.5, 0.75, 0.5, 30, 0.5]);
  assert.ok(m.spend! > 0 && m.costPerPrompt === m.spend! / 2);
  db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values ('s', 'x', ?, 'mystery-model', 100, 10, 0)").run(NOW - 40 * DAY);
  const old = measures(db, "/nowhere", NOW - 60 * DAY, NOW - 30 * DAY, []);
  assert.deepEqual([old.spend, old.costPerPrompt, old.testTouchAi, old.cacheHit, old.toolErrorRate], [null, null, null, 0, null]);
  const r = targetsReport(db, "/nowhere", NOW);
  assert.match(r.sentence, /^\d of \d targets met \(\d not measured yet\)\.$/);
  assert.equal(targetsReport(openStore(":memory:"), "/nowhere", NOW).sentence, "No target has data yet.");
  const root = tmp();
  mkdirSync(join(root, ".claude", "wit"), { recursive: true });
  writeFileSync(join(root, ".claude", "wit", "goals.yml"), "cache_hit: 0.5\n");
  assert.equal(targetsReport(db, root, NOW).sentence, "1 of 1 targets met.");
});

// @req TARGET-2 PROD-9
test("the TDD targets judge each edit by its path in the project, so a test folder inside it counts as tests", () => {
  const root = tmp();
  mkdirSync(join(root, ".claude", "wit"), { recursive: true });
  writeFileSync(join(root, ".claude", "wit", "goals.yml"), "tdd_test_first: 0.8\n");
  const db = openStore(":memory:");
  db.prepare("insert into prompts (session, at, text) values ('s', ?, 'change a')").run(NOW - DAY);
  const run = db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger) values (?, 'tool', ?, 's', ?, 5, ?, ?)");
  // A test helper (a test by its folder alone) fails first, then the source change makes it pass.
  run.run("e1", "Edit", NOW - DAY + 1000, "ok", join(root, "test", "helpers.ts"));
  run.run("e2", "Bash", NOW - DAY + 2000, "error", "npm test");
  run.run("e3", "Edit", NOW - DAY + 3000, "ok", join(root, "src", "a.ts"));
  run.run("e4", "Bash", NOW - DAY + 4000, "ok", "npm test");
  const r = targetsReport(db, root, NOW);
  assert.equal(r.sentence, "1 of 1 targets met.", "test-first: the helper was the failing test");
});

// @req TARGET-3
test("a target grades the health metric it covers in place of the default threshold", () => {
  const db = openStore(":memory:");
  const x = {
    dora: { frequency: { perWeek: 0, band: null }, leadTime: { p50: null, band: null }, failureRate: { rate: null, band: null }, restore: { p50: null, band: null }, deploys: 0, ci: { passRate: null, runs: 0 } },
    tasks: { totals: { tasks: 10, corrected: 0, cacheHit: 0.3 } },
    quality: { rework: { ai: { rate: 0.1 } }, process: { toolErrorRate: 0.01 }, efficiency: { contextPerReply: null }, changedCoverage: { lines: null } },
    tests: { node: { tests: 0, passed: 0, failed: 0, flaky: 0, coverage: null } },
    pipeline: { runs: 0, stopped: 0, failRate: null },
    ghOn: false,
  } as any;
  const metric = (h: any, id: string) => h.stages.flatMap((s: any) => s.metrics).find((m: any) => m.id === id);
  const before = health(db, "7d", NOW, x);
  const r = scoreTargets(parseProfile("cache_hit: 0.3\nai_survival: 0.95\ntool_errors: 0.001\ntests_verified: 0.9\n"), M({ cacheHit: 0.3, design: { ...M().design, survivalAi: 0.9 }, toolErrorRate: 0.01 }), null);
  const after = health(db, "7d", NOW, { ...x, targets: r.targets });
  assert.notEqual(metric(before, "tokens.cacheHitRate").status, "good");
  assert.deepEqual([metric(after, "tokens.cacheHitRate").status, metric(after, "tokens.cacheHitRate").target], ["good", "your target: input served from cache ≥ 30%"]);
  assert.equal(metric(after, "ai.rework").status, "warn", "90% survival against 95% is close");
  assert.equal(metric(after, "process.toolErrorRate").status, "bad");
  assert.match(metric(after, "process.toolErrorRate").target, /≤ 0%/);
});

// @req TARGET-4
test("the Overview's headline and the targets tool score against your targets", () => {
  const root = tmp();
  const p = project(root, { db: ":memory:", projectsDir: tmp() });
  const o = TOOLS.find((t) => t.name === "wit_overview")!.run(p, {}, NOW) as any;
  assert.deepEqual(Object.keys(o.targets), ["met", "measured", "total", "score", "sentence", "missed"]);
  const t = TOOLS.find((x) => x.name === "wit_targets")!.run(p, { days: 7 }, NOW) as any;
  assert.equal(t.days, 7);
  assert.equal(TOOLS.find((x) => x.name === "wit_targets_init")!.run(p, {}, NOW) && existsSync(join(root, ".claude", "wit", "goals.yml")), true);
  const h = TOOLS.find((x) => x.name === "wit_health")!.run(p, {}, NOW) as any;
  assert.ok(Array.isArray(h.stages));
});

// @req PERF-5 TARGET-4
test("a range change asks Overview and health at once, and they work the targets out once; a changed target works them out again", () => {
  const root = tmp();
  const p = project(root, { db: ":memory:", projectsDir: tmp() });
  p.db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values ('s', 'm', ?, 'claude-sonnet-4-5', 100, 10, 50)").run(NOW - DAY);
  const run = (name: string, input: Record<string, unknown>, now = NOW) => TOOLS.find((t) => t.name === name)!.run(p, input, now) as any;
  const before = targetsWorkedOut();
  const o = run("wit_overview", { range: "90d" });
  run("wit_health", { range: "90d" }, NOW + 1000);
  run("wit_targets", {}, NOW + 2000);
  assert.equal(targetsWorkedOut() - before, 1, "once for all three");
  assert.equal(o.targets.sentence, targetsReport(p.db, root, NOW).sentence, "the same report as worked out afresh");
  mkdirSync(join(root, ".claude", "wit"), { recursive: true });
  writeFileSync(join(root, ".claude", "wit", "goals.yml"), "cache_hit: 0.1\n");
  assert.equal(run("wit_overview", { range: "90d" }, NOW + 3000).targets.sentence, "1 of 1 targets met.", "an edited target counts at once");
  assert.equal(targetsWorkedOut() - before, 2);
  run("wit_targets", { days: 7 }, NOW + 4000);
  assert.equal(targetsWorkedOut() - before, 3, "another number of days is its own report");
});

// @req TARGET-2 PERF-7
test("the report's two windows read the history of changes once", () => {
  const db = openStore(":memory:");
  db.prepare("insert into commits (sha, at, authored_at, ai, is_merge) values ('c1', ?, ?, 1, 0), ('c2', ?, ?, 0, 0)").run(NOW - 40 * DAY, NOW - 40 * DAY, NOW - DAY, NOW - DAY);
  db.prepare("insert into commit_files (sha, path, added, deleted) values ('c1', 'src/a.ts', 10, 0), ('c2', 'src/a.ts', 5, 2)").run();
  let reads = 0;
  const counted = new Proxy(db, {
    get(t, k) {
      if (k === "prepare") return (sql: string) => ((reads += /from commit_files f join commits/.test(sql) ? 1 : 0), t.prepare(sql));
      const v = Reflect.get(t, k);
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
  const r = targetsReport(counted, "/nowhere", NOW);
  assert.equal(reads, 1, "this window and the one before from one read");
  assert.deepEqual(r, targetsReport(db, "/nowhere", NOW));
});
