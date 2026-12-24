// One findings engine (§4, ARCH-26): `findingsOf` gives a tree's state findings from scratch, uncapped,
// over either identity: `workingTreeFacts` reads Now's code_* tables (keyed by path), `commitFacts`
// History's blob scans at a commit (keyed by file lineage). On a clean tree they agree at HEAD, mapped
// path↔lineage; and the state History's fold keeps as spans equals, at any commit C, the engine run
// from scratch over a history.db filled with C alone.
import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { commitFacts, stateAt, workingTreeFacts } from "../src/analyze/history/facts.ts";
import { type Facts, findingsOf, type StateFinding, symbolNames } from "../src/analyze/history/findings.ts";
import { filesAt } from "../src/analyze/history/fold.ts";
import { ruleIds } from "../src/analyze/architecture.ts";
import { scanCode } from "../src/collect/codescan.ts";
import { normalise } from "../src/core/config.ts";
import { openStore } from "../src/core/store.ts";
import { branchy, flagged, foldAll, mod, prepared, RULES_CFG } from "./history-helpers.ts";
import { HOUR, Repo } from "./sdlc-helpers.ts";

const T0 = Date.UTC(2026, 3, 1);

/** A finding with its keys named by `name`, as one line. */
function line<K>(f: StateFinding<K>, name: (k: K) => string): string {
  const s = f.subjects;
  const parts = [
    s.file !== undefined ? name(s.file) : "",
    s.symbol ?? "",
    s.members ? s.members.map(name).join(",") : "",
    s.modules ? s.modules.join(",") : "",
    s.rule ?? "",
    s.from !== undefined ? `${name(s.from)}>${name(s.to!)}` : "",
  ].filter(Boolean);
  return `${f.rule} ${parts.join(" ")} sev ${f.severity}`;
}

// @req ARCH-26
test("findingsOf: complexity in source files (by name, #n after the first of a name), hubs over source code, file cycles, module cycles and rule breaks over every import", () => {
  const paths = ["src/a.ts", "src/b.ts", "src/core/c.ts", "src/lib/d.ts", "test/t.test.ts", "src/core/x.css", "dist/out.js", ...[0, 1, 2, 3, 4].map((i) => `src/h/i${i}.ts`), ...[0, 1, 2, 3, 4].map((i) => `src/h/o${i}.ts`), "src/h/hub.ts"];
  const fns = (...xs: [string, number][]) => xs.map(([name, cyclomatic]) => ({ name, cyclomatic }));
  const code = new Map<string, { name: string; cyclomatic: number }[]>(paths.filter((p) => !p.endsWith(".css") && !p.startsWith("dist/")).map((p) => [p, []]));
  code.set("src/a.ts", fns(["run", 11], ["run", 25], ["ok", 3], ["run", 2]));
  code.set("test/t.test.ts", fns(["big", 30]));
  const edges: [string, string][] = [
    ["src/a.ts", "src/b.ts"], ["src/b.ts", "src/a.ts"],
    ["src/lib/d.ts", "src/core/c.ts"], ["src/core/c.ts", "src/lib/d.ts"],
    ["src/lib/d.ts", "src/core/x.css"],
    ...[0, 1, 2, 3, 4].map((i): [string, string] => [`src/h/i${i}.ts`, "src/h/hub.ts"]),
    ...[0, 1, 2, 3, 4].map((i): [string, string] => ["src/h/hub.ts", `src/h/o${i}.ts`]),
    // A test and an excluded file never make a hub's fan.
    ["test/t.test.ts", "src/h/hub.ts"], ["src/h/hub.ts", "dist/out.js"],
  ];
  const facts: Facts<string> = { paths: new Map(paths.map((p) => [p, p])), code, edges, key: { root: "src", depth: 1 }, rules: [{ from: "src/lib/**", mustNot: "src/core/**", id: "lib-core" }] };
  assert.deepEqual(findingsOf(facts).map((f) => line(f, (k) => k)), [
    "cyclomatic src/a.ts run sev 1",
    "cyclomatic src/a.ts run#1 sev 3",
    "file-cycle src/a.ts,src/b.ts sev 1",
    "file-cycle src/core/c.ts,src/lib/d.ts sev 1",
    "hub src/h/hub.ts sev 1",
    "layer-break lib-core src/lib/d.ts>src/core/c.ts sev 1",
    "layer-break lib-core src/lib/d.ts>src/core/x.css sev 1",
    "module-cycle src/core,src/lib sev 1",
  ]);
  assert.deepEqual(symbolNames(["a", "b", "a", "a"]), ["a", "b", "a#1", "a#2"]);
});

