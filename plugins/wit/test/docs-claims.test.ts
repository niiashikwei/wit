// The competitors page must not say Wit reads one product when it reads six (PKG-12).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { PRODUCT_NAMES } from "../web/src/lens.js";

const doc = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "docs", "wit-competitors.md"), "utf8");

// @req PKG-12
test("the competitors page does not claim Wit reads Claude Code only", () => {
  assert.doesNotMatch(doc, /reads Claude Code only|Claude Code only/i);
});

// @req PKG-12
test("the roadmap's more-agents line names every product Wit reads", () => {
  const line = doc.split("\n").find((l) => l.startsWith("- **More agents."))!;
  assert.ok(line, "the More agents line is missing");
  for (const f of ["codex", "gemini-cli", "aider", "copilot", "cursor"]) assert.ok(line.includes(PRODUCT_NAMES[f as keyof typeof PRODUCT_NAMES]!), `${f} is not named`);
});
