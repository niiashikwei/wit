// The Code tab's Map (ARCH-11, ARCH-22): HEAD's files as an ordered (Hilbert) treemap, each file's area its blob
// bytes, nested in its module's box in path order (history/layout.js), coloured by the page's Colour by with the
// flags drawn as glyphs; the legend from one entry table (history/legend.js), small sizes by history/lod.js, and
// the table twin always under it. The level comes from the focus (ARCH-23): L0 the system and L1 a module draw
// files in their modules, L2 a file and L3 a symbol draw the file's functions and methods. Each is one tree (UX-23):
// a single tab stop whose active item is aria-activedescendant, every node a treeitem named by hxNodeName; above
// it the level's badge and the zoom control, and at a scale above 1 a mini-map. Pure: wit_codebase's answer in,
// an HTML string out; every string escaped, the input never written to. Names carry a cv prefix: the page bundle
// shares one scope.
import { esc, fmtBytes, fmtNum, fmtPct } from "../format.js";
import { PRODUCT_ORDER, productLabel } from "../lens.js";
import { HX_BOX, HX_ENTITY_ROOTS, hxEntityBoxes, hxEntityLayout, hxEntityRoots, hxLayout } from "../history/layout.js";
import { hxCameraOf, hxKeyHint, hxNodeId, hxTouchAction, hxViewBox } from "../history/gestures.js";
import { HX_CHANGES, HX_COLOURS, HX_FAMILIES, HX_GROUPS, HX_KINDS, hxChangeWords, hxFlagWords, hxKeyline, hxMark, hxNodeName, hxOut, hxRoleWords, hxSeverity, hxStrip, hxStripWords, hxStroke, hxTone } from "../history/legend.js";
import { HX_LIMITS, HX_LOD, hxLod, hxStripRoom, hxStripShown, SVG_MAX_NODES } from "../history/lod.js";
import { COLOUR_LABELS } from "./pics.js";
import { scGlyph } from "../scene/svg.js";
import { rendererFor } from "../scene/stage.js";
import { SC_MAP_SCENE, scHold } from "../scene/model.js";
import { SC_FORCED_HATCH, SC_HATCH, SC_WHO_HATCH, scHeight, scXray } from "../scene/canvas.js";
import { tlParts } from "../history/timeline.js";

/** The table twin's rows before "Show all as table"; on a canvas, the tree's fallback list around its active item. */
export const CV_MAP_ROWS = 200;
/** The canvas's backing size: twice the layout's box, so it stays sharp at 2× pixels. */
const CV_CANVAS = { w: 2000, h: 1200 };
/** Each level's place in the zoom (ARCH-23): its number and word. */
const CV_LEVELS = { system: [0, "System"], module: [1, "Module"], file: [2, "File"], function: [3, "Symbol"] };

/**
 * The page-wide patterns: not measured (hatched always) and, under forced colours, each severity's and each Who wrote
 * it class's (No AI mark plain, another product cross-hatched). Each is its class's SC_FORCED_HATCH entry, [angle,
 * spacing, crossed] or null for plain, the hatch the canvas draws.
 */
function cvMapDefs() {
  const pattern = (id, cls, h) => {
    const [angle, gap, crossed] = h ?? [0, 8];
    const turn = h && angle ? ` patternTransform="rotate(${angle})"` : "";
    const lines = h ? `<line class="hx-pln" x1="0" y1="0" x2="0" y2="${gap}"/>${crossed ? `<line class="hx-pln" x1="0" y1="0" x2="${gap}" y2="0"/>` : ""}` : "";
    return `<pattern id="${id}" class="hx-pat ${cls}" width="${gap}" height="${gap}" patternUnits="userSpaceOnUse"${turn}><rect class="hx-pbg" width="${gap}" height="${gap}"/>${lines}</pattern>`;
  };
  const sev = SC_HATCH.map((_, i) => pattern(`hx-p${i}`, `hx-pat${i}`, SC_FORCED_HATCH[`hx-s${i}`])).join("");
  const who = [0, ...SC_WHO_HATCH.map((_, i) => i + 1)].map((i) => pattern(`hx-pw${i}`, "hx-patw", SC_FORCED_HATCH[`hx-w${i}`])).join("");
  // History's rename arrow: its head.
  const arrow = `<marker id="hx-arw" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path class="hx-arwh" d="M0 0L8 4L0 8z"/></marker>`;
  return `<defs>${sev}${who}${pattern("hx-pwx", "hx-patw", SC_FORCED_HATCH["hx-wx"])}${pattern("hx-pn", "hx-patn", SC_FORCED_HATCH["hx-none"])}${arrow}</defs>`;
}

/** A kind's keyline (2.14) in a box (`box`: its x, y, width and height attributes): its class, kind and dash, never the outer stroke or the ring. */
const cvKeyline = (kind, box) => `<rect class="hx-key hx-k-${kind}" data-kind="${kind}" ${box} stroke-dasharray="${HX_KINDS.find((e) => e.id === kind).dash}"/>`;

/** An entity's change at the playhead (MapEntityAt's) as the Kinds legend counts it (ARCH-38): added, changed (a rename too) or removed; not yet added is none of them. */
const CV_KIND_CHANGES = [["added", "added"], ["changed", "modified"], ["removed", "removed"]];
/** A kind's cells by their change in History: "(2 added, 1 removed)", or "" with none changed. */
function cvKindChanges(cells) {
  const words = CV_KIND_CHANGES.map(([word, of]) => [cells.filter((f) => f.change === of).length, word]).filter(([n]) => n).map(([n, word]) => `${fmtNum(n)} ${word}`);
  return words.length ? `<span class="hx-kc meta">(${esc(words.join(", "))})</span>` : "";
}
/**
 * The Kinds legend (2.14): each kind at the level (an entity's, or a type's DDD role, likely apart) with its keyline's
 * sample and how many cells carry it, in the kinds' order, and in History how many of them were added, changed and
 * removed at the playhead (ARCH-38); none when no cell has a kind.
 */
function cvKindsLegend(nodes) {
  const rows = [];
  for (const e of HX_KINDS) {
    for (const likely of [false, true]) {
      const cells = nodes.filter((f) => hxKeyline(f) === e.id && (f.role?.confidence === "likely") === likely);
      const n = cells.length;
      if (!n) continue;
      const word = likely ? hxRoleWords({ confidence: "likely" }, e.label) : e.label;
      rows.push(`<li data-kind="${e.id}"><svg class="hx-sw" width="18" height="12" viewBox="0 0 18 12" aria-hidden="true"><rect class="hx-s0" x="0.5" y="0.5" width="17" height="11" rx="2"/>${cvKeyline(e.id, 'x="3" y="3" width="12" height="6"')}</svg><span>${esc(word)}</span><span class="hx-n">${fmtNum(n)}</span>${cvKindChanges(cells)}</li>`);
    }
  }
  return rows.length ? `<div class="hx-kinds"><h5 class="hx-gh">Kinds</h5><ul class="plain">${rows.join("")}</ul></div>` : "";
}

