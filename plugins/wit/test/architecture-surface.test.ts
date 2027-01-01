// wit_codebase on the surfaces (ARCH-9): the API tool and MCP (read-only), its input, the shared code
// scan throttle, the slow-tool cache, and the Code view's metric definitions.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { codebaseScope, codebaseView, project, TOOLS } from "../src/surfaces/api.ts";
import { type CodeSource, scanCode } from "../src/collect/codescan.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { cvRenderMap } from "../web/src/code/map.js";
import { SLOW_TOOLS, WARM_INPUTS } from "../src/surfaces/warm.ts";
import { definition } from "../src/core/definitions.ts";
import { normalise } from "../src/core/config.ts";
import type { CodebaseAnswer } from "../src/analyze/codebaseTypes.ts";
import { DAY, Repo, tmp } from "./sdlc-helpers.ts";
import { runGit } from "../src/collect/gitrun.ts";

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
  assert.deepEqual(codebaseScope({ level: "module", focus: "./src/a/", lens: "churn", depth: "3" }), { level: "module", focus: "src/a", lens: "churn", depth: 3 });
  assert.deepEqual(codebaseScope({ level: "galaxy", focus: 7, lens: "taste", depth: 0 }), { level: undefined, focus: "", lens: undefined, depth: null });
  assert.equal(codebaseScope({ depth: 21 }).depth, null);
  // the focus is read by the grammar the page uses (focus-cases.ts): what it refuses is no focus, the system
  assert.deepEqual(["x".repeat(401), "../etc", "src/a\u0000", "/"].map((focus) => codebaseScope({ focus }).focus), ["", "", "", ""]);
  assert.deepEqual(["x".repeat(400), "src/a.ts#Reader.read", " src "].map((focus) => codebaseScope({ focus }).focus), ["x".repeat(400), "src/a.ts#Reader.read", " src "]);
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
  assert.deepEqual([a.level, a.depth, a.key], ["system", 1, { modules: 4, cycles: 1, ruleBreaks: 1, hotspots: 0, hubs: 0, orphans: 2, designBreaks: 0 }]);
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
  assert.deepEqual(Object.keys((tool.inputSchema as { properties: object }).properties).sort(), ["depth", "focus", "full", "lens", "level", "project", "range"]);
  const list = handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call: () => null }) as { result: { tools: { name: string; description: string; annotations: { readOnlyHint: boolean } }[] } };
  const t = list.result.tools.find((x) => x.name === "wit_codebase")!;
  assert.equal(t.annotations.readOnlyHint, true);
  assert.match(t.description, /arch\.cycles/);
  assert.match(t.description, /a function \(path#name, or path#Owner\.name for a method\)/);
  assert.match((tool.inputSchema as { properties: { focus: { description: string } } }).properties.focus.description, /path#Owner\.name/);
  assert.ok(SLOW_TOOLS.includes("wit_codebase"));
  assert.deepEqual(WARM_INPUTS.find(([n]) => n === "wit_codebase"), ["wit_codebase", { range: "7d", full: "1" }], "as the page reads it");
});

// @req ARCH-36
test("wit_codebase's focus names the entity grammar: api: and db: alone are the roots, followed by an endpoint's or a table's or column's display key", () => {
  const focus = (tool.inputSchema as { properties: { focus: { description: string } } }).properties.focus.description;
  assert.match(focus, /api: or db: alone \(the endpoints' or tables' root\)/);
  assert.match(focus, /api:GET \/users/);
  assert.match(focus, /db:<namespace>\.<table>\[\.<column>\]/);
});

// @req ARCH-22 PERF-8
test("over MCP wit_codebase gives the Map as a summary, within PERF-7's size at 20,000 files: its files, how many are flagged, each family's count, the files left out and the 50 with the most observed flags; the page's answer keeps every file", () => {
  const families = ["solid", "coupling", "cycles", "complexity", "hotspot"] as const;
  const files = Array.from({ length: 20_000 }, (_, i) => ({
    path: `src/m${Math.floor(i / 100)}/f${String(i).padStart(5, "0")}.ts`, group: `src/m${Math.floor(i / 100)}`, bytes: 1000 + i, scanned: true, nloc: 50, complexity: 4, churn: 3, coverage: 0.8, who: "claude-code",
    flags: families.filter((_, k) => (i + k) % (k + 2) === 0).map((family, k) => ({ family, observed: (i + k) % 3 !== 0 })),
  }));
  const answer = { level: "system", focus: "", modules: [], map: { files, other: 12, capped: 0 } };
  const out = handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "wit_codebase", arguments: {} } }, { call: () => answer }) as { result: { structuredContent: { map: Record<string, unknown> } } };
  const map = out.result.structuredContent.map as { files: number; flagged: number; families: Record<string, number>; other: number; capped: number; worst: typeof files };
  const flagged = files.filter((f) => f.flags.length);
  assert.equal(typeof map.files, "number", "a count, not the files");
  assert.deepEqual([map.files, map.flagged, map.other, map.capped], [20_000, flagged.length, 12, 0]);
  // Every family the Map draws is counted, one with no file too (2.14's L and I here).
  assert.deepEqual(map.families, { ...Object.fromEntries(families.map((fam) => [fam, files.filter((f) => f.flags.some((x) => x.family === fam)).length])), "solid-l": 0, "solid-i": 0 });
  const observed = (f: (typeof files)[number]) => f.flags.filter((x) => x.observed).length;
  assert.equal(map.worst.length, 50);
  assert.ok(map.worst.every((f, i) => i === 0 || observed(map.worst[i - 1]!) > observed(f) || (observed(map.worst[i - 1]!) === observed(f) && (map.worst[i - 1]!.flags.length > f.flags.length || (map.worst[i - 1]!.flags.length === f.flags.length && map.worst[i - 1]!.path < f.path)))), "most observed flags first, then most flags, then path");
  assert.equal(observed(map.worst[0]!), Math.max(...flagged.map(observed)));
  // PERF-7's answer size (test/sim/bench.ts budgets.bytes, which bench:sim checks MCP's result against).
  const bytes = Buffer.byteLength(JSON.stringify(out));
  assert.ok(bytes <= 400_000, `${bytes} B`);
  assert.equal(answer.map.files.length, 20_000, "the answer itself, which the page reads, is untouched");
  const none = handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "wit_codebase", arguments: { focus: "a.ts" } } }, { call: () => ({ level: "file", map: undefined }) }) as { result: { structuredContent: Record<string, unknown> } };
  assert.ok(!("map" in none.result.structuredContent) || none.result.structuredContent.map === undefined, "no Map, nothing to summarise");
  const nil = handle({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "wit_codebase", arguments: {} } }, { call: () => ({ level: "system", map: null }) }) as { result: { structuredContent: { map: unknown } } };
  assert.equal(nil.result.structuredContent.map, null, "HEAD unread: null as before");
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

