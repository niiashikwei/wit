/**
 * The dashboard shell's own script (the <script> in web/src/shell.html after the @inline marker) is
 * not loadable by Node, so the unit coverage gate can't see it. The browser tests record V8's block
 * coverage on every page (test/e2e/fixtures.ts); this merges it, maps it to shell.html's lines and
 * functions, and fails below the floors in build/shell-coverage.json (QUAL-11).
 *
 * Run: npm run coverage:shell (after npm run test:ui).
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type V8Range = { startOffset: number; endOffset: number; count: number };
export type V8Entry = { url: string; source?: string; functions: { functionName: string; isBlockCoverage: boolean; ranges: V8Range[] }[] };
export type Script = { source: string; firstLine: number };
export type Measured = {
  lines: { total: number; covered: number; missed: number[] };
  functions: { total: number; covered: number; missed: { name: string; line: number }[] };
};
export type Floors = { lines: number; functions: number };

/** The shell's script: its text as the browser sees it, and the shell.html line it starts on. */
export function shellScript(html: string): Script {
  const marker = html.indexOf("<!-- @inline lib -->");
  const open = marker < 0 ? -1 : html.indexOf("<script>", marker);
  if (open < 0) throw new Error("shell.html has no <script> after the @inline marker");
  const start = open + "<script>".length;
  const end = html.indexOf("</script>", start);
  return { source: html.slice(start, end), firstLine: html.slice(0, start).split("\n").length };
}

/** A line worth counting: not blank, not only a comment, not only closing brackets. */
const counts = (line: string) => {
  const t = line.trim();
  return t !== "" && !t.startsWith("//") && !t.startsWith("/*") && !t.startsWith("*") && !/^[})\];,]+$/.test(t);
};

/** Merges every page's coverage of the script into lines and functions, by shell.html line. */
export function measure(script: Script, entries: V8Entry[]): Measured {
  const src = script.source;
  const ran = new Uint8Array(src.length);
  const fns = new Map<number, { name: string; ran: boolean }>();
  for (const e of entries) {
    if (e.source !== src) continue;
    // Outer ranges first, inner ones after: the innermost range says whether a character ran.
    const ranges = e.functions.flatMap((f) => f.ranges).sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
    const mine = new Uint8Array(src.length);
    for (const r of ranges) mine.fill(r.count > 0 ? 1 : 0, r.startOffset, r.endOffset);
    for (let i = 0; i < src.length; i++) ran[i] ||= mine[i]!;
    for (const f of e.functions) {
      const r = f.ranges[0]!;
      if (r.startOffset === 0 && r.endOffset === src.length) continue; // the script itself
      const was = fns.get(r.startOffset);
      fns.set(r.startOffset, { name: f.functionName || "(anonymous)", ran: (was?.ran ?? false) || r.count > 0 });
    }
  }
  const lineOf = (offset: number) => script.firstLine + src.slice(0, offset).split("\n").length - 1;
  const missed: number[] = [];
  let total = 0;
  let offset = 0;
  for (const line of src.split("\n")) {
    if (counts(line)) {
      total++;
      const first = offset + line.length - line.trimStart().length;
      if (!ran[first]) missed.push(lineOf(first));
    }
    offset += line.length + 1;
  }
  const missedFns = [...fns].filter(([, f]) => !f.ran).map(([at, f]) => ({ name: f.name, line: lineOf(at) }));
  return {
    lines: { total, covered: total - missed.length, missed },
    functions: { total: fns.size, covered: fns.size - missedFns.length, missed: missedFns },
  };
}

const pct = (n: number, d: number) => (d ? (n / d) * 100 : 100);

/** Passes when both shares reach their floors; the text names every function no test ran. */
export function gate(m: Measured, floors: Floors): { ok: boolean; text: string } {
  const l = pct(m.lines.covered, m.lines.total);
  const f = pct(m.functions.covered, m.functions.total);
  const under = [
    ...(l < floors.lines ? [`lines ${l.toFixed(2)}% is under the floor of ${floors.lines}%`] : []),
    ...(f < floors.functions ? [`functions ${f.toFixed(2)}% is under the floor of ${floors.functions}%`] : []),
  ];
  const text = [
    `shell.html script: lines ${l.toFixed(2)}% (${m.lines.covered}/${m.lines.total}), functions ${f.toFixed(2)}% (${m.functions.covered}/${m.functions.total}); floors ${floors.lines}% and ${floors.functions}%`,
    ...under,
    ...(m.functions.missed.length ? ["Functions no browser test ran:", ...m.functions.missed.map((x) => `  ${x.name} (shell.html:${x.line})`)] : []),
  ].join("\n");
  return { ok: under.length === 0, text };
}

// Reads what the browser tests wrote and applies the gate; the logic above is what the tests cover.
/* node:coverage disable */
function main() {
  const root = join(import.meta.dirname, "..");
  const dir = join(root, "..", "..", "test-results", "shell-coverage");
  const script = shellScript(readFileSync(join(root, "web", "src", "shell.html"), "utf8"));
  // The fixtures write the shell's source as "@shell": put the text back before measuring.
  const entries: V8Entry[] = (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).flatMap((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as V8Entry[]) : []).map((e) => ({ ...e, source: script.source }));
  if (!entries.length) {
    console.error(`No browser coverage in ${dir}: run npm run test:ui first.`);
    process.exit(1);
  }
  const m = measure(script, entries);
  const r = gate(m, JSON.parse(readFileSync(join(import.meta.dirname, "shell-coverage.json"), "utf8")));
  writeFileSync(join(dir, "..", "shell-uncovered.txt"), `${r.text}\nLines no browser test ran: ${m.lines.missed.join(", ")}\n`);
  console.log(r.text);
  if (!r.ok) process.exit(1);
}
/* node:coverage enable */
/* node:coverage ignore next 3 */
if (import.meta.main) {
  main();
}
