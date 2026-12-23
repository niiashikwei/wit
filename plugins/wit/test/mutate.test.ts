// Mutation testing (QUAL-12): small wrong changes to the critical modules (a flipped comparison, a
// swapped && or ||, a dropped !, a nudged number, true for false) must each make a test fail.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import {
  applyMutant, args, cacheFile, copied, fromCache, gate, importers, inputs, judge, loadCache, moduleKey, mutants, mutate, OPERATORS, remember,
  saveCache, workerCount, type Cache, type Config, type Result, type Run, type Runner,
} from "../build/mutate.ts";

const SRC = `import type { X } from "./x.ts";
type Limit = 3 | 4;
export function band(v: number, warn = 10): string {
  if (v < warn && v !== 0) return "good";
  return v >= warn * 2 || !v ? "bad" : "warn " + (v - 1);
}
const on = true;
/* node:coverage ignore next 3 */
if (import.meta.main) {
  console.log(band(1 > 0 ? 1 : 2));
}
`;

const at = (src: string, line: number) => mutants(src).filter((m) => m.line === line).map((m) => `${m.original}→${m.replacement}`);

// @req QUAL-12
test("mutants: each comparison, logical operator, !, number and boolean in code gets one wrong twin", () => {
  assert.deepEqual(at(SRC, 4), ["<→<=", "&&→||", "!==→===", "0→1"]);
  // String joining (+ beside a string) is left alone; arithmetic + and - swap; numbers move by one.
  assert.deepEqual(at(SRC, 5), [">=→>", "*→/", "2→3", "||→&&", "!v→v", "-→+", "1→2"]);
  assert.deepEqual(at(SRC, 7), ["true→false"]);
  // A default value is code too.
  assert.deepEqual(at(SRC, 3), ["10→11"]);
});

// @req QUAL-12
test("mutants: types, imports and lines the coverage gate ignores are never mutated", () => {
  assert.deepEqual(at(SRC, 1), [], "an import");
  assert.deepEqual(at(SRC, 2), [], "a literal type");
  assert.deepEqual([9, 10, 11].flatMap((l) => at(SRC, l)), [], "an ignored entry point");
  const disabled = `/* node:coverage disable */\nconst a = 1 < 2;\n/* node:coverage enable */\nconst b = 1 < 2;\n`;
  assert.deepEqual(mutants(disabled).map((m) => m.line), [4, 4, 4]);
});

// @req QUAL-12
test("mutants: + that joins text is left alone, ?? and = are not operators to flip, false becomes true", () => {
  const src = [
    "const a = `x${b}` + c;",
    'const d = ("p" + q) + r;',
    'const e = s + "t" + u;',
    "const f = `plain` + g;",
    "let h = i ?? false;",
    "h = 1;",
    "// node:coverage ignore next",
    "const k = 1 < 2;",
    "const m = n + o;",
  ].join("\n");
  assert.deepEqual([1, 2, 3, 4].flatMap((l) => at(src, l)), []);
  assert.deepEqual(at(src, 5), ["false→true"]);
  assert.deepEqual(at(src, 6), ["1→2"]);
  assert.deepEqual(at(src, 8), [], "ignore next with no count is one line");
  assert.deepEqual(at(src, 9), ["+→-"], "two names may be numbers: the swap is tried");
});

// @req QUAL-12
test("applyMutant changes exactly the mutant's characters", () => {
  const m = mutants(SRC).find((x) => x.line === 4 && x.original === "<")!;
  const out = applyMutant(SRC, m);
  assert.equal(out.split("\n")[3], "  if (v <= warn && v !== 0) return \"good\";");
  assert.equal(out.replace("<=", "<"), SRC);
  assert.equal(m.id, "x.ts:4:9 < → <=".replace("x.ts", m.file));
});

// @req QUAL-12
test("importers: the test files that import a module, by its path from the tests", () => {
  const dir = mkdtempSync(join(tmpdir(), "wit-mut-"));
  mkdirSync(join(dir, "test"));
  writeFileSync(join(dir, "test", "a.test.ts"), `import { band } from "../src/core/band.ts";\n`);
  writeFileSync(join(dir, "test", "b.test.ts"), `import { other } from "../src/core/bandit.ts";\n`);
  writeFileSync(join(dir, "test", "helper.ts"), `import { band } from "../src/core/band.ts";\n`);
  assert.deepEqual(importers(join(dir, "test"), "src/core/band.ts"), ["test/a.test.ts"]);
});

