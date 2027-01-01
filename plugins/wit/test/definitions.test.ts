// The metric definitions registry, wit_definitions, and the generated glossary (DEF-1–DEF-5).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { bandsOf, DEFINITIONS, definition, definitionsView, doraBands, glossary, metricPicsModule } from "../src/core/definitions.ts";
import { answer, project, TOOLS } from "../src/surfaces/api.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { bandOf } from "../src/analyze/dora.ts";
import { setBudget } from "../src/core/budget.ts";

const VIEWS = ["overview", "code", "cost", "practices", "coach", "improvements"];

// @req DEF-1
test("every definition is complete, plain and unique", () => {
  assert.ok(DEFINITIONS.length >= 80);
  assert.equal(new Set(DEFINITIONS.map((d) => d.id)).size, DEFINITIONS.length, "ids are unique");
  assert.equal(new Set(DEFINITIONS.map((d) => d.name)).size, DEFINITIONS.length, "names are unique");
  for (const d of DEFINITIONS) {
    assert.match(d.id, /^[a-z]+\.[a-zA-Z0-9]+$/, d.id);
    for (const k of ["name", "short", "definition", "formula", "source", "unit", "group"] as const) assert.ok(d[k].length > 0, `${d.id}.${k}`);
    assert.ok(d.short.split(/\s+/).length <= 12, `${d.id} short is at most 12 words`);
    const sentences = d.definition.split(/(?<=[.!?])\s+(?=[A-Z])/).length;
    assert.ok(sentences >= 1 && sentences <= 3, `${d.id} definition has 1–3 sentences`);
    assert.ok(["higher", "lower", "neutral"].includes(d.direction), d.id);
    assert.ok(VIEWS.includes(d.view), d.id);
  }
  for (const v of VIEWS) assert.ok(DEFINITIONS.some((d) => d.view === v), `${v} has metrics`);
  // One concept, one id: test coverage and setup coverage are distinct, cache hit rate exists once.
  assert.equal(DEFINITIONS.filter((d) => /cache hit/i.test(d.name)).length, 1);
  assert.notEqual(definition("coverage.lines")!.name, definition("setup.coverage")!.name);
  assert.equal(definition("nope"), undefined);
});

// @req DEF-1 UI-34 UI-35
test("every metric Quality held has its new home: Code's Tests or Map, or Cost's AI effectiveness, in the group the merge names", () => {
  const home = (id: string) => { const d = definition(id)!; return [d.view, d.pic ?? null, d.group]; };
  for (const id of ["tests.count", "tests.failingShare", "tests.flaky", "tests.slowest", "tests.duration", "tests.pyramidShape", "tests.ratio", "guardrails.ok"]) assert.deepEqual(home(id), ["code", "tests", "Tests"], id);
  for (const id of ["coverage.lines", "coverage.branches", "coverage.changedCode", "code.patchCoverage"]) assert.deepEqual(home(id), ["code", "tests", "Test coverage"], id);
  assert.deepEqual(home("code.pyramidShape"), ["code", "tests", "Code analysis"]);
  for (const id of ["code.hotspots", "code.complexity", "quality.hotspots"]) assert.deepEqual(home(id), ["code", null, "Code analysis"], id);
  for (const id of ["ai.commitShare", "ai.rework", "reviewers.catchRate", "process.corrections", "process.interrupts", "process.denials", "process.toolErrorRate"]) assert.deepEqual(home(id), ["cost", null, "AI effectiveness"], id);
  assert.deepEqual(DEFINITIONS.filter((d) => (d.view as string) === "quality"), [], "no metric is left on a Quality view");
  assert.deepEqual(DEFINITIONS.filter((d) => d.pic && d.view !== "code" && d.view !== "practices").map((d) => d.id), [], "only Code and Practices metrics name a View");
  // 2.16: what Setup held is on Practices › Tools, Products and Machine; no metric is left on a Setup view.
  assert.deepEqual(DEFINITIONS.filter((d) => (d.view as string) === "setup"), [], "no metric is left on a Setup view");
  for (const id of ["hooks.p95", "hints.followed", "agents.runs", "setup.coverage"]) assert.deepEqual(home(id).slice(0, 2), ["practices", "tools"], id);
  for (const id of ["resources.cpu", "commands.testTime"]) assert.deepEqual(home(id).slice(0, 2), ["practices", "machine"], id);
  assert.deepEqual(home("products.used").slice(0, 2), ["practices", "products"]);
  // 2.16 (UI-35): no metric's words name a removed tab (Discover, Setup, Flow, Quality); Discover's group is named for where its metrics are.
  // Setup coverage is named for what you set up, not the tab.
  for (const d of DEFINITIONS)
    for (const k of ["name", "short", "definition", "formula", "source", "group"] as const)
      assert.doesNotMatch(d.id === "setup.coverage" && k === "name" ? "" : d[k], /\b(Discover|Setup|Flow|Quality)\b/, `${d.id}.${k}`);
  for (const id of ["discover.recommendations", "discover.needs", "trials.open"]) assert.equal(home(id)[2], "Catalogue and trials", id);
  // Churn hotspots stay their own metric, not an alias of the scan's hotspots.
  assert.notEqual(definition("quality.hotspots")!.name, definition("code.hotspots")!.name);
});

