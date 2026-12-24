/**
 * The findings engine's two providers (§4): the facts of a tree for `findingsOf`.
 *
 * - `workingTreeFacts(db)`: Now's, keyed by path, from the main store's `code_*` tables alone (never
 *   history.db). A file is code when the scan listed it and left it in (read, or skipped for its content:
 *   too large, binary, minified), not when a rule left it out unread (excluded or past the cap).
 * - `commitFacts(history, pos)`: History's at a commit, keyed by file identity (a lineage's first ancestor),
 *   from that commit's blob scans, resolved against its own file set and config, as Now's resolver does;
 *   null until every blob it needs is scanned.
 *
 * And `stateAt`, the state the fold keeps as spans at a commit, in the engine's shape (each with its fid),
 * so the two can be compared.
 */
import type { DatabaseSync } from "node:sqlite";
import type { WitConfig } from "../../core/config.ts";
import { resolveContext, resolveImport } from "../code/resolve.ts";
import { configAt } from "./edges.ts";
import { type Attrs, type Facts, isCode, moduleKey, sortFindings, type StateFinding, subjectsOf, symbolNames } from "./findings.ts";
import { fileRowsAt, filesAt, findingsAt, moduleFindingsAt } from "./fold.ts";
import { scanKey, scanOf } from "./scans.ts";

type Cfg = Pick<WitConfig, "architecture">;

/** Now's facts, from the main store's code tables. */
export function workingTreeFacts(db: DatabaseSync, cfg: Cfg): Facts<string> {
  const code = new Map<string, { name: string; cyclomatic: number }[]>();
  for (const r of db.prepare("select path from code_files where skipped is null or skipped not in ('excluded', 'cap') order by path").all() as { path: string }[]) code.set(r.path, []);
  for (const r of db.prepare("select path, name, cyclomatic from code_functions order by path, idx").all() as { path: string; name: string; cyclomatic: number }[]) code.get(r.path)?.push({ name: r.name, cyclomatic: r.cyclomatic });
  const edges = (db.prepare("select distinct path, target from code_imports where external = 0 and target is not null and target != path order by path, target").all() as { path: string; target: string }[])
    .filter((r) => code.has(r.path))
    .map((r): [string, string] => [r.path, r.target]);
  const paths = new Map([...code.keys(), ...edges.map((e) => e[1])].map((p) => [p, p]));
  const key = moduleKey([...code.keys()], cfg);
  return { paths, code, edges, key: { root: key.root, depth: key.depth }, rules: cfg.architecture.rules };
}

/** History's facts at `pos`, from its blob scans; null while a blob it needs isn't scanned. */
export function commitFacts(db: DatabaseSync, pos: number, cfg: Cfg): Facts<number> | null {
  const files = fileRowsAt(db, pos);
  const scans = new Map<number, ReturnType<typeof scanOf>>();
  for (const f of files) {
    const key = scanKey(f.path);
    if (key === null || f.missing) continue;
    const s = scanOf(db, f.blob, key);
    if (s === undefined) return null;
    scans.set(f.id, s);
  }
  const at = new Map(files.map((f) => [f.path, f.id]));
  const ctx = resolveContext(at.keys(), configAt(at.keys(), (path) => {
    const s = at.has(path) ? scans.get(at.get(path)!) : undefined;
    return s && "config" in s ? s.config : null;
  }));
  const paths = new Map(files.map((f) => [f.id, f.path]));
  const code = new Map<number, { name: string; cyclomatic: number }[]>();
  const edges = new Map<string, [number, number]>();
  for (const f of files) {
    if (!isCode(f.path)) continue;
    const s = scans.get(f.id);
    const scan = s && "functions" in s ? s : null;
    code.set(f.id, scan ? scan.functions.map((x) => ({ name: x.name, cyclomatic: x.cyclomatic })) : []);
    for (const i of scan?.imports ?? []) {
      const r = resolveImport(f.path, i, ctx);
      const dst = r && !r.external && r.target !== f.path ? at.get(r.target) : undefined;
      if (dst !== undefined) edges.set(`${f.id}>${dst}`, [f.id, dst]);
    }
  }
  const tip = (db.prepare("select max(pos) as n from commits_pos").get() as { n: number }).n;
  const key = moduleKey([...filesAt(db, tip).values()], cfg);
  return { paths, code, edges: [...edges.values()], key: { root: key.root, depth: key.depth }, rules: cfg.architecture.rules };
}

/** The state findings the fold holds at `pos`, in `findingsOf`'s shape and order, each with its fid. */
export function stateAt(db: DatabaseSync, pos: number): (StateFinding<number> & { fid: string })[] {
  const paths = filesAt(db, pos);
  const path = (k: number) => paths.get(k)!;
  const inPathOrder = (ks: number[]) => {
    const by = new Map(ks.map((k) => [path(k), k]));
    return [...by.keys()].sort().map((p) => by.get(p)!);
  };
  const fns = db.prepare("select symbol_lineage as l, file_lineage as f, name from symbol_spans where from_pos <= ? and (to_pos is null or to_pos > ?) order by f, fn_idx").all(pos, pos) as { l: number; f: number; name: string }[];
  const byFile = new Map<number, { l: number; name: string }[]>();
  for (const r of fns) byFile.set(r.f, [...(byFile.get(r.f) ?? []), r]);
  const symbol = new Map([...byFile.values()].flatMap((rows) => symbolNames(rows.map((r) => r.name)).map((n, i): [number, string] => [rows[i]!.l, n])));
  const ctx = { symbol: (l: number) => symbol.get(l)!, inPathOrder };
  const out = [...findingsAt(db, pos), ...moduleFindingsAt(db, pos)].map((f) => ({
    fid: f.fid, family: f.family, rule: f.rule, severity: f.severity,
    subjects: subjectsOf(f.rule, f.subjects as Attrs, ctx),
  }));
  return sortFindings(out, path);
}
