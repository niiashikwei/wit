/**
 * Mutation testing (QUAL-12). 100% coverage proves every line ran under a test, not that a test
 * would notice it being wrong. This makes small wrong changes to the critical modules listed in
 * build/mutation.json, one at a time: a comparison moved across its boundary, == for !=, && for ||,
 * a dropped !, + for -, * for /, a number off by one, true for false. It runs the test files that
 * import the module against each, and every change must make a test fail (or hang). A change no test
 * catches fails verify, unless build/mutation.json lists it as equivalent (it can't change behaviour)
 * with a reason.
 *
 * A module whose source, test files, everything those tests import, the plugin's other files (what a
 * test reaches by path, and this tool), the lockfile, its equivalent listings and the operators
 * version are all unchanged since a full pass is skipped and reported as unchanged: the hashes of
 * them all are the key in the repository's ignored .cache folder, written only after the module
 * passed in full under a key that still held when it finished, and dropped when it fails.
 *
 * Run: npm run mutate (every module), npm run mutate -- src/core/budget.ts (one), and add
 * --no-cache to run every mutant whatever the cache says.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import ts from "typescript";
import { ignoredLines } from "./branch-gate.ts";

export type Mutant = { file: string; line: number; col: number; start: number; end: number; original: string; replacement: string; id: string };
export type Run = "pass" | "fail" | "timeout";
export type Result = { file: string; id: string; line: number; outcome: "killed" | "survived" | "timeout" | "flaky" };
export type Config = { equivalent: { id: string; reason: string }[] };
/** A module's last full pass: the key it passed under, when, and what it caught. */
export type CacheEntry = { key: string; date: string; caught: number; total: number; equivalent: number };
export type Cache = Record<string, CacheEntry>;

/** Bump when what mutants() makes changes (SWAP, the kinds of node, what is skipped), so every module runs again. */
export const OPERATORS = 1;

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

const pct = (n: number, d: number) => `${(d ? (n / d) * 100 : 100).toFixed(2)}%`;
const caught = (rs: Result[]) => rs.filter((r) => r.outcome === "killed" || r.outcome === "timeout").length;

/**
 * Passes when every mutant was caught or is listed, with a reason, as equivalent, and no listing is
 * stale. Modules skipped as unchanged (`cached`) passed in full under the same key, so they count in
 * the total as they were.
 */
export function gate(results: Result[], config: Config, cached: ({ file: string } & CacheEntry)[] = []): { ok: boolean; text: string } {
  const listed = new Map(config.equivalent.map((e) => [e.id, e.reason]));
  const survivors = results.filter((r) => r.outcome === "survived");
  const unexplained = survivors.filter((r) => !listed.has(r.id));
  const survivorIds = new Set(survivors.map((r) => r.id));
  const flaky = results.filter((r) => r.outcome === "flaky");
  const stale = config.equivalent.filter((e) => !survivorIds.has(e.id));
  const reasonless = config.equivalent.filter((e) => !e.reason.trim());
  const files = [...new Set(results.map((r) => r.file))];
  const equivalent = survivors.length - unexplained.length + cached.reduce((n, c) => n + c.equivalent, 0);
  const total = results.length + cached.reduce((n, c) => n + c.total, 0);
  const all = caught(results) + cached.reduce((n, c) => n + c.caught, 0);
  const text = [
    `Mutation testing: ${all} of ${total} caught (${pct(all, total)})${equivalent ? `, ${equivalent} listed as equivalent` : ""}`,
    ...files.map((f) => {
      const rs = results.filter((r) => r.file === f);
      return `  ${f}  ${caught(rs)} of ${rs.length} caught`;
    }),
    ...cached.map((c) => `  ${c.file}  unchanged since ${c.date}, ${c.caught} of ${c.total} caught${c.equivalent ? `, ${c.equivalent} listed as equivalent` : ""}`),
    ...(unexplained.length ? ["No test caught:", ...unexplained.map((r) => `  ${r.id}`)] : []),
    ...(flaky.length ? ["Caught once, then passed (a test that is unreliable under load):", ...flaky.map((r) => `  ${r.id}`)] : []),
    ...stale.map((e) => `Listed as equivalent but caught or gone: ${e.id}`),
    ...reasonless.map((e) => `Listed as equivalent with no reason: ${e.id}`),
  ].join("\n");
  return { ok: unexplained.length === 0 && flaky.length === 0 && stale.length === 0 && reasonless.length === 0, text };
}

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const CODE = /\.(ts|tsx|mts|js|mjs)$/;

/** The files a file imports by relative path that exist, then theirs, and so on: packages are left out. */
function closure(roots: string[]): string[] {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file) || !existsSync(file)) return;
    seen.add(file);
    if (!CODE.test(file)) return;
    for (const { fileName } of ts.preProcessFile(readFileSync(file, "utf8"), true, true).importedFiles) {
      if (fileName.startsWith(".")) visit(join(dirname(file), fileName));
    }
  };
  roots.forEach(visit);
  return [...seen].sort();
}

