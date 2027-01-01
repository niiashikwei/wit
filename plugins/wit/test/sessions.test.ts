import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { HEAVY_CONTEXT, type Inputs, rank } from "../src/improve/improvements.ts";
import { ingest, transcripts } from "../src/collect/ingest.ts";
import { parseTranscriptLine } from "../src/collect/parse.ts";
import { slug } from "../src/core/paths.ts";
import { contextBySession, quality } from "../src/analyze/quality.ts";
import { tasksReport } from "../src/analyze/tasks.ts";
import { openStore } from "../src/core/store.ts";
import { tmp } from "./sdlc-helpers.ts";

const NOW = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const jsonl = (rows: unknown[]) => `${rows.map((r) => JSON.stringify(r)).join("\n")}\n`;
const prompt = (s: string, at: number, text: string) => ({ sessionId: s, timestamp: iso(at), type: "user", message: { content: text } });
const reply = (s: string, at: number, id: string, extra: Record<string, unknown> = {}) => ({
  sessionId: s, timestamp: iso(at), type: "assistant", ...extra,
  message: { id, model: "claude-opus-5-5", content: [], usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 1000 } },
});

// @req DATA-7
test("a session copied into several worktree folders is read once, from its largest copy", () => {
  const root = tmp();
  const projects = tmp();
  const main = join(projects, slug(root));
  const wt = join(projects, `${slug(root)}--claude-worktrees-trunk`);
  for (const d of [main, wt]) mkdirSync(join(d, "s1", "subagents"), { recursive: true });
  const early = [prompt("s1", NOW - 5000, "first"), reply("s1", NOW - 4000, "m1")];
  const later = [...early, prompt("s1", NOW - 3000, "second"), reply("s1", NOW - 2000, "m2")];
  // The older copy stopped growing when the session moved to the worktree.
  writeFileSync(join(main, "s1.jsonl"), jsonl(early));
  writeFileSync(join(wt, "s1.jsonl"), jsonl(later));
  // Agent transcripts are copied too; here the main folder's copy is the larger one.
  const agentRows = [{ ...reply("s1", NOW - 3500, "a1"), isSidechain: true }];
  writeFileSync(join(main, "s1", "subagents", "agent-x.jsonl"), jsonl([...agentRows, { ...reply("s1", NOW - 3400, "a2"), isSidechain: true }]));
  writeFileSync(join(wt, "s1", "subagents", "agent-x.jsonl"), jsonl(agentRows));
  writeFileSync(join(main, "s2.jsonl"), jsonl([prompt("s2", NOW - 1000, "other")]));

  const files = transcripts([main, wt]);
  assert.deepEqual(files.map((f) => [f.path, f.session, f.agent ?? null]), [
    [join(wt, "s1.jsonl"), "s1", null],
    [join(main, "s2.jsonl"), "s2", null],
    [join(main, "s1", "subagents", "agent-x.jsonl"), "s1", "x"],
  ]);
  assert.equal(files[2]!.meta, join(main, "s1", "subagents", "agent-x.meta.json"));

  const db = openStore(":memory:");
  const lines = ingest(db, { root, projectsDir: projects, logDirs: [] });
  assert.equal(lines, 4 + 1 + 2, "each line of the copies read once");
  assert.equal((db.prepare("select count(*) as n from prompts").get() as { n: number }).n, 3);
  assert.equal((db.prepare("select count(*) as n from usage").get() as { n: number }).n, 4);
});

