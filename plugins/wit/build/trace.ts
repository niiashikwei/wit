/**
 * Requirement ↔ test traceability: REQUIREMENTS.md's `| PREFIX-n | … |` rows against the `// @req PREFIX-n …`
 * line above each `test(` in plugins/wit/test (unit tests) and plugins/wit/test/e2e/*.spec.ts (the
 * Playwright specs). A requirement that nothing on screen or in the local HTTP API shows is listed in
 * test/e2e/not-e2e.json with its layer (cli or internal) and why; every other one is user-visible and
 * owes an e2e test. `npm run trace` prints the matrix; test/traceability.test.ts fails the build on a gap.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "..", "..");
const testDir = join(root, "plugins", "wit", "test");
const e2eDir = join(testDir, "e2e");

/**
 * Whether a user-visible requirement without an e2e test fails the build. Off while the e2e suite is
 * being filled in (it is reported instead); on once every user-visible requirement has its spec.
 */
export const E2E_STRICT = false;

/** Requirement ID → its text. */
export function requirements(): Map<string, string> {
  const text = readFileSync(join(root, "REQUIREMENTS.md"), "utf8");
  return new Map([...text.matchAll(/^\| ([A-Z]+-\d+) \| (.+?) \|$/gm)].filter((m) => !m[1]!.startsWith("AT-")).map((m) => [m[1]!, m[2]!]));
}

/** The absorbed-requirements table: each AT row with the Wit requirement IDs that meet it (PKG-7). */
export function absorbed(): { id: string; was: string; ids: string[]; how: string }[] {
  const text = readFileSync(join(root, "REQUIREMENTS.md"), "utf8");
  return [...text.matchAll(/^\| (AT-\d+) \| (.+?) \| (.*?) \| (.+?) \|$/gm)].map((m) => ({ id: m[1]!, was: m[2]!, ids: m[3]!.match(/[A-Z]+-\d+/g) ?? [], how: m[4]! }));
}

/** Every test as [file, name, requirement IDs]; an untagged test has none. */
export function tests(): [string, string, string[]][] {
  const found: [string, string, string[]][] = [];
  for (const f of readdirSync(testDir).filter((f) => f.endsWith(".test.ts")).sort()) {
    const lines = readFileSync(join(testDir, f), "utf8").split("\n");
    lines.forEach((line, i) => {
      const m = line.match(/^test\("(.*?)",/);
      if (!m) return;
      const tag = i ? lines[i - 1]!.match(/^\/\/ @req ((?:[A-Z]+-\d+ ?)+)$/) : null;
      found.push([f, m[1]!, tag ? tag[1]!.trim().split(" ") : []]);
    });
  }
  return found;
}

/** Requirement ID → the tests citing it. */
export function testsByRequirement(): Map<string, string[]> {
  const by = new Map<string, string[]>();
  for (const [f, name, reqs] of tests()) for (const r of reqs) by.set(r, [...(by.get(r) ?? []), `${f}: ${name}`]);
  return by;
}

/** Every e2e test as [spec file, name, requirement IDs]: `test("…"` or `test(\`…\``, indented or not (a test in a loop). */
export function e2eTests(): [string, string, string[]][] {
  const found: [string, string, string[]][] = [];
  for (const f of readdirSync(e2eDir).filter((f) => f.endsWith(".spec.ts")).sort()) {
    const lines = readFileSync(join(e2eDir, f), "utf8").split("\n");
    lines.forEach((line, i) => {
      const m = line.match(/^\s*test\((["'`])(.*?)\1,/);
      if (!m) return;
      const tag = i ? lines[i - 1]!.match(/^\s*\/\/ @req ((?:[A-Z]+-\d+ ?)+)$/) : null;
      found.push([f, m[2]!, tag ? tag[1]!.trim().split(" ") : []]);
    });
  }
  return found;
}

/** Requirement ID → the e2e tests citing it. */
export function e2eByRequirement(): Map<string, string[]> {
  const by = new Map<string, string[]>();
  for (const [f, name, reqs] of e2eTests()) for (const r of reqs) by.set(r, [...(by.get(r) ?? []), `${f}: ${name}`]);
  return by;
}

/** A requirement nothing on screen or in the HTTP API shows: its layer (cli or internal) and why. */
export type NotE2e = { id: string; layer: string; reason: string };
/** test/e2e/not-e2e.json: the requirements that owe no e2e test. */
export function notE2e(): NotE2e[] {
  return JSON.parse(readFileSync(join(e2eDir, "not-e2e.json"), "utf8"));
}

/**
 * What is wrong with the e2e gate: a listed requirement that is unknown, listed twice, of another layer,
 * without a reason, or tagged in an e2e spec all the same; and, when `strict`, a user-visible
 * requirement (not listed) with no e2e test.
 */
export function e2eProblems(g: { reqs: Map<string, string>; tagged: Map<string, string[]>; listed: NotE2e[] }, strict: boolean): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const l of g.listed) {
    if (seen.has(l.id)) out.push(`${l.id} is listed twice in not-e2e.json`);
    seen.add(l.id);
    if (!g.reqs.has(l.id)) out.push(`${l.id} in not-e2e.json is not a requirement`);
    if (g.tagged.has(l.id)) out.push(`${l.id} is in not-e2e.json and tagged in an e2e spec (${g.tagged.get(l.id)!.join("; ")})`);
    if (l.layer !== "cli" && l.layer !== "internal") out.push(`${l.id} in not-e2e.json has layer ${l.layer}, not cli or internal`);
    if (!l.reason?.trim()) out.push(`${l.id} in not-e2e.json has no reason`);
  }
  if (strict) for (const id of g.reqs.keys()) if (!seen.has(id) && !g.tagged.has(id)) out.push(`${id} is user-visible and has no e2e test`);
  return out.sort();
}

/** The matrix `npm run trace` prints: per requirement its unit and e2e tests, then the totals. */
export function traceReport(): string {
  const reqs = requirements();
  const by = testsByRequirement();
  const e2e = e2eByRequirement();
  const listed = new Map(notE2e().map((l) => [l.id, l]));
  const out: string[] = [];
  for (const [id, text] of reqs) {
    const names = by.get(id) ?? [];
    const specs = e2e.get(id) ?? [];
    const layer = listed.get(id)?.layer;
    out.push(`${id.padEnd(9)} ${String(names.length).padStart(3)} unit ${String(specs.length).padStart(3)} e2e ${layer ? `(${layer}) ` : ""}${text.slice(0, 90)}`);
    for (const n of names) out.push(`               - ${n}`);
    for (const n of specs) out.push(`               - e2e ${n}`);
  }
  const all = tests();
  out.push("");
  out.push(`${reqs.size} requirements, ${all.length} tests, ${[...reqs.keys()].filter((r) => !by.has(r)).length} untested`);
  const at = absorbed();
  out.push(`${at.length} absorbed requirements, ${at.filter((a) => !a.ids.length || a.ids.some((r) => !by.has(r))).length} unmet`);
  const visible = [...reqs.keys()].filter((r) => !listed.has(r));
  out.push(`${visible.length} user-visible requirements, ${visible.filter((r) => !e2e.has(r)).length} without an e2e test`);
  return out.join("\n");
}

if (import.meta.main) console.log(traceReport());
