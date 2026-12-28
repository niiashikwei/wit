// The Map in History (ARCH-29, ARCH-26): HEAD's files (wit_codebase's map) and the Map at the playhead
// (wit_evolution_page detail map) as one list the Map draws. The range's files HEAD lacks join it, each in the
// module of the longest HEAD group it is under, so the layout holds a place for every file of the range and nothing
// moves as the playhead does; each file carries its change in (A, playhead] (the map answer's kind, HX_CHANGES: modified, added, renamed with its old path,
// removed, moved to a path, later: not there yet), the flags held at the playhead in place of Now's (filled when
// observed, hollow when likely; new when introduced, reintroduced or worse there; muted ones marked, so their glyph is
// slashed and they leave the fill; families with no glyph left out) and how many of its flags were fixed there. Pure. Names carry an hm prefix: the page bundle shares one scope.
import { esc } from "../format.js";
import { HX_FAMILY_WORDS, HX_LEGEND, hxChangeWords } from "./legend.js";
import { hsMark } from "./summary.js";

/** The classes the "+" pip marks: new, worse or reintroduced in (A, playhead]. */
const HM_NEW = new Set(["introduced", "reintroduced", "worse"]);

/** The group a file HEAD lacks is drawn in: the longest HEAD group it is under; else right under the focus, the focus's own; else its top folder below the focus. */
function hmGroup(path, groups, focus) {
  const g = groups.filter((x) => x && path.startsWith(`${x}/`)).sort((a, b) => b.length - a.length)[0];
  if (g) return g;
  const rest = focus ? path.slice(focus.length + 1) : path;
  return rest.includes("/") ? `${focus ? `${focus}/` : ""}${rest.slice(0, rest.indexOf("/"))}` : focus;
}

/** Each path's flags at the playhead (as the Map draws them; a muted one marked, ARCH-31) and its fixed count, from the map answer. */
function hmFlagsOf(m) {
  const flags = new Map();
  const fixed = new Map();
  for (const f of m.flags) {
    if (!HX_FAMILY_WORDS[f.family]) continue;
    const flag = { family: f.family, observed: f.confidence !== "likely", new: HM_NEW.has(f.class), ...(f.muted ? { muted: true } : {}) };
    for (const p of f.subjects) (flags.get(p) ?? flags.set(p, []).get(p)).push(flag);
  }
  for (const f of m.fixed) for (const p of f.subjects) fixed.set(p, (fixed.get(p) ?? 0) + 1);
  return { flags, fixed };
}

/**
 * The union the Map draws in History: `files` (HEAD's, at the level) then the map answer's files HEAD lacks that are
 * in scope (under `focus`), each with { change, from, to } when it changed, its flags at the playhead and `fixed`,
 * and `touched` when the transport's last step changed it (`touched`: those paths).
 */
export function hmFiles(files, m, { focus, touched = /** @type {string[]} */ ([]) }) {
  const step = new Set(touched);
  const change = new Map(m.changes.map((c) => [c.path, c]));
  const { flags, fixed } = hmFlagsOf(m);
  const groups = [...new Set(files.map((f) => f.group))];
  const have = new Set(files.map((f) => f.path));
  const ghosts = m.extra
    .filter((x) => !have.has(x.path) && (!focus || x.path.startsWith(`${focus}/`)))
    .map((x) => ({ path: x.path, group: hmGroup(x.path, groups, focus), bytes: x.bytes, scanned: false, nloc: null, complexity: null, churn: 0, coverage: null, who: null }));
  return [...files, ...ghosts].map((f) => {
    const c = change.get(f.path);
    const out = { ...f, flags: flags.get(f.path) ?? [] };
    if (fixed.has(f.path)) out.fixed = fixed.get(f.path);
    if (step.has(f.path)) out.touched = true;
    if (c) {
      out.change = c.change;
      if (c.from) out.from = c.from;
      if (c.to) out.to = c.to;
    }
    return out;
  });
}

/**
 * The union graph Dependencies and Matrix draw in History (ARCH-29): `nodes` (HEAD's at the level, { path }), then a
 * ghost node for each place only the range had (a file of the range under no node: the folder below `focus` it is
 * in, or the file itself right under it), and the map answer's union edges (file to file, each there at the playhead
 * or not) between the nodes their files fall in, weighted by how many file imports cross, ghosted when none of them is
 * there at the playhead. An import inside one node or out of the level is left out. Every playhead gives the same
 * nodes and edges in the same order, so the layout and the matrix's rows never move.
 */
export function hmGraph(nodes, m, { focus }) {
  const ids = nodes.map((n) => n.path);
  const out = [...nodes];
  const ghosts = new Set();
  const nodeOf = (p) => {
    if (focus && !p.startsWith(`${focus}/`)) return null;
    // The nodes at a level are siblings: at most one holds a path.
    const id = ids.find((x) => p === x || p.startsWith(`${x}/`));
    if (id) return id;
    const rest = focus ? p.slice(focus.length + 1) : p;
    const ghost = rest.includes("/") ? `${focus ? `${focus}/` : ""}${rest.slice(0, rest.indexOf("/"))}` : p;
    if (!ghosts.has(ghost)) {
      ghosts.add(ghost);
      out.push({ path: ghost, ghost: true, files: null, nloc: null });
    }
    return ghost;
  };
  for (const x of m.extra) nodeOf(x.path);
  const edges = new Map();
  for (const [from, to, there] of m.edges) {
    const a = nodeOf(from), b = nodeOf(to);
    if (!a || !b || a === b) continue;
    const e = edges.get(`${a}\0${b}`) ?? edges.set(`${a}\0${b}`, { from: a, to: b, weight: 0, ghost: true }).get(`${a}\0${b}`);
    e.weight += 1;
    if (there) e.ghost = false;
  }
  return { nodes: out, edges: [...edges.values()] };
}