// @req QUAL-12
test("the gate: killed, survived and timed-out per module; a survivor fails unless it is listed as equivalent with a reason", () => {
  const r = (file: string, id: string, outcome: Result["outcome"]): Result => ({ file, id, line: Number(id.split(":")[1]), outcome });
  const results = [
    r("src/a.ts", "src/a.ts:4:9 < → <=", "killed"),
    r("src/a.ts", "src/a.ts:5:3 && → ||", "survived"),
    r("src/a.ts", "src/a.ts:6:1 true → false", "timeout"),
    r("src/b.ts", "src/b.ts:2:2 0 → 1", "killed"),
  ];
  const fail = gate(results, { equivalent: [] });
  assert.equal(fail.ok, false);
  assert.match(fail.text, /^Mutation testing: 3 of 4 caught \(75\.00%\)/);
  assert.match(fail.text, /\n {2}src\/a\.ts {2}2 of 3 caught/);
  assert.match(fail.text, /\nNo test caught:\n {2}src\/a\.ts:5:3 && → \|\|/);
  const ok = gate(results, { equivalent: [{ id: "src/a.ts:5:3 && → ||", reason: "both sides are always true together" }] });
  assert.equal(ok.ok, true);
  assert.match(ok.text, /1 listed as equivalent/);
  // A listed id that is no longer a survivor (now killed, or gone) is stale and fails, so the list can't rot.
  const stale = gate(results, { equivalent: [{ id: "src/a.ts:4:9 < → <=", reason: "x" }, { id: "src/a.ts:5:3 && → ||", reason: "y" }] });
  assert.equal(stale.ok, false);
  assert.match(stale.text, /Listed as equivalent but caught or gone: src\/a\.ts:4:9 < → <=/);
  // An entry with no reason is refused.
  assert.equal(gate(results, { equivalent: [{ id: "src/a.ts:5:3 && → ||", reason: "" }] }).ok, false);
});

// @req QUAL-12
test("judge: a catch counts only when it happens again, so a test that fails or runs slow under load can't pass for one", () => {
  assert.equal(judge("pass"), "survived", "passing once is enough to survive: no second run");
  assert.equal(judge("fail", "fail"), "killed");
  assert.equal(judge("timeout", "timeout"), "timeout", "timed out again with twice the time");
  assert.equal(judge("timeout", "fail"), "killed");
  assert.equal(judge("fail", "timeout"), "killed");
  assert.equal(judge("fail", "pass"), "flaky");
  assert.equal(judge("timeout", "pass"), "flaky");
});

// @req QUAL-12
test("the gate: a flaky result is not a catch, and is named", () => {
  const results: Result[] = [
    { file: "src/a.ts", id: "src/a.ts:1:1 < → <=", line: 1, outcome: "killed" },
    { file: "src/a.ts", id: "src/a.ts:2:1 0 → 1", line: 2, outcome: "flaky" },
  ];
  const g = gate(results, { equivalent: [] });
  assert.equal(g.ok, false);
  assert.match(g.text, /^Mutation testing: 1 of 2 caught \(50\.00%\)/);
  assert.match(g.text, /\nCaught once, then passed \(a test that is unreliable under load\):\n {2}src\/a\.ts:2:1 0 → 1/);
  // Listing a flaky one as equivalent doesn't hide it: it isn't a survivor.
  assert.equal(gate(results, { equivalent: [{ id: "src/a.ts:2:1 0 → 1", reason: "x" }] }).ok, false);
});

