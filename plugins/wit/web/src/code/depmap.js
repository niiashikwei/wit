// The Code view's layered dependency map (ARCH-11): import cycles collapsed with Tarjan's strongly
// connected components, layers by the longest path through what is left (importers above what they
// import), order in a layer by barycentre over a few sweeps, and the edges inside a cycle drawn
// apart, curved and labelled. Pure: ids and edges in, positions and an SVG string out; every string
// escaped, the input never written to. Names carry a cv prefix: the page bundle shares one scope.
// The entity graphs (ARCH-39) draw through it too: each edge says what it is (its rel), each node what it is (its about
// and, in History, its change stroke), and Layers by role places nodes in fixed bands (cvBanded) instead of by imports.
import { esc, fmtNum } from "../format.js";
import { HX_CHANGES, hxStroke } from "../history/legend.js";
import { cvFit, cvName } from "./treemap.js";

/**
 * What an edge says, by its rel (ARCH-39; none: an import): from its source (out), from its target (in), as a Matrix
 * cell's verb, and what a cell's weight counts. A new rel is a row here.
 */
export const CV_RELS = {
  imports: { out: "imports", in: "imported by", verb: "imports", unit: "statement" },
  references: { out: "references", in: "referenced by", verb: "references", unit: "foreign key" },
  handled: { out: "handled in", in: "handles", verb: "is handled in", unit: "route" },
  names: { out: "reaches", in: "reached by", verb: "reaches", unit: "reference" },
  uses: { out: "uses", in: "used by", verb: "uses", unit: "use" },
};
/** An edge's rel, an import when it names none. */
export const cvRel = (e) => e.rel ?? "imports";
/** A graph's part from `start`: what its edges out reach, step by step, and the edges among it. */
export function cvReach(g, start) {
  const seen = new Set([start]);
  for (const queue = [start]; queue.length; ) {
    const id = queue.shift();
    for (const e of g.edges) if (e.from === id && !seen.has(e.to)) { seen.add(e.to); queue.push(e.to); }
  }
  return { nodes: g.nodes.filter((n) => seen.has(n.path)), edges: g.edges.filter((e) => seen.has(e.from) && seen.has(e.to)) };
}
/** A graph's part around `center`: it, what it links to and what links to it, and those edges. */
export function cvAround(g, center) {
  const edges = g.edges.filter((e) => e.from === center || e.to === center);
  const near = new Set([center, ...edges.flatMap((e) => [e.from, e.to])]);
  return { nodes: g.nodes.filter((n) => near.has(n.path)), edges };
}
/**
 * Each entity graph (ARCH-39), one row per key (`opts.graph`, an entity root's or Layers by role's), so a new graph is a
 * new row: its heading; how the picture reads, what a node of a kind says when it has no edge out and what its cycles
 * are of; for an entity root, the part a key of it draws (`part(graph, center)`) and whether a line naming the tables
 * it reaches comes first (`reach`); for Layers by role, the Layers control beside its heading (`layers`). None: the
 * import graph.
 */
export const CV_GRAPHS = {
  db: { head: "Tables and their foreign keys", caption: "Tables that reference others above them; an arrow points at what is referenced. Dashed curves are references inside a cycle.", none: { table: "has no foreign keys" }, cycle: "reference", part: cvAround, reach: false, layers: false },
  api: { head: "Endpoints, their modules and the tables they reach", caption: "Endpoints at the top, then the modules handling them and what they import, down to the tables they reach; an arrow points at what is handled, imported or reached. Tables are reached only through SQL in a module's strings; an ORM model, the Prisma client and query builders aren't followed to their tables.", none: { endpoint: "has no module" }, cycle: "import", part: cvReach, reach: true, layers: false },
  roles: { head: "Layers by role", caption: "One band per role, endpoints first and tables last; an arrow points at what is used or reached.", none: { type: "uses nothing" }, cycle: "use", part: null, reach: false, layers: true },
};
const CV_IMPORTS = { caption: "Importers above what they import; an arrow points at what is imported. Dashed curves are imports inside a cycle.", none: { module: "imports nothing" }, cycle: "import" };

/** How many barycentre sweeps (down, up, down, up). */
const CV_SWEEPS = 4;

/**
 * Tarjan's strongly connected components of the graph (ids, edges { from, to }); edges to ids not
 * in the list are left out. Components come sinks first, each id in exactly one.
 */
