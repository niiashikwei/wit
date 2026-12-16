/**
 * Mutation testing (QUAL-12). 100% coverage proves every line ran under a test, not that a test
 * would notice it being wrong. This makes small wrong changes to the critical modules listed in
 * build/mutation.json, one at a time: a comparison moved across its boundary, == for !=, && for ||,
 * a dropped !, + for -, * for /, a number off by one, true for false. It runs the test files that
 * import the module against each, and every change must make a test fail (or hang). A change no test
 * catches fails verify, unless build/mutation.json lists it as equivalent (it can't change behaviour)
 * with a reason.
 *
 * Run: npm run mutate (every module), or npm run mutate -- src/core/budget.ts (one).
 */
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { basename, join } from "node:path";
import ts from "typescript";

export type Mutant = { file: string; line: number; col: number; start: number; end: number; original: string; replacement: string; id: string };
export type Run = "pass" | "fail" | "timeout";
export type Result = { file: string; id: string; line: number; outcome: "killed" | "survived" | "timeout" | "flaky" };
export type Config = { equivalent: { id: string; reason: string }[] };

const SWAP: Partial<Record<ts.SyntaxKind, string>> = {
  [ts.SyntaxKind.LessThanToken]: "<=",
  [ts.SyntaxKind.LessThanEqualsToken]: "<",
  [ts.SyntaxKind.GreaterThanToken]: ">=",
  [ts.SyntaxKind.GreaterThanEqualsToken]: ">",
  [ts.SyntaxKind.EqualsEqualsEqualsToken]: "!==",
  [ts.SyntaxKind.ExclamationEqualsEqualsToken]: "===",
  [ts.SyntaxKind.EqualsEqualsToken]: "!=",
  [ts.SyntaxKind.ExclamationEqualsToken]: "==",
  [ts.SyntaxKind.AmpersandAmpersandToken]: "||",
  [ts.SyntaxKind.BarBarToken]: "&&",
  [ts.SyntaxKind.PlusToken]: "-",
  [ts.SyntaxKind.MinusToken]: "+",
  [ts.SyntaxKind.AsteriskToken]: "/",
  [ts.SyntaxKind.SlashToken]: "*",
};

/** Lines the coverage gate ignores (`node:coverage ignore next N`, `disable` … `enable`): not mutated either. */
function ignoredLines(source: string): Set<number> {
  const lines = source.split("\n");
  const out = new Set<number>();
  let off = false;
  lines.forEach((text, i) => {
    const n = i + 1;
    if (/node:coverage disable/.test(text)) off = true;
    if (off) out.add(n);
    if (/node:coverage enable/.test(text)) off = false;
    const next = /node:coverage ignore next(?: (\d+))?/.exec(text);
    if (next) for (let k = 1; k <= Number(next[1] ?? 1); k++) out.add(n + k);
  });
  return out;
}

/** A + that joins text, not numbers: a string or template on either side (left-leaning chains too). */
const stringy = (n: ts.Node): boolean =>
  ts.isStringLiteral(n) ||
  ts.isNoSubstitutionTemplateLiteral(n) ||
  ts.isTemplateExpression(n) ||
  (ts.isParenthesizedExpression(n) && stringy(n.expression)) ||
  (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken && (stringy(n.left) || stringy(n.right)));

