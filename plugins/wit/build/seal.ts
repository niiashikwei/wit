/**
 * Sealed held-out corpora (DEF-6, plan §Accuracy). A detector family's corpus, `test/corpus/<family>/`,
 * is written and sealed before the family's first detector commit: its `SEAL.json` records the sha-256
 * of every file in the folder. Verify runs this check, which fails when
 * - a corpus file no longer has its sealed hash, is missing, or is new and unsealed;
 * - a commit on HEAD's history that touches the family's detector (`src/analyze/detectors/<family>.ts`
 *   or `<family>-*.ts`, the longest family name winning) doesn't have the commit that last wrote
 *   `SEAL.json` as a strict ancestor, so a detector is never tuned on the corpus that measures it;
 * - `SEAL.json` is uncommitted, or changed since HEAD, while the family has a detector file;
 * - a file anywhere under `src/analyze/detectors/` is not `index.ts`, `<family>.ts` or `<family>-*.ts`
 *   directly in it (a folder, or a file of another kind, is refused), or belongs to no sealed family.
 *
 * `verifyCorpora` adds each sealed corpus's layout (`corpusProblems` in corpus-layout.ts), and reports an
 * `expect.json` that is missing or isn't JSON rather than throwing.
 *
 * `node plugins/wit/build/seal.ts` checks both (`main`), exiting 1 on any problem;
 * `node plugins/wit/build/seal.ts --write <family>` seals.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { corpusProblems } from "./corpus-layout.ts";

export const CORPUS = "plugins/wit/test/corpus";
export const DETECTORS = "plugins/wit/src/analyze/detectors";
export type Seal = { family: string; files: Record<string, string> };

/** Every file under `dir`, as a sorted `/`-separated path relative to it. */
function filesUnder(dir: string, prefix = ""): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? filesUnder(dir, `${prefix}${e.name}/`) : [`${prefix}${e.name}`]))
    .sort();
}

/** What the family's folder holds now: each file but SEAL.json with its sha-256. */
function sealNow(root: string, family: string): Seal {
  const dir = join(root, CORPUS, family);
  const files: Record<string, string> = {};
  for (const p of filesUnder(dir)) if (p !== "SEAL.json") files[p] = createHash("sha256").update(readFileSync(join(dir, p))).digest("hex");
  return { family, files };
}

/** Seal a family's corpus as it stands: writes and returns its SEAL.json. */
export function writeSeal(root: string, family: string): Seal {
  const seal = sealNow(root, family);
  writeFileSync(join(root, CORPUS, family, "SEAL.json"), `${JSON.stringify(seal, null, 2)}\n`);
  return seal;
}

/** The family a detector file belongs to: the longest of `families` it is `<family>.ts` or `<family>-*.ts` of, or null. */
export function familyOf(file: string, families: string[]): string | null {
  const mine = families.filter((f) => file === `${f}.ts` || (file.startsWith(`${f}-`) && file.endsWith(".ts")));
  return mine.sort((a, b) => b.length - a.length)[0] ?? null;
}

const lines = (text: string) => text.split("\n").filter(Boolean);
const gitIn = (root: string) => (...args: string[]) => String(execFileSync("git", ["-c", "core.quotepath=off", ...args], { cwd: root })).trim();

/** The families whose corpus folder holds a SEAL.json, sorted. */
function sealedFamilies(root: string): string[] {
  const corpus = join(root, CORPUS);
  return (existsSync(corpus) ? readdirSync(corpus) : []).filter((f) => existsSync(join(corpus, f, "SEAL.json"))).sort();
}

/** Each sealed corpus file that no longer has its sealed hash, is missing, or is new and unsealed. */
function tampered(root: string, families: string[]): string[] {
  const out: string[] = [];
  for (const f of families) {
    const sealed = JSON.parse(readFileSync(join(root, CORPUS, f, "SEAL.json"), "utf8")) as Seal;
    const now = sealNow(root, f).files;
    if (sealed.family !== f) out.push(`${f}: SEAL.json names family ${sealed.family}`);
    for (const [p, hash] of Object.entries(sealed.files)) {
      if (!(p in now)) out.push(`${f}: ${p} is sealed but missing`);
      else if (now[p] !== hash) out.push(`${f}: ${p} changed after it was sealed`);
    }
    for (const p of Object.keys(now)) if (!(p in sealed.files)) out.push(`${f}: ${p} is not sealed`);
  }
  return out;
}

