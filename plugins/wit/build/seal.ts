/**
 * Sealed held-out corpora (DEF-6, plan §Accuracy). A detector family's corpus, `test/corpus/<family>/`,
 * is written and sealed before the family's first detector commit: its `SEAL.json` records the sha-256
 * of every file in the folder. Verify runs this check, which fails when
 * - a corpus file no longer has its sealed hash, is missing, or is new and unsealed;
 * - a commit on HEAD's history that touches the family's detector (`src/analyze/detectors/<family>.ts`
 *   or `<family>-*.ts`, the longest family name winning) doesn't have the commit that last wrote
 *   `SEAL.json` as a strict ancestor, so a detector is never tuned on the corpus that measures it
 *   (but the seal's own commit, when the seal is attested: see below);
 * - `SEAL.json` is uncommitted, or changed since HEAD, while the family has a detector file;
 * - a file anywhere under `src/analyze/detectors/` is not `index.ts`, `<family>.ts` or `<family>-*.ts`
 *   directly in it (a folder, or a file of another kind, is refused), or belongs to no sealed family;
 * - an attestation that any commit of HEAD's history first recorded is changed or gone: first by the order of the
 *   commits on every line of that history (a side branch a merge dropped too), whatever their dates.
 *
 * The recorded proof (QUAL-15). A release squashed into one commit holds each seal and its detector together,
 * and the history that proved their order is gone. So before a release is squashed,
 * `node plugins/wit/build/seal.ts --attest <the unsquashed branch>` proves the order on that branch's full
 * history and records it in `build/seal-attested.json`: family -> the sha-256 of its `SEAL.json` (`seal`),
 * the commit that sealed it (`sealedIn`) and the commit the order was proved at (`provedAt`). It writes
 * nothing unless every sealed family with a detector is in order there with the `SEAL.json` the folder
 * holds, and never rewrites an entry. An attested seal excuses one commit only, the one that last wrote
 * that `SEAL.json`; a corpus resealed or edited no longer has the attested sha-256, so it loses the proof.
 *
 * `verifyCorpora` adds each sealed corpus's layout (`corpusProblems` in corpus-layout.ts), and reports an
 * `expect.json` that is missing or isn't JSON rather than throwing.
 *
 * `node plugins/wit/build/seal.ts` checks both (`main`), exiting 1 on any problem;
 * `node plugins/wit/build/seal.ts --write <family>` seals; `--attest <ref>` records the proof.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { corpusProblems } from "./corpus-layout.ts";

export const CORPUS = "plugins/wit/test/corpus";
export const DETECTORS = "plugins/wit/src/analyze/detectors";
export const ATTESTED = "plugins/wit/build/seal-attested.json";
export type Seal = { family: string; files: Record<string, string> };
/** One family's recorded proof: its SEAL.json's sha-256, the commit that sealed it, and the commit whose history proved the order. */
export type Attestation = { seal: string; sealedIn: string; provedAt: string };
type Attested = Record<string, Attestation | undefined>;
/** Every field of an attestation: the append-only check compares each, and a field added to the type must be named here to compile. */
const ATTESTATION_FIELDS = Object.keys({ seal: true, sealedIn: true, provedAt: true } satisfies Record<keyof Attestation, true>) as (keyof Attestation)[];

const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");
/** A family's SEAL.json, as a path from the repository's root. */
const sealPath = (family: string) => `${CORPUS}/${family}/SEAL.json`;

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
  for (const p of filesUnder(dir)) if (p !== "SEAL.json") files[p] = sha256(readFileSync(join(dir, p)));
  return { family, files };
}

/** Seal a family's corpus as it stands: writes and returns its SEAL.json. */
export function writeSeal(root: string, family: string): Seal {
  const seal = sealNow(root, family);
  writeFileSync(join(root, sealPath(family)), `${JSON.stringify(seal, null, 2)}\n`);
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
  return (existsSync(corpus) ? readdirSync(corpus) : []).filter((f) => existsSync(join(root, sealPath(f)))).sort();
}

