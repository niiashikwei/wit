// The fold (DATA-15): commit by commit from its base, History's derived rows are written from the
// metadata pass's file spans and the blob scans: `edge_spans` (each file's imports resolved at that
// commit, files named by their identity across renames), `symbol_spans` and `symbol_lineages` (each
// function's identity, matched in two stages), and meta `folded_pos`, all of one commit in one
// transaction, folded only once every blob the commit needs is scanned. Each commit's dirty set is
// exactly its touched files and both ends of every edge it opened or closed. A filler that stops
// anywhere, or whose write is rolled back, goes on from `folded_pos` to the same rows; a rewrite that
// clamps `folded_pos` refolds from there, and one below the base folds again from the base.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { SCAN_PASS } from "../src/analyze/history/detectors.ts";
import { scanBlob } from "../src/analyze/code/scan.ts";
import { resolveContext, resolveImport } from "../src/analyze/code/resolve.ts";
import { collapse, cyclesOf, type Graph, HUB_FAN, hubsOf, moduleOf, ruleIds, under } from "../src/analyze/architecture.ts";
import { languageOf } from "../src/analyze/code/scan.ts";
import { edgesAt, filesAt, findingsAt, FOLDED, folder, moduleFindingsAt, pathsOf, symbolsAt } from "../src/analyze/history/fold.ts";
import { complexityFid, isSource, moduleKey, ruleMatcher, severity } from "../src/analyze/history/findings.ts";
import { advancer, emptyState, type FileAt } from "../src/analyze/history/advance.ts";
import { configAt, configAfter } from "../src/analyze/history/edges.ts";
import type { StoredScan } from "../src/analyze/history/scans.ts";
import { CYCLOMATIC_LIMIT } from "../src/analyze/codeAnalysis.ts";
import { tsPathsOf } from "../src/collect/codescan.ts";
import { catBlobs } from "../src/collect/gitrun.ts";
import { scanPiece } from "../src/collect/history-scan.ts";
import { normalise, type WitConfig } from "../src/core/config.ts";
import { forkTo, openHistory } from "../src/core/history.ts";
import { getMeta, setMeta } from "../src/core/store.ts";
import { branchy, counting, flagged, foldAll, metadata, mod, prepared, RULES_CFG, scan } from "./history-helpers.ts";
import { HOUR, Repo } from "./sdlc-helpers.ts";

const T0 = Date.UTC(2026, 3, 1);
const OPS = ["+", "-", "*", "/", "%", "&", "|", "^"];
const body = (n: number) => `    let t = 0;\n    for (const x of xs) { if (x > t) t ${OPS[n]}= x; else t ${OPS[n + 1]}= 1; }\n    return t;\n`;

/**
 * Seven commits: a.ts imports ./b; c.ts arrives importing both; b.ts moves to lib/ (a follows it, c's
 * import breaks); B.total is renamed sum; c.ts goes; d.ts imports @lib/b, which only resolves once
 * tsconfig.json maps it, a commit later.
 */
function project() {
  const r = new Repo();
  const a = (from: string) => `import { B } from "${from}";\nexport function useA(xs) {\n${body(0)}}\n`;
  const b = (name: string) => `export class B {\n  ${name}(xs) {\n${body(2)}  }\n}\n`;
  const c: string[] = [];
  c.push(r.commit("feat: a and b", { "src/a.ts": a("./b"), "src/b.ts": b("total"), "README.md": "readme\n" }, T0));
  c.push(r.commit("feat: c", { "src/c.ts": `import { B } from "./b";\nimport { useA } from "./a";\nexport function c() {\n  return 1;\n}\n` }, T0 + HOUR));
  rmSync(join(r.root, "src/b.ts"));
  c.push(r.commit("refactor: b moves to lib", { "lib/b.ts": b("total"), "src/a.ts": a("../lib/b") }, T0 + 2 * HOUR));
  c.push(r.commit("refactor: total is sum", { "lib/b.ts": b("sum") }, T0 + 3 * HOUR));
  r.git("rm", "-q", "src/c.ts");
  c.push(r.commit("chore: c goes", {}, T0 + 4 * HOUR));
  c.push(r.commit("feat: d", { "src/d.ts": `import { B } from "@lib/b";\nexport const d = B;\n` }, T0 + 5 * HOUR));
  c.push(r.commit("build: paths", { "tsconfig.json": `{ "compilerOptions": { "baseUrl": ".", "paths": { "@lib/*": ["lib/*"] } } }\n` }, T0 + 6 * HOUR));
  return { r, c };
}

/**
 * Every derived row the fold writes, and where it reached. Files by the path their identity first had and
 * blobs by oid: the metadata pass numbers lineages from the tip down (and a rewrite's read up from F
 * numbers its new ones after the rest), and two databases can intern blobs in another order.
 */
