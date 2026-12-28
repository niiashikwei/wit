// Wit's numbers checked against what a simulated project really contains (DEF-6): the generator
// records what it wrote (test/sim/project.ts), test/sim/truth.ts works out the right answers from
// the metric definitions, and Wit must give the same.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { answersFor, envFor, seedProject } from "./e2e/fixtures.ts";
import { NOW } from "./e2e/now.ts";
import { TOOLS } from "../src/surfaces/api.ts";
import { emptyTruth, PROMPTS, simulate } from "./sim/project.ts";
import type { Truth } from "./sim/scenario-types.ts";
import { check, expected, hasValue, median, valuesAt } from "./sim/truth.ts";
import { MAX_BYTES } from "../src/analyze/briefing.ts";

const DAY = 86_400_000;

// @req DEF-6
test("the expected answers follow the metric definitions: nearest-rank p50, ranges that include their first instant, green main runs for build duration", () => {
  assert.equal(median([]), null);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2, "the lower middle, as Wit's percentile");
  const t: Truth = {
    ...emptyTruth(),
    tags: [{ name: "v1", at: NOW - 10 * DAY }, { name: "v2", at: NOW - DAY }, { name: "v0", at: NOW - 7 * DAY }],
    failed: { tag: "v2", at: NOW - DAY, hotfix: "v3", hotfixAt: NOW - DAY + 45 * 60_000 },
    ci: [
      { at: NOW - DAY, end: NOW - DAY + 100, branch: "main", red: false },
      { at: NOW - DAY, end: NOW - DAY + 900, branch: "main", red: true },
      { at: NOW - DAY, end: NOW - DAY + 50, branch: "feat", red: false },
    ],
    mainCommits: Array.from({ length: 14 }, (_, n) => ({ at: NOW - n * DAY / 2, ai: null })),
    gemini: { sessions: 1, prompts: 3, tokens: 5550, at: [NOW - DAY] },
  };
  const w = expected(t, NOW, 7);
  assert.equal(w["wit_dora.deploys"], 2, "v0 sits exactly on the range's first instant and counts");
  assert.equal(w["wit_dora.failureRate.failed"], 1);
  assert.equal(w["wit_dora.restore.p50"], 45 * 60_000);
  assert.equal(w["wit_dora.ci.runs"], 3);
  assert.equal(w["wit_dora.delivery.builds"], 2);
  assert.equal(w["wit_dora.delivery.buildSuccess"], 0.5);
  assert.equal(w["wit_dora.delivery.buildDurationP50"], 100, "only the green main run");
  assert.equal(w["wit_dora.delivery.commitsToMainPerWeek"], 14);
  assert.equal((w as Record<string, unknown>)["wit_products.gemini-cli.prompts"], 3);
  // A failure, CI and Gemini sessions outside the range don't count; nor do prompt totals that cover more than it.
  const old = expected({ ...t, failed: { ...t.failed!, at: NOW - 30 * DAY }, gemini: { ...t.gemini, at: [NOW - 30 * DAY] }, ci: [] }, NOW, 7);
  assert.deepEqual([old["wit_dora.failureRate.failed"], old["wit_dora.restore.p50"], old["wit_dora.ci.passRate"], old["wit_dora.delivery.buildSuccess"]], [0, null, null, null]);
  assert.equal("wit_products.gemini-cli.prompts" in old, false);
  assert.equal(expected({ ...t, failed: null }, NOW, 7)["wit_dora.restore.p50"], null);
});

