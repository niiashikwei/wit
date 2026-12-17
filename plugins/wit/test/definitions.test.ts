// The metric definitions registry, wit_definitions, and the generated glossary (DEF-1–DEF-5).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { bandsOf, DEFINITIONS, definition, definitionsView, doraBands, glossary } from "../src/core/definitions.ts";
import { answer, project, TOOLS } from "../src/surfaces/api.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { bandOf } from "../src/analyze/dora.ts";

const VIEWS = ["overview", "flow", "quality", "code", "cost", "practices", "setup", "coach", "discover"];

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
  const at = (v: unknown, path: string): boolean => {
    let cur: unknown = v;
    for (const seg of path.split(".")) {
      const arr = seg.endsWith("[]");
      const key = arr ? seg.slice(0, -2) : seg;
      if (!cur || typeof cur !== "object" || !(key in cur)) return false;
      cur = (cur as Record<string, unknown>)[key];
      if (arr) {
        if (!Array.isArray(cur)) return false;
        if (!cur.length) return true; // an empty list can't show the row's field: its shape is checked when it has rows
        cur = cur[0];
      }
    }
    return true;
  };
  const declared = TOOLS.filter((t) => t.metrics);
  assert.ok(declared.length >= 12);
  const missing: string[] = [];
  for (const t of declared) {
    const out = t.run(p, {}, Date.now());
    for (const [path, id] of Object.entries(t.metrics!)) {
      if (!definition(id)) missing.push(`${t.name}: ${id} has no definition`);
      if (!at(out, path)) missing.push(`${t.name}: ${path} is not in the answer`);
    }
  }
  assert.deepEqual(missing, []);
  assert.equal(at({ a: 1 }, "a.b"), false);
  assert.equal(at({ a: 1 }, "a[]"), false);
  assert.equal(at({ a: [{ b: 1 }] }, "a[].b"), true);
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

// @req DEF-4
test("wit_definitions returns the registry, one metric, or one view; MCP descriptions name metric ids", () => {
  assert.equal((answer("wit_definitions") as { definitions: unknown[] }).definitions.length, DEFINITIONS.length);
  const one = definitionsView({ id: "ci.medianRun" }) as { definition: { id: string }; related: { id: string }[] };
  assert.equal(one.definition.id, "ci.medianRun");
  assert.deepEqual(one.related.map((d) => d.id), definition("ci.medianRun")!.related);
  const flow = definitionsView({ view: "flow" }) as { definitions: { view: string }[] };
  assert.ok(flow.definitions.length > 0 && flow.definitions.every((d) => d.view === "flow"));
  assert.throws(() => definitionsView({ id: "no.such" }), /No metric no\.such/);
  const list = handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call: () => null }) as { result: { tools: { name: string; description: string }[] } };
  const tools = new Map(list.result.tools.map((t) => [t.name, t.description]));
  assert.ok(tools.has("wit_definitions"));
  assert.match(tools.get("wit_tasks")!, /Metric ids \(see wit_definitions\): .*tokens\.cacheHitRate/);
  assert.doesNotMatch(tools.get("wit_projects")!, /Metric ids/);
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
