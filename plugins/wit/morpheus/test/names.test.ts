import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { test } from "node:test";

const repo = join(import.meta.dirname, "..", "..", "..", "..");

/** Every file under a folder. */
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));

// @req R73
test("no shipped file names a retired product, outside lines marked @legacy", () => {
  // The dashboard's folder keeps its old name until the source layout moves (step 2 of the 1.0
  // plan), so a path segment ending in that name and a slash is allowed for now; step 2 drops this.
  const retired = new RegExp(["mor", "pheus|retro", "spect"].join(""), "i");
  const folder = new RegExp(`[/{}]${["mor", "pheus"].join("")}/`, "gi");
  const files = [...walk(join(repo, "plugins", "wit")), join(repo, "README.md")].filter(
    (f) => basename(f) !== "names.test.ts" && !f.includes("__pycache__"),
  );
  const found: string[] = [];
  for (const f of files)
    readFileSync(f, "utf8")
      .split("\n")
      .forEach((line, i) => {
        if (!line.includes("@legacy") && retired.test(line.replace(folder, "/")))
          found.push(`${relative(repo, f)}:${i + 1}: ${line.trim().slice(0, 100)}`);
      });
  assert.deepEqual(found, []);
});
