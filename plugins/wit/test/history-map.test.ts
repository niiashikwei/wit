// The Map through time (ARCH-29, ARCH-26; src/analyze/history/map.ts): at the playhead C of a range (A, B], each file's
// change in (A, C] (modified, added, renamed from, removed, moved to, or not there until later in the range), the files
// of the range that HEAD doesn't have (they keep their place in the layout), the flags held at C classified over (A, C]
// with their blame, source and AI mark, the flags fixed in (A, C], and the range's import edges with whether each is
// there at C. Read from history.db, on a temp repo filled and folded.
import assert from "node:assert/strict";
import { test } from "node:test";
import { entityGraphs } from "../src/analyze/history/graph.ts";
import { historyGraphFacts } from "../src/analyze/history/graph-read.ts";
import { mapAt, mapEntities, packCommits } from "../src/analyze/history/map.ts";
import { openHistory } from "../src/core/history.ts";
import type { RangeItem } from "../src/analyze/history/summary.ts";
import { openStore } from "../src/core/store.ts";
import { MAP_MAX_BYTES } from "../src/collect/headtree.ts";
import { foldAll, prepared } from "./history-helpers.ts";
import { HOUR, Repo } from "./sdlc-helpers.ts";

const T = Date.UTC(2026, 6, 1);
const imp = (to: string) => `import { v as w } from "./${to}";\nexport const v = w;\n`;

/** c0: a imports b, c and old; c1: b imports a (a cycle); c2: old renamed new, c removed; c3: d added, b stops importing a (the cycle fixed); c4: a changed. */
async function repo() {
  const r = new Repo();
  const c = [
    r.commit("feat: start", { "src/a.ts": imp("b.ts"), "src/b.ts": "export const v = 1;\n", "src/c.ts": "export const v = 2;\n", "src/old.ts": "export const v = 3;\n", "package-lock.json": "{}\n" }, T),
    r.commit("feat: b reads a", { "src/b.ts": imp("a.ts") }, T + HOUR),
  ];
  r.git("mv", "src/old.ts", "src/new.ts");
  r.git("rm", "-q", "src/c.ts");
  c.push(r.commit("chore: tidy", {}, T + 2 * HOUR));
  c.push(r.commit("feat: d; b alone again", { "src/d.ts": "export const v = 4;\n", "src/b.ts": "export const v = 5;\n" }, T + 3 * HOUR));
  c.push(r.commit("feat: a grows", { "src/a.ts": `${imp("b.ts")}export const more = 1;\n` }, T + 4 * HOUR));
  const h = await prepared(r.root);
  const pos = (sha: string) => (h.prepare("select pos from commits_pos where sha = ?").get(sha) as { pos: number }).pos;
  const p = c.map(pos);
  foldAll(h, r.root, p[0]!, p[4]!);
  return { r, h, c, p, s: { history: h, store: openStore(":memory:"), root: r.root } };
}