// @req DEF-2
test("every related id exists, and no metric relates to itself", () => {
  const ids = new Set(DEFINITIONS.map((d) => d.id));
  const dangling = DEFINITIONS.flatMap((d) => d.related.filter((r) => !ids.has(r)).map((r) => `${d.id} → ${r}`));
  assert.deepEqual(dangling, []);
  assert.deepEqual(DEFINITIONS.filter((d) => d.related.includes(d.id)).map((d) => d.id), []);
  assert.ok(DEFINITIONS.every((d) => d.related.length > 0), "every metric links somewhere");
  // The chains the dashboard's "related" chips walk.
  const linked = (a: string, b: string) => definition(a)!.related.includes(b);
  assert.ok(linked("ci.medianRun", "ci.bottleneckShare") && linked("ci.bottleneckShare", "tests.slowest") && linked("tests.slowest", "tests.flaky"));
  assert.ok(linked("cost.perTask", "tokens.cacheHitRate") && linked("tokens.cacheHitRate", "context.size"));
});

// @req DEF-3
test("every metric a tool declares is in its answer and defined", () => {
  const r = mkdtempSync(join(tmpdir(), "wit-def-"));
  execFileSync("git", ["init", "-q", r]);
  const p = project(r, { db: ":memory:", projectsDir: mkdtempSync(join(tmpdir(), "wit-defp-")) });
  // A path is keys joined by dots; `key[]` is each row of a list and `key[field=value]` the rows whose field is value.
  // It is in the answer when some row has the rest of it, or the list is empty (its shape is checked when it isn't).
  // A filtered list that isn't empty must have a row with that value, so a misspelled selector fails.
  const at = (v: unknown, path: string): boolean => {
    const walk = (cur: unknown, [seg, ...rest]: string[]): boolean => {
      if (seg === undefined) return true;
      const [, key, list, field, value] = /^(\w+)(\[(?:(\w+)=([^\]]+))?\])?$/.exec(seg)!;
      if (!cur || typeof cur !== "object" || !(key! in cur)) return false;
      const next = (cur as Record<string, unknown>)[key!];
      if (!list) return walk(next, rest);
      if (!Array.isArray(next)) return false;
      const rows = field ? next.filter((r) => String((r as Record<string, unknown>)[field]) === value) : next;
      return !next.length || rows.some((r) => walk(r, rest));
    };
    return walk(v, path.split(/\.(?![^[]*\])/));
  };
  const declared = TOOLS.filter((t) => t.metrics);
  assert.ok(declared.length >= 12);
  // What an empty project can't show yet: a budget, and two sides to compare (before and after a day it has).
  const inputs: Record<string, Record<string, unknown>> = { wit_compare: { at: new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10) } };
  setBudget({ amount: 5, period: "month" });
  // A landing on main a review agent approved, so the review stage shows the agent's share.
  const day = Date.now() - 86_400_000;
  p.db.prepare("insert into commits (sha, at, authored_at, landed, is_merge, subject) values ('l1', ?, ?, 1, 0, 'fix')").run(day, day);
  p.db.prepare("insert into agents (agent_id, agent_type, first_at, verdict) values ('r1', 'code-review', ?, 'approve')").run(day - 60_000);
  const missing: string[] = [];
  for (const t of declared) {
    const out = t.run(p, inputs[t.name] ?? {}, Date.now());
    for (const [path, id] of Object.entries(t.metrics!)) {
      if (!definition(id)) missing.push(`${t.name}: ${id} has no definition`);
      if (!at(out, path)) missing.push(`${t.name}: ${path} is not in the answer`);
    }
  }
  setBudget(null);
  assert.deepEqual(missing, []);
  assert.equal(at({ a: 1 }, "a.b"), false);
  assert.equal(at({ a: 1 }, "a[]"), false);
  assert.equal(at({ a: [{ b: 1 }] }, "a[].b"), true);
  assert.equal(at({ a: [{ id: "x.y", b: 1 }, { id: "z" }] }, "a[id=x.y].b"), true);
  assert.equal(at({ a: [{ id: "x.y" }, { id: "z", b: 1 }] }, "a[id=x.y].b"), false, "the row picked is the one with that id");
  assert.equal(at({ a: [{ b: null }, { b: { c: 1 } }] }, "a[].b.c"), true, "any row may hold it");
  assert.equal(at({ a: [{ id: "z", b: 1 }] }, "a[id=x].b"), false, "a filter no row matches is not in the answer");
  assert.equal(at({ a: [] }, "a[id=x].b"), true, "an empty list has no rows to check");
  // The scorecard's metrics carry registry ids and use its bands.
  const h = TOOLS.find((t) => t.name === "wit_health")!.run(p, {}, Date.now()) as { stages: { metrics: { id: string }[] }[] };
  for (const m of h.stages.flatMap((s) => s.metrics)) assert.ok(definition(m.id), m.id);
  assert.deepEqual(bandsOf("tokens.cacheHitRate"), { good: 0.7, ok: 0.5 });
  assert.throws(() => bandsOf("dora.leadTime"), /No good\/ok bands/);
  assert.throws(() => doraBands("tokens.cacheHitRate"), /No DORA bands/);
  assert.deepEqual([bandOf.frequency(1), bandOf.frequency(0.2), bandOf.frequency(0.04), bandOf.frequency(0.01), bandOf.frequency(null)], ["elite", "high", "medium", "low", null]);
  assert.deepEqual([bandOf.failureRate(0.05), bandOf.failureRate(0.1), bandOf.failureRate(0.15), bandOf.failureRate(0.2)], ["elite", "high", "medium", "low"]);
  assert.deepEqual([bandOf.restore(1000), bandOf.restore(2 * 3_600_000), bandOf.restore(2 * 86_400_000), bandOf.restore(30 * 86_400_000), bandOf.restore(null)], ["elite", "high", "medium", "low", null]);
});