// @req DEF-6
test("check lists each value Wit gets wrong, finding products by family and allowing float rounding", () => {
  const answers = { wit_dora: { deploys: 3, ci: { passRate: 0.1 + 0.2 } }, wit_products: { products: [{ family: "codex", sessions: 2 }] } };
  assert.deepEqual(check(answers, { "wit_dora.deploys": 3, "wit_dora.ci.passRate": 0.3, "wit_products.codex.sessions": 2, "wit_products.gemini-cli.sessions": 0 }), []);
  assert.deepEqual(check(answers, { "wit_dora.deploys": 4, "wit_dora.restore.p50": null, "wit_products.codex.sessions": 1 }), [
    "wit_dora.deploys: Wit says 3, expected 4",
    "wit_dora.restore.p50: Wit says undefined, expected null",
    "wit_products.codex.sessions: Wit says 2, expected 1",
  ]);
  assert.deepEqual(check({}, { "wit_products.x.y": 0 }), [], "no products answer reads as none");
});

// The small simulated project, built once for the checks below.
let tmp = "";
let truth = emptyTruth();
let env: Record<string, string> = {};
const path = process.env.PATH;
before(async () => {
  tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-sim-acc-")));
  await seedProject(tmp, { codex: true, extra: (r, t) => { truth = simulate(r, t, "small").truth; } });
  env = { ...envFor(tmp, join(tmp, "work", "proj")), PATH: `${join(tmp, "bin")}:${path}` };
});
after(() => {
  process.env.PATH = path;
  rmSync(tmp, { recursive: true, force: true });
});

// @req DEF-6
test("on a simulated project, Wit's delivery, CI and product numbers match what the project really holds, over 7, 30 and 90 days", () => {
  for (const [days, range] of [[7, "7d"], [30, "30d"], [90, "90d"]] as const) {
    const [dora, products] = answersFor({ env } as never, [["wit_dora", { range }], ["wit_products", { days }]]) as unknown[];
    const want = expected(truth, NOW, days);
    assert.ok(Object.keys(want).length >= 11);
    assert.deepEqual(check({ wit_dora: dora, wit_products: products }, want), [], `${days} days`);
  }
  assert.ok(truth.failed && truth.tags.length > 3 && truth.ci.some((r) => r.red), "the project has a failed release, several releases and red builds to check");
  // The target score is 0 to 100, as defined, and the Overview shows the same one.
  const [targets, overview] = answersFor({ env } as never, [["wit_targets", {}], ["wit_overview", {}]]) as { score: number; targets?: { score: number } }[];
  assert.ok(targets!.score > 1 && targets!.score <= 100, `target score ${targets!.score}`);
  assert.equal(overview!.targets!.score, targets!.score);
});

/** Metrics a tool names that a project with every source of data still can't have, and why. */
const NO_VALUE: Record<string, string> = {
  // History reads coverage as of the report at or before each end of its range (§Time model); the simulated project's one coverage report is written after HEAD's last commit, past the default range's end (its last release).
  "coverage.lines": "wit_evolution: no coverage report at or before the default range's end",
  "coverage.changedCode": "wit_evolution: no coverage report at or before the default range's end",
  "discover.lastScan": "a scan reads the registries over the network, which a simulated project never does: the catalog has no fetch time until one runs",
};

// @req DEF-6 DEF-3
test("on a simulated project with every source of data, every metric a tool names has a value, but for the few that can't, each with its reason", () => {
  const tools = TOOLS.filter((t) => t.metrics);
  const answers = answersFor({ env } as never, tools.map((t) => [t.name, {}])) as unknown[];
  const empty = tools.flatMap((t, i) => Object.entries(t.metrics!).filter(([p]) => !hasValue(answers[i], p)).map(([p, id]) => `${id} (${t.name}: ${p})`));
  assert.deepEqual(empty.map((e) => e.split(" ")[0]).sort(), Object.keys(NO_VALUE).sort(), empty.join("; "));
  assert.ok(tools.reduce((n, t) => n + Object.keys(t.metrics!).length, 0) >= 150);
});

