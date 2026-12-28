// The Map's layout (ARCH-11): an ordered (Hilbert) treemap of a nested tree in one fixed abstract box, so the
// window, the panel and the theme change only the scale, never where a file is. Children keep their order (path
// order) along a Hilbert curve: four or more split into quarters by weight, laid out up the left column and down
// the right, each quarter turned as the curve turns; two or three split along the longer side. A group keeps a
// header band for its name when it has room. The seed turns the whole picture in one of eight ways. After the source
// root come the entity roots (2.14, ARCH-36), in a column of their own at the right, every cell one area. Pure: the
// same tree and seed always give the same rectangles; the input is never written to. Names carry an hx prefix:
// the page bundle shares one scope.

/** The abstract box every Map is laid out in. */
export const HX_BOX = { w: 1000, h: 600 };

/** A node's weight: a leaf's own (positive and finite, else none), a group's its leaves' sum. */
const hxWeight = (n) => (n.children ? n.children.reduce((t, c) => t + hxWeight(c), 0) : Number.isFinite(n.weight) && n.weight > 0 ? n.weight : 0);

/**
 * A frame maps the unit square's (u, v) to the page: point = o + u·U + v·V, with U and V along the axes (a turn or
 * a mirror of the rectangle). The eight seeds are the square's eight symmetries.
 */
function hxFrame(r, seed) {
  const { x, y, w, h } = r;
  const frames = [
    { ox: x, oy: y + h, ux: w, uy: 0, vx: 0, vy: -h },
    { ox: x, oy: y, ux: 0, uy: h, vx: w, vy: 0 },
    { ox: x + w, oy: y, ux: -w, uy: 0, vx: 0, vy: h },
    { ox: x + w, oy: y + h, ux: 0, uy: -h, vx: -w, vy: 0 },
    { ox: x + w, oy: y + h, ux: -w, uy: 0, vx: 0, vy: -h },
    { ox: x, oy: y + h, ux: 0, uy: -h, vx: w, vy: 0 },
    { ox: x, oy: y, ux: w, uy: 0, vx: 0, vy: h },
    { ox: x + w, oy: y, ux: 0, uy: h, vx: -w, vy: 0 },
  ];
  return frames[((seed % 8) + 8) % 8];
}

/** The page rectangle of the frame's [u0, u1] × [v0, v1]. */
function hxRect(f, u0, u1, v0, v1) {
  const xs = [f.ox + u0 * f.ux + v0 * f.vx, f.ox + u1 * f.ux + v1 * f.vx];
  const ys = [f.oy + u0 * f.uy + v0 * f.vy, f.oy + u1 * f.uy + v1 * f.vy];
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.abs(xs[1] - xs[0]), h: Math.abs(ys[1] - ys[0]) };
}

/** The frame of [u0, u1] × [v0, v1], kept as it is ("same"), its axes swapped ("swap") or swapped and reversed ("back"). */
function hxSub(f, u0, u1, v0, v1, turn) {
  const o = (u, v) => ({ ox: f.ox + u * f.ux + v * f.vx, oy: f.oy + u * f.uy + v * f.vy });
  const U = { x: (u1 - u0) * f.ux, y: (u1 - u0) * f.uy };
  const V = { x: (v1 - v0) * f.vx, y: (v1 - v0) * f.vy };
  if (turn === "swap") return { ...o(u0, v0), ux: V.x, uy: V.y, vx: U.x, vy: U.y };
  if (turn === "back") return { ...o(u1, v1), ux: -V.x, uy: -V.y, vx: -U.x, vy: -U.y };
  return { ...o(u0, v0), ux: U.x, uy: U.y, vx: V.x, vy: V.y };
}