function dump(db: DatabaseSync, canon = false) {
  const first = db.prepare("select p.path from file_spans f join paths p on p.id = f.path_id where f.lineage = ? order by f.from_pos limit 1");
  const file = (id: unknown) => (first.get(id as number) as { path: string }).path;
  // With `canon`, ids two folds give in another order are shown by what they name: a function by its first file, name and birth, a cycle's fid as "s".
  const firstFn = db.prepare("select s.file_lineage as f, s.name, l.born_pos as b from symbol_spans s join symbol_lineages l on l.id = s.symbol_lineage where s.symbol_lineage = ? order by s.from_pos limit 1");
  const sym = (id: unknown) => {
    if (!canon) return id;
    const r = firstFn.get(id as number) as { f: number; name: string; b: number };
    return `${file(r.f)}#${r.name}@${r.b}`;
  };
  const sorted = <T>(rows: T[]) => (canon ? rows.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))) : rows);
  return {
    edges: (db.prepare("select src, dst, from_pos, to_pos from edge_spans").all() as { src: number; dst: number; from_pos: number; to_pos: number | null }[])
      .map((r) => ({ ...r, src: file(r.src), dst: file(r.dst) }))
      .sort((a, b) => `${a.src} ${a.dst} ${a.from_pos}`.localeCompare(`${b.src} ${b.dst} ${b.from_pos}`)),
    spans: sorted(db
      .prepare("select symbol_lineage, file_lineage, owner, name, kind, b.oid, fn_idx, from_pos, to_pos from symbol_spans s join blobs b on b.id = s.blob_id order by symbol_lineage, from_pos")
      .all()
      .map((r) => ({ ...r, symbol_lineage: sym(r.symbol_lineage), file_lineage: file(r.file_lineage) }))),
    lives: sorted(db
      .prepare("select id, file_lineage, kind, born_pos, died_pos from symbol_lineages order by id")
      .all()
      .map((r) => ({ ...r, id: sym(r.id), file_lineage: file(r.file_lineage) }))),
    // A hashed fid names file lineages, numbered as the rows were read: each is shown by its rule and subjects' paths instead.
    findings: [...readable(db, "finding_spans", file, sym, canon), ...readable(db, "module_finding_spans", file, sym, canon)].sort(),
    events: (db.prepare("select e.id, e.rule, e.family, e.pos, e.sha, e.source, e.confidence, s.lineage from finding_events e join finding_event_subjects s on s.event_id = e.id and s.pos = e.pos").all() as { lineage: number }[])
      .map((r) => JSON.stringify({ ...r, lineage: file(r.lineage) }))
      .sort(),
    changes: sorted(db.prepare("select pos, symbol_lineage, added, deleted, ranges from symbol_changes order by pos, symbol_lineage").all().map((r) => ({ ...r, symbol_lineage: sym(r.symbol_lineage) }))),
    // Line ages are the forward fold's own: a seam leaves them as the fold wrote them (its old base's lines "at or before" it), so a canonical dump leaves them out.
    ...(canon ? {} : { ages: (db.prepare("select lineage, pos_b, runs from line_age").all() as { lineage: number; pos_b: number; runs: string }[]).map((r) => ({ ...r, lineage: file(r.lineage) })).sort((a, b) => `${a.lineage} ${a.pos_b}`.localeCompare(`${b.lineage} ${b.pos_b}`)) }),
    folded: getMeta(db, FOLDED),
  };
}
/** A findings table's rows as text, files by `file`, a cycle's fid as it is and a hashed one by what it hashes. */
function readable(db: DatabaseSync, table: string, file: (id: unknown) => string, sym: (id: unknown) => unknown, canon: boolean) {
  return (db.prepare(`select * from ${table}`).all() as { fid: string; rule: string; severity: number; attrs_json: string; from_pos: number; to_pos: number | null; depth?: number }[]).map((r) => {
    const a = JSON.parse(r.attrs_json) as { members?: number[]; modules?: string[]; file?: number; from?: number; to?: number; rule?: string; symbol?: number };
    const subjects = a.members?.map(file).sort() ?? a.modules ?? [a.rule, a.file, a.from, a.to].filter((x) => x !== undefined).map((x) => (typeof x === "number" ? file(x) : x));
    const fid = r.fid.startsWith("s") ? (canon ? "s" : r.fid) : "hash";
    return `${table} ${r.rule} ${fid} ${subjects.join(",")}${a.symbol === undefined ? "" : `#${sym(a.symbol)}`} sev ${r.severity} [${r.from_pos}, ${r.to_pos})${r.depth === undefined ? "" : ` depth ${r.depth}`}`;
  });
}

/** The edges and functions at commit `sha`, worked out from git alone: its tree, each file's source, the scanner and the resolver. */
function truth(r: Repo, sha: string) {
  const paths = r.git("ls-tree", "-r", "--name-only", sha).trim().split("\n");
  const text = (p: string) => execFileSync("git", ["show", `${sha}:${p}`], { cwd: r.root, encoding: "utf8" });
  const ts = paths.includes("tsconfig.json") ? tsPathsOf(text("tsconfig.json")) : null;
  const ctx = resolveContext(paths, { tsPaths: ts, goModule: null, pythonRoots: paths.some((p) => p.startsWith("src/")) ? ["", "src"] : [""] });
  const edges: string[] = [];
  const fns: string[] = [];
  for (const p of paths) {
    const s = scanBlob(p, text(p));
    if (!s) continue;
    for (const i of s.imports) {
      const t = resolveImport(p, i, ctx);
      if (t && !t.external && t.target !== p) edges.push(`${p} > ${t.target}`);
    }
    for (const f of s.functions) fns.push(`${p}#${f.owner ? `${f.owner}.` : ""}${f.name}`);
  }
  return { edges: [...new Set(edges)].sort(), fns: fns.sort() };
}
const edgesOf = (db: DatabaseSync, pos: number) => edgesAt(db, pos).map((e) => `${e.from} > ${e.to}`).sort();
const fnsOf = (db: DatabaseSync, pos: number) => symbolsAt(db, pos).map((s) => `${s.path}#${s.owner ? `${s.owner}.` : ""}${s.name}`).sort();
const lineageOf = (db: DatabaseSync, pos: number, label: string) => symbolsAt(db, pos).find((s) => `${s.path}#${s.owner ? `${s.owner}.` : ""}${s.name}` === label)!.lineage;

// @req DATA-15 DATA-14
test("folded from the first commit, the edges and functions at every commit equal git's own tree read from scratch, and identities follow renames", async () => {
  const { r, c } = project();
  const db = await prepared(r.root);
  foldAll(db, r.root, 0, 6);
  assert.equal(getMeta(db, FOLDED), "6");
  for (const [pos, sha] of c.entries()) {
    const t = truth(r, sha);
    assert.deepEqual(edgesOf(db, pos), t.edges, `edges at ${pos}`);
    assert.deepEqual(fnsOf(db, pos), t.fns, `functions at ${pos}`);
  }
  // b.ts moved to lib/ and a.ts followed it: a's edge to b never closed.
  const ab = edgesAt(db, 0).find((e) => e.from === "src/a.ts")!;
  assert.deepEqual(
    db.prepare("select from_pos, to_pos from edge_spans where src = ? and dst = ?").all(ab.src, ab.dst).map((x) => ({ ...x })),
    [{ from_pos: 0, to_pos: null }],
    "one span: the edge survived b's move",
  );
  // B.total renamed sum (stage 2), useA through a's edits, c() gone at 4.
  assert.equal(lineageOf(db, 3, "lib/b.ts#B.sum"), lineageOf(db, 0, "src/b.ts#B.total"));
  assert.equal(lineageOf(db, 6, "src/a.ts#useA"), lineageOf(db, 0, "src/a.ts#useA"));
  const cLife = db.prepare("select born_pos, died_pos from symbol_lineages where id = ?").get(lineageOf(db, 1, "src/c.ts#c")) as { born_pos: number; died_pos: number };
  assert.deepEqual({ ...cLife }, { born_pos: 1, died_pos: 4 });
  // A move with no edit writes no new span for the functions it carries: B.total keeps one span from 0 to 3.
  assert.deepEqual(
    db.prepare("select name, from_pos, to_pos from symbol_spans where symbol_lineage = ? order by from_pos").all(lineageOf(db, 0, "src/b.ts#B.total")).map((x) => ({ ...x })),
    [{ name: "total", from_pos: 0, to_pos: 3 }, { name: "sum", from_pos: 3, to_pos: null }],
  );
});