// @req DATA-7 DATA-1
test("a session whose larger copy appears in another worktree between refreshes is still counted once", () => {
  const root = tmp();
  const projects = tmp();
  const main = join(projects, slug(root));
  const wt = join(projects, `${slug(root)}--claude-worktrees-trunk`);
  for (const d of [main, wt]) mkdirSync(join(d, "s1", "subagents"), { recursive: true });
  // Each reply says something (a text block) and reads a file (work): what a second reading would add again.
  const said = (at: number, id: string, o: object = {}) => ({
    sessionId: "s1", timestamp: iso(at), type: "assistant", ...o,
    message: { id, model: "claude-opus-5-5", content: [{ type: "text", text: "done" }, { type: "tool_use", id: `t-${id}`, name: "Read", input: { file_path: "a.ts" } }], usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 1000 } },
  });
  const turns = [1, 2, 3, 4].map((n) => said(NOW - 9000 + n * 1000, `m${n}`));
  const agent = [1, 2, 3, 4].map((n) => said(NOW - 8500 + n * 1000, `a${n}`, { isSidechain: true }));
  const write = (dir: string, replies: number) => {
    writeFileSync(join(dir, "s1.jsonl"), jsonl(turns.slice(0, replies)));
    writeFileSync(join(dir, "s1", "subagents", "agent-x.jsonl"), jsonl(agent.slice(0, replies)));
  };
  const counted = (db: ReturnType<typeof openStore>) => ({
    usage: db.prepare("select message_id, agent_id, tokens_in, tokens_out, tokens_cached, work, orchestration, text from usage order by message_id").all().map((r) => ({ ...r })),
    agents: db.prepare("select agent_id, tokens_in, tokens_out, tokens_cached, active_ms, first_at, last_at from agents").all().map((r) => ({ ...r })),
    runs: (db.prepare("select count(*) as n from runs").get() as { n: number }).n,
  });
  /** The same files read once, into a store that has read nothing. */
  const once = () => {
    const fresh = openStore(":memory:");
    ingest(fresh, { root, projectsDir: projects, logDirs: [] });
    return counted(fresh);
  };

  const db = openStore(":memory:");
  const read = () => ingest(db, { root, projectsDir: projects, logDirs: [] });
  write(main, 2);
  read();
  assert.deepEqual(counted(db), once());
  // The session moves to the worktree: its copy there holds everything, and one reply more.
  write(wt, 3);
  assert.equal(read(), 6, "the larger copies are read from the top");
  assert.deepEqual(counted(db).usage.map((u) => [u.message_id, u.text, u.work]), [["a1", 1, 1], ["a2", 1, 1], ["a3", 1, 1], ["m1", 1, 1], ["m2", 1, 1], ["m3", 1, 1]], "each reply's blocks are counted once");
  assert.deepEqual(counted(db), once(), "as if only the largest copy had ever been read");
  assert.equal(read(), 0, "and then only what is new");
  // It moves back: the main folder's copy grows past the worktree's.
  write(main, 4);
  assert.equal(read(), 8);
  assert.deepEqual(counted(db), once(), "the switch back counts nothing twice either");
  assert.equal((db.prepare("select count(*) as n from files").get() as { n: number }).n, 2, "only the copies read keep a position");
});

