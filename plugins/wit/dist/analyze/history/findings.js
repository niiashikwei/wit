/**
 * History's state findings (ARCH-26, §3): what the fold keeps as `finding_spans` (file level:
 * complexity over the limit, file cycles, hubs) and `module_finding_spans` (module cycles and rule
 * breaks), each under its fid by the fid table:
 *
 * - a per-symbol rule (complexity): a hash of the rule and the symbol's lineage;
 * - a file rule (a hub): a hash of the rule and the file's lineage;
 * - a rule break: a hash of the layering rule's id and both files' lineages;
 * - a file or module cycle: inherited across commits (scc.ts), else a fresh opaque id.
 *
 * Severity is a per-rule ordinal bucket of the ratio to the limit (1 from 1×, 2 from 1.5×, 3 from 2×).
 * A finding's attrs are its subjects (lineages, or a module cycle's modules); a change in severity or
 * attrs closes its span and opens another under the same fid.
 *
 * `findingsOf` is the one engine over either identity (§4): given a tree's facts, keyed by path (Now,
 * `workingTreeFacts`) or by file lineage (History at a commit, `commitFacts`), it gives every state
 * finding there from scratch, uncapped, by the same rules the fold keeps incrementally. Pure.
 */
import { createHash } from "node:crypto";
import { excludedPath, isTestFile } from "../../core/code.js";
import { globRe,                                } from "../../core/config.js";
import { chooseDepth, collapse, cyclesOf,             HUB_FAN, hubsOf, isHub, moduleOf, ruleIds, sourceRoot, under } from "../architecture.js";
import { CYCLOMATIC_LIMIT } from "../codeAnalysis.js";
import { languageOf } from "../code/scan.js";

/** A finding as a span row holds it. */
                                                                                        
                                              

/** Each kind of state finding: its family and rule. */
export const RULES = {
  cyclomatic: { family: "complexity", rule: "cyclomatic" },
  hub: { family: "coupling", rule: "hub" },
  fileCycle: { family: "cycles", rule: "file-cycle" },
  moduleCycle: { family: "cycles", rule: "module-cycle" },
  layerBreak: { family: "coupling", rule: "layer-break" },
}         ;

/** The ordinal bucket of `value`'s ratio to `limit`: 1 below 1.5×, 2 below 2×, else 3. */
export function severity(value        , limit        )         {
  return value >= 2 * limit ? 3 : value >= 1.5 * limit ? 2 : 1;
}

/** An opaque fid from its parts: 16 hex digits of a SHA-256 of them, kept apart. */
export function hashFid(...parts                     )         {
  return createHash("sha256").update(parts.map(String).join("\0")).digest("hex").slice(0, 16);
}

/** History's code: a path in an analysed language that isn't excluded (vendored, built, generated, lockfile or minified). */
export const isCode = (path        ) => languageOf(path) !== null && !excludedPath(path);
/** A source file is code that isn't a test. */
const isSource = (path        ) => isCode(path) && !isTestFile(path);

/** A complexity finding's fid: a hash of the rule and its symbol lineage. */
export const complexityFid = (symbol        ) => hashFid(RULES.cyclomatic.rule, symbol);
/** A complexity finding's attrs moved to another symbol lineage (a seam adopting the fold's). */
export const resymbol = (attrs        , symbol        ) => JSON.stringify({ ...JSON.parse(attrs), symbol });

/** A file's functions over the cyclomatic limit, each on its symbol lineage (`lineages`, by the function's index); none in a test file. */
export function complexityAt(file        , path        , scan                                                , lineages          )          {
  if (!scan || !isSource(path)) return [];
  return scan.functions.flatMap((f, i) =>
    f.cyclomatic > CYCLOMATIC_LIMIT
      ? [{ fid: complexityFid(lineages[i] ), ...RULES.cyclomatic, severity: severity(f.cyclomatic, CYCLOMATIC_LIMIT), attrs: JSON.stringify({ file, symbol: lineages[i] }) }]
      : [],
  );
}

/** A hub's severity by its smaller fan, or null when it isn't one. */
export function hubAt(fanIn        , fanOut        )                {
  return isHub(fanIn, fanOut) ? severity(Math.min(fanIn, fanOut), HUB_FAN) : null;
}

/** Whether a path takes part in the hub and complexity rules (a source file). */
export { isSource };

/** A matcher of the layering rules: the ids of the rules an import from `from` to `to` breaks, in rule order. */
export function ruleMatcher(rules             )                                         {
  const ids = ruleIds(rules);
  const compiled = rules.map((r, i) => ({ id: ids[i] , from: globRe(r.from), to: globRe(r.mustNot) }));
  return (from, to) => compiled.filter((c) => c.from.test(from) && c.to.test(to)).map((c) => c.id);
}

/** The module sweep's key: the source root and depth over HEAD's code paths (`paths`), and a hash of the layering rules with their ids. */
export function moduleKey(paths          , cfg                                 )                                                {
  const code = paths.filter(isCode);
  const root = sourceRoot(code);
  const depth = chooseDepth(code, root, cfg.architecture.depth);
  const rules = cfg.architecture.rules;
  const ids = ruleIds(rules);
  return { root, depth, hash: hashFid(JSON.stringify(rules.map((r, i) => [ids[i], r.from, r.mustNot]))) };
}

