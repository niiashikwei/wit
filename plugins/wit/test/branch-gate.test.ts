import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { after, test } from "node:test";
import { gate, ignoredLines, untaken, type Script } from "../build/branch-gate.ts";

const SRC = ["export function f(x) {", "  return x ? 1 : 2;", "}", ""].join("\n");
const at = (s: string) => SRC.indexOf(s);
const url = "file:///repo/plugins/wit/src/m.ts";
const whole = { startOffset: 0, endOffset: SRC.length, count: 1 };
const fn = { startOffset: 0, endOffset: SRC.length - 1, count: 3 };
// V8 leaves out a block whose count equals its parent's: here `? 1` ran as often as f, `: 2` never.
const elseZero = { startOffset: at(": 2"), endOffset: at(";"), count: 0 };
const thenZero = { startOffset: at("? 1"), endOffset: at(" : 2"), count: 0 };
const script = (...ranges: object[]): Script => ({ url, functions: [{ ranges: [whole] }, { ranges: [fn, ...ranges] }] } as Script);
const read = () => SRC;

// @req QUAL-13
test("a branch no process took is reported with its file, line and code", () => {
  assert.deepEqual(untaken([[script(elseZero)], [script(elseZero)]], read, ["plugins/wit/src/"], "/repo"), [
    { file: "plugins/wit/src/m.ts", line: 2, code: ": 2" },
  ]);
});

// @req QUAL-13
test("gaps are listed by file, then by line", () => {
  const in_ = (u: string, ...ranges: object[]) => ({ url: u, functions: [{ ranges: [whole] }, { ranges }] }) as Script;
  const a = "file:///repo/plugins/wit/src/a.ts", b = "file:///repo/plugins/wit/src/b.ts";
  assert.deepEqual(
    untaken([[in_(b, fn, elseZero), in_(a, { ...fn, count: 0 }, elseZero)]], read, ["plugins/wit/src/"], "/repo").map((g) => `${g.file}:${g.line}`),
    ["plugins/wit/src/a.ts:1", "plugins/wit/src/a.ts:2", "plugins/wit/src/b.ts:2"],
  );
});

// @req QUAL-13
test("a branch one process took is covered, even where another process reports it as never taken", () => {
  // The second process took the else branch and the then branch never ran there: V8 omits the else range
  // (its count equals f's), which is exactly the range Node's own merge can lose.
  assert.deepEqual(untaken([[script(elseZero)], [script(thenZero)]], read, ["plugins/wit/src/"], "/repo"), []);
});

// @req QUAL-13
test("a function no process called is reported once, not once per process", () => {
  const never = (): Script => ({ url, functions: [{ ranges: [whole] }, { ranges: [{ ...fn, count: 0 }] }] } as Script);
  assert.deepEqual(untaken([[never()], [never()]], read, ["plugins/wit/src/"], "/repo"), [
    { file: "plugins/wit/src/m.ts", line: 1, code: "export function f(x) {" },
  ]);
});

// @req QUAL-13
test("files outside the included paths, and lines the coverage gate ignores, are not reported", () => {
  assert.deepEqual(untaken([[script(elseZero)]], read, ["plugins/wit/web/src/"], "/repo"), []);
  const marked = ["export function f(x) {", "  /* node:coverage ignore next */", "  return x ? 1 : 2;", "}", ""].join("\n");
  const s = { url, functions: [{ ranges: [{ startOffset: 0, endOffset: marked.length, count: 1 }] }, { ranges: [{ startOffset: marked.indexOf(": 2"), endOffset: marked.indexOf(";"), count: 0 }] }] } as Script;
  assert.deepEqual(untaken([[s]], () => marked, ["plugins/wit/src/"], "/repo"), []);
});

// @req QUAL-13
test("ignored lines: ignore next N, and everything from disable to enable", () => {
  const src = ["a", "/* node:coverage ignore next 2 */", "b", "c", "d", "/* node:coverage disable */", "e", "/* node:coverage enable */", "f", "/* node:coverage ignore next */", "g"].join("\n");
  assert.deepEqual([...ignoredLines(src)].sort((x, y) => x - y), [3, 4, 6, 7, 8, 11]);
});

const dirs: string[] = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

// @req QUAL-13
test("the gate reads every process's coverage file and passes only with nothing untaken", () => {
  const root = mkdtempSync(join(tmpdir(), "wit-gate-"));
  dirs.push(root);
  mkdirSync(join(root, "plugins/wit/src"), { recursive: true });
  writeFileSync(join(root, "plugins/wit/src/m.ts"), SRC);
  const v8 = join(root, "v8");
  mkdirSync(v8);
  const as = (s: Script): Script => ({ ...s, url: pathToFileURL(join(root, "plugins/wit/src/m.ts")).href });
  const write = (name: string, s: Script) => writeFileSync(join(v8, name), JSON.stringify({ result: [as(s), { url: "node:fs", functions: [] }] }));
  write("coverage-1.json", script(elseZero));
  writeFileSync(join(v8, "notes.txt"), "not coverage");
  const failed = gate(v8, root, ["plugins/wit/src/"]);
  assert.equal(failed.ok, false);
  assert.match(failed.text, /Branches or functions no test reaches \(1\):\n {2}plugins\/wit\/src\/m\.ts:2 {2}: 2/);
  write("coverage-2.json", script(thenZero));
  assert.deepEqual(gate(v8, root, ["plugins/wit/src/"]), { ok: true, text: "Every branch and function is reached by a test (2 processes merged)." });
});

// @req QUAL-13
test("the gate fails when there is no coverage to read, rather than passing on nothing", () => {
  const v8 = mkdtempSync(join(tmpdir(), "wit-gate-"));
  dirs.push(v8);
  assert.deepEqual(gate(v8, v8, ["x/"]), { ok: false, text: `No V8 coverage files in ${v8}: was NODE_V8_COVERAGE set for the test run?` });
});