// @req ARCH-29 ARCH-26
test("the Map at the playhead: each file's change in (A, C], the range's files HEAD doesn't have with their bytes, the flags held at C classified over (A, C] and those fixed there, and the range's edges with whether each is there at C", async () => {
  const { c, p, s } = await repo();
  const at2 = mapAt(s, { from: p[0]!, to: p[4]!, at: p[2]!, b0: p[4]! }, { cap: MAP_MAX_BYTES, reading: false });
  assert.deepEqual(at2.changes, [
    { path: "src/b.ts", change: "modified" },
    { path: "src/c.ts", change: "removed" },
    { path: "src/d.ts", change: "later" },
    { path: "src/new.ts", change: "renamed", from: "src/old.ts" },
    { path: "src/old.ts", change: "moved", to: "src/new.ts" },
  ], "a, changed only at c4, isn't changed yet; the lockfile isn't on the Map");
  assert.deepEqual(at2.extra, [{ path: "src/c.ts", bytes: 20 }, { path: "src/old.ts", bytes: 20 }], "the files of the range HEAD doesn't have, by path");
  const said = (f: RangeItem) => [f.class, f.family, [...f.subjects].sort().join(","), f.blame, f.commit?.sha, f.source, f.confidence];
  assert.deepEqual(at2.flags.map(said), [["introduced", "cycles", "src/a.ts,src/b.ts", "exact", c[1], "observed", "certain"], ["introduced", "tdd", "src/b.ts", "exact", c[1], "proxy", "likely"]], "the cycle b's import made, and c1's code changed with no test (an event, its own source)");
  assert.equal(at2.flags[0]!.commit!.attribution.label, "no AI mark");
  assert.deepEqual(at2.fixed, []);
  assert.deepEqual(at2.edges, [["src/a.ts", "src/b.ts", true], ["src/b.ts", "src/a.ts", true]], "the range's edges, each there at c2");
  const at4 = mapAt(s, { from: p[0]!, to: p[4]!, at: p[4]!, b0: p[4]! }, { cap: MAP_MAX_BYTES, reading: false });
  assert.deepEqual(at4.changes.map((x) => `${x.change} ${x.path}`), ["modified src/a.ts", "modified src/b.ts", "removed src/c.ts", "added src/d.ts", "renamed src/new.ts", "moved src/old.ts"]);
  assert.deepEqual([at4.flags.filter((f) => !f.event), at4.fixed], [[], []], "the cycle, introduced and fixed inside (A, C]: neither held at A nor at C");
  assert.deepEqual(at4.flags.map((f) => `${f.family} ${f.subjects.join(",")} ${f.commit?.sha}`), [`tdd src/b.ts ${c[1]}`, `tdd src/b.ts,src/d.ts ${c[3]}`, `tdd src/a.ts ${c[4]}`], "the events of (A, C]");
  assert.deepEqual(at4.edges, [["src/a.ts", "src/b.ts", true], ["src/b.ts", "src/a.ts", false]], "b's import of a is gone by c4: ghosted, not removed");
  // ARCH-39: the entity graphs at the playhead, from the range's facts (this repo has no endpoint, table or role: empty).
  assert.deepEqual(at4.graphs, entityGraphs(historyGraphFacts(s.history, { from: p[0]!, to: p[4]!, at: p[4]! }, {})));
  assert.deepEqual(at4.graphs.roles, { nodes: [], edges: [], bands: [] });
  // From c2, the cycle held at A is fixed in c3.
  const from2 = mapAt(s, { from: p[2]!, to: p[4]!, at: p[4]!, b0: p[4]! }, { cap: MAP_MAX_BYTES, reading: false });
  assert.deepEqual(from2.fixed.map((f) => [f.class, f.family, f.commit?.sha]), [["fixed", "cycles", c[3]]]);
  assert.deepEqual(from2.extra, [], "every file of (c2, c4] is at HEAD");
  assert.deepEqual(from2.changes.map((x) => `${x.change} ${x.path}`), ["modified src/a.ts", "modified src/b.ts", "added src/d.ts"]);
  // The playhead at A: nothing has changed yet; what comes later in the range says so.
  const atA = mapAt(s, { from: p[0]!, to: p[4]!, at: p[0]!, b0: p[4]! }, { cap: 8, reading: false, folded: false, edgeCap: 1 });
  assert.deepEqual(atA.changes.map((x) => `${x.change} ${x.path}`), ["later src/d.ts", "later src/new.ts"]);
  assert.deepEqual(atA.extra.map((f) => f.bytes), [8, 8], "bytes kept to the cap");
  assert.deepEqual([atA.flags, atA.fixed], [[], []], "the fold not holding C: no flags read");
  assert.deepEqual([atA.edges, atA.edgesCut], [[["src/a.ts", "src/b.ts", true]], 1], "past the cap, the edges not there at C go first");
  // A blob git doesn't have isn't sized: it is left out of the layout, as Now leaves it.
  s.history.prepare("update blobs set size = null where id in (select f.blob_id from file_spans f join paths p on p.id = f.path_id where p.path = 'src/old.ts')").run();
  assert.deepEqual(mapAt(s, { from: p[0]!, to: p[4]!, at: p[4]!, b0: p[4]! }, { cap: MAP_MAX_BYTES, reading: false }).extra.map((f) => f.path), ["src/c.ts"]);
});

// @req ARCH-26
test("a flag carried from before the range whose start History hasn't read is bounded: at or before A, with how much of the earlier history is read and whether a filler reads now", async () => {
  const { r, c, p, s } = await repo();
  const read = mapAt(s, { from: p[1]!, to: p[4]!, at: p[2]!, b0: p[4]! }, { cap: MAP_MAX_BYTES, reading: true }).flags.find((f) => f.family === "cycles")!;
  assert.deepEqual([read.class, read.blame, read.commit?.sha, read.progress], ["carried", "exact", c[1], undefined], "folded from c0: its start is read");
  // Folded only from c1, the cycle held there may be older.
  const late = await prepared(r.root);
  foldAll(late, r.root, p[1]!, p[4]!);
  const bounded = mapAt({ ...s, history: late }, { from: p[1]!, to: p[4]!, at: p[2]!, b0: p[4]! }, { cap: MAP_MAX_BYTES, reading: true }).flags.find((f) => f.family === "cycles")!;
  assert.deepEqual([bounded.class, bounded.blame, bounded.commit?.sha, bounded.progress, bounded.horizon], ["carried", "bounded", c[1], { k: 0, reading: true }, false]);
});

