// Edge cases and degraded inputs across the hooks, tuner, statusline and audit: each pins down one
// boundary the main suites don't reach (a malformed line, a value already at its bound, an
// unreadable path).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CLI, STATUSLINE, TUNER, type Json, Wit } from "./hooks-helpers.ts";

const statusline = (w: Wit, payload: Json, env: Json = {}) => w.run(STATUSLINE, [], { stdin: JSON.stringify(payload), env }).stdout.trim();

function transcript(w: Wit, ...rows: (string | Json)[]) {
  const p = join(w.work, "t.jsonl");
  writeFileSync(p, rows.map((r) => (typeof r === "string" ? r : JSON.stringify(r)) + "\n").join(""));
  return p;
}

function nudges(w: Wit, denies: number, overrides: number, maxLines = 800) {
  w.setTuning({ read_guard: { mode: "nudge", max_lines: maxLines } });
  w.appendEvents(
    ...Array(denies).fill({ e: "guard", s: "s", r: "read", d: "deny" }),
    ...Array(overrides).fill({ e: "guard", s: "s", r: "read", d: "override" }),
  );
}

// @req HOOK-2 PERF-3
test("line counting stops at the 20 MB cap", () => {
  const w = new Wit();
  const p = join(w.work, "huge.log");
  writeFileSync(p, Buffer.alloc(21 * 1024 * 1024, 10)); // one byte per line, past the cap
  w.env.WIT_GUARD = "nudge";
  assert.equal(w.read(p)!.hookSpecificOutput.permissionDecision, "deny");
  rmSync(p);
});

// @req SAVE-2
test("the statusline uses the last assistant usage only", () => {
  const w = new Wit();
  const tr = transcript(
    w,
    { type: "user", message: { content: "hi" } },
    { type: "assistant", message: { usage: { input_tokens: 100000 } } },
    { type: "system", usage: { input_tokens: 1 } }, // mentions usage, not an assistant reply
  );
  assert.equal(statusline(w, { model: { display_name: "M" }, transcript_path: tr }), "M · ctx 50% · cache 0%");
});

// @req SAVE-2
test("the statusline skips the cache rate at zero context", () => {
  const w = new Wit();
  const tr = transcript(w, { type: "assistant", message: { usage: { input_tokens: 0, output_tokens: 3 } } });
  assert.equal(statusline(w, { model: { display_name: "M" }, transcript_path: tr }), "M · ctx 0%");
});

// @req SAVE-2 HOOK-6
test("an unwritable data folder drops only the statusline's savings", () => {
  const w = new Wit();
  const blocker = join(w.work, "afile");
  writeFileSync(blocker, "x");
  const line = statusline(w, { session_id: "s", model: { display_name: "M" }, cost: { total_cost_usd: 0 } }, { WIT_HOME: join(blocker, "wit") });
  assert.equal(line, "M · $0.00");
});

// @req TUNE-1
test("a moderate override rate changes nothing", () => {
  const w = new Wit();
  nudges(w, 10, 2); // 20%: between the tighten (10%) and loosen (40%) bands
  w.tuner();
  const t = w.tuning();
  assert.deepEqual(t.read_guard, { mode: "nudge", max_lines: 800 });
  assert.deepEqual(t.history, []);
});

// @req TUNE-1
test("tightening at the lower bound logs nothing", () => {
  const w = new Wit();
  nudges(w, 20, 0, 400);
  w.tuner();
  const t = w.tuning();
  assert.equal(t.read_guard.max_lines, 400);
  assert.deepEqual(t.history, []);
});

// @req TUNE-5
test("a transcript without assistant usage logs no session", () => {
  const w = new Wit();
  const tr = transcript(w, { type: "user", message: { content: "hi" } });
  w.tuner("--transcript", tr, "--session", "s");
  assert.deepEqual(w.events().filter((e) => e.e === "session"), []);
});

// @req TUNE-5 HOOK-6
test("an unreadable transcript still retunes", () => {
  const w = new Wit();
  const binary = join(w.work, "bin.jsonl");
  writeFileSync(binary, Buffer.from([0xff, 0xfe, 0x00, ...Buffer.from("garbage\n")]));
  for (const tr of [w.work, binary]) {
    // a directory, then invalid UTF-8
    w.tuner("--transcript", tr, "--session", "s");
    assert.ok("last_tuned" in w.tuning());
  }
});

// @req SAVE-2 HOOK-6
test("corrupt metrics lines are skipped by the savings summary", () => {
  const w = new Wit();
  w.appendEvents({ e: "saved", s: "a", k: "read", tok: 100 }, { e: "saved", s: "a", k: "bash", tok: 50 }, { e: "saved", s: "b", k: "read", tok: 7 });
  writeFileSync(join(w.home, "metrics.jsonl"), "{not json\n", { flag: "a" });
  w.tuner();
  assert.deepEqual(w.tuning().savings, { last_session: 7, last_30d: 157, sessions: 2 });
});

// @req TUNE-4
test("no dominant-tool tip when output is spread", () => {
  const w = new Wit();
  w.appendEvents(...["Read", "Bash", "Grep"].map((t) => ({ e: "tool", s: "s", t, b: 1000 })));
  w.tuner();
  assert.deepEqual(w.tuning().tips, []);
});