/** Where to cut `ws` (in order) into `k` runs of near-equal weight, each holding one at least: the k − 1 cut indices. */
function hxCuts(ws, k) {
  const total = ws.reduce((a, b) => a + b, 0);
  const cum = [0];
  for (const w of ws) cum.push(cum.at(-1) + w);
  const cuts = [];
  let from = 1;
  for (let j = 1; j < k; j++) {
    let best = from;
    for (let i = from; i <= ws.length - (k - j); i++) if (Math.abs(cum[i] - (total * j) / k) < Math.abs(cum[best] - (total * j) / k)) best = i;
    cuts.push(best);
    from = best + 1;
  }
  return cuts;
}

/** Lays `items` ([{ node, w }], in order) along the curve in frame `f`, calling `place(node, rect)` for each. */
function hxCurve(items, f, place) {
  if (items.length === 1) return place(items[0].node, hxRect(f, 0, 1, 0, 1));
  const sum = (xs) => xs.reduce((t, x) => t + x.w, 0);
  if (items.length < 4) {
    // Two or three: one cut along the longer side, the first run first along the curve.
    const [cut] = hxCuts(items.map((i) => i.w), 2);
    const a = items.slice(0, cut), b = items.slice(cut);
    const t = sum(a) / sum(items);
    const alongU = Math.hypot(f.ux, f.uy) >= Math.hypot(f.vx, f.vy);
    hxCurve(a, alongU ? hxSub(f, 0, t, 0, 1, "same") : hxSub(f, 0, 1, 0, t, "same"), place);
    hxCurve(b, alongU ? hxSub(f, t, 1, 0, 1, "same") : hxSub(f, 0, 1, t, 1, "same"), place);
    return;
  }
  const [c1, c2, c3] = hxCuts(items.map((i) => i.w), 4);
  const q = [items.slice(0, c1), items.slice(c1, c2), items.slice(c2, c3), items.slice(c3)];
  const [w0, w1, w2, w3] = q.map(sum);
  const a = (w0 + w1) / (w0 + w1 + w2 + w3);
  const b = w0 / (w0 + w1);
  const c = w3 / (w2 + w3);
  // The U: up the left column (q0 then q1), down the right (q2 then q3), each quarter turned to join the next.
  hxCurve(q[0], hxSub(f, 0, a, 0, b, "swap"), place);
  hxCurve(q[1], hxSub(f, 0, a, b, 1, "same"), place);
  hxCurve(q[2], hxSub(f, a, 1, c, 1, "same"), place);
  hxCurve(q[3], hxSub(f, a, 1, 0, c, "back"), place);
}

/**
 * Rectangles for a tree ({ key, weight } leaves; { key, children } groups) in `box` (its x and y 0 unless given), in curve and path order:
 * [{ key, parent, depth, leaf, order, header, x, y, w, h }], the root (the box) left out. opts: { seed, header,
 * pad }: a group is inset by `pad` (at most a quarter of its side) and keeps a `header` band above its children
 * when it is wide and tall enough. Leaves and groups without weight get no rectangle.
 */
export function hxLayout(root, box = HX_BOX, opts = {}) {
  const seed = opts.seed ?? 0;
  const head = opts.header ?? 0;
  const pad = opts.pad ?? 0;
  const out = [];
  const visit = (node, rect, depth, parent) => {
    const kids = (node.children ?? []).map((c) => ({ node: c, w: hxWeight(c) })).filter((c) => c.w > 0);
    if (!kids.length) return;
    hxCurve(kids, hxFrame(rect, depth ? 0 : seed), (child, r) => {
      const leaf = !child.children;
      const px = Math.min(pad, r.w / 4), py = Math.min(pad, r.h / 4);
      const header = !leaf && head > 0 && r.w >= 3 * head && r.h >= 2 * head + 2 * py;
      out.push({ key: child.key, parent, depth: depth + 1, leaf, order: out.length, header, ...r });
      if (!leaf) visit(child, { x: r.x + px, y: r.y + py + (header ? head : 0), w: r.w - 2 * px, h: r.h - 2 * py - (header ? head : 0) }, depth + 1, child.key);
    });
  };
  visit(root, { x: 0, y: 0, ...box }, 0, null);
  return out;
}

