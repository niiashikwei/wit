/**
 * What a History answer is built from (ARCH-26, ARCH-27, PRIV-8, §6): a range's classified flags with
 * their blame and the commit each names (state flags from the fold's spans, events from the evidence
 * overlay), its first-parent commits with their AI marks, its files at each end and the path-class
 * changes in it, its endpoints, tables and columns at each end and their changes (2.14), and coverage as of
 * the reports at or before each end; and the per-commit frames the
 * strip plays. Indexed reads of history.db and the main store; nothing is written. No author name is
 * ever read here: the authors tool (`authorsOf`) is HTTP-only.
 */
                                                
import { historyEntity } from "../code/map-entities.js";
import { taskOf } from "../tasks.js";
import { blameOf } from "./blame.js";
import {                entitiesAt, entityChangesIn, schemaNotesAt } from "./entity-read.js";
                                                                                             
import { filesAt, pathsOf } from "./fold.js";
import { scanKey } from "./scans.js";
import { lifecycles, spansFor, spanTables } from "./lifecycle.js";
import { evidenceOf, reportVersions } from "./overlay.js";
import { isSource } from "./findings.js";
import { proxyItems } from "./proxies.js";
import {                   attributionOf,                                 pathClass,                                                              } from "./summary.js";
                                       
import { PROMPT_EXCERPT } from "../../core/store.js";

/** The stores an answer reads: history.db, the main store, and the repo's root (for the sessions' paths). */
                                                                                  
                                                     

const list = (s                           ) => (s ? s.split(",").filter(Boolean) : []);