/** A count in a sentence, in full (2,002). */
const cvCount = (n) => n.toLocaleString("en-US");
/**
 * A label cut to fit `chars`, keeping its end in whole words (a word: letters and digits), so what a cell shows is
 * always words of its name; "" when no whole word fits.
 */
export function cvMapFit(s, chars) {
  if (s.length <= chars) return s;
  const tail = s.slice(-(chars - 1));
  const at = /[^\p{L}\p{N}]/u.test(s[s.length - tail.length - 1]) ? 0 : tail.search(/[^\p{L}\p{N}]/u);
  return at < 0 ? "" : `…${tail.slice(at)}`;
}
/** A path below the focus, as the Map labels it. */
const cvMapRel = (p, focus) => (focus && p.startsWith(`${focus}/`) ? p.slice(focus.length + 1) : p);
/** Whether a legend filter (only=, a family or new) leaves a file or function out; a module is never left out. */
const cvDimmed = (node, only) => node.kind !== "module" && hxOut(node, only);
const cvMid = (r) => `${(r.x + r.w / 2).toFixed(1)} ${(r.y + r.h / 2).toFixed(1)}`;
/** The link a node opens: its own focus, or for a second function of one name its first's, with itself selected. */
const cvHref = (f, o) => (f.link == null || f.link === f.path ? o.href(f.path) : o.href(f.link, { sel: f.path }));
const cvBox = (r, inset) => `x="${(r.x + inset).toFixed(1)}" y="${(r.y + inset).toFixed(1)}" width="${Math.max(0, r.w - 2 * inset).toFixed(1)}" height="${Math.max(0, r.h - 2 * inset).toFixed(1)}"`;

/**
 * The entity roots (ARCH-36) by their key, each with its words (HX_ENTITY_ROOTS): the root's name and what it holds, in
 * a name and its header. A root's node is named "API, root: 2 endpoints".
 */
const CV_MAP_ROOTS = Object.fromEntries(HX_ENTITY_ROOTS.map((r) => [r.key, r]));
/** An entity (wit_codebase's or the Map at the playhead's, MapEntity) as the Map draws it: a cell named by its label and kind, with its change; no figure but its flags (none yet). */
const cvEntityNode = (e) => ({ path: e.key, root: e.root, group: e.parent, label: e.label, kind: e.kind, bytes: 0, scanned: true, nloc: null, complexity: null, churn: 0, coverage: null, who: null, flags: [], measures: ["flags"], ...(e.change ? { change: e.change } : {}) });

/** The tree the layout reads: a file in the focus's own folder (or the root) is a leaf of the root, every other file a leaf of its module, all in path order; after them the entity roots (`nodes`, at the system level), each a module of its entities. */
function cvMapTree(files, focus, nodes = []) {
  const groups = new Map();
  const kids = [];
  for (const f of files) {
    const loose = !f.group || f.group === focus;
    if (loose) kids.push({ key: f.path, weight: f.bytes, file: f });
    else {
      if (!groups.has(f.group)) kids.push(groups.set(f.group, { key: f.group, children: [] }).get(f.group));
      groups.get(f.group).children.push({ key: f.path, weight: f.bytes, file: f });
    }
  }
  kids.sort((a, b) => (a.key < b.key ? -1 : 1));
  const roots = hxEntityRoots(nodes.map((n) => ({ key: n.path, root: n.root, node: n }))).map((r) => ({ key: r.key, children: r.children.map((c) => ({ key: c.key, weight: 1, file: c.entity.node })) }));
  return { key: "", children: [...kids, ...roots] };
}

/** The Map's rectangles: the source tree in its box, then (ARCH-36) the entity roots in their column, every entity cell one area; in that order. */
function cvMapRects(drawn, entities) {
  const pads = { header: 18, pad: 3 };
  const boxes = hxEntityBoxes(entities.length);
  if (!boxes) return hxLayout(drawn, HX_BOX, pads);
  const source = { ...drawn, children: drawn.children.filter((c) => !CV_MAP_ROOTS[c.key]) };
  const rects = [...hxLayout(source, boxes.source, pads), ...hxEntityLayout(entities.map((n) => ({ key: n.path, root: n.root })), boxes.entities, pads)];
  return rects.map((r, i) => ({ ...r, order: i }));
}

/** A node's place in the tree: treeitem, its stable id, out of the tab order, its position in the level, and whether it is the active item. */
function cvItem(key, o) {
  const act = o.tree.active === key;
  return ` role="treeitem" id="${hxNodeId(key)}" tabindex="-1" aria-level="1" aria-posinset="${o.tree.pos.get(key)}" aria-setsize="${o.tree.size}"${act ? ' aria-selected="true"' : ""}`;
}

