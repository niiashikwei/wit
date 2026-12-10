/**
 * Requirement ↔ test traceability: REQUIREMENTS.md's `| PREFIX-n | … |` rows against the `// @req PREFIX-n …`
 * line above each `test(` in plugins/wit/test. `npm run trace` prints the matrix;
 * test/traceability.test.ts fails the build on a gap.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "..", "..");
const testDir = join(root, "plugins", "wit", "test");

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

if (import.meta.main) {
  const reqs = requirements();
  const by = testsByRequirement();
  for (const [id, text] of reqs) {
    const names = by.get(id) ?? [];
    console.log(`${id.padEnd(7)} ${String(names.length).padStart(3)} tests  ${text.slice(0, 90)}`);
    for (const n of names) console.log(`               - ${n}`);
  }
  const all = tests();
  console.log(`\n${reqs.size} requirements, ${all.length} tests, ${[...reqs.keys()].filter((r) => !by.has(r)).length} untested`);
  const at = absorbed();
  console.log(`${at.length} absorbed requirements, ${at.filter((a) => !a.ids.length || a.ids.some((r) => !by.has(r))).length} unmet`);
}
