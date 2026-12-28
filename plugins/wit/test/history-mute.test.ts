// Mute and Unmute (ARCH-31, §4 Mute): a mute is kept in the main store (mutes, KEPT, no version raise)
// as (rule id, subject paths, symbol owner/name, the sha at mute). Now resolves it by (rule, path,
// owner.name) against workingTreeFacts, never reading history.db; History resolves it to a fid through
// the files at the mute's sha, so it survives renames, a HISTORY_VERSION bump and a layering rule
// inserted above it, and reads "mute target gone" once its commit left the chain. A muted flag still
// counts ("3 (1 muted)") but leaves Colour by Flags' data. The write tools are POST-only, never MCP and
// never in a snapshot; each change raises inputs_version and tells History (event: history).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { compactOf, type Frame, NO_HEAD, NO_RANGE, pageOf } from "../src/analyze/history/evolution.ts";
import { type Facts, findingsOf } from "../src/analyze/history/findings.ts";
import { inputsVersion } from "../src/analyze/history/inputs.ts";
import { type RangeItem, summarize, type SummaryInput } from "../src/analyze/history/summary.ts";
import { toMarkdown } from "../src/analyze/history/markdown.ts";
import { countLabel, GONE, keyOf, nowFlags, nowOf } from "../src/analyze/mutes.ts";
import { commitAt, type FlagsAt, resolveEach, resolveMutes } from "../src/analyze/history/mutes.ts";
import { FOLD_BASE, FOLDED } from "../src/analyze/history/fold-rows.ts";
import { scanCode } from "../src/collect/codescan.ts";
import { noteHead } from "../src/collect/ensure.ts";
import { readRefs } from "../src/collect/git.ts";
import { runGit } from "../src/collect/gitrun.ts";
import { historyFill } from "../src/collect/filler.ts";
import { onHistory } from "../src/collect/signal.ts";
import { HISTORY_VERSION, historyPath, openHistory } from "../src/core/history.ts";
import { addMute, keyText, type Mute, readMutes, removeMutes } from "../src/core/mutes.ts";
import { getMeta, openStore, OVERLAY_SEQ, setMeta } from "../src/core/store.ts";
import { answer, project, refreshSdlc, TOOLS } from "../src/surfaces/api.ts";
import { closeHistories } from "../src/surfaces/evolution.ts";
import { askedOf } from "../src/surfaces/mutes.ts";
import { SNAPSHOT_TOOLS } from "../src/surfaces/export.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { serveWeb } from "../src/surfaces/server.ts";
import { HOUR, Repo } from "./sdlc-helpers.ts";

const T0 = Date.UTC(2026, 3, 1);
const tool = (name: string) => TOOLS.find((t) => t.name === name)!;
type Any = Record<string, any>;

// ---------------------------------------------------------------- pure: the key, the count

// @req ARCH-31
test("a mute's key is the flag's rule id, its subject paths, and its symbol's owner and name: a layer break's rule id is the layering rule's own, cycles' paths in order", () => {
  const paths = ["src/a.ts", "src/b.ts", "src/core/c.ts", "src/lib/d.ts", ...[0, 1, 2, 3, 4].map((i) => `src/h/i${i}.ts`), ...[0, 1, 2, 3, 4].map((i) => `src/h/o${i}.ts`), "src/h/hub.ts"];
  const code = new Map<string, { name: string; cyclomatic: number }[]>(paths.map((p) => [p, []]));
  code.set("src/a.ts", [{ name: "run", cyclomatic: 2 }, { name: "run", cyclomatic: 25 }]);
  const edges: [string, string][] = [
    ["src/b.ts", "src/a.ts"], ["src/a.ts", "src/b.ts"],
    ["src/lib/d.ts", "src/core/c.ts"], ["src/core/c.ts", "src/lib/d.ts"],
    ...[0, 1, 2, 3, 4].map((i): [string, string] => [`src/h/i${i}.ts`, "src/h/hub.ts"]),
    ...[0, 1, 2, 3, 4].map((i): [string, string] => ["src/h/hub.ts", `src/h/o${i}.ts`]),
  ];
  const facts: Facts<string> = { paths: new Map(paths.map((p) => [p, p])), code, edges, key: { root: "src", depth: 1 }, rules: [{ from: "src/lib/**", mustNot: "src/core/**", id: "lib-core" }] };
  assert.deepEqual(findingsOf(facts).map((f) => keyOf(f, (k) => k)), [
    { rule: "cyclomatic", paths: ["src/a.ts"], owner: null, name: "run#1" },
    { rule: "file-cycle", paths: ["src/a.ts", "src/b.ts"], owner: null, name: null },
    { rule: "file-cycle", paths: ["src/core/c.ts", "src/lib/d.ts"], owner: null, name: null },
    { rule: "hub", paths: ["src/h/hub.ts"], owner: null, name: null },
    { rule: "layer-break:lib-core", paths: ["src/lib/d.ts", "src/core/c.ts"], owner: null, name: null },
    { rule: "module-cycle", paths: ["src/core", "src/lib"], owner: null, name: null },
  ]);
  assert.deepEqual([countLabel(3, 1), countLabel(3, 0), countLabel(0, 0)], ["3 (1 muted)", "3", "0"]);
});

