// The Map's layout (ARCH-11; web/src/history/layout.js): an ordered (Hilbert) treemap of a nested tree in a fixed
// abstract box. Property tests over seeded random trees (mulberry32): no overlap, containment, area as weight,
// path order kept, the same input always the same picture, the input never written to.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HX_BOX, HX_ENTITY_ROOTS, HX_UNIT, hxEntityBoxes, hxEntityLayout, hxEntityRoots, hxLayout } from "../web/src/history/layout.js";
import { seeded } from "../src/improve/compare.ts";
import { cvRenderEntities } from "../web/src/code/map.js";
import { cvEntityOf } from "../web/src/code/view.js";

type Node = { key: string; weight?: number; children?: Node[] };
type Rect = { key: string; parent: string | null; depth: number; leaf: boolean; order: number; header?: boolean; x: number; y: number; w: number; h: number };
const EPS = 1e-6;

/** A random tree: groups of files (and some loose files), some groups nested, weights from 1 to 10,000. */
function randomTree(rnd: () => number, depth = 0, prefix = "r"): Node {
  const n = 1 + Math.floor(rnd() * (depth ? 9 : 7));
  const children: Node[] = [];
  for (let i = 0; i < n; i++) {
    const key = `${prefix}/${String(i).padStart(2, "0")}`;
    if (depth < 2 && rnd() < 0.4) children.push(randomTree(rnd, depth + 1, key));
    else children.push({ key, weight: 1 + Math.floor(rnd() ** 3 * 10_000) });
  }
  return { key: prefix, children };
}
const weightOf = (n: Node): number => n.weight ?? (n.children ?? []).reduce((t, c) => t + weightOf(c), 0);
const leaves = (n: Node): Node[] => (n.children ? n.children.flatMap(leaves) : [n]);
const inside = (a: Rect, b: { x: number; y: number; w: number; h: number }) => a.x >= b.x - EPS && a.y >= b.y - EPS && a.x + a.w <= b.x + b.w + EPS && a.y + a.h <= b.y + b.h + EPS;
const overlap = (a: Rect, b: Rect) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > EPS && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > EPS;

// @req ARCH-11
test("layout properties over 200 seeded random trees: no two siblings overlap, every rectangle is inside its parent and the box, leaves keep path order, areas stand as weights", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const tree = randomTree(seeded(seed));
    const rects = hxLayout(tree, HX_BOX) as Rect[];
    const byKey = new Map(rects.map((r) => [r.key, r]));
    assert.deepEqual(rects.filter((r) => r.leaf).map((r) => r.key), leaves(tree).map((l) => l.key), `seed ${seed}: leaves in path order`);
    assert.deepEqual(rects.map((r) => r.order), rects.map((_, i) => i));
    for (const r of rects) {
      assert.ok(inside(r, { x: 0, y: 0, ...HX_BOX }), `seed ${seed}: ${r.key} inside the box`);
      if (r.parent !== null) assert.ok(inside(r, byKey.get(r.parent)!), `seed ${seed}: ${r.key} inside ${r.parent}`);
    }
    const siblings = new Map<string | null, Rect[]>();
    for (const r of rects) siblings.set(r.parent, [...(siblings.get(r.parent) ?? []), r]);
    for (const group of siblings.values()) {
      for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) assert.ok(!overlap(group[i]!, group[j]!), `seed ${seed}: ${group[i]!.key} and ${group[j]!.key} overlap`);
      // Within one parent, each child's share of the area is its share of the weight.
      const area = group.reduce((t, r) => t + r.w * r.h, 0);
      const weights = group.map((r) => weightOf(find(tree, r.key)!));
      const total = weights.reduce((a, b) => a + b, 0);
      group.forEach((r, i) => assert.ok(Math.abs((r.w * r.h) / area - weights[i]! / total) < 1e-6, `seed ${seed}: ${r.key}'s area`));
    }
  }
});