/** A tree's facts for `findingsOf`, its files keyed by K (a path in Now, a file lineage in History). */
                           
                                                  
                        
                                                                                                                                                                              
                                                       
                                                                                                                                 
                  
                                                                          
                                       
                     
 
/**
 * A state finding over keys K: complexity `{file, symbol}` (the function's name, `#n` for the nth after the
 * first of that name in its file), a hub `{file}`, a file cycle `{members}`, a module cycle `{modules}`, a
 * rule break `{rule, from, to}`.
 */
                               
                 
               
                   
                                                                                                              
  

/** Each function's symbol in its file: its name, `#n` for the nth after the first of that name. */
export function symbolNames(names          )           {
  const seen = new Map                ();
  return names.map((n) => {
    const k = seen.get(n) ?? 0;
    seen.set(n, k + 1);
    return k ? `${n}#${k}` : n;
  });
}

/** A finding's attrs as a span row holds them: file lineages, a symbol lineage, a module cycle's modules, a break's rule id. */
                                                                                                                                          
                                               
/** A state rule's name, as RULES holds it. */
                                                                  
/** A state rule's family, as RULES holds it. */
                                                                      
/** What reading attrs as the engine's subjects needs: a symbol lineage's name, and file lineages in path order. */
                                                                                                               
/** Each state rule's subjects: how its line reads (files by `path`), and how its attrs read as the engine's subjects. */
const SHAPES                                                                                                                                                   = {
  cyclomatic: { label: (s, path) => `${path(s.file )}#${s.symbol}`, subjects: (a, c) => ({ file: a.file , symbol: c.symbol(a.symbol ) }) },
  hub: { label: (s, path) => path(s.file ), subjects: (a) => ({ file: a.file  }) },
  "file-cycle": { label: (s, path) => s.members .map(path).join(","), subjects: (a, c) => ({ members: c.inPathOrder(a.members ) }) },
  "module-cycle": { label: (s) => s.modules .join(","), subjects: (a) => ({ modules: [...a.modules ].sort() }) },
  "layer-break": { label: (s, path) => `${s.rule} ${path(s.from )} ${path(s.to )}`, subjects: (a) => ({ rule: a.rule , from: a.from , to: a.to  }) },
};
const shapeOf = (rule        ) => {
  const shape = (SHAPES                                             )[rule];
  if (!shape) throw new Error(`no state rule ${rule}`);
  return shape;
};

/** A finding as one sortable line: its rule and its subjects, files by `path`. */
export function labelOf   (f                 , path                  )         {
  return `${f.rule} ${shapeOf(f.rule).label(f.subjects, path)}`;
}
/** A span row's attrs, under its rule, as the engine's subjects. */
export function subjectsOf(rule        , attrs       , c              )                   {
  return shapeOf(rule).subjects(attrs, c);
}
/** Findings in one order, by their lines (`labelOf`, one finding per line). */
export function sortFindings                              (list     , path                  )      {
  const by = new Map(list.map((f) => [labelOf(f, path), f]));
  return [...by.keys()].sort().map((l) => by.get(l) );
}

/**
 * Every state finding in a tree, from scratch and uncapped, in `sortFindings`' order: complexity over the
 * limit in source files, hubs over source code, file cycles (members in path order), module cycles under
 * the facts' key, and layering rule breaks over every import from code.
 */
export function findingsOf   (facts          )                    {
  const path = (k   ) => facts.paths.get(k) ;
  const byPath = new Map([...facts.paths].map(([k, p]) => [p, k]));
  const source = (k   ) => facts.code.has(k) && !isTestFile(path(k));
  const out                    = [];
  for (const [k, fns] of facts.code) {
    if (!source(k)) continue;
    const names = symbolNames(fns.map((f) => f.name));
    fns.forEach((f, i) => {
      if (f.cyclomatic > CYCLOMATIC_LIMIT) out.push({ ...RULES.cyclomatic, severity: severity(f.cyclomatic, CYCLOMATIC_LIMIT), subjects: { file: k, symbol: names[i]  } });
    });
  }
  const g        = new Map();
  for (const [a, b] of facts.edges) if (facts.code.has(a) && facts.code.has(b)) (g.get(path(a)) ?? g.set(path(a), new Map()).get(path(a)) ).set(path(b), 1);
  for (const c of cyclesOf(g)) out.push({ ...RULES.fileCycle, severity: 1, subjects: { members: [...c.members].sort().map((p) => byPath.get(p) ) } });
  for (const h of hubsOf(collapse(g, (p) => (source(byPath.get(p) ) ? p : null)))) out.push({ ...RULES.hub, severity: hubAt(h.fanIn, h.fanOut) , subjects: { file: byPath.get(h.path)  } });
  const { root, depth } = facts.key;
  for (const c of cyclesOf(collapse(g, (p) => (under(p, root) ? moduleOf(p, root, depth) : null)))) out.push({ ...RULES.moduleCycle, severity: 1, subjects: { modules: [...c.members].sort() } });
  const match = ruleMatcher(facts.rules);
  for (const [a, b] of facts.edges) {
    for (const rule of match(path(a), path(b))) out.push({ ...RULES.layerBreak, severity: 1, subjects: { rule, from: a, to: b } });
  }
  return sortFindings(out, path);
}
