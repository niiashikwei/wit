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

const WEEK = 7 * 86_400_000;

                               
                                                           
                    
                             
                                                                         
                                                                              
                   
                 
                                                                                 
                                 
               
              
 

                              
                            
                           
                         
                                 
                           
                                                           
                               
                                  
                              
                             
                   
                 
 

                                                                                                                      

const share = (n        , of        ) => (of ? n / of : null);
const round = (x               , places        ) => (x === null ? null : Math.round(x * 10 ** places) / 10 ** places);
const sum =    (xs             , f                  ) => {
  let t = 0;
  for (const x of xs) t += f(x);
  return t;
};

export function codeMetrics(db              , x              )              {
  const src = new Set(x.sources);
  const fns = (db.prepare("select path, nloc, cyclomatic, cognitive, nesting, halstead from code_functions").all()                      ).filter((f) => src.has(f.path));
  const nloc = new Map((db.prepare("select path, nloc from code_files").all()                                    ).filter((f) => src.has(f.path)).map((f) => [f.path, f.nloc]));
  const prints = (db.prepare("select path, hash, start_line as startLine, end_line as endLine from code_fingerprints").all()                                                                        ).filter((r) => src.has(r.path));
  const over = (pick                      , limit        ) => share(fns.filter((f) => pick(f) > limit).length, fns.length);
  const fnLines = sum(fns, (f) => f.nloc);
  const cov = [...x.coverage].filter(([p]) => src.has(p)).map(([, c]) => c);
  const weeks = (x.now - x.from) / WEEK;
  const unstable = x.instability.filter((v)              => v !== null);
  return {
    complexity: over((f) => f.cyclomatic, COMPLEX),
    cognitive: over((f) => f.cognitive, COGNITIVE),
    nesting: over((f) => f.nesting, NESTING),
    maintainability: round(share(sum(fns, (f) => f.nloc * maintainability(f.halstead, f.cyclomatic, f.nloc)), fnLines), 1),
    duplication: duplicated(prints, nloc),
    size: { nloc: sum(nloc.values(), (n) => n), files: nloc.size, functions: fns.length },
    coverageLines: share(sum(cov, (c) => c.lh), sum(cov, (c) => c.lt)),
    coverageBranches: share(sum(cov, (c) => c.bh ?? 0), sum(cov, (c) => c.bt ?? 0)),
    churnPerWeek: weeks > 0 ? round(sum([...x.churn].filter(([p]) => src.has(p)), ([, n]) => n) / weeks, 1) : null,
    instability: round(share(sum(unstable, (v) => v), unstable.length), 2),
    hotspots: x.hotspots,
    cycles: x.cycles,
  };
}