/** A family's label as the legend names it (a family with no glyph by its own name). */
export const hmLabel = (family) => HX_LEGEND.find((e) => e.channel === "glyph" && e.value === family)?.label ?? family;
const hmSha = (sha) => `<code>${sha.slice(0, 7)}</code>`;
/** The words for the commit a flag names. */
const hmRole = (cls) => (cls === "fixed" || cls === "reintroduced" ? cls : "introduced");

/**
 * When a flag came (§3), in the panel's words: introduced, reintroduced or fixed in a commit (via a merge's side
 * commit), its subject and AI mark with its basis, and worse since its latest rise; bounded blame names the range's
 * start, never a commit it can't know: reading earlier history (k%), at History's first commit, not read yet, or
 * where the search for its commit stopped (a design proxy's joins ran out, the history read), or, for a design proxy at
 * the fold's base, where the history read starts (its blame is bisected over what is read, never read for it);
 * pending says so; a worse flag's latest rise follows whichever it is.
 */
export function hmWhen(f) {
  const worse = f.worseSince ? `; worse since ${hmSha(f.worseSince)}` : "";
  return `${hmCame(f)}${worse}`;
}
/** When a flag came, without its latest rise. */
function hmCame(f) {
  const role = hmRole(f.class);
  if (f.blame === "pending" || !f.commit) return "blame pending, History is still reading earlier commits";
  const c = f.commit;
  if (f.blame === "bounded") {
    if (f.stopped) return `${role} at or before ${hmSha(c.sha)}: the search for its commit stopped there`;
    if (f.progress?.reading) return `${role} at or before ${hmSha(c.sha)} (reading earlier history, ${f.progress.k}%)`;
    if (f.horizon) return `${role} at or before ${hmSha(c.sha)}, the first commit History reads`;
    return f.source === "proxy" ? `${role} at or before ${hmSha(c.sha)}, where the history read starts (a design proxy is looked for only in what is read)` : `${role} at or before ${hmSha(c.sha)}: the earlier history isn't read yet`;
  }
  const via = c.via ? ` (via merge of ${hmSha(c.via)})` : "";
  return `${role} in ${hmSha(c.sha)}${via}${c.subject ? ` “${esc(c.subject)}”` : ""} · ${esc(hsMark(c.attribution))}`;
}


/** The files a flag names, as a sentence's end ("a, b and c"). */
const hmList = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
/** A flag's rule and evidence: its rule id, what it found (a design proxy's sentence, ARCH-30, else the legend's words for its family) and the files it names. */
function hmWhy(f) {
  const about = f.evidence ? `${f.evidence}.` : HX_LEGEND.find((e) => e.channel === "glyph" && e.value === f.family)?.about;
  return `<span class="hm-why meta">Rule <code>${esc(f.rule)}</code>: ${about ? `${esc(about)} ` : ""}Seen in ${esc(hmList(f.subjects))}.</span>`;
}
/** Mute (ARCH-31): an aria-pressed toggle keyed by the flag's fid, so a redraw keeps the same button (and its focus) as Unmute. */
const hmMute = (f) => `<button type="button" class="btn hm-mute" id="hm-mute-${esc(f.fid)}" data-mute="${esc(f.fid)}" aria-pressed="${!!f.muted}">${f.muted ? "Unmute" : "Mute"}</button>`;

/**
 * The panel's selected file in History (ARCH-26): its path, its change in (A, playhead], then each flag held at the
 * playhead on it (muted ones too, said so) and each fixed there: family, class, source and confidence, and hmWhen,
 * then its rule and evidence; with o.mute (a change can be made: canChange), Mute on each state flag held there (an
 * event is one commit's verdict, and History mutes state flags only; not a design proxy's, ARCH-30, which no span holds). Each row is keyed by its fid, and holds only
 * elements, so a redraw that changes its words keeps its button.
 */
export function hmPanel(m, path, o = {}) {
  const c = m.changes.find((x) => x.path === path);
  const on = (f) => f.subjects.includes(path);
  const flags = [...m.flags.filter(on), ...m.fixed.filter(on)];
  // A design proxy's flag (SOLID L and I) is worked out per request, with no span a mute could be kept against.
  const mute = (f) => (o.mute && !f.event && f.class !== "fixed" && f.source !== "proxy" ? hmMute(f) : "");
  const row = (f) => `<li class="hm-flag" id="hm-f-${esc(f.fid)}"><span class="hm-line"><b>${esc(hmLabel(f.family))}</b> · ${f.class}${f.muted ? ", muted" : ""} · ${f.source}, ${f.confidence}: ${hmWhen(f)}</span>${hmWhy(f)}${mute(f)}</li>`;
  const list = flags.length ? `<ul class="hm-flags plain">${flags.map(row).join("")}</ul>` : `<p class="meta">No flags at the playhead.</p>`;
  return `<section class="hm-sel" aria-labelledby="hm-sel-h"><h4 id="hm-sel-h">${esc(path)}</h4>${c ? `<p class="meta">${esc(hxChangeWords(c).join(", "))}</p>` : ""}${list}</section>`;
}

/**
 * The flags on the selected file whose blame stops at the range's start with the history before it not read yet (no
 * filler reading it now, short of History's first commit, not a design proxy, whose fid the filler resolves to nothing): their fids, so opening the file asks History to read it (§3).
 */
export const hmAsks = (m, path) => m.flags.filter((f) => f.subjects.includes(path) && f.blame === "bounded" && !f.horizon && f.source !== "proxy" && !f.progress?.reading).map((f) => f.fid);
