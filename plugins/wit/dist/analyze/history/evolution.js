/**
 * `wit_evolution`'s answers as they travel (ARCH-32, §6), shaped from a range's summary: the compact
 * one MCP gets (≤ COMPACT_MAX bytes of JSON: the top TOP flags by rank, each with its fid, "+N more"
 * fetched with `offset`, the newest release tags), the page's (≤ PAGE_MAX), the version probe (< 1
 * KB) and the frames (≤ FRAMES_MAX). Every answer carries the same frame: whether it is ready and why
 * not (one of REASONS), its readiness, how much of the range is read, `inputs_version`, whole-horizon
 * progress and `head`; the compact answer also carries the range's entities changed (2.14). One that is
 * not ready has a ready one's shape, with null leaves and empty lists. Pure.
 */
                                                
                                                      
import { toMarkdown } from "./markdown.js";
import { FOLD_SECTIONS, readsEarlier, regressions,                                                } from "./summary.js";

/** The most bytes of JSON in a compact answer's data (MCP's whole result then stays within 8 KB). */
export const COMPACT_MAX = 3600;
/** The most bytes of the page's answer, of the frames', and of the version probe's. */
export const PAGE_MAX = 400 * 1024;
export const FRAMES_MAX = 400 * 1024;
export const VERSION_MAX = 1024;
/** Flags a compact answer lists, and release tags. */
export const TOP = 10;
export const TAGS = 20;
/** Entity changes a compact answer lists. */
export const TOP_ENTITIES = 5;

                                                                                                                      
/** What every History answer carries besides its content. */
                     
                 
                        
                               
                              
                                                                                                                                   
                      
                         
                                             
             
  
/** The range as answered: its ends by SHA and tag, `at`, the rule that chose it, its commits, label and the named state when it isn't what was asked. */
                         
                                                   
                                                 
                    
                      
                   
                       
                        
  
/** Which flags to list: a section or class (`only`), a path or module prefix (`focus`), from `offset`. */
                                                                                 

export const NO_HEAD       = { sha: null, refsHash: null, branch: null, aheadOfMain: null };
export const NO_RANGE            = { from: null, to: null, at: null, rule: null, n: null, label: null, notice: null };

                                            
const bytes = (v         ) => Buffer.byteLength(JSON.stringify(v));


/** Whether a flag is one `pick` asks for (its offset aside): `only` names its section, class or family, `focus` a path or module it is on. */
export function picked(f                                                                                 , p                      )          {
  if (p.only !== null && f.section !== p.only && f.class !== p.only && f.family !== p.only) return false;
  if (p.focus === null) return true;
  // A module's subject is its folder with no trailing slash (flagsNamed strips it the same way).
  const name = p.focus.replace(/\/$/, "");
  return f.subjects.some((s) => s === name || s.startsWith(`${name}/`));
}

/**
 * Whether an entity change is one `pick` asks for: `only` names its section; `focus` is its key, a root (`api:`,
 * `db:`, `ci:`) it is under, or a key it is under (a table's columns: the key and a dot; an Infra file's entities:
 * `ci:<path>` and a #).
 */
export function pickedEntity(e                                  , p                      )          {
  if (p.only !== null && e.section !== p.only) return false;
  const f = p.focus;
  // Under a root, a table's key holds its columns (`.`) and an Infra file's path its entities (`#`, 2.15).
  return f === null || e.key === f || e.key.startsWith(f.endsWith(":") ? f : `${f}${f.startsWith("ci:") ? "#" : "."}`);
}

/** The headline, with the commits HEAD's branch has past B₀ named: they aren't counted. */
function headlineOf(s         , head      )         {
  const k = head.aheadOfMain;
  return k ? `${s.headline.text}. ${k} commit${k === 1 ? "" : "s"} on ${head.branch ?? "HEAD"} ${k === 1 ? "is" : "are"} not counted; see wit_codebase` : s.headline.text;
}

/** The newest release tags (`TAGS`), "+N more" past them. */
export function releaseTags(names                   )                                           {
  const newest = [...names].reverse();
  return { names: newest.slice(0, TAGS), more: newest.length > TAGS ? `+${newest.length - TAGS} more` : null };
}

/**
 * The compact answer: the frame, the range, the headline, each section's counts at A and B (null
 * before the fold reaches B for the sections holding its state flags; every section's events too), coverage, the flags `pick` asks for from its
 * offset (the top TOP, fewer if they don't fit COMPACT_MAX) with "+N more", and the newest release tags.
 */
