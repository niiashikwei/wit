/**
 * History's summary (ARCH-27, PRIV-8), as pure functions over a range's classified findings, its
 * commits, its files and its coverage: one ranking on the server (`rankFindings`), which orders the top
 * story, each section's items, MCP's top N, Markdown and chapters alike; the three-part headline; the
 * range's label; and six fixed sections, Architecture, Design, Tests, API, Data and Infra, each with its
 * A → B count or "No change". API, Data and Infra are entities (entity-summary.ts: endpoints, tables and
 * columns from 2.14; CI jobs, Docker stages, compose services and Terraform resources from 2.15), each with its files
 * changed beside them (Infra's Helm and Kustomize files only listed). The page only
 * renders what this gives, never re-ranking.
 *
 * No author name is ever in it: a commit is "AI (<product>)" or "no AI mark", with its basis (a trailer,
 * a linked session with its confidence, or via merge), and a subject is masked and cut to 72 characters.
 */
import { redact } from "../../collect/parse.js";
import { productLabel } from "../../collect/products/port.js";
import { countLabel } from "../../core/mutes.js";
import { CYCLOMATIC_LIMIT } from "../codeAnalysis.js";
import { pathClass } from "./path-class.js";
import { entityCount,                                    entityItems,                    } from "./entity-summary.js";
                                                        
import { RULES } from "./findings.js";
import { rangeLabel,           } from "./range.js";

                                                                                           
/** Exact: introduced in that commit; bounded: at or before it (history below wasn't read); pending: not folded yet. */
                                                        

/** Who made a commit, never by name: an AI product's mark with its basis, a merge with some side commits marked, or none. */
                         
                                                   
                                                                              
                                                                                                      
                                                       

/** A commit as History shows it: the line commit, the side commit a merge brought a flag in from (`via`), its subject and mark. */
                                                                                                    

/** A flag in (A, B], classified: its class, family, rule and severity (at B; at A for a fixed one), blame and the commit it names (introduced in, or fixed in). */
                         
              
                        
                 
               
                   
                   
                                                                                                                         
                 
                                                                     
                     
                       
                                    
                      
                                                                      
               
                                                                                                                                                                  
                  
                          
                                                                                                                                                                              
                                             
                    
                                                                                                                                                  
                    
                                                                                                  
                    
  
                                             

                                                           
/** A coverage figure and the report it is from: its commit, and how many commits before the end it was. */
                                                                      
                                                                                                        

                            
                                                                                                                                            
                                                                        
                        
                                                                                                 
                                       
                                                                                  
                                                             
                                                                                                
                                                                                                         
                                
  

// ---------------------------------------------------------------- the ranking

const GROUP                                 = { introduced: 0, reintroduced: 0, worse: 0, carried: 1, fixed: 2 };
/** Every lifecycle class, in the ranking's order. */
export const CLASSES = Object.keys(GROUP)                    ;
const weight = (family        ) => familyOf(family).weight;
const BLAME                            = { exact: 0, bounded: 1, pending: 2 };
const keyOf = (f           ) => [GROUP[f.class], weight(f.family), -f.severity, BLAME[f.blame]];

/**
 * The one order (§Summary): introduced, reintroduced and worse; then carried; then fixed; then family
 * weight (cycles and layer breaks first); then severity, higher first; then exact blame before bounded
 * (and pending last); findings equal on all of these by fid (unique), so the order never changes between calls.
 * Each finding gets its rank, from 1.
 */
export function rankFindings                     (answer                            )              {
  return [...answer.findings]
    .sort((x, y) => {
      const [kx, ky] = [keyOf(x), keyOf(y)];
      const d = kx.findIndex((v, i) => v !== ky[i]);
      return d >= 0 ? kx[d]  - ky[d]  : x.fid < y.fid ? -1 : 1;
    })
    .map((f, i) => ({ ...f, rank: i + 1 }));
}

const isNew = (f           ) => GROUP[f.class] === 0;
/** `only=new`: the regressions (introduced, reintroduced, worse) across every section, in rank order. */
export const regressions =                      (ranked                      )              => ranked.filter(isNew);

// ---------------------------------------------------------------- privacy

/** A subject as History shows it: masked (PRIV-4) and cut to 72 characters. */
export const subjectOf = (subject               )                => redact(subject, 72);