/** An entity cell's area in the box (ARCH-36): one unit, 40 by 30. */
export const HX_UNIT = 1200;
/** The share of the box's width the entity roots' column takes: one unit an entity, at least a tenth (so a few cells stay
 *  big enough to name; they grow alike) and at most half (past it they shrink alike). */
const HX_ENTITY_SHARE = { min: 0.1, max: 0.5 };
/**
 * The entity roots (ARCH-36), in order after the source root, the one table the layout, the renderer and the view read:
 * each root's name in a focus (`root`, its prefix `key`), its label, what it holds (one, many) and the kind a key it
 * lacks is taken for. 2.15's Infra (ARCH-41) holds its files, each holding its jobs, stages, services or resources.
 */
export const HX_ENTITY_ROOTS = [
  { root: "api", key: "api:", label: "API", one: "endpoint", many: "endpoints", kind: "endpoint" },
  { root: "db", key: "db:", label: "Data", one: "table", many: "tables", kind: "table" },
  { root: "ci", key: "ci:", label: "Infra", one: "infra file", many: "infra files", kind: "infra-file" },
];

/**
 * The boxes a Map with `n` entities is laid out in (ARCH-36): the source root's at the left, the entity roots' column at
 * the right (after it along the page), as wide as `n` units or the share's bounds; null with none (the whole box is the
 * source's). Every cell in the column has one area, fixed by `n`: given every entity of a range, fixed over it.
 */
export function hxEntityBoxes(n, box = HX_BOX) {
  if (!n) return null;
  const share = Math.min(HX_ENTITY_SHARE.max, Math.max(HX_ENTITY_SHARE.min, (n * HX_UNIT) / (box.w * box.h)));
  const w = box.w * share;
  return { source: { x: 0, y: 0, w: box.w - w, h: box.h }, entities: { x: box.w - w, y: 0, w, h: box.h } };
}

/**
 * The virtual roots (ARCH-36) laid out in the entity column: `api:` then `db:`, each holding its entities (`[{ key, root
 * }]`: the focus key and its root) as leaves of one weight in key order, each leaf carrying its entity, a root with none
 * left out. A root is as big as the entities it holds, whatever their change.
 */
export function hxEntityRoots(entities) {
  return HX_ENTITY_ROOTS.map(({ root, key }) => ({
    key,
    children: entities
      .filter((e) => e.root === root)
      .sort((a, b) => (a.key < b.key ? -1 : 1))
      .map((e) => ({ key: e.key, weight: 1, entity: e })),
  })).filter((r) => r.children.length);
}

/**
 * The entity column's rectangles as the Map draws them (ARCH-36): hxEntityRoots' roots stacked in `box`, api: above
 * db:, each the column's width, inset by `pad` with a `header` band always kept, and as tall as its cells need, so
 * every cell (laid out in its root by hxLayout) has the same area whichever root holds it. Rectangles as hxLayout's.
 */
export function hxEntityLayout(entities, box, opts = {}) {
  const head = opts.header ?? 0;
  const pad = opts.pad ?? 0;
  const roots = hxEntityRoots(entities);
  const room = box.w - 2 * pad;
  const cellH = (box.h - roots.length * (head + 2 * pad)) / entities.length;
  const out = [];
  let y = box.y;
  for (const root of roots) {
    const h = head + 2 * pad + root.children.length * cellH;
    out.push({ key: root.key, parent: null, depth: 1, leaf: false, order: 0, header: head > 0, x: box.x, y, w: box.w, h });
    const inner = hxLayout(root, { x: box.x + pad, y: y + pad + head, w: room, h: h - 2 * pad - head });
    out.push(...inner.map((r) => ({ ...r, parent: root.key, depth: 2 })));
    y += h;
  }
  return out.map((r, i) => ({ ...r, order: i }));
}