export function compactOf(frame       , range           , s                , p      , tags                   ) {
  const folded = frame.readiness === "complete";
  const all = s && folded ? s.findings.filter((f) => picked(f, p)) : [];
  const section = (x         ) => {
    const known = folded || !FOLD_SECTIONS.has(x.id);
    return { id: x.id, a: known ? x.a : null, b: known ? x.b : null, muted: known ? x.muted : null, events: folded ? x.events : null };
  };
  const cov = s?.sections.find((x) => x.id === "tests") .coverage;
  const base = {
    ...frame,
    range,
    headline: s && folded ? headlineOf(s, frame.head) : null,
    sections: s ? s.sections.map(section) : [],
    regressions: s && folded ? regressions(s.findings).length : null,
    coverage: { lines: { a: cov?.lines.a.value ?? null, b: cov?.lines.b.value ?? null }, changedCode: cov?.changedCode.value ?? null },
    total: s && folded ? all.length : null,
    offset: p.offset,
    releaseTags: releaseTags(tags),
  };
  const flag = (f             ) => ({ fid: f.fid, class: f.class, story: f.story, mark: f.commit ? f.commit.attribution.label : null, ...(f.muted ? { muted: true } : {}) });
  const ents = s && folded ? s.entities.filter((e) => pickedEntity(e, p)) : [];
  const entity = (e            ) => ({ key: e.key, class: e.class, story: e.story });
  let shown = all.slice(p.offset, p.offset + TOP).map(flag);
  let shownE = ents.slice(0, TOP_ENTITIES).map(entity);
  const answer = () => {
    const more = all.length - p.offset - shown.length;
    const moreE = ents.length - shownE.length;
    const bounded = shown.some((f) => readsEarlier(all.find((x) => x.fid === f.fid) ));
    return {
      ...base,
      findings: shown,
      more: more > 0 ? `+${more} more: call again with offset=${p.offset + shown.length}` : null,
      hint: bounded ? "A flag introduced at or before a commit was there before the range: call again with flag=<its fid> to read earlier history" : null,
      entities: shownE,
      entityTotal: s && folded ? ents.length : null,
      entitiesMore: moreE > 0 ? `+${moreE} more: narrow with focus=api:, db:<table> or ci:<file>` : null,
    };
  };
  // Over the budget, the longer list gives way (flags counted against twice the entities').
  while ((shown.length || shownE.length) && bytes(answer()) > COMPACT_MAX) {
    if (shown.length >= 2 * shownE.length) shown = shown.slice(0, -1);
    else shownE = shownE.slice(0, -1);
  }
  return answer();
}

/** Copy as Markdown's text (SNAP-6): the summary as Markdown, below complete with how much of the range is read (ARCH-38); null with no summary. */
export function markdownOf(frame       , s                )                {
  return s ? toMarkdown(s, undefined, { reading: frame.readiness === "complete" ? null : frame.read }) : null;
}

/** The page's answer: the frame, the range, the whole summary and every release tag, its flags, then its entities, cut from the end (each counted) to fit PAGE_MAX. */
export function pageOf(frame       , range           , s                , tags                   ) {
  const answer = { ...frame, range, headline: s && frame.readiness === "complete" ? headlineOf(s, frame.head) : null, summary: s, releaseTags: [...tags].reverse() };
  if (!s || bytes(answer) <= PAGE_MAX) return { ...answer, cut: 0, entitiesCut: 0 };
  const findings = [...s.findings];
  const entities = [...s.entities];
  const of = () => {
    const [kf, ke] = [new Set(findings), new Set(entities)];
    return { ...s, findings, entities, sections: s.sections.map((x) => ({ ...x, items: x.items.filter((f) => kf.has(f)), ...(x.entities ? { entities: x.entities.filter((e) => ke.has(e)) } : {}) })) };
  };
  // A flag (an entity) is listed in its section and in the ranked list: a cut takes it from both. Flags go first.
  const cutFrom = (list           ) => {
    const step = Math.max(1, Math.ceil(list.length / 20));
    let cut = 0;
    while (list.length && bytes({ ...answer, summary: of() }) > PAGE_MAX) cut += list.splice(-step, step).length;
    return cut;
  };
  const cut = cutFrom(findings);
  const entitiesCut = cutFrom(entities);
  return { ...answer, summary: of(), cut, entitiesCut };
}

/** The version probe: the frame alone, with how far the fold has reached. */
export function versionOf(frame       , range           , folded               ) {
  return { ...frame, range: { from: range.from?.sha ?? null, to: range.to?.sha ?? null }, folded_pos: folded };
}

