/**
 * Copy as Markdown (SNAP-6): History's summary as Markdown, by one pure toMarkdown, served only to the
 * page (`wit_evolution_page({detail: 'markdown'})`), never over MCP. Every text it takes from the
 * repository (subjects, paths, tags) goes through mdText, so viewing it can't render an image, a link or
 * a tag (no network request); prompt text is hidden and the home folder shown as ~, as in a snapshot.
 * No author is ever named (PRIV-8): a commit is its short SHA and its AI mark.
 */
import { tildeHome, withoutPrompts } from "../../core/privacy.js";
                                              

/** The most bytes a Markdown answer holds; past it, a range's further flags are counted, not listed. */
export const MD_MAX = 64 * 1024;
/** Room kept for the lines that count what was left out. */
const RESERVE = 1024;

/** Text as Markdown shows it literally: `\`, `` ` ``, `*`, `_`, `[`, `]`, `<`, `>`, `|` and `!` escaped, on one line. */
export function mdText(s        )         {
  return s.replace(/[\\`*_[\]<>|!]/g, (c) => `\\${c}`).replace(/\r\n|\r|\n/g, " ");
}

                                                   
const short = (sha        ) => sha.slice(0, 7);
const pct = (v               ) => (v === null ? "" : ` (${v}%)`);
const tail = (subject               ) => (subject ? `: ${mdText(subject)}` : "");

/** What an export adds to toMarkdown (SNAP-5, SNAP-6): bounded blame as an export's, History's reading state, and authors and prompt excerpts by 12-character SHA when asked for. */
                                                                                                                                                                

/** Words for a flag found at the start of a range whose earlier history an export didn't read (SNAP-5). */
export const NOT_READ = "earlier history wasn't read for this export";

/**
 * Each bounded flag's story, wherever it sits in `v`, as an export reads it: "at or before <A>" (A's
 * tag, or its short SHA) and that earlier history wasn't read, with no reading progress.
 */
export function exportedBlame   (v   , A        )    {
  const walk = (x         )          => {
    if (Array.isArray(x)) return x.map(walk);
    if (!x || typeof x !== "object") return x;
    const o = Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y)]))                           ;
    if (o.blame === "bounded" && typeof o.story === "string") o.story = o.story.replace(/ at or before [0-9a-f]{7,40}/, ` at or before ${A} (${NOT_READ})`);
    return o;
  };
  return walk(v)     ;
}

/**
 * A range's summary as Markdown: its label, the headline, then each section with its count, its flags' or entities' stories, its files, Data's last
 * schema change and, for Tests, coverage. `ex.reading`, below complete, is the share of the range read: every section
 * says "reading… k%" for its change, never "No change", as the page does, and an export says it first.
 */
export function toMarkdown(summary         , home         , ex                 = {})         {
  const reading = ex.reading ?? null;
  const from = summary.range.from;
  const told = ex.exported ? exportedBlame(summary, from.tag ?? short(from.sha)) : summary;
  // The headline is Wit's own sentence (its key is "text", as a prompt's is): taken before prompts are hidden.
  const s = withoutPrompts(told)           ;
  // An export's author (`by <name>`, only from --with-authors) and prompt excerpt (only from --with-prompts), by 12-character SHA.
  const by = (sha        ) => (ex.authors?.[sha.slice(0, 12)] ? `, by ${mdText(ex.authors[sha.slice(0, 12)] )}` : "");
  const asked = (sha        ) => (ex.excerpts?.[sha.slice(0, 12)] ? `; prompt “${mdText(ex.excerpts[sha.slice(0, 12)] )}”` : "");
  const lines = [...(reading === null || !ex.exported ? [] : [`History was still being read: ${reading}%`, ""]), `# ${mdText(s.range.label)}`, "", mdText(summary.headline.text)];
  let bytes = Buffer.byteLength(lines.join("\n"));
  const add = (line        ) => {
    if (bytes + Buffer.byteLength(line) + 1 > MD_MAX - RESERVE) return false;
    lines.push(line);
    bytes += Buffer.byteLength(line) + 1;
    return true;
  };
  for (const sec of s.sections) {
    add("");
    add(`## ${sec.title}: ${reading !== null ? `reading… ${reading}%` : sec.change}`);
    let left = 0;
    for (const f of sec.items) {
      const c = f.commit;
      if (!add(`- ${mdText(f.story)}${c ? ` (${short(c.sha)}, ${mdText(c.attribution.label)}${by(c.sha)})${tail(c.subject)}${asked(c.sha)}` : ""}`)) left++;
    }
    for (const e of sec.entities ?? []) if (!add(`- ${mdText(e.story)} (${short(e.commit.sha)}, ${mdText(e.commit.attribution.label)}${by(e.commit.sha)})${tail(e.commit.subject)}${asked(e.commit.sha)}`)) left++;
    for (const f of sec.files ?? []) if (!add(`- ${f.change} ${mdText(f.path)} in ${short(f.sha)} (${mdText(f.attribution.label)}${by(f.sha)})${tail(f.subject)}${asked(f.sha)}`)) left++;
    if (sec.last) add(`Schema last changed in ${short(sec.last.sha)} (${mdText(sec.last.attribution.label)}${by(sec.last.sha)})${tail(sec.last.subject)}${asked(sec.last.sha)}`);
    if (sec.coverage) {
      const { lines: l, changedCode: cc } = sec.coverage;
      add(`Coverage: lines ${l.a.label}${pct(l.a.value)} → ${l.b.label}${pct(l.b.value)}; changed code ${cc.label}${pct(cc.value)}`);
    }
    if (left) lines.push(`- +${left} more ${sec.entities ? "entities and files" : "flags"}: open the range in Wit`);
  }
  return tildeHome(lines.join("\n") + "\n", home);
}
