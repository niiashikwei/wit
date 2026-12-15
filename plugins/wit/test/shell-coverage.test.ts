// The dashboard shell's own script, measured in the browser tests (QUAL-11): V8's block coverage from
// every page, merged and mapped back to web/src/shell.html's lines and functions, and the gate on it.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gate, measure, shellScript, type V8Entry } from "../build/shell-coverage.ts";

const SHELL = `<html><body>
<!-- @inline lib -->
<script>
// the shell
function a() {
  return 1;
}
function b() {
  if (x) {
    y();
  }
}
</script>
</body></html>`;

/** One page's coverage of the script above, as V8 reports it: the script, then a() and b(), each
 * with its own block ranges after its first (an if's body that never ran has count 0). */
function entry(src: string, ran: { a?: number; b?: number; inner?: number }): V8Entry {
  const range = (body: string, count: number) => ({ startOffset: src.indexOf(body), endOffset: src.indexOf(body) + body.length, count });
  const b = [range("function b() {\n  if (x) {\n    y();\n  }\n}", ran.b ?? 0)];
  if (ran.inner != null) b.push(range("{\n    y();\n  }", ran.inner));
  return {
    url: "http://127.0.0.1/",
    source: src,
    functions: [
      { functionName: "", isBlockCoverage: true, ranges: [{ startOffset: 0, endOffset: src.length, count: 1 }] },
      { functionName: "a", isBlockCoverage: true, ranges: [range("function a() {\n  return 1;\n}", ran.a ?? 0)] },
      { functionName: "b", isBlockCoverage: true, ranges: b },
    ],
  };
}

// @req QUAL-11
test("the shell's script is found by its place in shell.html, with the line it starts on", () => {
  const s = shellScript(SHELL);
  assert.equal(s.firstLine, 3, "the <script> line, where its source starts");
  assert.ok(s.source.startsWith("\n// the shell"));
  assert.throws(() => shellScript("<html></html>"), /no <script> after the @inline marker/);
});

// @req QUAL-11
test("lines and functions: a function that never ran and the lines inside it are uncovered; pages merge, so one page that ran it is enough", () => {
  const s = shellScript(SHELL);
  const one = measure(s, [entry(s.source, { a: 1 })]);
  assert.deepEqual(one.functions, { total: 2, covered: 1, missed: [{ name: "b", line: 8 }] });
  assert.deepEqual(one.lines.missed, [8, 9, 10]);
  assert.equal(one.lines.total, 5, "blank lines, comments and lone closing braces don't count");
  // Another page ran b() but not its if: the branch's line stays missed, the function is covered.
  const both = measure(s, [entry(s.source, { a: 1 }), entry(s.source, { b: 1, inner: 0 })]);
  assert.deepEqual(both.functions.missed, []);
  assert.deepEqual(both.lines.missed, [10]);
  // Order doesn't matter: a page that didn't run b() after one that did leaves it covered.
  assert.deepEqual(measure(s, [entry(s.source, { b: 1, inner: 1 }), entry(s.source, { a: 1 })]).functions.missed, []);
  // A block that starts where its function does but ends sooner (V8 gives these when a function
  // returns early) is the inner one: what it says wins over the function's own count.
  const early = entry(s.source, { a: 1 });
  const at = s.source.indexOf("function a() {");
  early.functions[1]!.ranges.push({ startOffset: at, endOffset: at + "function a() {".length, count: 0 });
  assert.deepEqual(measure(s, [early]).lines.missed, [5, 8, 9, 10], "a()'s first line is in the shorter range, never run; its body is not");
  // A function with no name (an arrow passed as a handler) is reported as anonymous.
  const unnamed = entry(s.source, { a: 1 });
  unnamed.functions[2]!.functionName = "";
  assert.deepEqual(measure(s, [unnamed]).functions.missed, [{ name: "(anonymous)", line: 8 }]);
  // A script that isn't the shell's (the bundled modules, another page) is ignored.
  assert.deepEqual(measure(s, [entry("const W = 1;", { a: 1 })]).functions.covered, 0);
});

// @req QUAL-11
test("the gate fails below either floor, names what's missed, and reads the floors from its file", () => {
  const s = shellScript(SHELL);
  const m = measure(s, [entry(s.source, { a: 1 })]);
  const dir = mkdtempSync(join(tmpdir(), "wit-shellcov-"));
  const floors = join(dir, "floors.json");
  writeFileSync(floors, JSON.stringify({ lines: 40, functions: 50 }));
  const pass = gate(m, JSON.parse(readFileSync(floors, "utf8")));
  assert.equal(pass.ok, true);
  assert.match(pass.text, /^shell\.html script: lines 40\.00% \(2\/5\), functions 50\.00% \(1\/2\)/);
  const fail = gate(m, { lines: 90, functions: 50 });
  assert.equal(fail.ok, false);
  assert.match(fail.text, /lines 40\.00% is under the floor of 90%/);
  assert.match(fail.text, /\n {2}b \(shell\.html:8\)/);
  assert.match(gate(m, { lines: 0, functions: 60 }).text, /functions 50\.00% is under the floor of 60%/);
  // Nothing measured at all reads as full, and lists nothing missed: the runner refuses that case itself.
  const none = gate({ lines: { total: 0, covered: 0, missed: [] }, functions: { total: 0, covered: 0, missed: [] } }, { lines: 100, functions: 100 });
  assert.equal(none.ok, true);
  assert.doesNotMatch(none.text, /no browser test ran/);
});