// A plugin folder with one critical module, its test, and an import on each side of it.
function fixture() {
  const plugin = mkdtempSync(join(tmpdir(), "wit-mut-cache-"));
  const put = (f: string, text: string) => {
    mkdirSync(join(plugin, f, ".."), { recursive: true });
    writeFileSync(join(plugin, f), text);
  };
  put("src/core/band.ts", `import { k } from "./k.ts";\nimport ts from "typescript";\nexport const band = (v: number) => v < k;\n`);
  put("src/core/k.ts", "export const k = 1;\n");
  put("src/util/x.ts", "export const x = 2;\n");
  put("test/helper.ts", `import { x } from "../src/util/x.ts";\nimport "./missing.ts";\nexport const h = x;\n`);
  put("test/a.test.ts", `import { band } from "../src/core/band.ts";\nimport { h } from "./helper.ts";\nimport data from "./data.json" with { type: "json" };\n`);
  put("test/data.json", "{}\n");
  put("test/setup.ts", "export {};\n");
  const key = (equivalent: Config["equivalent"] = [], operators?: number) =>
    moduleKey(plugin, "src/core/band.ts", ["test/a.test.ts", "test/setup.ts"], equivalent, operators);
  return { plugin, put, key, done: () => rmSync(plugin, { recursive: true, force: true }) };
}

const r = (id: string, outcome: Result["outcome"]): Result => ({ file: "src/core/band.ts", id: `src/core/band.ts:${id}`, line: Number(id.split(":")[0]), outcome });
const passing = [r("3:42 < → <=", "killed"), r("3:44 k → k", "timeout"), r("1:1 1 → 2", "killed")];

// @req QUAL-12
test("the mutation cache: a module whose source, tests, their imports and the operators are unchanged since a full pass is skipped, and says so", () => {
  const f = fixture();
  const key = f.key();
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(f.key(), key, "the same files give the same key");
  const cache = remember({}, "src/core/band.ts", key, passing, [], "2026-12-20");
  assert.deepEqual(cache["src/core/band.ts"], { key, date: "2026-12-20", caught: 3, total: 3, equivalent: 0 });
  const hit = fromCache(cache, "src/core/band.ts", f.key(), false);
  assert.deepEqual(hit, cache["src/core/band.ts"]);
  assert.equal(fromCache(cache, "src/core/other.ts", key, false), undefined, "a module never cached runs");
  // A skipped module is reported, and counts in the total, without its mutants running.
  const g = gate([r("3:42 < → <=", "killed")].map((x) => ({ ...x, file: "src/a.ts", id: "src/a.ts:3:42 < → <=" })), { equivalent: [] }, [{ file: "src/core/band.ts", ...hit! }]);
  assert.equal(g.ok, true);
  assert.match(g.text, /^Mutation testing: 4 of 4 caught \(100\.00%\)/);
  assert.match(g.text, /\n {2}src\/core\/band\.ts {2}unchanged since 2026-12-20, 3 of 3 caught$/m);
  // Everything skipped: still a total, never NaN.
  assert.match(gate([], { equivalent: [] }, [{ file: "src/core/band.ts", ...hit! }]).text, /^Mutation testing: 3 of 3 caught \(100\.00%\)/);
  assert.match(gate([], { equivalent: [] }).text, /^Mutation testing: 0 of 0 caught \(100\.00%\)/);
  f.done();
});

// @req QUAL-12
test("the mutation cache: a change to the module's source misses", () => {
  const f = fixture();
  const cache = remember({}, "src/core/band.ts", f.key(), passing, [], "2026-12-20");
  f.put("src/core/band.ts", `import { k } from "./k.ts";\nexport const band = (v: number) => v <= k;\n`);
  assert.equal(fromCache(cache, "src/core/band.ts", f.key(), false), undefined);
  f.done();
});

// @req QUAL-12
test("the mutation cache: a change to a test that imports the module, or to the setup every test loads, misses", () => {
  const f = fixture();
  const before = f.key();
  const cache = remember({}, "src/core/band.ts", before, passing, [], "2026-12-20");
  f.put("test/a.test.ts", `import { band } from "../src/core/band.ts";\n`);
  assert.equal(fromCache(cache, "src/core/band.ts", f.key(), false), undefined);
  const afterTest = f.key();
  f.put("test/setup.ts", "export const s = 1;\n");
  assert.notEqual(f.key(), afterTest);
  // A new test file is a different set of tests.
  assert.notEqual(moduleKey(f.plugin, "src/core/band.ts", ["test/a.test.ts"], []), moduleKey(f.plugin, "src/core/band.ts", ["test/a.test.ts", "test/setup.ts"], []));
  f.done();
});