// @req DATA-7 DATA-1
test("a session whose copy read before is gone, and another read in its place, is still counted once, and keeps every reply's tokens", () => {
  const root = tmp();
  const projects = tmp();
  const main = join(projects, slug(root));
  const wt = join(projects, `${slug(root)}--claude-worktrees-trunk`);
  const said = (at: number, id: string, o: object = {}) => ({
    sessionId: "s1", timestamp: iso(at), type: "assistant", ...o,
    message: { id, model: "claude-opus-5-5", content: [{ type: "text", text: "done" }, { type: "tool_use", id: `t-${id}`, name: "Read", input: { file_path: "a.ts" } }], usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 1000 } },
  });
  const turns = [1, 2, 3].map((n) => said(NOW - 9000 + n * 1000, `m${n}`));
  const agent = [1, 2, 3].map((n) => said(NOW - 8500 + n * 1000, `a${n}`, { isSidechain: true }));
  const write = (dir: string, replies: number) => {
    mkdirSync(join(dir, "s1", "subagents"), { recursive: true });
    writeFileSync(join(dir, "s1.jsonl"), jsonl(turns.slice(0, replies)));
    writeFileSync(join(dir, "s1", "subagents", "agent-x.jsonl"), jsonl(agent.slice(0, replies)));
  };
  const counted = (db: ReturnType<typeof openStore>) => ({
    usage: db.prepare("select message_id, agent_id, tokens_in, tokens_out, tokens_cached, work, orchestration, text from usage order by message_id").all().map((r) => ({ ...r })),
    agents: db.prepare("select agent_id, tokens_in, tokens_out, tokens_cached, active_ms, first_at, last_at from agents").all().map((r) => ({ ...r })),
    runs: (db.prepare("select count(*) as n from runs").get() as { n: number }).n,
  });
  const once = () => {
    const fresh = openStore(":memory:");
    ingest(fresh, { root, projectsDir: projects, logDirs: [] });
    return counted(fresh);
  };

  // The main folder's copy is read, then removed as the session moves on in the worktree.
  const db = openStore(":memory:");
  const read = () => ingest(db, { root, projectsDir: projects, logDirs: [] });
  write(main, 2);
  read();
  rmSync(main, { recursive: true });
  write(wt, 3);
  assert.equal(read(), 6, "the copy that remains is read from the top");
  assert.deepEqual(counted(db).usage.map((u) => [u.message_id, u.text, u.work]), [["a1", 1, 1], ["a2", 1, 1], ["a3", 1, 1], ["m1", 1, 1], ["m2", 1, 1], ["m3", 1, 1]], "each reply's blocks are counted once");
  assert.deepEqual(counted(db), once(), "as if only the copy that remains had ever been read");
  assert.equal((db.prepare("select count(*) as n from files").get() as { n: number }).n, 2, "the copy that is gone keeps no position");
  assert.equal(read(), 0);

  // The copy that remains is the smaller one: what was read from the larger stays, and no reply's blocks are counted twice.
  write(main, 2);
  rmSync(wt, { recursive: true });
  assert.equal(read(), 4);
  const kept = counted(db);
  assert.deepEqual(kept.usage.map((u) => [u.message_id, u.tokens_in, u.text, u.work]), [["a1", 10, 1, 1], ["a2", 10, 1, 1], ["a3", 10, 0, 0], ["m1", 10, 1, 1], ["m2", 10, 1, 1], ["m3", 10, 0, 0]], "the replies only the gone copy held keep their tokens");
  assert.deepEqual(kept.agents.map((a) => [a.agent_id, a.tokens_in, a.tokens_out]), [["x", 30, 15]], "the agent's totals are not added to again");

  // A store from before 2.16.1 can hold a position for a copy that is gone beside the one for the copy read now: that one is read on.
  db.prepare("insert into files (path, offset, size, ino) values (?, 1, 1, 1)").run(join(wt, "s1.jsonl"));
  db.prepare("update usage set file = ? where message_id = 'm1'").run(join(wt, "s1.jsonl"));
  write(main, 3);
  assert.equal(read(), 2, "only the new line of each");
  assert.deepEqual(counted(db).usage.map((u) => [u.message_id, u.text, u.work]), [["a1", 1, 1], ["a2", 1, 1], ["a3", 1, 1], ["m1", 1, 1], ["m2", 1, 1], ["m3", 1, 1]]);
});