// @req ARCH-29 PERF-8
test("the Map's answer carries each commit once: map.commits lists each different commit, each flag's and fixed flag's commit its index there (null stays null), the rest as it was", () => {
  const commit = (pos: number) => ({ pos, sha: String(pos).repeat(40).slice(0, 40), subject: `c${pos}`, attribution: { mark: "none", label: "no AI mark", basis: null } });
  const item = (fid: string, c: ReturnType<typeof commit> | null) => ({ fid, class: "carried", family: "cycles", rule: "file-cycle", severity: 2, blame: "exact", event: false, subjects: ["src/a.ts"], commit: c }) as unknown as RangeItem;
  const m = { changes: [{ path: "src/a.ts", change: "modified" as const }], extra: [], edges: [["src/a.ts", "src/b.ts", true]] as [string, string, boolean][], edgesCut: 0, entities: [], schemaNotes: [], graphs: { db: { nodes: [], edges: [] }, api: { nodes: [], edges: [] }, roles: { nodes: [], edges: [], bands: [] } }, flags: [item("f1", commit(3)), item("f2", commit(3)), item("f3", null)], fixed: [item("x1", commit(5))] };
  const p = packCommits(m);
  assert.deepEqual(p.commits, [commit(3), commit(5)]);
  assert.deepEqual([p.flags.map((f) => f.commit), p.fixed.map((f) => f.commit)], [[0, 0, null], [1]]);
  assert.deepEqual([p.changes, p.extra, p.edges, p.edgesCut], [m.changes, m.extra, m.edges, 0]);
  assert.deepEqual({ ...p.flags[0], commit: null }, { ...m.flags[0], commit: null });
});

// @req ARCH-36
test("the Map's entities at the playhead: every endpoint, table and column with a span in (A, B], once by its display key (its last in the range), with its change in (A, C] as a file has it: added, modified (its attrs differ from A's), removed, or not there yet; a row without its key is left out", () => {
  const h = openHistory("/work/map-entities", { path: null, filler: true }).db;
  const span = (kind: string, eid: string, attrs: Record<string, unknown>, from: number, to: number | null, owner: number | null = null) =>
    h.prepare("insert into entity_spans (kind, eid, owner_lineage, attrs_json, from_pos, to_pos) values (?, ?, ?, ?, ?, ?)").run(kind, eid, owner, JSON.stringify(attrs), from, to);
  const users = { key: "sql:db.users", name: "users", fks: [], indexes: [] };
  span("endpoint", "e1", { method: "GET", template: "/users", handler: 1, paths: ["/users"] }, 0, 3);
  span("endpoint", "e2", { method: "POST", template: "/orders", handler: 2, paths: ["/orders", "/v2/orders"] }, 2, null);
  span("endpoint", "e3", { method: "GET", template: "/later", handler: null, paths: [] }, 4, null);
  span("endpoint", "e4", { method: "GET", template: "/after", handler: null, paths: ["/after"] }, 6, null);
  span("endpoint", "e5", { method: "GET", template: "/same", handler: 5, paths: ["/same"] }, 0, 2, 7);
  span("endpoint", "e5", { method: "GET", template: "/same", handler: 5, paths: ["/same"] }, 2, null, 8);
  span("table", "t1", users, 0, 2);
  span("table", "t1", { ...users, indexes: ["email"] }, 2, null);
  span("table", "t0", { key: "sql:db.gone", name: "gone", fks: [], indexes: [] }, 0, 1);
  span("column", "c1", { key: "sql:db.users.id", name: "id", type: "integer" }, 0, null);
  span("column", "c2", { key: "sql:db.users.name", name: "name", type: "text" }, 4, null);
  span("table", "t9", { name: "no key" }, 0, null);
  const e = (key: string, kind: string, label: string, parent: string, change?: string) => ({ key, root: key.slice(0, key.indexOf(":")), kind, label, parent, ...(change ? { change } : {}) });
  assert.deepEqual(mapEntities(h, { from: 1, to: 5, at: 3 }), [
    e("api:GET /later", "endpoint", "GET /later", "api:", "later"),
    e("api:GET /same", "endpoint", "GET /same", "api:"),
    e("api:GET /users", "endpoint", "GET /users", "api:", "removed"),
    e("api:POST /orders", "endpoint", "POST /orders", "api:", "added"),
    e("db:sql:db.users", "table", "users", "db:", "modified"),
    e("db:sql:db.users.id", "column", "id", "db:sql:db.users"),
    e("db:sql:db.users.name", "column", "name", "db:sql:db.users", "later"),
  ], "a span closed and opened for its owner alone is no change; one ended at A or begun after B is outside the range; a row without its key is none");
  assert.deepEqual(mapEntities(h, { from: 1, to: 5, at: 5 }).map((x) => `${x.key} ${x.change ?? "-"}`), ["api:GET /later added", "api:GET /same -", "api:GET /users removed", "api:POST /orders added", "db:sql:db.users modified", "db:sql:db.users.id -", "db:sql:db.users.name added"]);
});