// @req TUNE-3
test("the tuner prints applied changes when run in a terminal", () => {
  const w = new Wit();
  nudges(w, 10, 10); // forces a mode change
  const cmd = `"${process.execPath}" "${TUNER}"`;
  const args = process.platform === "darwin" ? ["-q", "/dev/null", "sh", "-c", cmd] : ["-qec", cmd, "/dev/null"];
  const env = Object.fromEntries(Object.entries(w.env).filter(([, v]) => v !== undefined)) as Record<string, string>;
  const r = spawnSync("script", args, { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout.replace(/\r/g, "");
  const parsed = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1));
  assert.equal(parsed.applied[0].change, "read_guard.mode: nudge -> warn");
});

// @req IMPR-7
test("non-markdown files in .claude are ignored by the audit", () => {
  const w = new Wit();
  rmSync(w.big);
  mkdirSync(join(w.work, ".claude", "agents"), { recursive: true });
  writeFileSync(join(w.work, ".claude", "agents", "notes.txt"), "no model here\n");
  assert.deepEqual(w.audit(), []);
});

// @req IMPR-7 HOOK-6
test("a broken symlink is skipped by the audit", () => {
  const w = new Wit();
  rmSync(w.big);
  symlinkSync(join(w.work, "missing"), join(w.work, "dangling.min.js"));
  mkdirSync(join(w.work, "real"));
  symlinkSync(join(w.work, "real"), join(w.work, "linked")); // a symlinked folder is listed, not entered
  assert.deepEqual(w.audit(), []);
});

// @req IMPR-7 HOOK-6
test("a failing audit check is reported as info", () => {
  const w = new Wit();
  rmSync(w.big);
  writeFileSync(join(w.env.HOME!, ".claude.json"), JSON.stringify({ projects: [] })); // projects must be an object
  const findings = w.audit();
  assert.deepEqual(
    findings.map((f) => [f.severity, f.area]),
    [["info", "audit_mcp"]],
  );
  assert.match(findings[0]!.message, /check failed/);
});

// @req COST-1 HOOK-6
test("corrupt metrics lines are skipped by the token report", () => {
  const w = new Wit();
  w.appendEvents({ e: "session", s: "a", in: 1, turns: 1 });
  writeFileSync(join(w.home, "metrics.jsonl"), "{not json\n", { flag: "a" });
  assert.equal(JSON.parse(w.run(CLI, ["tokens"]).stdout).sessions, 1);
});

// @req HOOK-1 HOOK-4 HOOK-6
test("tuning values of the wrong shape never break a hook", () => {
  const w = new Wit();
  w.setTuning({ tips: "abcd" }); // a string's characters, as Python sliced it
  assert.match(w.hook("session_start", { session_id: "s", cwd: w.work })!.hookSpecificOutput.additionalContext, /Learned: a\n- Learned: b\n- Learned: c$/);
  w.setTuning({ tips: { a: 1 } });
  assert.equal(w.hook("session_start", { session_id: "s", cwd: w.work }), null);
  w.setTuning({ update: [1] }); // a broken update setting only drops the update notice
  assert.match(w.hook("session_start", { session_id: "s", cwd: w.work }, { WIT_UPDATE_CHECK: "" })!.hookSpecificOutput.additionalContext, /Token etiquette/);
  w.setTuning({ read_guard: { mode: 5 } });
  assert.equal(w.read(w.big), null);
  assert.equal(w.hook("session_end", { session_id: 5 }), null);
});

// @req IMPR-7
test("the audit follows absolute imports and odd server lists", () => {
  const w = new Wit();
  rmSync(w.big);
  const doc = w.makeFile("abs-doc.txt", 3000, "lots of reference text here\n");
  w.makeFile("CLAUDE.md", 1, `@${doc}\n`);
  writeFileSync(join(w.work, ".mcp.json"), JSON.stringify({ mcpServers: ["a", "b", "c", "d", "e", "f"] }));
  writeFileSync(join(w.env.HOME!, ".claude.json"), JSON.stringify({ mcpServers: "gh" }));
  mkdirSync(join(w.work, ".claude"), { recursive: true });
  writeFileSync(join(w.work, ".claude", "skills"), "not a folder");
  mkdirSync(join(w.work, ".claude", "agents", "odd.md"), { recursive: true }); // a folder named like a file
  w.makeFile("blob.bin", 20000, "x".repeat(40) + "\n"); // big and not generated
  w.makeFile("picture.png", 20000, "x".repeat(40) + "\n"); // big images are left alone
  const f = w.audit();
  assert.equal(f.find((x) => x.area === "memory")!.severity, "high");
  assert.match(f.find((x) => x.area === "mcp")!.message, /8 MCP servers/);
  assert.match(f.find((x) => x.area === "files")!.message, /1 large\/generated files not denied, e.g. \['blob.bin'\]/);
  writeFileSync(join(w.work, ".mcp.json"), JSON.stringify({ mcpServers: 5 }));
  assert.ok(w.audit().some((x) => x.area === "audit_mcp" && /not iterable/.test(x.message)));
});
