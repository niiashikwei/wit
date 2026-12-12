import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ingest } from "../src/collect/ingest.ts";
import { mergeOutcome, resolveHookName, resolvePlaceholders, targetId } from "../src/collect/hookNames.ts";
import { formatPlaceholder, parsePlaceholder } from "../src/collect/hookPlaceholder.ts";
import { inventory } from "../src/collect/inventory.ts";
import { parseTranscriptLine } from "../src/collect/parse.ts";
import { slug } from "../src/core/paths.ts";
import { quality } from "../src/analyze/quality.ts";
import { items } from "../src/analyze/metrics.ts";
import { type Inputs, rank } from "../src/improve/improvements.ts";
import { openStore } from "../src/core/store.ts";
import { tmp } from "./sdlc-helpers.ts";

const NOW = Date.UTC(2026, 10, 26, 18, 0);
const iso = (ms: number) => new Date(ms).toISOString();
const jsonl = (rows: unknown[]) => `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`;
const hookLine = (ms: number, tool: string, attachment: Record<string, unknown>) => ({
  type: "attachment", sessionId: "s1", timestamp: iso(ms), uuid: `u${ms}${attachment.command}`,
  attachment: { hookName: "PreToolUse:Bash", hookEvent: "PreToolUse", toolUseID: tool, ...attachment },
});
const cancelled = (ms: number, tool: string, n: number, timeoutMs: number) =>
  hookLine(ms, tool, { type: "hook_cancelled", command: `command hook ${n}`, durationMs: timeoutMs + 200, timedOut: true, timeoutMs });
const success = (ms: number, tool: string, n: number, durationMs: number) =>
  hookLine(ms, tool, { type: "hook_success", command: `command hook ${n}`, durationMs, exitCode: 0, stdout: "", stderr: "" });

// The project's PreToolUse hooks as Claude Code numbers them: settings first, then plugins.
const ORDER = {
  PreToolUse: [
    { name: "bash-guard", matcher: "Bash", timeoutMs: 10_000 },
    { name: "protect-files", matcher: "Edit|Write|MultiEdit|NotebookEdit", timeoutMs: 10_000 },
    { name: "tdd-guard", matcher: "Edit|Write|MultiEdit|NotebookEdit", timeoutMs: 10_000 },
    { name: "tok", matcher: "Read", timeoutMs: 5000 },
    { name: "tok", matcher: "Bash", timeoutMs: 5000 },
  ],
  Stop: [{ name: "stop-checks", matcher: "", timeoutMs: null }],
};

// @req DATA-13
test("a hook Claude Code records only as 'command hook N' keeps its number and timeout, one run per hook", () => {
  const one = parseTranscriptLine(JSON.stringify(cancelled(NOW, "t1", 1, 10_000))).runs[0]!;
  assert.equal(one.name, "PreToolUse:Bash", "named by its event until it is resolved");
  assert.equal(one.trigger, "command hook 1 (timeout 10000 ms)");
  assert.equal(one.outcome, "cancelled");
  const five = parseTranscriptLine(JSON.stringify(cancelled(NOW, "t1", 5, 5000))).runs[0]!;
  assert.notEqual(one.id, five.id, "two hooks on the same call are two runs");
  assert.equal(parseTranscriptLine(JSON.stringify(success(NOW, "t2", 1, 900))).runs[0]!.trigger, "command hook 1");
  const named = parseTranscriptLine(JSON.stringify(hookLine(NOW, "t3", { type: "hook_success", command: 'bash "$CLAUDE_PROJECT_DIR"/.claude/hooks/bash-guard.sh', durationMs: 5 }))).runs[0]!;
  assert.deepEqual([named.name, named.trigger], ["bash-guard", null]);
});

