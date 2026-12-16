// The data store's exact edges: the shipped defaults, the salt's privacy, the metrics timestamp, the
// savings rule, the "k" boundary, line counting at its buffer and cap, and the command-family allowlist.
import assert from "node:assert/strict";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULTS, commandFamily, countLines, fmtTokens, h, loadState, loadTuning, log, recordSaving } from "../src/hooks/store.ts";
import { tempDir } from "./hooks-helpers.ts";

const MB = 1024 * 1024;

/** Runs `fn` with WIT_HOME (and optionally WIT_METRICS) pointed at a fresh folder. */
function withHome<T>(fn: (dir: string) => T, metrics?: string): T {
  const saved = { WIT_HOME: process.env.WIT_HOME, WIT_METRICS: process.env.WIT_METRICS };
  const dir = tempDir("wit-store-edges-");
  process.env.WIT_HOME = dir;
  if (metrics === undefined) delete process.env.WIT_METRICS;
  else process.env.WIT_METRICS = metrics;
  try {
    return fn(dir);
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

/** A file of `bytes` newlines, then `tail`. */
function newlines(bytes: number, tail = "") {
  const path = join(tempDir("wit-lines-"), "f.txt");
  writeFileSync(path, Buffer.concat([Buffer.alloc(bytes, 10), Buffer.from(tail)]));
  return path;
}

// @req PRIV-1
test("the salt is 16 random bytes written readable by the owner only (0600)", () => {
  withHome((dir) => {
    const first = h("x"); // the first hash in this process creates the salt
    const path = join(dir, ".salt");
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.match(readFileSync(path, "utf8"), /^[0-9a-f]{32}$/);
    assert.equal(h("x"), first);
  });
});

// @req HOOK-1 HOOK-2 TUNE-2 TUNE-3
test("with no tuning.json the shipped defaults apply: version 1, warn at 800 lines, noisy over 20000 bytes, CLAUDE.md over 200 lines", () => {
  withHome(() => {
    const t = loadTuning();
    assert.equal(t.version, 1);
    assert.equal(t.pinned, false);
    assert.deepEqual(t.read_guard, { mode: "warn", max_lines: 800 });
    assert.deepEqual(t.bash, { noisy_bytes: 20000, noisy_families: {} });
    assert.equal(t.claude_md_max_lines, 200);
    assert.deepEqual(DEFAULTS.read_guard, { mode: "warn", max_lines: 800 });
  });
});

// @req PRIV-1
test("each metrics line is stamped with the time in whole seconds", () => {
  withHome((dir) => {
    const before = Math.floor(Date.now() / 1000);
    log({ e: "x" });
    const after = Math.floor(Date.now() / 1000);
    const { ts } = JSON.parse(readFileSync(join(dir, "metrics.jsonl"), "utf8"));
    assert.ok(Number.isInteger(ts) && ts >= before && ts <= after, `ts ${ts} not in [${before}, ${after}]`);
  });
});

// @req SAVE-1
test("a new session's state starts with nothing saved", () => {
  withHome(() => assert.deepEqual(loadState("fresh"), { denied: {}, bash_warn: {}, saved: 0 }));
});

// @req SAVE-1 PRIV-2
test("a saving counts only when it is positive and metrics are on", () => {
  withHome((dir) => {
    const s = loadState("s");
    recordSaving("s", s, "read", 0);
    recordSaving("s", s, "read", -5);
    assert.equal(s.saved, 0);
    assert.throws(() => readFileSync(join(dir, "metrics.jsonl")), /ENOENT/, "a zero or negative saving is not logged");
    recordSaving("s", s, "read", 1);
    assert.equal(s.saved, 1);
    const lines = readFileSync(join(dir, "metrics.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(lines.map(({ ts, ...rest }) => rest), [{ e: "saved", s: "s", k: "read", tok: 1 }]);
  });
  withHome((dir) => {
    const s = loadState("s");
    recordSaving("s", s, "read", 50);
    assert.equal(s.saved, 0);
    assert.throws(() => readFileSync(join(dir, "metrics.jsonl")), /ENOENT/);
  }, "off");
});

// @req SAVE-2
test("token counts switch to thousands at exactly 1000, divided by 1000", () => {
  assert.deepEqual([999, 1000, 1051, 100000].map(fmtTokens), ["999", "1.0k", "1.1k", "100.0k"]);
});

// @req PERF-3 HOOK-2
test("line counting counts every newline, including adjacent ones, and none in a file without any", () => {
  assert.equal(countLines(newlines(0)), 0);
  assert.equal(countLines(newlines(0, "no newline here")), 0);
  assert.equal(countLines(newlines(3)), 3);
  assert.equal(countLines(newlines(0, "a\nb\n\nc")), 3);
});

// @req PERF-3 HOOK-2
test("line counting reads a megabyte at a time and never counts a previous chunk's bytes", () => {
  // The second read gets 1 byte; the buffer past it still holds the first megabyte's newlines.
  assert.equal(countLines(newlines(MB, "a")), MB);
  // A cap below one megabyte still reads one whole megabyte, and only one.
  assert.equal(countLines(newlines(3 * MB), 1), MB);
  // A cap of exactly one megabyte stops after the first megabyte.
  assert.equal(countLines(newlines(2 * MB), MB), MB);
});

// @req PERF-3
test("line counting stops at exactly 20 MB by default", () => {
  assert.equal(countLines(newlines(21 * MB)), 20 * MB);
});

// @req PRIV-1
test("command families: env assignments and paths are dropped, only allowlisted names and subcommands are kept", () => {
  const cases: [string, string][] = [
    ["", "other"],
    ["   ", "other"],
    ["FOO=1", "other"],
    ["npm", "npm"],
    ["npm test", "npm test"],
    ["npm foo", "npm"],
    ["npm foo test", "npm"],
    ["FOO=1 BAR_2=x npm test", "npm test"],
    ["/usr/bin/git status", "git status"],
    ["./bin/git", "git"],
    ["myscript test", "other"],
    ["status git", "other"],
  ];
  for (const [cmd, want] of cases) assert.equal(commandFamily(cmd), want, cmd);
});
