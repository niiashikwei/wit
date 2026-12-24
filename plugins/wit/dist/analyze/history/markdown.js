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

/** A range's summary as Markdown: its label, the headline, then each section with its count, its flags' stories (or files) and, for Tests, coverage. */
export function toMarkdown(summary         , home         )         {
  // The headline is Wit's own sentence (its key is "text", as a prompt's is): taken before prompts are hidden.
  const s = withoutPrompts(summary)           ;
  const lines = [`# ${mdText(s.range.label)}`, "", mdText(summary.headline.text)];
  let bytes = Buffer.byteLength(lines.join("\n"));
  const add = (line        ) => {
    if (bytes + Buffer.byteLength(line) + 1 > MD_MAX - RESERVE) return false;
    lines.push(line);
    bytes += Buffer.byteLength(line) + 1;
    return true;
  };
  for (const sec of s.sections) {
    add("");
    add(`## ${sec.title}${sec.byFile ? " (by file)" : ""}: ${sec.change}`);
    let left = 0;
    for (const f of sec.items) {
      const c = f.commit;
      if (!add(`- ${mdText(f.story)}${c ? ` (${short(c.sha)}, ${mdText(c.attribution.label)})${tail(c.subject)}` : ""}`)) left++;
    }
    for (const f of sec.files ?? []) if (!add(`- ${f.change} ${mdText(f.path)} in ${short(f.sha)} (${mdText(f.attribution.label)})${tail(f.subject)}`)) left++;
    if (sec.coverage) {
      const { lines: l, changedCode: cc } = sec.coverage;
      add(`Coverage: lines ${l.a.label}${pct(l.a.value)} → ${l.b.label}${pct(l.b.value)}; changed code ${cc.label}${pct(cc.value)}`);
    }
    if (left) lines.push(`- +${left} more ${sec.byFile ? "files" : "flags"}: open the range in Wit`);
  }
  return tildeHome(lines.join("\n") + "\n", home);
}
