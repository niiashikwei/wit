/**
 * The Code analysis section of the Quality view (CODE-6..CODE-9), computed from the store: the code
 * scan (code_files, code_functions; see collect/codescan.ts), git history (commits, commit_files), the
 * latest coverage reports (coverage_files) and the testing pyramid passed in. Reads nothing else.
 * Missing data gives null (never a zero that looks measured) with a reason. Figures from the scanner
 * are approximate (token-based, no parser) and say so.
 *
 * The payload (`wit_quality`'s `code`):
 * {
 *   hotspots: [{ path, churn, relativeChurn, maxCyclomatic, p90Cyclomatic, nloc, coverage: number|null, score }],
 *     // Files in the top tenth of changed source files for relative churn (lines added + deleted in the
 *     // range ÷ the file's nloc; ties at the cut-off included) that have a function over the cyclomatic
 *     // limit; score = relativeChurn × maxCyclomatic, highest first (then path), at most 50. Tests and
 *     // skipped files left out. coverage = the file's line coverage, null when no report measures it.
 *   complexity: { functions, over10Share: number|null, p50, p90, max, worst: [{ path, name, line, cyclomatic,
 *     cognitive, nesting }], approximate: true, limit: 10, reason?: string },
 *     // Over every scanned non-test function; percentiles by nearest rank; worst by cyclomatic, then
 *     // cognitive, then path and line.
 *   patchCoverage: { value: number|null, changedLines, measuredLines, coveredLines: number|null, files,
 *     approximate: true, reason?: string },
 *     // Lines added in the range to source files (tests and generated files left out) = changedLines;
 *     // of those, the ones in files the latest coverage report measures = measuredLines (in `files`
 *     // files); coveredLines = Σ added × the file's line rate (an estimate: reports are per file, not
 *     // per line); value = coveredLines ÷ measuredLines.
 *   pyramid: { tests, unitShare: number|null, shape: "classic"|"inverted"|null, inversion, layers:
 *     [{ layer, tests, share, runtimeShare, coverageShare }], confidence: { tests, explicit, assumed }|null,
 *     reason?: string },
 *     // From pyramid.ts's pyramidNode: described, never graded ("inverted": more end-to-end than unit).
 *   notes: string[],          // plain sentences: what is approximate, what is missing and why
 *   scannedAt: number|null,   // when the last scan run started (ms), null before the first
 *   filesScanned, filesSkipped, pending,  // files with figures; skipped with a reason; still to scan
 *   approximate: true,
 * }
 */
                                                
import { count } from "../core/count.js";
import { getMeta, LINES_KEY } from "../core/store.js";
import { changedSources } from "./quality.js";
import { latestCoverage,            } from "./pyramid.js";

export const CYCLOMATIC_LIMIT = 10;
const MAX_HOTSPOTS = 50;

/** What the pyramid summary is built from: pyramidNode's answer (or the same fields). */
                               
                          
                                                                                                                                      
                                                                                 
                     
 

/** The value at fraction `q` of the values, by nearest rank; null when there are none. */
export function percentile(values          , q        )                {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] ;
}

/** The pyramid in a few figures: its layers, how sure the classification is, and its shape, never a grade. */
export function pyramidSummary(p              ) {
  if (!p.node.tests) return { tests: 0, unitShare: null, shape: null, inversion: false, layers: p.layers, confidence: p.confidence, reason: "no tests found" };
  return {
    tests: p.node.tests,
    unitShare: p.layers.find((l) => l.layer === "unit") .share,
    shape: p.inversion ? ("inverted"         ) : ("classic"         ),
    inversion: p.inversion,
    layers: p.layers,
    confidence: p.confidence,
  };
}

const NO_PYRAMID = { tests: 0, unitShare: null, shape: null, inversion: false, layers: [], confidence: null, reason: "no tests found" };

                                                                                                               
                                                                 
                                                               
                                            
                                                  

// ---------------------------------------------------------------- queries

/** The last scan run's marker; null before the first. */
export const scanMeta = (db              ) => JSON.parse(getMeta(db, "code.scan") ?? "null")               ;

/** Files with figures and files skipped with a reason. */
export const fileCounts = (db              ) =>
  db.prepare("select count(*) - count(skipped) as scanned, count(skipped) as skipped from code_files").get()                                        ;

/** The scanned source files (tests and skipped files left out), by path. */
export function scannedSources(db              )                      {
  const rows = db.prepare("select path, nloc, max_cyclomatic as max from code_files where skipped is null and is_test = 0 and nloc > 0").all()            ;
  return new Map(rows.map((f) => [f.path, f]));
}

/** The scanned source files' functions. */
export function scannedFunctions(db              )       {
  return db
    .prepare(
      `select f.path, f.name, f.start_line as line, f.cyclomatic, f.cognitive, f.nesting from code_functions f
         join code_files c on c.path = f.path where c.skipped is null and c.is_test = 0`,
    )
    .all()        ;
}

/** Lines added and deleted per file per commit in the range, merges and generated files left out. */
export function changesIn(db              , from        , now        , generated                           )           {
  const rows = db
    .prepare("select f.path, f.added, f.deleted from commit_files f join commits c on c.sha = f.sha where c.at >= ? and c.at <= ? and c.is_merge = 0")
    .all(from, now)            ;
  return rows.filter((r) => !generated(r.path));
}

// ---------------------------------------------------------------- sections