// @req DATA-13
test("a numbered hook is matched to the script at that place in the event's hooks, checked against its timeout", () => {
  assert.equal(resolveHookName("PreToolUse:Bash", "command hook 1 (timeout 10000 ms)", ORDER), "bash-guard");
  assert.equal(resolveHookName("PreToolUse:Bash", "command hook 5 (timeout 5000 ms)", ORDER), "tok");
  assert.equal(resolveHookName("PreToolUse:Bash", "command hook 1", ORDER), "bash-guard");
  assert.equal(resolveHookName("Stop", "command hook 1", ORDER), "stop-checks");
  // The place doesn't fit (another tool's hook, or another timeout): the one Bash hook with that timeout.
  assert.equal(resolveHookName("PreToolUse:Bash", "command hook 2 (timeout 10000 ms)", ORDER), "bash-guard");
  assert.equal(resolveHookName("PreToolUse:Bash", "command hook 1 (timeout 5000 ms)", ORDER), "tok");
  // Nothing fits, or more than one could: left as it is.
  assert.equal(resolveHookName("PreToolUse:Bash", "command hook 9 (timeout 7000 ms)", ORDER), null);
  assert.equal(resolveHookName("PreToolUse:Bash", "command hook 9", ORDER), null);
  assert.equal(resolveHookName("PreToolUse:Read", "command hook 9 (timeout 10000 ms)", { PreToolUse: [{ name: "a", matcher: "*", timeoutMs: 10_000 }, { name: "b", matcher: "", timeoutMs: 10_000 }] }), null);
  assert.equal(resolveHookName("PreToolUse:Bash", "command hook 1", {}), null);
  assert.equal(resolveHookName("PreToolUse:Bash", "not a placeholder", ORDER), null);
});

// @req DATA-13
test("the inventory lists each event's hooks in Claude Code's order (project, local, plugins, user), with matcher and timeout", () => {
  const root = tmp();
  const home = tmp();
  const plugin = join(home, "plugins", "cache", "m", "wit", "1.0.0");
  mkdirSync(join(root, ".claude"), { recursive: true });
  mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
  mkdirSync(join(plugin, "hooks"), { recursive: true });
  const group = (matcher: string | undefined, command: string, timeout?: number) => ({ ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command, ...(timeout ? { timeout } : {}) }] });
  writeFileSync(join(home, "settings.json"), JSON.stringify({ hooks: { PreToolUse: [group("Bash", "bash ~/u.sh", 3)] } }));
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify({ hooks: { PreToolUse: [group("Bash", "bash .claude/hooks/bash-guard.sh", 10)], Stop: [group(undefined, "bash stop-checks.sh")] } }));
  writeFileSync(join(root, ".claude", "settings.local.json"), JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Edit", hooks: [{ type: "prompt", prompt: "x" }, { type: "command", command: "bash local.sh" }] }] } }));
  writeFileSync(join(plugin, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "wit" }));
  writeFileSync(join(plugin, "hooks", "hooks.json"), JSON.stringify({ hooks: { PreToolUse: [group("Bash", "python3 tok.py pre_bash", 5)] } }));
  const order = inventory(root, home).hookOrder!;
  assert.deepEqual(order.PreToolUse, [
    { name: "bash-guard", matcher: "Bash", timeoutMs: 10_000 },
    { name: "prompt hook", matcher: "Edit", timeoutMs: null },
    { name: "local", matcher: "Edit", timeoutMs: null },
    { name: "tok", matcher: "Bash", timeoutMs: 5000 },
    { name: "u", matcher: "Bash", timeoutMs: 3000 },
  ]);
  assert.deepEqual(order.Stop, [{ name: "stop-checks", matcher: "", timeoutMs: null }]);
});

function project(rows: unknown[], timing: unknown[]) {
  const root = tmp();
  const projects = tmp();
  const logs = tmp();
  mkdirSync(join(projects, slug(root)), { recursive: true });
  writeFileSync(join(projects, slug(root), "s1.jsonl"), jsonl(rows));
  writeFileSync(join(logs, "runs.jsonl"), jsonl(timing));
  return { root, projects, logs };
}

