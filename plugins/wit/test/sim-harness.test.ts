// The simulated project's scenario harness (DEF-6): the declaration layer (test/sim/time.ts,
// scenario-types.ts, infra.ts, truth.ts, scenarios/**) states what a scenario is and what Wit should say about
// it, without reading Wit's code; the build layer (test/sim/build/) turns a declaration into a repo.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import test from "node:test";
import * as now from "./e2e/now.ts";
import * as seed from "./e2e/req-shell-seed.ts";
import { changes, entityStates, flagStates, fold, same, scenario, type Step, taggedSteps, trees } from "./sim/scenario-types.ts";
import * as T from "./sim/time.ts";
import { headTruth } from "./sim/truth.ts";
import { DAY, HOUR, NOW } from "./sim/time.ts";

const SIM = join(import.meta.dirname, "sim");

// @req DEF-6
test("the sim's time constants live in one file with no imports, and the seeds give the same values", () => {
  assert.deepEqual([T.MIN, T.HOUR, T.DAY], [60_000, 3_600_000, 86_400_000]);
  assert.equal(T.NOW, Date.parse(T.NOW_ISO));
  assert.deepEqual([seed.MIN, seed.HOUR, seed.DAY, seed.NOW], [T.MIN, T.HOUR, T.DAY, T.NOW]);
  assert.deepEqual([now.NOW, now.NOW_ISO], [T.NOW, T.NOW_ISO]);
  assert.doesNotMatch(readFileSync(join(SIM, "time.ts"), "utf8"), /^\s*(import|export\s.*\sfrom)\b/m);
  // The browser tests and their seeds take them from there too, never a copy of their own.
  const e2e = join(import.meta.dirname, "e2e");
  const copies = readdirSync(e2e).filter((f) => f.endsWith(".ts")).flatMap((f) => {
    const src = readFileSync(join(e2e, f), "utf8");
    return [...src.matchAll(/^\s*(?:export\s+)?const\s+(MIN|HOUR|DAY|NOW\w*)\s*=/gm)].map((m) => `${f}: ${m[1]}`).concat(/WIT_E2E_NOW\s*\?\?/.test(src) ? [`${f}: NOW's default`] : []);
  });
  assert.deepEqual(copies, []);
});