/** Each commit as History shows it, by position: its SHA, masked subject and AI mark (never an author). */
export function shownAt({ history, store }                                   )                                                         {
  const row = history.prepare("select pos, sha, subject, products from commits_pos where pos = ?");
  const sides = history.prepare("select products from side_commits where merge_pos = ? order by sha");
  const link = store.prepare("select task, confidence from task_commits where sha = ? order by confidence desc, task limit 1");
  const product = store.prepare("select product from prompts where session = ? and product is not null limit 1");
  const memo = new Map                                 ();
  return (pos, via) => {
    const key = `${pos}:${via ?? ""}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const c = row.get(pos)                                                                          ;
    const side = (sides.all(pos)                          ).map((r) => list(r.products));
    const l = link.get(c.sha)                                                    ;
    const p = l && (product.get(taskOf(l.task).session)                                   );
    const attribution              = attributionOf({ products: list(c.products), session: p ? { products: [p.product], confidence: l.confidence } : null, sides: side.length ? side : null });
    const shown = { pos: c.pos, sha: c.sha, subject: c.subject, attribution, ...(via ? { via } : {}) };
    memo.set(key, shown);
    return shown;
  };
}

/**
 * A commit's prompt excerpt (ARCH-44): the first 160 characters (PROMPT_EXCERPT; prompts are stored
 * masked) of the prompt that started its highest-confidence task_commits task, read from the store at
 * query time, never kept in history.db; null when no task is linked or the prompt has no text (a Coach
 * reset forgot it).
 */
export function excerptOf(store              )                                 {
  const link = store.prepare("select task from task_commits where sha = ? order by confidence desc, task limit 1");
  const text = store.prepare(`select ${PROMPT_EXCERPT} as text from prompts where session = ? and at = ? and text is not null`);
  return (sha) => {
    const l = link.get(sha)                                ;
    const t = l && (text.get(taskOf(l.task).session, taskOf(l.task).at)                                );
    return t ? t.text : null;
  };
}

/** The commit panel (ARCH-44): the commit at `pos` with its mark and excerpt; the page's and the state detail's alone. */
export function commitPanel(s                                   , pos        ) {
  const c = shownAt(s)(pos);
  return { sha: c.sha, subject: c.subject, attribution: c.attribution, excerpt: excerptOf(s.store)(c.sha) };
}

/** A span's attrs as the paths (or modules) it is about, at the commit its files are read at. */
function subjectsOf(attrs        , paths                     )           {
  const a = JSON.parse(attrs)                          ;
  return a.modules ? [...a.modules] : filesOf(attrs).map((l) => paths.get(l) );
}
/** A span's attrs' files, by identity (none for a module's). */
function filesOf(attrs        )           {
  const a = JSON.parse(attrs)                                                                                         ;
  return a.modules ? [] : [a.file, ...(a.members ?? []), a.from, a.to].filter((x)              => typeof x === "number");
}

/**
 * The flags of (A, B], classified, each with its blame and the commit it names: a state flag's from its
 * spans (blame as blameOf reads it; a fixed one at the commit that ended it), SOLID L and I from the join at A and B
 * (proxies.ts), an event from the overlay
 * at its commit (a merge's, via the side commit it came from). `reading`: whether a filler reads now.
 */
export function rangeItems(s        , { from, to }           , { reading }                      )              {
  const { history } = s;
  const shown = shownAt(s);
  const files = new Map                             ();
  const pathsAt = (pos        ) => files.get(pos) ?? files.set(pos, filesAt(history, pos)).get(pos) ;
  const items              = lifecycles(spansFor(history, from, to), from, to).map((l) => {
    const base = { fid: l.fid, class: l.class, family: l.family, rule: l.rule, severity: l.severity, event: false, subjects: subjectsOf(l.attrs, pathsAt(l.class === "fixed" ? from : to)), source: "observed"         , confidence: "certain"          };
    const worse = l.worseSince === undefined ? {} : { worseSince: shown(l.worseSince).sha };
    if (l.class === "fixed") return { ...base, blame: "exact", commit: shown(l.at) };
    const b = blameOf(history, l.fid, to, { A: from, reading }) ;
    if (b.blame === "pending") return { ...base, blame: "pending", commit: null, ...worse };
    if (b.blame === "bounded") return { ...base, blame: "bounded", commit: shown(b.atOrBefore.pos), ...worse, progress: b.blame_progress, horizon: b.horizon };
    return { ...base, blame: "exact", commit: shown(b.introduced.pos), ...worse };
  });
  items.push(...proxyItems(s, { from, to }, { reading }, shown));
  for (const f of evidenceOf(s.store, history, s.root, { from, to })) {
    const line = shown(f.pos);
    // Only its subjects' paths: every file at each event's commit would be 100,000 reads a commit on xl (PERF-8).
    const paths = pathsOf(history, f.subjects, f.pos);
    // A file the commit deleted is named as it was before it.
    const path = (l        ) => paths.get(l) ?? pathsOf(history, [l], f.pos - 1).get(l) ;
    items.push({ fid: f.id, class: "introduced", family: f.family, rule: f.rule, severity: 1, blame: "exact", event: true, subjects: f.subjects.map(path), commit: f.sha === line.sha ? line : shown(f.pos, f.sha), source: f.source, confidence: f.confidence });
  }
  return items;
}

/** The state flags held at B of (A, B] that `focus` names: one of its subjects (a file, or a module) is that path. */
export function flagsNamed(history              , { from, to }           , focus        )           {
  const name = focus.replace(/\/$/, "");
  const held = lifecycles(spansFor(history, from, to), from, to).filter((l) => l.class !== "fixed");
  // Only their subjects' paths at B: every file there is 100,000 on xl, and a focused read asks on every call (PERF-8).
  const paths = pathsOf(history, [...new Set(held.flatMap((l) => filesOf(l.attrs)))], to);
  return held.filter((l) => subjectsOf(l.attrs, paths).includes(name)).map((l) => l.fid);
}

/** The first-parent commits in (A, B], each with its mark: the headline's attribution base. */
export function rangeCommits(s        , { from, to }           )                          {
  const shown = shownAt(s);
  return (s.history.prepare("select pos from commits_pos where pos > ? and pos <= ? order by pos").all(from, to)                     ).map((r) => shown(r.pos));
}

/** A path as it sorts: its numbers padded so they compare as numbers (a commit's V2 migration before its V10, as they apply), the rest by code point. */
const sortKey = (path        ) => path.replace(/\d+/g, (d) => d.padStart(20, "0"));

/**
 * The files at A and at B, and the changes in (A, B] to files of a path class (API, Data, Infra), each
 * with its commit: added (a lineage born there), renamed (born from a rename), modified (a new span of a
 * lineage that held before), removed (a lineage that died there); by commit, then by path, numbers as numbers.
 */
export function rangeFiles(s        , { from, to }           )                        {
  const { history } = s;
  const shown = shownAt(s);
  const a = [...filesAt(history, from).values()];
  const b = [...filesAt(history, to).values()];
  const changed                                   = [];
  const rows = history
    .prepare(
      `select p.path, f.lineage, f.from_pos as f, f.to_pos as t, l.born_pos as born, l.died_pos as died, (select 1 from renames r where r.to_lineage = f.lineage and r.pos = f.from_pos) as renamed, (select 1 from renames r where r.from_lineage = f.lineage and r.pos = l.died_pos) as moved
       from file_spans f join paths p on p.id = f.path_id join lineages l on l.id = f.lineage
       where (f.from_pos > ? and f.from_pos <= ?) or (f.to_pos > ? and f.to_pos <= ? and l.died_pos = f.to_pos) order by f.from_pos, p.path`,
    )
    .all(from, to, from, to)                                                                                                                                                     ;
  for (const r of rows) {
    if (!pathClass(r.path)) continue;
    if (r.f > from && r.f <= to) changed.push({ ...shown(r.f), path: r.path, change: r.renamed ? "renamed" : r.born === r.f ? "added" : "modified" });
    // A lineage that ends in a rename moved, it wasn't removed: the rename names it.
    if (r.died !== null && r.t === r.died && r.died > from && r.died <= to && !r.moved) changed.push({ ...shown(r.died), path: r.path, change: "removed" });
  }
  changed.sort((x, y) => x.pos - y.pos || (sortKey(x.path) < sortKey(y.path) ? -1 : 1));
  return { a, b, changed: changed.map(({ pos: _pos, ...c }) => c) };
}

/**
 * An entity row as the summary counts it, or null for a kind it doesn't (an Infra entity whose file isn't at that end
 * among them): an endpoint's source by what read the file
 * that declares it (its scan key: OpenAPI's reader, else a code scanner, so `src/routes/openapi.ts` is code), a column
 * labelled with its table's name (`tables`: each table's Map key → name).
 */
function rangeEntity(e          , paths                     , tables                     )                     {
  const m = historyEntity(e.kind, e.attrs, e.owner === null ? null : (paths.get(e.owner) ?? null));
  if (!m) return null;
  const source = m.kind === "endpoint" ? (String(scanKey(paths.get(e.owner ) )).startsWith("class:openapi") ? "openapi" : "code") : null;
  const table = m.kind === "column" ? tables.get(m.parent) : undefined;
  // An Infra entity (ARCH-41) is told by its file and key, as its focus names it.
  const label = table ? `${table}.${m.label}` : m.root === "ci" ? m.key.slice(3) : m.label;
  return { eid: e.eid, kind: m.kind              , key: m.key, label, source };
}

/** The schema's last change at or before B: the latest commit a table's or column's span opened or ended at (none: null). */
function lastSchemaChange(history              , to        )                {
  const kinds = "kind in ('table', 'column')";
  const r = history.prepare(`select max(p) as p from (select max(from_pos) as p from entity_spans where ${kinds} and from_pos <= ?1 union all select max(to_pos) from entity_spans where ${kinds} and to_pos <= ?1)`).get(to)                        ;
  return r.p;
}

/**
 * The range's endpoints, tables and columns (ARCH-38): those at A and at B, each change in (A, B] with the commit
 * that made it so (`entityChangesIn`) and its label at A when that differs (a rename), the schema's last change
 * at or before B, and the schema replay's notes at B, worded (ARCH-35). Read once the fold has reached B.
 */
export function rangeEntities(s        , { from, to }           )              {
  const { history } = s;
  const shown = shownAt(s);
  const end = (pos        ) => {
    const paths = filesAt(history, pos);
    const rows = entitiesAt(history, pos);
    const tables = new Map(rows.filter((e) => e.kind === "table").map((e) => [`db:${e.attrs.key          }`, e.attrs.name          ]));
    return new Map(rows.flatMap((e) => {
      const r = rangeEntity(e, paths, tables);
      return r ? [[e.eid, r]         ] : [];
    }));
  };
  const [a, b] = [end(from), end(to)];
  const changes                = entityChangesIn(history, from, to).flatMap((c) => {
    const at = (c.class === "removed" ? a : b).get(c.eid);
    if (!at) return [];
    const was = c.class === "changed" ? a.get(c.eid) .label : null;
    return [{ ...at, class: c.class, pos: c.pos, commit: shown(c.pos), was: was !== at.label ? was : null }];
  });
  const last = lastSchemaChange(history, to);
  return { a: [...a.values()], b: [...b.values()], changes, last: last === null ? null : shown(last), notes: schemaNotesAt(history, to) };
}

/**
 * Coverage as of the reports at or before each end (§Time model): the newest coverage report version
 * mapped to a commit at or before it on History's line, its lines hit of lines found; and for (A, B],
 * from the version at or before B, its lines over the source files changed in the range it lists. A
 * figure names its commit and how many commits before the end it was; none reads "not measured".
 */
export function rangeCoverage(s        , { from, to }           , changedSource                   )                           {
  const posOf = s.history.prepare("select pos from commits_pos where sha = ?");
  const versions = reportVersions(s.store, (sha) => (posOf.get(sha)                               )?.pos ?? null);
  const totals = s.store.prepare("select sum(lines_total) as total, sum(lines_hit) as hit from coverage_files where report = ? and (? is null or file in (select value from json_each(?)))");
  const at = (end        , only                          )                  => {
    const v = versions.find((x) => x.pos <= end);
    if (!v) return null;
    const t = totals.get(v.report, only === null ? null : 1, JSON.stringify(only ?? []))                                                ;
    if (!t.total) return null;
    return { value: Math.round((1000 * t.hit ) / t.total) / 10, sha: v.sha, before: end - v.pos };
  };
  return { lines: { a: at(from, null), b: at(to, null) }, changedCode: changedSource.length ? at(to, changedSource) : null };
}

/**
 * The frames the strip plays over (A, B] (§6): per commit, or per bucket of commits beyond
 * `buckets`, the flags held at its end (state), and those opened, closed and the events in it
 * (activity), as columns. Each bucket names its last commit.
 */
export function framesOf(history              , { from, to }           , buckets        ) {
  const n = Math.max(0, to - from);
  const size = Math.max(1, Math.ceil(n / buckets));
  const ends           = [];
  for (let p = from + size; p < to + size; p += size) ends.push(Math.min(p, to));
  const count = (sql        , ...args          ) => (history.prepare(sql).get(...args)                 ).n;
  // The file and the module findings' spans, as the summary reads them (spanTables).
  const tables = spanTables(history);
  const spans = (cond        , ...args          ) => tables.reduce((n, t) => n + (history.prepare(`select count(*) as n from ${t.table} where ${cond}${t.where}`).get(...args, ...t.args)                 ).n, 0);
  const held = (p        ) => spans("from_pos <= ? and (to_pos is null or to_pos > ?)", p, p);
  const between = (col        , lo        , hi        ) => spans(`${col} > ? and ${col} <= ?`, lo, hi);
  const sha = history.prepare("select sha from commits_pos where pos = ?");
  const cols = { pos: []            , sha: []            , held: []            , opened: []            , closed: []            , events: []             };
  let lo = from;
  for (const p of ends) {
    cols.pos.push(p);
    cols.sha.push((sha.get(p)                   ).sha.slice(0, 12));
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
  s        ,
  r                                                                                                                      ,
  { reading, folded }                                       ,
)               {
  const sha = s.history.prepare("select sha from commits_pos where pos = ?");
  const end = (e                                     )           => ({ sha: (sha.get(e.pos)                   ).sha, tag: e.tag });
  const at = { from: r.from.pos, to: r.to.pos };
  const files = rangeFiles(s, at);
  return {
    range: { from: end(r.from), to: end(r.to), rule: r.rule, n: r.n },
    findings: folded ? rangeItems(s, at, { reading }) : [],
    commits: rangeCommits(s, at),
    files,
    coverage: rangeCoverage(s, at, changedSource(s.history, at)),
    entities: folded ? rangeEntities(s, at) : null,
  };
}

/** The source files changed in (A, B]: a span of theirs opened in it. */
function changedSource(history              , { from, to }           )           {
  const rows = history.prepare("select distinct p.path from file_spans f join paths p on p.id = f.path_id where f.from_pos > ? and f.from_pos <= ? order by p.path").all(from, to)                      ;
  return rows.map((r) => r.path).filter(isSource);
}

/** Each commit's author by SHA, from the main store: the HTTP-only authors tool alone reads names (PRIV-8). */
export function authorsOf(store              , shas                   )                                {
  const row = store.prepare("select author from commits where substr(sha, 1, length(?1)) = lower(?1) order by sha limit 1");
  return Object.fromEntries(shas.map((sha) => [sha, (row.get(sha)                                         )?.author ?? null]));
}
