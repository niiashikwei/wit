import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { test } from "node:test";

const repo = join(import.meta.dirname, "..", "..", "..");

/** Every file under a folder. */
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));

// @req PKG-3
test("no shipped file names a retired product, outside lines marked @legacy", () => {
  // The old dashboard and CI products, and the separate tool Wit 2.0 absorbed (its name and its command).
  const retired = new RegExp(["mor", "pheus|retro", "spect|\\bai[-_ ]?t", "ed\\b|(^|[\\s`(/])\\/t", "ed\\b"].join(""), "i");
  const files = [...walk(join(repo, "plugins", "wit")), join(repo, "README.md"), join(repo, "CHANGELOG.md")].filter(
    (f) => basename(f) !== "names.test.ts" && !f.includes("__pycache__"),
  );
  const found: string[] = [];
  for (const f of files)
    readFileSync(f, "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (!line.includes("@legacy") && retired.test(line))
          found.push(`${relative(repo, f)}:${i + 1}: ${line.trim().slice(0, 100)}`);
      });
  assert.deepEqual(found, []);
});