// @req ARCH-9
test("contract: wit_codebase lists a file's methods as Owner.name with their owner, and each entry's path#name opens that very function", () => {
  const r = new Repo();
  r.commit("init", {}, NOW - DAY);
  const p = project(r.root, { db: ":memory:", projectsDir: tmp() });
  const src = "class Reader {\n  read() { return 1; }\n}\nclass Writer {\n  read() { return 2; }\n}\nfunction free() { return 3; }\n";
  const source: CodeSource = { list: () => [{ path: "src/two.ts", blob: "b1" }], read: () => ({ size: src.length, bytes: Buffer.from(src) }) };
  const scan = ((db: DatabaseSync, root: string, o: { now: () => number }) => scanCode(db, root, { ...o, source, generated: () => false })) as never;
  const file = codebaseView(p, { focus: "src/two.ts" }, NOW, { scan }).file!;
  assert.deepEqual(file.functions.map((f) => [f.name, f.owner, f.startLine]), [["Reader.read", "Reader", 2], ["Writer.read", "Writer", 5], ["free", null, 7]]);
  for (const entry of file.functions) {
    const a = codebaseView(p, { focus: `src/two.ts#${entry.name}` }, NOW, { scan });
    assert.equal(a.level, "function", entry.name);
    assert.deepEqual([a.fn!.path, a.fn!.name, a.fn!.owner, a.fn!.startLine], ["src/two.ts", entry.name.split(".").at(-1), entry.owner, entry.startLine], entry.name);
  }
});