/** Each sealed corpus file that no longer has its sealed hash, is missing, or is new and unsealed. */
function tampered(root: string, families: string[]): string[] {
  const out: string[] = [];
  for (const f of families) {
    const sealed = JSON.parse(readFileSync(join(root, sealPath(f)), "utf8")) as Seal;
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

/** What git prints, or null when the command fails (a path the commit doesn't hold, a name that is no commit); git's complaint is not shown. */
function gitOrNull(root: string, ...args: string[]): Buffer | null {
  try {
    return execFileSync("git", args, { cwd: root, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return null;
  }
}

const detectorName = (p: string) => p.slice(DETECTORS.length + 1);
const isDetector = (p: string) => !detectorName(p).includes("/") && p.endsWith(".ts");
/** The files under the detectors folder now (`here`, at any depth), and the detector files among them and every one `ref`'s history ever held (`all`). */
function detectorFiles(root: string, git: (...args: string[]) => string, ref: string): { here: string[]; all: string[] } {
  const here = existsSync(join(root, DETECTORS)) ? filesUnder(join(root, DETECTORS)).map((n) => `${DETECTORS}/${n}`) : [];
  const ever = lines(git("log", "--full-history", "--format=", "--name-only", ref, "--", DETECTORS));
  return { here, all: [...new Set([...here, ...ever])].filter(isDetector).sort() };
}

/**
 * The order of a family's seal and detector in `ref`'s history: the last commit there to write its SEAL.json
 * ("" when none did), and each commit touching the detector files `mine` that doesn't have it as a strict ancestor.
 */
function ordered(git: (...args: string[]) => string, ref: string, family: string, mine: string[]): { seal: string; early: string[] } {
  const seal = git("log", "-1", "--format=%H", ref, "--", sealPath(family));
  if (!seal) return { seal, early: [] };
  const after = new Set(lines(git("rev-list", "--ancestry-path", `${seal}..${ref}`)));
  return { seal, early: lines(git("log", "--full-history", "--format=%H", ref, "--", ...mine)).reverse().filter((c) => !after.has(c)) };
}
/** Each family with the detector files among `detectors` that are its own; a family with none has no order to prove and is left out. */
function withDetectors(families: string[], detectors: string[]): [family: string, mine: string[]][] {
  return families.map((f): [string, string[]] => [f, detectors.filter((p) => familyOf(detectorName(p), families) === f)]).filter(([, mine]) => mine.length > 0);
}
const early = (family: string, c: string, seal: string) => `${family}: commit ${c.slice(0, 7)} touches its detector before the corpus was sealed in ${seal.slice(0, 7)}`;

/** The attestations `text` holds, or null when it is not a JSON object. */
function attestations(text: string): Attested | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Attested) : null;
  } catch {
    return null;
  }
}
/** The attestations in the working tree: none when there is no file, null when it is not a JSON object. */
function attestedNow(root: string): Attested | null {
  return existsSync(join(root, ATTESTED)) ? attestations(readFileSync(join(root, ATTESTED), "utf8")) : {};
}
const NOT_ATTESTATIONS = `${ATTESTED} is not a JSON object of attestations`;

/** How each family's order holds, and what doesn't: problems, and the families proved by HEAD's history or by their attestation. */
type Order = { problems: string[]; byHistory: string[]; byAttestation: string[] };

/**
 * Each detector file that belongs to no sealed family, and each commit that touches a family's detector before its seal.
 * A seal whose sha-256 is attested excuses the commit that holds it, where a squash put seal and detector together.
 */
function outOfOrder(root: string, families: string[], attested: Attested): Order {
  const out: string[] = [];
  const order: Order = { problems: out, byHistory: [], byAttestation: [] };
  const git = gitIn(root);
  // Detector files: those in the working tree, at any depth, and every one HEAD's history ever held.
  const { here, all: detectors } = detectorFiles(root, git, "HEAD");
  for (const p of here) {
    if (!isDetector(p)) out.push(`${p} is not a detector file: only index.ts, <family>.ts and <family>-*.ts sit in ${DETECTORS}, with no folders`);
    else if (detectorName(p) !== "index.ts" && familyOf(detectorName(p), families) === null) out.push(`${p} belongs to no sealed corpus (${CORPUS}/<family>/SEAL.json)`);
  }

  for (const [f, mine] of withDetectors(families, detectors)) {
    const found = ordered(git, "HEAD", f, mine);
    if (!found.seal) {
      out.push(`${f}: SEAL.json must be committed before its detector (${mine.join(", ")})`);
      continue;
    }
    if (git("status", "--porcelain", "--", sealPath(f))) {
      out.push(`${f}: SEAL.json changed after its detector was written`);
      continue;
    }
    const excused = attested[f]?.seal === sha256(readFileSync(join(root, sealPath(f)))) ? found.seal : "";
    const wrong = found.early.filter((c) => c !== excused);
    for (const c of wrong) out.push(early(f, c, found.seal));
    if (!wrong.length) (found.early.length ? order.byAttestation : order.byHistory).push(f);
  }
  return order;
}

/**
 * Each family whose attestation is not the first one HEAD's history recorded for it, with the commit that recorded it:
 * an attestation is only ever added. A commit that deletes the file, or where it is not a JSON object, holds none.
 */
function attestationProblems(root: string, now: Attested | null): string[] {
  const out = now ? [] : [NOT_ATTESTATIONS];
  const seen = new Set<string>();
  for (const c of lines(gitIn(root)("log", "--full-history", "--topo-order", "--format=%H", "HEAD", "--", ATTESTED)).reverse()) {
    for (const [f, was] of Object.entries(attestations(String(gitOrNull(root, "show", `${c}:${ATTESTED}`) ?? "")) ?? {})) {
      if (seen.has(f)) continue;
      seen.add(f);
      const is = now?.[f];
      if (!ATTESTATION_FIELDS.every((k) => was?.[k] === is?.[k])) out.push(`${f}: its attestation in ${c.slice(0, 7)} was changed or removed`);
    }
  }
  return out;
}

/**
 * Prove, on the full history of the commit `at`, that every sealed family with a detector was sealed before it, and
 * record each proof in `build/seal-attested.json`. A family is proved when `at` holds the SEAL.json the folder holds
 * and every commit there that touches its detector has the seal's commit as a strict ancestor. A family already
 * attested with this seal is left as it is; one attested with another seal is a problem, as is a file that can't be
 * read. Returns the problems, or the families added: any problem writes nothing, and an entry is never rewritten.
 */
export function attest(root: string, at: string): { problems: string[]; added: string[] } {
  const git = gitIn(root);
  const families = sealedFamilies(root);
  const now = attestedNow(root);
  if (!now) return { problems: [NOT_ATTESTATIONS], added: [] };
  const detectors = detectorFiles(root, git, at).all;
  const problems: string[] = [];
  const added: Record<string, Attestation> = {};
  for (const [f, mine] of withDetectors(families, detectors)) {
    const seal = sha256(readFileSync(join(root, sealPath(f))));
    if (Object.hasOwn(now, f)) {
      if (now[f]?.seal !== seal) problems.push(`${f}: already attested with another seal, and an attestation is never rewritten`);
      continue;
    }
    const there = gitOrNull(root, "show", `${at}:${sealPath(f)}`);
    if (!there || sha256(there) !== seal) {
      problems.push(`${f}: the SEAL.json in ${at.slice(0, 7)} is not the one in the folder`);
      continue;
    }
    const found = ordered(git, at, f, mine);
    for (const c of found.early) problems.push(early(f, c, found.seal));
    if (!found.early.length) added[f] = { seal, sealedIn: found.seal, provedAt: at };
  }
  const names = Object.keys(added);
  if (problems.length || !names.length) return { problems, added: [] };
  const all: Attested = { ...now, ...added };
  writeFileSync(join(root, ATTESTED), `${JSON.stringify(Object.fromEntries(Object.keys(all).sort().map((f) => [f, all[f]])), null, 2)}\n`);
  return { problems, added: names };
}

/** The seal check's findings on the repository at `root`: tampered corpora, detectors out of order, attestations changed. */
function audit(root: string): Order {
  const families = sealedFamilies(root);
  const now = attestedNow(root);
  const order = outOfOrder(root, families, now ?? {});
  return { ...order, problems: [...tampered(root, families), ...order.problems, ...attestationProblems(root, now)] };
}

/** What doesn't hold in the repository at `root`: tampered corpora, detectors written before their seal, and attestations changed or removed. */
export function checkSeals(root: string): string[] {
  return audit(root).problems;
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

/** Everything verify checks of the corpora, with how each family's order is proved: the seals, then each sealed corpus's layout (`corpusProblems`). */
function verified(root: string): Order {
  const seals = audit(root);
  return { ...seals, problems: [...seals.problems, ...sealedFamilies(root).flatMap((f) => layoutOf(root, f))] };
}

/** What verify finds wrong with the corpora: the seals' problems, then each sealed corpus's layout problems. */
export function verifyCorpora(root: string): string[] {
  return verified(root).problems;
}

const USAGE = "Usage: node plugins/wit/build/seal.ts [--write <family> | --attest <ref>]";

/** `--attest <ref>`: exit 2 when `ref` names no commit, 1 when it doesn't prove every seal (nothing is written), 0 when the proofs are recorded. */
function attestFrom(root: string, ref: string, log: (line: string) => void): number {
  const commit = gitOrNull(root, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`);
  if (!commit) return (log(`No commit ${ref} here to attest from.`), 2);
  const at = String(commit).trim();
  const { problems, added } = attest(root, at);
  if (problems.length) return (log(`Nothing attested, ${ref} doesn't prove every seal (${problems.length}):\n${problems.map((p) => `  ${p}`).join("\n")}`), 1);
  log(added.length ? `Attested from ${ref} (${at.slice(0, 7)}): ${added.join(", ")}. Commit ${ATTESTED}.` : `Nothing new to attest from ${ref}: every sealed family with a detector already has its attestation.`);
  return 0;
}

/**
 * The CLI on the repository at `root`: verify (exit 1 on any problem), `--write <family>` or `--attest <ref>`;
 * anything else prints the usage, exit 2.
 */
export function main(root: string, argv: string[], log: (line: string) => void = console.log): number {
  const [flag, arg, ...rest] = argv;
  if (flag === undefined) {
    const { problems, byHistory, byAttestation } = verified(root);
    log(
      problems.length
        ? `Sealed corpora that don't hold (${problems.length}):\n${problems.map((p) => `  ${p}`).join("\n")}`
        : `Every sealed corpus holds, and was sealed before its detector (${byHistory.length} proved by this history, ${byAttestation.length} by ${ATTESTED}).`,
    );
    return problems.length ? 1 : 0;
  }
  if (arg === undefined || rest.length) return (log(USAGE), 2);
  if (flag === "--attest") return attestFrom(root, arg, log);
  if (flag !== "--write" || !/^[a-z0-9][a-z0-9-]*$/.test(arg)) return (log(USAGE), 2);
  if (!existsSync(join(root, CORPUS, arg))) return (log(`No corpus folder ${CORPUS}/${arg} to seal.`), 2);
  log(`Sealed ${CORPUS}/${arg}: ${Object.keys(writeSeal(root, arg).files).length} files.`);
  return 0;
}

/* node:coverage ignore next */
if (import.meta.main) process.exitCode = main(join(import.meta.dirname, "..", "..", ".."), process.argv.slice(2));
