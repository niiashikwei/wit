// SOLID L and I in History (ARCH-30): the one join (design-proxies.ts) run over each file's stored solid-l and solid-i
// reads at A, at B and at the commits a bisection needs to find the commit that introduced (or fixed) each flag; each a
// state flag, "likely", in the Design section, with its evidence sentence. A real repository, scanned and folded as
// the filler does.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rangeItems, shownAt } from "../src/analyze/history/answer.ts";
import { joinsAt, proxyItems } from "../src/analyze/history/proxies.ts";
import { sectionOf } from "../src/analyze/history/summary.ts";
import { openStore } from "../src/core/store.ts";
import { foldAll, prepared } from "./history-helpers.ts";
import { HOUR, Repo } from "./sdlc-helpers.ts";

const T = Date.UTC(2026, 5, 1);
const RECT = "export class Rectangle {\n  setWidth(w: number) {\n    this.w = w;\n  }\n}\n";
const SQUARE = (body: string) => `export class Square extends Rectangle {\n  setWidth(w: number) {\n    ${body}\n  }\n}\n`;
const STORE = "export interface Store {\n  get(k: string): string;\n  put(k: string, v: string): void;\n}\n";
const CACHE = 'export class Cache implements Store {\n  get(k: string) {\n    const v = this.m.get(k);\n    return v ?? "";\n  }\n  put(k: string, v: string) {\n    throw new Error("Not implemented");\n  }\n}\n';

/** c0 the bases, c1 an L flag, c2 an I flag, c3 L fixed, c4 nothing of either (a README), c5 the cache moved. */
async function seeded() {
  const r = new Repo();
  const c = [
    r.commit("feat: bases", { "src/shapes/rectangle.ts": RECT, "src/store/store.ts": STORE }, T),
    r.commit("feat: square", { "src/shapes/square.ts": SQUARE('throw new Error("Not implemented");') }, T + HOUR),
    r.commit("feat: cache", { "src/store/cache.ts": CACHE }, T + 2 * HOUR),
    r.commit("fix: square", { "src/shapes/square.ts": SQUARE("this.w = this.h = w;") }, T + 3 * HOUR),
    r.commit("docs: readme", { "README.md": "# x\n" }, T + 4 * HOUR),
  ];
  r.git("mv", "src/store/cache.ts", "src/store/lru.ts");
  c.push(r.commit("refactor: move the cache", {}, T + 5 * HOUR));
  const h = await prepared(r.root);
  const pos = (sha: string) => (h.prepare("select pos from commits_pos where sha = ?").get(sha) as { pos: number }).pos;
  return { r, h, c, pos, store: openStore(":memory:") };
}

const L = "Square.setWidth refuses what its base Rectangle implements";
const I = "Cache stubs put of Store while it implements get";
const view = (items: ReturnType<typeof rangeItems>) =>
  items.filter((f) => f.family.startsWith("solid-")).map((f) => [f.family, f.class, f.blame, f.commit?.sha.slice(0, 7) ?? null, f.subjects.join(","), f.evidence, f.source, f.confidence, f.event]);