/** Left out of the inputs: built output, browser tests (never run by node --test) and installed packages. */
const UNREAD = /^(dist|test\/e2e)$|(^|\/)node_modules$/;

/**
 * The hash of every file under the plugin a test can reach by path rather than import (a script it
 * spawns, a hooks.json it reads, a fixture, the mutation tool itself), plus the extra files named
 * (the lockfile, which fixes the typescript the mutator parses with). Test files are left out: each
 * module's key names its own.
 */
export function inputs(plugin: string, extra: string[] = []): string {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, e.name);
      const rel = relative(plugin, path);
      if (e.isDirectory()) {
        if (!UNREAD.test(rel)) walk(path);
      } else if (!rel.endsWith(".test.ts")) files.push(path);
    }
  };
  walk(plugin);
  return sha(JSON.stringify([...files.sort(), ...extra].map((f) => [relative(plugin, f), sha(readFileSync(f))])));
}

/**
 * A module's cache key: the hashes of its source, of the given test files (those that import it, and
 * the setup every run loads), of everything they import however deep, of its equivalent listings, of
 * the operators version and of the plugin's other files (`inputs`). Any change to one of them is a
 * different key.
 */
export function moduleKey(plugin: string, mod: string, tests: string[], equivalent: Config["equivalent"], operators = OPERATORS, shared = inputs(plugin)): string {
  const files = closure([mod, ...tests].map((f) => join(plugin, f))).map((f) => [relative(plugin, f), sha(readFileSync(f))]);
  return sha(JSON.stringify({ operators, tests, files, shared, equivalent: [...equivalent].sort((a, b) => a.id.localeCompare(b.id)) }));
}

/** The module's last full pass when it passed under this key; nothing with --no-cache. */
export const fromCache = (cache: Cache, mod: string, key: string, noCache: boolean): CacheEntry | undefined =>
  !noCache && cache[mod]?.key === key ? cache[mod] : undefined;

/** The cache without the module's entry. */
const forget = (cache: Cache, mod: string): Cache => Object.fromEntries(Object.entries(cache).filter(([m]) => m !== mod));

/**
 * The cache with this run of the module in it, if the module passed in full; otherwise the cache
 * without it, even under the same key, so a module that failed is never skipped as caught.
 */
export function remember(cache: Cache, mod: string, key: string, results: Result[], equivalent: Config["equivalent"], date: string): Cache {
  if (!gate(results, { equivalent }).ok) return forget(cache, mod);
  const listed = new Set(equivalent.map((e) => e.id));
  return { ...cache, [mod]: { key, date, caught: caught(results), total: results.length, equivalent: results.filter((r) => listed.has(r.id)).length } };
}

/** Where the cache lives: the repository's own ignored .cache folder. */
export const cacheFile = (repo: string) => join(repo, ".cache", "mutation.json");

export function loadCache(file: string): Cache {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Cache;
  } catch {
    return {};
  }
}

export function saveCache(file: string, cache: Cache) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(cache, null, 1)}\n`);
}

/** The command line: the modules named (none is every module), and whether --no-cache was given. */
export const args = (argv: string[]) => ({ modules: argv.filter((a) => a !== "--no-cache"), noCache: argv.includes("--no-cache") });

/** Copies of the repository to run mutants in, one per spare core up to six; none with nothing to run. */
export const workerCount = (ran: number, cores: number) => (ran ? Math.max(1, Math.min(6, cores - 2)) : 0);

/** What a worker's copy of the repository takes: not git, the cache, packages (linked instead) or output. */
export const copied = (repo: string) => (src: string) => !/\/(\.git|\.cache|node_modules|test-results|coverage|dist)(\/|$)/.test(src.slice(repo.length));

/** Runs a module's test files in a copy of the repository: pass, fail or timeout. */
export type Runner = (cwd: string, files: string[], timeoutMs: number) => Promise<Run>;
type Planned = { mod: string; key: string; tests: string[] };
type Hit = { file: string } & CacheEntry;
type Job = { m: Mutant; tests: string[]; timeoutMs: number; source: string };

/** Which modules are skipped as unchanged since a full pass, and which run in full, with their keys. */
function plan(plugin: string, modules: string[], cache: Cache, noCache: boolean, key: (mod: string, tests: string[]) => string) {
  const hits: Hit[] = [];
  const ran: Planned[] = [];
  for (const mod of modules) {
    const tests = importers(join(plugin, "test"), mod);
    if (!tests.length) throw new Error(`No test file imports ${mod}`);
    const k = key(mod, tests);
    const hit = fromCache(cache, mod, k, noCache);
    if (hit) hits.push({ file: mod, ...hit });
    else ran.push({ mod, key: k, tests });
  }
  return { hits, ran };
}

/**
 * Gates the run and saves the cache. A run over some modules judges only listings in those modules;
 * a skipped module's listings were judged in the full pass its key records. Each module that passed
 * in full is remembered under its key, unless its files changed while it ran (the key no longer
 * describes what was tested); a failing one is forgotten.
 */
function record(store: string, cache: Cache, hits: Hit[], ran: Planned[], results: Result[], listings: (mod: string) => Config["equivalent"], date: string, rekey: (p: Planned) => string) {
  const r = gate(results, { equivalent: ran.flatMap((p) => listings(p.mod)) }, hits);
  let next = cache;
  for (const p of ran) {
    next = rekey(p) === p.key ? remember(next, p.mod, p.key, results.filter((x) => x.file === p.mod), listings(p.mod), date) : forget(next, p.mod);
  }
  saveCache(store, next);
  return r;
}

/** Each module's tests, run once with no change (they must pass), timed to set its mutants' timeout. */
async function baselines(plugin: string, ran: Planned[], run: (files: string[], timeoutMs: number) => Promise<Run>) {
  const jobs: Job[] = [];
  for (const { mod, tests } of ran) {
    const source = readFileSync(join(plugin, mod), "utf8");
    const t0 = Date.now();
    if ((await run(tests, 300_000)) !== "pass") throw new Error(`${mod}'s tests fail before any change: ${tests.join(" ")}`);
    // Measured with the machine idle; the mutants run several at a time, so leave room.
    const timeoutMs = Math.max(60_000, (Date.now() - t0) * 6);
    for (const m of mutants(source, mod)) jobs.push({ m, tests, timeoutMs, source });
  }
  return jobs;
}