// @req DATA-15 PERF-8
test("configAfter: a commit's config is configAt's on the tree after it, read again only where its moves reach (a config file, a src/ file added or gone), so a commit touching neither reads nothing (at xl, 100,000 files a commit)", () => {
  const scans: Record<string, unknown> = { "tsconfig.json": { "@/*": ["src/*"] }, "go.mod": "example.com/m" };
  const tree = (paths: string[]) => ({ paths: () => paths, read: (p: string) => (paths.includes(p) ? (scans[p] ?? null) : null) });
  const never = { paths: (): string[] => assert.fail("paths read"), read: (): unknown => assert.fail("a config read") };
  const before = ["tsconfig.json", "go.mod", "src/a.ts", "src/b.ts", "lib/c.ts"];
  const was = configAt(before, tree(before).read);
  assert.deepEqual(was, { tsPaths: { "@/*": ["src/*"] }, goModule: "example.com/m", pythonRoots: ["", "src"] });
  // Each case: the moves (path before, after; null: added or gone), the tree after, and whether it may read the tree.
  const cases: [string, [string | null, string | null][], string[], boolean][] = [
    ["untouched", [["lib/c.ts", "lib/c.ts"], [null, "lib/d.ts"]], [...before, "lib/d.ts"], false],
    ["a src/ file added", [[null, "src/e.ts"]], [...before, "src/e.ts"], false],
    ["a src/ file edited", [["src/a.ts", "src/a.ts"]], before, false],
    ["tsconfig.json changed", [["tsconfig.json", "tsconfig.json"]], before, true],
    ["go.mod gone", [["go.mod", null]], before.filter((p) => p !== "go.mod"), true],
    ["one src/ file gone, one left", [["src/a.ts", null]], before.filter((p) => p !== "src/a.ts"), true],
    ["the last src/ files gone", [["src/a.ts", null], ["src/b.ts", "lib/b.ts"]], ["tsconfig.json", "go.mod", "lib/c.ts", "lib/b.ts"], true],
  ];
  for (const [name, moves, after, reads] of cases) {
    const t = tree(after);
    assert.deepEqual(configAfter(was, moves, reads ? t.paths : never.paths, reads ? t.read : never.read), configAt(after, t.read), name);
  }
});

// @req DATA-15
test("each commit's dirty set is exactly its touched files and both ends of every edge it opened or closed, re-resolved through the reverse index or a config change", async () => {
  const { r } = project();
  const db = await prepared(r.root);
  const dirty = foldAll(db, r.root, 0, 6);
  const named = (pos: number) => {
    const now = filesAt(db, pos);
    const before = filesAt(db, pos - 1);
    return dirty.get(pos)!.map((id) => now.get(id) ?? before.get(id)).sort();
  };
  assert.deepEqual(dirty.get(0)!.length, 3, "the base: every file");
  assert.deepEqual(named(1), ["src/a.ts", "src/b.ts", "src/c.ts"], "c arrives with edges to a and b");
  assert.deepEqual(named(2), ["lib/b.ts", "src/a.ts", "src/c.ts"], "b moves, a changes, c's edge to b closes");
  assert.deepEqual(named(3), ["lib/b.ts"], "an edit that moves no edge");
  assert.deepEqual(named(4), ["src/a.ts", "src/c.ts"], "c goes, its edge to a closes");
  assert.deepEqual(named(5), ["src/d.ts"], "@lib/b is a package until tsconfig says otherwise");
  assert.deepEqual(named(6), ["lib/b.ts", "src/d.ts", "tsconfig.json"], "tsconfig re-resolves d, untouched");
});

// @req DATA-15
test("a fold from a later base starts with every file and function there, at the base, and agrees with git from it on", async () => {
  const { r, c } = project();
  const db = await prepared(r.root);
  foldAll(db, r.root, 2, 6);
  assert.deepEqual(edgesOf(db, 1), [], "nothing below the base");
  for (let pos = 2; pos <= 6; pos++) {
    const t = truth(r, c[pos]!);
    assert.deepEqual([edgesOf(db, pos), fnsOf(db, pos)], [t.edges, t.fns], `at ${pos}`);
  }
  assert.deepEqual(
    { ...db.prepare("select min(born_pos) as b from symbol_lineages").get() },
    { b: 2 },
  );
});

// @req DATA-15
test("a commit is folded only once every blob it needs is scanned: a scan step asks for its blobs first, then the following commits' up to the target", async () => {
  const { r } = project();
  const db = await prepared(r.root);
  const f = folder(db);
  const paths = (s: ReturnType<typeof f.step>) => (s.kind === "scan" ? s.needs.map((n) => n.path) : s.kind);
  // The base's code (README.md is none), then c.ts at 1; nothing past the target.
  assert.deepEqual(paths(f.step(0, 1)), ["src/a.ts", "src/b.ts", "src/c.ts"]);
  const first = f.step(0, 1);
  scan(db, r.root, first.kind === "scan" ? first.needs.slice(0, 2) : []);
  const base = f.step(0, 1);
  assert.equal(base.kind === "fold" && base.pos, 0);
  db.exec("begin");
  if (base.kind === "fold") base.write();
  db.exec("commit");
  assert.deepEqual(paths(f.step(0, 1)), ["src/c.ts"]);
  // To 6: a.ts at 2, lib/b.ts (the same blob as src/b.ts, scanned) at 2 and 3, d.ts at 5, tsconfig.json at 6.
  assert.deepEqual(paths(f.step(0, 6)), ["src/c.ts", "src/a.ts", "lib/b.ts", "src/d.ts", "tsconfig.json"]);
  foldAll(db, r.root, 0, 3);
  assert.equal(getMeta(db, FOLDED), "3");
  assert.equal(folder(db).step(0, 3).kind, "done");
});

// @req DATA-15
test("a piece folds as many commits as its budget allows, in order, written in one transaction, and stops at a commit whose blobs aren't scanned", async () => {
  const { r } = project();
  const straight = await prepared(r.root);
  foldAll(straight, r.root, 0, 6);
  const db = await prepared(r.root);
  const f = folder(db);
  const all = f.steps(0, 6);
  assert.equal(all.kind, "scan");
  scan(db, r.root, all.kind === "scan" ? all.needs : []);
  // A clock that moves 10 ms a read: 50 ms is the first commit and four more.
  let t = 0;
  const piece = f.steps(0, 6, { now: () => (t += 10) });
  assert.deepEqual(piece.kind === "folds" && piece.folds.map((x) => x.pos), [0, 1, 2, 3, 4]);
  db.exec("begin");
  if (piece.kind === "folds") piece.write();
  db.exec("commit");
  assert.equal(getMeta(db, FOLDED), "4");
  const rest = f.steps(0, 6);
  assert.deepEqual(rest.kind === "folds" && rest.folds.map((x) => [x.pos, x.dirty.length]), [[5, 1], [6, 3]]);
  db.exec("begin");
  if (rest.kind === "folds") rest.write();
  db.exec("commit");
  assert.deepEqual(dump(db), dump(straight));
  assert.equal(f.steps(0, 6).kind, "done");
  // A blob not yet scanned ends the piece before its commit.
  const late = await prepared(r.root);
  const g = folder(late);
  const want = g.step(0, 6);
  scan(late, r.root, want.kind === "scan" ? want.needs.filter((n) => n.path !== "src/d.ts") : []);
  const short = g.steps(0, 6, { budgetMs: 1e9 });
  assert.deepEqual(short.kind === "folds" && short.folds.map((x) => x.pos), [0, 1, 2, 3, 4]);
});