// @req QUAL-12
test("the mutation cache: a change to anything the tests import, however deep, misses", () => {
  const f = fixture();
  const before = f.key();
  f.put("src/util/x.ts", "export const x = 3;\n");
  const afterHelperImport = f.key();
  assert.notEqual(afterHelperImport, before, "the test's helper's import");
  f.put("src/core/k.ts", "export const k = 2;\n");
  const afterModuleImport = f.key();
  assert.notEqual(afterModuleImport, afterHelperImport, "the module's own import");
  f.put("test/data.json", `{"a":1}\n`);
  assert.notEqual(f.key(), afterModuleImport, "a JSON file the test imports");
  f.done();
});

// @req QUAL-12
test("the mutation cache: a new operators version, or a changed equivalent listing, misses", () => {
  const f = fixture();
  assert.equal(f.key([], OPERATORS), f.key());
  assert.notEqual(f.key([], OPERATORS + 1), f.key());
  // The module's listings are in the key, so adding or dropping one reruns it and the gate judges it again.
  const listed = f.key([{ id: "src/core/band.ts:3:42 < → <=", reason: "x" }]);
  assert.notEqual(listed, f.key());
  assert.notEqual(f.key([{ id: "src/core/band.ts:3:42 < → <=", reason: "y" }]), listed);
  // The order they are listed in is not a change.
  const a = { id: "src/core/band.ts:3:42 < → <=", reason: "x" };
  const b = { id: "src/core/band.ts:1:1 1 → 2", reason: "y" };
  assert.equal(f.key([a, b]), f.key([b, a]));
  f.done();
});

// @req QUAL-12
test("the mutation cache: written only after a module passes in full, never after a survivor, a flaky catch or a stale listing", () => {
  const f = fixture();
  const key = f.key();
  const old: Cache = { "src/core/band.ts": { key: "old", date: "2026-12-01", caught: 3, total: 3, equivalent: 0 } };
  const survivor = [...passing, r("3:50 1 → 2", "survived")];
  // A failed run drops the module's entry, even one under the same key (--no-cache finding a survivor),
  // so the next run can't skip it as caught; other modules' entries stay.
  const other = { key: "o", date: "2026-12-01", caught: 1, total: 1, equivalent: 0 };
  const same: Cache = { "src/core/band.ts": { key, date: "2026-12-01", caught: 3, total: 3, equivalent: 0 }, "src/core/other.ts": other };
  assert.deepEqual(remember(same, "src/core/band.ts", key, survivor, [], "2026-12-20"), { "src/core/other.ts": other }, "a survivor nobody listed");
  assert.deepEqual(remember(old, "src/core/band.ts", key, [...passing.slice(1), r("3:42 < → <=", "flaky")], [], "2026-12-20"), {}, "a flaky catch");
  assert.deepEqual(remember(old, "src/core/band.ts", key, passing, [{ id: "src/core/band.ts:3:42 < → <=", reason: "x" }], "2026-12-20"), {}, "a listing that is no longer a survivor");
  assert.ok(same["src/core/band.ts"], "the cache given is not changed");
  // A listed survivor with a reason passes, and is counted as equivalent.
  const eq = [{ id: "src/core/band.ts:3:50 1 → 2", reason: "both read the same" }];
  assert.deepEqual(remember(old, "src/core/band.ts", key, survivor, eq, "2026-12-20")["src/core/band.ts"], { key, date: "2026-12-20", caught: 3, total: 4, equivalent: 1 });
  assert.match(gate([], { equivalent: [] }, [{ file: "src/core/band.ts", key, date: "2026-12-20", caught: 3, total: 4, equivalent: 1 }]).text, /unchanged since 2026-12-20, 3 of 4 caught, 1 listed as equivalent/);
  // Saved under the repo's ignored cache folder, and read back; nothing there yet, or unreadable, is an empty cache.
  const file = cacheFile(f.plugin);
  assert.equal(file, join(f.plugin, ".cache", "mutation.json"));
  assert.deepEqual(loadCache(file), {});
  saveCache(file, old);
  assert.deepEqual(loadCache(file), old);
  writeFileSync(file, "{not json");
  assert.deepEqual(loadCache(file), {});
  assert.ok(existsSync(file));
  assert.ok(readFileSync(join(import.meta.dirname, "..", "..", "..", ".gitignore"), "utf8").split("\n").includes(".cache/"), "the cache folder is never committed");
  f.done();
});