const find = (n: Node, key: string): Node | null => (n.key === key ? n : (n.children ?? []).map((c) => find(c, key)).find(Boolean) ?? null);

// @req ARCH-11
test("the same tree and seed always give the same picture; another seed only turns it; the input is never written to", () => {
  const tree: Node = { key: "", children: [1, 2, 3, 4, 5].map((i) => randomTree(seeded(i), 1, `t${i}`)) };
  const frozen = structuredClone(tree);
  const once = hxLayout(tree, HX_BOX);
  assert.deepEqual(hxLayout(tree, HX_BOX), once);
  assert.deepEqual(tree, frozen, "never writes to its input");
  const turned = hxLayout(tree, HX_BOX, { seed: 3 }) as Rect[];
  assert.notDeepEqual(turned, once);
  assert.deepEqual(turned.map((r) => r.key), (once as Rect[]).map((r) => r.key), "the same cells, placed otherwise");
  assert.deepEqual(hxLayout(tree, HX_BOX, { seed: 11 }), turned, "seeds turn in eight ways");
});

// @req ARCH-11
test("four equal files follow the Hilbert curve's U: up the left, then down the right; a group keeps a header band for its name; weightless files and empty groups get no rectangle", () => {
  const four = hxLayout({ key: "", children: ["a", "b", "c", "d"].map((key) => ({ key, weight: 1 })) }, { w: 100, h: 100 }) as Rect[];
  assert.deepEqual(four.map((r) => [r.key, r.x, r.y, r.w, r.h]), [["a", 0, 50, 50, 50], ["b", 0, 0, 50, 50], ["c", 50, 0, 50, 50], ["d", 50, 50, 50, 50]]);
  const two = hxLayout({ key: "", children: [{ key: "a", weight: 3 }, { key: "b", weight: 1 }] }, { w: 200, h: 100 }) as Rect[];
  assert.deepEqual(two.map((r) => [r.key, r.x, r.y, r.w, r.h]), [["a", 0, 0, 150, 100], ["b", 150, 0, 50, 100]], "two split the longer side");
  const tall = hxLayout({ key: "", children: [{ key: "a", weight: 1 }, { key: "b", weight: 1 }] }, { w: 100, h: 200 }) as Rect[];
  assert.deepEqual(tall.map((r) => [r.key, r.y, r.h]), [["a", 100, 100], ["b", 0, 100]], "up, as the curve goes");
  const nested = hxLayout({ key: "", children: [{ key: "m", children: [{ key: "m/x", weight: 1 }] }, { key: "z", weight: 1 }] }, { w: 200, h: 100 }, { header: 16, pad: 2 }) as Rect[];
  const m = nested.find((r) => r.key === "m")!;
  const x = nested.find((r) => r.key === "m/x")!;
  assert.deepEqual([x.x - m.x, x.y - m.y, m.x + m.w - (x.x + x.w), m.y + m.h - (x.y + x.h)], [2, 18, 2, 2], "inset by the pad, and the header above");
  assert.deepEqual([m.depth, x.depth, x.parent, m.parent], [1, 2, "m", null]);
  const sliver = hxLayout({ key: "", children: [{ key: "m", children: [{ key: "m/x", weight: 1 }] }, { key: "z", weight: 400 }] }, { w: 200, h: 100 }, { header: 16, pad: 2 }) as Rect[];
  const sm = sliver.find((r) => r.key === "m")!;
  const sx = sliver.find((r) => r.key === "m/x")!;
  assert.equal(sx.y - sm.y, 2, "a group too small for its header gets only the pad");
  const none = hxLayout({ key: "", children: [{ key: "a", weight: 0 }, { key: "b", weight: Number.NaN }, { key: "g", children: [] }, { key: "c", weight: 2 }] }, { w: 10, h: 10 }) as Rect[];
  assert.deepEqual(none.map((r) => r.key), ["c"]);
  assert.deepEqual(hxLayout({ key: "", children: [] }, HX_BOX), []);
  assert.deepEqual(hxLayout({ key: "", weight: 5 }, { w: 10, h: 10 }), [], "the root itself is the box, never a cell");
});

