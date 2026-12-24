// History's state findings and their identity (ARCH-26): which rule a finding breaks and how badly
// (severity, a per-rule ordinal bucket of the ratio to its limit: 1 from 1×, 2 from 1.5×, 3 from 2×),
// and its fid by the fid table: a per-symbol rule's is a hash of the rule and the symbol's lineage, a
// file rule's of the rule and the file's, a rule break's of the rule's id and both files'. The module
// sweep's key is the source root and module depth pinned from HEAD's code and the config hash, which
// covers each layering rule's id.
import assert from "node:assert/strict";
import { test } from "node:test";
import { complexityAt, complexityFid, hashFid, resymbol, hubAt, labelOf, moduleKey, RULES, ruleMatcher, severity } from "../src/analyze/history/findings.ts";
import { normalise } from "../src/core/config.ts";

// @req ARCH-26
test("severity is the ratio to the limit in buckets: 1 from 1×, 2 from 1.5×, 3 from 2×", () => {
  assert.deepEqual([10, 11, 14, 15, 19, 20, 40].map((v) => severity(v, 10)), [1, 1, 1, 2, 2, 3, 3]);
  assert.deepEqual([5, 7, 8, 10].map((v) => severity(v, 5)), [1, 1, 2, 3]);
});

// @req ARCH-26
test("a hashed fid depends on its parts alone, opaque and never a position", () => {
  assert.match(hashFid("cyclomatic", 7), /^[0-9a-f]{16}$/);
  assert.equal(hashFid("cyclomatic", 7), hashFid("cyclomatic", 7));
  assert.notEqual(hashFid("cyclomatic", 7), hashFid("cyclomatic", 8));
  assert.notEqual(hashFid("hub", 7), hashFid("cyclomatic", 7));
  assert.notEqual(hashFid("a", "bc"), hashFid("ab", "c"), "the parts are kept apart");
});

// @req ARCH-26
test("complexity: each function of a source file over the cyclomatic limit of 10 is a finding on its symbol lineage, rated by severity; a test file's are none", () => {
  const fn = (name: string, cyclomatic: number) => ({ name, cyclomatic });
  const scan = { functions: [fn("ok", 10), fn("over", 12), fn("bad", 24)] };
  const found = complexityAt(3, "src/a.ts", scan, [41, 42, 43]);
  assert.deepEqual(found, [
    { fid: hashFid(RULES.cyclomatic.rule, 42), family: "complexity", rule: "cyclomatic", severity: 1, attrs: JSON.stringify({ file: 3, symbol: 42 }) },
    { fid: hashFid(RULES.cyclomatic.rule, 43), family: "complexity", rule: "cyclomatic", severity: 3, attrs: JSON.stringify({ file: 3, symbol: 43 }) },
  ]);
  assert.deepEqual(complexityAt(3, "test/a.test.ts", scan, [41, 42, 43]), []);
  assert.deepEqual(complexityAt(3, "src/a.ts", null, []), [], "a file with no code scan");
});

// @req ARCH-26
test("a complexity finding's fid and attrs come from one place: complexityFid of its symbol, and resymbol moves its attrs to another symbol", () => {
  const [f] = complexityAt(4, "src/a.ts", { functions: [{ cyclomatic: 12 }] }, [9]);
  assert.equal(f!.fid, complexityFid(9));
  assert.equal(complexityFid(9), hashFid(RULES.cyclomatic.rule, 9));
  assert.deepEqual(JSON.parse(resymbol(f!.attrs, 11)), { file: 4, symbol: 11 });
});

// @req ARCH-26
test("a hub is a source file with at least 5 source importers and 5 source imports, rated by the smaller", () => {
  assert.equal(hubAt(4, 5), null);
  assert.equal(hubAt(5, 4), null);
  assert.equal(hubAt(5, 5), 1);
  assert.equal(hubAt(8, 12), 2);
  assert.equal(hubAt(10, 30), 3);
});

// @req ARCH-26 ARCH-7
test("rule breaks are matched by each rule's globs and named by its id; the module key pins the source root and depth from HEAD's code and hashes the rules with their ids", () => {
  const cfg = normalise({ architecture: { rules: [{ from: "src/ui/**", mustNot: "src/db/**", id: "ui-db" }, { from: "src/**", mustNot: "src/db/secret.ts" }] } });
  const match = ruleMatcher(cfg.architecture.rules);
  assert.deepEqual(match("src/ui/view.ts", "src/db/secret.ts").length, 2);
  assert.equal(match("src/ui/view.ts", "src/db/secret.ts")[0], "ui-db");
  assert.deepEqual(match("src/db/x.ts", "src/ui/view.ts"), []);
  const paths = ["src/api/a.ts", "src/db/b.ts", "src/ui/c.ts", "src/work/d.ts", "test/a.test.ts", "README.md", "tsconfig.json"];
  const key = moduleKey(paths, cfg);
  assert.deepEqual([key.root, key.depth], ["", 2], "code only (README.md and tsconfig.json aren't), four to fifteen modules");
  assert.match(key.hash, /^[0-9a-f]{16}$/);
  assert.equal(moduleKey(paths, normalise({ architecture: { depth: 1, rules: cfg.architecture.rules } })).depth, 1, "a configured depth");
  const renamed = normalise({ architecture: { rules: [{ from: "src/ui/**", mustNot: "src/db/**", id: "ui-db-2" }, { from: "src/**", mustNot: "src/db/secret.ts" }] } });
  assert.notEqual(moduleKey(paths, renamed).hash, key.hash, "the hash covers each rule's id");
  const edited = normalise({ architecture: { rules: [{ from: "src/ui/**", mustNot: "src/store/**", id: "ui-db" }, { from: "src/**", mustNot: "src/db/secret.ts" }] } });
  assert.notEqual(moduleKey(paths, edited).hash, key.hash, "and its globs");
});

// @req ARCH-26
test("each state rule names its own subjects: a finding's line reads by its rule, and a rule with no entry in the table is an error, never read as another rule", () => {
  const path = (k: number) => `src/f${k}.ts`;
  assert.equal(labelOf({ ...RULES.cyclomatic, severity: 1, subjects: { file: 1, symbol: "f" } }, path), "cyclomatic src/f1.ts#f");
  assert.equal(labelOf({ ...RULES.hub, severity: 1, subjects: { file: 2 } }, path), "hub src/f2.ts");
  assert.equal(labelOf({ ...RULES.fileCycle, severity: 1, subjects: { members: [1, 2] } }, path), "file-cycle src/f1.ts,src/f2.ts");
  assert.equal(labelOf({ ...RULES.moduleCycle, severity: 1, subjects: { modules: ["src/a", "src/b"] } }, path), "module-cycle src/a,src/b");
  assert.equal(labelOf({ ...RULES.layerBreak, severity: 1, subjects: { rule: "r", from: 1, to: 2 } }, path), "layer-break r src/f1.ts src/f2.ts");
  assert.throws(() => labelOf({ family: "x", rule: "god-class", severity: 1, subjects: { file: 1 } }, path), /god-class/);
});
