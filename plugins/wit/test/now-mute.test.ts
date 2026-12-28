// Mute in Now (ARCH-31, slice 12b): the Code tab's answer (wit_codebase) carries Now's flags with the mutes applied,
// read from the main store alone (never history.db). On the Map a family on a file is muted when every Now flag that
// puts it there is muted (a reason Now has no flag for, such as a function flagged by change risk alone, keeps it
// painted); the answer lists Now's flags with their keys for the panel's Mute (page-only: never over MCP), and marks
// its cycles and rule breaks muted so the key numbers read "3 (1 muted)" (a muted flag still counts).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { MAP_PLACES, mutedOnMap, type NowFlag, withNowMutes } from "../src/analyze/mutes.ts";
import { RULES } from "../src/analyze/history/findings.ts";
import type { CodebaseAnswer, MapFamily } from "../src/analyze/codebaseTypes.ts";
import { scanCode } from "../src/collect/codescan.ts";
import { historyPath } from "../src/core/history.ts";
import { ruleIds } from "../src/analyze/architecture.ts";
import { answer, project, refreshSdlc, TOOLS } from "../src/surfaces/api.ts";
import { Repo } from "./sdlc-helpers.ts";

type Any = Record<string, any>;
const key = (rule: string, paths: string[], name: string | null = null) => ({ rule, paths, owner: null, name });
const flag = (family: string, k: ReturnType<typeof key>): NowFlag => ({ family, rule: k.rule.replace(/:.*/, ""), severity: 1, key: k });
/** Now's flags as nowFlags gives them: held, and muted. */
const now = (held: NowFlag[], muted: NowFlag[]) => ({ held, muted });

// @req ARCH-31
test("on the Map, a family on a file is muted when every Now flag that puts it there is muted: complexity on its file, a file cycle on each member, a layer break on the importing file; a hub, a module cycle or a break's target puts no glyph there", () => {
  const cycle = flag("cycles", key("file-cycle", ["src/a.ts", "src/b.ts"]));
  const [walk, run, only] = [flag("complexity", key("cyclomatic", ["src/a.ts"], "walk")), flag("complexity", key("cyclomatic", ["src/a.ts"], "run")), flag("complexity", key("cyclomatic", ["src/c.ts"], "only"))];
  const [xq, xr, yq] = [flag("coupling", key("layer-break:r1", ["src/x.ts", "src/q.ts"])), flag("coupling", key("layer-break:r1", ["src/x.ts", "src/r.ts"])), flag("coupling", key("layer-break:r1", ["src/y.ts", "src/q.ts"]))];
  const hub = flag("coupling", key("hub", ["src/h.ts"]));
  const mod = flag("cycles", key("module-cycle", ["src/api", "src/db"]));
  const on = mutedOnMap(now([run, xr], [cycle, walk, only, xq, yq, hub, mod]));
  assert.deepEqual([on("src/a.ts", "cycles"), on("src/b.ts", "cycles")], [true, true], "the cycle's members");
  assert.deepEqual([on("src/a.ts", "complexity"), on("src/c.ts", "complexity")], [false, true], "a.ts's run is still held");
  assert.deepEqual([on("src/x.ts", "coupling"), on("src/y.ts", "coupling"), on("src/q.ts", "coupling")], [false, true, false], "x.ts's break into r.ts is held; q.ts imports nothing");
  assert.deepEqual([on("src/h.ts", "coupling"), on("src/api", "cycles"), on("src/a.ts", "hotspot"), on("src/z.ts", "cycles")], [false, false, false, false], "no glyph of its own, or no Now flag there");
  assert.equal(mutedOnMap(now([cycle], []))("src/a.ts", "cycles"), false, "held: not muted");
});