const ent = (root: "api" | "db", key: string) => ({ key: `${root}:${key}`, root });
const areaOf = (rs: Rect[], key: string) => { const r = rs.find((x) => x.key === key)!; return r.w * r.h; };
/** The Map with entities: the source tree in its box, then the entity roots in theirs, as the Map lays them out. */
const withEntities = (files: Node[], list: { key: string; root: string }[]) => {
  const boxes = hxEntityBoxes(list.length)!;
  return [...hxLayout({ key: "", children: files }, boxes.source), ...hxLayout({ key: "", children: hxEntityRoots(list) }, boxes.entities)] as Rect[];
};

// @req ARCH-36
test("the entity roots: api: then db: come after the source root, in a column at the box's right; each entity a leaf of one weight in key order, so every cell has one area; the column one unit per entity, at least a tenth of the box (cells grow alike) and at most half (they shrink alike); an empty root is left out", () => {
  const files = [{ key: "src", children: [{ key: "src/a.ts", weight: 30_000 }, { key: "src/b.ts", weight: 90_000 }] }];
  const list = [ent("db", "sql:db.users"), ent("api", "POST /orders"), ent("api", "GET /users"), ent("db", "sql:db.orders")];
  const roots = hxEntityRoots(list);
  assert.deepEqual(roots.map((r) => [r.key, r.children.map((c: { key: string }) => c.key)]), [["api:", ["api:GET /users", "api:POST /orders"]], ["db:", ["db:sql:db.orders", "db:sql:db.users"]]], "api: then db:, each in key order");
  assert.equal(roots[0]!.children[0]!.entity, list[2], "each leaf carries its entity");
  const rects = withEntities(files, list);
  assert.deepEqual(rects.filter((r) => r.depth === 1).map((r) => r.key), ["src", "api:", "db:"], "after the source root, in that order");
  const area = HX_BOX.w * HX_BOX.h;
  const cells = list.map((e) => areaOf(rects, e.key));
  for (const a of cells) assert.ok(Math.abs(a - area / 10 / 4) < 1e-6, `a tenth of the box shared alike: ${a}`);
  const col = hxEntityBoxes(4)!;
  assert.deepEqual(col, { source: { x: 0, y: 0, w: 900, h: 600 }, entities: { x: 900, y: 0, w: 100, h: 600 } }, "the column at the right, the source beside it");
  assert.ok(rects.filter((r) => r.depth === 1 && r.key === "src").every((r) => r.x + r.w <= 900 + EPS), "the source stays in its box");
  assert.deepEqual(hxEntityRoots([ent("db", "x")]).map((r) => r.key), ["db:"], "a root with no entity is left out");
  assert.deepEqual([hxEntityRoots([]), hxEntityBoxes(0)], [[], null], "no entities: no column");
  // One unit each once a tenth is too little; past half the box the cells shrink alike.
  const unit = Array.from({ length: 100 }, (_, i) => ent("api", `GET /r${String(i).padStart(3, "0")}`));
  assert.ok(Math.abs(hxEntityBoxes(100)!.entities.w * HX_BOX.h - 100 * HX_UNIT) < 1e-6, "a hundred units");
  const many = Array.from({ length: 400 }, (_, i) => ent("api", `GET /r${String(i).padStart(3, "0")}`));
  const big = withEntities(files, many);
  assert.ok(Math.abs(areaOf(big, "api:") - area / 2) < 1e-6, "the roots at most half the box");
  const sizes = many.map((e) => areaOf(big, e.key));
  assert.ok(Math.max(...sizes) - Math.min(...sizes) < 1e-6, "every cell the same");
  assert.equal(unit.length, 100);
});

