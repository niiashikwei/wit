// wit_codebase on the surfaces (ARCH-9): the API tool and MCP (read-only), its input, the shared code
// scan throttle, the slow-tool cache, and the Code view's metric definitions.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { codebaseScope, codebaseView, project, TOOLS } from "../src/surfaces/api.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { SLOW_TOOLS, WARM_INPUTS } from "../src/surfaces/warm.ts";
import { definition } from "../src/core/definitions.ts";
import { normalise } from "../src/core/config.ts";
import type { CodebaseAnswer } from "../src/analyze/codebaseTypes.ts";
import { DAY, Repo, tmp } from "./sdlc-helpers.ts";

const NOW = Date.now();
const tool = TOOLS.find((t) => t.name === "wit_codebase")!;

/** A fake scanner: writes two modules that import each other, counting its calls. */
function fakeScan() {
  const calls: number[] = [];
  const scan = (db: DatabaseSync, _root: string, o: { now: () => number }) => {
    calls.push(o.now());
    db.exec("delete from code_files; delete from code_imports");
    for (const p of ["src/a/x.ts", "src/b/y.ts", "src/c/z.ts", "src/d/w.ts"])
      db.prepare("insert into code_files (path, blob, language, nloc, functions, scanned_at) values (?, 'b', 'typescript', 10, 1, 1)").run(p);
    db.prepare("insert into code_imports (path, line, spec, kind, target, external) values ('src/a/x.ts', 1, '../b/y', 'static', 'src/b/y.ts', 0)").run();
    db.prepare("insert into code_imports (path, line, spec, kind, target, external) values ('src/b/y.ts', 2, '../a/x', 'static', 'src/a/x.ts', 0)").run();
    return { scanned: 4, skipped: 0, removed: 0, pending: 0 } as never;
  };
  return { calls, scan: scan as never };
}

// @req ARCH-9
test("wit_codebase reads the level, focus, lens, depth and range it is given, and ignores what it can't use", () => {
  assert.deepEqual(codebaseScope({}), { level: undefined, focus: "", lens: undefined, depth: null });
  assert.deepEqual(codebaseScope({ level: "module", focus: " ./src/a/ ", lens: "churn", depth: "3" }), { level: "module", focus: "src/a", lens: "churn", depth: 3 });
  assert.deepEqual(codebaseScope({ level: "galaxy", focus: 7, lens: "taste", depth: 0 }), { level: undefined, focus: "", lens: undefined, depth: null });
  assert.equal(codebaseScope({ depth: 21 }).depth, null);
  assert.equal(codebaseScope({ focus: "x".repeat(600) }).focus.length, 500);
  for (const level of ["system", "module", "file", "function"]) assert.equal(codebaseScope({ level }).level, level);
});

// @req ARCH-9 ARCH-7
test("wit_codebase answers from the store after a scan (at most one per 15 s, shared with Quality), with wit.json's rules", () => {
  const r = new Repo();
  r.write(".claude/wit.json", JSON.stringify({ architecture: { rules: [{ from: "src/a/**", mustNot: "src/b/**" }] } }));
  r.commit("init", {}, NOW - DAY);
  const p = project(r.root, { db: ":memory:", projectsDir: tmp() });
  p.cfg = normalise({ architecture: { rules: [{ from: "src/a/**", mustNot: "src/b/**" }] } });
  const f = fakeScan();
  const a = codebaseView(p, { range: "30d" }, NOW, { scan: f.scan, clock: () => 42 });
  assert.deepEqual(f.calls, [42]);
  assert.deepEqual([a.level, a.depth, a.key], ["system", 1, { modules: 4, cycles: 1, ruleBreaks: 1, hotspots: 0, hubs: 0, orphans: 2 }]);
  assert.deepEqual(a.cycles, [{ members: ["src/a", "src/b"], edges: 2 }]);
  codebaseView(p, { focus: "src/a" }, NOW + 5_000, { scan: f.scan });
  assert.equal(f.calls.length, 1, "not rescanned within 15 s");
  const m = codebaseView(p, { focus: "src/a", lens: "size" }, NOW + 20_000, { scan: f.scan, clock: () => 7 });
  assert.deepEqual(f.calls, [42, 7], "rescanned after 15 s");
  assert.deepEqual([m.level, m.modules.map((x) => x.path)], ["module", ["src/a/x.ts"]]);
  const broken = codebaseView(p, {}, NOW + 40_000, { scan: () => { throw new Error("disk"); } });
  assert.equal(broken.key.modules, 4, "a scan that fails answers from the last one");
  const viaTool = tool.run(p, { focus: "src/a/x.ts" }, NOW + 41_000) as CodebaseAnswer;
  assert.equal(viaTool.level, "file", "the tool runs the same view");
});

// @req ARCH-9
test("wit_codebase is read-only over MCP, names its metrics, and is kept and warmed like the other slow tools", () => {
  assert.ok(tool && !tool.write);
  assert.deepEqual(Object.keys((tool.inputSchema as { properties: object }).properties).sort(), ["depth", "focus", "lens", "level", "project", "range"]);
  const list = handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call: () => null }) as { result: { tools: { name: string; description: string; annotations: { readOnlyHint: boolean } }[] } };
  const t = list.result.tools.find((x) => x.name === "wit_codebase")!;
  assert.equal(t.annotations.readOnlyHint, true);
  assert.match(t.description, /arch\.cycles/);
  assert.ok(SLOW_TOOLS.includes("wit_codebase"));
  assert.deepEqual(WARM_INPUTS.find(([n]) => n === "wit_codebase"), ["wit_codebase", { range: "7d" }]);
});

// @req ARCH-8 ARCH-9
test("the Code view's numbers are defined: modules, cycles, rule breaks, hubs, orphans, instability and external packages", () => {
  for (const id of ["arch.modules", "arch.cycles", "arch.ruleBreaks", "arch.hubs", "arch.orphans", "arch.instability", "arch.externals"]) {
    const d = definition(id);
    assert.ok(d, id);
    assert.equal(d.view, "code", id);
    assert.equal(d.group, "Code structure", id);
  }
  assert.equal(definition("arch.instability")!.formula, "fan-out ÷ (fan-in + fan-out)");
  for (const id of Object.values(tool.metrics!)) assert.ok(definition(id), id);
});

// @req ARCH-6
test("wit_codebase reads package.json from the project folder for entry points", () => {
  const r = new Repo();
  r.commit("init", {}, NOW - DAY);
  writeFileSync(join(r.root, "package.json"), JSON.stringify({ main: "src/d/w.ts" }));
  const p = project(r.root, { db: ":memory:", projectsDir: tmp() });
  const a = codebaseView(p, {}, NOW, { scan: fakeScan().scan });
  assert.deepEqual(a.insights.filter((i) => i.kind === "orphan").map((i) => i.focus), ["src/c/z.ts"], "x.ts and y.ts are imported; w.ts is the package's main");
});
