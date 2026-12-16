// Mutation testing (QUAL-12): small wrong changes to the critical modules (a flipped comparison, a
// swapped && or ||, a dropped !, a nudged number, true for false) must each make a test fail.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { applyMutant, gate, importers, judge, mutants, type Result } from "../build/mutate.ts";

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