// @req ARCH-36
test("an entity root's size depends only on how many entities the Map holds over the range: the same list gives the same rectangles whatever each one's change, so the playhead moves nothing", () => {
  const files = [{ key: "src/a.ts", weight: 50_000 }];
  const list = [ent("api", "GET /a"), ent("api", "GET /b"), ent("db", "t")];
  const at = (changes: (string | null)[]) => withEntities(files, list.map((e, i) => ({ ...e, change: changes[i] })));
  assert.deepEqual(at(["removed", "added", null]), at([null, "later", "modified"]));
});

// @req ARCH-36
test("the entity column as the Map draws it, each root with its header band and inset: api: above db:, each the column's width and as tall as its cells need, so every cell has the same area whichever root holds it; a header always kept", () => {
  const list = [ent("api", "GET /a"), ent("api", "GET /b"), ent("db", "t"), ent("api", "GET /c")];
  const box = { x: 900, y: 0, w: 100, h: 600 };
  const rects = hxEntityLayout(list, box, { header: 18, pad: 3 }) as Rect[];
  const roots = rects.filter((r) => r.depth === 1);
  assert.deepEqual(roots.map((r) => [r.key, r.x, r.w, r.header, r.parent]), [["api:", 900, 100, true, null], ["db:", 900, 100, true, null]]);
  assert.ok(Math.abs(roots[0]!.y) < EPS && Math.abs(roots[1]!.y - roots[0]!.h) < EPS && Math.abs(roots[1]!.y + roots[1]!.h - 600) < EPS, "api: above db:, the column filled");
  const cells = rects.filter((r) => r.depth === 2);
  assert.deepEqual(cells.map((r) => [r.key, r.parent, r.leaf]), [["api:GET /a", "api:", true], ["api:GET /b", "api:", true], ["api:GET /c", "api:", true], ["db:t", "db:", true]]);
  const areas = cells.map((r) => r.w * r.h);
  assert.ok(Math.max(...areas) - Math.min(...areas) < EPS, `one area: ${areas.join(", ")}`);
  for (const c of cells) { const p = roots.find((r) => r.key === c.parent)!; assert.ok(c.y >= p.y + 18 + 3 - EPS && c.x >= p.x + 3 - EPS && c.x + c.w <= p.x + p.w - 3 + EPS, "inside its root's inset, under its header"); }
  assert.deepEqual(rects.map((r) => r.order), rects.map((_, i) => i));
  assert.deepEqual(hxEntityLayout([], box, {}), []);
  const bare = hxEntityLayout(list, box) as Rect[];
  assert.ok(bare.filter((r) => r.depth === 2).every((r) => Math.abs(r.w * r.h - 15_000) < EPS), "no header or inset: the column shared alike");
});

// @req ARCH-36
test("one table of entity roots: their order, focus prefix, name and what they hold, which the layout, the focus reader and the empty level all read", () => {
  assert.deepEqual(HX_ENTITY_ROOTS.map((r) => [r.root, r.key, r.label, r.one, r.many, r.kind]), [["api", "api:", "API", "endpoint", "endpoints", "endpoint"], ["db", "db:", "Data", "table", "tables", "table"], ["ci", "ci:", "Infra", "infra file", "infra files", "infra-file"]]);
  const list = HX_ENTITY_ROOTS.flatMap((r) => [{ key: `${r.key}b`, root: r.root }, { key: `${r.key}a`, root: r.root }]).reverse();
  assert.deepEqual(hxEntityRoots(list).map((r) => [r.key, r.children.map((c: { key: string }) => c.key)]), HX_ENTITY_ROOTS.map((r) => [r.key, [`${r.key}a`, `${r.key}b`]]));
  for (const r of HX_ENTITY_ROOTS) {
    assert.deepEqual(cvEntityOf(`${r.key}x`), { root: r.root, key: "x" });
    assert.match(cvRenderEntities([], { focus: r.key, level: "module", href: (f: string) => `#${f}` }), new RegExp(`No ${r.many} to draw here`));
  }
});