export function cvTarjan(ids, edges) {
  const known = new Set(ids);
  const next = new Map(ids.map((id) => [id, []]));
  for (const e of edges) if (known.has(e.from) && known.has(e.to)) next.get(e.from).push(e.to);
  const index = new Map();
  const low = new Map();
  const stack = [];
  const on = new Set();
  const out = [];
  let i = 0;
  const visit = (v) => {
    index.set(v, i);
    low.set(v, i++);
    stack.push(v);
    on.add(v);
    for (const w of next.get(v)) {
      if (!index.has(w)) { visit(w); low.set(v, Math.min(low.get(v), low.get(w))); }
      else if (on.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
    }
    if (low.get(v) !== index.get(v)) return;
    const comp = [];
    let w;
    do { w = stack.pop(); on.delete(w); comp.push(w); } while (w !== v);
    out.push(comp);
  };
  for (const v of ids) if (!index.has(v)) visit(v);
  return out;
}

/**
 * The layered layout of ids and edges in box { w, h }: { nodes: [{ id, x, y, layer, cycle }], edges:
 * [{ from, to, weight, cyclic, d, lx, ly }], layers }. A cycle's members share one layer, side by
 * side (cycle lists them, null for a node in none); every other edge points down a layer or more.
 */
export function cvLayered(ids, edges, box) {
  if (!ids.length) return { nodes: [], edges: [], layers: 0 };
  const known = new Set(ids);
  const es = edges.filter((e) => known.has(e.from) && known.has(e.to));
  const order = new Map(ids.map((id, k) => [id, k]));
  // Components, members in the given order, the components in topological order (importers first).
  const comps = cvTarjan(ids, es).reverse().map((c) => [...c].sort((a, b) => order.get(a) - order.get(b)));
  const compOf = new Map();
  comps.forEach((c, k) => { for (const id of c) compOf.set(id, k); });
  const succ = comps.map(() => new Set());
  const pred = comps.map(() => new Set());
  for (const e of es) {
    const a = compOf.get(e.from), b = compOf.get(e.to);
    if (a !== b) { succ[a].add(b); pred[b].add(a); }
  }
  // Longest path from a source: each component one below the lowest of its importers.
  const layer = comps.map(() => 0);
  for (let k = 0; k < comps.length; k++) for (const b of succ[k]) layer[b] = Math.max(layer[b], layer[k] + 1);
  const layers = Math.max(...layer) + 1;
  const rows = Array.from({ length: layers }, () => []);
  comps.map((c, k) => k).sort((a, b) => order.get(comps[a][0]) - order.get(comps[b][0])).forEach((k) => rows[layer[k]].push(k));
  // Barycentre sweeps: a component moves to the mean position of its neighbours in the layers swept from.
  const pos = new Map();
  const place = () => rows.forEach((r) => r.forEach((k, j) => pos.set(k, (j + 0.5) / r.length)));
  place();
  for (let s = 0; s < CV_SWEEPS; s++) {
    const down = s % 2 === 0;
    const seq = down ? rows.keys() : [...rows.keys()].reverse();
    for (const L of seq) {
      const bary = new Map(rows[L].map((k) => {
        const ns = [...(down ? pred[k] : succ[k])];
        return [k, ns.length ? ns.reduce((t, n) => t + pos.get(n), 0) / ns.length : pos.get(k)];
      }));
      rows[L] = rows[L].map((k, j) => [k, j]).sort((a, b) => bary.get(a[0]) - bary.get(b[0]) || a[1] - b[1]).map((x) => x[0]);
      rows[L].forEach((k, j) => pos.set(k, (j + 0.5) / rows[L].length));
    }
  }
  const rowH = box.h / layers;
  const nodes = [];
  const at = new Map();
  rows.forEach((r, L) => {
    const members = r.flatMap((k) => comps[k]);
    members.forEach((id, j) => {
      const c = comps[compOf.get(id)];
      const cyc = c.length > 1 || es.some((e) => e.from === id && e.to === id);
      const n = { id, x: ((j + 0.5) * box.w) / members.length, y: (L + 0.5) * rowH, layer: L, cycle: cyc ? c : null };
      nodes.push(n);
      at.set(id, n);
    });
  });
  const out = es.map((e) => ({ ...cvEdgePath(e, at, compOf, rowH), ...cvEdgeMarks(e) }));
  return { nodes, edges: out, layers };
}

/**
 * Layers by role's layout (ARCH-39): each id in its band (bandOf, 0 at the top, of `layers`), in the given order along
 * it, in box { w, h }; the same shape as cvLayered's, with no cycles drawn apart. An edge goes down from its node's
 * bottom, up from its top, or along a band as an arc over the tops; edges to ids not in the list are left out.
 */
export function cvBanded(ids, edges, bandOf, layers, box) {
  const known = new Set(ids);
  const rows = Array.from({ length: layers }, () => []);
  for (const id of ids) rows[bandOf.get(id)].push(id);
  const rowH = box.h / layers;
  const at = new Map();
  rows.forEach((r, L) => r.forEach((id, j) => at.set(id, { id, x: ((j + 0.5) * box.w) / r.length, y: (L + 0.5) * rowH, layer: L, cycle: null })));
  const half = 14;
  const path = (e) => {
    const a = at.get(e.from), b = at.get(e.to);
    const [x0, x1] = [a.x.toFixed(1), b.x.toFixed(1)];
    if (a.layer !== b.layer) {
      const down = b.layer > a.layer ? 1 : -1;
      return { d: `M${x0} ${(a.y + down * half).toFixed(1)}L${x1} ${(b.y - down * half).toFixed(1)}`, lx: (a.x + b.x) / 2, ly: (a.y + b.y) / 2 };
    }
    const top = a.y - half;
    const bend = Math.max(4, Math.min(rowH / 2 - half - 4, 10 + Math.abs(b.x - a.x) / 10));
    return { d: `M${x0} ${top.toFixed(1)}Q${((a.x + b.x) / 2).toFixed(1)} ${(top - bend * 2).toFixed(1)} ${x1} ${top.toFixed(1)}`, lx: (a.x + b.x) / 2, ly: top - bend };
  };
  const out = edges.filter((e) => known.has(e.from) && known.has(e.to)).map((e) => ({ from: e.from, to: e.to, weight: e.weight, cyclic: false, ...path(e), ...cvEdgeMarks(e) }));
  return { nodes: ids.map((id) => at.get(id)), edges: out, layers };
}

/** What a laid-out edge keeps of its input: its rel (an entity graph's) and whether it is ghosted. */
const cvEdgeMarks = (e) => ({ ...(e.rel ? { rel: e.rel } : {}), ...(e.ghost ? { ghost: true } : {}) });

/** An edge's path between its nodes' places: straight down a layer or more, a loop on itself, or curved apart inside a cycle. */
function cvEdgePath(e, at, compOf, rowH) {
  const half = 14;
  const a = at.get(e.from), b = at.get(e.to);
  const cyclic = compOf.get(e.from) === compOf.get(e.to);
  if (!cyclic) return { from: e.from, to: e.to, weight: e.weight, cyclic, d: `M${a.x.toFixed(1)} ${(a.y + half).toFixed(1)}L${b.x.toFixed(1)} ${(b.y - half).toFixed(1)}`, lx: (a.x + b.x) / 2, ly: (a.y + b.y) / 2 };
  if (a === b) return { from: e.from, to: e.to, weight: e.weight, cyclic, d: `M${(a.x + 10).toFixed(1)} ${(a.y - half).toFixed(1)}C${(a.x + 34).toFixed(1)} ${(a.y - 48).toFixed(1)} ${(a.x - 34).toFixed(1)} ${(a.y - 48).toFixed(1)} ${(a.x - 10).toFixed(1)} ${(a.y - half).toFixed(1)}`, lx: a.x, ly: a.y - 44 };
  // Inside a cycle: left to right above the row, right to left below it, so the two ways never overlap.
  const up = a.x < b.x;
  const y0 = up ? a.y - half : a.y + half;
  const bend = (up ? -1 : 1) * Math.min(rowH / 2 - 2, 26 + Math.abs(b.x - a.x) / 8);
  const mx = (a.x + b.x) / 2;
  return { from: e.from, to: e.to, weight: e.weight, cyclic, d: `M${a.x.toFixed(1)} ${y0.toFixed(1)}Q${mx.toFixed(1)} ${(y0 + bend * 2).toFixed(1)} ${b.x.toFixed(1)} ${y0.toFixed(1)}`, lx: mx, ly: y0 + bend };
}

/** How many pairs of edges between the same two layers cross (cycle edges aside): fewer reads better. */
export function cvCrossings(L) {
  const at = new Map(L.nodes.map((n) => [n.id, n]));
  const es = L.edges.filter((e) => !e.cyclic);
  let n = 0;
  for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) {
    const [p, q] = [es[i], es[j]];
    const [p0, p1, q0, q1] = [at.get(p.from), at.get(p.to), at.get(q.from), at.get(q.to)];
    if (p0.layer === q0.layer && p1.layer === q1.layer && (p0.x - q0.x) * (p1.x - q1.x) < 0) n++;
  }
  return n;
}