/** A file's (or a function's) cell: its link, rectangle, label and the glyphs that fit. */
function cvMapCell(f, r, o) {
  const lod = hxLod(r.w, r.h);
  const sev = hxSeverity(f.flags);
  const dim = cvDimmed(f, o.only);
  const sel = o.sel === f.path;
  const stroke = f.change ? ` ${hxStroke(f.change)}` : "";
  // A file the last step touched (ARCH-28): a pulse, or under reduced motion a static corner tick (UX-27).
  const pulse = f.touched && !o.reduced ? " hx-pulse" : "";
  const cls = `cv-node hx-cell ${hxTone(o.colour, f, o.all)}${stroke}${dim ? " hx-dim" : ""}${sel ? " hx-sel" : ""}${o.tree.active === f.path ? " hx-act" : ""}${pulse}`;
  // A label keeps room for three characters at least; the glyphs take the rest, one slot each from the right (History's check for a flag fixed here last).
  const marks = f.fixed ? [...f.flags, { family: "fixed", observed: true }] : f.flags;
  const shown = marks.slice(0, lod.label ? Math.min(lod.glyphs, Math.floor((r.w - HX_LOD.labelMin) / HX_LOD.slot)) : lod.glyphs);
  const glyphs = shown.map((x, i) => scGlyph(x.family, x.observed, +(r.x + r.w - 3 - (i + 1) * HX_LOD.slot).toFixed(1), +(r.y + 3).toFixed(1), HX_LOD.glyph, x.muted)).join("");
  const room = Math.floor((r.w - 10 - shown.length * HX_LOD.slot) / 7);
  const label = lod.label ? `<text class="hx-l" x="${(r.x + 6).toFixed(1)}" y="${(r.y + 16).toFixed(1)}" aria-hidden="true">${esc(cvMapFit(f.label ?? f.path.slice(f.path.lastIndexOf("/") + 1), room))}</text>` : "";
  const ring = sel && lod.ring ? `<rect class="hx-ring" ${cvBox(r, 2.5)} rx="2"/>` : "";
  // A kind (2.14): its 1 px keyline inset 4 from the cell's rectangle, in the kind's dash; its word is in the name.
  const kind = lod.keyline ? hxKeyline(f) : null;
  const keyline = kind ? cvKeyline(kind, cvBox(r, 4.5)) : "";
  // History: the "+" pip in the top-left corner (as big as a ring needs), and a renamed file's arrow from its old place when that is drawn.
  const pip = lod.ring && f.flags.some((x) => x.new) ? `<g class="hx-pip" aria-hidden="true"><rect x="${(r.x + 2).toFixed(1)}" y="${(r.y + 2).toFixed(1)}" width="7" height="7" rx="1.5"/><path d="M${(r.x + 3.5).toFixed(1)} ${(r.y + 5.5).toFixed(1)}h4M${(r.x + 5.5).toFixed(1)} ${(r.y + 3.5).toFixed(1)}v4"/></g>` : "";
  const was = f.change && HX_CHANGES[f.change].arrow && o.rectOf?.get(f.from);
  const arrow = was ? `<path class="hx-ren" d="M${cvMid(was)}L${cvMid(r)}" marker-end="url(#hx-arw)"/>` : "";
  const k = Math.min(8, r.w / 3, r.h / 3);
  const tick = f.touched && o.reduced ? `<path class="hx-tick" d="M${(r.x + r.w - 1).toFixed(1)} ${(r.y + r.h - 1 - k).toFixed(1)}v${k.toFixed(1)}h-${k.toFixed(1)}z" aria-hidden="true"/>` : "";
  return `<a class="${cls}" href="${esc(cvHref(f, o))}" data-focus="${esc(f.path)}"${f.link != null && f.link !== f.path ? ` data-link="${esc(f.link)}"` : ""} data-path="${esc(f.path)}" data-group="${esc(f.group)}" data-flags="${esc(f.flags.map((x) => x.family).join(" "))}" data-sev="${sev}"${f.change ? ` data-change="${f.change}"` : ""}${cvItem(f.path, o)} aria-label="${esc(hxNodeName(f, o.colour, o))}"><rect ${cvBox(r, 0.5)} rx="2"/>${keyline}${ring}${label}${glyphs}${pip}${arrow}${tick}</a>`;
}

/**
 * A module's box: a link to its level, named with its files, how many are flagged (each family's count) and how many
 * are too small to draw; in its header its name, then "+k too small (j flagged)" when k of its files are too small to
 * draw (j of those flagged: the label counts only those, never the module's own), and its family count strip (ARCH-22), the strip's leading segments
 * that fit beside the name's least room, drawn outside the link and hidden from assistive technology, as the name
 * says the same. The link's data-strip keeps every family's count.
 */
function cvMapModule(key, r, files, hidden, o) {
  const small = hidden.length ? ` +${fmtNum(hidden.length)} too small (${fmtNum(hidden.filter((f) => f.flags.length).length)} flagged)` : "";
  const node = cvModNode(key, files);
  const head = node.label ?? cvMapRel(key, o.focus);
  const name = hxNodeName({ ...node, hidden: hidden.length }, o.colour, o);
  const segs = hxStrip(node.flags);
  const shown = r.header ? hxStripShown(hxStripWords(segs), hxStripRoom(r.w)) : "";
  const room = Math.floor((r.w - 8 - (shown ? shown.length * HX_LOD.char + 6 : 0)) / HX_LOD.char);
  const label = r.header ? `<text class="hx-ml" x="${(r.x + 5).toFixed(1)}" y="${(r.y + 13).toFixed(1)}" aria-hidden="true">${esc(cvMapFit(`${head}${small}`, room))}</text>` : "";
  const strip = shown ? `<text class="hx-strip" x="${(r.x + r.w - 5).toFixed(1)}" y="${(r.y + 13).toFixed(1)}" text-anchor="end" aria-hidden="true">${esc(shown)}</text>` : "";
  const data = segs.map((x) => `${x.family}:${x.n}`).join(" ");
  return `<a class="cv-node hx-mod${o.sel === key ? " hx-sel" : ""}${o.tree.active === key ? " hx-act" : ""}" href="${esc(o.href(key))}" data-focus="${esc(key)}" data-strip="${data}"${cvItem(key, o)} aria-label="${esc(name)}"><rect class="hx-mbox" ${cvBox(r, 0.5)} rx="3"/>${label}</a>${strip}`;
}

