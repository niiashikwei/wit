// Shared by the fold's tests: history.db prepared over a repository as the filler prepares it, and
// folded step by step, each step in its own transaction.
import type { DatabaseSync } from "node:sqlite";
import { type FoldOpts, folder } from "../src/analyze/history/fold.ts";
import type { Job } from "../src/collect/fill.ts";
import { catBlobs, runGit } from "../src/collect/gitrun.ts";
import { type Need, scanPiece } from "../src/collect/history-scan.ts";
import { historyWork } from "../src/collect/history-tier0.ts";
import { normalise, type WitConfig } from "../src/core/config.ts";
import { openHistory } from "../src/core/history.ts";
import { LIMITS } from "../src/core/limits.ts";
import { HOUR, Repo } from "./sdlc-helpers.ts";

const T0 = Date.UTC(2026, 3, 1);

let roots = 0;
const JOB: Job = { kind: "background", tier: 0, ids: [], payload: {} };

/** history.db with the metadata pass and Tier 0 run over `root`, as the filler runs them. */
export async function prepared(root: string): Promise<DatabaseSync> {
  const db = openHistory(`/work/fold-${roots++}`, { path: null, filler: true }).db;
  await metadata(db, root);
  return db;
}
/** The metadata pass and Tier 0, run until done (again after a rewrite: the read up from F). */
export async function metadata(db: DatabaseSync, root: string) {
  const work = historyWork({ root, db, git: runGit, cfg: normalise({}) });
  try {
    for (;;) {
      const c = work.run(JOB, { git: runGit, limits: LIMITS, now: Date.now() });
      db.exec("begin immediate");
      c.write?.();
      db.exec("commit");
      if (c.done) break;
      if (c.wait) await c.wait;
    }
  } finally {
    await work.close();
  }
}

/** Scans what a fold step asked for, a piece at a time. */
export function scan(db: DatabaseSync, root: string, needs: Need[]) {
  for (;;) {
    const p = scanPiece(db, needs, (oids) => catBlobs(root, oids));
    db.exec("begin");
    p.write();
    db.exec("commit");
    if (p.done) return;
  }
}

/** `db`, noting the commit of each read of every file at one (the files live there, as `filesAt` and a fold's base read them): `at(pos)` counts them. */
export function counting(db: DatabaseSync) {
  const reads: number[] = [];
  const live = /f\.from_pos <= \? and \(f\.to_pos is null or f\.to_pos > \?\)/;
  const wrap = <T extends object>(o: T, get: (k: string | symbol, v: unknown) => unknown) =>
    new Proxy(o, { get: (t, k) => { const v = Reflect.get(t, k, t); return get(k, typeof v === "function" ? v.bind(t) : v); } });
  const counted = wrap(db, (k, v) => k !== "prepare" ? v : (sql: string) => {
    const st = (v as DatabaseSync["prepare"])(sql);
    return !live.test(sql) ? st : wrap(st, (m, all) => m !== "all" ? all : (...a: number[]) => {
      if (a[0] === a[1]) reads.push(a[0]!);
      return (all as (...a: number[]) => unknown)(...a);
    });
  });
  return { db: counted, reads, at: (pos: number) => reads.filter((p) => p === pos).length };
}

/** Folds from `base` to `to`, each step in its own transaction; each commit's dirty set, by pos. */
export function foldAll(db: DatabaseSync, root: string, base: number, to: number, fresh = false, cfg: Pick<WitConfig, "architecture"> = normalise({}), opts: FoldOpts = {}) {
  const dirty = new Map<number, number[]>();
  let f = folder(db, cfg, opts);
  for (;;) {
    const s = f.step(base, to);
    if (s.kind === "done") return dirty;
    if (s.kind === "scan") {
      scan(db, root, s.needs);
      continue;
    }
    db.exec("begin");
    s.write();
    db.exec("commit");
    dirty.set(s.pos, s.dirty);
    // A filler stopped after every transaction: the next one starts with nothing in memory.
    if (fresh) f = folder(db, cfg, opts);
  }
}


// ---------------------------------------------------------------- a project with a flag of every state family

