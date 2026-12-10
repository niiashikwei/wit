// Boundaries the main suites don't reach, one per test, so every line, branch and function of
// src/ and web/src/ is exercised (QUAL-4): ties and orderings, records missing a field, a command
// that can't start, and the opt-in local tooling (`wit guard`, `wit init --pre-push`).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { best, type Metric } from "../src/analyze/health.ts";
import { session_end } from "../src/hooks/handlers.ts";
import { snapshot } from "../src/hooks/snapshot.ts";
import { summarizeTranscript } from "../src/hooks/tuner.ts";
import { main as update, notice } from "../src/hooks/update.ts";
import { project, TOOLS } from "../src/surfaces/api.ts";
import { audit, tokenReport } from "../src/surfaces/audit.ts";
import { type Io, main as cli } from "../src/surfaces/cli.ts";
import { guard, stagedDiff } from "../src/surfaces/guard.ts";
import { block, hooksDir, prePush } from "../src/surfaces/prepush.ts";
import { renderLevers, renderResources } from "../web/src/views.js";
import { type Json, Wit, tempDir } from "./hooks-helpers.ts";
import { tmp } from "./sdlc-helpers.ts";

/** Points the in-process modules at a fresh data home (and HOME) for one test. */
function isolated() {
  const w = new Wit();
  const keys = ["WIT_HOME", "HOME", "CLAUDE_CONFIG_DIR", "WIT_CLAUDE_BIN", "PATH", "WIT_UPDATE_CHECK"] as const;
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  Object.assign(process.env, { WIT_HOME: w.home, HOME: w.env.HOME, CLAUDE_CONFIG_DIR: w.env.CLAUDE_CONFIG_DIR });
  delete process.env.WIT_UPDATE_CHECK;
  const restore = () => {
    for (const k of keys) if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  };
  return { w, restore };
}

const git = (cwd: string, ...a: string[]) =>
  execFileSync("git", a, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x" } });
function repo() {
  const root = tmp("wit-repo-");
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "core.hooksPath", ".git/hooks"); // ignore any global hooks path
  return root;
}
function io() {
  const out: string[] = [];
  const err: string[] = [];
  const codes: number[] = [];
  return { out, err, codes, io: { log: (l: string) => void out.push(l), error: (l: string) => void err.push(l), exit: (c: number) => void codes.push(c) } satisfies Partial<Io> };
}

// @req QUAL-3
test("a review stage takes its best known metric, whatever order the routes come in", () => {
  const m = (status: Metric["status"]) => ({ status }) as Metric;
  assert.equal(best([m("good"), m("bad")]), "good");
  assert.equal(best([m("warn"), m("bad"), m("unknown")]), "warn");
});

// @req COST-9 COST-10
test("the cost levers table marks a hook with no known event and one that isn't on every call", () => {
  const html = renderLevers({ context: { replies: 1, heavyReplies: 0, overCap: 0, overCapShare: null, bands: [] }, ci: { calls: 0, cost: 0, perCall: null, contextPerCall: null, kinds: [] }, hooks: [{ name: "odd", event: null, runs: 120, p50: 400, lostMs: 1000, hot: false }] });
  assert.ok(html.includes("<td>odd</td><td>–</td>"), html);
  assert.ok(!html.includes("odd · every call"));
});

// @req DATA-6
test("the resources view names the folders too large to size quickly", () => {
  const data = {
    sampledAt: Date.now(), machine: { cores: 8, memTotal: 1, diskTotal: 1000, now: null, diskFree: 900 }, now: {}, peak: {}, cpu: {}, memory: {},
    disk: { at: Date.now(), latest: { project: 9 }, series: {}, freeSeries: [], unmeasured: ["node_modules", "<big>"] },
    commands: { test: { runs: 0, failed: 0, p50: null, p95: null, totalMs: 0 }, build: { runs: 0, failed: 0, p50: null, p95: null, totalMs: 0 }, recent: [] },
  };
  assert.match(renderResources(data), /Too large to size quickly, tried again daily: node_modules, &lt;big&gt;/);
  assert.ok(!renderResources({ ...data, disk: { ...data.disk, unmeasured: [] } }).includes("Too large"));
});

// @req SAVE-1
test("a denied read followed by another full read, or by an offset alone, is judged correctly", () => {
  const w = new Wit();
  w.env.WIT_GUARD = "nudge";
  w.read(w.big);
  w.post("Read", { file_path: w.big }, "y"); // the full file after all: nothing saved
  assert.equal(w.events().filter((e) => e.e === "saved").length, 0);
  w.read(w.big);
  w.post("Read", { file_path: w.big, offset: 100 }, "y".repeat(400)); // a range by offset only
  const saved = w.events().filter((e) => e.e === "saved");
  assert.equal(saved.length, 1);
  assert.equal(saved[0]!.tok, Math.floor(statSync(w.big).size / 4) - 100);
});