/** A node's edges out and in, each grouped by rel in the order they come, and its cycle (its accessible name and its line in the list). */
function cvNodeFacts(id, edges, nameOf, cycle) {
  const byRel = (list) => [...new Set(list.map(cvRel))].map((rel) => [rel, list.filter((e) => cvRel(e) === rel)]);
  const others = cycle ? cycle.filter((m) => m !== id) : [];
  return { outs: byRel(edges.filter((e) => e.from === id)), ins: byRel(edges.filter((e) => e.to === id && e.from !== id)), others, selfOnly: !!cycle && !others.length, name: nameOf(id) };
}

/**
 * What a node is, in words (ARCH-39): its about (an entity graph's: "table, 3 columns", "aggregate root"), then in History
 * its change in range as the Map says it; and, for its accessible name, an aggregate root's members.
 */
function cvAbout(n, members) {
  const about = [n.about, n.change ? HX_CHANGES[n.change].words(n)[0] : null].filter(Boolean).join(", ");
  const all = [about, members && n.members?.length ? `members ${n.members.join(", ")}` : ""].filter(Boolean).join("; ");
  return all ? ` (${all})` : "";
}

/**
 * The dependency map of modules or files (ModuleNode-like { path, name }[]) and their edges: opts
 * { href(path), label, box, graph, bands }. Nodes are focusable links named with what they import, what imports
 * them and their cycle; arrows point at what is imported; edges inside a cycle curve apart, labelled
 * with their import statements. The list under it says the same. In History (ARCH-29) the edges are the range's union:
 * a ghosted one (not there at the playhead) is drawn faded and dashed and said so, and cycles are those at the playhead.
 * An entity graph (ARCH-39, opts.graph: db, api or roles) says each edge by its rel and each node by its about, carries
 * a node's change stroke and links a type to its file (`link`); with opts.bands (Layers by role) each node is in its
 * band, labelled at the band's top.
 */