// @req ARCH-41
test("Infra at the playhead (2.15): a job, stage, service or resource is keyed by its owner's path in its last span of the range, under that file's cell, with its change; a job whose file History doesn't hold is left out", () => {
  const h = openHistory("/work/map-infra", { path: null, filler: true }).db;
  h.prepare("insert into paths (id, path) values (1, 'ci.yml'), (2, '.github/workflows/ci.yml'), (3, 'Dockerfile')").run();
  // Lineage 5: ci.yml, moved to .github/workflows/ci.yml at 2; lineage 6: the Dockerfile.
  h.prepare("insert into file_spans (lineage, path_id, blob_id, from_pos, to_pos) values (5, 1, 1, 0, 2), (5, 2, 2, 2, null), (6, 3, 3, 0, null)").run();
  const span = (kind: string, eid: string, attrs: Record<string, unknown>, from: number, to: number | null, owner: number | null) =>
    h.prepare("insert into entity_spans (kind, eid, owner_lineage, attrs_json, from_pos, to_pos) values (?, ?, ?, ?, ?, ?)").run(kind, eid, owner, JSON.stringify(attrs), from, to);
  span("job", "j1", { id: "build", needs: [] }, 0, null, 5);
  span("job", "j2", { id: "test", needs: ["j1"] }, 3, null, 5);
  span("stage", "s1", { name: "deps", from: null }, 0, 2, 6);
  span("job", "j9", { id: "orphan", needs: [] }, 0, null, 99);
  assert.deepEqual(mapEntities(h, { from: 1, to: 4, at: 4 }).map((x) => `${x.key} ${x.kind} ${x.change ?? "-"}`), [
    "ci:.github/workflows/ci.yml infra-file -",
    "ci:.github/workflows/ci.yml#build job -",
    "ci:.github/workflows/ci.yml#test job added",
    "ci:Dockerfile infra-file -",
    "ci:Dockerfile#deps stage removed",
  ]);
});

// @req ARCH-36
test("the Map's columns at the playhead in the order the fold first wrote them (a table's declaration order, as Now's), whatever their eids; each entity's last span in the range wherever it was written", () => {
  const h = openHistory("/work/map-columns", { path: null, filler: true }).db;
  const span = (kind: string, eid: string, attrs: Record<string, unknown>, from: number, to: number | null) =>
    h.prepare("insert into entity_spans (kind, eid, owner_lineage, attrs_json, from_pos, to_pos) values (?, ?, null, ?, ?, ?)").run(kind, eid, JSON.stringify(attrs), from, to);
  span("table", "t", { key: "sql:db.users", name: "users", fks: [], indexes: [] }, 0, null);
  span("column", "z", { key: "sql:db.users.id", name: "id", type: "integer" }, 2, null);
  span("column", "m", { key: "sql:db.users.email", name: "email", type: "text" }, 0, null);
  span("column", "a", { key: "sql:db.users.name", name: "name", type: "text" }, 0, null);
  span("column", "z", { key: "sql:db.users.uid", name: "uid", type: "integer" }, 0, 2);
  assert.deepEqual(mapEntities(h, { from: 0, to: 3, at: 3 }).map((x) => x.key), ["db:sql:db.users", "db:sql:db.users.id", "db:sql:db.users.email", "db:sql:db.users.name"], "z first (renamed uid to id, its later span written before its earlier one), then m, then a");
});