/**
 * flagged() made HEAD at its c6 (a hub, three file cycles, the core-util module cycle, the util rule's
 * break, g complex, and app/ and lib/ renamed on the way), plus a commit with what Now and History
 * must both leave out or name alike: a complex test function, an excluded bundle importing the hub, a
 * break into a stylesheet, and two complex functions of one name.
 */
function parityProject() {
  const { r, c } = flagged();
  r.git("reset", "-q", "--hard", c[6]!);
  r.commit("feat: the rest", {
    "test/big.test.ts": mod(["../src/core/hub.ts"], branchy("t", 14)),
    "dist/out.js": `import * as h from "../src/core/hub.ts";\n${branchy("big", 12)}`,
    "src/core/style.css": "a {}\n",
    "src/util/l4.ts": `import "../core/style.css";\nexport class A {\n  run(n) {\n${"    if (n) n++;\n".repeat(12)}    return n;\n  }\n}\nexport class B {\n  run(n) {\n${"    if (n) n++;\n".repeat(16)}    return n;\n  }\n}\n`,
  }, T0 + 20 * HOUR);
  return r;
}

// @req ARCH-26
test("on a clean tree, findingsOf over Now's working-tree facts equals findingsOf over History's commit facts at HEAD, mapped path↔lineage", async () => {
  const r = parityProject();
  const store = openStore(":memory:");
  scanCode(store, r.root, { generated: () => false });
  const now = findingsOf(workingTreeFacts(store, RULES_CFG));
  const db = await prepared(r.root);
  const head = (db.prepare("select max(pos) as n from commits_pos").get() as { n: number }).n;
  foldAll(db, r.root, 0, head, false, RULES_CFG);
  const then = findingsOf(commitFacts(db, head, RULES_CFG)!);
  const paths = filesAt(db, head);
  const util = ruleIds(RULES_CFG.architecture.rules)[1];
  const byPath = new Map([...paths].map(([l, p]) => [p, l]));
  // Now's keys are paths: each maps to the lineage holding it at HEAD.
  const toLineage = (f: StateFinding<string>): StateFinding<number> => {
    const { file, members, from, to, ...rest } = f.subjects;
    const l = (p: string) => byPath.get(p)!;
    return { ...f, subjects: { ...rest, ...(file !== undefined ? { file: l(file) } : {}), ...(members ? { members: members.map(l) } : {}), ...(from !== undefined ? { from: l(from), to: l(to!) } : {}) } };
  };
  assert.deepEqual(now.map(toLineage), then);
  assert.deepEqual(then.map((f) => line(f, (k) => paths.get(k)!)), [
    "cyclomatic src/util/l0.ts g sev 3",
    "cyclomatic src/util/l4.ts run sev 1",
    "cyclomatic src/util/l4.ts run#1 sev 2",
    "file-cycle src/core/hub.ts,src/util/l1.ts sev 1",
    "file-cycle src/util/l2.ts,src/util/l3.ts sev 1",
    "file-cycle src/web/a0.ts,src/web/a1.ts,src/web/a2.ts sev 1",
    "hub src/core/hub.ts sev 1",
    `layer-break ${util} src/util/l1.ts>src/core/hub.ts sev 1`,
    `layer-break ${util} src/util/l4.ts>src/core/style.css sev 1`,
    "module-cycle src/core,src/util sev 1",
  ]);
});