// @req DATA-13
test("resolved runs take the script's name and merge with its timing log, keeping that Claude Code gave up on them", () => {
  const { root, projects, logs } = project(
    [cancelled(NOW - 60_000, "t1", 1, 10_000), cancelled(NOW - 60_000, "t1", 5, 5000), success(NOW - 30_000, "t2", 1, 900), cancelled(NOW - 10_000, "t3", 9, 7000)],
    [{ ts: iso(NOW - 59_500), script: "bash-guard", ms: 10_100, exit: 0, event: "PreToolUse", tool: "Bash", tool_use_id: "t1", session: "s1" }],
  );
  const db = openStore(":memory:");
  ingest(db, { root, projectsDir: projects, logDirs: [logs], hookOrder: ORDER });
  const runs = db.prepare("select name, tool_use_id as t, outcome, duration_ms as ms, source from runs where kind = 'hook' order by t, name").all() as Record<string, unknown>[];
  assert.deepEqual(runs.map((r) => ({ ...r })), [
    { name: "bash-guard", t: "t1", outcome: "cancelled", ms: 10_100, source: "timing" },
    { name: "tok", t: "t1", outcome: "cancelled", ms: 5200, source: "transcript" },
    { name: "bash-guard", t: "t2", outcome: "ok", ms: 900, source: "transcript" },
    { name: "PreToolUse:Bash", t: "t3", outcome: "cancelled", ms: 7200, source: "transcript" },
  ]);
  // Read again: nothing changes.
  ingest(db, { root, projectsDir: projects, logDirs: [logs], hookOrder: ORDER });
  assert.equal(Number((db.prepare("select count(*) as n from runs where kind = 'hook'").get() as { n: number }).n), 4);
});

// @req DATA-13
test("without a hook order given, ingest reads the project's own", () => {
  const { root, projects, logs } = project([cancelled(NOW - 60_000, "t1", 1, 10_000)], []);
  mkdirSync(join(root, ".claude"), { recursive: true });
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "bash .claude/hooks/guard.sh", timeout: 10 }] }] } }));
  const home = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = tmp();
  try {
    const db = openStore(":memory:");
    ingest(db, { root, projectsDir: projects, logDirs: [logs] });
    assert.equal((db.prepare("select name from runs where kind = 'hook'").get() as { name: string }).name, "guard");
  } finally {
    if (home === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = home;
  }
});

// @req DATA-13
test("the placeholder's place and timeout are written and read back the same way", () => {
  assert.equal(formatPlaceholder(" command hook 2 ", 5000), "command hook 2 (timeout 5000 ms)");
  assert.equal(formatPlaceholder("command hook 2"), "command hook 2");
  assert.equal(formatPlaceholder("bash guard.sh", 5000), null);
  assert.equal(formatPlaceholder(undefined), null);
  assert.deepEqual(parsePlaceholder("command hook 2 (timeout 5000 ms)"), { n: 2, timeoutMs: 5000 });
  assert.deepEqual(parsePlaceholder("command hook 7"), { n: 7, timeoutMs: null });
  assert.equal(parsePlaceholder("bash guard.sh"), null);
  assert.equal(parsePlaceholder(null), null);
});

// @req DATA-13
test("a named run takes the timing log's id for its call, and one run's outcome keeps a block and a give-up", () => {
  assert.equal(targetId({ id: "x", detail: "PreToolUse:Bash", tool_use_id: "t1" }, "bash-guard"), "hook:t1:PreToolUse:Bash:bash-guard");
  assert.equal(targetId({ id: "x", detail: "Stop", tool_use_id: null }, "stop-checks"), "x:stop-checks");
  assert.equal(mergeOutcome("ok", "cancelled"), "cancelled");
  assert.equal(mergeOutcome("error", "cancelled"), "cancelled");
  assert.equal(mergeOutcome("block", "cancelled"), "block");
  assert.equal(mergeOutcome("ok", "ok"), "ok");
});

// @req DATA-13
test("a matcher that isn't a valid pattern is compared as written", () => {
  const order = { PreToolUse: [{ name: "odd", matcher: "Bash(", timeoutMs: null }] };
  assert.equal(resolveHookName("PreToolUse:Bash(", "command hook 1", order), "odd");
  assert.equal(resolveHookName("PreToolUse:Bash", "command hook 1", order), null);
});

// @req DATA-13
test("numbered Stop hooks from a turn's summary are named too, and runs nothing fits are tried again later", () => {
  const stop = { type: "system", subtype: "stop_hook_summary", sessionId: "s1", timestamp: iso(NOW - 5000), uuid: "stop1", hookEvent: "Stop",
    hookInfos: [{ command: "command hook 1", durationMs: 900 }, { command: "command hook 2", durationMs: 30 }] };
  const { root, projects, logs } = project([stop], []);
  const db = openStore(":memory:");
  ingest(db, { root, projectsDir: projects, logDirs: [logs], hookOrder: { Stop: [{ name: "stop-checks", matcher: "", timeoutMs: 330_000 }] } });
  const names = () => (db.prepare("select name from runs where kind = 'hook' order by name").all() as { name: string }[]).map((r) => r.name);
  assert.deepEqual(names(), ["Stop", "stop-checks"], "place 2 isn't set up: it keeps the event's name");
  // The hooks change; the next read names it, though no new line came in.
  resolvePlaceholders(db, () => ({ Stop: [{ name: "stop-checks", matcher: "", timeoutMs: 330_000 }, { name: "idle-check", matcher: "", timeoutMs: 30_000 }] }));
  assert.deepEqual(names(), ["idle-check", "stop-checks"]);
  let asked = 0;
  resolvePlaceholders(db, () => (asked++, {}));
  assert.equal(asked, 0, "with nothing to name, the hook order isn't read");
});

