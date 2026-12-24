/**
 * What a History answer is built from (ARCH-26, ARCH-27, PRIV-8, §6): a range's classified flags with
 * their blame and the commit each names (state flags from the fold's spans, events from the evidence
 * overlay), its first-parent commits with their AI marks, its files at each end and the path-class
 * changes in it, and coverage as of the reports at or before each end; and the per-commit frames the
 * strip plays. Indexed reads of history.db and the main store; nothing is written. No author name is
 * ever read here: the authors tool (`authorsOf`) is HTTP-only.
 */
import type { DatabaseSync } from "node:sqlite";
import { taskOf } from "../tasks.ts";
import { blameOf } from "./blame.ts";
import { filesAt, pathsOf } from "./fold.ts";
import { lifecycles, spansFor, spanTables } from "./lifecycle.ts";
import { evidenceOf, reportVersions } from "./overlay.ts";
import { isSource } from "./findings.ts";
import { type Attribution, attributionOf, type FileChange, type Measured, pathClass, type RangeEnd, type RangeItem, type Shown, type SummaryInput } from "./summary.ts";
import type { Rule } from "./range.ts";

/** The stores an answer reads: history.db, the main store, and the repo's root (for the sessions' paths). */
export type Stores = { history: DatabaseSync; store: DatabaseSync; root: string };
export type Positions = { from: number; to: number };

const list = (s: string | null | undefined) => (s ? s.split(",").filter(Boolean) : []);