// @req QUAL-12
test("--no-cache runs every module in full, even one the cache would skip", () => {
  assert.deepEqual(args(["--no-cache", "src/core/band.ts"]), { modules: ["src/core/band.ts"], noCache: true });
  assert.deepEqual(args(["src/core/band.ts"]), { modules: ["src/core/band.ts"], noCache: false });
  assert.deepEqual(args([]), { modules: [], noCache: false });
  const cache: Cache = { "src/core/band.ts": { key: "k", date: "2026-12-20", caught: 3, total: 3, equivalent: 0 } };
  assert.equal(fromCache(cache, "src/core/band.ts", "k", true), undefined);
  assert.ok(fromCache(cache, "src/core/band.ts", "k", false));
});

// @req QUAL-12
test("the mutation cache: a change to any file a test can reach by path rather than import, to the mutation tool or to the lockfile misses", () => {
  const f = fixture();
  let before = f.key();
  const misses = (what: string) => {
    const now = f.key();
    assert.notEqual(now, before, what);
    before = now;
  };
  // Tests spawn src/hooks/run.ts and read hooks/hooks.json by path: no import leads to them.
  f.put("src/hooks/run.ts", "export {};\n");
  misses("a script a test spawns");
  f.put("hooks/hooks.json", "{}\n");
  misses("a file a test reads");
  f.put("commands/wit.md", "x\n");
  misses("a command file");
  f.put("test/fixtures/a.jsonl", "{}\n");
  misses("a fixture under the tests folder");
  f.put("build/mutate.ts", "export {};\n");
  misses("the mutation tool itself (its operators, its judge, ignoredLines)");
  // Built output, browser tests and test files that don't import the module can't change its tests' result.
  f.put("dist/x.js", "1\n");
  f.put("test/e2e/x.spec.ts", "1\n");
  f.put("test/e2e/__snapshots__/x.png", "1\n");
  f.put("node_modules/p/index.js", "1\n");
  f.put("test/b.test.ts", "1\n");
  assert.equal(f.key(), before, "dist, e2e, node_modules and other test files are left out");
  // Files outside the plugin (the lockfile, which fixes the typescript the mutator parses with) are named.
  const lock = join(f.plugin, "..", `${basename(f.plugin)}-lock.json`);
  writeFileSync(lock, "{}\n");
  const withLock = inputs(f.plugin, [lock]);
  assert.notEqual(withLock, inputs(f.plugin), "an extra file is in the key");
  writeFileSync(lock, `{"typescript":"6"}\n`);
  assert.notEqual(inputs(f.plugin, [lock]), withLock, "a change to the lockfile misses");
  rmSync(lock);
  f.done();
});

// @req QUAL-12
test("the mutation workers: none when every module is unchanged, else one per spare core up to six; the copies leave out the cache", () => {
  assert.equal(workerCount(0, 16), 0, "every module skipped: no copies of the repository at all");
  assert.equal(workerCount(1, 16), 6);
  assert.equal(workerCount(3, 5), 3);
  assert.equal(workerCount(3, 2), 1);
  const keep = copied("/r");
  assert.equal(keep("/r"), true);
  assert.equal(keep("/r/plugins/wit/src/a.ts"), true);
  assert.equal(keep("/r/.cachet"), true);
  for (const p of ["/r/.cache", "/r/.cache/mutation.json", "/r/.git", "/r/node_modules", "/r/test-results/x", "/r/coverage", "/r/plugins/wit/dist/a.js"]) assert.equal(keep(p), false, p);
});