// @req DATA-15
test("a filler stopped after any transaction, or whose write was rolled back or never made, goes on from folded_pos to the same rows", async () => {
  const { r } = project();
  const straight = await prepared(r.root);
  foldAll(straight, r.root, 0, 6);
  const restarted = await prepared(r.root);
  foldAll(restarted, r.root, 0, 6, true);
  assert.deepEqual(dump(restarted), dump(straight));

  const rolled = await prepared(r.root);
  const f = folder(rolled);
  foldAll(rolled, r.root, 0, 2);
  // Step 3 written, then rolled back; step 3 computed and dropped unwritten.
  let s = f.step(0, 6);
  while (s.kind === "scan") {
    scan(rolled, r.root, s.needs);
    s = f.step(0, 6);
  }
  rolled.exec("begin");
  if (s.kind === "fold") s.write();
  rolled.exec("rollback");
  assert.equal(getMeta(rolled, FOLDED), "2");
  let again = f.step(0, 6);
  assert.equal(again.kind === "fold" && again.pos, 3);
  again = f.step(0, 6);
  assert.equal(again.kind === "fold" && again.pos, 3, "a step never written is computed again");
  foldAll(rolled, r.root, 0, 6);
  assert.deepEqual(dump(rolled), dump(straight));
});

// @req DATA-15 DATA-14
test("a rewrite that clamps folded_pos refolds from there to the same rows, and one below the base folds again from the base", async () => {
  const { r } = project();
  const straight = await prepared(r.root);
  foldAll(straight, r.root, 2, 6);
  const db = await prepared(r.root);
  const f = folder(db);
  foldAll(db, r.root, 2, 6);
  // Fork-point steps 1 and 2 at F = 4, as a rewrite runs them, then the metadata read up from F.
  db.exec("begin");
  forkTo(db, 4);
  db.exec("commit");
  assert.equal(getMeta(db, FOLDED), "4");
  await metadata(db, r.root);
  const s = f.step(2, 6);
  assert.equal(s.kind === "fold" && s.pos, 5);
  foldAll(db, r.root, 2, 6);
  assert.deepEqual(dump(db), dump(straight));
  // A clamp below the base: the fold is dropped and made again from its base.
  setMeta(db, FOLDED, "1");
  foldAll(db, r.root, 2, 6);
  assert.deepEqual(dump(db), dump(straight));
});

// @req DATA-15 PRIV-5
test("a file whose blob git doesn't have is in the file set, with no imports and no functions", async () => {
  const { r } = project();
  const db = await prepared(r.root);
  db.prepare("update blobs set available = 'missing' where id = (select blob_id from file_spans f join paths p on p.id = f.path_id where p.path = 'src/b.ts')").run();
  foldAll(db, r.root, 0, 1);
  assert.deepEqual(edgesOf(db, 0), ["src/a.ts > src/b.ts"], "a's import still finds b");
  assert.deepEqual(fnsOf(db, 0), ["src/a.ts#useA"]);
});

// @req DATA-15
test("a project with no code folds to no edges and no functions, and a filler started again goes on from folded_pos", async () => {
  const r = new Repo();
  r.commit("docs: start", { "README.md": "readme\n" }, T0);
  r.commit("docs: more", { "README.md": "readme, more\n", "notes.txt": "x\n" }, T0 + HOUR);
  const db = await prepared(r.root);
  assert.equal(folder(db).step(1, 0).kind, "done", "a base past the target folds nothing");
  const dirty = foldAll(db, r.root, 0, 1, true);
  assert.deepEqual([...filesAt(db, 1).values()].sort(), ["README.md", "notes.txt"]);
  assert.equal(dirty.get(1)!.length, 2);
  assert.deepEqual(dump(db), { edges: [], spans: [], lives: [], findings: [], events: [], changes: [], ages: [], folded: "1" });
  const none = openHistory("/work/fold-unread", { path: null, filler: true }).db;
  assert.equal(folder(none).step(0, 0).kind, "done", "no history read yet");
  assert.deepEqual(moduleFindingsAt(none, 0), [], "nor any module swept");
  // Folded from 1, then from 0: a seam over no code.
  const later = await prepared(r.root);
  foldAll(later, r.root, 1, 1);
  foldAll(later, r.root, 0, 1);
  assert.deepEqual([getMeta(later, "fold_base"), dump(later)], ["0", dump(db)]);
});

// @req DATA-15
test("a base later than the fold's (a release tag moving A on) keeps the fold and its rows", async () => {
  const { r } = project();
  const db = await prepared(r.root);
  foldAll(db, r.root, 0, 6);
  const before = dump(db);
  assert.equal(folder(db).step(2, 6).kind, "done");
  foldAll(db, r.root, 2, 6);
  assert.deepEqual([getMeta(db, "fold_base"), dump(db)], ["0", before]);
});

// @req DATA-15
test("excluded, generated, lockfile and minified paths are not History's code: never scanned, no functions or imports of their own, no module, no hub's neighbour", async () => {
  const r = new Repo();
  const hub = mod(["./l0.ts", "./l1.ts", "./l2.ts", "./l3.ts", "../dist/out.js", "./gen/api.generated.ts"]);
  r.commit("feat: start", {
    "src/hub.ts": hub,
    ...Object.fromEntries([0, 1, 2, 3].map((i) => [`src/l${i}.ts`, mod([])])),
    ...Object.fromEntries([0, 1, 2, 3].map((i) => [`src/u${i}.ts`, mod(["./hub.ts"])])),
    "dist/out.js": `import * as h from "../src/hub.ts";\n${branchy("big", 12)}`,
    "src/gen/api.generated.ts": `import * as h from "../hub.ts";\nexport const g = 1;\n`,
    "src/gen/real.ts": mod(["../hub.ts"]),
    "package-lock.json": "{}\n",
  }, T0);
  const db = await prepared(r.root);
  const s = folder(db).step(0, 0);
  assert.deepEqual(s.kind === "scan" && s.needs.map((n) => n.path).sort(), ["src/gen/real.ts", "src/hub.ts", ...[0, 1, 2, 3].flatMap((i) => [`src/l${i}.ts`, `src/u${i}.ts`])].sort());
  foldAll(db, r.root, 0, 0);
  assert.ok(!fnsOf(db, 0).some((f) => f.startsWith("dist/")), "no functions of their own");
  const edges = edgesOf(db, 0);
  assert.ok(edges.includes("src/hub.ts > dist/out.js"), "an import into one is still an edge, as Now's code_imports keeps it");
  assert.ok(!edges.some((e) => e.startsWith("dist/") || e.startsWith("src/gen/api")), "none out of one");
  assert.deepEqual(flagsAt(db, 0), [], "no hub (five source importers, four source imports), no module cycle through gen/, and dist's complex function is no finding");
});

