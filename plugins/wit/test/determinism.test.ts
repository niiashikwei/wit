// Branches once covered only by timing or by this machine's own files, now covered in-process (QUAL-4).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { check } from "../src/hooks/update.ts";
import { audit } from "../src/surfaces/audit.ts";

const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), "wit-det-")));

// @req QUAL-4
test("a marketplace entry with no install location is passed over, whatever this machine has installed", () => {
  const cfg = tmp();
  const saved = { ...process.env };
  try {
    mkdirSync(join(cfg, "plugins"), { recursive: true });
    writeFileSync(join(cfg, "plugins", "known_marketplaces.json"), JSON.stringify({ bare: {} }));
    // Never the real claude command; never a marketplace.json in the current folder.
    Object.assign(process.env, { CLAUDE_CONFIG_DIR: cfg, WIT_HOME: join(cfg, "wit"), WIT_CLAUDE_BIN: join(cfg, "no-claude") });
    assert.equal(check(true, 1).error, "Wit's marketplace wasn't found");
  } finally {
    process.env = saved;
  }
});

// @req QUAL-4
test("a skill file that can't be read is audited as empty, not raced against", () => {
  const root = tmp();
  mkdirSync(join(root, ".claude", "skills", "x"), { recursive: true });
  symlinkSync(join(root, "missing"), join(root, ".claude", "skills", "x", "SKILL.md"));
  assert.deepEqual(JSON.parse(audit(root)).findings, []);
});
