// The Code tab's levels (ARCH-10, ARCH-13) in its Views (UI-34): the system (insights first, then the
// picture the View names: the Map's treemap, the dependency map or the matrix; cycles and rule breaks), a module (its parts, dependencies in and
// out, figures, cycles, breaks, insights), a file (imports and importers with lines, symbols,
// functions, churn, coverage, Claude's reads and edits) and a function. Every node and insight is a
// link to the next level, Back and a breadcrumb return, and the view says what it cannot know: the
// "approximate" badge, the scan's age, files skipped, files still pending, and no scan at all.
// Pure: wit_codebase's answer (src/analyze/codebaseTypes.ts CodebaseAnswer) and the page's focus,
// View, colour and links in, HTML out. Names carry a cv prefix: the page bundle shares one scope.
import { esc, fmtAgo, fmtCount, fmtNum, fmtPct, pill } from "../format.js";
import { CV_GRAPHS, cvRenderDepMap } from "./depmap.js";
import { COLOUR_DEFAULT, COLOUR_LABELS, COLOURS, PIC_DEFAULT, PICS } from "./pics.js";
import { cvMapTable, cvRenderEntities, cvRenderMap, cvRenderSymbols } from "./map.js";
import { hmFiles, hmGraph } from "../history/timemap.js";
import { cvCopies, cvFiles, cvMetricRows, cvMetrics } from "./metrics.js";
import { cvRenderMatrix } from "./depmatrix.js";
import { CV_MEASURES, cvModuleTable, cvName, cvRenderTreemap } from "./treemap.js";
import { hsTable } from "../history/summary.js";
import { HX_ENTITY_ROOTS } from "../history/layout.js";
import { SC_MAP_FIGURE, scHeldOf, scHold } from "../scene/model.js";

/** The badge's words, exactly (ARCH-13). */
export const CV_APPROX = "imports read from tokens; dynamic loading, reflection and dependency injection aren't seen";

/**
 * The View control: one link per View (`pic=`), the current one marked aria-current="page" as every tab's View nav is (2.16 §6), each keeping the page's
 * focus and scope (ctx.href). It heads the Code tab in every View and every design.
 */
export function cvViews(ctx) {
  const pic = cvPicOf(ctx);
  // Under ci: (ARCH-41) the Map alone draws Infra: its pipeline graph in Dependencies and Matrix is 2.17's, so neither is offered.
  const links = PICS.code.filter(({ key }) => !cvInfra(ctx) || !CV_GRAPH_PICS.has(key)).map(({ key, label }) => `<a href="${esc(ctx.href(ctx.focus, { pic: key }))}" data-pic="${key}"${key === pic ? ' aria-current="page"' : ""}>${esc(label)}</a>`).join("");
  return `<nav class="cv-lens cv-views" aria-label="View">${links}</nav>`;
}
/** The Views that draw an entity root's graph (ARCH-39): none for ci: until 2.17. */
const CV_GRAPH_PICS = new Set(["deps", "matrix"]);
/** Whether the page's focus is under ci: (ARCH-41). */
const cvInfra = (ctx) => cvEntityOf(ctx.focus)?.root === "ci";
/** The View the page shows: the link's (the Map with none), except that under ci: a graph View shows the Map (ARCH-41). */
const cvPicOf = (ctx) => (CV_GRAPH_PICS.has(ctx.pic) && cvInfra(ctx) ? "map" : (ctx.pic ?? PIC_DEFAULT.code));
/** The entity roots' prefixes (ARCH-36, HX_ENTITY_ROOTS): a focus starting with one names an entity, kept as written. */
const CV_ENTITY = new RegExp(`^(${HX_ENTITY_ROOTS.map((r) => r.root).join("|")}):`);
/** Each entity root's row by its name: its label in a breadcrumb, what it holds and the kind of a key it lacks. */
const CV_ROOTS = Object.fromEntries(HX_ENTITY_ROOTS.map((r) => [r.root, r]));
/**
 * A focus from a link: plain text up to 400 characters, no control characters and no `..` part; an entity's (`api:`
 * or `db:` first) as written, a path normalised (a path that would then read as an entity is none); else none (the system).
 */