// @req DATA-15
test("a scan step asks for at most 200 blobs past the next commit's own", async () => {
  const r = new Repo();
  r.commit("feat: a", { "src/a.ts": "export const a = 1;\n" }, T0);
  r.commit("feat: many", Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`src/m${i}.ts`, `export const m${i} = ${i};\n`])), T0 + HOUR);
  const db = await prepared(r.root);
  const s = folder(db).step(0, 1);
  assert.equal(s.kind === "scan" && s.needs.length, 200);
  assert.equal(s.kind === "scan" && s.needs[0]!.path, "src/a.ts", "the next commit's first");
});

// @req DATA-15 PERF-8
test("pathsOf names some files at a commit by identity, through renames, as filesAt names every file there; one not there is left out", async () => {
  const { r } = project();
  const db = await prepared(r.root);
  const last = (db.prepare("select max(pos) as n from commits_pos").get() as { n: number }).n;
  const renamed = (db.prepare("select count(*) as n from renames").get() as { n: number }).n;
  assert.ok(renamed > 0, "the project renames a file");
  for (let pos = 0; pos <= last; pos++) {
    const all = filesAt(db, pos);
    assert.deepEqual(pathsOf(db, [...all.keys()], pos), all, `at ${pos}`);
    const one = [...all.keys()].at(-1)!;
    assert.deepEqual([...pathsOf(db, [one], pos)], [[one, all.get(one)]]);
  }
  assert.deepEqual(pathsOf(db, [999], 0), new Map());
});

// @req DATA-15 PERF-8
test("the pieces scanning a base's blobs read every file there once to list them, once to find none left and once to fold, however many pieces they take (xl's base has 100,000 files and 20,000 blobs); a change to the file rows lists them again", async () => {
  const r = new Repo();
  r.commit("feat: many", Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`src/m${i}.ts`, `export const m${i} = ${i};\n`])), T0);
  r.commit("feat: one more", { "src/n.ts": "export const n = 1;\n" }, T0 + HOUR);
  const db = await prepared(r.root);
  const c = counting(db);
  const f = folder(c.db);
  const piece = (needs: Parameters<typeof scanPiece>[1]) => {
    const p = scanPiece(db, needs, (o) => catBlobs(r.root, o), { max: 3, chunk: 3 });
    db.exec("begin");
    p.write();
    db.exec("commit");
  };
  let pieces = 0;
  let s = f.step(0, 0);
  for (; s.kind === "scan"; s = f.step(0, 0), pieces++) piece(s.needs);
  assert.equal(pieces, 10, "thirty blobs, three a piece");
  assert.equal(s.kind, "fold");
  assert.equal(c.at(0), 3);
  // The fold is the one a folder that kept nothing makes.
  const straight = await prepared(r.root);
  foldAll(straight, r.root, 0, 0);
  db.exec("begin");
  if (s.kind === "fold") s.write();
  db.exec("commit");
  assert.deepEqual(dump(db), dump(straight));

  // A new commit read in between (the file rows changed): the next piece lists the files again.
  const again = await prepared(r.root);
  const c2 = counting(again);
  const g = folder(c2.db);
  const first = g.step(0, 0);
  assert.equal(first.kind === "scan" && first.needs.length, 30);
  assert.equal(c2.at(0), 1);
  assert.equal(g.step(0, 0).kind, "scan");
  assert.equal(c2.at(0), 1, "the list kept");
  r.commit("feat: another", { "src/o.ts": "export const o = 1;\n" }, T0 + 2 * HOUR);
  await metadata(again, r.root);
  assert.equal(g.step(0, 0).kind, "scan");
  assert.equal(c2.at(0), 2, "listed again");
});

// @req DATA-15
test("imports resolve at each commit through go.mod's module and Python's src root, as Now's resolver reads them", async () => {
  const r = new Repo();
  r.commit("feat: go and python", {
    "go.mod": "module example.com/app\n\ngo 1.22\n",
    "cmd/main.go": 'package main\n\nimport "example.com/app/internal/db"\n\nfunc main() { db.Open() }\n',
    "internal/db/db.go": "package db\n\nfunc Open() {}\n",
    "src/pkg/__init__.py": "",
    "src/pkg/m.py": "import pkg.n\n",
    "src/pkg/n.py": "x = 1\n",
  }, T0);
  const db = await prepared(r.root);
  foldAll(db, r.root, 0, 0);
  assert.deepEqual(edgesOf(db, 0), ["cmd/main.go > internal/db/db.go", "src/pkg/m.py > src/pkg/n.py"]);
});

// @req DATA-15
test("a rename that changes how the same blob is scanned (notes.txt to notes.ts) matches its functions again", async () => {
  const r = new Repo();
  const c = [r.commit("docs: notes", { "notes.txt": "export function f(xs) {\n  return xs.length;\n}\n", "src/a.ts": "export const a = 1;\n" }, T0)];
  r.git("mv", "notes.txt", "notes.ts");
  c.push(r.commit("feat: notes are code", {}, T0 + HOUR));
  const db = await prepared(r.root);
  foldAll(db, r.root, 0, 1);
  assert.deepEqual(fnsOf(db, 0), []);
  assert.deepEqual(fnsOf(db, 1), truth(r, c[1]!).fns);
  assert.deepEqual(fnsOf(db, 1), ["notes.ts#f"]);
});

// ---------------------------------------------------------------- state findings (ARCH-26)