/** The legend: the Colour by's ramp, the families with their counts (those at 0 folded), the glyphs' fill, what is filtered or selected, and how to read the map. */
function cvMapLegend(files, o) {
  const sw = (cls) => `<svg class="hx-sw" width="18" height="12" viewBox="0 0 18 12" aria-hidden="true"><rect class="${cls}" x="0.5" y="0.5" width="17" height="11" rx="2"/></svg>`;
  const gl = (family, observed, muted = false) => `<svg class="hx-gl" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">${scGlyph(family, observed, 1.5, 1.5, 13, muted)}</svg>`;
  const item = (cls, word) => `<li>${sw(cls)}${esc(word)}</li>`;
  let ramp;
  if (o.colour === "who") {
    const seen = new Set(files.map((f) => f.who).filter(Boolean));
    const known = PRODUCT_ORDER.filter((p) => seen.has(p)).map((p) => item(`hx-w${PRODUCT_ORDER.indexOf(p) + 1}`, productLabel(p)));
    const other = [...seen].some((p) => !PRODUCT_ORDER.includes(p)) ? [item("hx-wx", "Another AI product")] : [];
    ramp = [...known, ...other, item("hx-w0", "No AI mark")].join("");
  } else ramp = HX_COLOURS[o.colour].ramp.map((w, i) => item(`hx-s${i}`, w)).join("");
  if (files.some((f) => hxTone(o.colour, f, files) === "hx-none")) ramp += item("hx-none", hxMark("unmeasured"));
  // A family counts the files it colours: a muted flag (ARCH-31) is counted under Muted instead.
  const painted = (x, family) => x.family === family && !x.muted;
  const counts = Object.fromEntries(HX_FAMILIES.map((e) => [e.value, files.filter((f) => f.flags.some((x) => painted(x, e.value)))]));
  const shown = HX_FAMILIES.filter((e) => counts[e.value].length || o.only === e.value);
  const fam = (e) => {
    const on = o.only === e.value;
    const obs = counts[e.value].some((f) => f.flags.some((x) => painted(x, e.value) && x.observed)) || !counts[e.value].length;
    return `<li class="hx-fam" data-family="${e.value}"><a href="${esc(o.href(o.focus, { only: on ? null : e.value }))}"${on ? ' aria-current="true"' : ""}>${gl(e.value, obs)}<span>${esc(e.label)}</span><span class="sr">${on ? ": showing only these, select to show all" : ": select to show only these"}</span></a><span class="hx-n">${fmtNum(counts[e.value].length)}</span></li>`;
  };
  // The families under their headings (TDD, SOLID, Good design); a heading with no family shown and no note is left out.
  const fams = HX_GROUPS.map((g) => {
    const rows = shown.filter((e) => e.group === g.id).map(fam).join("");
    return rows || g.note ? `<li class="hx-grp" data-group="${g.id}"><h5 class="hx-gh">${esc(g.label)}</h5>${rows ? `<ul class="plain">${rows}</ul>` : ""}${g.note ? `<p class="meta hx-o">${esc(g.note)}</p>` : ""}</li>` : "";
  }).join("");
  const mutedN = files.filter((f) => f.flags.some((x) => x.muted)).length;
  const muted = mutedN ? `<li class="hx-fam" data-family="muted">${gl("solid", true, true)}<span>${esc(hxMark("muted"))}</span><span class="hx-n">${fmtNum(mutedN)}</span></li>` : "";
  const folded = HX_FAMILIES.length - shown.length;
  const fold = folded ? `<p class="hx-fold meta">${folded} more ${folded === 1 ? "kind" : "kinds"}, none here</p>` : "";
  const marks = [`<span>${gl("solid", true)}${esc(hxMark("observed"))}</span>`, `<span>${gl("solid", false)}${esc(hxMark("likely"))}</span>`];
  if (o.only) marks.push(`<span>${sw("hx-s0 hx-dim")}${esc(hxMark("filtered"))}</span>`);
  if (o.sel) marks.push(`<span>${sw("hx-s0 hx-sel")}${esc(hxMark("selected"))}</span>`);
  const about = HX_FAMILIES.map((e) => `<dt>${gl(e.value, e.observed)}${esc(e.label)}</dt><dd>${esc(e.about)}</dd>`).join("");
  const time = o.hist ? " In History, the Map holds every file of the range, so nothing moves as the playhead does, and each file's outline is its change since the range's start: solid when it changed, dashed when it was removed (a faded ghost keeps its place), dotted when it isn't added yet, with an arrow from a renamed file's old place. Its flags are those held at the playhead; a + marks a file with a flag that is new, worse or back since the start, and a check one with a flag fixed." : "";
  const how = `<details class="hx-how"><summary>How to read the map</summary><p>${o.hist ? "Each rectangle is a file in the range, the last commit's sized as there." : "Each rectangle is a file in the last commit;"} its area is the file's size in bytes. Files sit in their folder's box in path order, along a curve that keeps neighbours in the tree near each other on the map, so a file stays where it is as the code grows. Its colour is the Colour by you chose; with Flags, the more and the worse its flags, the stronger. A glyph names each flag, filled when Wit observed it and hollow when it is likely; a small cell shows the first that fit, and its name lists them all. Hatched cells were not measured by the scan (SQL, Dockerfiles and other config files are sized, not read). Select a family to show only its files. In 3D a building's height is its complexity (cyclomatic, its most complex function's), turned in quarter steps; a module is the flat plate under its files.${time}</p><dl class="hx-defs">${about}</dl></details>`;
  const hist = o.hist ? cvChangeLegend(files, o, { sw, gl }) : "";
  return `<section class="hx-legend" aria-labelledby="hx-lg-h"><h4 id="hx-lg-h">Legend · Colour by ${esc(COLOUR_LABELS[o.colour])}</h4><ul class="hx-ramp plain">${ramp}</ul>${hist}<ul class="hx-fams plain">${fams}${muted}</ul>${fold}${cvKindsLegend(files)}<p class="hx-marks meta">${marks.join(" · ")}</p>${how}</section>`;
}

/**
 * History's legend rows (ARCH-29): the outer stroke's states and the rename's arrow, then New in range (a filter, only=new)
 * and Fixed, each with how many files at the level show it, and the corner tick of a file the last step touched (ARCH-28).
 */
function cvChangeLegend(files, o, { sw, gl }) {
  const stroke = (cls, id) => `<li>${sw(`hx-s0 ${cls}`)}${esc(hxMark(id))}</li>`;
  const arrow = `<li><svg class="hx-sw" width="18" height="12" viewBox="0 0 18 12" aria-hidden="true"><path class="hx-ren" d="M2 6H11"/><path class="hx-arwh" d="M10 2.5L16 6L10 9.5z"/></svg>${esc(hxMark("renamed"))}</li>`;
  const on = o.only === "new";
  const pip = `<svg class="hx-sw" width="18" height="12" viewBox="0 0 18 12" aria-hidden="true"><g class="hx-pip"><rect x="5" y="1.5" width="9" height="9" rx="2"/><path d="M7 6h5M9.5 3.5v5"/></g></svg>`;
  const fresh = files.filter((f) => f.flags.some((x) => x.new)).length;
  const neu = `<li class="hx-fam" data-family="new"><a href="${esc(o.href(o.focus, { only: on ? null : "new" }))}"${on ? ' aria-current="true"' : ""}>${pip}<span>${esc(hxMark("new"))}</span><span class="sr">${on ? ": showing only these, select to show all" : ": select to show only these"}</span></a><span class="hx-n">${fmtNum(fresh)}</span></li>`;
  const fixed = `<li class="hx-fam" data-family="fixed">${gl("fixed", true)}<span>${esc(hxMark("fixed"))}</span><span class="hx-n">${fmtNum(files.filter((f) => f.fixed).length)}</span></li>`;
  const tick = `<li><svg class="hx-sw" width="18" height="12" viewBox="0 0 18 12" aria-hidden="true"><rect class="hx-s0" x="0.5" y="0.5" width="17" height="11" rx="2"/><path class="hx-tick" d="M17 3v8h-8z"/></svg>${esc(hxMark("touched"))}</li>`;
  return `<ul class="hx-change plain" aria-label="Change in range">${stroke("hx-chg", "changed")}${stroke("hx-gone", "gone")}${stroke("hx-later", "later")}${arrow}${neu}${fixed}${tick}</ul>`;
}