// @req HOOK-6
test("session end survives a tuner that can't be started", async () => {
  const { w, restore } = isolated();
  const exec = process.execPath;
  try {
    process.execPath = join(w.work, "no-such-node");
    session_end({ session_id: "s", transcript_path: "", cwd: w.work }, {} as never);
    await new Promise((r) => setTimeout(r, 100)); // the spawn error arrives asynchronously and is ignored
  } finally {
    process.execPath = exec;
    restore();
  }
});

// @req HOOK-6 INV-2
test("the snapshot hook survives a CLI that can't be started, and needs a folder", async () => {
  const { w, restore } = isolated();
  const exec = process.execPath;
  try {
    snapshot({});
    snapshot({ cwd: 7 });
    process.execPath = join(w.work, "no-such-node");
    snapshot({ cwd: w.work });
    await new Promise((r) => setTimeout(r, 100)); // the spawn error arrives asynchronously and is ignored
  } finally {
    process.execPath = exec;
    restore();
  }
});

// @req TUNE-5
test("transcript records without a message are skipped", () => {
  const { w, restore } = isolated();
  try {
    const tr = join(w.work, "t.jsonl");
    writeFileSync(tr, [{ type: "user" }, { type: "assistant", message: { id: "a", usage: { input_tokens: 3 } } }].map((r) => JSON.stringify(r)).join("\n"));
    summarizeTranscript(tr, "x", "y");
    assert.equal(w.events().find((e) => e.e === "session")!.turns, 1);
  } finally {
    restore();
  }
});

// @req UPD-1
test("an update check reports a claude command that can't start, and finds ~/.claude without CLAUDE_CONFIG_DIR", () => {
  const { w, restore } = isolated();
  try {
    const mp = join(w.work, "mp");
    mkdirSync(join(mp, ".claude-plugin"), { recursive: true });
    writeFileSync(join(mp, ".claude-plugin", "marketplace.json"), JSON.stringify({ plugins: [{ name: "wit", source: "." }] }));
    writeFileSync(join(mp, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "9.9.9" }));
    // No CLAUDE_CONFIG_DIR: the marketplace list is read from ~/.claude.
    delete process.env.CLAUDE_CONFIG_DIR;
    mkdirSync(join(process.env.HOME!, ".claude", "plugins"), { recursive: true });
    writeFileSync(join(process.env.HOME!, ".claude", "plugins", "known_marketplaces.json"), JSON.stringify({ m: { installLocation: mp } }));
    process.env.WIT_CLAUDE_BIN = `/${"a".repeat(5000)}`; // ENAMETOOLONG: not one of the named errors
    const s = JSON.parse(update(["check", "--force"]));
    assert.equal(s.marketplace, "m");
    assert.equal(s.latest, "9.9.9");
    assert.equal(s.error, "plugin marketplace update: OSError");
  } finally {
    restore();
  }
});

// @req UPD-1
test("an update check reports what a failing claude command printed, from stderr or else stdout", () => {
  for (const [name, script, expected] of [["err", "echo oops >&2\nexit 3", /failed: oops/], ["out", "echo said-it\nexit 3", /failed: said-it/]] as const) {
    const { w, restore } = isolated();
    try {
      const mp = join(w.work, "mp");
      mkdirSync(join(mp, ".claude-plugin"), { recursive: true });
      writeFileSync(join(mp, ".claude-plugin", "marketplace.json"), JSON.stringify({ plugins: [{ name: "wit", source: "." }] }));
      writeFileSync(join(mp, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "9.9.9" }));
      delete process.env.CLAUDE_CONFIG_DIR;
      mkdirSync(join(process.env.HOME!, ".claude", "plugins"), { recursive: true });
      writeFileSync(join(process.env.HOME!, ".claude", "plugins", "known_marketplaces.json"), JSON.stringify({ m: { installLocation: mp } }));
      const bin = join(w.work, `fake-claude-${name}`);
      writeFileSync(bin, `#!/bin/sh\n${script}\n`);
      chmodSync(bin, 0o755);
      process.env.WIT_CLAUDE_BIN = bin;
      assert.match(JSON.parse(update(["check", "--force"])).error, expected);
    } finally {
      restore();
    }
  }
});

