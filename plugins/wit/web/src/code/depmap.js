// The Code view's layered dependency map (ARCH-11): import cycles collapsed with Tarjan's strongly
// connected components, layers by the longest path through what is left (importers above what they
// import), order in a layer by barycentre over a few sweeps, and the edges inside a cycle drawn
// apart, curved and labelled. Pure: ids and edges in, positions and an SVG string out; every string
// escaped, the input never written to. Names carry a cv prefix: the page bundle shares one scope.
import { esc, fmtNum } from "../format.js";
import { cvFit, cvName } from "./treemap.js";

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
  const out = es.map((e) => ({ ...cvEdgePath(e, at, compOf, rowH), ...(e.ghost ? { ghost: true } : {}) }));
  return { nodes, edges: out, layers };
}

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

/** What a node imports, what imports it and its cycle, in words (its accessible name and its line in the list). */
function cvNodeFacts(id, edges, nameOf, cycle) {
  const outs = edges.filter((e) => e.from === id);
  const ins = edges.filter((e) => e.to === id && e.from !== id);
  const others = cycle ? cycle.filter((m) => m !== id) : [];
  return { outs, ins, others, selfOnly: !!cycle && !others.length, name: nameOf(id) };
}

/**
 * The dependency map of modules or files (ModuleNode-like { path, name }[]) and their edges: opts
 * { href(path), label, box }. Nodes are focusable links named with what they import, what imports
 * them and their cycle; arrows point at what is imported; edges inside a cycle curve apart, labelled
 * with their import statements. The list under it says the same. In History (ARCH-29) the edges are the range's union:
 * a ghosted one (not there at the playhead) is drawn faded and dashed and said so, and cycles are those at the playhead.
 */
export function cvRenderDepMap(nodes, edges, opts) {
  const label = opts.label ?? "Dependency map";
  if (!nodes.length) return `<figure class="cv-fig cv-map"><p class="meta">Nothing to draw yet.</p></figure>`;
  const ids = nodes.map((n) => n.path);
  const byId = new Map(nodes.map((n) => [n.path, n]));
  const nameOf = (id) => cvName(byId.get(id));
  const w = opts.box?.w ?? 720;
  const rough = cvLayered(ids, edges, { w, h: 96 });
  const h = opts.box?.h ?? Math.max(120, rough.layers * 96);
  const L = cvLayered(ids, edges, { w, h });
  // In History the layout is the range's union (ghosted edges among it), and the cycles are those of the edges there at the playhead.
  const ghosts = edges.some((e) => e.ghost);
  const C = ghosts ? cvLayered(ids, edges.filter((e) => !e.ghost), { w, h }) : L;
  const cycleOf = new Map(C.nodes.map((n) => [n.id, n.cycle]));
  const cyclicAt = new Set(C.edges.filter((e) => e.cyclic).map((e) => `${e.from}\0${e.to}`));
  const widest = Math.max(...Array.from({ length: L.layers }, (_, k) => L.nodes.filter((n) => n.layer === k).length));
  const nw = Math.max(36, Math.min(150, w / widest - 10));
  const facts = new Map(L.nodes.map((n) => [n.id, cvNodeFacts(n.id, L.edges, nameOf, cycleOf.get(n.id))]));
  const away = (e) => (e.ghost ? ", not at the playhead" : "");
  const said = (f) => [
    f.outs.length ? `imports ${f.outs.map((e) => `${nameOf(e.to)} (${fmtNum(e.weight)}${away(e)})`).join(", ")}` : "imports nothing",
    f.ins.length ? `imported by ${f.ins.map((e) => nameOf(e.from)).join(", ")}` : "",
    f.selfOnly ? "imports itself" : f.others.length ? `in an import cycle with ${f.others.map(nameOf).join(", ")}` : "",
  ].filter(Boolean).join("; ");
  const edgeSvg = L.edges.map((e) => (cyclicAt.has(`${e.from}\0${e.to}`)
    ? `<g class="cv-edge cv-cyc"><path d="${e.d}" marker-end="url(#cv-arrow)"/><text class="cv-el" x="${e.lx.toFixed(1)}" y="${e.ly.toFixed(1)}" text-anchor="middle" aria-hidden="true">cycle ×${esc(fmtNum(e.weight))}</text></g>`
    : `<path class="cv-edge${e.ghost ? " cv-ghost" : ""}" d="${e.d}" marker-end="url(#cv-arrow)" stroke-width="${Math.min(4, 1 + Math.log2(Math.max(1, e.weight))).toFixed(1)}"/>`)).join("");
  const nodeSvg = L.nodes.map((n) => {
    const f = facts.get(n.id);
    return `<a class="cv-node${cycleOf.get(n.id) ? " cv-in-cyc" : ""}" href="${esc(opts.href(n.id))}" data-focus="${esc(n.id)}" tabindex="0" aria-label="${esc(`${f.name}: ${said(f)}`)}"><rect x="${(n.x - nw / 2).toFixed(1)}" y="${(n.y - 14).toFixed(1)}" width="${nw.toFixed(1)}" height="28" rx="6"/><text class="cv-l" x="${n.x.toFixed(1)}" y="${(n.y + 4.5).toFixed(1)}" text-anchor="middle" aria-hidden="true">${esc(cvFit(f.name, Math.floor(nw / 7.2)))}</text></a>`;
  }).join("");
  const link = (id) => `<a href="${esc(opts.href(id))}" data-focus="${esc(id)}">${esc(nameOf(id))}</a>`;
  const list = L.nodes.map((n) => {
    const f = facts.get(n.id);
    const imports = f.outs.length ? `imports ${f.outs.map((e) => `${link(e.to)} ×${esc(fmtNum(e.weight))}${e.ghost ? " (not at the playhead)" : ""}`).join(", ")}` : "imports nothing";
    const cyc = f.selfOnly ? ` <span class="cv-cyc-t">Import cycle: imports itself</span>` : f.others.length ? ` <span class="cv-cyc-t">Import cycle with ${f.others.map(link).join(", ")}</span>` : "";
    return `<li>${link(n.id)} ${imports}${cyc}</li>`;
  }).join("");
  const defs = `<defs><marker id="cv-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z" class="cv-arrow"/></marker></defs>`;
  return `<figure class="cv-fig cv-map"><svg class="cv-svg" viewBox="0 0 ${w} ${h}" role="group" aria-label="${esc(label)}">${defs}${edgeSvg}${nodeSvg}</svg><figcaption class="meta">Importers above what they import; an arrow points at what is imported. Dashed curves are imports inside a cycle.${ghosts ? " Faded dashed arrows: imports not there at the playhead." : ""}</figcaption><ul class="plain cv-list" aria-label="${esc(`${label}, as a list`)}">${list}</ul></figure>`;
}