/** Every job, shared out across the copies: each mutant written in, its tests run (twice unless they pass), the source put back. */
async function execute(jobs: Job[], copies: string[], run: Runner, log: (s: string) => void) {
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
        if (results.length % 50 === 0) log(`  ${results.length} of ${jobs.length}`);
      }
    }),
  );
  return results.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.id.localeCompare(b.id));
}

/**
 * npm run mutate: plans which modules run, copies the repository per worker (into `tmp`), runs the
 * baselines and mutants with `run`, gates the results, saves the cache and writes the report under
 * test-results/mutation.
 */
export async function mutate(o: { plugin: string; repo: string; argv: string[]; run: Runner; cores: number; date: string; tmp: string; log: (s: string) => void }) {
  const { plugin, repo } = o;
  const config = JSON.parse(readFileSync(join(plugin, "build", "mutation.json"), "utf8")) as Config & { modules: string[] };
  const { modules: only, noCache } = args(o.argv);
  const listings = (mod: string) => config.equivalent.filter((e) => e.id.startsWith(`${mod}:`));
  const extra = [join(repo, "package-lock.json")];
  const keyer = () => {
    const shared = inputs(plugin, extra);
    return (mod: string, tests: string[]) => moduleKey(plugin, mod, [...tests, "test/setup.ts"], listings(mod), OPERATORS, shared);
  };
  const store = cacheFile(repo);
  const cache = loadCache(store);
  const { hits, ran } = plan(plugin, only.length ? only : config.modules, cache, noCache, keyer());
  const workers = workerCount(ran.length, o.cores);
  const copies: string[] = [];
  try {
    for (let i = 0; i < workers; i++) {
      const dir = mkdtempSync(join(o.tmp, "wit-mutate-"));
      copies.push(dir);
      cpSync(repo, dir, { recursive: true, filter: copied(repo) });
      symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
    }
    const jobs = await baselines(plugin, ran, (files, timeoutMs) => o.run(copies[0]!, files, timeoutMs));
    o.log(`${jobs.length} mutants in ${ran.length} modules, ${workers} at a time${hits.length ? `; ${hits.length} unchanged since a full pass` : ""}`);
    const results = await execute(jobs, copies, o.run, o.log);
    const after = keyer();
    const r = record(store, cache, hits, ran, results, listings, o.date, (p) => after(p.mod, p.tests));
    const out = join(repo, "test-results", "mutation");
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "results.json"), JSON.stringify(results, null, 1));
    writeFileSync(join(out, "report.txt"), `${r.text}\n`);
    return r;
  } finally {
    for (const dir of copies) rmSync(dir, { recursive: true, force: true });
  }
}

// Spawns node --test in a worker's copy; mutate() and everything above are what the tests cover.
/* node:coverage disable */
const run: Runner = (cwd, files, timeoutMs) =>
  new Promise<Run>((done) => {
    const child = spawn(process.execPath, ["--test", "--import", "./plugins/wit/test/setup.ts", "--test-reporter=dot", ...files.map((f) => `plugins/wit/${f}`)], { cwd, stdio: "ignore", detached: true });
    const timer = setTimeout(() => {
      try { process.kill(-child.pid!, "SIGKILL"); } catch { /* gone */ }
      done("timeout");
    }, timeoutMs);
    child.on("exit", (code) => { clearTimeout(timer); done(code === 0 ? "pass" : "fail"); });
  });

if (import.meta.main) {
  const plugin = join(import.meta.dirname, "..");
  mutate({ plugin, repo: join(plugin, "..", ".."), argv: process.argv.slice(2), run, cores: availableParallelism(), date: new Date().toISOString().slice(0, 10), tmp: tmpdir(), log: console.log })
    .then((r) => {
      console.log(r.text);
      if (!r.ok) process.exit(1);
    })
    .catch((e) => { console.error(e); process.exit(1); });
}
/* node:coverage enable */