const deps = (ds: string[]) => ds.map((d, i) => `import * as d${i} from "${d}";\n`).join("");
export const mod = (ds: string[], extra = "") => `${deps(ds)}export const v = ${ds.length};\n${extra}`;
/** A function of cyclomatic complexity 1 + k. */
export const branchy = (name: string, k: number) => `export function ${name}(n: number): number {\n  let r = 0;\n${Array.from({ length: k }, (_, i) => `  if (n > ${i}) r += ${i + 1};\n`).join("")}  return r;\n}\n`;
const LIBS = [0, 1, 2, 3, 4].map((i) => `../lib/l${i}.ts`);
export const RULES_CFG = normalise({ architecture: { rules: [{ from: "src/lib/**", mustNot: "src/core/**", id: "lib-core" }, { from: "src/util/**", mustNot: "src/core/**" }] } });

/**
 * Nine commits with a flag of every state family: hub.ts becomes a hub when its fifth source importer
 * lands (c1; a test importing it never counts); l0's f is complex (c0), worse (c2), renamed g (c3) and
 * refactored (c8); a0 and a1 import each other (c2), as l2 and l3 do from then on, a2 joins them (c3), app/ moves to web/ (c4), a2
 * leaves (c7) and the cycle ends (c8); l1 imports hub.ts (c5), a module cycle between core and lib and a
 * break of the lib-core rule; lib/ moves to util/ (c6), the module cycle carried and the break now the
 * util rule's; a3 and a4 go (c9), and l1's import of hub.ts with them, leaving hub.ts three source
 * importers: no hub, and the second cycle, the module cycle and the break end.
 */
export function flagged() {
  const r = new Repo();
  const c: string[] = [];
  const app = (i: number, ds: string[] = []) => mod(["../core/hub.ts", ...ds]) + `export const a${i} = 1;\n`;
  c.push(r.commit("feat: the start", {
    "src/core/hub.ts": mod(LIBS),
    ...Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`src/lib/l${i}.ts`, mod([], i === 0 ? branchy("f", 11) : "")])),
    ...Object.fromEntries([0, 1, 2, 3].map((i) => [`src/app/a${i}.ts`, app(i)])),
    "test/hub.test.ts": mod(["../src/core/hub.ts"]),
  }, T0));
  c.push(r.commit("feat: a4", { "src/app/a4.ts": app(4) }, T0 + HOUR));
  c.push(r.commit("feat: a0 and a1 use each other, and l2 and l3; f grows", {
    "src/app/a0.ts": app(0, ["./a1.ts"]),
    "src/app/a1.ts": app(1, ["./a0.ts"]),
    "src/lib/l2.ts": mod(["./l3.ts"]),
    "src/lib/l3.ts": mod(["./l2.ts"]),
    "src/lib/l0.ts": mod([], branchy("f", 23)),
  }, T0 + 2 * HOUR));
  c.push(r.commit("feat: a2 joins; f is g", { "src/app/a1.ts": app(1, ["./a0.ts", "./a2.ts"]), "src/app/a2.ts": app(2, ["./a0.ts"]), "src/lib/l0.ts": mod([], branchy("g", 23)) }, T0 + 3 * HOUR));
  r.git("mv", "src/app", "src/web");
  c.push(r.commit("refactor: app is web", {}, T0 + 4 * HOUR));
  c.push(r.commit("feat: l1 reads the hub", { "src/lib/l1.ts": mod(["../core/hub.ts"]) }, T0 + 5 * HOUR));
  r.git("mv", "src/lib", "src/util");
  c.push(r.commit("refactor: lib is util", { "src/core/hub.ts": mod(LIBS.map((l) => l.replace("lib", "util"))) }, T0 + 6 * HOUR));
  c.push(r.commit("fix: a1 no longer needs a2", { "src/web/a1.ts": app(1, ["./a0.ts"]) }, T0 + 7 * HOUR));
  c.push(r.commit("fix: the cycle; g refactored", { "src/web/a1.ts": app(1), "src/util/l0.ts": mod([], branchy("g", 4)) }, T0 + 8 * HOUR));
  r.git("rm", "-q", "src/web/a3.ts", "src/web/a4.ts");
  c.push(r.commit("chore: a3 and a4 go; l1 no longer reads the hub", { "src/util/l1.ts": mod([]) }, T0 + 9 * HOUR));
  return { r, c };
}

