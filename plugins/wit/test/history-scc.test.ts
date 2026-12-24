// History's strongly connected components, kept incrementally as the fold opens and closes edges
// (ARCH-26): an added edge merges the components on the cycles it closes; a removed one re-runs only
// its own component; each update says which cyclic components died and which were born. A component
// that changes inherits the fid of its one-to-one predecessor with the highest Jaccard (≥ 0.5) over
// its member file lineages; a new one gets none (the fold names it afresh).
import assert from "node:assert/strict";
import { test } from "node:test";
import { cyclesOf, type Graph } from "../src/analyze/architecture.ts";
import { inherit, sccIndex } from "../src/analyze/history/scc.ts";

const key = (members: number[]) => [...members].sort((a, b) => a - b).join(",");
/** The cyclic components of an edge set, from scratch (Tarjan), each as its sorted members. */
function truth(edges: Set<string>): string[] {
  const g: Graph = new Map();
  for (const e of edges) {
    const [a, b] = e.split(">");
    const out = g.get(a!) ?? g.set(a!, new Map()).get(a!)!;
    out.set(b!, 1);
  }
  return cyclesOf(g).map((c) => key(c.members.map(Number))).sort();
}
const now = (ix: ReturnType<typeof sccIndex<number>>) => ix.cyclic().map((c) => key(c.members)).sort();
/** A seeded generator, so a failure is the same every run. */
function random(seed: number) {
  let s = seed;
  return () => ((s = (s * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31);
}

// @req ARCH-26
test("the incremental components equal Tarjan's from scratch after every update of a long random history of edges added and removed, a few or many at once", () => {
  const rnd = random(7);
  const edges = new Set<string>();
  const ix = sccIndex<number>([]);
  for (let step = 0; step < 400; step++) {
    const opened: [number, number][] = [];
    const closed: [number, number][] = [];
    // Mostly small commits, now and then a big one (a whole folder).
    const n = step % 50 === 49 ? 900 : 1 + Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) {
      const a = Math.floor(rnd() * 40);
      const b = Math.floor(rnd() * 40);
      const e = `${a}>${b}`;
      if (a === b || opened.some(([x, y]) => x === a && y === b) || closed.some(([x, y]) => x === a && y === b)) continue;
      if (edges.has(e) && rnd() < 0.5) {
        edges.delete(e);
        closed.push([a, b]);
      } else if (!edges.has(e)) {
        edges.add(e);
        opened.push([a, b]);
      }
    }
    const before = new Set(now(ix));
    const ids = new Map(ix.cyclic().map((c) => [key(c.members), c.id]));
    const { died, born } = ix.update(opened, closed);
    const after = new Set(now(ix));
    // A component with the same members after the update is the same component: it keeps its id.
    for (const c of ix.cyclic()) if (ids.has(key(c.members))) assert.equal(c.id, ids.get(key(c.members)), `${key(c.members)} keeps its id at ${step}`);
    assert.deepEqual([...after].sort(), truth(edges), `after step ${step}`);
    // What it says changed is exactly what did.
    assert.deepEqual(died.map((c) => key(c.members)).sort(), [...before].filter((k) => !after.has(k)).sort(), `died at ${step}`);
    assert.deepEqual(born.map((c) => key(c.members)).sort(), [...after].filter((k) => !before.has(k)).sort(), `born at ${step}`);
  }
});

// @req ARCH-26
test("an index built over a graph's edges at once holds its cycles; an edge inside a component or one closing no cycle changes nothing; each component keeps its id until it changes, an edge removed inside it too", () => {
  const ix = sccIndex<string>([["a", "b"], ["b", "a"], ["c", "d"]]);
  assert.deepEqual(ix.cyclic().map((c) => c.members), [["a", "b"]]);
  const id = ix.cyclic()[0]!.id;
  assert.deepEqual(ix.update([["a", "c"], ["d", "e"]], []), { died: [], born: [] }, "no cycle closed");
  assert.deepEqual(ix.update([], [["c", "d"]]), { died: [], born: [] }, "an edge between components");
  const grown = ix.update([["c", "a"]], []);
  assert.deepEqual(grown.died.map((c) => c.members), [["a", "b"]]);
  assert.deepEqual(grown.born.map((c) => c.members), [["a", "b", "c"]]);
  assert.notEqual(grown.born[0]!.id, id);
  assert.deepEqual(ix.update([["b", "c"]], []), { died: [], born: [] }, "inside a component");
  const held = ix.cyclic()[0]!.id;
  assert.deepEqual(ix.update([], [["b", "c"]]), { died: [], born: [] }, "removed inside it, the component still holds");
  assert.equal(ix.cyclic()[0]!.id, held, "and keeps its id, so a fid kept by it is found when it later ends");
  // Removed and added back in one update: nothing to say.
  assert.deepEqual(ix.update([["b", "a"]], [["b", "a"]]), { died: [], born: [] });
  const split = ix.update([], [["c", "a"]]);
  assert.deepEqual([split.died.map((c) => c.members), split.born.map((c) => c.members)], [[["a", "b", "c"]], [["a", "b"]]]);
  assert.deepEqual([[...ix.outOf("a")].sort(), [...ix.intoOf("a")], [...ix.outOf("z")], [...ix.intoOf("z")]], [["b", "c"], ["b"], [], []], "each node's edges, out and in");
});

// @req ARCH-26
test("a changed component inherits the fid of its one-to-one predecessor with the highest Jaccard of at least 0.5, best first; a tie goes to the predecessor named first; the rest are new", () => {
  // Grown: {1,2} → {1,2,3} is 2/3.
  assert.deepEqual(inherit([{ fid: "A", members: [1, 2] }], [[1, 2, 3]]), ["A"]);
  // Split: the larger part keeps it, the other is new.
  assert.deepEqual(inherit([{ fid: "A", members: [1, 2, 3, 4, 5] }], [[1, 2], [3, 4, 5]]), [null, "A"]);
  // Merged: the one sharing more survives; the other ends.
  assert.deepEqual(inherit([{ fid: "A", members: [1, 2] }, { fid: "B", members: [3, 4, 5] }], [[1, 2, 3, 4, 5]]), ["B"]);
  // Below 0.5: a new component.
  assert.deepEqual(inherit([{ fid: "A", members: [1, 2, 3] }], [[3, 4, 5, 6]]), [null]);
  // At exactly 0.5 it inherits.
  assert.deepEqual(inherit([{ fid: "A", members: [1, 2] }], [[1, 2, 3, 4]]), ["A"]);
  // A tie: the predecessor whose fid sorts first takes the best, one-to-one.
  assert.deepEqual(inherit([{ fid: "B", members: [1, 2] }, { fid: "A", members: [1, 2] }], [[1, 2], [1, 2, 9]]), ["A", "B"]);
  assert.deepEqual(inherit([{ fid: "A", members: [1, 2] }], [[1, 2], [2, 1]]), ["A", null], "and then to the born component listed first");
  assert.deepEqual(inherit([], [[1, 2]]), [null]);
});