// A repository with two critical modules, a test for each, and the mutation config; runs mutate()
// with a stand-in for node --test that fails whenever the copy's module differs from the source.
const TWO = "export const two = (v: number) => v > 2;\n";
const BAND = `export const band = (v: number) => v < 1;\nexport const ns = [${Array.from({ length: 48 }, (_, i) => i + 10).join(", ")}];\n`;
function repoFixture() {
  const repo = mkdtempSync(join(tmpdir(), "wit-mut-repo-"));
  const plugin = join(repo, "plugins", "wit");
  const put = (f: string, text: string) => {
    mkdirSync(join(plugin, f, ".."), { recursive: true });
    writeFileSync(join(plugin, f), text);
  };
  put("src/core/band.ts", BAND);
  put("src/core/two.ts", TWO);
  put("test/band.test.ts", `import { band } from "../src/core/band.ts";\n`);
  put("test/two.test.ts", `import { two } from "../src/core/two.ts";\n`);
  put("test/setup.ts", "export {};\n");
  const eq = mutants(TWO, "src/core/two.ts").find((m) => m.original === ">")!.id;
  put("build/mutation.json", JSON.stringify({ modules: ["src/core/band.ts", "src/core/two.ts"], equivalent: [{ id: eq, reason: "the tests never pass 2" }] }));
  writeFileSync(join(repo, "package-lock.json"), "{}\n");
  mkdirSync(join(repo, ".cache"));
  writeFileSync(join(repo, ".cache", "junk"), "x");
  const tmp = join(repo, "..", `${basename(repo)}-tmp`);
  mkdirSync(tmp);
  const calls: { cwd: string; files: string[] }[] = [];
  const runner = (o: { survive?: string; baseline?: Run; during?: () => void } = {}): Runner => async (cwd, files) => {
    calls.push({ cwd, files });
    assert.equal(existsSync(join(cwd, ".cache")), false, "the cache folder is never copied");
    assert.ok(existsSync(join(cwd, "plugins", "wit", "test", "setup.ts")));
    o.during?.();
    const mod = files[0] === "test/band.test.ts" ? "src/core/band.ts" : "src/core/two.ts";
    const text = readFileSync(join(cwd, "plugins", "wit", mod), "utf8");
    if (text === readFileSync(join(plugin, mod), "utf8")) return o.baseline ?? "pass";
    return (o.survive && text.includes(o.survive)) || text.includes("v >= 2") ? "pass" : "fail";
  };
  const lines: string[] = [];
  const go = (argv: string[] = [], o: Parameters<typeof runner>[0] & { tmp?: string } = {}) => {
    calls.length = 0;
    lines.length = 0;
    return mutate({ plugin, repo, argv, run: runner(o), cores: 4, date: "2026-12-23", tmp: o.tmp ?? tmp, log: (s) => lines.push(s) });
  };
  const ran = () => [...new Set(calls.map((c) => c.files.join(" ")))].sort();
  const cache = () => loadCache(cacheFile(repo));
  const done = () => {
    rmSync(repo, { recursive: true, force: true });
    rmSync(tmp, { recursive: true, force: true });
  };
  return { repo, plugin, put, go, ran, cache, lines, tmp, done };
}

// @req QUAL-12
test("npm run mutate: the first run runs every module, reports it and remembers each that passed in full", async (t) => {
  const f = repoFixture();
  t.after(f.done);
  const r = await f.go();
  assert.equal(r.ok, true, r.text);
  assert.deepEqual(f.ran(), ["test/band.test.ts", "test/two.test.ts"]);
  assert.match(r.text, /^Mutation testing: 51 of 52 caught \(98\.08%\), 1 listed as equivalent/);
  assert.deepEqual(Object.keys(f.cache()).sort(), ["src/core/band.ts", "src/core/two.ts"]);
  assert.deepEqual({ ...f.cache()["src/core/two.ts"], key: "" }, { key: "", date: "2026-12-23", caught: 1, total: 2, equivalent: 1 });
  assert.equal(f.lines[0], "52 mutants in 2 modules, 2 at a time");
  assert.ok(f.lines.includes("  50 of 52"), "progress every 50 mutants");
  assert.equal(readFileSync(join(f.repo, "test-results", "mutation", "report.txt"), "utf8"), `${r.text}\n`);
  assert.equal(JSON.parse(readFileSync(join(f.repo, "test-results", "mutation", "results.json"), "utf8")).length, 52);
  assert.deepEqual(readdirSync(f.tmp), [], "the copies are removed");
});