const ai = (products                   ) => `AI (${[...new Set(products)].map(productLabel).join(", ")})`;

/**
 * A commit's mark, strongest basis first: its own trailer's products; else the session task_commits
 * links to it, with that link's confidence; else, for a merge, its side commits' (all marked, or mixed:
 * "in k of n side commits"); else "no AI mark", which is not proof a person wrote it.
 */
export function attributionOf(c                                                                                                                                                    )              {
  if (c.products.length) return { mark: "ai", label: ai(c.products), basis: "trailer" };
  if (c.session) return { mark: "ai", label: ai(c.session.products), basis: "linked session", confidence: c.session.confidence };
  const marked = (c.sides ?? []).filter((s) => s.length);
  if (!marked.length) return { mark: "none", label: "no AI mark", basis: null };
  const of = c.sides .length;
  const sides = { marked: marked.length, of };
  if (marked.length === of) return { mark: "ai", label: ai(marked.flat()), basis: "via merge", sides };
  return { mark: "mixed", label: `${ai(marked.flat())} in ${marked.length} of ${of} side commits`, basis: "via merge", sides };
}

// ---------------------------------------------------------------- the headline

const short = (sha        ) => sha.slice(0, 7);
const nameOf = (e          ) => e.tag ?? short(e.sha);
const plural = (n        , one        , many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** A list in words: "a", "a and b", "a, b and c". */
const list = (xs                   ) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** Each rule's words for its subjects; a rule with none is named by its id. */
const WORDS                                                   = {
  "file-cycle": (s) => (s.length === 2 ? `a cycle between ${s[0]} and ${s[1]}` : `a cycle through ${list(s)}`),
  "module-cycle": (s) => WORDS["file-cycle"] (s),
  "layer-break": (s) => `a layer break from ${s[0]} to ${s[1]}`,
  hub: (s) => `a hub at ${list(s)}`,
  cyclomatic: (s) => `complexity over ${CYCLOMATIC_LIMIT} in ${list(s)}`,
  "no-test": (s) => `code changed with no test in ${list(s)}`,
  "test-after": (s) => `a test that came after its code in ${list(s)}`,
  "no-red": (s) => `no failing test before the code change in ${list(s)}`,
  "large-file": (s) => `new code piled into a large file in ${list(s)}`,
  "tests.assertions-kept": (s) => `assertions removed in ${list(s)}`,
  "tests.not-skipped": (s) => `tests skipped in ${list(s)}`,
};
const wordsOf = (f           ) => {
  if (f.evidence) return `likely: ${f.evidence} in ${list(f.subjects)}`;
  return Object.hasOwn(WORDS, f.rule) ? WORDS[f.rule] (f.subjects) : `${f.rule} in ${list(f.subjects)}`;
};

/**
 * Whether reading earlier history (flag=<fid>) would tell when a flag came: bounded short of History's first commit, and not a
 * design proxy. A proxy's fid names no stored span, so the filler resolves nothing for it (blame.ts); its blame is bisected over
 * the history read (proxies.ts), whether its search stopped (`stopped: "joins"`) or reached the fold's base.
 */
export const readsEarlier = (f           )          => f.blame === "bounded" && !f.horizon && f.source !== "proxy";

/** A flag's story: its words, what happened and where, with its blame. */
export function storyOf(f           )         {
  const what = wordsOf(f);
  if (f.class === "worse" && f.worseSince) return `${what} worse since ${short(f.worseSince)}`;
  const verb = f.class === "worse" || f.class === "carried" ? "introduced" : f.class;
  if (f.blame === "pending" || !f.commit) return `${what} ${verb} (blame pending)`;
  const via = f.commit.via ? ` (via merge of ${short(f.commit.via)})` : "";
  return `${what} ${verb} ${f.blame === "bounded" ? "at or before" : "in"} ${short(f.commit.sha)}${via}`;
}

const rate = (x        ) => String(Number(x.toPrecision(2)));
/** Either side needs this many commits before rates are compared. */
const MIN_BASE = 5;

/**
 * The headline (§Summary), three parts, the same rule for MCP's compact answer:
 * 1. the net direction with the number fixed, flags added (introduced and reintroduced) against fixed;
 * 2. the top story: the first regression by rank, else the first fix (none when neither);
 * 3. attribution as a rate with its base: new flags per AI-marked commit against per other commit,
 *    left out when either side has fewer than 5 commits; merges with only some side commits marked are
 *    counted apart, "k mixed merges not compared".
 */
export function headline(input                                                      )                                                                                  {
  const ranked = rankFindings(input);
  const added = ranked.filter((f) => f.class === "introduced" || f.class === "reintroduced").length;
  const fixed = ranked.filter((f) => f.class === "fixed").length;
  const ends = `${nameOf(input.range.from)} → ${nameOf(input.range.to)}`;
  const d = added - fixed;
  const net = `${ends}: ${
    d > 0 ? `${plural(d, "more flag", "more flags")} than were fixed`
    : d < 0 ? `${plural(-d, "more flag", "more flags")} fixed than added`
    : added ? `as many flags fixed as added (${added})`
    : "no flags added or fixed"
  }`;
  const top = ranked.find(isNew) ?? ranked.find((f) => f.class === "fixed");
  const story = top ? storyOf(top) : null;
  const attribution = rates(input.commits, ranked);
  return { text: [net, story, attribution].filter((x) => x !== null).join("; "), net, story, attribution };
}

/** New flags per AI-marked commit against per other commit, with its base; null when either side is under MIN_BASE. */
function rates(commits                         , findings                      )                {
  const mark = new Map(commits.map((c) => [c.sha, c.attribution.mark]));
  const count = (m                     ) => commits.filter((c) => c.attribution.mark === m).length;
  const [nAi, nOther, mixed] = [count("ai"), count("none"), count("mixed")];
  if (nAi < MIN_BASE || nOther < MIN_BASE) return null;
  const flags = (m                     ) => findings.filter((f) => (f.class === "introduced" || f.class === "reintroduced") && f.commit && mark.get(f.commit.sha) === m).length;
  const apart = mixed ? `; ${plural(mixed, "mixed merge")} not compared` : "";
  return `${rate(flags("ai") / nAi)} flags per AI-marked commit vs ${rate(flags("none") / nOther)} per other commit (${nAi} AI-marked commits and ${nOther} others${apart})`;
}

// ---------------------------------------------------------------- sections

                                                                                       
/**
 * Each flag family History finds today: its section, and its weight in the ranking (cycles and layer
 * breaks, the coupling and layering family, weigh most: 0). Each family's detector adds its row here
 * with its scenario (the catalogue keeps it pending until then), and a family with no row is an error,
 * never dropped.
 */
const FAMILY                                                              = new Map([
  ["cycles", { section: "architecture", weight: 0 }],
  ["coupling", { section: "architecture", weight: 0 }],
  ["complexity", { section: "design", weight: 1 }],
  ["solid", { section: "design", weight: 1 }],
  ["solid-l", { section: "design", weight: 1 }],
  ["solid-i", { section: "design", weight: 1 }],
  ["tdd", { section: "tests", weight: 1 }],
  ["tests", { section: "tests", weight: 1 }],
]);
const familyOf = (family        ) => {
  const f = FAMILY.get(family);
  if (!f) throw new Error(`No section for family ${family}`);
  return f;
};
/** The section a flag family is in. */
export const sectionOf = (family        )            => familyOf(family).section;
/** Every flag family, in the table's order. */
export const FAMILIES                    = [...FAMILY.keys()];
/** The sections of entities: API's endpoints, Data's tables and columns (2.14), Infra's jobs, stages, services and resources (2.15). */
const ENTITY_SECTIONS                         = new Set               (["api", "data", "infra"]);
/** The sections the fold's spans hold (RULES' families, and the entities): their counts at A and B are unknown before the fold reaches B. */
export const FOLD_SECTIONS                         = new Set([...Object.values(RULES).map((r) => sectionOf(r.family)), ...ENTITY_SECTIONS]);
const familiesIn = (id           ) => [...FAMILY].filter(([, f]) => f.section === id).map(([family]) => family);

/** The six sections, in order, with the flag families each holds (API, Data and Infra hold entities). */
export const SECTIONS                                                                            = [
  { id: "architecture", title: "Architecture", families: familiesIn("architecture") },
  { id: "design", title: "Design", families: familiesIn("design") },
  { id: "tests", title: "Tests", families: familiesIn("tests") },
  { id: "api", title: "API" },
  { id: "data", title: "Data" },
  { id: "infra", title: "Infra" },
];

export { pathClass } from "./path-class.js";

                                                        
/** A ranked flag as the summary shows it: in its section, told as one line. */
                                                                                    

                       
                
                
                                                                                                              
            
            
                                                                    
                                  
                                                                                                 
                 
                       
                                                                                                    
                 
                       
                                                                     
                          
                                                                                     
                      
                                                                                                                    
                   
                                                                            
  

const heldAtA = (f           ) => !f.event && (f.class === "carried" || f.class === "worse" || f.class === "fixed");
const heldAtB = (f           ) => !f.event && f.class !== "fixed";
const shown =                                       (c   )    => ({ ...c, subject: subjectOf(c.subject) });

/** A coverage figure at one end, labelled by the report it is from. */
function asOfLabel(m                 , side           )           {
  if (!m) return { value: null, label: `not measured at ${side}` };
  if (!m.before) return { value: m.value, label: `as of the report at ${side} (${short(m.sha)})` };
  return { value: m.value, label: `as of the report at or before ${side}: from ${short(m.sha)}, ${plural(m.before, "commit")} before ${side}` };
}
function windowLabel(m                 )           {
  if (!m) return { value: null, label: "not measured" };
  return { value: m.value, label: m.before ? `(A, B], from ${short(m.sha)}, ${plural(m.before, "commit")} before B` : `(A, B], from the report at B (${short(m.sha)})` };
}

/** A range's label: the default range's by its rule (rangeLabel), one asked for by its ends (a tag, else the short SHA). */
export function labelOf(r                       )         {
  if (r.rule === null) return `${nameOf(r.from)} → ${nameOf(r.to)} (${plural(r.n, "commit")})`;
  return rangeLabel(r.rule, nameOf(r.from), nameOf(r.to), r.n);
}

/** An entity section (API, Data, Infra): its counted kinds at A and B, its entities changed and files, Data's events and the schema's last change. */
function entitySection(id               , title        , input              , entities                       )          {
  const e = input.entities ?? null;
  const files = input.files.changed.filter((c) => pathClass(c.path) === id).map(shown);
  const items = entities.filter((x) => x.section === id);
  const [a, b] = e ? [entityCount(e.a, id), entityCount(e.b, id)] : [0, 0];
  const base = { id, title, a, b, muted: { a: 0, b: 0 }, change: items.length || files.length ? `${a} → ${b}` : "No change", items: [], events: items.filter((x) => x.event).length, files, entities: items };
  return id === "data" ? { ...base, last: e?.last ? shown(e.last) : null, notes: e?.notes ?? [] } : base;
}

/** The summary: the range echoed with its label, the headline, the six sections, every flag ranked with its section and story, and every entity change ranked. */
export function summarize(input              ) {
  const findings                = rankFindings(input).map((f) => ({ ...f, section: sectionOf(f.family), story: storyOf(f), commit: f.commit && shown(f.commit) }));
  const entities = input.entities ? entityItems(input.entities, input.files.changed).map((x) => ({ ...x, commit: shown(x.commit) })) : [];
  const sections            = SECTIONS.map(({ id, title, families }) => {
    if (families) {
      const items = findings.filter((f) => f.section === id);
      const [a, b] = [items.filter(heldAtA).length, items.filter(heldAtB).length];
      const muted = { a: items.filter((f) => f.muted && heldAtA(f)).length, b: items.filter((f) => f.muted && heldAtB(f)).length };
      const events = items.filter((f) => f.event).length;
      const cov = id === "tests" ? { lines: { a: asOfLabel(input.coverage.lines.a, "A"), b: asOfLabel(input.coverage.lines.b, "B") }, changedCode: windowLabel(input.coverage.changedCode) } : undefined;
      const moved = cov !== undefined && cov.lines.a.value !== cov.lines.b.value;
      const changed = items.some((f) => f.class !== "carried") || moved;
      return { id, title, a, b, muted, change: changed ? `${countLabel(a, muted.a)} → ${countLabel(b, muted.b)}` : "No change", items, events, ...(cov ? { coverage: cov } : {}) };
    }
    return entitySection(id                 , title, input, entities);
  });
  return { range: { from: input.range.from, to: input.range.to, rule: input.range.rule, label: labelOf(input.range) }, headline: headline(input), sections, findings, entities };
}