/** Files changing often (top tenth for relative churn) with a function over the limit; see the header. */
export function hotspotsOf(sources                     , fns      , rows          , cov          , notes          ) {
  const cycByPath = new Map                  ();
  for (const f of fns) (cycByPath.get(f.path) ?? cycByPath.set(f.path, []).get(f.path) ).push(f.cyclomatic);
  const rate = (path        ) => {
    const c = cov.files.get(path);
    return c && c.lt ? c.lh / c.lt : null;
  };
  const churn = new Map                ();
  for (const r of rows) if (sources.has(r.path)) churn.set(r.path, (churn.get(r.path) ?? 0) + r.added + r.deleted);
  const ranked = [...churn].map(([path, n]) => ({ path, churn: n, relativeChurn: n / sources.get(path) .nloc })).sort((a, b) => b.relativeChurn - a.relativeChurn);
  const cut = ranked[Math.ceil(ranked.length / 10) - 1]?.relativeChurn ?? Infinity;
  const all = ranked
    .filter((h) => h.relativeChurn >= cut && (sources.get(h.path) .max ?? 0) > CYCLOMATIC_LIMIT)
    .map((h) => {
      const s = sources.get(h.path) ;
      return { ...h, maxCyclomatic: s.max , p90Cyclomatic: percentile(cycByPath.get(h.path) , 0.9) , nloc: s.nloc, coverage: rate(h.path), score: h.relativeChurn * s.max  };
    })
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  if (ranked.length && !all.length) notes.push(`No changed file is both in the top tenth for relative churn and over the complexity limit of ${CYCLOMATIC_LIMIT}.`);
  if (all.length > MAX_HOTSPOTS) notes.push(`${count(all.length, "hotspot")}; the ${MAX_HOTSPOTS} with the highest score are listed.`);
  return all.slice(0, MAX_HOTSPOTS);
}

/** Complexity over every scanned non-test function; see the header. */
export function complexityOf(fns      , scanned         , worstN        ) {
  const cyc = fns.map((f) => f.cyclomatic);
  const worst = [...fns]
    .sort((a, b) => b.cyclomatic - a.cyclomatic || b.cognitive - a.cognitive || a.path.localeCompare(b.path) || a.line - b.line)
    .slice(0, worstN)
    .map(({ path, name, line, cyclomatic, cognitive, nesting }) => ({ path, name, line, cyclomatic, cognitive, nesting }));
  return {
    functions: fns.length,
    over10Share: fns.length ? cyc.filter((c) => c > CYCLOMATIC_LIMIT).length / fns.length : null,
    p50: percentile(cyc, 0.5),
    p90: percentile(cyc, 0.9),
    max: percentile(cyc, 1),
    worst,
    approximate: true         ,
    limit: CYCLOMATIC_LIMIT,
    ...(fns.length ? {} : { reason: scanned ? "no functions found in the scanned code" : "the code has not been scanned yet" }),
  };
}

/** Coverage of the lines added in the range, estimated from file-level coverage; see the header. */
export function patchCoverageOf(rows          , cov          , notes          ) {
  const changed = changedSources(rows, cov.files);
  const measured = changed.filter((c) => c.cov?.lt);
  const changedLines = changed.reduce((s, c) => s + c.added, 0);
  const measuredLines = measured.reduce((s, c) => s + c.added, 0);
  const estimate = measured.reduce((s, c) => s + (c.added * c.cov .lh) / c.cov .lt, 0);
  const reason = !changedLines ? "no source lines added in the range" : !cov.files.size ? "no coverage report found" : !measuredLines ? "the coverage report measures none of the changed files" : null;
  if (!reason) notes.push("Patch coverage is estimated from file-level coverage: each changed file's added lines are taken as covered at that file's line rate.");
  return {
    value: reason ? null : estimate / measuredLines,
    changedLines,
    measuredLines,
    coveredLines: reason ? null : Math.round(estimate),
    files: measured.length,
    approximate: true         ,
    ...(reason ? { reason } : {}),
  };
}

/** The pyramid summary, or the empty one when there is no pyramid. */
export const pyramidOf = (p                     ) => (p ? pyramidSummary(p) : NO_PYRAMID);

/** Notes on the scan itself: not run yet, or files still to do. */
export function scanNotes(scan             , notes          ) {
  if (!scan) notes.push("The code has not been scanned yet.");
  else if (scan.pending) notes.push(`${count(scan.pending, "file")} ${scan.pending === 1 ? "is" : "are"} still to scan; the figures fill in on the next refresh.`);
}

/** The Code analysis section: see the header for the payload. */
export function codeAnalysis(
  db              ,
  opts                                                                                                                    ,
) {
  const notes = ["Complexity figures are approximate: a token-based scanner, not a parser. Test files are scanned but left out of hotspots and complexity."];
  const scan = scanMeta(db);
  const counts = fileCounts(db);
  scanNotes(scan, notes);
  if (getMeta(db, LINES_KEY)) notes.push("Line counts weren't read (a partial clone without old file contents): churn, hotspots and patch coverage count every change as 0 lines.");
  const fns = scannedFunctions(db);
  const rows = changesIn(db, opts.from, opts.now, opts.generated ?? (() => false));
  const cov = latestCoverage(db);
  return {
    hotspots: hotspotsOf(scannedSources(db), fns, rows, cov, notes),
    complexity: complexityOf(fns, !!scan, opts.worst ?? 10),
    patchCoverage: patchCoverageOf(rows, cov, notes),
    pyramid: pyramidOf(opts.pyramid),
    notes,
    scannedAt: scan?.at ?? null,
    filesScanned: counts.scanned,
    filesSkipped: counts.skipped,
    pending: scan?.pending ?? 0,
    approximate: true         ,
  };
}