// @req ARCH-30
test("L and I in History: introduced, fixed and carried by the join at A and B, each blamed on the commit a bisection finds, with its file, evidence sentence, source proxy and confidence likely, in the Design section", async () => {
  const { r, h, c, pos, store } = await seeded();
  foldAll(h, r.root, pos(c[0]!), pos(c[5]!));
  const s = { history: h, store, root: r.root };
  const at = (a: number, b: number) => view(rangeItems(s, { from: pos(c[a]!), to: pos(c[b]!) }, { reading: false }));
  const sha = (i: number) => c[i]!.slice(0, 7);
  assert.deepEqual(at(0, 2), [
    ["solid-l", "introduced", "exact", sha(1), "src/shapes/square.ts", L, "proxy", "likely", false],
    ["solid-i", "introduced", "exact", sha(2), "src/store/cache.ts", I, "proxy", "likely", false],
  ], "each introduced in the commit that made it");
  assert.deepEqual(at(1, 4), [
    ["solid-i", "introduced", "exact", sha(2), "src/store/cache.ts", I, "proxy", "likely", false],
    ["solid-l", "fixed", "exact", sha(3), "src/shapes/square.ts", L, "proxy", "likely", false],
  ], "L fixed in the commit that fixed it, named by its file at A");
  assert.deepEqual(at(2, 5), [["solid-i", "carried", "exact", sha(2), "src/store/lru.ts", I, "proxy", "likely", false], ["solid-l", "fixed", "exact", sha(3), "src/shapes/square.ts", L, "proxy", "likely", false]], "carried: blamed below A, its file at B after the move; the fid follows the key, so a move is no fix");
  assert.deepEqual(at(3, 5).map((x) => x.slice(0, 3)), [["solid-i", "carried", "exact"]]);
  assert.deepEqual(at(0, 0), [], "an empty range: nothing");
  const spent = proxyItems(s, { from: pos(c[1]!), to: pos(c[4]!) }, { reading: false, joins: 0 }, shownAt(s)).map((f) => [f.family, f.class, f.blame, f.commit!.sha, f.stopped, f.horizon, f.progress]);
  assert.deepEqual(spent, [["solid-i", "introduced", "bounded", c[4], "joins", undefined, undefined], ["solid-l", "fixed", "bounded", c[4], "joins", undefined, undefined]], "with no joins to spare, each is bounded at B because the search stopped (the history is read, so no read progress and no horizon)");
  assert.equal(sectionOf("solid-l"), "design");
  assert.equal(sectionOf("solid-i"), "design");
  const items = rangeItems(s, { from: pos(c[0]!), to: pos(c[2]!) }, { reading: false }).filter((f) => f.family.startsWith("solid-"));
  assert.equal(new Set(items.map((f) => f.fid)).size, 2, "one fid each");
  assert.deepEqual(items.map((f) => [f.rule, f.severity]), [["solid-l", 1], ["solid-i", 1]]);
});

// @req ARCH-30
test("a flag carried from the fold's base is bounded at it, or exact when the base is History's first commit; nothing before the fold reaches B; the joins are kept per commit", async () => {
  const { r, h, c, pos, store } = await seeded();
  foldAll(h, r.root, pos(c[2]!), pos(c[5]!));
  const s = { history: h, store, root: r.root };
  const [carried] = proxyItems(s, { from: pos(c[3]!), to: pos(c[5]!) }, { reading: true }, shownAt(s));
  assert.deepEqual([carried!.class, carried!.blame, carried!.commit!.sha, carried!.horizon, carried!.progress], ["carried", "bounded", c[2], false, { k: 33, reading: true }], "at or before the base: of the history from A down, a third is read");
  // A flag there at History's first commit: introduced in it, exactly.
  const g = new Repo();
  // A vendored copy's flag is none: History's code is never vendored.
  const d = [g.commit("feat: shapes", { "src/rect.ts": RECT, "src/square.ts": SQUARE("// later"), "vendor/lib/sq.ts": "export class Sq extends Rectangle {\n  setWidth(w: number) {}\n}\n" }, T), g.commit("docs: readme", { "README.md": "# x\n" }, T + HOUR), g.commit("docs: more", { "README.md": "# y\n" }, T + 2 * HOUR)];
  const gh = await prepared(g.root);
  const gpos = (sha: string) => (gh.prepare("select pos from commits_pos where sha = ?").get(sha) as { pos: number }).pos;
  foldAll(gh, g.root, gpos(d[0]!), gpos(d[1]!));
  const one = joinsAt(gh, 1);
  const kept = one(gpos(d[0]!));
  one(gpos(d[1]!));
  assert.notEqual(one(gpos(d[0]!)), kept, "past its most kept, the oldest join is read again");
  const gs = { history: gh, store, root: g.root };
  assert.deepEqual(proxyItems(gs, { from: gpos(d[0]!), to: gpos(d[1]!) }, { reading: false }, shownAt(gs)).map((f) => [f.class, f.blame, f.commit?.sha, f.evidence]), [["carried", "exact", d[0], "Square.setWidth is empty where its base Rectangle implements it"]]);
  assert.deepEqual(proxyItems(gs, { from: gpos(d[0]!), to: gpos(d[2]!) }, { reading: false }, shownAt(gs)), [], "B not folded yet: none");
  const joins = joinsAt(h);
  assert.equal(joins(pos(c[5]!)), joins(pos(c[5]!)), "a commit's join is read once");
  assert.deepEqual([...joins(pos(c[5]!)).values()].map((f) => [f.family, f.path]), [["solid-i", "src/store/lru.ts"]]);
  assert.deepEqual(proxyItems({ history: (await prepared(r.root)) }, { from: 0, to: 1 }, { reading: false }, shownAt(s)), [], "no fold: none");
});