/** Every module a source names: static imports and re-exports (`type` when only types are imported) and dynamic imports. */
function importsOf(src: string): { spec: string; typeOnly: boolean }[] {
  const out: { spec: string; typeOnly: boolean }[] = [];
  // An import clause holds no backtick, so source text written in a template string is not read as an import.
  for (const m of src.matchAll(/^\s*(?:import|export)\s+(type\s+)?(?:[^'"`;]*?\s+from\s*)?["']([^"']+)["']/gm)) out.push({ spec: m[2]!, typeOnly: !!m[1] });
  for (const m of src.matchAll(/\bimport\s*\(\s*["']([^"']+)["']/g)) out.push({ spec: m[1]!, typeOnly: false });
  return out;
}

const CORPUS = join(import.meta.dirname, "corpus");
/** The declaration layer: the clock, the scenario and truth types, truth, the lifecycle oracle, the briefing's truth, every scenario and every labelled corpus. A sealed corpus (a folder with a SEAL.json) is left out: its fixtures are the source a detector reads as text, never code that runs. */
function declarationLayer(): string[] {
  const walk = (d: string): string[] => (existsSync(d) && !existsSync(join(d, "SEAL.json")) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith(".ts") ? [join(d, e.name)] : [])) : []);
  return [...["time.ts", "scenario-types.ts", "infra.ts", "truth.ts", "lifecycle.ts", "briefing-truth.ts"].map((f) => join(SIM, f)).filter((f) => existsSync(f)), ...walk(join(SIM, "scenarios")), ...walk(CORPUS)];
}

// @req DEF-6
test("the declaration layer (with the lifecycle oracle and the labelled corpora) imports only itself and types from src/core/definitions.ts, so a scenario's truth never comes from the code it checks", () => {
  assert.deepEqual(importsOf(`import type { A } from "./a.ts";\nimport {\n  b,\n} from "../b.ts";\nexport { c } from "./c.ts";\nexport type { D } from "./d.ts";\nimport "./e.ts";\nconst f = await import("./f.ts");\nexport const g = 1;\nexport const h = () =>\n  \`import x from "node:fs";\`;`), [
    { spec: "./a.ts", typeOnly: true }, { spec: "../b.ts", typeOnly: false }, { spec: "./c.ts", typeOnly: false }, { spec: "./d.ts", typeOnly: true }, { spec: "./e.ts", typeOnly: false }, { spec: "./f.ts", typeOnly: false },
  ]);
  const layer = declarationLayer();
  assert.ok(layer.includes(join(CORPUS, "solid-s", "scenario.ts")) && layer.includes(join(CORPUS, "tdd-git", "scenario.ts")), "a labelled corpus's scenario is in the layer");
  assert.deepEqual(layer.filter((f) => f.startsWith(join(CORPUS, "endpoints-node") + sep)), [], "a sealed corpus's fixtures are source under test, read as text and never run, so they are not in the layer");
  const missing = layer.filter((f) => !existsSync(f));
  assert.deepEqual(missing, [], "time.ts, scenario-types.ts, infra.ts, truth.ts and lifecycle.ts are all there");
  const definitions = resolve(SIM, "../../src/core/definitions.ts");
  const inLayer = (p: string) => layer.includes(p) || p.startsWith(join(SIM, "scenarios") + sep) || p.startsWith(CORPUS + sep);
  const wrong = layer.flatMap((f) =>
    importsOf(readFileSync(f, "utf8")).flatMap(({ spec, typeOnly }) => {
      const target = spec.startsWith(".") ? resolve(dirname(f), spec) : spec;
      return inLayer(target) || (typeOnly && target === definitions) ? [] : [`${f.slice(SIM.length + 1)} imports ${spec}`];
    }),
  );
  assert.deepEqual(wrong, []);
});

const tiny = (more: Partial<Step>[] = []): Step[] => [
  { id: "c0", at: NOW - 3 * DAY, msg: "chore: start", files: { "src/a.ts": "a\n" } },
  { id: "f1", at: NOW - 2 * DAY, msg: "feat: f", branch: "feature/f", files: { "src/f.ts": "f\n" }, worktree: "f" },
  { id: "c1", at: NOW - DAY, msg: "Merge branch 'feature/f'", parents: ["c0", "f1"], files: {}, tag: { name: "v1.0.0", message: "Release v1.0.0" } },
  ...more.map((m, i) => ({ id: `x${i}`, at: NOW - HOUR, msg: "x", files: {}, ...m })),
];

// @req DEF-6
test("scenario() returns its declaration as plain data, and refuses one whose steps don't hold together", () => {
  const s = scenario({ name: "tiny", steps: tiny(), expect: { head: { modules: { src: { cycles: 1 } } } }, limits: { SVG_MAX_NODES: 5 } });
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s, "nothing but data: no functions, dates or classes");
  assert.equal(s.steps[2]!.parents![1], "f1");
  const bad = (steps: Step[]) => assert.throws(() => scenario({ name: "bad", steps, expect: {} }));
  bad([...tiny(), { id: "c0", at: NOW, msg: "again", files: {} }]);
  bad([{ id: "c0", at: NOW, msg: "first", files: {}, parents: ["later"] }, { id: "later", at: NOW, msg: "x", files: {} }]);
  bad(tiny([{ tag: { name: "v2", on: "nowhere" } }]));
  bad(tiny([{ at: NOW - HOUR + 1 }]));
  bad(tiny([{ worktree: "main-too" }]));
  bad(tiny([{ reports: [{ id: "r", path: "junit.xml", at: NOW, kind: "junit", cases: [] }, { id: "r", path: "junit.xml", at: NOW, kind: "junit", cases: [] }] }]));
  assert.throws(() => scenario({ name: "bad", steps: [], expect: {} }), /no steps/);
  assert.throws(() => scenario({ name: "bad", steps: tiny([{ at: NOW + 1 }]), expect: {} }), /x0: its time is not whole seconds/);
});

// @req DEF-6
test("each tag names one commit, in one place: a plain or annotated tag its own step, one with `on` the step it names", () => {
  const s = scenario({
    name: "tags",
    expect: {},
    steps: [
      { id: "c0", at: NOW - 3 * HOUR, msg: "a", files: {}, tag: "v1.0.0" },
      { id: "c1", at: NOW - 2 * HOUR, msg: "b", files: {}, tag: { name: "v1.1.0", message: "Release v1.1.0" } },
      { id: "c2", at: NOW - HOUR, msg: "c", files: {}, tag: { name: "v0.9.0", on: "c0" } },
      { id: "c3", at: NOW, msg: "d", files: {} },
    ],
  });
  assert.deepEqual(taggedSteps(s), [{ name: "v1.0.0", commit: "c0" }, { name: "v1.1.0", commit: "c1" }, { name: "v0.9.0", commit: "c0" }]);
});

// @req DEF-6
test("HEAD's truth comes from the declarations alone: the files a merge leaves, the universe without links and declared outsiders, area as declared bytes, and each module's declared family counts", () => {
  const s = scenario({
    name: "head",
    steps: [
      { id: "c0", at: NOW - 3 * DAY, msg: "start", files: { "src/core/a.ts": "héllo\n", "src/core/b.ts": "b\n", "src/ui/v.ts": "v\n", "bin/run": { mode: "100755", content: "#!/bin/sh\n" }, "link": { mode: "120000", content: "src/core/a.ts" }, "package-lock.json": "{}\n" } },
      { id: "f1", at: NOW - 2 * DAY, msg: "move b", branch: "feature/f", files: { "src/core/b.ts": null, "src/ui/w.ts": "w w\n" } },
      { id: "c1", at: NOW - DAY, msg: "grow a", files: { "src/core/a.ts": "héllo again\n" } },
      { id: "c2", at: NOW - HOUR, msg: "Merge branch 'feature/f'", parents: ["c1", "f1"], files: {} },
      { id: "f2", at: NOW - 60_000, msg: "not merged", branch: "feature/f", files: { "src/ui/late.ts": "x\n" } },
    ],
    expect: { head: { modules: { "src/core": { cycles: 1 }, "src/ui": { cycles: 1, hotspot: 2 } }, outside: ["package-lock.json"] } },
  });
  assert.deepEqual(headTruth(s), {
    files: ["bin/run", "link", "package-lock.json", "src/core/a.ts", "src/ui/v.ts", "src/ui/w.ts"],
    universe: ["bin/run", "src/core/a.ts", "src/ui/v.ts", "src/ui/w.ts"],
    area: { "bin/run": 10, "src/core/a.ts": 13, "src/ui/v.ts": 2, "src/ui/w.ts": 4 },
    modules: { "src/core": { files: 1, area: 13, families: { cycles: 1 } }, "src/ui": { files: 2, area: 6, families: { cycles: 1, hotspot: 2 } } },
  });
  assert.deepEqual(headTruth({ ...s, head: "feature/f" }).files, ["bin/run", "link", "package-lock.json", "src/core/a.ts", "src/ui/late.ts", "src/ui/v.ts", "src/ui/w.ts"], "HEAD is the newest step on the checked-out branch");
  assert.deepEqual(headTruth({ ...s, expect: {} }).modules, {}, "no modules declared, none expected");
});

/** Steps over one file each, on main unless a branch is named. */
const line = (n: number, more: (i: number) => Partial<Step> = () => ({})): Step[] =>
  Array.from({ length: n }, (_, i) => ({ id: `c${i}`, at: NOW - (n - i) * HOUR, msg: `change ${i}`, files: { [`src/f${i}.ts`]: `${i}\n` }, ...more(i) }));
const cycle = (id: string, ...subjects: string[]) => ({ id, family: "cycles" as const, rule: "file-cycle", subjects });

// @req DEF-6
test("a step declares by id each finding it introduces, updates, regroups or removes and each event it is; scenario() refuses an id that doesn't hold together", () => {
  const steps = line(6, (i): Partial<Step> => ([
    { introduces: [cycle("k1", "src/a.ts", "src/b.ts"), { id: "r1", family: "coupling", rule: "layer-break", subjects: ["src/ui/v.ts", "src/store/s.ts"], likely: true }] },
    { updates: [{ id: "k1", subjects: ["src/a.ts", "src/b.ts", "src/c.ts"], severity: 2 }], events: [{ id: "e1", family: "tdd", rule: "no-test", subjects: ["src/a.ts"], likely: true }] },
    { introduces: [cycle("k2", "src/d.ts", "src/e.ts")] },
    { regroups: [{ from: ["k1", "k2"], into: [cycle("k1", "src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "src/e.ts")], survivor: "k1" }] },
    { regroups: [{ from: ["k1"], into: [cycle("k1", "src/a.ts", "src/b.ts"), cycle("k3", "src/d.ts", "src/e.ts")], survivor: "k1" }], entities: { adds: [{ id: "GET /x", kind: "endpoint", name: "GET /x" }] } },
    { removes: ["k3", "r1"], introduces: [cycle("k2", "src/d.ts", "src/e.ts")], entities: { removes: ["GET /x"] } },
  ] satisfies Partial<Step>[])[i]!);
  const s = scenario({ name: "flags", steps, expect: {}, limits: { horizon: 40 } });
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s, "still nothing but data");
  const bad = (i: number, more: Partial<Step>, why: RegExp) => assert.throws(() => scenario({ name: "bad", steps: steps.map((st, k) => (k === i ? { ...st, ...more } : st)), expect: {} }), why);
  bad(1, { introduces: [cycle("k1", "src/a.ts")] }, /c1: introduces k1, which already holds/);
  bad(0, { updates: [{ id: "k9", severity: 2 }] }, /c0: updates k9, which doesn't hold/);
  bad(5, { removes: ["k1", "k9"] }, /c5: removes k9, which doesn't hold/);
  bad(3, { regroups: [{ from: ["k1", "k2"], into: [cycle("k1", "src/a.ts")], survivor: "k2" }] }, /c3: a regroup's survivor k2 is not one of its groups/);
  bad(3, { regroups: [{ from: ["k1", "k2"], into: [cycle("k4", "src/a.ts")], survivor: "k4" }] }, /c3: a regroup's survivor k4 is not one of the ids it regroups/);
  bad(3, { regroups: [{ from: ["k1", "k9"], into: [cycle("k1", "src/a.ts")], survivor: "k1" }] }, /c3: regroups k9, which doesn't hold/);
  bad(4, { regroups: [{ from: ["k1"], into: [cycle("k1", "src/a.ts"), cycle("r1", "src/d.ts")], survivor: "k1" }] }, /c4: regroups into r1, which already holds/);
  bad(5, { introduces: [{ ...cycle("k2", "src/d.ts"), rule: "module-cycle" }] }, /c5: k2 was cycles\/file-cycle, now cycles\/module-cycle/);
  bad(2, { events: [{ id: "e1", family: "tdd", rule: "no-test", subjects: [] }] }, /c2: event e1 named twice/);
  bad(0, { entities: { removes: ["GET /x"] } }, /c0: removes entity GET \/x, which doesn't exist/);
  bad(5, { entities: { adds: [{ id: "GET /x", kind: "endpoint", name: "GET /x" }] } }, /c5: adds entity GET \/x, which exists/);
});

// @req DEF-6
test("a step declares by id each entity it adds, changes or removes, with its attributes; scenario() refuses a change to an entity that doesn't exist and an id that changes its kind", () => {
  const users = { id: "db:public.users", kind: "table", name: "public.users", attrs: { fks: [] as string[] } };
  const steps = line(4, (i): Partial<Step> => ([
    { entities: { adds: [users, { id: "GET /users", kind: "endpoint", name: "GET /users", attrs: { handler: "listUsers" } }] } },
    { entities: { changes: [{ ...users, attrs: { fks: ["db:public.orgs"] } }] } },
    { entities: { removes: ["GET /users"], adds: [{ id: "db:public.orgs", kind: "table", name: "public.orgs" }], changes: [{ id: "db:public.orgs", kind: "table", name: "public.orgs", attrs: { fks: ["db:public.users"] } }] } },
    { entities: { removes: ["db:public.orgs"] } },
  ] satisfies Partial<Step>[])[i]!);
  const s = scenario({ name: "entities", steps, expect: {} });
  const open = entityStates(s);
  const ids = (st: string) => [...open.get(st)!.keys()].sort();
  assert.deepEqual([ids("c0"), ids("c2"), ids("c3")], [["GET /users", "db:public.users"], ["db:public.orgs", "db:public.users"], ["db:public.users"]]);
  assert.deepEqual(open.get("c1")!.get("db:public.users")!.attrs, { fks: ["db:public.orgs"] });
  assert.deepEqual(open.get("c2")!.get("db:public.orgs")!.attrs, { fks: ["db:public.users"] }, "added, then changed in the same step");
  assert.deepEqual([...entityStates(s, ["c1"]).keys()], ["c1"], "only the wanted steps");
  const bad = (i: number, more: Partial<Step>, why: RegExp) => assert.throws(() => scenario({ name: "bad", steps: steps.map((st, k) => (k === i ? { ...st, ...more } : st)), expect: {} }), why);
  bad(3, { entities: { changes: [{ id: "GET /users", kind: "endpoint", name: "GET /users" }] } }, /c3: changes entity GET \/users, which doesn't exist/);
  bad(1, { entities: { changes: [{ ...users, kind: "column" }] } }, /c1: entity db:public.users was table, now column/);
  bad(3, { entities: { removes: ["db:public.orgs"], adds: [{ id: "GET /users", kind: "route", name: "GET /users" }] } }, /c3: entity GET \/users was endpoint, now route/);
});

// @req DEF-6
test("each step's open findings come from the declarations alone: a merge brings in what its branch changed since they parted, so a side branch that introduces and then fixes a cycle nets nothing, and one that keeps it lands it", () => {
  const s = scenario({
    name: "side",
    steps: [
      { id: "c0", at: NOW - 5 * HOUR, msg: "start", files: {}, introduces: [cycle("k0", "src/a.ts", "src/b.ts")] },
      { id: "f1", at: NOW - 4 * HOUR, msg: "try", branch: "feature/f", files: {}, introduces: [cycle("k1", "src/c.ts", "src/d.ts")], updates: [{ id: "k0", severity: 3 }] },
      { id: "f2", at: NOW - 3 * HOUR, msg: "undo", branch: "feature/f", files: {}, removes: ["k1"] },
      { id: "c1", at: NOW - 2 * HOUR, msg: "Merge branch 'feature/f'", parents: ["c0", "f2"], files: {} },
      { id: "g1", at: NOW - 90 * 60_000, msg: "keep", branch: "feature/g", parents: ["c1"], files: {}, introduces: [cycle("k2", "src/e.ts", "src/f.ts")] },
      { id: "c2", at: NOW - HOUR, msg: "Merge branch 'feature/g'", parents: ["c1", "g1"], files: {} },
    ],
    expect: {},
  });
  const open = flagStates(s);
  const ids = (st: string) => [...open.get(st)!.keys()].sort();
  assert.deepEqual(ids("f1"), ["k0", "k1"]);
  assert.deepEqual(ids("c1"), ["k0"], "the branch's cycle came and went: nothing of it lands");
  assert.equal(open.get("c1")!.get("k0")!.severity, 3, "its other change lands");
  assert.deepEqual(open.get("c0")!.get("k0"), { id: "k0", family: "cycles", rule: "file-cycle", subjects: ["src/a.ts", "src/b.ts"], severity: 1, likely: false });
  assert.deepEqual(ids("c2"), ["k0", "k2"]);
});

// @req DEF-6
test("trees and each step's changes come from one fold that keeps only the states later steps need: the same trees and changes as building each step's tree on its own", () => {
  const s = scenario({
    name: "fold",
    steps: [
      ...line(3),
      { id: "f1", at: NOW - 3 * 60_000, msg: "side", branch: "feature/f", parents: ["c1"], files: { "src/f0.ts": "side\n", "src/f1.ts": null } },
      { id: "m1", at: NOW - 2 * 60_000, msg: "Merge", parents: ["c2", "f1"], files: { "src/m.ts": "m\n" } },
      { id: "c3", at: NOW - 60_000, msg: "same again", files: { "src/m.ts": "m\n", "src/f2.ts": null } },
    ],
    expect: {},
  });
  const all = trees(s);
  const byHand = new Map(s.steps.map((st) => [st.id, all.get(st.id)!]));
  assert.deepEqual([...byHand.get("m1")!.keys()].sort(), ["src/f0.ts", "src/f2.ts", "src/m.ts"]);
  assert.equal(byHand.get("m1")!.get("src/f0.ts"), "side\n");
  const seen: [string, object][] = [];
  const kept = fold(s, (st) => st.files, { want: ["c3"], onStep: (st, delta) => seen.push([st.id, delta]) });
  assert.deepEqual([...kept.keys()], ["c3"], "only the wanted states are kept");
  assert.deepEqual(kept.get("c3"), byHand.get("c3"));
  const parent = (id: string) => ({ c0: undefined, c1: "c0", c2: "c1", f1: "c1", m1: "c2", c3: "m1" })[id];
  assert.deepEqual(seen, s.steps.map((st) => [st.id, changes(parent(st.id) ? byHand.get(parent(st.id)!)! : new Map(), byHand.get(st.id)!)]));
  assert.deepEqual(seen.at(-1), ["c3", { "src/f2.ts": null }], "a file written as it was is no change");
  assert.deepEqual(trees(s, ["c1"]), new Map([["c1", byHand.get("c1")]]));
});

// @req DEF-6
test("same, the equality the fold and the oracle share, compares declared values by value: objects in any key order with an undefined key read as absent, arrays in order, and nothing equal to null or to a value of another shape", () => {
  assert.ok(same({ a: 1, b: [1, { c: "x" }] }, { b: [1, { c: "x" }], a: 1 }));
  assert.ok(same({ a: 1, b: undefined }, { a: 1 }));
  assert.ok(same("x", "x"));
  assert.ok(!same([1, 2], [2, 1]));
  assert.ok(!same([1], { 0: 1 }));
  assert.ok(!same({ a: 1 }, { a: 1, b: 2 }));
  assert.ok(!same({ a: 1 }, { a: 2 }));
  assert.ok(!same({ a: 1 }, null));
  assert.ok(!same(null, { a: 1 }));
  assert.ok(!same("1", 1));
  assert.ok(!same({ content: "a", mode: "100755" }, "a"));
});