// @req DATA-8
test("Stop hook summaries, API errors, PR links and silent-turn reminders are read from transcripts", () => {
  const base = { sessionId: "s1", timestamp: iso(NOW - 1000), uuid: "u1", cwd: "/r", gitBranch: "trunk" };
  const stop = parseTranscriptLine(JSON.stringify({
    ...base, type: "system", subtype: "stop_hook_summary", toolUseID: "t1",
    hookInfos: [{ command: 'bash "$CLAUDE_PROJECT_DIR"/.claude/hooks/stop-checks.sh', durationMs: 470 }, { command: "callback" }, { command: "./lint.sh" }, null],
    hookErrors: [], preventedContinuation: false, stopReason: "",
  }));
  assert.deepEqual(stop.runs.map((r) => [r.id, r.name, r.detail, r.durationMs, r.outcome, r.branch]), [
    ["hook:t1:Stop:stop-checks:0", "stop-checks", "Stop", 470, "ok", "trunk"],
    ["hook:t1:Stop:lint:2", "lint", "Stop", null, "ok", "trunk"],
  ]);
  const failed = parseTranscriptLine(JSON.stringify({ ...base, type: "system", subtype: "stop_hook_summary", hookEvent: "SubagentStop", hookInfos: [{ command: "./a.sh", durationMs: 9 }], hookErrors: ["exit 2: tests failing"] }));
  assert.deepEqual([failed.runs[0]!.id, failed.runs[0]!.detail, failed.runs[0]!.outcome, failed.runs[0]!.output], ["hook:u1:SubagentStop:a:0", "SubagentStop", "error", "exit 2: tests failing"]);
  const blocked = parseTranscriptLine(JSON.stringify({ ...base, type: "system", subtype: "stop_hook_summary", hookInfos: [{ command: "./a.sh" }], preventedContinuation: true, stopReason: "finish the tests" }));
  assert.deepEqual([blocked.runs[0]!.outcome, blocked.runs[0]!.output], ["block", "finish the tests"]);
  assert.deepEqual(parseTranscriptLine(JSON.stringify({ ...base, type: "system", subtype: "stop_hook_summary" })).runs, [], "no hooks listed");
  const bare = parseTranscriptLine(JSON.stringify({ sessionId: "s1", timestamp: iso(NOW), uuid: "u2", type: "system", subtype: "stop_hook_summary", hookInfos: [{ command: "./a.sh" }] }));
  assert.deepEqual([bare.runs[0]!.branch, bare.runs[0]!.cwd], [null, null], "a summary line without a branch or folder");

  assert.deepEqual(parseTranscriptLine(JSON.stringify({ ...base, type: "system", subtype: "api_error", error: { status: 401 } })).marks, [{ session: "s1", at: NOW - 1000, type: "api_error" }]);
  assert.deepEqual(parseTranscriptLine(JSON.stringify({ ...base, type: "attachment", attachment: { type: "silent_turn_reminder", text: "say something" } })).marks, [{ session: "s1", at: NOW - 1000, type: "silent" }]);
  const pr = { sessionId: "s1", timestamp: iso(NOW - 1000), type: "pr-link", prNumber: 357, prUrl: "https://github.com/o/r/pull/357", prRepository: "o/r" };
  assert.deepEqual(parseTranscriptLine(JSON.stringify(pr)).prs, [{ session: "s1", at: NOW - 1000, repo: "o/r", number: 357, url: "https://github.com/o/r/pull/357" }]);
  assert.deepEqual(parseTranscriptLine(JSON.stringify({ ...pr, prUrl: 5 })).prs![0]!.url, null);
  assert.deepEqual(parseTranscriptLine(JSON.stringify({ ...pr, prNumber: "x" })).prs, [], "a link without a number is skipped");

  // Through ingest: one row per pull request, spanning when it was first and last seen.
  const root = tmp();
  const projects = tmp();
  const dir = join(projects, slug(root));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "s1.jsonl"), jsonl([
    { ...pr, timestamp: iso(NOW - 5000) }, { ...pr, timestamp: iso(NOW - 1000) }, { ...pr, timestamp: iso(NOW - 9000) },
    { ...base, type: "system", subtype: "api_error" },
    { ...base, type: "system", subtype: "stop_hook_summary", toolUseID: "t9", hookInfos: [{ command: "./stop.sh", durationMs: 30 }] },
  ]));
  const db = openStore(":memory:");
  ingest(db, { root, projectsDir: projects, logDirs: [] });
  assert.deepEqual({ ...(db.prepare("select repo, number, first_at, last_at from prs").get() as object) }, { repo: "o/r", number: 357, first_at: NOW - 9000, last_at: NOW - 1000 });
  assert.equal((db.prepare("select count(*) as n from marks where type = 'api_error'").get() as { n: number }).n, 1);
  assert.equal((db.prepare("select duration_ms from runs where name = 'stop'").get() as { duration_ms: number }).duration_ms, 30);
});