export function cvFocusOf(v) {
  if (typeof v !== "string" || v.length > 400 || /[\u0000-\u001f]/.test(v) || v.split(/[/#]/).includes("..")) return null;
  const f = cvNorm(v);
  return f && (CV_ENTITY.test(v) || !CV_ENTITY.test(f)) ? f : null;
}
/** A focus as the view compares it: an entity's as written; a path with no leading ./ or /, no trailing /. */
const cvNorm = (p) => {
  const s = String(p ?? "");
  return CV_ENTITY.test(s) ? s : s.replace(/^(\.\/)+/, "").replace(/^\/+|\/+$/g, "");
};
/** An entity focus's root and display key ("" for the root itself), as parseFocus names them; null for any other focus. */
export function cvEntityOf(focus) {
  const m = CV_ENTITY.exec(String(focus ?? ""));
  return m ? { root: m[1], key: focus.slice(m[0].length) } : null;
}

/**
 * A focus split as the server's parseFocus (src/analyze/focus.ts) splits it: the file or folder `path`, and a
 * function's part after the first `#` past the last `/` (a folder may be named C#; a method is Owner.name), or null.
 */
export function cvSplit(focus) {
  const f = cvNorm(focus);
  const hash = f.indexOf("#", f.lastIndexOf("/") + 1);
  return hash < 0 ? { path: f, sym: null } : { path: f.slice(0, hash), sym: f.slice(hash + 1) };
}

/**
 * The level a focus names by itself: none is the system, `path#name` a function; a path is null, since whether
 * it is a file or a folder is the answer's to say (ARCH-9).
 */
export function cvLevelOf(focus) {
  if (!cvNorm(focus)) return "system";
  const e = cvEntityOf(focus);
  if (e) return e.key ? null : "module";
  return cvSplit(focus).sym === null ? null : "function";
}

/**
 * The level above a focus: a function's file, a path's folder, the system for a top folder or an entity root, an
 * entity's root (a column's table is the answer's to say: the stage names it); null at the system.
 */
export function cvParent(focus, entities = []) {
  const f = cvNorm(focus);
  if (!f) return null;
  const e = cvEntityOf(f);
  // An entity's is its root, or the one the answer's entities name (a column's table).
  if (e) return e.key ? (entities.find((x) => x.key === f)?.parent ?? `${e.root}:`) : "";
  const { path, sym } = cvSplit(f);
  if (sym !== null) return path;
  return f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : "";
}

/** The breadcrumb's steps from the system to a focus: [{ label, focus }]; an entity's through its root and (from the answer's entities, MapEntity) a column's table, each by its label. */
export function cvTrail(focus, entities = []) {
  const f = cvNorm(focus);
  const out = [{ label: "Codebase", focus: "" }];
  if (!f) return out;
  const e = cvEntityOf(f);
  if (e) {
    const self = entities.find((x) => x.key === f);
    const table = self && entities.find((x) => x.key === self.parent);
    return [...out, { label: CV_ROOTS[e.root].label, focus: `${e.root}:` }, ...(table ? [{ label: table.label, focus: table.key }] : []), ...(e.key ? [{ label: self?.label ?? e.key, focus: f }] : [])];
  }
  const { path, sym } = cvSplit(f);
  const parts = path.split("/");
  parts.forEach((p, i) => out.push({ label: p, focus: parts.slice(0, i + 1).join("/") }));
  if (sym !== null) out.push({ label: sym, focus: f });
  return out;
}

/** Whether the answer has no scan behind it yet. */
export const cvNoScan = (a) => a.scanned.at == null && !a.scanned.files;

/** A key number from the answer, or null with no answer or no scan (never a 0 that was not counted). */
export const cvKey = (a, k) => (a && !cvNoScan(a) ? a.key[k] : null);
/** A key number of the cycles or rule breaks the answer shows, with its muted share when any is muted (ARCH-31: "3 (1 muted)", a muted flag still counts); null otherwise. */
export function cvMutedCount(a, k) {
  const n = cvKey(a, k);
  const muted = n == null ? 0 : a[k].filter((x) => x.muted).length;
  return muted ? `${fmtNum(n)} (${fmtNum(muted)} muted)` : null;
}

const CV_SEVERITY = { bad: ["bad", "Bad"], warn: ["warn", "Needs a look"], info: ["unknown", "Information"] };
const cvPlural = (n, one, many) => `${fmtNum(n)} ${n === 1 ? one : many}`;
const cvLink = (href, focus, text) => `<a href="${esc(href(focus))}" data-focus="${esc(focus)}">${esc(text)}</a>`;
const cvInside = (focus, p) => !focus || p === focus || p.startsWith(`${focus}/`);

/** What the view knows and doesn't: the approximate badge, the scan's age, files skipped, files pending, the answer's notes. */
function cvHonesty(a, now, live = true) {
  const s = a.scanned;
  const when = s.at == null ? "Scan time not recorded" : `Scanned ${fmtAgo(s.at, now)}`;
  const line = `${when} · ${cvPlural(s.files, "file", "files")}${s.skipped ? ` · ${fmtNum(s.skipped)} skipped (too large, generated or unreadable)` : ""}`;
  const pending = s.pending ? `<p class="meta cv-pending"${live ? ' role="status"' : ""}>Still scanning: ${esc(cvPlural(s.pending, "file", "files"))} pending. The map fills in on the next refresh.</p>` : "";
  const notes = a.notes.length ? `<ul class="plain cv-notes">${a.notes.map((n) => `<li class="meta">${esc(n)}</li>`).join("")}</ul>` : "";
  return `<div class="cv-honest"><p><span class="tag cv-approx">approximate</span> <span class="cv-approx-t">${esc(CV_APPROX)}</span></p><p class="meta cv-scan">${esc(line)}</p>${pending}${notes}</div>`;
}

/** The breadcrumb and the Back link (none at the system). */
function cvNav(focus, href, entities = []) {
  const trail = cvTrail(focus, entities);
  const items = trail.map((t, i) => (i === trail.length - 1 ? `<li><span aria-current="location">${esc(t.label)}</span></li>` : `<li>${cvLink(href, t.focus, t.label)}</li>`)).join("");
  const up = cvParent(focus, entities);
  const back = up == null ? "" : `<a class="cv-back" href="${esc(href(up))}" data-focus="${esc(up)}"><span aria-hidden="true">←</span> Back to ${esc(up ? trail.find((t) => t.focus === up).label : "the codebase")}</a>`;
  return `<nav class="cv-crumbs" aria-label="Code path"><ol>${items}</ol></nav>${back}`;
}

/**
 * An insight's evidence, escaped, with its members' names (insight.members, in order, from the start)
 * and a cycle's cut (its last sentence: from imports to) as links to their levels.
 */
function cvEvidence(i, href) {
  const ev = i.evidence;
  const members = i.members ?? [];
  const labelOf = (path) => members.find((m) => m.path === path)?.label ?? path;
  const spans = [];
  let end = ev.length;
  if (i.cut && i.cut.from !== i.cut.to) {
    const to = ev.lastIndexOf(labelOf(i.cut.to));
    const from = ev.lastIndexOf(labelOf(i.cut.from), to - 1);
    if (to >= 0 && from >= 0) {
      spans.push({ at: from, path: i.cut.from, label: labelOf(i.cut.from) }, { at: to, path: i.cut.to, label: labelOf(i.cut.to) });
      end = from;
    }
  }
  let pos = 0;
  for (const m of members) {
    const at = ev.indexOf(m.label, pos);
    if (at < 0 || at + m.label.length > end) continue;
    spans.push({ at, path: m.path, label: m.label });
    pos = at + m.label.length;
  }
  spans.sort((a, b) => a.at - b.at);
  let out = "";
  pos = 0;
  for (const sp of spans) {
    out += esc(ev.slice(pos, sp.at)) + cvLink(href, sp.path, sp.label);
    pos = sp.at + sp.label.length;
  }
  return out + esc(ev.slice(pos));
}

/** The ranked insights: the severity and a title linking to the level it points at (or, for "and N more", to the section it names), the evidence with its names as links, and why it matters. */
function cvInsights(list, href, heading) {
  const items = list.map((i) => {
    const [status, word] = CV_SEVERITY[i.severity] ?? CV_SEVERITY.info;
    const title = i.anchor ? `<a href="#${esc(i.anchor)}">${esc(i.title)}</a>` : cvLink(href, i.focus, i.title);
    const why = i.why ? ` <span class="cv-why">${esc(i.why)}</span>` : "";
    return `<li class="cv-i cv-i-${esc(i.severity)}">${pill(status, word)} ${title} <span class="meta">${cvEvidence(i, href)}</span>${why}</li>`;
  }).join("");
  return `<section class="cv-ins" aria-labelledby="cv-ins-h"><h3 id="cv-ins-h">${esc(heading)}</h3>${items ? `<ol class="plain">${items}</ol>` : '<p class="meta">Nothing stands out: no import cycles, rule breaks or untested hubs here.</p>'}</section>`;
}

/**
 * The picture of a level in the page's View, with the Map's Colour by: the Map of HEAD's files (ARCH-22) when
 * the answer has one (else, with no commit to size, the modules' treemap by code lines), the dependency map, or
 * the matrix; in History, once the Map at the playhead is read, the Map's union of files and the dependency map's and
 * matrix's union graph (ARCH-29).
 */
/** The page's View, as the picture draws it: the Map unless Dependencies or Matrix. */
const cvKind = (ctx) => (CV_GRAPH_PICS.has(cvPicOf(ctx)) ? cvPicOf(ctx) : "map");
/** The Map's Colour by, a known one or the default. */
const cvColour = (ctx) => (COLOURS.includes(ctx.colour) ? ctx.colour : COLOUR_DEFAULT);
/** The Colour by control: one link per colour, the current one marked. */
const cvColours = (ctx) => `<nav class="cv-lens cv-colour" aria-label="Colour by">${COLOURS.map((m) => `<a href="${esc(ctx.href(ctx.focus, { colour: m }))}" data-colour="${m}"${m === cvColour(ctx) ? ' aria-current="true"' : ""}>${esc(COLOUR_LABELS[m])}</a>`).join("")}</nav>`;
/**
 * Dependencies' Layers control at the system (ARCH-39): By import (the modules, layered by their imports) or By role (the
 * role layers, a band per role), the current one marked; kept in the URL as layers=role.
 */
const cvLayers = (ctx) => `<nav class="cv-lens cv-layers" aria-label="Layers">${[["import", null, "By import"], ["role", "role", "By role"]].map(([key, v, word]) => `<a href="${esc(ctx.href(ctx.focus, { layers: v }))}" data-layers="${key}"${(ctx.layers ?? null) === v ? ' aria-current="true"' : ""}>${word}</a>`).join("")}</nav>`;
/**
 * An entity graph (ARCH-39, history/graph.ts): in History, once the Map at the playhead is read, the range's union with
 * each node's change and each edge ghosted where it isn't there; else the answer's, HEAD's; none, empty.
 */
function cvGraphOf(a, ctx, key) {
  const at = ctx.time?.history ? ctx.time.map?.map : null;
  return (at ? at.graphs : a.graphs)?.[key] ?? { nodes: [], edges: [] };
}
/** An entity graph's picture: Dependencies (the map) or Matrix, under its heading, with a line before it (an endpoint's tables); in History it names the commit it is at (data-at). */
function cvGraphPicture(g, ctx, key, label, before = "", bands = null) {
  const href = (f) => ctx.href(f);
  const pic = cvKind(ctx) === "matrix"
    ? cvRenderMatrix(g.nodes, g.edges, { href, label, unit: "file import", caption: "each row's links into each column, by what each link is" })
    : cvRenderDepMap(g.nodes, g.edges, { href, label, graph: key, bands });
  const layers = CV_GRAPHS[key].layers ? cvLayers(ctx) : "";
  // In History, once the Map at the playhead is read, the commit the graph is at (its frame's).
  const frame = ctx.time?.history && ctx.time.map?.map ? ctx.time.map : null;
  const at = frame ? ` data-at="${esc(frame.range?.at ?? "")}"` : "";
  return `<section class="cv-pic"${at} aria-labelledby="cv-pic-h"><div class="cv-pic-top"><h3 id="cv-pic-h">${esc(CV_GRAPHS[key].head)}</h3>${layers}</div>${before}${pic}</section>`;
}
/** Which tables an endpoint reaches, each a link (ARCH-39's question): the tables of its part of the api graph, by name. */
function cvReachLine(g, label, ctx) {
  const tables = g.nodes.filter((n) => n.kind === "table").sort((x, y) => (x.name > y.name) - (x.name < y.name));
  const links = tables.map((t) => `<a href="${esc(ctx.href(t.path))}" data-focus="${esc(t.path)}">${esc(t.name)}</a>`).join(", ");
  return `<p class="cv-reach">${esc(label)} reaches ${tables.length ? `${esc(cvPlural(tables.length, "table", "tables"))}: ${links}` : "no table"}</p>`;
}

/** What the Map's renderers take from the page: the level, focus, colour, filter, selection, camera, links and what the browser can draw. */
const cvMapOpts = (ctx, level, label) => ({ level, entities: ctx.entities, focus: ctx.focus, colour: cvColour(ctx), only: ctx.only, sel: ctx.sel, zoom: ctx.zoom, d3: ctx.d3, href: ctx.href, tableHref: ctx.tablesHref, label, time: ctx.time, reduced: !!ctx.time?.reduced, live: ctx.live, nowHref: ctx.nowHref, rangeHref: ctx.rangeHref, caps: ctx.caps });

/** The symbol level (ARCH-23) on the Map: a file's functions and methods, at its file (L2) or one of them (L3). */
function cvSymbols(a, ctx) {
  const name = a.file.path.slice(a.file.path.lastIndexOf("/") + 1);
  return `<section class="cv-pic" aria-labelledby="cv-pic-h"><div class="cv-pic-top"><h3 id="cv-pic-h">Functions</h3>${cvColours(ctx)}</div>${cvRenderSymbols(a.file, cvMapOpts(ctx, a.level, `${name}: functions by code lines`))}</section>`;
}

/**
 * The Map's figure of HEAD's files at a level; in History, once the Map at the playhead is read (ARCH-29), the range's
 * union, each file's change and its flags there. What drew it is held in the stage's model under the key the figure
 * names (data-fig), so a step draws it again alone (cvStepFigure).
 */
function cvMapFigure(map, ctx, label) {
  const at = ctx.time?.history ? ctx.time.map?.map : null;
  const drawn = at ? { ...map, files: hmFiles(map.files, at, { focus: ctx.focus, touched: ctx.time.touched }) } : map;
  const fig = scHold(SC_MAP_FIGURE, { figure: { map, ctx, label } });
  return cvRenderMap(drawn, { ...cvMapOpts(ctx, ctx.level, `${label}: files by size`), hist: !!at, fig });
}

/**
 * The Map's figure again at a step (ARCH-29, UX-22, PERF-8): the drawing `key` names (a figure's data-fig), with the
 * stage's time now `time` (the playhead, its frame, the transport): what the whole Code view would draw for that figure,
 * without drawing the view. Null when `key` holds no Map's drawing.
 */
export function cvStepFigure(key, time) {
  const f = scHeldOf(key)?.figure;
  return f ? cvMapFigure(f.map, { ...f.ctx, time }, f.label) : null;
}

function cvPicture(nodes, edges, ctx, label, map) {
  const kind = cvKind(ctx);
  const colour = cvColour(ctx);
  const colours = kind === "map" ? cvColours(ctx) : kind === "deps" && ctx.level === "system" ? cvLayers(ctx) : "";
  const nodeHref = (f) => ctx.href(f);
  const files = kind === "map" && map;
  const heading = files ? "Files" : label;
  const hist = ctx.time?.history ? ctx.time.map?.map : null;
  // Dependencies and Matrix in History: the range's union graph, its edges ghosted where they aren't there at the playhead.
  const g = kind !== "map" && hist ? hmGraph(nodes, hist, { focus: ctx.focus }) : { nodes, edges };
  const unit = g.nodes === nodes ? undefined : "file import";
  const pic = files
    ? cvMapFigure(map, ctx, label)
    : kind === "map" ? cvRenderTreemap(nodes, { measure: CV_MEASURES[colour] ? colour : "complexity", href: nodeHref, label: `${label} by size` }) : kind === "matrix" ? cvRenderMatrix(g.nodes, g.edges, { href: nodeHref, label: `${label}: dependency matrix`, unit }) + cvModuleTable(g.nodes, nodeHref, `${label}, as a table`) : cvRenderDepMap(g.nodes, g.edges, { href: nodeHref, label: `${label} and their imports` });
  return `<section class="cv-pic" aria-labelledby="cv-pic-h"><div class="cv-pic-top"><h3 id="cv-pic-h">${esc(heading)}</h3>${colours}</div>${pic}</section>`;
}

/** The import cycles, each member a link. */
function cvCycles(cycles, href) {
  const items = cycles.map((c) => `<li>${[...c.members, c.members[0]].map((m) => cvLink(href, m, m)).join(' <span aria-hidden="true">→</span><span class="sr">imports</span> ')} <span class="meta">${esc(cvPlural(c.edges, "import", "imports"))}</span></li>`).join("");
  return `<section class="cv-cycles" aria-labelledby="cv-cyc-h"><h3 id="cv-cyc-h">Import cycles</h3>${items ? `<ul class="plain">${items}</ul>` : '<p class="meta">No import cycles.</p>'}</section>`;
}

/** The layering rule breaks: the rule, both files with the line, and what was imported. */
function cvBreaks(breaks, href) {
  const rows = breaks.map((b) => `<tr><td><code>${esc(b.rule)}</code></td><td>${cvLink(href, b.from, `${b.from}:${b.line}`)}</td><td>${cvLink(href, b.to, b.to)}</td><td><code>${esc(b.spec)}</code></td></tr>`).join("");
  return `<section class="cv-breaks" aria-labelledby="cv-brk-h"><h3 id="cv-brk-h">Rule breaks</h3>${rows ? `<div class="ltbl"><table><caption class="sr">Imports that break a layering rule</caption><thead><tr><th scope="col">Rule</th><th scope="col">From</th><th scope="col">To</th><th scope="col">Import</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="meta">No rule breaks. Rules come from <code>architecture.rules</code> in <code>.claude/wit.json</code>; with none set, nothing is checked.</p>'}</section>`;
}

/** Figures as a description list: [[term, value]], values plain text. */
const cvFacts = (pairs) => `<dl class="cv-facts">${pairs.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>`;
/** A table with a caption and column heads ([label, numeric?]); empty rows say `none`. */
function cvTable(caption, cols, rows, none) {
  if (!rows.length) return `<p class="meta">${esc(none)}</p>`;
  return `<div class="ltbl"><table><caption class="sr">${esc(caption)}</caption><thead><tr>${cols.map(([c, n]) => `<th scope="col"${n ? ' class="num"' : ""}>${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}

/** A module's dependencies across its edge: the modules it imports (out) and that import it (in), with their statements. */
function cvAcross(a, focus) {
  const sum = (pick) => {
    const m = new Map();
    for (const e of a.edges) { const k = pick(e); if (k != null) m.set(k, (m.get(k) ?? 0) + e.weight); }
    return [...m.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
  };
  return {
    out: sum((e) => (cvInside(focus, e.from) && !cvInside(focus, e.to) ? e.to : null)),
    in: sum((e) => (!cvInside(focus, e.from) && cvInside(focus, e.to) ? e.from : null)),
  };
}

function cvSystem(a, ctx) {
  const metrics = a.metrics ? cvMetrics(cvMetricRows(a.metrics, ctx.dora, ctx.defs), ctx) : "";
  const lists = a.metrics ? `${cvCopies(a.metrics.duplication.copies, ctx.href)}${cvRisky(a.metrics, ctx.href)}` : "";
  // Layers by role (ARCH-39): Dependencies draws the role layers instead of the modules.
  const roles = cvKind(ctx) === "deps" && ctx.layers === "role" ? cvGraphOf(a, ctx, "roles") : null;
  const picture = roles ? cvGraphPicture(roles, ctx, "roles", "Types by role and their links", "", roles.bands ?? []) : cvPicture(a.modules, a.edges, { ...ctx, level: "system" }, "Modules", a.map);
  return `${cvInsights(a.insights, ctx.href, "What to look at first")}${metrics}${picture}${cvCycles(a.cycles, ctx.href)}${cvBreaks(a.ruleBreaks, ctx.href)}${lists}`;
}

/** The files risky to change (a CRAP score of 30 or more) and the least cohesive classes, each a link to its place. */
function cvRisky(m, href) {
  const risky = m.changeRisk.worst.filter((f) => f.score >= 30).map((f) => ({ path: f.path, line: f.line, label: f.fn, figure: `CRAP ${f.score}` }));
  const loose = m.cohesion.worst.map((c) => ({ path: c.path, line: c.line, label: c.name, figure: `${fmtPct(c.share)} of ${c.methods} methods' pairs connected` }));
  return `${cvFiles("cv-risk-h", "Riskiest files to change", risky, href, "No file scores 30 or more.")}${cvFiles("cv-coh-h", "Least cohesive classes", loose, href, "No class with two or more methods.")}`;
}

function cvModule(a, ctx) {
  const parts = a.modules;
  const total = (k) => parts.reduce((t, n) => t + n[k], 0);
  const measured = parts.filter((n) => n.coverage != null && n.nloc);
  const cov = measured.length ? measured.reduce((t, n) => t + n.coverage * n.nloc, 0) / measured.reduce((t, n) => t + n.nloc, 0) : null;
  const across = cvAcross(a, ctx.focus);
  const fanOut = across.out.length, fanIn = across.in.length;
  const maxC = parts.map((n) => n.maxCyclomatic).filter((v) => v != null);
  const facts = cvFacts([
    ["Files", fmtNum(total("files"))], ["Code lines", fmtNum(total("nloc"))], ["Functions", fmtNum(total("functions"))], ["Declared symbols", fmtNum(total("symbols"))],
    ["Highest complexity", maxC.length ? fmtNum(Math.max(...maxC)) : "–"], ["Churn", fmtCount(total("churn"), "line")], ["Coverage", fmtPct(cov)], ["Hotspots", fmtNum(total("hotspots"))],
    ["Instability", fanIn + fanOut ? `${(fanOut / (fanIn + fanOut)).toFixed(2)} (${fanOut} out, ${fanIn} in)` : "– (no imports across its edge)"],
  ]);
  const depList = (list, none) => (list.length ? `<ul class="plain">${list.map(([p, w]) => `<li>${cvLink(ctx.href, p, p)} <span class="meta">${esc(cvPlural(w, "import", "imports"))}</span></li>`).join("")}</ul>` : `<p class="meta">${esc(none)}</p>`);
  const deps = `<section class="cv-deps" aria-labelledby="cv-deps-h"><h3 id="cv-deps-h">Dependencies</h3><div class="cv-2"><div><h4>It imports</h4>${depList(across.out, "Nothing outside it.")}</div><div><h4>Imported by</h4>${depList(across.in, "Nothing outside it.")}</div></div></section>`;
  return `${facts}${cvInsights(a.insights, ctx.href, "What to look at here")}${cvPicture(parts, a.edges.filter((e) => parts.some((n) => n.path === e.from) && parts.some((n) => n.path === e.to)), { ...ctx, level: "module" }, "Parts", a.map)}${deps}${cvCycles(a.cycles, ctx.href)}${cvBreaks(a.ruleBreaks, ctx.href)}`;
}

function cvFile(a, ctx) {
  const f = a.file;
  if (!f) return '<p class="meta">This file is not in the scan.</p>';
  const facts = cvFacts([["Language", f.language ?? "not recognised"], ["Code lines", fmtNum(f.nloc)], ["Churn", fmtCount(f.churn, "line")], ["Coverage", f.coverage == null ? "not measured" : fmtPct(f.coverage)], ["Hotspot", f.hotspot ? "yes: changes often and holds complex code" : "no"], ["Claude read it", cvPlural(f.claude.reads, "time", "times")], ["Claude edited it", cvPlural(f.claude.edits, "time", "times")]]);
  const imports = cvTable("What this file imports", [["Import"], ["Resolves to"], ["Line", 1]], f.imports.map((i) => `<tr><td><code>${esc(i.spec)}</code></td><td>${i.external ? `package <code>${esc(i.target)}</code>` : cvLink(ctx.href, i.target, i.target)}</td><td class="num">${esc(i.line)}</td></tr>`), "It imports nothing.");
  const importers = cvTable("Files that import this file", [["File"], ["Line", 1]], f.importers.map((i) => `<tr><td>${cvLink(ctx.href, i.path, i.path)}</td><td class="num">${esc(i.line)}</td></tr>`), "Nothing imports it.");
  const symbols = cvTable("Symbols this file declares", [["Name"], ["Kind"], ["Line", 1], ["Exported"]], f.symbols.map((s) => `<tr><td><code>${esc(s.name)}</code></td><td>${esc(s.kind)}</td><td class="num">${esc(s.line)}</td><td>${s.exported ? "yes" : "no"}</td></tr>`), "No type-like symbols declared.");
  const fns = cvTable("Functions in this file", [["Function"], ["Line", 1], ["Cyclomatic", 1], ["Cognitive (approx.)", 1], ["Code lines", 1]], f.functions.map((x) => `<tr><td>${cvLink(ctx.href, `${f.path}#${x.name}`, x.name)}</td><td class="num">${esc(x.startLine)}</td><td class="num">${esc(x.cyclomatic)}</td><td class="num">${esc(x.cognitive)}</td><td class="num">${esc(x.nloc)}</td></tr>`), "No functions found.");
  const sec = (id, h, body) => `<section class="cv-sec" aria-labelledby="cv-${id}-h"><h3 id="cv-${id}-h">${esc(h)}</h3>${body}</section>`;
  const cycles = a.cycles.length ? cvCycles(a.cycles, ctx.href) : "";
  // On the Map the functions are the symbol level's picture and its table; Dependencies and Matrix list them.
  const functions = cvKind(ctx) === "map" ? cvSymbols(a, ctx) : sec("fn", "Functions", fns);
  return `${facts}${cvInsights(a.insights, ctx.href, "What to look at here")}${cycles}${sec("imp", "Imports", imports)}${sec("imb", "Imported by", importers)}${sec("sym", "Symbols", symbols)}${functions}`;
}

function cvFunction(a, ctx) {
  const fn = a.fn;
  if (!fn) return '<p class="meta">This function is not in the scan.</p>';
  const symbols = a.file && cvKind(ctx) === "map" ? cvSymbols(a, ctx) : "";
  return `${cvFacts([["Lines", `${fmtNum(fn.startLine)}–${fmtNum(fn.endLine)}`], ["Code lines", fmtNum(fn.nloc)], ["Parameters", fmtNum(fn.params)], ["Cyclomatic complexity", fmtNum(fn.cyclomatic)], ["Cognitive complexity (approx.)", fmtNum(fn.cognitive)], ["Deepest nesting", fmtNum(fn.nesting)]])}<p>In ${cvLink(ctx.href, fn.path, fn.path)}</p>${symbols}`;
}

const CV_HEAD = { system: ["System", () => "The codebase"], module: ["Module", (f) => f], file: ["File", (f) => f], function: ["Function", (f) => cvSplit(f).sym] };

/**
 * The entities the Map draws (ARCH-36): in History, once the Map at the playhead is read, the range's (each with its
 * change there); else the answer's, HEAD's.
 */
function cvEntitiesOf(a, ctx) {
  const at = ctx.time?.history ? ctx.time.map?.map : null;
  return at?.entities ?? a.entities ?? [];
}
/** An entity level's eyebrow and what it draws, by the focus's kind: a table's or a column's columns, an endpoint's endpoints, an Infra file's or entity's entities. */
const CV_ENTITY_HEAD = {
  endpoint: ["Endpoint", "Endpoints"], table: ["Table", "Columns"], column: ["Column", "Columns"],
  "infra-file": ["Infra file", "Entities"], job: ["CI job", "Entities"], stage: ["Docker stage", "Entities"], service: ["Compose service", "Entities"], resource: ["Terraform resource", "Entities"],
};

/** An entity focus's level (ARCH-36): its eyebrow and title (its label), and the Map of what it holds, or its siblings with it ringed. */
function cvEntityLevel(a, ctx, focus) {
  const self = ctx.entities.find((e) => e.key === focus);
  const e = cvEntityOf(focus);
  const root = CV_ROOTS[e.root];
  // A root's eyebrow and what it draws (its many, capitalised); a key the entities lack is taken for its root's kind.
  const [eyebrow, what] = e.key ? CV_ENTITY_HEAD[self?.kind ?? root.kind] : ["Root", `${root.many[0].toUpperCase()}${root.many.slice(1)}`];
  const title = e.key ? self?.label ?? e.key : root.label;
  if (cvKind(ctx) !== "map") {
    // Dependencies and Matrix draw the root's entity graph (ARCH-39): an endpoint's key what it reaches and its tables, a table's (or a column's) the table and those its keys join.
    // The root's graph row (depmap.js's CV_GRAPHS) says what a key of it draws and whether its tables are named first.
    const row = CV_GRAPHS[e.root];
    const g = cvGraphOf(a, ctx, e.root);
    const center = self?.kind === "column" ? self.parent : focus;
    const part = e.key ? row.part(g, center) : g;
    const before = row.reach && e.key ? cvReachLine(part, title, ctx) : "";
    return [eyebrow, title, cvGraphPicture(part, ctx, e.root, `${title}: ${row.head.toLowerCase()}`, before) + cvSchemaNotes(a, ctx, e.root)];
  }
  const hist = !!(ctx.time?.history && ctx.time.map?.map);
  const body = `<section class="cv-pic" aria-labelledby="cv-pic-h"><div class="cv-pic-top"><h3 id="cv-pic-h">${esc(what)}</h3></div>${cvRenderEntities(ctx.entities, { ...cvMapOpts({ ...ctx, focus }, a.level, `${title}: ${what.toLowerCase()}`), hist })}</section>`;
  return [eyebrow, title, body + cvSchemaNotes(a, ctx, e.root)];
}

/** db:'s notes (ARCH-35): what the schema replay couldn't read and where models and migrations disagree; in History the Map's at the playhead, else Now's. */
function cvSchemaNotes(a, ctx, root) {
  const at = ctx.time?.history ? ctx.time.map?.map : null;
  const notes = root === "db" ? (at?.schemaNotes ?? a.schemaNotes ?? []) : [];
  if (!notes.length) return "";
  return `<section class="cv-snotes" aria-labelledby="cv-snotes-h"><h3 id="cv-snotes-h">What the schema replay couldn't read or match</h3><ul class="plain">${notes.map((n) => `<li class="cv-snote">${esc(n)}</li>`).join("")}</ul></section>`;
}

/** What the view shows for an answer at the page's focus: "reading" (an answer for another focus), "none" (no scan yet) or the answer's level. */
export function cvStateOf(a, focus) {
  if (!a || cvNorm(a.focus) !== cvNorm(focus)) return "reading";
  return cvNoScan(a) ? "none" : a.level;
}

/**
 * The Code tab's level in its View: ctx { focus, pic, colour, only, href(focus, { pic, colour, only }?), tablesHref, now }, the
 * View control first. An answer for another focus than the page's (the new one still being read)
 * says so instead of showing the old one.
 */
export function renderCodeView(a, ctx) {
  const focus = cvNorm(ctx.focus);
  const open = (level) => `${cvViews(ctx)}<section class="cv" id="code-view" data-cv-level="${level}" aria-labelledby="cv-h">`;
  const state = cvStateOf(a, focus);
  if (state === "reading") return `${open("reading")}${cvNav(focus, ctx.href)}<h2 id="cv-h" tabindex="-1">${esc(focus || "The codebase")}</h2><p class="meta cv-reading"${ctx.live === false ? "" : ' role="status" aria-busy="true"'}>Reading ${esc(focus || "the codebase")}…</p></section>`;
  if (state === "none") {
    return `${open("none")}<h2 id="cv-h" tabindex="-1">No code scan yet</h2><p>Wit reads this project's tracked source files in the background the first time the dashboard asks for them; nothing leaves this machine. Open this view again in a moment. If it stays empty, check that the project is a git repository with source files committed or staged.</p>${cvHonesty(a, ctx.now, ctx.live !== false)}</section>`;
  }
  const entities = cvEntitiesOf(a, ctx);
  const at = { ...ctx, focus, entities };
  if (cvEntityOf(focus)) {
    const [eyebrow, title, body] = cvEntityLevel(a, at, focus);
    return `${open(esc(a.level))}${cvNav(focus, ctx.href, entities)}<div class="eyebrow">${esc(eyebrow)}</div><h2 id="cv-h" tabindex="-1">${esc(title)}</h2>${cvHonesty(a, ctx.now, ctx.live !== false)}${body}</section>`;
  }
  const [eyebrow, title] = CV_HEAD[a.level] ?? CV_HEAD.system;
  const body = a.level === "module" ? cvModule(a, at) : a.level === "file" ? cvFile(a, at) : a.level === "function" ? cvFunction(a, at) : cvSystem(a, at);
  return `${open(esc(a.level))}${cvNav(focus, ctx.href)}<div class="eyebrow">${esc(eyebrow)}</div><h2 id="cv-h" tabindex="-1">${esc(title(focus))}</h2>${cvHonesty(a, ctx.now, ctx.live !== false)}${body}</section>`;
}

/**
 * The Code view's details (As table): in History the summary's tree as a table first (ARCH-27), then the external
 * packages and every node and edge as tables. ctx as renderCodeView's.
 */
export function renderCodeDetails(a, ctx) {
  const table = ctx.time?.history ? hsTable(ctx.time.page, { href: ctx.href }) : "";
  const open = `<section class="cv-more" id="code-tables" aria-labelledby="cv-more-h"><h2 id="cv-more-h">Packages and tables</h2>${table ? `<h3>History</h3>${table}` : ""}`;
  if (a === undefined) return `${open}<p class="meta"${ctx.live === false ? "" : ' role="status" aria-busy="true"'}>Reading the code map…</p></section>`;
  if (a === null || cvNoScan(a)) return `${open}<p class="meta">No code scan yet.</p></section>`;
  const pk = cvTable("External packages and how many files use each", [["Package"], ["Files", 1]], a.external.map((p) => `<tr><td><code>${esc(p.name)}</code></td><td class="num">${esc(fmtNum(p.files))}</td></tr>`), "No external packages imported.");
  const nodes = a.modules.length ? cvModuleTable(a.modules, (f) => ctx.href(f), "Every module shown, with its figures") : '<p class="meta">No modules at this level.</p>';
  const edges = cvTable("Every import between the modules shown", [["From"], ["To"], ["Import statements", 1], ["In a cycle"]], a.edges.map((e) => `<tr><td>${cvLink(ctx.href, e.from, e.from)}</td><td>${cvLink(ctx.href, e.to, e.to)}</td><td class="num">${esc(fmtNum(e.weight))}</td><td>${e.cyclic ? "yes" : "no"}</td></tr>`), "No imports between them.");
  const files = a.map?.files.length ? `<h3>Files</h3>${cvMapTable(a.map.files, { focus: cvNorm(ctx.focus), href: ctx.href, label: "Every file on the Map" }, true)}` : "";
  return `${open}<h3>External packages</h3>${pk}${files}<h3>Modules</h3>${nodes}<h3>Imports</h3>${edges}<p class="meta">Module depth ${esc(fmtNum(a.depth))}: set <code>architecture.depth</code> in <code>.claude/wit.json</code> to change it.</p></section>`;
}

/** The Code view in plain values, for the designs' shared view model (paradigms/model.js): null with no answer. */
export function codeViewModel(a, ctx = {}) {
  if (!a) return null;
  const focus = cvNorm(ctx.focus);
  return {
    level: cvStateOf(a, focus),
    focus,
    pic: ctx.pic ?? "map",
    colour: COLOURS.includes(ctx.colour) ? ctx.colour : COLOUR_DEFAULT,
    trail: cvTrail(focus, a.entities),
    parent: cvParent(focus, a.entities),
    approximate: CV_APPROX,
    scanned: { ...a.scanned },
    notes: [...a.notes],
    insights: a.insights.map((i) => ({ kind: i.kind, severity: i.severity, title: i.title, evidence: i.evidence, focus: i.focus, metric: i.metric })),
    nodes: a.modules.map((n) => ({ path: n.path, name: cvName(n), nloc: n.nloc, files: n.files })),
    edges: a.edges.map((e) => ({ ...e })),
    cycles: a.cycles.map((c) => ({ members: [...c.members], edges: c.edges })),
    ruleBreaks: a.ruleBreaks.map((b) => ({ ...b })),
  };
}