// @req PRICE-3 DEF-3
test("with only unpriced usage, cost per deploy and per AI commit are empty in their tools' answers, never 0, and their definitions say priced usage", () => {
  const r = mkdtempSync(join(tmpdir(), "wit-def-"));
  execFileSync("git", ["init", "-q", r]);
  const p = project(r, { db: ":memory:", projectsDir: mkdtempSync(join(tmpdir(), "wit-defp-")) });
  const now = Date.now(), day = now - 86_400_000;
  p.db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached) values ('s', 'm1', ?, 'mystery-model', 2000000, 900000, 100000)").run(day);
  p.db.prepare("insert into commits (sha, at, authored_at, landed, is_merge, subject, ai, added) values ('l1', ?, ?, 1, 0, 'fix', 1, 10)").run(day, day);
  p.db.prepare("insert into deploys (id, at, source, sha, status) values ('git:l1', ?, 'git', 'l1', 'success')").run(day);
  const run = (name: string) => TOOLS.find((t) => t.name === name)!.run(p, {}, now) as Record<string, any>;
  const d = run("wit_dora");
  assert.deepEqual([d.deploys, d.cost], [1, { total: null, perDeploy: null, unpriced: 3_000_000 }]);
  const e = run("wit_quality").efficiency;
  assert.deepEqual([e.cost, e.costPerCommit, e.unpriced, e.tokensPerCommit], [null, null, 3_000_000, 2_900_000]);
  for (const id of ["cost.perDeploy", "cost.perCommit"]) assert.match(definition(id)!.definition, /priced usage/, id);
});

