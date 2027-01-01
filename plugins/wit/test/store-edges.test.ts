// The data store's exact edges: the shipped defaults, the salt's privacy, the metrics timestamp, the
// savings rule, the "k" boundary, line counting at its buffer and cap, and the command-family allowlist.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { DEFAULTS, commandFamily, countLines, fmtTokens, h, limitsOutput, loadState, loadTuning, log, recordSaving, stateDir, withState, writeAtomic } from "../src/hooks/store.ts";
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
    // The failure-keeping prefix the bash hint suggests is not the command (SAVE-1).
    ["set -o pipefail; pytest | tail -n 60", "pytest"],
    ["  set  -euo  pipefail && npm test", "npm test"],
    ["set -o pipefail\nCI=1 npm test", "npm test"],
    ["set -o pipefail", "other"],
    ["set -x; pytest", "other"],
    ["echo set -o pipefail; pytest", "other"],
  ];
  for (const [cmd, want] of cases) assert.equal(commandFamily(cmd), want, cmd);
});

// @req HOOK-5 SAVE-1
test("a command limits its output with -q, | tail or | head, each on its own, and not otherwise", () => {
  for (const cmd of ["pytest -q", "pytest | tail -n 60", "pytest | head"]) assert.equal(limitsOutput(cmd), true, cmd);
  for (const cmd of ["pytest", "pytest tests-q", "tail log", "head log", ""]) assert.equal(limitsOutput(cmd), false, cmd);
});

/** A clock that only waiting moves, starting at a whole second; `waits` is each wait's arguments after its array. */
function fakeClock(t: TestContext) {
  const clock = { now: 1_800_000_000_000, waits: [] as unknown[][] };
  t.mock.method(Date, "now", () => clock.now);
  t.mock.method(Atomics, "wait", (_: Int32Array, ...args: number[]) => {
    clock.waits.push(args);
    clock.now += args[2]!;
    return "timed-out";
  });
  return clock;
}
/** Session `s`'s lock as another hook made it, `at` ms on the clock. */
function lockedAt(at: number) {
  mkdirSync(stateDir(), { recursive: true });
  const path = join(stateDir(), "s.lock");
  writeFileSync(path, "");
  utimesSync(path, at / 1000, at / 1000);
  return path;
}

// @req HOOK-3
test("a session's state is changed under its lock: the lock is there during the change, gone after it, and gone when the change fails", () => {
  withHome(() => {
    const lock = join(stateDir(), "s.lock");
    const got = withState("s", (s) => {
      assert.ok(existsSync(lock));
      s.saved = 5;
      return "done";
    });
    assert.equal(got, "done");
    assert.equal(loadState("s").saved, 5);
    assert.throws(() => withState("s", (s) => { s.saved = 6; throw new Error("no"); }), /^Error: no$/);
    assert.equal(loadState("s").saved, 5, "a failed change writes nothing");
    assert.deepEqual(readdirSync(stateDir()), ["s.json"]);
  });
});

// @req HOOK-3 HOOK-6 PERF-2
test("a lock another hook holds is waited for, 2 ms at a time and 50 ms in all; then the caller is told, nothing is changed and nothing throws", (t) => {
  withHome(() => {
    const clock = fakeClock(t);
    const lock = lockedAt(clock.now);
    const never = () => assert.fail("changed without the lock");
    assert.equal(withState("s", never), null);
    assert.deepEqual(clock.waits, Array(25).fill([0, 0, 2]));
    assert.deepEqual(readdirSync(stateDir()), ["s.lock"], "the other hook's lock is left alone");
    // A lock whose age can't be read (let go between the two looks) is not one to take over.
    symlinkSync(join(stateDir(), "gone"), lock.replace("s.lock", "t.lock"));
    assert.equal(withState("t", never), null);
  });
});

// @req HOOK-3
test("a lock let go while a hook waits is had at once", (t) => {
  withHome(() => {
    const clock = fakeClock(t);
    const lock = lockedAt(clock.now);
    t.mock.method(Atomics, "wait", () => { renameSync(lock, `${lock}.gone`); return "timed-out"; });
    assert.equal(withState("s", () => "had"), "had");
  });
});

// @req HOOK-3
test("a lock older than 2 seconds was left by a hook that crashed, and is taken over; one of exactly 2 seconds is not", (t) => {
  withHome(() => {
    const clock = fakeClock(t);
    lockedAt(clock.now);
    clock.now += 2001;
    assert.equal(withState("s", () => "had"), "had");
    assert.deepEqual(clock.waits, [], "with no wait");
    // At exactly 2 s it is still waited for; the first wait makes it older, and it is taken then.
    clock.now = 1_800_000_010_000;
    lockedAt(clock.now);
    clock.now += 2000;
    assert.equal(withState("s", () => "had"), "had");
    assert.deepEqual(clock.waits, [[0, 0, 2]]);
  });
});

// @req HOOK-3 HOOK-6
test("a lock another hook removes first, a crashed one's or this hook's own, breaks nothing", (t) => {
  withHome(() => {
    const at = 1_800_000_000_000;
    const lock = lockedAt(at);
    let looks = 0;
    t.mock.method(Date, "now", () => {
      if (++looks === 2) rmSync(lock); // after its age was read, before it is taken over
      return at + 3000;
    });
    assert.equal(withState("s", () => "had"), "had");
    assert.equal(looks, 2);
    assert.equal(withState("s", () => (rmSync(lock), "done")), "done");
    assert.deepEqual(readdirSync(stateDir()), ["s.json"]);
  });
});

// @req HOOK-3 HOOK-6
test("a lock that can't be made at all, in a folder that can't be written, is an error at once: the hook stays silent instead of waiting", (t) => {
  withHome(() => {
    const clock = fakeClock(t);
    mkdirSync(stateDir(), { recursive: true });
    chmodSync(stateDir(), 0o555);
    try {
      assert.throws(() => withState("s", () => "had"), /EACCES/);
      assert.deepEqual(clock.waits, []);
    } finally {
      chmodSync(stateDir(), 0o755);
    }
  });
});

// @req HOOK-3
test("a file written whole goes through a temporary file of this process's own, so two writers never share one", () => {
  withHome((dir) => {
    const path = join(dir, "f.json");
    writeFileSync(`${path}.tmp`, "another writer's");
    writeAtomic(path, "mine");
    assert.equal(readFileSync(path, "utf8"), "mine");
    assert.equal(readFileSync(`${path}.tmp`, "utf8"), "another writer's");
    assert.deepEqual(readdirSync(dir).sort(), ["f.json", "f.json.tmp"], "and its own is gone");
  });
});