/** A node's flags in a table cell: hxFlagWords, or none. */
const cvFlagWords = (f) => hxFlagWords(f.flags) || "none";

/** The table twin: the level's files with the Map's figures, each a link to its file; up to CV_MAP_ROWS with Show all as table, or `all` of them (the details). o { focus, href, tableHref, label }. */
export function cvMapTable(files, o, all = false) {
  const rows = (all ? files : files.slice(0, CV_MAP_ROWS)).map((f) => `<tr><th scope="row"><a href="${esc(o.href(f.path))}" data-focus="${esc(f.path)}">${esc(cvMapRel(f.path, o.focus))}</a></th><td class="num">${esc(fmtBytes(f.bytes))}</td><td class="num">${esc(fmtNum(f.nloc))}</td><td class="num">${esc(fmtNum(f.complexity))}</td><td class="num">${esc(fmtNum(f.churn))}</td><td class="num">${esc(fmtPct(f.coverage))}</td><td>${esc(f.who ? productLabel(f.who) : "–")}</td><td>${esc(cvFlagWords(f))}</td></tr>`).join("");
  const more = files.length > CV_MAP_ROWS ? `Showing ${cvCount(CV_MAP_ROWS)} of ${cvCount(files.length)} files. ` : "";
  return `<div class="ltbl hx-tblw"><table class="hx-tbl"><caption>${esc(o.label)}, as a table</caption><thead><tr><th scope="col">File</th><th scope="col" class="num">Size</th><th scope="col" class="num">Lines</th><th scope="col" class="num">Max complexity</th><th scope="col" class="num">Churn</th><th scope="col" class="num">Coverage</th><th scope="col">Last changed by</th><th scope="col">Flags</th></tr></thead><tbody>${rows}</tbody></table></div>${all ? "" : `<p class="meta">${more}<a class="hx-all" href="${esc(o.tableHref)}">Show all as table</a></p>`}`;
}

/**
 * The tree's order and active item: the nodes drawn (rects, in the layout's curve and path order, which puts a
 * group before its children), each with its position; the active item is the selection when it is drawn here, else
 * the first; how many of them are flagged (flagged(key)), for the level's status line.
 */
function cvTreeOf(keys, sel, flagged) {
  const pos = new Map(keys.map((k, i) => [k, i + 1]));
  return { pos, size: keys.length, flagged: keys.filter(flagged).length, active: sel && pos.has(sel) ? sel : keys[0] };
}

/**
 * A level's stage (ARCH-23, UX-23): the level's badge and the zoom control, the tree (one tab stop around the
 * drawing, its active item aria-activedescendant), at a scale above 1 the mini-map, and the keys' hint.
 * `drawing` is the SVG's content, `mini` the mini-map's boxes.
 */
function cvStage(o, drawing, mini) {
  const d3 = o.d3 ?? null;
  const camera = d3 == null ? hxCameraOf(o.zoom) : hxCameraOf(null);
  const v = hxViewBox(camera);
  const n = (x) => +x.toFixed(1);
  const [num, word] = CV_LEVELS[o.level] ?? CV_LEVELS.system;
  const btn = (id, to, label, text) => `<button type="button" id="hx-zoom-${id}" data-zoom="${to}"${label ? ` aria-label="${label}"` : ""}>${text}</button>`;
  const zoom = d3 == null ? `<div class="hx-zoom" role="group" aria-label="Zoom">${btn("out", "out", "Zoom out", "−")}<span class="hx-scale">${Math.round(camera.scale * 100)}%</span>${btn("in", "in", "Zoom in", "+")}${btn("fit", "fit", "", "Fit")}</div>` : "";
  const turn = (dir, label, text) => `<button type="button" data-yaw="${dir}" aria-label="${label}">${text}</button>`;
  const tilt = o.canD3 ? `<div class="hx-tilt" role="group" aria-label="3D"><button type="button" class="hx-3d" data-d3="toggle" aria-pressed="${d3 != null}">3D</button>${d3 != null ? `${turn("left", "Turn left", "⟲")}${turn("right", "Turn right", "⟳")}` : ""}</div>` : "";
  const bar = `<div class="hx-bar"><span class="hx-level" data-level="${num}">L${num} ${word}</span>${zoom}${tilt}</div>`;
  const inner = o.scene
    ? `<canvas class="hx-canvas" id="hx-${o.renderer}" data-renderer="${o.renderer}" width="${CV_CANVAS.w}" height="${CV_CANVAS.h}" aria-hidden="true" data-scene-id="${scHold(SC_MAP_SCENE, { ...o.scene, camera })}"></canvas>${o.over ? `<canvas class="hx-over" width="${CV_CANVAS.w}" height="${CV_CANVAS.h}" aria-hidden="true"></canvas>` : ""}<div class="hx-fb" role="none">${drawing}</div>`
    : `<svg class="cv-svg hx-svg" viewBox="${n(v.x)} ${n(v.y)} ${n(v.w)} ${n(v.h)}" role="none">${cvMapDefs()}${drawing}</svg>`;
  const tree = `<div class="hx-tree" id="hx-tree" role="tree" tabindex="0" style="touch-action:${hxTouchAction(camera)}" aria-label="${esc(o.label)}" aria-describedby="hx-keys" aria-activedescendant="${hxNodeId(o.tree.active)}" data-focus="${esc(o.focus)}"${o.up == null ? "" : ` data-up="${esc(o.up)}"`} data-items="${o.tree.size}" data-flagged="${o.tree.flagged}">${inner}</div>`;
  const map = camera.scale > 1 ? `<svg class="hx-mini" viewBox="0 0 ${HX_BOX.w} ${HX_BOX.h}" aria-hidden="true" focusable="false">${mini.map((r) => `<rect class="hx-mm" ${cvBox(r, 0.5)}/>`).join("")}<rect class="hx-view" x="${n(v.x)}" y="${n(v.y)}" width="${n(v.w)}" height="${n(v.h)}"/></svg>` : "";
  // Time (ARCH-28): the strip above the tree and the panel beside it (a bottom sheet when narrow), when the page has time to show.
  const time = o.time ? tlParts(o.time, o) : { strip: "", panel: "", status: "", data: {}, style: "" };
  // The stage's host (UX-22): the page keeps this element through a redraw and patches it; its data say what it shows.
  const data = [["renderer", o.renderer], ["sel", o.sel], ["camera", `${n(camera.scale)}_${n(camera.x)}_${n(camera.y)}`], ["d3", d3], ["xray", o.xray], ["agg", o.agg], ...Object.entries(time.data)].filter(([, x]) => x != null).map(([k, x]) => ` data-${k}="${esc(x)}"`).join("");
  return `<div id="code-stage" data-keep="code-stage"${time.style ? ` style="${esc(time.style)}"` : ""}${data}>${bar}${time.strip}<div class="hx-stage">${tree}${map}${time.panel}</div>${time.status}<p class="meta hx-hint" id="hx-keys">${esc(hxKeyHint({ d3: !!o.canD3 }))}</p></div>`;
}