// @req COST-4
test("context carried per reply is measured by session, with agents counted under their session and its cache-read cost", () => {
  const db = openStore(":memory:");
  const put = db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached, tokens_write) values (?, ?, ?, ?, ?, ?, ?, ?)");
  for (let i = 0; i < 60; i++) put.run("heavy", `h${i}`, NOW - 1000 - i, "claude-opus-5-5", 1000, 100, 299_000, 500);
  put.run("heavy/agent-x", "a1", NOW - 900, "claude-haiku-5-5", 1000, 100, 9_000, 0);
  put.run("heavy", "syn", NOW - 800, "<synthetic>", 0, 0, 0, 0);
  put.run("light", "l1", NOW - 700, "claude-opus-5-5", 1000, 100, 20_000, 0);
  put.run("light", "l2", NOW - 600, null, 1000, 100, 20_000, 0);
  put.run("old", "o1", NOW - 40 * 86_400_000, "claude-opus-5-5", 1, 1, 900_000, 0);
  const rows = contextBySession(db, NOW - 86_400_000, NOW);
  assert.deepEqual(rows.map((r) => [r.session, r.replies, Math.round(r.contextPerReply)]), [["heavy", 61, Math.round((60 * 300_000 + 10_000) / 61)], ["light", 2, 21_000]]);
  assert.ok(Math.abs(rows[0]!.cacheReadCost - (60 * 299_000 * 0.2 + 9_000 * 0.01) / 1e6) < 1e-9);
  assert.equal(rows[0]!.lastAt, NOW - 900);
  assert.equal(rows[1]!.cacheReadCost, (20_000 * 0.2) / 1e6, "a reply with no model costs nothing");

  // quality() reports the totals, the heavy sessions, and the session events.
  db.prepare("insert into marks (session, at, type) values ('heavy', ?, 'api_error'), ('heavy', ?, 'silent'), ('heavy', ?, 'compact')").run(NOW - 5, NOW - 6, NOW - 7);
  db.prepare("insert into prs (repo, number, session, first_at, last_at) values ('o/r', 1, 'heavy', ?, ?), ('o/r', 2, 'heavy', ?, ?)").run(NOW - 9, NOW - 9, NOW - 50 * 86_400_000, NOW - 50 * 86_400_000);
  const q = quality(db, tmp(), "7d", NOW);
  assert.equal(q.efficiency.heavySessions.map((s) => s.session).join(), "heavy");
  assert.ok(q.efficiency.contextPerReply! > 280_000);
  assert.ok(Math.abs(q.efficiency.cacheReadCost! - rows[0]!.cacheReadCost - rows[1]!.cacheReadCost) < 1e-9);
  assert.ok(q.efficiency.cacheReadShare! > 0.5 && q.efficiency.cacheReadShare! < 1);
  assert.deepEqual([q.process.apiErrors, q.process.silentTurns, q.process.compactions, q.process.prs], [1, 1, 1, 1]);
  const empty = quality(openStore(":memory:"), tmp(), "7d", NOW);
  assert.deepEqual([empty.efficiency.contextPerReply, empty.efficiency.cacheReadShare, empty.efficiency.heavySessions], [null, null, []]);
});