/** Each commit as History shows it, by position: its SHA, masked subject and AI mark (never an author). */
export function shownAt({ history, store }: Pick<Stores, "history" | "store">): (pos: number, via?: string) => Shown & { pos: number } {
  const row = history.prepare("select pos, sha, subject, products from commits_pos where pos = ?");
  const sides = history.prepare("select products from side_commits where merge_pos = ? order by sha");
  const link = store.prepare("select task, confidence from task_commits where sha = ? order by confidence desc, task limit 1");
  const product = store.prepare("select product from prompts where session = ? and product is not null limit 1");
  const memo = new Map<string, Shown & { pos: number }>();
  return (pos, via) => {
    const key = `${pos}:${via ?? ""}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const c = row.get(pos) as { pos: number; sha: string; subject: string | null; products: string };
    const side = (sides.all(pos) as { products: string }[]).map((r) => list(r.products));
    const l = link.get(c.sha) as { task: string; confidence: number } | undefined;
    const p = l && (product.get(taskOf(l.task).session) as { product: string } | undefined);
    const attribution: Attribution = attributionOf({ products: list(c.products), session: p ? { products: [p.product], confidence: l.confidence } : null, sides: side.length ? side : null });
    const shown = { pos: c.pos, sha: c.sha, subject: c.subject, attribution, ...(via ? { via } : {}) };
    memo.set(key, shown);
    return shown;
  };
}

/** A span's attrs as the paths (or modules) it is about, at the commit its files are read at. */
function subjectsOf(attrs: string, paths: Map<number, string>): string[] {
  const a = JSON.parse(attrs) as { modules?: string[] };
  return a.modules ? [...a.modules] : filesOf(attrs).map((l) => paths.get(l)!);
}
/** A span's attrs' files, by identity (none for a module's). */
function filesOf(attrs: string): number[] {
  const a = JSON.parse(attrs) as { file?: number; members?: number[]; modules?: string[]; from?: number; to?: number };
  return a.modules ? [] : [a.file, ...(a.members ?? []), a.from, a.to].filter((x): x is number => typeof x === "number");
}

/**
 * The flags of (A, B], classified, each with its blame and the commit it names: a state flag's from its
 * spans (blame as blameOf reads it; a fixed one at the commit that ended it), an event from the overlay
 * at its commit (a merge's, via the side commit it came from). `reading`: whether a filler reads now.
 */
export function rangeItems(s: Stores, { from, to }: Positions, { reading }: { reading: boolean }): RangeItem[] {
  const { history } = s;
  const shown = shownAt(s);
  const files = new Map<number, Map<number, string>>();
  const pathsAt = (pos: number) => files.get(pos) ?? files.set(pos, filesAt(history, pos)).get(pos)!;
  const items: RangeItem[] = lifecycles(spansFor(history, from, to), from, to).map((l) => {
    const base = { fid: l.fid, class: l.class, family: l.family, rule: l.rule, severity: l.severity, event: false, subjects: subjectsOf(l.attrs, pathsAt(l.class === "fixed" ? from : to)), source: "observed" as const, confidence: "certain" as const };
    const worse = l.worseSince === undefined ? {} : { worseSince: shown(l.worseSince).sha };
    if (l.class === "fixed") return { ...base, blame: "exact", commit: shown(l.at) };
    const b = blameOf(history, l.fid, to, { A: from, reading })!;
    if (b.blame === "pending") return { ...base, blame: "pending", commit: null, ...worse };
    if (b.blame === "bounded") return { ...base, blame: "bounded", commit: shown(b.atOrBefore.pos), ...worse, progress: b.blame_progress, horizon: b.horizon };
    return { ...base, blame: "exact", commit: shown(b.introduced.pos), ...worse };
  });
  for (const f of evidenceOf(s.store, history, s.root, { from, to })) {
    const line = shown(f.pos);
    // Only its subjects' paths: every file at each event's commit would be 100,000 reads a commit on xl (PERF-8).
    const paths = pathsOf(history, f.subjects, f.pos);
    // A file the commit deleted is named as it was before it.
    const path = (l: number) => paths.get(l) ?? pathsOf(history, [l], f.pos - 1).get(l)!;
    items.push({ fid: f.id, class: "introduced", family: f.family, rule: f.rule, severity: 1, blame: "exact", event: true, subjects: f.subjects.map(path), commit: f.sha === line.sha ? line : shown(f.pos, f.sha), source: f.source, confidence: f.confidence });
  }
  return items;
}

/** The state flags held at B of (A, B] that `focus` names: one of its subjects (a file, or a module) is that path. */
export function flagsNamed(history: DatabaseSync, { from, to }: Positions, focus: string): string[] {
  const name = focus.replace(/\/$/, "");
  const held = lifecycles(spansFor(history, from, to), from, to).filter((l) => l.class !== "fixed");
  // Only their subjects' paths at B: every file there is 100,000 on xl, and a focused read asks on every call (PERF-8).
  const paths = pathsOf(history, [...new Set(held.flatMap((l) => filesOf(l.attrs)))], to);
  return held.filter((l) => subjectsOf(l.attrs, paths).includes(name)).map((l) => l.fid);
}

/** The first-parent commits in (A, B], each with its mark: the headline's attribution base. */
export function rangeCommits(s: Stores, { from, to }: Positions): SummaryInput["commits"] {
  const shown = shownAt(s);
  return (s.history.prepare("select pos from commits_pos where pos > ? and pos <= ? order by pos").all(from, to) as { pos: number }[]).map((r) => shown(r.pos));
}

/**
 * The files at A and at B, and the changes in (A, B] to files of a path class (API, Data, Infra), each
 * with its commit: added (a lineage born there), renamed (born from a rename), modified (a new span of a
 * lineage that held before), removed (a lineage that died there).
 */
export function rangeFiles(s: Stores, { from, to }: Positions): SummaryInput["files"] {
  const { history } = s;
  const shown = shownAt(s);
  const a = [...filesAt(history, from).values()];
  const b = [...filesAt(history, to).values()];
  const changed: (FileChange & { pos: number })[] = [];
  const rows = history
    .prepare(
      `select p.path, f.lineage, f.from_pos as f, f.to_pos as t, l.born_pos as born, l.died_pos as died, (select 1 from renames r where r.to_lineage = f.lineage and r.pos = f.from_pos) as renamed, (select 1 from renames r where r.from_lineage = f.lineage and r.pos = l.died_pos) as moved
       from file_spans f join paths p on p.id = f.path_id join lineages l on l.id = f.lineage
       where (f.from_pos > ? and f.from_pos <= ?) or (f.to_pos > ? and f.to_pos <= ? and l.died_pos = f.to_pos) order by f.from_pos, p.path`,
    )
    .all(from, to, from, to) as { path: string; lineage: number; f: number; t: number | null; born: number; died: number | null; renamed: number | null; moved: number | null }[];
  for (const r of rows) {
    if (!pathClass(r.path)) continue;
    if (r.f > from && r.f <= to) changed.push({ ...shown(r.f), path: r.path, change: r.renamed ? "renamed" : r.born === r.f ? "added" : "modified" });
    // A lineage that ends in a rename moved, it wasn't removed: the rename names it.
    if (r.died !== null && r.t === r.died && r.died > from && r.died <= to && !r.moved) changed.push({ ...shown(r.died), path: r.path, change: "removed" });
  }
  changed.sort((x, y) => x.pos - y.pos || (x.path < y.path ? -1 : 1));
  return { a, b, changed: changed.map(({ pos: _pos, ...c }) => c) };
}

/**
 * Coverage as of the reports at or before each end (§Time model): the newest coverage report version
 * mapped to a commit at or before it on History's line, its lines hit of lines found; and for (A, B],
 * from the version at or before B, its lines over the source files changed in the range it lists. A
 * figure names its commit and how many commits before the end it was; none reads "not measured".
 */
export function rangeCoverage(s: Stores, { from, to }: Positions, changedSource: readonly string[]): SummaryInput["coverage"] {
  const posOf = s.history.prepare("select pos from commits_pos where sha = ?");
  const versions = reportVersions(s.store, (sha) => (posOf.get(sha) as { pos: number } | undefined)?.pos ?? null);
  const totals = s.store.prepare("select sum(lines_total) as total, sum(lines_hit) as hit from coverage_files where report = ? and (? is null or file in (select value from json_each(?)))");
  const at = (end: number, only: readonly string[] | null): Measured | null => {
    const v = versions.find((x) => x.pos <= end);
    if (!v) return null;
    const t = totals.get(v.report, only === null ? null : 1, JSON.stringify(only ?? [])) as { total: number | null; hit: number | null };
    if (!t.total) return null;
    return { value: Math.round((1000 * t.hit!) / t.total) / 10, sha: v.sha, before: end - v.pos };
  };
  return { lines: { a: at(from, null), b: at(to, null) }, changedCode: changedSource.length ? at(to, changedSource) : null };
}

/**
 * The frames the strip plays over (A, B] (§6): per commit, or per bucket of commits beyond
 * `buckets`, the flags held at its end (state), and those opened, closed and the events in it
 * (activity), as columns. Each bucket names its last commit.
 */
export function framesOf(history: DatabaseSync, { from, to }: Positions, buckets: number) {
  const n = Math.max(0, to - from);
  const size = Math.max(1, Math.ceil(n / buckets));
  const ends: number[] = [];
  for (let p = from + size; p < to + size; p += size) ends.push(Math.min(p, to));
  const count = (sql: string, ...args: number[]) => (history.prepare(sql).get(...args) as { n: number }).n;
  // The file and the module findings' spans, as the summary reads them (spanTables).
  const tables = spanTables(history);
  const spans = (cond: string, ...args: number[]) => tables.reduce((n, t) => n + (history.prepare(`select count(*) as n from ${t.table} where ${cond}${t.where}`).get(...args, ...t.args) as { n: number }).n, 0);
  const held = (p: number) => spans("from_pos <= ? and (to_pos is null or to_pos > ?)", p, p);
  const between = (col: string, lo: number, hi: number) => spans(`${col} > ? and ${col} <= ?`, lo, hi);
  const sha = history.prepare("select sha from commits_pos where pos = ?");
  const cols = { pos: [] as number[], sha: [] as string[], held: [] as number[], opened: [] as number[], closed: [] as number[], events: [] as number[] };
  let lo = from;
  for (const p of ends) {
    cols.pos.push(p);
    cols.sha.push((sha.get(p) as { sha: string }).sha.slice(0, 12));
    cols.held.push(held(p));
    cols.opened.push(between("from_pos", lo, p));
    cols.closed.push(between("to_pos", lo, p));
    cols.events.push(count("select count(*) as n from finding_events where pos > ? and pos <= ?", lo, p));
    lo = p;
  }
  return { bucket: size, ...cols };
}

/** A range's SummaryInput: its ends (each with its SHA and tag), the rule that chose it, its flags (none before the fold has reached B), commits, files and coverage. */
export function summaryInputOf(
  s: Stores,
  r: { from: { pos: number; tag: string | null }; to: { pos: number; tag: string | null }; rule: Rule | null; n: number },
  { reading, folded }: { reading: boolean; folded: boolean },
): SummaryInput {
  const sha = s.history.prepare("select sha from commits_pos where pos = ?");
  const end = (e: { pos: number; tag: string | null }): RangeEnd => ({ sha: (sha.get(e.pos) as { sha: string }).sha, tag: e.tag });
  const at = { from: r.from.pos, to: r.to.pos };
  const files = rangeFiles(s, at);
  return {
    range: { from: end(r.from), to: end(r.to), rule: r.rule, n: r.n },
    findings: folded ? rangeItems(s, at, { reading }) : [],
    commits: rangeCommits(s, at),
    files,
    coverage: rangeCoverage(s, at, changedSource(s.history, at)),
  };
}

/** The source files changed in (A, B]: a span of theirs opened in it. */
function changedSource(history: DatabaseSync, { from, to }: Positions): string[] {
  const rows = history.prepare("select distinct p.path from file_spans f join paths p on p.id = f.path_id where f.from_pos > ? and f.from_pos <= ? order by p.path").all(from, to) as { path: string }[];
  return rows.map((r) => r.path).filter(isSource);
}

/** Each commit's author by SHA, from the main store: the HTTP-only authors tool alone reads names (PRIV-8). */
export function authorsOf(store: DatabaseSync, shas: readonly string[]): Record<string, string | null> {
  const row = store.prepare("select author from commits where substr(sha, 1, length(?1)) = lower(?1) order by sha limit 1");
  return Object.fromEntries(shas.map((sha) => [sha, (row.get(sha) as { author: string | null } | undefined)?.author ?? null]));
}
