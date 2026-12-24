// Mute in Now (ARCH-31, UX-24; 2.13's slice 12b): the selected file's Now flags in the stage's panel, each named by its
// key as the Code tab's answer gives it (`now`: [rule, paths, name, muted] tuples), with Mute where a change can be made.
// Each row is keyed by the flag's (rule, paths, name) and holds only elements, so the redraw after the write keeps the
// same button (and its keyboard focus) as Unmute. Pure: strings in, an HTML string out, every string escaped. Names
// carry an nm prefix: the page bundle shares one scope.
import { esc } from "../format.js";
import { hmLabel } from "../history/timemap.js";

/** Each Now rule's family on the Map (a layer break's rule id is `layer-break:<the layering rule's id>`). */
const NM_FAMILY = { cyclomatic: "complexity", "file-cycle": "cycles", "module-cycle": "cycles", hub: "coupling", "layer-break": "coupling" };
/** What each Now rule finds, for the panel's line. */
const NM_ABOUT = {
  cyclomatic: "A function over cyclomatic complexity 10",
  "file-cycle": "A ring of files that import each other",
  "module-cycle": "A ring of modules that import each other",
  hub: "A hub: many files import it and it imports many",
  "layer-break": "An import that breaks a layering rule in .claude/wit.json",
};
/** A key's rule without the layering rule's id. */
const nmRule = (rule) => rule.replace(/:.*/, "");
/** A Now flag's family by its rule. */
export const nmFamily = (rule) => NM_FAMILY[nmRule(rule)];

/** The Now flags whose key names `path` (a file, or the modules a module cycle names), in the answer's order. */
export const nmFlags = (now, path) => (now ?? []).filter((f) => f[1].includes(path));

/** A break's import, from → to. */
const nmImport = (paths) => `${paths[0]} → ${paths[1]}`;
/** What a flag names: a function as path#name, a break as its import, anything else the file selected. */
const nmSubject = ([rule, paths, name], path) => (name ? `${paths[0]}#${name}` : nmRule(rule) === "layer-break" ? nmImport(paths) : path);
/** The evidence a flag's line ends with: its function's name, a break's import, or the files (modules) it names. */
const nmSeen = ([rule, paths, name]) => name ?? (nmRule(rule) === "layer-break" ? nmImport(paths) : paths.join(", "));
/** The status line's words for a flag on `path`: its family's label and what it names. */
export const nmWords = (f, path) => `${hmLabel(nmFamily(f[0]))} in ${nmSubject(f, path)}`;

/**
 * A flag's id in the panel, from its key alone (muted or not, the same row): FNV-1a of the key, in base 36.
 * @param {any[]} f a `now` tuple: rule, paths, name, muted
 */
export function nmId(f) {
  let h = 0x811c9dc5;
  for (const ch of JSON.stringify(f.slice(0, 3))) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return h.toString(36);
}

/** Mute (ARCH-31): an aria-pressed toggle in the design's button style, carrying the flag's key for the write. */
function nmMute(f) {
  const key = JSON.stringify({ rule: f[0], paths: f[1], name: f[2] });
  return `<button type="button" class="btn hm-mute" id="nm-mute-${nmId(f)}" data-now-mute="${esc(key)}" aria-pressed="${!!f[3]}">${f[3] ? "Unmute" : "Mute"}</button>`;
}

/**
 * The selected file's Now flags (ARCH-31), or "" when it has none: each its family, rule and whether it is muted, what
 * the rule finds and what it names, and with o.mute (a change can be made: canChange) its Mute.
 */
export function nmPanel(now, path, o = {}) {
  const flags = nmFlags(now, path);
  if (!flags.length) return "";
  const row = (f) =>
    `<li class="hm-flag nm-flag" id="nm-f-${nmId(f)}"><span class="hm-line"><b>${esc(hmLabel(nmFamily(f[0])))}</b> · rule <code>${esc(f[0])}</code>${f[3] ? ", muted" : ""}</span><span class="hm-why meta">${esc(NM_ABOUT[nmRule(f[0])])}: ${esc(nmSeen(f))}.</span>${o.mute ? nmMute(f) : ""}</li>`;
  return `<section class="hm-sel nm-sel" aria-labelledby="nm-sel-h"><h4 id="nm-sel-h">${esc(path)}</h4><ul class="hm-flags plain">${flags.map(row).join("")}</ul></section>`;
}