// @req ARCH-31
test("every state rule has its places on the Map, and a muted flag marks its own family there: the rule table is RULES' own, so a new rule can't go unmarked", () => {
  assert.deepEqual(Object.keys(MAP_PLACES).sort(), Object.values(RULES).map((r) => r.rule).sort());
  const paths = ["src/a.ts", "src/b.ts"];
  for (const r of Object.values(RULES)) {
    const on = mutedOnMap(now([], [flag(r.family, key(r.rule, paths))]));
    const at = MAP_PLACES[r.rule](paths);
    assert.deepEqual(paths.map((p) => on(p, r.family as MapFamily)), paths.map((p) => at.includes(p)), r.rule);
  }
  assert.deepEqual([MAP_PLACES.cyclomatic(paths), MAP_PLACES["layer-break"](paths), MAP_PLACES["file-cycle"](paths), MAP_PLACES.hub(paths), MAP_PLACES["module-cycle"](paths)], [["src/a.ts"], ["src/a.ts"], paths, [], []]);
  const odd = mutedOnMap(now([], [flag("hotspot", key("cyclomatic", ["src/a.ts"], "run"))]));
  assert.deepEqual([odd("src/a.ts", "hotspot"), odd("src/a.ts", "complexity")], [true, false], "the flag's own family, not one the rule implies");
});

/** A codebase answer with only what the mutes touch. */
const answerOf = (over: Partial<CodebaseAnswer>): CodebaseAnswer => ({
  level: "system", focus: "", depth: 1, scanned: { files: 0, skipped: 0, at: null, pending: 0 }, approximate: true, notes: [],
  key: { modules: 0, cycles: 0, ruleBreaks: 0, hotspots: 0, hubs: 0, orphans: 0, designBreaks: 0 }, modules: [], edges: [], cycles: [], ruleBreaks: [], insights: [], external: [], ...over,
});

// @req ARCH-31
test("the answer lists Now's flags with their keys, muted ones said so, in one order; a cycle or rule break it shows is muted when Now's flag for it is (by the layering rule's id), and still counted", () => {
  const rules = [{ from: "src/api/**", mustNot: "src/db/**" }, { from: "src/ui/**", mustNot: "src/db/**", id: "ui-db" }];
  const [id] = ruleIds(rules);
  const text = (r: (typeof rules)[number]) => `${r.from} must not import ${r.mustNot}`;
  const brk = (from: string, to: string, r: (typeof rules)[number]) => ({ rule: text(r), from, to, line: 1, spec: "x" });
  const a = answerOf({
    cycles: [{ members: ["src/api", "src/db"], edges: 2 }, { members: ["src/b.ts", "src/a.ts"], edges: 2 }, { members: ["src/ui", "src/db"], edges: 2 }],
    ruleBreaks: [brk("src/api/a.ts", "src/db/q.ts", rules[0]!), brk("src/api/b.ts", "src/db/q.ts", rules[0]!), brk("src/ui/v.ts", "src/db/q.ts", rules[1]!)],
  });
  const muted = [flag("cycles", key("module-cycle", ["src/api", "src/db"])), flag("cycles", key("file-cycle", ["src/a.ts", "src/b.ts"])), flag("coupling", key(`layer-break:${id}`, ["src/api/a.ts", "src/db/q.ts"])), flag("coupling", key("layer-break:ui-db", ["src/ui/v.ts", "src/db/q.ts"]))];
  const held = [flag("complexity", key("cyclomatic", ["src/a.ts"], "run")), flag("coupling", key(`layer-break:${id}`, ["src/api/b.ts", "src/db/q.ts"]))];
  const out = withNowMutes(a, now(held, muted), rules);
  assert.deepEqual(out.cycles.map((c) => !!c.muted), [true, true, false], "a module cycle, a file cycle (members in path order), one not muted");
  assert.deepEqual(out.ruleBreaks.map((b) => !!b.muted), [true, false, true], "by the rule's own id");
  assert.deepEqual([out.key, a.cycles[0]!.muted], [a.key, undefined], "still counted; the answer given isn't changed");
  assert.deepEqual(out.now, [
    ["cyclomatic", ["src/a.ts"], "run", 0],
    ["file-cycle", ["src/a.ts", "src/b.ts"], null, 1],
    [`layer-break:${id}`, ["src/api/a.ts", "src/db/q.ts"], null, 1],
    [`layer-break:${id}`, ["src/api/b.ts", "src/db/q.ts"], null, 0],
    ["layer-break:ui-db", ["src/ui/v.ts", "src/db/q.ts"], null, 1],
    ["module-cycle", ["src/api", "src/db"], null, 1],
  ], "each a tuple (rule, paths, name, muted), by rule, then paths");
});