// @req ARCH-26
test("commitFacts reads the commit's config from its own scans and resolves as Now does; code it couldn't read has no functions or imports", async () => {
  const r = new Repo();
  r.commit("feat: lib", {
    "tsconfig.json": `{ "compilerOptions": { "baseUrl": ".", "paths": { "@lib/*": ["lib/*"] } } }\n`,
    "lib/x.ts": `import { y } from "@lib/y";\nimport React from "react";\nimport gone from "./gone";\nimport { m } from "./m.js";\n${branchy("x", 12)}`,
    "lib/y.ts": `import { x } from "./x";\nexport const y = 1;\n`,
    "lib/m.js": `export const m = [${Array.from({ length: 400 }, (_, i) => i).join(",")}];\n`,
    "lib/gone.ts": "export default 1;\n",
  }, T0);
  const store = openStore(":memory:");
  scanCode(store, r.root, { generated: () => false });
  const db = await prepared(r.root);
  foldAll(db, r.root, 0, 0);
  // One blob git no longer has (a partial clone's): code with nothing read, as in Now a file it skips.
  const facts = commitFacts(db, 0, normalise({}))!;
  const paths = filesAt(db, 0);
  const named = <T,>(m: Map<number, T>) => new Map([...m].map(([k, v]) => [paths.get(k)!, v]));
  assert.deepEqual(named(facts.code).get("lib/m.js"), [], "minified: code, nothing read");
  assert.deepEqual(facts.edges.map(([a, b]) => `${paths.get(a)} > ${paths.get(b)}`).sort(), ["lib/x.ts > lib/gone.ts", "lib/x.ts > lib/m.js", "lib/x.ts > lib/y.ts", "lib/y.ts > lib/x.ts"]);
  const now = workingTreeFacts(store, normalise({}));
  assert.deepEqual(findingsOf(now).map((f) => line(f, (k) => k)), findingsOf(facts).map((f) => line(f, (k) => paths.get(k)!)));
  db.prepare("update blobs set available = 'missing' where id = (select blob_id from file_spans f join paths p on p.id = f.path_id where p.path = 'lib/y.ts')").run();
  const lost = commitFacts(db, 0, normalise({}))!;
  assert.deepEqual(named(lost.code).get("lib/y.ts"), []);
  assert.equal(lost.edges.length, 3, "y's import of x unread");
});

/** A small seeded generator, so the commits picked are the same every run. */
function rng(seed: number) {
  let x = seed;
  return () => ((x = (x * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

// @req ARCH-26 DATA-15
test("the state the fold keeps as spans at a commit C deep-equals findingsOf over commitFacts in a history.db filled with C alone, at random C", async () => {
  const { r, c } = flagged();
  const last = c.length - 1;
  const db = await prepared(r.root);
  foldAll(db, r.root, 0, last, false, RULES_CFG);
  const next = rng(2026);
  // The ends and c5 (every family holds there), then four at random.
  const picks = new Set([0, 5, last, ...Array.from({ length: 4 }, () => Math.floor(next() * (last + 1)))]);
  for (const C of picks) {
    const alone: DatabaseSync = await prepared(r.root);
    foldAll(alone, r.root, C, C, false, RULES_CFG);
    const scratch = findingsOf(commitFacts(alone, C, RULES_CFG)!);
    assert.deepEqual(stateAt(db, C).map(({ fid: _f, ...f }) => f), scratch, `at ${C}`);
    assert.ok(scratch.length > 0 || C === 0, `something to compare at ${C}`);
  }
});

// @req ARCH-26
test("commitFacts needs the commit's blobs scanned: before the fold reaches it there are none", async () => {
  const { r } = flagged();
  const db = await prepared(r.root);
  assert.equal(commitFacts(db, 3, normalise({})), null);
});