// @req COST-4
test("sessions over 200k tokens of context a reply raise one improvement, led by the heaviest", () => {
  const quiet: Inputs = { weeks: 1, now: NOW, hooks: [], rules: [], skills: [], agents: [], tools: [], kpis: { hints: 0, hintsConverted: 0, overrides: 0 }, defined: { hooks: [], skills: [], agents: [] }, lastActivity: null, timingSince: null };
  const s = (session: string, replies: number, contextPerReply: number, cacheReadCost: number) => ({ session, replies, contextPerReply, cacheReadCost });
  assert.deepEqual(rank({ ...quiet, sessions: [s("a", 49, 900_000, 9), s("b", 500, HEAVY_CONTEXT, 9)] }), [], "too few replies, or not over the line");
  const one = rank({ ...quiet, sessions: [s("043ede56-0573", 7380, 422_680, 624)] });
  assert.equal(one.length, 1);
  assert.deepEqual([one[0]!.id, one[0]!.title, one[0]!.area], ["heavy-context", "Start fresh sessions sooner", "tokens"]);
  assert.equal(one[0]!.evidence, "Session 043ede56 re-reads 423k tokens on each of 7380 replies: $624 of cache reads.");
  assert.equal(one[0]!.minutesPerWeek, Math.round((7380 * (222_680 / 100_000)) / 60));
  const two = rank({ ...quiet, sessions: [s("x", 100, 400_000, 50), s("y", 100, 300_000, 20)] });
  assert.equal(two[0]!.title, "Start fresh sessions sooner (2 sessions over 200k a reply)");
});

// @req COST-6
test("cost is summed by git branch across sessions and their agents, most expensive first", () => {
  const db = openStore(":memory:");
  const put = db.prepare("insert into usage (session, message_id, at, branch, model, tokens_in, tokens_out, tokens_cached, tokens_write) values (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  put.run("s1", "m1", NOW - 5000, "feat/a", "claude-opus-5-5", 1000, 500, 100_000, 0);
  put.run("s1/agent-x", "m2", NOW - 4000, "feat/a", "claude-haiku-5-5", 1000, 500, 10_000, 0);
  put.run("s2", "m3", NOW - 3000, "feat/a", "claude-sonnet-5-5", 10, 10, 10, 0);
  put.run("s2", "m4", NOW - 2000, "trunk", "claude-opus-5-5", 10, 10, 10, 0);
  put.run("s3", "m5", NOW - 1000, null, "claude-opus-5-5", 1, 1, 1, 0);
  put.run("s3", "m6", NOW - 40 * 86_400_000, "old", "claude-opus-5-5", 1e6, 1e6, 0, 0);
  const r = tasksReport(db, { range: "7d" }, NOW);
  assert.deepEqual(r.byBranch.map((b) => [b.branch, b.replies, b.tokensNew, b.tokensCached, b.sessions, b.lastAt]), [
    ["feat/a", 3, 3020, 110_010, 2, NOW - 3000], // s1 on Opus, its agent on Haiku, s2 on Sonnet: two sessions
    ["trunk", 1, 20, 10, 1, NOW - 2000],
    [null, 1, 2, 1, 1, NOW - 1000],
  ]);
  assert.ok(r.byBranch[0]!.cost > r.byBranch[1]!.cost);
});

// @req FLOW-3
test("hook time that holds the work up is totalled per prompt: before prompts, tool calls and turn ends", () => {
  const db = openStore(":memory:");
  const hook = db.prepare("insert into runs (id, kind, name, detail, session, started_at, duration_ms, outcome) values (?, 'hook', ?, ?, 's', ?, ?, 'ok')");
  hook.run("h1", "skill-hints", "UserPromptSubmit", NOW - 900, 5000);
  hook.run("h2", "bash-guard", "PreToolUse:Bash", NOW - 800, 2500);
  hook.run("h3", "stop-checks", "Stop", NOW - 700, 500);
  hook.run("h4", "after-edit", "PostToolUse:Edit", NOW - 600, 9000);
  hook.run("h5", "session-start", "SessionStart:resume", NOW - 500, 9000);
  hook.run("h6", "untimed", "PreToolUse:Read", NOW - 400, null);
  hook.run("h7", "old", "PreToolUse:Bash", NOW - 40 * 86_400_000, 99_000);
  db.prepare("insert into prompts (session, at, text) values ('s', ?, 'a'), ('s', ?, 'b')").run(NOW - 1000, NOW - 300);
  const p = quality(db, tmp(), "7d", NOW).process;
  assert.deepEqual([p.hookWaitMs, p.hookWaitPerPrompt], [8000, 4000]);
  assert.equal(quality(openStore(":memory:"), tmp(), "7d", NOW).process.hookWaitPerPrompt, null);
});