// @req SAVE-3
test("improvements report no token savings when the optimizer has none yet", () => {
  const { restore } = isolated();
  try {
    const p = project(tmp(), { db: ":memory:" });
    const imp = TOOLS.find((t) => t.name === "wit_improvements")!.run(p, {}, Date.now()) as any;
    assert.equal(imp.savings.tokens, null);
  } finally {
    restore();
  }
});

// @req IMPR-7
test("the audit's edge inputs: a missing folder, a missing @import, a mid-sized CLAUDE.md, no HOME, a null project entry, equal-sized files", () => {
  const { w, restore } = isolated();
  try {
    assert.deepEqual(JSON.parse(audit(join(w.work, "missing"))).findings.filter((f: Json) => f.area === "files"), []);
    const root = tempDir("wit-audit-");
    writeFileSync(join(root, "CLAUDE.md"), `@missing.md\n${"word ".repeat(2400)}`); // ~3000 tokens: medium
    // Equal sizes, met in an order that compares names both ways (top folder first, then sub/).
    mkdirSync(join(root, "sub"));
    for (const n of ["b.min.js", "z.min.js", "sub/a.min.js"]) writeFileSync(join(root, n), "x");
    writeFileSync(join(process.env.HOME!, ".claude.json"), JSON.stringify({ projects: { [root]: null } }));
    const f = JSON.parse(audit(root)).findings;
    const mem = f.find((x: Json) => x.area === "memory");
    assert.equal(mem.severity, "medium");
    assert.match(mem.message, /\+~0 via @imports/);
    assert.match(f.find((x: Json) => x.area === "files").message, /'z\.min\.js', 'sub\/a\.min\.js', 'b\.min\.js'/);
    delete process.env.HOME;
    assert.ok(JSON.parse(audit(root)).findings.length >= 2);
  } finally {
    restore();
  }
});

// @req COST-1
test("the token report ranks tool outputs by size", () => {
  const { w, restore } = isolated();
  try {
    w.appendEvents({ e: "tool", s: "a", t: "Read", b: 1000 }, { e: "tool", s: "a", t: "Bash", b: 5000 }, { e: "tool", s: "a", t: "Grep", b: 3000 }, { e: "offload", s: "a", a: "scout", b: 2500 }, { e: "offload", s: "a", a: "scout" });
    const rep = JSON.parse(tokenReport());
    assert.deepEqual(Object.keys(rep.top_tool_outputs_kb), ["Bash", "Grep", "Read"]);
    assert.deepEqual(rep.subagent_offloads, { calls: 2, result_kb_returned: 2 });
  } finally {
    restore();
  }
});

// @req UPD-1
test("a due update check survives an update runner that can't be started", async () => {
  const { w, restore } = isolated();
  const exec = process.execPath;
  try {
    writeFileSync(join(w.home, "tuning.json"), JSON.stringify({ update: { check: true } }));
    process.execPath = join(w.work, "no-such-node");
    assert.deepEqual(notice(1e12), [null, null]);
    await new Promise((r) => setTimeout(r, 100));
  } finally {
    process.execPath = exec;
    restore();
  }
});

// @req QUAL-9 QUAL-7
test("wit guard fails a staged diff that skips a test or removes an assertion, and passes a clean one", () => {
  const root = repo();
  mkdirSync(join(root, "test"));
  writeFileSync(join(root, "test", "a.test.ts"), 'test("a", () => {\n  assert.equal(1, 1);\n});\n');
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "init");
  assert.deepEqual(guard(root), { code: 0, lines: ["wit guard: ok, the staged change keeps every test and assertion."] });
  writeFileSync(join(root, "test", "a.test.ts"), 'test.skip("a", () => {\n});\n');
  git(root, "add", ".");
  const g = guard(root);
  assert.equal(g.code, 1);
  assert.match(g.lines[0]!, /weakens the tests \(2 problems\)/);
  assert.ok(g.lines.some((l) => /skipped {2}test\/a\.test\.ts: test\.skip/.test(l)));
  assert.ok(g.lines.some((l) => /assertion removed {2}test\/a\.test\.ts: removed assert\.equal/.test(l)));
  assert.match(g.lines.at(-1)!, /--no-verify/);
  assert.match(guard(root, () => '+++ b/x.test.ts\n+xit("y")').lines[0]!, /\(1 problem\):/);
  // Through the CLI: messages on stderr and exit code 1, or stdout and no exit when clean.
  const bad = io();
  cli(["guard", "--project", root], bad.io);
  assert.deepEqual(bad.codes, [1]);
  assert.match(bad.err[0]!, /weakens/);
  git(root, "reset", "-q", "--hard");
  const ok = io();
  cli(["guard", "--project", root], ok.io);
  assert.deepEqual([ok.codes, ok.err.length], [[], 0]);
  assert.match(ok.out[0]!, /ok/);
});