/** Each detector file that belongs to no sealed family, and each commit that touches a family's detector before its seal. */
function outOfOrder(root: string, families: string[]): string[] {
  const out: string[] = [];
  const git = gitIn(root);
  const name = (p: string) => p.slice(DETECTORS.length + 1);
  const isDetector = (p: string) => !name(p).includes("/") && p.endsWith(".ts");
  // Detector files: those in the working tree, at any depth, and every one HEAD's history ever held.
  const here = existsSync(join(root, DETECTORS)) ? filesUnder(join(root, DETECTORS)).map((n) => `${DETECTORS}/${n}`) : [];
  const ever = lines(git("log", "--full-history", "--format=", "--name-only", "HEAD", "--", DETECTORS));
  const detectors = [...new Set([...here, ...ever])].filter(isDetector).sort();
  for (const p of here) {
    if (!isDetector(p)) out.push(`${p} is not a detector file: only index.ts, <family>.ts and <family>-*.ts sit in ${DETECTORS}, with no folders`);
    else if (name(p) !== "index.ts" && familyOf(name(p), families) === null) out.push(`${p} belongs to no sealed corpus (${CORPUS}/<family>/SEAL.json)`);
  }

  for (const f of families) {
    const mine = detectors.filter((p) => familyOf(name(p), families) === f);
    if (!mine.length) continue;
    const sealPath = `${CORPUS}/${f}/SEAL.json`;
    const seal = git("log", "-1", "--format=%H", "HEAD", "--", sealPath);
    if (!seal) {
      out.push(`${f}: SEAL.json must be committed before its detector (${mine.join(", ")})`);
      continue;
    }
    if (git("status", "--porcelain", "--", sealPath)) {
      out.push(`${f}: SEAL.json changed after its detector was written`);
      continue;
    }
    const after = new Set(lines(git("rev-list", "--ancestry-path", `${seal}..HEAD`)));
    for (const c of lines(git("log", "--full-history", "--format=%H", "HEAD", "--", ...mine)).reverse())
      if (!after.has(c)) out.push(`${f}: commit ${c.slice(0, 7)} touches its detector before the corpus was sealed in ${seal.slice(0, 7)}`);
  }
  return out;
}

/** What doesn't hold in the repository at `root`: tampered corpora, and detectors written before their seal. */
export function checkSeals(root: string): string[] {
  const families = sealedFamilies(root);
  return [...tampered(root, families), ...outOfOrder(root, families)];
}

/** A sealed corpus's layout problems: its `expect.json` missing or not JSON, or what `corpusProblems` finds. */
function layoutOf(root: string, family: string): string[] {
  const dir = join(root, CORPUS, family);
  if (!existsSync(join(dir, "expect.json"))) return [`${family}: expect.json is missing`];
  let expect: unknown;
  try {
    expect = JSON.parse(readFileSync(join(dir, "expect.json"), "utf8"));
  } catch {
    return [`${family}: expect.json is not JSON`];
  }
  return corpusProblems(family, expect, filesUnder(dir));
}

/** Everything verify checks of the corpora: the seals, then each sealed corpus's layout (`corpusProblems`). */
export function verifyCorpora(root: string): string[] {
  return [...checkSeals(root), ...sealedFamilies(root).flatMap((f) => layoutOf(root, f))];
}

const USAGE = "Usage: node plugins/wit/build/seal.ts [--write <family>]";

/** The CLI on the repository at `root`: verify (exit 1 on any problem) or `--write <family>`; anything else prints the usage, exit 2. */
export function main(root: string, argv: string[], log: (line: string) => void = console.log): number {
  const [flag, family, ...rest] = argv;
  if (flag === undefined) {
    const problems = verifyCorpora(root);
    log(problems.length ? `Sealed corpora that don't hold (${problems.length}):\n${problems.map((p) => `  ${p}`).join("\n")}` : "Every sealed corpus holds, and was sealed before its detector.");
    return problems.length ? 1 : 0;
  }
  if (flag !== "--write" || family === undefined || rest.length || !/^[a-z0-9][a-z0-9-]*$/.test(family)) return (log(USAGE), 2);
  if (!existsSync(join(root, CORPUS, family))) return (log(`No corpus folder ${CORPUS}/${family} to seal.`), 2);
  log(`Sealed ${CORPUS}/${family}: ${Object.keys(writeSeal(root, family).files).length} files.`);
  return 0;
}

/* node:coverage ignore next */
if (import.meta.main) process.exitCode = main(join(import.meta.dirname, "..", "..", ".."), process.argv.slice(2));