// @req DEF-6
test("a metric path's values: each row of a list, the rows a field picks, nothing for a missing key; a value is neither null nor an empty list", () => {
  const v = { a: [{ id: "x.y", b: 1 }, { id: "z", b: null }], c: { d: [] as number[] }, e: 0 };
  assert.deepEqual(valuesAt(v, "a[].b"), [1, null]);
  assert.deepEqual(valuesAt(v, "a[id=x.y].b"), [1]);
  assert.deepEqual(valuesAt(v, "a[id=z].b"), [null]);
  assert.deepEqual(valuesAt(v, "q.r"), []);
  assert.deepEqual(valuesAt(v, "e[]"), []);
  assert.deepEqual(valuesAt(null, "a"), []);
  assert.deepEqual([hasValue(v, "a[id=x.y].b"), hasValue(v, "a[id=z].b"), hasValue(v, "c.d"), hasValue(v, "e")], [true, false, false, true], "0 is a value; an empty list isn't");
});

// @req SNAP-3
test("on a simulated project, an export made without --with-prompts holds none of its sessions' prompt text; one made with it does", () => {
  const out = (name: string, ...flags: string[]) => {
    const file = join(tmp, `${name}.html`);
    execFileSync(process.execPath, ["--no-warnings", "--import", join(import.meta.dirname, "e2e", "clock.ts"), join(import.meta.dirname, "..", "src", "surfaces", "cli.ts"), "export", "--out", file, ...flags], { env: { ...env, WIT_HISTORY_FILL: "complete" }, cwd: join(tmp, "work", "proj"), maxBuffer: 64 << 20 });
    return readFileSync(file, "utf8");
  };
  const hidden = out("without");
  for (const p of PROMPTS) assert.ok(!hidden.includes(p), `"${p}" is in the export`);
  assert.ok(hidden.includes("prompt hidden"));
  const shown = out("with", "--with-prompts");
  assert.ok(PROMPTS.some((p) => shown.includes(p)), "with --with-prompts, the prompts are there");
});

// @req OVER-1
test("on a simulated project, wit_briefing's answer is at most 8 KB, every item opens an MCP-listed tool whose answer names it, and no prompt text or commit author reaches it", () => {
  const out = execFileSync(process.execPath, ["--no-warnings", "--import", join(import.meta.dirname, "e2e", "clock.ts"), join(import.meta.dirname, "e2e", "briefing-answers.ts")], { env, maxBuffer: 512 << 20 });
  const r = JSON.parse(String(out)) as { compact: unknown; full: { items: { id: string }[] }; drills: { id: string; tool: string; metric: string | null; text: string }[]; prompts: string[]; authors: string[] };
  const size = Buffer.byteLength(JSON.stringify(r.compact));
  assert.ok(size <= MAX_BYTES, `${size} bytes`);
  assert.ok(r.full.items.length > 10 && r.drills.length === r.full.items.length, `${r.full.items.length} items`);
  const listed = new Set(TOOLS.filter((t) => t.mcp !== false).map((t) => t.name));
  // An item is named by its id, by the key after its prefix (waiting:<session>, target:<id>, hotspot:<file>…), or, for a metric, by the tool's own metric map.
  const unnamed = r.drills.filter((d) => {
    const key = d.id.slice(d.id.indexOf(":") + 1);
    const metrics = Object.values(TOOLS.find((t) => t.name === d.tool)?.metrics ?? {});
    return !listed.has(d.tool) || !(d.text.includes(d.id) || d.text.includes(key) || (d.metric !== null && metrics.includes(d.metric)));
  });
  assert.deepEqual(unnamed.map((d) => `${d.id} → ${d.tool}`), []);
  assert.ok(new Set(r.drills.map((d) => d.tool)).size >= 8, "the drills reach many tools");
  // Privacy: the seeded prompts' text and the commits' authors appear nowhere in the briefing, in full or cut.
  assert.ok(r.prompts.length > 10 && r.authors.length > 0);
  const text = JSON.stringify([r.compact, r.full]);
  assert.deepEqual([...r.prompts, ...r.authors].filter((s) => text.includes(s)), []);
});