/** The canvas's tree: a list of the level's items around the active one (CV_MAP_ROWS at most), each a treeitem with its SVG id. */
function cvFallback(boxes, o) {
  const at = o.tree.pos.get(o.tree.active) - 1;
  const from = Math.max(0, Math.min(at - CV_MAP_ROWS / 2, boxes.length - CV_MAP_ROWS));
  return boxes.slice(from, from + CV_MAP_ROWS).map(({ key, node }) => {
    const file = node.kind !== "module";
    const name = hxNodeName(node, o.colour, o);
    return `<a class="hx-fbi${cvDimmed(node, o.only) ? " hx-dim" : ""}" href="${esc(o.href(key))}" data-focus="${esc(key)}"${file ? ` data-path="${esc(key)}"` : ""}${cvItem(key, o)} aria-label="${esc(name)}"></a>`;
  }).join("");
}

/** A module as the tree names it: its files, how many are flagged and their flags, none too small on a canvas; an entity root (ARCH-36) its name and how many it holds. */
function cvModNode(key, files) {
  const root = CV_MAP_ROOTS[key];
  if (root) return { path: key, kind: "root", label: root.label, holds: `${fmtNum(files.length)} ${files.length === 1 ? root.one : root.many}`, flags: [] };
  return { path: key, kind: "module", files: files.length, flagged: files.filter((f) => f.flags.length).length, flags: files.flatMap((f) => f.flags), hidden: 0 };
}

/** How many of the level's nodes a legend filter keeps, as a status line ("" with none): a live one in Now, quiet in History (UX-26). */
const cvShown = (nodes, o, what) => (o.only ? `<p class="meta hx-shown"${o.live === false ? "" : ' role="status"'}>${cvCount(nodes.filter((f) => !cvDimmed(f, o.only)).length)} of ${cvCount(nodes.length)} ${what} shown</p>` : "");

/**
 * The Map of a level (wit_codebase's map: { files, other, capped }): opts { level, focus, colour, only, sel, zoom,
 * d3 (3D's yaw, or null), href(path, { only }?), tableHref, label, svgMax (SVG_MAX_NODES unless the bench raises
 * it), caps (what the browser can draw: { webgl2, forced }), fig (the key the figure names its drawing by, data-fig,
 * for a step) }. Each module and file is a treeitem named in words. Up to svgMax files it is drawn in SVG; above it,
 * and in 3D, on a canvas (ARCH-24) from a scene of every box, held in the stage's model (the canvas names its key),
 * its tree a fallback list around the active item; in 3D above HX_LIMITS.d3Aggregate files, modules only. In 3D the
 * scene is drawn in WebGL2 where rendererFor says (ARCH-43), on a canvas of its own; History's (hist) stays on the
 * 2.5D canvas, which draws its marks (ARCH-29: change outlines, pips and the step's tick), as the city does not.
 */
export function cvRenderMap(map, opts) {
  const o = { ...opts, colour: COLOUR_LABELS[opts.colour] ? opts.colour : "flags", all: map.files, canD3: true };
  if (!map.files.length) return `<figure class="cv-fig cv-tree hx-map"><p class="meta">No files to draw: the last commit has none Wit sizes here.</p></figure>`;
  const d3 = o.d3 ?? null;
  const { renderer, yaw } = rendererFor({ mode: d3 == null ? "2d" : "3d", boxes: map.files.length, caps: { ...opts.caps, ...(o.hist ? { webgl2: false } : {}), svgMax: opts.svgMax ?? SVG_MAX_NODES }, yaw: Number(d3) });
  o.renderer = renderer;
  const canvas = renderer !== "svg";
  const modulesOnly = d3 != null && map.files.length > HX_LIMITS.d3Aggregate;
  if (modulesOnly) o.agg = "modules";
  // The entity roots (ARCH-36): each endpoint and table, at the system level.
  const entities = (opts.entities ?? []).filter((e) => e.parent === `${e.root}:`).map(cvEntityNode);
  const tree = cvMapTree(map.files, o.focus, entities);
  const drawn = modulesOnly ? { key: "", children: tree.children.map((c) => (c.children ? { key: c.key, weight: c.children.reduce((t, x) => t + x.weight, 0) } : c)) } : tree;
  const rects = cvMapRects(drawn, entities);
  const byGroup = new Map(tree.children.filter((c) => c.children).map((c) => [c.key, c.children.map((x) => x.file)]));
  const fileOf = new Map([...map.files, ...entities].map((f) => [f.path, f]));
  // Modules only: a selected file's module is the active item.
  const selFile = modulesOnly && fileOf.get(o.sel);
  const active = selFile && byGroup.has(selFile.group) ? selFile.group : o.sel;
  // A canvas draws every box; SVG leaves out those too small to see.
  const shown = canvas ? rects : rects.filter((r) => byGroup.has(r.key) || hxLod(r.w, r.h).draw);
  o.tree = cvTreeOf(shown.map((r) => r.key), active, (k) => (byGroup.get(k) ?? [fileOf.get(k)]).some((f) => f.flags.length));
  const loose = canvas ? [] : rects.filter((r) => !byGroup.has(r.key) && !hxLod(r.w, r.h).draw).map((r) => fileOf.get(r.key)).filter((f) => !byGroup.has(f.group));
  const notes = [
    modulesOnly ? `Simplified 3D: showing modules, ${cvCount(map.files.length)} files are more than 3D draws one by one (${cvCount(HX_LIMITS.d3Aggregate)}).` : "",
    loose.length ? `${cvCount(loose.length)} more ${loose.length === 1 ? "file is" : "files are"} too small to draw (${cvCount(loose.filter((f) => f.flags.length).length)} flagged); the table lists them.` : "",
    map.capped ? `The last commit has more files than Wit reads (${cvCount(map.files.length)} read).` : "",
    map.other ? `${cvCount(map.other)} other ${map.other === 1 ? "file" : "files"} (generated, lockfiles, assets and the like) are not on the Map.` : "",
  ].filter(Boolean);
  const modRects = rects.filter((x) => byGroup.has(x.key));
  const stage = CV_STAGES[renderer]({ rects, byGroup, fileOf, modRects, active, yaw }, o);
  const units = entities.length ? cvEntityUnits() : "";
  return `<figure class="cv-fig cv-tree hx-map"${o.fig ? ` data-fig="${esc(o.fig)}"` : ""}>${stage}${cvShown(map.files, o, "files")}<figcaption class="meta">Area: each file's size in bytes, in the last commit.${units}${notes.length ? ` ${esc(notes.join(" "))}` : ""}</figcaption>${cvMapLegend([...map.files, ...entities], o)}${cvMapTable(map.files, o)}${cvEntityTable(entities, o)}</figure>`;
}