/** A repo whose src/api files break the rule "src/api/** must not import src/db/**" (three breaks), read into a project with its store in memory. */
function breaksProject() {
  const r = new Repo();
  mkdirSync(join(r.root, ".claude"), { recursive: true });
  const imp = (name: string) => `import { q } from "../db/q";\nexport const ${name} = q;\n`;
  r.commit("feat: api reads the db", {
    ".claude/wit.json": JSON.stringify({ architecture: { rules: [{ from: "src/api/**", mustNot: "src/db/**" }] } }),
    "src/db/q.ts": "export const q = 1;\n", "src/api/a.ts": imp("a"), "src/api/b.ts": imp("b"), "src/api/c.ts": imp("c"),
  }, Date.UTC(2026, 3, 1));
  const p = project(r.root, { db: ":memory:" });
  scanCode(p.db, p.root, { generated: () => false });
  refreshSdlc(p, Date.now(), 0);
  const ask = (name: string, args: Record<string, unknown> = {}) => answer(name, args, { root: p.root, sdlcMinMs: 0 }) as Any;
  return { p, ask };
}

// @req ARCH-31
test("with history.db absent, Mute then Unmute in Now through the Code tab's answer: the break's glyph muted on a.ts alone, \"3 (1 muted)\" from its rule breaks, its flag listed muted with its key, and back; over MCP the answer carries no keys", () => {
  const { p, ask } = breaksProject();
  const read = () => {
    const a = ask("wit_codebase");
    const by = Object.fromEntries((a.map.files as Any[]).map((f) => [f.path, f.flags]));
    return { a, coupling: ["src/api/a.ts", "src/api/b.ts"].map((f) => by[f].find((x: Any) => x.family === "coupling")) };
  };
  const before = read();
  assert.deepEqual([before.a.key.ruleBreaks, before.a.ruleBreaks.filter((b: Any) => b.muted).length], [3, 0]);
  assert.deepEqual(before.coupling, [{ family: "coupling", observed: true }, { family: "coupling", observed: true }]);
  const [rule, paths, name, m] = before.a.now.find((f: Any) => f[1][0] === "src/api/a.ts");
  assert.deepEqual([rule, paths, name, m], [before.a.now[0][0], ["src/api/a.ts", "src/db/q.ts"], null, 0]);
  assert.match(rule, /^layer-break:[0-9a-f]{16}$/);
  const a = { key: { rule, paths, name } };
  assert.equal(ask("wit_mute", a.key).changed, true);
  const on = read();
  assert.deepEqual(on.coupling, [{ family: "coupling", observed: true, muted: true }, { family: "coupling", observed: true }], "a.ts's glyph muted, b.ts's not");
  assert.deepEqual([on.a.key.ruleBreaks, on.a.ruleBreaks.filter((b: Any) => b.muted).map((b: Any) => b.from)], [3, ["src/api/a.ts"]], "\"3 (1 muted)\"");
  assert.equal(on.a.now.find((f: Any) => f[1][0] === "src/api/a.ts")[3], 1);
  assert.equal(ask("wit_unmute", a.key).changed, true);
  const off = read();
  assert.deepEqual([off.coupling, off.a.ruleBreaks.some((b: Any) => b.muted)], [before.coupling, false]);
  assert.equal(existsSync(historyPath(p.root)!), false, "Now never makes history.db");
  const mcp = TOOLS.find((t) => t.name === "wit_codebase")!.mcpAnswer!(off.a) as Any;
  assert.equal("now" in mcp, false, "the keys are the page's, for its write: never over MCP");
  assert.equal(ask("wit_codebase", { focus: "src/api/a.ts" }).now, undefined, "a file's level has no Map, so no keys");
});