// @req DEF-4
test("wit_definitions returns the registry, one metric, or one view; MCP descriptions name metric ids", () => {
  assert.equal((answer("wit_definitions") as { definitions: unknown[] }).definitions.length, DEFINITIONS.length);
  const one = definitionsView({ id: "ci.medianRun" }) as { definition: { id: string }; related: { id: string }[] };
  assert.equal(one.definition.id, "ci.medianRun");
  assert.deepEqual(one.related.map((d) => d.id), definition("ci.medianRun")!.related);
  // "flow" is an alias too (FLOW-14): the metrics now on Code › Delivery.
  const flow = definitionsView({ view: "flow" }) as { definitions: { view: string; pic?: string }[] };
  assert.ok(flow.definitions.length >= 24 && flow.definitions.every((d) => d.view === "code" && d.pic === "delivery"));
  assert.deepEqual(flow, definitionsView({ view: "code" }) && { definitions: DEFINITIONS.filter((d) => d.pic === "delivery") });
  assert.throws(() => definitionsView({ id: "no.such" }), /No metric no\.such/);
  // "quality" is still a view the tool answers, as an alias: the metrics now on Code › Tests.
  const quality = (answer("wit_definitions", { view: "quality" }) as { definitions: { id: string; view: string; pic?: string }[] }).definitions;
  assert.ok(quality.length >= 13 && quality.every((d) => d.view === "code" && d.pic === "tests"));
  assert.deepEqual(quality.map((d) => d.id), DEFINITIONS.filter((d) => d.pic === "tests").map((d) => d.id));
  const schema = TOOLS.find((t) => t.name === "wit_definitions")!.inputSchema as { properties: { view: { enum: string[] } } };
  assert.deepEqual(schema.properties.view.enum, ["overview", "flow", "code", "cost", "practices", "coach", "improvements", "discover", "quality", "setup"], "every view, and the flow, discover, quality and setup aliases");
  // "setup" (2.16) asks for what Setup held: Practices' Tools, Products and Machine metrics.
  const setup = (answer("wit_definitions", { view: "setup" }) as { definitions: { id: string; view: string; pic?: string }[] }).definitions;
  assert.ok(setup.length >= 20 && setup.every((d) => d.view === "practices" && ["tools", "products", "machine"].includes(d.pic!)));
  assert.ok(setup.some((d) => d.id === "hooks.p95") && !setup.some((d) => d.id === "practices.on"));
  assert.deepEqual(definitionsView({ view: "discover" }), definitionsView({ view: "improvements" }), "Discover's metrics are Improvements'");
  const list = handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call: () => null }) as { result: { tools: { name: string; description: string }[] } };
  const tools = new Map(list.result.tools.map((t) => [t.name, t.description]));
  assert.ok(tools.has("wit_definitions"));
  assert.match(tools.get("wit_tasks")!, /Metric ids \(see wit_definitions\): .*tokens\.cacheHitRate/);
  assert.doesNotMatch(tools.get("wit_projects")!, /Metric ids/);
});

// @req DEF-4
test("every defined metric is named by some tool, so an agent can learn which tool reports it", () => {
  // Definitions with no value of their own in any answer: each is explained, not reported.
  const unreported: Record<string, string> = {
    "cost.session": "the statusline's own number, from what Claude Code sends it; no tool answer carries it",
    "context.windowUsed": "the statusline's own number, from the session it is drawn for; no tool answer carries it",
  };
  const named = new Set(TOOLS.flatMap((t) => Object.values(t.metrics ?? {})));
  const orphans = DEFINITIONS.map((d) => d.id).filter((id) => !named.has(id) && !(id in unreported));
  assert.deepEqual(orphans, []);
  for (const id of Object.keys(unreported)) assert.ok(definition(id) && !named.has(id), `${id} is defined and still unreported`);
});

// @req DEF-5
test("docs/glossary.md is generated from the registry and up to date", () => {
  const text = glossary();
  for (const d of DEFINITIONS) assert.ok(text.includes(`(\`${d.id}\`)`), d.id);
  assert.match(text, /elite ≥ 7\/week/);
  assert.match(text, /good ≥ 70%, needs a look ≥ 50%, else bad/);
  assert.match(text, /elite ≤ 1 d/);
  assert.match(text, /needs a look ≤ 300000/);
  const file = readFileSync(join(import.meta.dirname, "..", "..", "..", "docs", "glossary.md"), "utf8");
  assert.equal(file, text, "docs/glossary.md is stale: run npm run build");
  assert.match(readFileSync(join(import.meta.dirname, "..", "..", "..", "package.json"), "utf8"), /git diff --exit-code [^"]*docs\/glossary\.md/);
});

// @req DEF-5
test("the page's copy of each metric's View is generated from the registry's pic, by view, and up to date, so a new metric needs one edit", async () => {
  const src = metricPicsModule();
  assert.match(src, /^\/\/ Generated from plugins\/wit\/src\/core\/definitions\.ts by `npm run build`; do not edit by hand\./);
  const file = join(import.meta.dirname, "..", "web", "src", "code", "metric-pics.js");
  assert.equal(readFileSync(file, "utf8"), src, "web/src/code/metric-pics.js is stale: run npm run build");
  const { METRIC_PICS } = (await import(file)) as { METRIC_PICS: { code: Record<string, string>; practices: Record<string, string> } };
  const of = (view: string) => Object.fromEntries(DEFINITIONS.filter((d) => d.view === view && d.pic).map((d) => [d.id, d.pic]));
  // Keyed by view, so a Practices View is never read as a Code View (or the other way round).
  assert.deepEqual(METRIC_PICS, { code: of("code"), practices: of("practices") });
  assert.ok(Object.values(METRIC_PICS.code).includes("delivery") && Object.values(METRIC_PICS.code).includes("tests"));
  assert.ok(!Object.values(METRIC_PICS.code).some((p) => ["tools", "products", "machine"].includes(p)), "Code's table holds only Code's Views");
  assert.deepEqual([...new Set(Object.values(METRIC_PICS.practices))].sort(), ["machine", "products", "tools"]);
});