/** Words joined as a list: "a", "a and b", "a, b and c". */
const cvAnd = (words) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

/** The caption's sentence on the entity roots (ARCH-36): each root's label and the kind it holds, from the roots' table. */
export function cvEntityUnits(roots = HX_ENTITY_ROOTS) {
  return ` After the code, ${cvAnd(roots.map((r) => r.label))} ${roots.length === 1 ? "holds" : "hold"} each ${cvAnd(roots.map((r) => r.one))}, each the same unit of area.`;
}

/** The level in SVG: module boxes, then the files big enough to see (the rest counted on their module). */
function cvSvgStage({ rects, byGroup, fileOf, modRects }, o) {
  const hidden = new Map();
  const cells = [];
  for (const r of rects) {
    if (byGroup.has(r.key)) continue;
    const f = fileOf.get(r.key);
    if (!hxLod(r.w, r.h).draw) hidden.set(f.group || "", [...(hidden.get(f.group || "") ?? []), f]);
    else cells.push([f, r]);
  }
  // Each drawn file's place, for a renamed file's arrow from its old one.
  o.rectOf = new Map(cells.map(([f, r]) => [f.path, r]));
  const mods = modRects.map((r) => cvMapModule(r.key, r, byGroup.get(r.key), hidden.get(r.key) ?? [], o));
  return cvStage(o, `${mods.join("")}${cells.map(([f, r]) => cvMapCell(f, r, o)).join("")}`, modRects);
}

/** The level on a canvas: a scene of every box in tree order (in 2.5D with heights), and its fallback list; the active item is ringed, in 2.5D with x-ray. */
function cvCanvasStage({ rects, byGroup, fileOf, active, yaw }, o) {
  const d3 = o.d3 != null;
  const n = (x) => +x.toFixed(1);
  const maxOf = (files) => files.reduce((m, f) => (f.complexity == null ? m : Math.max(m ?? 0, f.complexity)), null);
  const boxes = rects.map((r) => {
    const files = byGroup.get(r.key);
    const node = files ? cvModNode(r.key, files) : fileOf.get(r.key);
    const box = { key: r.key, kind: files ? "module" : "file", x: n(r.x), y: n(r.y), w: n(r.w), h: n(r.h), tone: files ? "" : hxTone(o.colour, node, o.all) };
    // A kind (2.14): the keyline the canvas draws.
    const keyline = files ? null : hxKeyline(node);
    if (keyline) box.keyline = keyline;
    if (cvDimmed(node, o.only)) box.dim = true;
    // History (ARCH-29): a file's change, a new flag's pip and the last step's tick; a module drawn alone (modules only) carries its files'.
    if (!files || r.leaf) Object.assign(box, cvMarks(files ?? [node], !!files));
    // A module's family count strip, its segments' words: the canvas draws those that fit its header or roof.
    const strip = files ? hxStripWords(hxStrip(node.flags)) : [];
    if (strip.length) box.strip = strip;
    // 2.5D: a file stands as tall as its complexity; a module is a flat plate, or with modules only as tall as its most complex file.
    if (d3 && (!files || r.leaf)) box.z = scHeight(files ? maxOf(files) : node.complexity);
    return { key: r.key, node, box };
  });
  o.scene = { mode: d3 ? "3d" : "2d", yaw, sel: active ?? null, boxes: boxes.map((b) => b.box) };
  if (d3) o.xray = scXray(o.scene, CV_CANVAS);
  return cvStage(o, cvFallback(boxes, o), rects.filter((x) => byGroup.has(x.key)));
}

/**
 * A canvas box's History marks from its files (one file, or a module's when it stands for them): the outline class of
 * the file's change (a module's "changed" when any of its files changed), a pip when any flag is new in (A, playhead],
 * and the tick when the last step touched any; none in Now.
 */
function cvMarks(files, module) {
  const out = {};
  const changed = files.find((f) => f.change);
  if (changed) out.change = module ? hxStroke("modified") : hxStroke(changed.change);
  if (files.some((f) => f.flags.some((x) => x.new))) out.pip = true;
  if (files.some((f) => f.touched)) out.touched = true;
  return out;
}

/** The status line when 2.5D shows modules and the selected file can't be drawn (ARCH-24): its module is the active item; 3 again shows the file. */
export const cvAggSaid = (module, file) => `Simplified 3D: showing modules. ${module} is active, the module of ${file}; 3 again shows the file.`;

/**
 * Each renderer's stage builder, by the name rendererFor gives: WebGL2 draws the 2.5D canvas's scene (ARCH-43), with a
 * 2D overlay (o.over) for what the GPU leaves to text, the modules' strips. A canvas is named by its renderer (id
 * hx-<renderer>, data-renderer), so a page never reuses one renderer's canvas for another and the shell finds its driver.
 */
export const CV_STAGES = { svg: cvSvgStage, canvas: cvCanvasStage, webgl2: (at, o) => cvCanvasStage(at, { ...o, over: true }) };