// @req ARCH-31
test("a write's input is checked before anything is read: Now's key (rule, paths, owner, name) or History's fid and at, each refused naming what it takes", () => {
  assert.deepEqual(askedOf({ rule: "cyclomatic", paths: ["src/a.ts"], name: "run" }), { key: { rule: "cyclomatic", paths: ["src/a.ts"], owner: null, name: "run" } });
  assert.deepEqual(askedOf({ rule: "hub", paths: ["h.ts"], owner: null, name: null }), { key: { rule: "hub", paths: ["h.ts"], owner: null, name: null } });
  assert.deepEqual([askedOf({ fid: "s12", at: "ABCDEF1" }), askedOf({ fid: "abcdef0123456789" })], [{ fid: "s12", at: "ABCDEF1" }, { fid: "abcdef0123456789", at: null }]);
  const refused = (input: Record<string, unknown>, text: RegExp) => assert.throws(() => askedOf(input), (e: Error) => text.test(e.message), JSON.stringify(input));
  for (const bad of [{}, { rule: "" }, { rule: "a\nb", paths: ["a.ts"] }, { rule: "x".repeat(201), paths: ["a.ts"] }]) refused(bad, /^Invalid: rule is the flag's rule id, or give fid$/);
  for (const paths of ["src/a.ts", [], Array(101).fill("a.ts"), [3], ["x".repeat(1001)]]) refused({ rule: "hub", paths }, /^Invalid: paths is the flag's subject paths, 1 to 100 of them$/);
  refused({ rule: "cyclomatic", paths: ["src/a.ts"], name: 3 }, /^Invalid: name is the flag's symbol name, at most 300 characters$/);
  refused({ rule: "cyclomatic", paths: ["src/a.ts"], owner: "x".repeat(301) }, /^Invalid: owner is the flag's symbol owner/);
  for (const fid of [12, "not a fid!"]) refused({ fid }, /^Invalid: fid is a flag's fid/);
  for (const at of [12, "abc", "xyz1234"]) refused({ fid: "s1", at }, /^Invalid: at is the commit the flag is held at \(7 to 64 hex characters\)$/);
});

const key = (rule: string, paths: string[], name: string | null = null) => ({ rule, paths, owner: null, name });
const muteOf = (k: ReturnType<typeof key>, sha: string | null = "c1"): Mute => ({ ...k, sha, at: 1 });

// @req ARCH-31
test("Now's flags with the mutes resolved by key: a muted flag still counts, \"3 (1 muted)\", leaves held for muted, and a mute whose flag isn't in Now reads mute target gone", () => {
  const flag = (family: string, k: ReturnType<typeof key>) => ({ family, rule: k.rule, severity: 1, key: k });
  const [run, walk, jump, hub] = [key("cyclomatic", ["src/a.ts"], "run"), key("cyclomatic", ["src/a.ts"], "walk"), key("cyclomatic", ["src/a.ts"], "jump"), key("hub", ["src/h.ts"])];
  const all = [flag("complexity", run), flag("complexity", walk), flag("complexity", jump), flag("coupling", hub)];
  const n = nowOf(all, [muteOf(walk), muteOf(key("file-cycle", ["src/a.ts", "src/gone.ts"]))]);
  assert.deepEqual(n.counts, { complexity: { n: 3, muted: 1, label: "3 (1 muted)" }, coupling: { n: 1, muted: 0, label: "1" } });
  assert.deepEqual([n.held.map((f) => f.key.name), n.muted.map((f) => f.key.name)], [["run", "jump", null], ["walk"]]);
  assert.deepEqual(n.mutes.map((m) => [m.rule, m.state]), [["cyclomatic", "muted"], ["file-cycle", GONE]]);
  assert.deepEqual(nowOf([], []), { held: [], muted: [], counts: {}, mutes: [] });
});

// @req ARCH-31
test("each mute resolved against what its commit holds: muted with its flag's fid, that commit's pending or gone, gone when its flag isn't there or it was muted before git was read", () => {
  const cycle = key("file-cycle", ["src/a.ts", "src/b.ts"]);
  const at: Record<string, FlagsAt> = { c1: new Map([[keyText(cycle), "s1"]]), c2: "pending", c3: GONE };
  const seen: string[] = [];
  const r = resolveEach([muteOf(cycle), muteOf(cycle, "c2"), muteOf(cycle, "c3"), muteOf(key("hub", ["src/a.ts"])), muteOf(cycle, null)], (sha) => (seen.push(sha), at[sha]!));
  assert.deepEqual([[...r.fids], r.mutes.map((m) => [m.sha, m.state, m.fid])], [["s1"], [["c1", "muted", "s1"], ["c2", "pending", null], ["c3", GONE, null], ["c1", GONE, null], [null, GONE, null]]]);
  assert.deepEqual(seen, ["c1", "c2", "c3", "c1"], "a mute with no sha reads no commit");
});

const FRAME: Frame = { ready: true, reason: null, retry_after_s: null, readiness: "complete", read: 100, inputs_version: "v", horizon: { filled: 3, total: 3 }, head: NO_HEAD };
const commit = { sha: "a1b2c3d4e5f6", subject: "feat: x", attribution: { mark: "none" as const, label: "no AI mark" as const, basis: null } };
const item = (over: Partial<RangeItem>): RangeItem => ({ fid: "f0", class: "introduced", family: "cycles", rule: "file-cycle", severity: 1, blame: "exact", event: false, subjects: ["a.ts", "b.ts"], commit, ...over });

// @req ARCH-31
test("a muted flag still counts, as \"3 (1 muted)\": in each section's change, its muted counts at A and B, the compact answer, the page and the Markdown", () => {
  const input: SummaryInput = {
    range: { from: { sha: "a".repeat(40), tag: "v1" }, to: { sha: "b".repeat(40), tag: "v2" }, rule: null, n: 3 },
    findings: [
      item({ fid: "f1", class: "carried", muted: true }),
      item({ fid: "f2", class: "carried" }),
      item({ fid: "f3" }),
      item({ fid: "f4", class: "fixed", muted: true, family: "coupling", rule: "hub", subjects: ["h.ts"] }),
    ],
    commits: [],
    files: { a: [], b: [], changed: [] },
    coverage: { lines: { a: null, b: null }, changedCode: null },
  };
  const s = summarize(input);
  const arch = s.sections.find((x) => x.id === "architecture")!;
  assert.deepEqual([arch.a, arch.b, arch.muted, arch.change], [3, 3, { a: 2, b: 1 }, "3 (2 muted) → 3 (1 muted)"]);
  assert.deepEqual(s.sections.find((x) => x.id === "design")!.muted, { a: 0, b: 0 });
  assert.deepEqual(s.sections.find((x) => x.id === "api")!.muted, { a: 0, b: 0 }, "a file is never muted");
  assert.deepEqual(s.findings.filter((f) => f.muted).map((f) => f.fid), ["f1", "f4"]);
  const c = compactOf(FRAME, NO_RANGE, s, { only: null, focus: null, offset: 0 }, []);
  assert.deepEqual(c.sections[0], { id: "architecture", a: 3, b: 3, muted: { a: 2, b: 1 }, events: 0 });
  assert.deepEqual(c.findings.filter((f) => "muted" in f).map((f) => [f.fid, f.muted]), [["f1", true], ["f4", true]], "only a muted flag says so");
  const before = compactOf({ ...FRAME, readiness: "tier0" }, NO_RANGE, s, { only: null, focus: null, offset: 0 }, []);
  assert.deepEqual(before.sections[0], { id: "architecture", a: null, b: null, muted: null, events: null }, "unknown before the fold reaches B");
  assert.equal(pageOf(FRAME, NO_RANGE, s, []).summary!.sections[0]!.change, "3 (2 muted) → 3 (1 muted)");
  assert.match(toMarkdown(s), /## Architecture: 3 \(2 muted\) → 3 \(1 muted\)/);
});

// ---------------------------------------------------------------- Now: the main store alone

/** A function of `n` branches (cyclomatic n + 1). */
const fn = (name: string, n: number) => `export function ${name}(x: number) {\n${Array.from({ length: n }, (_, i) => `  if (x === ${i}) return ${i};`).join("\n")}\n  return -1;\n}\n`;

/** A repo whose src/a.ts has three functions over the complexity limit, read into a project with its store in memory. */
function nowProject() {
  const r = new Repo();
  r.commit("feat: a", { "src/a.ts": fn("run", 11) + fn("walk", 12) + fn("jump", 13), "src/b.ts": "export const b = 1;\n" }, T0);
  // The root as Wit names it (its checkout, the temp folder's real path): History's file is named by it.
  const p = project(r.root, { db: ":memory:" });
  scanCode(p.db, p.root, { generated: () => false });
  // Git read once: what ingest raises for its own deploys is heard before any mute.
  refreshSdlc(p, Date.now(), 0);
  const ask = (name: string, args: Record<string, unknown> = {}) => answer(name, args, { root: p.root, sdlcMinMs: 0 }) as Any;
  return { r, p, ask };
}

// @req ARCH-31 QUAL-10
test("with history.db absent, Mute then Unmute in Now: \"3\" becomes \"3 (1 muted)\" and back, the flag leaves Colour by Flags' data and returns, history.db is never made, and Mute X, Unmute, Mute Y gives four distinct inputs_versions; History's page then lists the mute as pending", () => {
  const { r, p, ask } = nowProject();
  const v0 = inputsVersion(p.db, null);
  const run = { rule: "cyclomatic", paths: ["src/a.ts"], name: "walk" };
  const before = nowFlags(p.db, p.cfg);
  assert.deepEqual([before.counts.complexity, before.held.length, before.muted.length], [{ n: 3, muted: 0, label: "3" }, 3, 0]);
  const heard: string[] = [];
  const stop = onHistory((root) => heard.push(root));
  try {
    const m = ask("wit_mute", run);
    assert.equal(m.changed, true);
    assert.deepEqual(m.mute, { rule: "cyclomatic", paths: ["src/a.ts"], owner: null, name: "walk", sha: r.git("rev-parse", "HEAD").trim(), at: m.mute.at });
    assert.deepEqual(m.now.counts.complexity, { n: 3, muted: 1, label: "3 (1 muted)" });
    assert.deepEqual(m.now.held.map((f: Any) => f.key.name), ["jump", "run"], "out of Colour by Flags' data");
    assert.deepEqual(m.now.muted.map((f: Any) => f.key.name), ["walk"]);
    assert.deepEqual(m.now.mutes.map((x: Any) => [x.name, x.state]), [["walk", "muted"]]);
    assert.equal(ask("wit_mute", run).changed, false, "muting it again changes nothing");
    const v1 = inputsVersion(p.db, null);
    const u = ask("wit_unmute", run);
    assert.deepEqual([u.changed, u.now.counts.complexity.label, u.now.held.length, u.now.mutes], [true, "3", 3, []]);
    assert.equal(ask("wit_unmute", run).changed, false, "nothing left to unmute");
    const v2 = inputsVersion(p.db, null);
    ask("wit_mute", { rule: "cyclomatic", paths: ["src/a.ts"], name: "jump" });
    assert.equal(new Set([v0, v1, v2, inputsVersion(p.db, null)]).size, 4, "Mute X, Unmute, Mute Y");
    assert.deepEqual(readMutes(p.db).map((m) => m.name), ["jump"], "the mutes live in the main store");
    assert.deepEqual(heard, [p.root, p.root, p.root], "a change tells History (event: history); one that changed nothing doesn't");
  } finally {
    stop();
  }
  assert.deepEqual([ask("wit_unmute", { fid: "abcdef0123456789" }).changed, existsSync(historyPath(p.root)!)], [false, false], "Now never makes or reads history.db; with none, History's fid names nothing");
  assert.throws(() => ask("wit_mute", { fid: "abcdef0123456789", at: "abcdef1" }), /^Error: Refused: History hasn't read this project yet$/);
  assert.throws(() => ask("wit_mute", { rule: "cyclomatic", paths: ["src/b.ts"], name: "nope" }), /^Error: Refused: cyclomatic in src\/b\.ts isn't a flag in Now/);
  assert.throws(() => ask("wit_mute", { rule: "cyclomatic" }), /^Error: Invalid: paths/, "a write's input is checked (askedOf) before anything is read");
  // History not built: its page lists the mute made in Now as pending, and its state paints nothing yet.
  const page = ask("wit_evolution_page");
  assert.deepEqual([page.reason, page.mutes.map((m: Any) => [m.name, m.state, m.fid])], ["rebuilding", [["jump", "pending", null]]]);
  assert.deepEqual([ask("wit_evolution", { detail: "state" }).held, ask("wit_evolution", { detail: "state" }).muted], [[], []]);
  assert.equal(ask("wit_evolution_page", { detail: "map" }).map, null, "nor its Map");
});

// @req ARCH-31 ARCH-7
test("a mute survives a layering rule inserted above it: its rule id is the rule's own, not its place", () => {
  const r = new Repo();
  r.commit("feat: ui reads the db", { "src/ui/v.ts": 'import { q } from "../db/q";\nexport const v = q;\n', "src/db/q.ts": "export const q = 1;\n", "src/api/x.ts": "export const x = 1;\n" }, T0);
  const rules = (list: object[]) => {
    mkdirSync(join(r.root, ".claude"), { recursive: true });
    writeFileSync(join(r.root, ".claude", "wit.json"), JSON.stringify({ architecture: { rules: list } }));
  };
  const ui = { from: "src/ui/**", mustNot: "src/db/**" };
  rules([ui]);
  const p = project(r.root, { db: ":memory:" });
  scanCode(p.db, p.root, { generated: () => false });
  const ask = (name: string, args: Record<string, unknown> = {}) => answer(name, args, { root: p.root, sdlcMinMs: 0 }) as Any;
  const flag = nowFlags(p.db, p.cfg).held.find((f) => f.rule === "layer-break")!;
  assert.match(flag.key.rule, /^layer-break:[0-9a-f]{16}$/);
  assert.equal(ask("wit_mute", flag.key).changed, true);
  rules([{ from: "src/api/**", mustNot: "src/ui/**" }, ui]);
  const after = ask("wit_mute", flag.key);
  assert.deepEqual([after.changed, after.now.counts.coupling.label, after.now.mutes.map((m: Any) => m.state)], [false, "1 (1 muted)", ["muted"]], "the same break, still muted");
});

// @req ARCH-31 DISC-6 SNAP-1
test("the write tools are POST-only with Wit's header, never over MCP and never in a snapshot; a refused mute is a conflict and a bad one a bad request", async () => {
  for (const n of ["wit_mute", "wit_unmute"]) assert.deepEqual([tool(n).write, tool(n).mcp, tool(n).app], [true, false, undefined], n);
  const listed = (handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call: () => null }) as Any).result.tools.map((t: Any) => t.name);
  for (const n of ["wit_mute", "wit_unmute"]) {
    assert.ok(!listed.includes(n), n);
    const call = handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: n, arguments: { rule: "hub", paths: ["a.ts"] } } }, { call: () => assert.fail("must not run") }) as Any;
    assert.equal(call.result.isError, true);
  }
  assert.deepEqual(SNAPSHOT_TOOLS.filter((n) => tool(n)?.write), [], "a snapshot answers reads only");
  const { r } = nowProject();
  const s = await serveWeb({ root: project(r.root).root, port: 0 });
  const port = (s.address() as { port: number }).port;
  const url = `http://127.0.0.1:${port}/api/wit_mute`;
  const hdr = { "content-type": "application/json", "x-wit": "1" };
  const post = (body: object, headers: Record<string, string> = hdr) => fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  try {
    assert.equal((await fetch(url)).status, 405, "a link or an image can't mute");
    assert.equal((await post({ rule: "cyclomatic", paths: ["src/a.ts"], name: "run" }, { "content-type": "application/json" })).status, 403);
    const ok = await post({ rule: "cyclomatic", paths: ["src/a.ts"], name: "run" });
    assert.deepEqual([ok.status, (await ok.json()).now.counts.complexity.label], [200, "3 (1 muted)"]);
    const refused = await post({ rule: "hub", paths: ["src/a.ts"] });
    assert.deepEqual([refused.status, (await refused.json()).error], [409, "Refused: hub in src/a.ts isn't a flag in Now: read the page again"]);
    assert.equal((await post({ rule: "hub" })).status, 400);
  } finally {
    s.closeAllConnections();
    await new Promise((done) => s.close(done));
  }
});

// ---------------------------------------------------------------- History: resolved through the files at the mute's sha

/**
 * A repo with a file cycle a ↔ b from its first commit, a.ts renamed to c.ts (b's import edited to
 * follow) at its third, and a commit on each side of the rename; History filled over all of it.
 */
async function renamed() {
  const r = new Repo();
  const sha: string[] = [];
  sha.push(r.commit("feat: a and b", { "src/a.ts": 'import { b } from "./b";\nexport const a = () => b;\n', "src/b.ts": 'import { a } from "./a";\nexport const b = () => a;\n' }, T0));
  sha.push(r.commit("feat: other", { "src/other.ts": "export const o = 1;\n" }, T0 + HOUR));
  r.git("mv", "src/a.ts", "src/c.ts");
  sha.push(r.commit("refactor: a is c", { "src/b.ts": 'import { a } from "./c";\nexport const b = () => a;\n' }, T0 + 2 * HOUR));
  sha.push(r.commit("feat: other again", { "src/other.ts": "export const o = 2;\n" }, T0 + 3 * HOUR));
  const root = project(r.root, { db: ":memory:" }).root;
  const ask = (name: string, args: Record<string, unknown> = {}) => answer(name, args, { root, sdlcMinMs: 0 }) as Any;
  await fill(root, ask);
  return { r, root, sha, ask };
}
/** Asks History (recording intent) and fills it in this process until the default range is complete. */
async function fill(root: string, ask: (name: string, args?: Record<string, unknown>) => Any) {
  ask("wit_evolution");
  await historyFill(root);
  closeHistories();
  assert.equal(ask("wit_evolution").readiness, "complete");
}
const cycleAt = (ask: (name: string, args?: Record<string, unknown>) => Any, at: string) => ask("wit_evolution", { detail: "state", at });

// @req ARCH-31
test("a mute survives a rename: muted at the commit before it by its fid, History resolves it through the files at that commit, so the cycle through c.ts is muted after it", async () => {
  const { sha, ask } = await renamed();
  const at1 = cycleAt(ask, sha[1]!);
  assert.deepEqual(at1.held.map((f: Any) => [f.rule, [...f.subjects].sort()]), [["file-cycle", ["src/a.ts", "src/b.ts"]]]);
  const fid = at1.held[0].fid;
  const m = ask("wit_mute", { fid, at: sha[1]!.slice(0, 10) });
  assert.deepEqual([m.changed, m.mute.rule, m.mute.paths, m.mute.sha], [true, "file-cycle", ["src/a.ts", "src/b.ts"], sha[1]]);
  const at3 = cycleAt(ask, sha[3]!);
  assert.deepEqual([at3.held, at3.muted.map((f: Any) => [f.fid, [...f.subjects].sort()])], [[], [[fid, ["src/b.ts", "src/c.ts"]]]], "out of Colour by Flags' data, still listed as muted");
  const page = ask("wit_evolution_page");
  const arch = page.summary.sections.find((x: Any) => x.id === "architecture");
  assert.deepEqual([arch.a, arch.b, arch.muted], [1, 1, { a: 1, b: 1 }]);
  assert.deepEqual(page.summary.findings.filter((f: Any) => f.muted).map((f: Any) => f.fid), [fid], "the two no-test events aren't muted");
  assert.deepEqual(page.mutes.map((x: Any) => [x.rule, x.paths, x.state]), [["file-cycle", ["src/a.ts", "src/b.ts"], "muted"]]);
  assert.equal(ask("wit_evolution").sections[0].muted.b, 1, "the compact answer counts it too");
  // Muted again by its fid past the rename: the same flag, already muted, so no change and no second mute.
  const again = ask("wit_mute", { fid, at: sha[3] });
  assert.deepEqual([again.changed, again.mute.paths, again.mute.sha, ask("wit_evolution_page").mutes.length], [false, ["src/a.ts", "src/b.ts"], sha[1], 1]);
  // Unmuted in History by the fid it has now: the mute made under the old paths goes.
  const u = ask("wit_unmute", { fid });
  assert.deepEqual([u.changed, cycleAt(ask, sha[3]!).held.map((f: Any) => f.fid), ask("wit_evolution_page").mutes], [true, [fid], []]);
  assert.throws(() => ask("wit_mute", { fid: "0123456789abcdef", at: sha[1] }), /^Error: Refused: no flag 0123456789abcdef at /);
  assert.throws(() => ask("wit_mute", { fid, at: "abcdef1" }), /^Error: Refused: History doesn't hold commit abcdef1/);
  assert.throws(() => ask("wit_mute", { fid }), /^Error: Invalid: at is the commit the flag is held at/);
});

// @req ARCH-31 QUAL-14
test("a mute survives a HISTORY_VERSION bump: History is rebuilt from git and the mute, kept in the main store, resolves again", async () => {
  const { root, sha, ask } = await renamed();
  const fid = cycleAt(ask, sha[1]!).held[0].fid;
  ask("wit_mute", { fid, at: sha[1] });
  closeHistories();
  const h = openHistory(root, { filler: true })!;
  h.db.exec(`pragma user_version = ${HISTORY_VERSION - 1}`);
  h.db.close();
  await fill(root, ask);
  const at3 = cycleAt(ask, sha[3]!);
  assert.deepEqual([at3.held, at3.muted.map((f: Any) => [...f.subjects].sort())], [[], [["src/b.ts", "src/c.ts"]]]);
  assert.deepEqual(ask("wit_evolution_page").mutes.map((x: Any) => x.state), ["muted"]);
});

// @req ARCH-31
test("after an amend below the mute's commit, the mute reads \"mute target gone\" and the flag is coloured again", async () => {
  const { r, root, sha, ask } = await renamed();
  const fid = cycleAt(ask, sha[2]!).held[0].fid;
  ask("wit_mute", { fid, at: sha[2] });
  // The second commit amended, and the two after it made again on it: the mute's commit left the chain.
  r.git("reset", "-q", "--hard", sha[0]!);
  r.commit("feat: other, amended", { "src/other.ts": "export const o = 1;\n", "src/more.ts": "export const m = 1;\n" }, T0 + HOUR);
  r.git("mv", "src/a.ts", "src/c.ts");
  r.commit("refactor: a is c", { "src/b.ts": 'import { a } from "./c";\nexport const b = () => a;\n' }, T0 + 2 * HOUR);
  r.commit("feat: other again", { "src/other.ts": "export const o = 2;\n" }, T0 + 3 * HOUR);
  // What a server's SDLC read does when HEAD moved (with filling on): tell History.
  ask("wit_status");
  assert.equal(noteHead(project(root).db, root, { run: runGit, refs: readRefs(root, runGit) }), true);
  await fill(root, ask);
  const head = r.git("rev-parse", "HEAD").trim();
  const now = cycleAt(ask, head);
  assert.deepEqual([now.held.map((f: Any) => [...f.subjects].sort()), now.muted], [[["src/b.ts", "src/c.ts"]], []]);
  assert.deepEqual(ask("wit_evolution_page").mutes.map((x: Any) => [x.sha, x.state]), [[sha[2], "mute target gone"]]);
});

// @req ARCH-31
test("where History reads a mute's commit: muted at it; pending while it isn't folded or History doesn't hold it yet (the main store does); gone when neither does", async () => {
  const { root, sha, ask } = await renamed();
  const fid = cycleAt(ask, sha[1]!).held[0].fid;
  const store = project(root).db;
  store.prepare("insert into commits (sha, at, authored_at) values (?, 1, 1)").run("f".repeat(40));
  const cycle = { rule: "file-cycle", paths: ["src/a.ts", "src/b.ts"], owner: null, name: null };
  const mute = (over: Partial<Mute>): Mute => ({ ...cycle, sha: sha[1]!, at: 1, ...over });
  const mutes = [mute({}), mute({ sha: "f".repeat(40) }), mute({ sha: "e".repeat(40) })];
  closeHistories();
  const h = openHistory(root, { filler: true })!;
  try {
    const read = () => resolveMutes(h.db, store, mutes);
    const all = read();
    assert.deepEqual([[...all.fids], all.mutes.map((m) => [m.state, m.fid])], [[fid], [["muted", fid], ["pending", null], [GONE, null]]]);
    assert.deepEqual([commitAt(h.db, sha[1]!.slice(0, 7).toUpperCase())?.sha, commitAt(h.db, "abcdef1")], [sha[1], null], "a SHA's case doesn't matter");
    setMeta(h.db, FOLDED, "0");
    assert.equal(read().mutes[0]!.state, "pending", "History hasn't folded that commit yet");
    assert.throws(() => ask("wit_mute", { fid, at: sha[1] }), /^Error: Refused: History hasn't read [0-9a-f]{7} yet: ask again soon$/);
    h.db.prepare("delete from meta where key in (?, ?)").run(FOLDED, FOLD_BASE);
    assert.equal(read().mutes[0]!.state, "pending", "nor folded anything");
  } finally {
    h.db.close();
  }
});

// @req ARCH-31
test("Now's key is History's: a layer break and a function's flag muted in Now resolve in History to the flags held there, muted", async () => {
  const r = new Repo();
  const wit = JSON.stringify({ architecture: { rules: [{ from: "src/ui/**", mustNot: "src/db/**" }] } });
  r.commit("feat: start", { ".claude/wit.json": wit, "src/db/q.ts": "export const q = 1;\n", "src/a.ts": fn("run", 2) }, T0);
  r.commit("feat: ui reads the db", { "src/ui/v.ts": 'import { q } from "../db/q";\nexport const v = q;\n' }, T0 + HOUR);
  r.commit("feat: walk", { "src/a.ts": fn("run", 2) + fn("walk", 12) + fn("walk", 13) }, T0 + 2 * HOUR);
  const p = project(r.root, { db: ":memory:" });
  scanCode(p.db, p.root, { generated: () => false });
  refreshSdlc(p, Date.now(), 0);
  const ask = (name: string, args: Record<string, unknown> = {}) => answer(name, args, { root: p.root, sdlcMinMs: 0 }) as Any;
  const now = nowFlags(p.db, p.cfg);
  const brk = now.held.find((f) => f.rule === "layer-break")!;
  const walk = now.held.filter((f) => f.rule === "cyclomatic").map((f) => f.key);
  assert.deepEqual(walk.map((k) => k.name), ["walk", "walk#1"], "two functions of one name: the second is #1");
  for (const key of [brk.key, walk[1]!]) assert.equal(ask("wit_mute", key).changed, true);
  await fill(p.root, ask);
  const page = ask("wit_evolution_page");
  assert.deepEqual(page.mutes.map((m: Any) => [m.rule.replace(/:.*/, ""), m.name, m.state, typeof m.fid]), [["layer-break", null, "muted", "string"], ["cyclomatic", "walk#1", "muted", "string"]]);
  const state = ask("wit_evolution", { detail: "state" });
  assert.deepEqual(state.muted.map((f: Any) => f.fid).sort(), page.mutes.map((m: Any) => m.fid).sort());
  assert.deepEqual(state.held.map((f: Any) => f.rule), ["cyclomatic"], "the other walk is still coloured");
  // The Map at the playhead marks the muted flags too, so it leaves them out of Colour by Flags as the state does (ARCH-29).
  const map = ask("wit_evolution_page", { detail: "map" }).map;
  assert.deepEqual(map.flags.filter((f: Any) => f.muted).map((f: Any) => f.fid).sort(), page.mutes.map((m: Any) => m.fid).sort());
});

// @req ARCH-31 QUAL-10
test("a mute keeps its symbol's owner, and one that can't be written raises nothing: the raise is rolled back with it", () => {
  const db = openStore(":memory:");
  const key = { rule: "cyclomatic", paths: ["src/cart.ts"], owner: "Cart", name: "total" };
  assert.equal(addMute(db, key, "c1", 5), true);
  assert.deepEqual(readMutes(db), [{ ...key, sha: "c1", at: 5 }]);
  const seq = getMeta(db, OVERLAY_SEQ);
  db.exec("create trigger no_mutes before insert on mutes begin select raise(abort, 'no mutes'); end");
  assert.throws(() => addMute(db, { ...key, name: "sum" }, "c1", 6), /no mutes/);
  assert.deepEqual([getMeta(db, OVERLAY_SEQ), readMutes(db).length], [seq, 1]);
  assert.equal(removeMutes(db, [key]), true, "the store is usable after");
});