// @req ARCH-11
test("wit_codebase's Map reads HEAD's tree: the universe's files with their bytes, the project's linguist-generated files left out; a folder with no commit yet has no Map", () => {
  const r = new Repo();
  r.commit("init", { "src/a/x.ts": "export const x = 1;\n", "db/schema.sql": "create table t (id int);\n", "package-lock.json": "{}\n", "gen/api.ts": "export {};\n", ".gitattributes": "gen/** linguist-generated\n" }, NOW - DAY);
  const p = project(r.root, { db: ":memory:", projectsDir: tmp() });
  const a = codebaseView(p, {}, NOW, { scan: fakeScan().scan });
  assert.deepEqual(a.map!.files.map((f) => [f.path, f.bytes]), [["db/schema.sql", 25], ["src/a/x.ts", 20]]);
  assert.equal(a.map!.other, 3, "the lockfile, the generated file and .gitattributes are counted");
  assert.equal(codebaseView(p, { focus: "src/a/x.ts" }, NOW, { scan: fakeScan().scan }).map, undefined, "a file has no Map");
  const empty = new Repo();
  assert.equal(codebaseView(project(empty.root, { db: ":memory:", projectsDir: tmp() }), {}, NOW, { scan: fakeScan().scan }).map, null);
});

// @req UI-32 ARCH-22
test("over MCP's tools/call the page's own read of wit_codebase (full) draws the Map and lists the entities; without full it stays the summary", () => {
  const r = new Repo();
  r.commit("init", { "src/a/x.ts": "export const x = 1;\n", "src/b/y.ts": "export const y = 1;\n", "db/schema.sql": "create table t (id int);\n", "Dockerfile": "FROM node:24\n" }, NOW - DAY);
  const p = project(r.root, { db: ":memory:", projectsDir: tmp() });
  const ask = (args: Record<string, unknown>) => (handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "wit_codebase", arguments: args } }, { call: (_, input) => tool.run(p, input, NOW) }) as { result: { structuredContent: CodebaseAnswer } }).result.structuredContent;
  for (const full of ["1", true]) {
    const a = ask({ focus: "", range: "7d", full });
    assert.deepEqual(a.map!.files.map((f) => f.path), ["Dockerfile", "db/schema.sql", "src/a/x.ts", "src/b/y.ts"]);
    const html = cvRenderMap(a.map, { colour: "flags", focus: null, sel: null, entities: a.entities, href: () => "#code" });
    for (const f of ["src/a/x.ts", "src/b/y.ts"]) assert.ok(html.includes(`data-path="${f}"`), f);
    // The API, Data and Infra levels draw from these: nothing of Wit's own answer is left out.
    const own = tool.run(p, { focus: "", range: "7d" }, NOW) as CodebaseAnswer;
    assert.ok(a.graphs && a.entities!.some((e) => e.kind === "table") && a.entities!.some((e) => e.kind !== "table"), JSON.stringify(a.entities));
    assert.deepEqual([a.entities, a.graphs], [own.entities, own.graphs]);
  }
  for (const args of [{}, { full: "0" }, { full: false }]) assert.equal(typeof ask(args).map!.files, "number", `${JSON.stringify(args)}: an agent's summary`);
});

// @req ARCH-11
test("the Map's tree is listed through the project's git runner, as its SDLC read is", () => {
  const r = new Repo();
  r.commit("init", { "src/a/x.ts": "export const x = 1;\n" }, NOW - DAY);
  const p = project(r.root, { db: ":memory:", projectsDir: tmp() });
  const asked: string[] = [];
  p.git = (root, args, opts) => (asked.push(args[0]!), runGit(root, args, opts));
  assert.deepEqual(codebaseView(p, {}, NOW, { scan: fakeScan().scan }).map!.files.map((f) => f.path), ["src/a/x.ts"]);
  assert.ok(asked.includes("ls-tree"), asked.join(", "));
});