// @req DATA-13
test("a numbered run merged into a blocking run keeps the block", () => {
  const { root, projects, logs } = project(
    [cancelled(NOW - 60_000, "t1", 1, 10_000), success(NOW - 50_000, "t2", 1, 900)],
    [
      { ts: iso(NOW - 59_500), script: "bash-guard", ms: 10_100, exit: 2, event: "PreToolUse", tool: "Bash", tool_use_id: "t1", session: "s1" },
      { ts: iso(NOW - 49_500), script: "bash-guard", ms: 880, exit: 0, event: "PreToolUse", tool: "Bash", tool_use_id: "t2", session: "s1" },
    ],
  );
  const db = openStore(":memory:");
  ingest(db, { root, projectsDir: projects, logDirs: [logs], hookOrder: ORDER });
  assert.deepEqual((db.prepare("select tool_use_id as t, outcome from runs where kind = 'hook' order by t").all() as Record<string, string>[]).map((r) => ({ ...r })), [
    { t: "t1", outcome: "block" },
    { t: "t2", outcome: "ok" },
  ]);
});

// @req FLOW-9
test("hooks on the same call run side by side: the call waits for the longest, not their sum", () => {
  const db = openStore(":memory:");
  const run = db.prepare("insert into runs (id, kind, name, detail, session, started_at, duration_ms, outcome, tool_use_id) values (?, 'hook', ?, ?, 's', ?, ?, 'ok', ?)");
  run.run("a", "bash-guard", "PreToolUse", NOW - 1000, 600, "t1");
  run.run("b", "tok", "PreToolUse", NOW - 1000, 100, "t1");
  run.run("c", "stop-checks", "Stop", NOW - 500, 2000, null);
  run.run("d", "after-edit", "PostToolUse", NOW - 500, 9000, "t1");
  db.prepare("insert into prompts (session, at, text) values ('s', ?, 'go')").run(NOW - 2000);
  const p = quality(db, tmp(), "7d", NOW).process;
  assert.equal(p.hookWaitMs, 2600);
  assert.equal(p.hookWaitPerPrompt, 2600);
});

// @req IMPR-9
test("a script wired to several events is timed against each budget by its runs on that event", () => {
  const db = openStore(":memory:");
  const run = db.prepare("insert into runs (id, kind, name, detail, session, started_at, duration_ms, outcome) values (?, 'hook', 'tok', ?, 's', ?, ?, ?)");
  for (let i = 0; i < 10; i++) run.run(`s${i}`, "SessionStart", NOW - 1000 - i, 150, "ok");
  for (let i = 0; i < 4; i++) run.run(`b${i}`, "PreToolUse:Bash", NOW - 500 - i, 16_000, "cancelled");
  const hooks = items(db, "hook", { range: "7d" }, NOW) as never as Inputs["hooks"];
  const tok = hooks.find((h) => h.name === "tok")!;
  assert.deepEqual([tok.event, tok.eventRuns, tok.eventP95, tok.runs], ["SessionStart", 10, 150, 14]);
  const ids = rank({ weeks: 1, now: NOW, hooks, rules: [], skills: [], agents: [], tools: [], kpis: { hints: 0, hintsConverted: 0, overrides: 0 }, defined: { hooks: [], skills: [], agents: [] }, lastActivity: null, timingSince: null }).map((i) => [i.id, i.evidence]);
  assert.ok(!ids.some(([id]) => id === "slow-hook-tok"), "150 ms at session start is within budget");
  assert.ok(ids.some(([id, ev]) => id === "failing-hook-tok" && ev!.startsWith("4 of 14 runs")));
});