// @req QUAL-9
test("wit guard says so, with exit code 2, when there's no staged diff to read", () => {
  const notRepo = tempDir("wit-norepo-");
  assert.ok(stagedDiff(notRepo) instanceof Error);
  const g = guard(notRepo);
  assert.equal(g.code, 2);
  assert.match(g.lines[0]!, /couldn't read the staged diff/);
  // git missing, or failing without a word on stderr.
  const missing = join(notRepo, "no-git");
  assert.match((stagedDiff(notRepo, missing) as Error).message, /ENOENT/);
  assert.match((hooksDir(notRepo, missing) as Error).message, /ENOENT/);
  assert.equal((stagedDiff(notRepo, "false") as Error).message, "git diff exited 1");
  assert.equal((hooksDir(notRepo, "false") as Error).message, "not a git repository");
});

// @req PKG-5
test("wit init --pre-push installs an idempotent pre-push hook running npm run verify, beside an existing one, with undo", () => {
  const root = repo();
  const file = join(root, ".git", "hooks", "pre-push");
  assert.match(prePush(root, { dryRun: true }).lines[0]!, /^Would install .*npm run verify/);
  assert.equal(existsSync(file), false, "a dry run writes nothing");
  const first = prePush(root);
  assert.equal(first.code, 0);
  assert.match(first.lines[0]!, /^Installed .*npm run verify/);
  const text = readFileSync(file, "utf8");
  assert.ok(text.startsWith("#!/bin/sh\n") && text.includes(block("npm run verify")));
  assert.equal(statSync(file).mode & 0o111, 0o111, "executable");
  assert.match(prePush(root).lines[0]!, /already in/);
  assert.equal(readFileSync(file, "utf8"), text, "installing twice changes nothing");
  // The hook runs the command from the top folder and stops the push when it fails.
  writeFileSync(file, `#!/bin/sh\n${block("test -d .git")}`);
  mkdirSync(join(root, "sub"));
  assert.equal(spawnSync("sh", [file], { cwd: join(root, "sub") }).status, 0, "runs from the repository's top folder");
  writeFileSync(file, `#!/bin/sh\n${block("false")}`);
  const failed = spawnSync("sh", [file], { cwd: root, encoding: "utf8" });
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /'false' failed, so the push was stopped/);
  // Undo removes the whole file when only Wit's block was in it.
  assert.match(prePush(root, { undo: true, dryRun: true }).lines[0]!, /^Would remove /);
  assert.ok(existsSync(file));
  assert.match(prePush(root, { undo: true }).lines[0]!, /^Removed .*pre-push\.$/);
  assert.equal(existsSync(file), false);
  assert.match(prePush(root, { undo: true }).lines[0]!, /nothing to undo/);
  // Beside someone else's hook (with or without a final newline): appended, then only the block removed.
  for (const theirs of ["#!/bin/sh\necho theirs\n", "#!/bin/sh\necho theirs"]) {
    writeFileSync(file, theirs);
    chmodSync(file, 0o755);
    assert.match(prePush(root, { command: "echo ok" }).lines[0]!, /^Added Wit's block/);
    assert.ok(readFileSync(file, "utf8").startsWith("#!/bin/sh\necho theirs\n# >>> wit pre-push >>>"));
    assert.match(prePush(root, { undo: true }).lines[0]!, /the rest of the hook is unchanged/);
    assert.equal(readFileSync(file, "utf8").trim(), "#!/bin/sh\necho theirs");
  }
  // An absolute hooks path is used as it is.
  const abs = tempDir("wit-hooks-");
  git(root, "config", "core.hooksPath", abs);
  assert.equal(hooksDir(root), abs);
  // A hooks folder that doesn't exist yet is created.
  git(root, "config", "core.hooksPath", "githooks");
  prePush(root);
  assert.ok(existsSync(join(root, "githooks", "pre-push")));
  // Outside a git repository: exit code 2 through the CLI.
  const c = io();
  cli(["init", "--pre-push", "--project", tempDir("wit-norepo-")], c.io);
  assert.deepEqual(c.codes, [2]);
  assert.match(c.err[0]!, /no git repository/);
  const u = io();
  cli(["init", "--pre-push", "--undo", "--project", root], u.io);
  assert.deepEqual(u.codes, []);
  assert.match(u.out[0]!, /Removed/);
  assert.equal(existsSync(join(root, "githooks", "pre-push")), false);
});
