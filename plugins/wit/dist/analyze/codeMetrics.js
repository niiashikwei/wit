// The Code view's metrics scorecard: the static-analysis values, read from the scan's tables over the
// source files (tests left out), with the figures the caller already has (churn, coverage, hotspots,
// cycles, instability) folded in. Each value is null when there is nothing to measure (ARCH-17).
                                                
import { CYCLOMATIC_LIMIT } from "./codeAnalysis.js";
import { duplicated,                  } from "./code/clones.js";
import { maintainability } from "./code/measure.js";

/** Over these a function counts as complex (cyclomatic, the limit Quality's code analysis uses), hard to follow (cognitive) or deeply nested. */
export const COMPLEX = CYCLOMATIC_LIMIT;
export const COGNITIVE = 15;
export const NESTING = 4;
/** A file whose worst function scores this much or more is risky to change (the CRAP score's usual line). */
export const RISK_LIMIT = 30;
/** How many of the riskiest files and least cohesive classes the page lists. */
const SHOWN = 10;

const WEEK = 7 * 86_400_000;

                               
                                                           
                    
                             
                                                                         
                                                                              
                   
                 
                                                                                 
                                 
                                                                             
                     
               
              
 

                              
                            
                           
                         
                                 
                           
                                                           
                               
                                  
                              
                             
                   
                 
                                                                         
                                                            
                                                                                                 
                                                                                            
                                                                                                           
                                                                           
                                                           
                            
 

                                                                                                      

                                                                                  

                                                                                                                                                  

const share = (n        , of        ) => (of ? n / of : null);
const round = (x               , places        ) => (x === null ? null : Math.round(x * 10 ** places) / 10 ** places);
const median = (xs          ) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]  : (s[m - 1]  + s[m] ) / 2;
};
const sum =    (xs             , f                  ) => {
  let t = 0;
  for (const x of xs) t += f(x);
  return t;
};

                                                                                                                

/** What the scan stored for the source files (and the assertions in the test files), read once. */
                        
               
                            
                                                                               
                      
                      
  

/** Reads the scan's tables, kept to the source files. */
export function scanRows(db              , sources          )           {
  const src = new Set(sources);
  const mine =                             (rows     ) => rows.filter((r) => src.has(r.path));
  return {
    fns: mine(db.prepare("select path, name, start_line as line, nloc, cyclomatic, cognitive, nesting, halstead from code_functions").all()                      ),
    nloc: new Map(mine(db.prepare("select path, nloc from code_files").all()                                    ).map((f) => [f.path, f.nloc])),
    prints: mine(db.prepare("select path, hash, start_line as startLine, end_line as endLine from code_fingerprints").all()                      ),
    classes: mine(db.prepare("select path, name, line, methods, pairs, connected from code_classes where pairs > 0 order by path, line").all()              ),
    testAsserts: (db.prepare("select coalesce(sum(asserts), 0) as n from code_files where is_test = 1").get()                 ).n,
  };
}

export function codeMetrics(db              , x              )              {
  return metricsOf(scanRows(db, x.sources), x);
}

/** Every value from the scan's rows and the caller's figures; pure. */
export function metricsOf({ fns, nloc, prints, classes, testAsserts }          , x              )              {
  const src = new Set(x.sources);
  const over = (pick                      , limit        ) => share(fns.filter((f) => pick(f) > limit).length, fns.length);
  const lines = sum(nloc.values(), (n) => n);
  const cov = [...x.coverage].filter(([p]) => src.has(p)).map(([, c]) => c);
  const weeks = (x.now - x.from) / WEEK;
  const unstable = x.instability.filter((v)              => v !== null);
  const links = median(x.coupling);
  return {
    complexity: over((f) => f.cyclomatic, COMPLEX),
    cognitive: over((f) => f.cognitive, COGNITIVE),
    nesting: over((f) => f.nesting, NESTING),
    maintainability: round(share(sum(fns, (f) => f.nloc * maintainability(f.halstead, f.cyclomatic, f.nloc)), sum(fns, (f) => f.nloc)), 1),
    duplication: duplicated(prints, nloc),
    size: { nloc: lines, files: nloc.size, functions: fns.length },
    coverageLines: share(sum(cov, (c) => c.lh), sum(cov, (c) => c.lt)),
    coverageBranches: share(sum(cov, (c) => c.bh ?? 0), sum(cov, (c) => c.bt ?? 0)),
    churnPerWeek: weeks > 0 ? round(sum([...x.churn].filter(([p]) => src.has(p)), ([, n]) => n) / weeks, 1) : null,
    instability: round(share(sum(unstable, (v) => v), unstable.length), 2),
    hotspots: x.hotspots,
    cycles: x.cycles,
    coupling: { median: links, share: links === null ? null : share(links, x.coupling.length - 1) },
    changeRisk: changeRiskOf(fns, x.coverage),
    cohesion: cohesionSummary(classes),
    testedness: round(share(100 * testAsserts, lines), 1),
  };
}

/** Cohesion over the source classes with method pairs; the least cohesive (not fully connected) first. */
function cohesionSummary(rows            )                          {
  const worst = rows
    .filter((c) => c.connected < c.pairs)
    .map((c) => ({ path: c.path, name: c.name, line: c.line, methods: c.methods, share: c.connected / c.pairs }))
    .sort((a, b) => a.share - b.share);
  return { share: share(sum(rows, (c) => c.connected), sum(rows, (c) => c.pairs)), classes: rows.length, worst: worst.slice(0, SHOWN) };
}

/** A function's change risk (CRAP score): cyclomatic² × (1 − its file's line coverage)³ + cyclomatic. */
const riskOf = (cyclomatic        , c                            ) => round(cyclomatic ** 2 * (1 - (c.lt ? c.lh / c.lt : 1)) ** 3 + cyclomatic, 1) ;

/** The one rule for the complexity and change risk family (ARCH-22, ARCH-23): a function over COMPLEX, or with a change risk of
 *  RISK_LIMIT or more by its file's coverage (`c`; none measures it: no change risk). The Map flags a file by its functions. */
export const flaggedFn = (cyclomatic        , c                                        ) => cyclomatic > COMPLEX || (!!c && riskOf(cyclomatic, c) >= RISK_LIMIT);

/** Each measured file's worst function by change risk (below); files the report doesn't measure are left out. */
export function fileRisks(fns                                                        , coverage                          )                         {
  const worst = new Map                   ();
  for (const f of fns) {
    const c = coverage.get(f.path);
    if (!c) continue;
    const score = riskOf(f.cyclomatic, c);
    if (score > (worst.get(f.path)?.score ?? -1)) worst.set(f.path, { path: f.path, score, fn: f.name, line: f.line });
  }
  return worst;
}

/** The change risk (CRAP score) per function: cyclomatic² × (1 − its file's line coverage)³ + cyclomatic. A file scores its worst function;
 *  files the report doesn't measure are left out rather than counted as uncovered. */
function changeRiskOf(fns         , coverage                          )                            {
  const files = [...fileRisks(fns, coverage).values()].sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  const risky = files.filter((f) => f.score >= RISK_LIMIT).length;
  return { share: share(risky, files.length), risky, measured: files.length, worst: files.slice(0, SHOWN) };
}