// @req QUAL-12
test("npm run mutate: an unchanged module is skipped with its baseline, and with nothing to run no copy is made", async (t) => {
  const f = repoFixture();
  t.after(f.done);
  await f.go();
  // A temp folder that doesn't exist: making a copy would throw.
  const r = await f.go([], { tmp: join(f.tmp, "none") });
  assert.equal(r.ok, true, r.text);
  assert.deepEqual(f.ran(), [], "no baseline, no mutant");
  assert.equal(f.lines[0], "0 mutants in 0 modules, 0 at a time; 2 unchanged since a full pass");
  assert.match(r.text, /^Mutation testing: 51 of 52 caught/);
  assert.match(r.text, /\n {2}src\/core\/two\.ts {2}unchanged since 2026-12-23, 1 of 2 caught, 1 listed as equivalent/);
  // One module's test changed: only it runs, and the skipped module's listing is not judged stale.
  f.put("test/band.test.ts", `import { band } from "../src/core/band.ts";\n// more\n`);
  const one = await f.go();
  assert.equal(one.ok, true, one.text);
  assert.deepEqual(f.ran(), ["test/band.test.ts"]);
  assert.doesNotMatch(one.text, /Listed as equivalent but caught or gone/);
  assert.match(one.text, /^Mutation testing: 51 of 52 caught/);
  // A source change runs every module: any test may reach it by path (a script it spawns).
  f.put("src/core/band.ts", `${BAND}export const z = 0;\n`);
  const all = await f.go();
  assert.deepEqual(f.ran(), ["test/band.test.ts", "test/two.test.ts"]);
  assert.match(all.text, /^Mutation testing: 52 of 53 caught/);
  await f.go();
  assert.deepEqual(f.ran(), [], "and is skipped again after");
  // --no-cache runs everything again.
  await f.go(["--no-cache"]);
  assert.deepEqual(f.ran(), ["test/band.test.ts", "test/two.test.ts"]);
  // Named modules run alone.
  await f.go(["--no-cache", "src/core/two.ts"]);
  assert.deepEqual(f.ran(), ["test/two.test.ts"]);
});

// @req QUAL-12
test("npm run mutate: a module that fails under an unchanged key loses its entry, so the next run runs it again", async (t) => {
  const f = repoFixture();
  t.after(f.done);
  await f.go();
  const r = await f.go(["--no-cache"], { survive: "v <= 1" });
  assert.equal(r.ok, false);
  assert.match(r.text, /No test caught:\n {2}src\/core\/band\.ts:1:\d+ < → <=/);
  assert.deepEqual(Object.keys(f.cache()), ["src/core/two.ts"]);
  await f.go();
  assert.deepEqual(f.ran(), ["test/band.test.ts"], "not skipped as caught");
});

// @req QUAL-12
test("npm run mutate: a module whose files change during the run is not remembered under the key it started with", async (t) => {
  const f = repoFixture();
  t.after(f.done);
  let once = true;
  const r = await f.go([], { during: () => {
    if (once) f.put("test/band.test.ts", `import { band } from "../src/core/band.ts";\n// edited\n`);
    once = false;
  } });
  assert.equal(r.ok, true, r.text);
  assert.deepEqual(Object.keys(f.cache()), ["src/core/two.ts"], "the edited test is in band's key, not two's");
});

// @req QUAL-12
test("npm run mutate: tests that fail before any change stop the run, and the copies are still removed", async (t) => {
  const f = repoFixture();
  t.after(f.done);
  await assert.rejects(f.go([], { baseline: "fail" }), /src\/core\/band\.ts's tests fail before any change: test\/band\.test\.ts/);
  assert.deepEqual(readdirSync(f.tmp), []);
  f.put("build/mutation.json", JSON.stringify({ modules: ["src/core/none.ts"], equivalent: [] }));
  await assert.rejects(f.go(), /No test file imports src\/core\/none\.ts/);
});
