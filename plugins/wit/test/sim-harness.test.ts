// The simulated project's scenario harness (DEF-6): the declaration layer (test/sim/time.ts,
// scenario-types.ts, truth.ts, scenarios/**) states what a scenario is and what Wit should say about
// it, without reading Wit's code; the build layer (test/sim/build/) turns a declaration into a repo.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import test from "node:test";
import * as now from "./e2e/now.ts";
import * as seed from "./e2e/req-shell-seed.ts";
import { scenario, type Step } from "./sim/scenario-types.ts";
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
  for (const m of src.matchAll(/^\s*(?:import|export)\s+(type\s+)?(?:[^'";]*?\s+from\s*)?["']([^"']+)["']/gm)) out.push({ spec: m[2]!, typeOnly: !!m[1] });
  for (const m of src.matchAll(/\bimport\s*\(\s*["']([^"']+)["']/g)) out.push({ spec: m[1]!, typeOnly: false });
  return out;
}

/** The declaration layer: the clock, the scenario and truth types, truth, the lifecycle oracle and every scenario. */
function declarationLayer(): string[] {
  const walk = (d: string): string[] => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith(".ts") ? [join(d, e.name)] : [])) : []);
  return [...["time.ts", "scenario-types.ts", "truth.ts", "lifecycle.ts"].map((f) => join(SIM, f)).filter((f) => existsSync(f)), ...walk(join(SIM, "scenarios"))];
}

// @req DEF-6
test("the declaration layer imports only itself and types from src/core/definitions.ts, so a scenario's truth never comes from the code it checks", () => {
  assert.deepEqual(importsOf(`import type { A } from "./a.ts";\nimport {\n  b,\n} from "../b.ts";\nexport { c } from "./c.ts";\nexport type { D } from "./d.ts";\nimport "./e.ts";\nconst f = await import("./f.ts");\nexport const g = 1;`), [
    { spec: "./a.ts", typeOnly: true }, { spec: "../b.ts", typeOnly: false }, { spec: "./c.ts", typeOnly: false }, { spec: "./d.ts", typeOnly: true }, { spec: "./e.ts", typeOnly: false }, { spec: "./f.ts", typeOnly: false },
  ]);
  const layer = declarationLayer();
  assert.ok(layer.length >= 3, "time.ts, scenario-types.ts and truth.ts at least");
  const definitions = resolve(SIM, "../../src/core/definitions.ts");
  const inLayer = (p: string) => layer.includes(p) || p.startsWith(join(SIM, "scenarios") + sep);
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