/** The symbol level's table twin: each function with its kind, line, complexity and code lines, a link to its level. */
function cvSymbolTable(nodes, o) {
  const rows = nodes.map((f) => `<tr><th scope="row"><a href="${esc(cvHref(f, o))}" data-focus="${esc(f.path)}">${esc(f.label)}</a></th><td>${f.kind}</td><td class="num">${esc(fmtNum(f.line))}</td><td class="num">${esc(fmtNum(f.complexity))}</td><td class="num">${esc(fmtNum(f.cognitive))}</td><td class="num">${esc(fmtNum(f.nloc))}</td><td>${esc(cvFlagWords(f))}</td></tr>`).join("");
  return `<div class="ltbl hx-tblw"><table class="hx-tbl"><caption>${esc(o.label)}, as a table</caption><thead><tr><th scope="col">Function</th><th scope="col">Kind</th><th scope="col" class="num">Line</th><th scope="col" class="num">Cyclomatic</th><th scope="col" class="num">Cognitive (approx.)</th><th scope="col" class="num">Code lines</th><th scope="col">Flags</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

/**
 * The symbol level (ARCH-23): a file's functions and methods (wit_codebase's file: { path, functions }) in source
 * order, each sized by its code lines and named Owner.name for a method; L2 at the file, L3 at a function, which
 * is then the active item and ringed until the keys select another (sel=). opts as cvRenderMap's, with `focus` the file or the function.
 */
export function cvRenderSymbols(file, opts) {
  // A name used twice in the file (a getter and its setter, overloads): the next is path#name@2, and each says its line.
  const uses = new Map();
  for (const fn of file.functions) uses.set(fn.name, (uses.get(fn.name) ?? 0) + 1);
  const seen = new Map();
  const nodes = file.functions.map((fn) => {
    const link = `${file.path}#${fn.name}`;
    const n = (seen.get(fn.name) ?? 0) + 1;
    seen.set(fn.name, n);
    return {
      path: n === 1 ? link : `${link}@${n}`, link, label: uses.get(fn.name) > 1 ? `${fn.name} (line ${fn.startLine})` : fn.name, kind: fn.owner ? "method" : "function", group: "", line: fn.startLine, scanned: true,
      nloc: fn.nloc, complexity: fn.cyclomatic, cognitive: fn.cognitive, flags: fn.flags, measures: ["flags", "complexity", "size"],
      // A method carries its type's DDD role (ARCH-37): its keyline and word.
      ...(fn.role ? { role: fn.role } : {}),
    };
  });
  const o = { ...opts, colour: COLOUR_LABELS[opts.colour] ? opts.colour : "flags", all: nodes, sel: opts.sel ?? (opts.level === "function" ? opts.focus : null), renderer: "svg" };
  if (!nodes.length) return `<figure class="cv-fig cv-tree hx-map"><p class="meta">No functions to draw: the scan found none in this file.</p></figure>`;
  const rects = hxLayout({ key: "", children: nodes.map((f) => ({ key: f.path, weight: Math.max(1, f.nloc) })) }, HX_BOX);
  const byKey = new Map(nodes.map((f) => [f.path, f]));
  const shown = rects.filter((r) => hxLod(r.w, r.h).draw);
  o.tree = cvTreeOf(shown.map((r) => r.key), o.sel, (k) => byKey.get(k).flags.length > 0);
  const cells = shown.map((r) => cvMapCell(byKey.get(r.key), r, o)).join("");
  // The mini-map draws the whole level: each function drawn.
  const small = rects.length - shown.length;
  const note = small ? ` Too small to draw: ${cvCount(small)}; the table lists them.` : "";
  return `<figure class="cv-fig cv-tree hx-map">${cvStage(o, cells, shown)}${cvShown(nodes, o, "functions")}<figcaption class="meta">Area: each function's code lines, in the order they appear in the file.${note}</figcaption>${cvMapLegend(nodes, o)}${cvSymbolTable(nodes, o)}</figure>`;
}

/** The entities' table twin (ARCH-36): each entity at the level with its kind and its change in the range, a link to its level; none without entities. */
function cvEntityTable(nodes, o) {
  if (!nodes.length) return "";
  const rows = nodes.map((f) => `<tr><th scope="row"><a href="${esc(o.href(f.path))}" data-focus="${esc(f.path)}">${esc(f.label)}</a></th><td>${esc(f.kind)}</td><td>${esc(hxChangeWords(f).join(", ") || "–")}</td></tr>`).join("");
  return `<div class="ltbl hx-tblw"><table class="hx-tbl hx-etbl"><caption>${esc(o.label)}: entities, as a table</caption><thead><tr><th scope="col">Entity</th><th scope="col">Kind</th><th scope="col">Change in range</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

/**
 * An entity focus's level (ARCH-36): `entities` (MapEntity, with their change in History) and opts as cvRenderMap's,
 * `level` the focus's (module: a root, drawing its endpoints, tables or Infra files; file: a table or an Infra file,
 * drawing its columns or entities in their order; function: an endpoint, a column or an Infra entity, drawing its
 * root's, table's or file's with it active and ringed). Every cell one
 * unit; the stage names the focus above (data-up) for Backspace, since a column's table is the entities' to say.
 */
/** The kinds that hold others, drawn at their own level: a table its columns, an Infra file (ARCH-41) its entities. */
const CV_HOLDERS = new Set(["table", "infra-file"]);
export function cvRenderEntities(entities, opts) {
  const root = opts.focus.slice(0, opts.focus.indexOf(":") + 1);
  const self = entities.find((e) => e.key === opts.focus);
  const group = CV_HOLDERS.has(self?.kind) ? self.key : self ? self.parent : root;
  const nodes = entities.filter((e) => e.parent === group).map(cvEntityNode);
  if (!nodes.length) return `<figure class="cv-fig cv-tree hx-map"><p class="meta">No ${CV_MAP_ROOTS[group]?.many ?? "columns"} to draw here.</p></figure>`;
  const o = { ...opts, colour: COLOUR_LABELS[opts.colour] ? opts.colour : "flags", all: nodes, sel: opts.sel ?? (opts.level === "function" ? opts.focus : null), renderer: "svg", up: opts.focus === root ? "" : (self?.parent ?? root) };
  const rects = hxLayout({ key: "", children: nodes.map((f) => ({ key: f.path, weight: 1 })) }, HX_BOX);
  const byKey = new Map(nodes.map((f) => [f.path, f]));
  o.tree = cvTreeOf(rects.map((r) => r.key), o.sel, (k) => byKey.get(k).flags.length > 0);
  const cells = rects.map((r) => cvMapCell(byKey.get(r.key), r, o)).join("");
  return `<figure class="cv-fig cv-tree hx-map">${cvStage(o, cells, rects)}<figcaption class="meta">Area: each the same unit, in order.</figcaption>${cvMapLegend(nodes, o)}${cvEntityTable(nodes, o)}</figure>`;
}