/** Every mutant of a module's code, in source order. Types, imports and ignored lines have none. */
export function mutants(source: string, file = ""): Mutant[] {
  const sf = ts.createSourceFile(file || "x.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const ignored = ignoredLines(source);
  const out: Mutant[] = [];
  const add = (start: number, end: number, replacement: string) => {
    const { line, character } = sf.getLineAndCharacterOfPosition(start);
    if (ignored.has(line + 1)) return;
    const original = source.slice(start, end);
    out.push({ file, line: line + 1, col: character + 1, start, end, original, replacement, id: `${file}:${line + 1}:${character + 1} ${original} → ${replacement}` });
  };
  const visit = (n: ts.Node): void => {
    if (ts.isTypeNode(n) || ts.isImportDeclaration(n) || ts.isTypeAliasDeclaration(n) || ts.isInterfaceDeclaration(n)) return;
    if (ts.isBinaryExpression(n)) {
      const op = n.operatorToken;
      const to = SWAP[op.kind];
      if (to && !(op.kind === ts.SyntaxKind.PlusToken && (stringy(n.left) || stringy(n.right)))) add(op.getStart(sf), op.getEnd(), to);
    } else if (ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.ExclamationToken) {
      add(n.getStart(sf), n.getEnd(), n.operand.getText(sf));
    } else if (ts.isNumericLiteral(n)) {
      add(n.getStart(sf), n.getEnd(), String(Number(n.text) + 1));
    } else if (n.kind === ts.SyntaxKind.TrueKeyword || n.kind === ts.SyntaxKind.FalseKeyword) {
      add(n.getStart(sf), n.getEnd(), n.kind === ts.SyntaxKind.TrueKeyword ? "false" : "true");
    }
    n.forEachChild(visit);
  };
  visit(sf);
  return out.sort((a, b) => a.start - b.start);
}

export const applyMutant = (source: string, m: Mutant) => source.slice(0, m.start) + m.replacement + source.slice(m.end);

/** The test files (`*.test.ts`, in the tests folder) that import the module, named from the plugin root. */
export function importers(testDir: string, modulePath: string): string[] {
  const needle = `"../${modulePath}"`;
  return readdirSync(testDir)
    .filter((f) => f.endsWith(".test.ts") && readFileSync(join(testDir, f), "utf8").includes(needle))
    .sort()
    .map((f) => `${basename(testDir)}/${f}`);
}

/**
 * What a mutant's runs say. Passing once survives. A failure or timeout counts only if a second run
 * (with twice the time) fails or times out too; otherwise it was the machine, not the tests: flaky.
 */
export function judge(first: Run, second?: Run): Result["outcome"] {
  if (first === "pass") return "survived";
  if (second === "pass") return "flaky";
  return first === "timeout" && second === "timeout" ? "timeout" : "killed";
}

const pct = (n: number, d: number) => `${((n / d) * 100).toFixed(2)}%`;
const caught = (rs: Result[]) => rs.filter((r) => r.outcome === "killed" || r.outcome === "timeout").length;

/** Passes when every mutant was caught or is listed, with a reason, as equivalent, and no listing is stale. */
export function gate(results: Result[], config: Config): { ok: boolean; text: string } {
  const listed = new Map(config.equivalent.map((e) => [e.id, e.reason]));
  const survivors = results.filter((r) => r.outcome === "survived");
  const unexplained = survivors.filter((r) => !listed.has(r.id));
  const survivorIds = new Set(survivors.map((r) => r.id));
  const flaky = results.filter((r) => r.outcome === "flaky");
  const stale = config.equivalent.filter((e) => !survivorIds.has(e.id));
  const reasonless = config.equivalent.filter((e) => !e.reason.trim());
  const files = [...new Set(results.map((r) => r.file))];
  const equivalent = survivors.length - unexplained.length;
  const text = [
    `Mutation testing: ${caught(results)} of ${results.length} caught (${pct(caught(results), results.length)})${equivalent ? `, ${equivalent} listed as equivalent` : ""}`,
    ...files.map((f) => {
      const rs = results.filter((r) => r.file === f);
      return `  ${f}  ${caught(rs)} of ${rs.length} caught`;
    }),
    ...(unexplained.length ? ["No test caught:", ...unexplained.map((r) => `  ${r.id}`)] : []),
    ...(flaky.length ? ["Caught once, then passed (a test that is unreliable under load):", ...flaky.map((r) => `  ${r.id}`)] : []),
    ...stale.map((e) => `Listed as equivalent but caught or gone: ${e.id}`),
    ...reasonless.map((e) => `Listed as equivalent with no reason: ${e.id}`),
  ].join("\n");
  return { ok: unexplained.length === 0 && flaky.length === 0 && stale.length === 0 && reasonless.length === 0, text };
}

// Copies the repository per worker, runs each mutant's tests there, and applies the gate; the logic
// above is what the tests cover.
/* node:coverage disable */
const run = (cwd: string, files: string[], timeoutMs: number) =>
  new Promise<Run>((done) => {
    const child = spawn(process.execPath, ["--test", "--import", "./plugins/wit/test/setup.ts", "--test-reporter=dot", ...files.map((f) => `plugins/wit/${f}`)], { cwd, stdio: "ignore", detached: true });
    const timer = setTimeout(() => {
      try { process.kill(-child.pid!, "SIGKILL"); } catch { /* gone */ }
      done("timeout");
    }, timeoutMs);
    child.on("exit", (code) => { clearTimeout(timer); done(code === 0 ? "pass" : "fail"); });
  });

async function main() {
  const plugin = join(import.meta.dirname, "..");
  const repo = join(plugin, "..", "..");
  const config = JSON.parse(readFileSync(join(import.meta.dirname, "mutation.json"), "utf8")) as Config & { modules: string[] };
  const only = process.argv.slice(2);
  const modules = only.length ? only : config.modules;
  const workers = Math.max(1, Math.min(6, availableParallelism() - 2));
  const copies = Array.from({ length: workers }, () => {
    const dir = mkdtempSync(join(tmpdir(), "wit-mutate-"));
    cpSync(repo, dir, { recursive: true, filter: (src) => !/\/(\.git|node_modules|test-results|coverage|dist)(\/|$)/.test(src.slice(repo.length)) });
    symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
    return dir;
  });
  const jobs: { m: Mutant; tests: string[]; timeoutMs: number; source: string }[] = [];
  for (const mod of modules) {
    const tests = importers(join(plugin, "test"), mod);
    if (!tests.length) throw new Error(`No test file imports ${mod}`);
    const source = readFileSync(join(plugin, mod), "utf8");
    const t0 = Date.now();
    if ((await run(copies[0]!, tests, 300_000)) !== "pass") throw new Error(`${mod}'s tests fail before any change: ${tests.join(" ")}`);
    // Measured with the machine idle; the mutants run several at a time, so leave room.
    const timeoutMs = Math.max(60_000, (Date.now() - t0) * 6);
    for (const m of mutants(source, mod)) jobs.push({ m, tests, timeoutMs, source });
  }
  console.log(`${jobs.length} mutants in ${modules.length} modules, ${workers} at a time`);
  const results: Result[] = [];
  let next = 0;
  await Promise.all(
    copies.map(async (dir) => {
      while (next < jobs.length) {
        const { m, tests, timeoutMs, source } = jobs[next++]!;
        const path = join(dir, "plugins", "wit", m.file);
        writeFileSync(path, applyMutant(source, m));
        const first = await run(dir, tests, timeoutMs);
        const second = first === "pass" ? undefined : await run(dir, tests, timeoutMs * 2);
        writeFileSync(path, source);
        results.push({ file: m.file, id: m.id, line: m.line, outcome: judge(first, second) });
        if (results.length % 50 === 0) console.log(`  ${results.length} of ${jobs.length}`);
      }
    }),
  );
  for (const dir of copies) rmSync(dir, { recursive: true, force: true });
  results.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.id.localeCompare(b.id));
  // A run over some modules judges only listings in those modules.
  const scoped = { equivalent: config.equivalent.filter((e) => modules.some((m) => e.id.startsWith(`${m}:`))) };
  const r = gate(results, scoped);
  const out = join(repo, "test-results", "mutation");
  if (!existsSync(out)) mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "results.json"), JSON.stringify(results, null, 1));
  writeFileSync(join(out, "report.txt"), `${r.text}\n`);
  console.log(r.text);
  if (!r.ok) process.exit(1);
}
/* node:coverage enable */
/* node:coverage ignore next 3 */
if (import.meta.main) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