export function cvRenderDepMap(nodes, edges, opts) {
  const label = opts.label ?? "Dependency map";
  if (!nodes.length) return `<figure class="cv-fig cv-map"><p class="meta">Nothing to draw yet.</p></figure>`;
  const words = CV_GRAPHS[opts.graph] ?? CV_IMPORTS;
  const ids = nodes.map((n) => n.path);
  const byId = new Map(nodes.map((n) => [n.path, n]));
  const nameOf = (id) => cvName(byId.get(id));
  const hrefOf = (id) => opts.href(byId.get(id).link ?? id);
  const w = opts.box?.w ?? 720;
  const bands = opts.bands ?? null;
  const layout = bands ? (box) => cvBanded(ids, edges, new Map(nodes.map((n) => [n.path, n.band])), bands.length, box) : (box) => cvLayered(ids, edges, box);
  const h = opts.box?.h ?? Math.max(120, layout({ w, h: 96 }).layers * 96);
  const L = layout({ w, h });
  // In History the layout is the range's union (ghosted edges among it), and the cycles are those of the edges there at the playhead.
  const ghosts = edges.some((e) => e.ghost);
  const C = ghosts && !bands ? cvLayered(ids, edges.filter((e) => !e.ghost), { w, h }) : L;
  const cycleOf = new Map(C.nodes.map((n) => [n.id, n.cycle]));
  const cyclicAt = new Set(C.edges.filter((e) => e.cyclic).map((e) => `${e.from}\0${e.to}`));
  const widest = Math.max(...Array.from({ length: L.layers }, (_, k) => L.nodes.filter((n) => n.layer === k).length));
  const nw = Math.max(36, Math.min(150, w / widest - 10));
  const facts = new Map(L.nodes.map((n) => [n.id, cvNodeFacts(n.id, L.edges, nameOf, cycleOf.get(n.id))]));
  const away = (e) => (e.ghost ? ", not at the playhead" : "");
  const noun = words.cycle;
  const none = (id) => words.none[byId.get(id).kind ?? "module"] ?? "";
  const said = (id, f) => [
    f.outs.length ? f.outs.map(([rel, es]) => `${CV_RELS[rel].out} ${es.map((e) => `${nameOf(e.to)} (${fmtNum(e.weight)}${away(e)})`).join(", ")}`).join("; ") : none(id),
    f.ins.map(([rel, es]) => `${CV_RELS[rel].in} ${es.map((e) => nameOf(e.from)).join(", ")}`).join("; "),
    f.selfOnly ? `${noun}s itself` : f.others.length ? `in ${noun === "import" ? "an" : "a"} ${noun} cycle with ${f.others.map(nameOf).join(", ")}` : "",
  ].filter(Boolean).join("; ");
  const edgeSvg = L.edges.map((e) => (cyclicAt.has(`${e.from}\0${e.to}`)
    ? `<g class="cv-edge cv-cyc"><path d="${e.d}" marker-end="url(#cv-arrow)"/><text class="cv-el" x="${e.lx.toFixed(1)}" y="${e.ly.toFixed(1)}" text-anchor="middle" aria-hidden="true">cycle ×${esc(fmtNum(e.weight))}</text></g>`
    : `<path class="cv-edge${e.ghost ? " cv-ghost" : ""}" d="${e.d}" marker-end="url(#cv-arrow)" stroke-width="${Math.min(4, 1 + Math.log2(Math.max(1, e.weight))).toFixed(1)}"/>`)).join("");
  const nodeSvg = L.nodes.map((n) => {
    const f = facts.get(n.id);
    const node = byId.get(n.id);
    const s = said(n.id, f);
    const cls = `cv-node${cycleOf.get(n.id) ? " cv-in-cyc" : ""}${node.change ? ` ${hxStroke(node.change)}` : ""}`;
    return `<a class="${cls}" href="${esc(hrefOf(n.id))}" data-focus="${esc(n.id)}" tabindex="0" aria-label="${esc(`${f.name}${cvAbout(node, true)}${s ? `: ${s}` : ""}`)}"><rect x="${(n.x - nw / 2).toFixed(1)}" y="${(n.y - 14).toFixed(1)}" width="${nw.toFixed(1)}" height="28" rx="6"/><text class="cv-l" x="${n.x.toFixed(1)}" y="${(n.y + 4.5).toFixed(1)}" text-anchor="middle" aria-hidden="true">${esc(cvFit(f.name, Math.floor(nw / 7.2)))}</text></a>`;
  }).join("");
  const bandSvg = bands ? bands.map((b, k) => `<text class="cv-band" x="6" y="${((k * h) / bands.length + 12).toFixed(1)}">${esc(b)}</text>`).join("") : "";
  const link = (id) => `<a href="${esc(hrefOf(id))}" data-focus="${esc(id)}">${esc(nameOf(id))}</a>`;
  const Noun = `${noun[0].toUpperCase()}${noun.slice(1)}`;
  const list = L.nodes.map((n) => {
    const f = facts.get(n.id);
    const node = byId.get(n.id);
    const outs = f.outs.length ? f.outs.map(([rel, es]) => `${CV_RELS[rel].out} ${es.map((e) => `${link(e.to)} ×${esc(fmtNum(e.weight))}${e.ghost ? " (not at the playhead)" : ""}`).join(", ")}`).join("; ") : esc(none(n.id));
    const cyc = f.selfOnly ? ` <span class="cv-cyc-t">${Noun} cycle: ${noun}s itself</span>` : f.others.length ? ` <span class="cv-cyc-t">${Noun} cycle with ${f.others.map(link).join(", ")}</span>` : "";
    const members = node.members?.length ? ` Members: ${esc(node.members.join(", "))}` : "";
    return `<li>${link(n.id)}${esc(cvAbout(node, false))}${outs ? ` ${outs}` : ""}${cyc}${members}</li>`;
  }).join("");
  const changes = nodes.some((n) => n.change) ? " A box's outline: solid, changed in range; dashed, removed in range; dotted, not yet added." : "";
  const ghostWords = ghosts ? (opts.graph ? " Faded dashed arrows: not there at the playhead." : " Faded dashed arrows: imports not there at the playhead.") : "";
  const defs = `<defs><marker id="cv-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z" class="cv-arrow"/></marker></defs>`;
  return `<figure class="cv-fig cv-map"><svg class="cv-svg" viewBox="0 0 ${w} ${h}" role="group" aria-label="${esc(label)}">${defs}${bandSvg}${edgeSvg}${nodeSvg}</svg><figcaption class="meta">${words.caption}${ghostWords}${changes}</figcaption><ul class="plain cv-list" aria-label="${esc(`${label}, as a list`)}">${list}</ul></figure>`;
}