/** Every state finding at commit `sha`, worked out from git alone (its tree, the scanner, the resolver, Now's graph functions), as text. */
function flagsTruth(r: Repo, sha: string, head: string, cfg = RULES_CFG): string[] {
  const paths = r.git("ls-tree", "-r", "--name-only", sha).trim().split("\n");
  const text = (p: string) => execFileSync("git", ["show", `${sha}:${p}`], { cwd: r.root, encoding: "utf8" });
  const ctx = resolveContext(paths, { tsPaths: null, goModule: null, pythonRoots: paths.some((p) => p.startsWith("src/")) ? ["", "src"] : [""] });
  const g: Graph = new Map();
  const out: string[] = [];
  for (const p of paths) {
    const s = scanBlob(p, text(p));
    if (!s) continue;
    for (const i of s.imports) {
      const t = resolveImport(p, i, ctx);
      if (t && !t.external && t.target !== p) (g.get(p) ?? g.set(p, new Map()).get(p)!).set(t.target, 1);
    }
    if (isSource(p)) for (const f of s.functions) if (f.cyclomatic > CYCLOMATIC_LIMIT) out.push(`cyclomatic ${p}#${f.name} sev ${severity(f.cyclomatic, CYCLOMATIC_LIMIT)}`);
  }
  for (const c of cyclesOf(g)) out.push(`file-cycle ${c.members.join(",")} sev 1`);
  for (const h of hubsOf(collapse(g, (p) => (isSource(p) ? p : null)))) out.push(`hub ${h.path} sev ${severity(Math.min(h.fanIn, h.fanOut), HUB_FAN)}`);
  const key = moduleKey(r.git("ls-tree", "-r", "--name-only", head).trim().split("\n"), cfg);
  const modules = collapse(g, (p) => (languageOf(p) !== null && under(p, key.root) ? moduleOf(p, key.root, key.depth) : null));
  for (const c of cyclesOf(modules)) out.push(`module-cycle ${c.members.join(",")} sev 1`);
  const match = ruleMatcher(cfg.architecture.rules);
  for (const [from, tos] of g) for (const to of tos.keys()) for (const rule of match(from, to)) out.push(`layer-break ${rule} ${from} ${to} sev 1`);
  return out.sort();
}
/** The state findings History holds at `pos`, as flagsTruth writes them. */
function flagsAt(db: DatabaseSync, pos: number): string[] {
  const paths = filesAt(db, pos);
  const syms = new Map(symbolsAt(db, pos).map((x) => [x.lineage, x.name]));
  const name = (id: unknown) => paths.get(id as number)!;
  return [...findingsAt(db, pos), ...moduleFindingsAt(db, pos)]
    .map((f) => {
      const a = f.subjects as { members?: number[]; modules?: string[]; file?: number; symbol?: number; rule?: string; from?: number; to?: number };
      if (f.rule === "cyclomatic") return `cyclomatic ${name(a.file)}#${syms.get(a.symbol!)} sev ${f.severity}`;
      if (f.rule === "file-cycle") return `file-cycle ${a.members!.map(name).sort().join(",")} sev ${f.severity}`;
      if (f.rule === "hub") return `hub ${name(a.file)} sev ${f.severity}`;
      if (f.rule === "module-cycle") return `module-cycle ${a.modules!.join(",")} sev ${f.severity}`;
      return `layer-break ${a.rule} ${name(a.from)} ${name(a.to)} sev ${f.severity}`;
    })
    .sort();
}
/** Each fid's spans, in order, as [from, to) pairs, by the rule it breaks. */
function spansOf(db: DatabaseSync, table: string, rule: string) {
  const by = new Map<string, [number, number | null][]>();
  for (const r of db.prepare(`select fid, from_pos, to_pos from ${table} where rule = ? order by from_pos`).all(rule) as { fid: string; from_pos: number; to_pos: number | null }[])
    by.set(r.fid, [...(by.get(r.fid) ?? []), [r.from_pos, r.to_pos]]);
  return [...by.values()].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

// @req ARCH-26 DATA-15
test("folded commit by commit, the state findings at every commit equal those worked out from git's own tree from scratch: complexity, file cycles, hubs, module cycles and rule breaks", async () => {
  const { r, c } = flagged();
  const db = await prepared(r.root);
  foldAll(db, r.root, 0, c.length - 1, false, RULES_CFG);
  for (const [pos, sha] of c.entries()) assert.deepEqual(flagsAt(db, pos), flagsTruth(r, sha, c.at(-1)!), `at ${pos}`);
});

// @req ARCH-26
test("a finding keeps its fid while it holds: a change of severity or subjects opens a new span under it, a cycle that grows, moves or shrinks keeps its fid, and one that ends closes", async () => {
  const { r, c } = flagged();
  const db = await prepared(r.root);
  foldAll(db, r.root, 0, c.length - 1, false, RULES_CFG);
  // f: severity 1, then 3 from c2; renamed g at c3 with the same body: the same fid, its span unbroken; refactored at c8.
  assert.deepEqual(spansOf(db, "finding_spans", "cyclomatic"), [[[0, 2], [2, 8]]]);
  // The file cycle: a0 and a1 (c2), a2 joins (c3), the move to web/ changes no lineage (no span), a2 leaves (c7), it ends (c8).
  // l2 and l3 make a second from c2 on, and hub.ts and l1 a third from c5.
  assert.deepEqual(spansOf(db, "finding_spans", "file-cycle"), [[[2, 3], [3, 7], [7, 8]], [[2, null]], [[5, 9]]]);
  assert.deepEqual(spansOf(db, "finding_spans", "hub"), [[[1, 9]]], "hub.ts became a hub when its fifth importer landed, untouched, and stopped with it");
  // The module cycle between core and lib is carried across lib's move to util (its modules change: a new span, the same fid).
  assert.deepEqual(spansOf(db, "module_finding_spans", "module-cycle"), [[[5, 6], [6, 9]]]);
  // The lib rule's break ends when lib/ is gone; the util rule (named by its text's hash) is broken from then on.
  const breaks = db.prepare("select attrs_json, from_pos, to_pos from module_finding_spans where rule = 'layer-break' order by from_pos").all() as { attrs_json: string; from_pos: number; to_pos: number | null }[];
  assert.deepEqual(breaks.map((b) => [JSON.parse(b.attrs_json).rule, b.from_pos, b.to_pos]), [["lib-core", 5, 6], [ruleIds(RULES_CFG.architecture.rules)[1], 6, 9]]);
});

// @req ARCH-26
test("a cycle that loses an edge inside it and still holds keeps its fid and span, and closes when it later ends: file and module cycles alike", async () => {
  const r = new Repo();
  // a (module x) imports b (y) and c (z), b imports c, c imports a: one file cycle and one module cycle.
  r.commit("feat: start", { "src/x/a.ts": mod(["../y/b.ts", "../z/c.ts"]), "src/y/b.ts": mod(["../z/c.ts"]), "src/z/c.ts": mod(["../x/a.ts"]) }, T0);
  // a stops importing c: the file edge a > c and the module edge x > z go, and both cycles still hold.
  const c1 = r.commit("fix: a no longer reads c", { "src/x/a.ts": mod(["../y/b.ts"]) }, T0 + HOUR);
  const c2 = r.commit("fix: c no longer reads a", { "src/z/c.ts": mod([]) }, T0 + 2 * HOUR);
  const cfg = normalise({});
  const db = await prepared(r.root);
  foldAll(db, r.root, 0, 2, false, cfg);
  assert.deepEqual(flagsAt(db, 1), flagsTruth(r, c1, c2, cfg));
  assert.deepEqual(flagsAt(db, 2), flagsTruth(r, c2, c2, cfg), "both cycles have ended");
  assert.deepEqual(spansOf(db, "finding_spans", "file-cycle"), [[[0, 2]]]);
  assert.deepEqual(spansOf(db, "module_finding_spans", "module-cycle"), [[[0, 2]]]);
});

// @req ARCH-26 DATA-15
test("findings fold to the same rows however the fold is stopped, rolled back or rewritten, and from a later base", async () => {
  const { r, c } = flagged();
  const last = c.length - 1;
  const straight = await prepared(r.root);
  foldAll(straight, r.root, 0, last, false, RULES_CFG);
  const restarted = await prepared(r.root);
  foldAll(restarted, r.root, 0, last, true, RULES_CFG);
  assert.deepEqual(dump(restarted), dump(straight), "stopped after every transaction");
  const rewritten = await prepared(r.root);
  foldAll(rewritten, r.root, 0, last, false, RULES_CFG);
  rewritten.exec("begin");
  forkTo(rewritten, 4);
  rewritten.exec("commit");
  await metadata(rewritten, r.root);
  foldAll(rewritten, r.root, 0, last, false, RULES_CFG);
  assert.deepEqual(dump(rewritten), dump(straight), "refolded from a rewrite at 4");
  // From a later base, every finding holding there starts at the base, and the rest agree with git.
  const later = await prepared(r.root);
  foldAll(later, r.root, 3, last, false, RULES_CFG);
  for (let pos = 3; pos <= last; pos++) assert.deepEqual(flagsAt(later, pos), flagsTruth(r, c[pos]!, c[last]!), `from 3, at ${pos}`);
  assert.deepEqual(spansOf(later, "finding_spans", "file-cycle"), [[[3, 7], [7, 8]], [[3, null]], [[5, 9]]]);
});

// @req ARCH-26 ARCH-7
test("the module findings are swept under the module key; another key (the rules or HEAD's depth changed) folds again from the base under it", async () => {
  const { r, c } = flagged();
  const last = c.length - 1;
  const db = await prepared(r.root);
  foldAll(db, r.root, 0, last, false, RULES_CFG);
  const key = (getMeta(db, "module_key")!);
  const named = normalise({ architecture: { rules: [{ from: "src/lib/**", mustNot: "src/core/**", id: "lib-core" }, { from: "src/util/**", mustNot: "src/core/**", id: "util-core" }] } });
  assert.equal(folder(db, named).step(0, last).kind, "fold", "a new key: the fold starts again");
  const s = folder(db, named).step(0, last);
  assert.equal(s.kind === "fold" && s.pos, 0);
  foldAll(db, r.root, 0, last, false, named);
  assert.notEqual(getMeta(db, "module_key"), key);
  for (const [pos, sha] of c.entries()) assert.deepEqual(flagsAt(db, pos), flagsTruth(r, sha, c[last]!, named), `at ${pos}`);
  assert.equal((db.prepare("select count(distinct config_hash) as n from module_finding_spans").get() as { n: number }).n, 1, "only the key swept is kept");
  assert.equal(folder(db, named).step(0, last).kind, "done");
});

// @req ARCH-26 ARCH-7 DATA-14
test("a rewrite that keeps the number of commits but moves HEAD's code gives the same folder a new module key, and the fold starts again under it", async () => {
  const r = new Repo();
  r.commit("feat: a and b", { "src/a.ts": mod(["./b.ts"]), "src/b.ts": mod([]) }, T0);
  r.commit("feat: c", { "src/c.ts": mod(["./a.ts"]) }, T0 + HOUR);
  const db = await prepared(r.root);
  const f = folder(db);
  const run = () => {
    for (let s = f.step(0, 1); s.kind !== "done"; s = f.step(0, 1)) {
      if (s.kind === "scan") scan(db, r.root, s.needs);
      else {
        db.exec("begin");
        s.write();
        db.exec("commit");
      }
    }
  };
  run();
  // The key holds the scan pass's signature too (DATA-16).
  const keyOf = () => JSON.stringify([...Object.values(moduleKey([...filesAt(db, 1).values()], normalise({}))), SCAN_PASS]);
  assert.equal(getMeta(db, "module_key"), keyOf());
  // The tip is made again with every file under app/: still two commits, but HEAD's source root moves.
  r.git("reset", "-q", "--hard", "HEAD~1");
  r.git("mv", "src", "app");
  r.commit("refactor: src is app, and c", { "app/c.ts": mod(["./a.ts"]) }, T0 + 2 * HOUR);
  db.exec("begin");
  forkTo(db, 0);
  db.exec("commit");
  await metadata(db, r.root);
  assert.deepEqual([...filesAt(db, 1).values()].sort(), ["app/a.ts", "app/b.ts", "app/c.ts"]);
  run();
  assert.equal(getMeta(db, "module_key"), keyOf(), "the key HEAD gives now");
});

// @req ARCH-26 DATA-15
test("earlier history folded onto a fold (a seam) adopts the ids at the seam: no id the fold gave changes, and the rows equal a fold made straight from the earlier base, however the segment is stopped", async () => {
  const { r, c } = flagged();
  const last = c.length - 1;
  const straight = await prepared(r.root);
  foldAll(straight, r.root, 0, last, false, RULES_CFG);
  // At 5 the module cycle is born; at 6 it is already open, so the segment's module cycle id is the one adopted.
  for (const [seam, fresh] of [[5, false], [5, true], [6, false]] as const) {
    const db = await prepared(r.root);
    foldAll(db, r.root, seam, last, false, RULES_CFG);
    const ids = (pos: number) => [symbolsAt(db, pos).map((x) => `${x.path}#${x.name} ${x.lineage}`).sort(), [...findingsAt(db, pos), ...moduleFindingsAt(db, pos)].map((f) => f.fid).sort()];
    const before = c.map((_, pos) => (pos < seam ? null : ids(pos)));
    const agesBefore = dump(db).ages;
    // The segment from 0 stops short of the seam (to 2), then goes on to it.
    foldAll(db, r.root, 0, 2, fresh, RULES_CFG);
    assert.equal(getMeta(db, "fold_base"), String(seam), "the seam isn't made until the segment reaches it");
    assert.deepEqual(flagsAt(db, 2), flagsTruth(r, c[2]!, c[last]!), "the segment's rows read as they are");
    foldAll(db, r.root, 0, last, fresh, RULES_CFG);
    assert.equal(getMeta(db, "fold_base"), "0");
    for (let pos = seam; pos <= last; pos++) assert.deepEqual(ids(pos), before[pos], `ids at ${pos}, seam at ${seam}`);
    assert.deepEqual(dump(db).ages, agesBefore, `the line ages the fold wrote stay as they were across the seam at ${seam}`);
    assert.deepEqual(dump(db, true), dump(straight, true), `seam at ${seam}, ${fresh ? "stopped after every transaction" : "in one go"}`);
    for (const [table, rule] of [["finding_spans", "file-cycle"], ["finding_spans", "cyclomatic"], ["module_finding_spans", "module-cycle"]] as const) {
      assert.deepEqual(spansOf(db, table, rule), spansOf(straight, table, rule), `${rule}: one fid across the seam at ${seam}`);
    }
    assert.equal(folder(db, RULES_CFG).step(0, last).kind, "done");
  }
});

// @req DATA-15 PERF-8
test("the fold keeps each file's function lineages only while it has functions, as a state read from the rows does: a list for each of xl's 100,000 files, most of them empty, was 5 MB of the filler's heap (PERF-8's filler RSS)", () => {
  const two = "export function f() {\n  return 1;\n}\nexport function g() {\n  return 2;\n}\n";
  const scans = new Map<number, StoredScan>(
    [[1, two], [2, "export const x = 1;\n"], [4, "export function f() {\n  return 1;\n}\n"], [5, "export const y = 2;\n"]].map(([b, text]) => [b as number, { ...scanBlob("src/a.ts", text as string)!, lines: 3, skips: 0, shape: `s${b}` } as StoredScan]),
  );
  const a = advancer((f) => scans.get(f.blob));
  const s = emptyState(0, (l) => l, configAt([], () => null), moduleKey([], { architecture: { depth: null, rules: [] } }), [], 1, 1);
  const at = (lineage: number, path: string, blob: number): FileAt => ({ lineage, path, blob, oid: "x", missing: false });
  const step = (changes: [number, FileAt | null][], base: boolean) => {
    const changed = new Map(changes.map(([id, f]) => [id, { before: s.files.get(id) ?? null, after: f }]));
    for (const [id, f] of changes) f ? s.files.set(id, f) : s.files.delete(id);
    return a.matchFunctions(s, changed, { pos: s.at + 1, base });
  };
  // Two functions, none (code without any) and a file that isn't code.
  step([[1, at(1, "src/a.ts", 1)], [2, at(2, "src/b.ts", 2)], [3, at(3, "README.md", 3)]], true);
  assert.deepEqual([...s.fns], [[1, [1, 2]]]);
  // One function left in a, and b gains one (a's g, moved there); then a has none and b is gone.
  step([[1, at(1, "src/a.ts", 4)], [2, at(2, "src/b.ts", 4)]], false);
  assert.deepEqual([...s.fns].sort((x, y) => x[0] - y[0]), [[1, [1]], [2, [2]]]);
  const gone = step([[1, at(1, "src/a.ts", 5)], [2, null]], false);
  assert.deepEqual([...s.fns], []);
  assert.deepEqual(gone.died.sort(), [1, 2]);
});

// @req DATA-15 ARCH-30 PERF-8
test("a commit's events keep of each file's scan only the counts they read (lines, skips, asserts, shape), never the scan itself while the next file's is read: every file's scan, line hashes and all, was held at once (PERF-8's filler RSS)", () => {
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc") as () => void;
  const n = 100;
  let before = 0;
  let held = 0;
  let read = 0;
  // Each scan is made afresh with 200 KB of line hashes: the lookup keeps none of them. The last read measures what the events hold.
  const a = advancer((f) => {
    if (++read === n) {
      gc();
      held = process.memoryUsage().heapUsed - before;
    }
    return { functions: [], imports: [], lines: f.blob, skips: 0, asserts: 2, shape: `s${f.blob}`, hashes: Buffer.alloc(200_000, "h").toString() + f.blob } as unknown as StoredScan;
  });
  const s = emptyState(0, (l) => l, configAt([], () => null), moduleKey([], { architecture: { depth: null, rules: [] } }), [], 1, 1);
  const changed = new Map(Array.from({ length: n }, (_, i) => [i + 1, { before: null, after: { lineage: i + 1, path: `src/f${i}.ts`, blob: i + 1, oid: "x", missing: false } }]));
  gc();
  before = process.memoryUsage().heapUsed;
  const got = a.eventsAt(s, { pos: 1, sha: "c", subject: "add", sides: [] }, changed, false);
  assert.deepEqual(got.events.map((e) => [e.rule, e.subjects.length]), [["no-test", n]]);
  assert.equal(read, n);
  assert.ok(held < 5e6, `${(held / 1e6).toFixed(1)} MB held while reading the last file's scan`);
  assert.equal(s.seen.last.size, n);
});

// @req DATA-15 ARCH-30 PERF-8
test("at a base the events read no scan (a base has none): each file's last change is the base, where xl's base read and held every code file's scan for nothing (PERF-8's filler RSS)", () => {
  let read = 0;
  const a = advancer(() => (read++, undefined));
  const s = emptyState(0, (l) => l, configAt([], () => null), moduleKey([], { architecture: { depth: null, rules: [] } }), [], 1, 1);
  const file = (i: number): FileAt => ({ lineage: i, path: `src/f${i}.ts`, blob: i, oid: "x", missing: false });
  const changed = new Map([1, 2, 3].map((i) => [i, { before: null, after: file(i) }]));
  assert.deepEqual(a.eventsAt(s, { pos: 4, sha: "b", subject: "base", sides: [] }, changed, true), { sha: "b", events: [] });
  assert.equal(read, 0);
  assert.deepEqual([...s.seen.last], [[1, 4], [2, 4], [3, 4]]);
});

// @req DATA-15
test("one commit's advance reads blob scans through a lookup and the commit's rows as data, with no store", () => {
  const body = Array.from({ length: 12 }, (_, i) => `  if (x === ${i}) return ${i};`).join("\n");
  // A scan from before line hashes were kept (HISTORY_SCAN_VERSION 3): its file has no line hunks and no ages.
  const scans = new Map<number, StoredScan>([[1, { ...scanBlob("src/a.ts", `export function big(x: number) {\n${body}\n  return 0;\n}\n`)!, lines: 15, skips: 0, shape: "s1" } as StoredScan]]);
  const a = advancer((f) => scans.get(f.blob));
  const key = moduleKey(["src/a.ts"], { architecture: { depth: null, rules: [] } });
  const s = emptyState(0, (l) => l, configAt([], () => null), key, [], 1, 1);
  const file: FileAt = { lineage: 7, path: "src/a.ts", blob: 1, oid: "x", missing: false };
  s.files.set(7, file);
  const changed = new Map([[7, { before: null, after: file }]]);
  const fns = a.matchFunctions(s, changed, { pos: 0, base: true });
  assert.deepEqual(fns.born, [{ id: 1, file: 7, kind: "function" }]);
  assert.deepEqual([fns.changes, fns.ages], [[], []]);
  assert.deepEqual(a.settleFindings(s, changed, [], [], new Set([7])).file.opens.map((f) => f.fid), [complexityFid(1)]);
  // A merge that brings in one side commit has its events under the side commit's sha; any other merge has none.
  const one = a.eventsAt(s, { pos: 1, sha: "m", subject: "merge", sides: ["x"] }, changed, false);
  assert.deepEqual([one.sha, one.events.map((e) => e.rule)], ["x", ["no-test"]]);
  assert.deepEqual(a.eventsAt(s, { pos: 2, sha: "m2", subject: "merge", sides: ["x", "y"] }, changed, false), { sha: "m2", events: [] });
});
