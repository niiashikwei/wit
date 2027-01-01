import assert from "node:assert/strict";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, win32 } from "node:path";
import { test } from "node:test";
import { DEFAULTS } from "../src/core/config.ts";
import { costOf, priceOf } from "../src/core/pricing.ts";
import { ingestGit } from "../src/collect/git.ts";
import { BATCH_GAP_MS, bandStatus, grade, health, landings, worst, type HealthInputs } from "../src/analyze/health.ts";
import { GENERATED, generatedTest, globRegex, quality, rework } from "../src/analyze/quality.ts";
import { isTestFile as isTestPath } from "../src/core/code.ts";
import {
  bucket, BUILD_CMD, classify, compact, DISK_RETRY_MS, diskSample, duRunner, footprintPaths, isClaude, machine, parsePs, psRunner, resources, sample, TEST_CMD,
} from "../src/analyze/resources.ts";
import { getMeta, openStore } from "../src/core/store.ts";
import { bashCwd, buildTasks, CATEGORIES, categorise, isCorrection, tasksReport } from "../src/analyze/tasks.ts";
import { measure } from "../src/analyze/practices.ts";
import { DAY, HOUR, Repo, tmp } from "./sdlc-helpers.ts";
import { project, TOOLS } from "../src/surfaces/api.ts";
import { renderAI, renderTokens } from "../web/src/views.js";
import { fmtMoney, fmtNum } from "../web/src/format.js";

const NOW = Date.UTC(2026, 10, 12, 12);

// @req COST-3
test("cost uses each model's list price, with cache writes and reads priced apart", () => {
  assert.deepEqual(priceOf("claude-opus-5-5"), { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, cacheWrite1h: 8 });
  assert.equal(priceOf("claude-sonnet-4-6-20260101")!.input, 3);
  assert.equal(priceOf("us.anthropic.claude-haiku-4-5")!.input, 1);
  assert.equal(priceOf("claude-opus-next")!.input, 4, "unknown Opus: the family's latest price");
  assert.equal(priceOf("my-sonnet-proxy")!.input, 2);
  assert.equal(priceOf("some-haiku")!.output, 0.5);
  assert.equal(priceOf("fable-preview")!.input, 8);
  assert.equal(priceOf("gpt-x"), null);
  assert.equal(priceOf("<synthetic>"), null);
  assert.equal(priceOf(null), null);
  assert.equal(costOf("claude-opus-5-5", { tokensIn: 1_000_000, tokensOut: 1_000_000, tokensCached: 1_000_000, tokensWrite: 500_000 }), 2 + 2.5 + 20 + 0.2);
  assert.equal(costOf("claude-opus-5-5", { tokensIn: 10, tokensOut: 0, tokensCached: 0, tokensWrite: 99 }), 50 / 1e6, "writes can't exceed input");
  assert.equal(costOf("claude-opus-5-5", { tokensIn: 1e6, tokensOut: 0, tokensCached: 0 }), 4);
  assert.equal(costOf("gpt-x", { tokensIn: 1e6, tokensOut: 0, tokensCached: 0 }), 0);
});

// @req COST-5
test("status requests and go-aheads have their own categories; a go-ahead that edited files is categorised by the edits", () => {
  const none = { edits: [], reads: 0, bash: [] };
  for (const p of ["status report with projected times", "Status update please", "what's left for you and me?", "where are we on the release"]) assert.equal(categorise(p, none), "status", p);
  for (const p of ["Yes, use your picks", "done, approved to preprod", "Go ahead", "continue", "I approve the plans"]) assert.equal(categorise(p, { edits: [], reads: 4, bash: [] }), "approve", p);
  assert.equal(categorise("I approve the plans", { edits: ["src/a.ts"], reads: 0, bash: [] }), "feature");
  assert.ok(CATEGORIES.includes("status") && CATEGORIES.includes("approve"));
});

// @req COST-3
test("tasks are categorised by their prompt first, then by what they touched", () => {
  const none = { edits: [], reads: 0, bash: [] };
  const cases: [string, string][] = [
    ["[Request interrupted by user]", "interrupt"], ["please review this PR", "review"], ["fix the login crash", "bugfix"],
    ["add tests for cart", "test"], ["update the README", "docs"], ["refactor the store", "refactor"], ["deploy to staging", "ops"],
    ["implement dark mode", "feature"], ["how does caching work?", "explore"],
  ];
  for (const [p, c] of cases) assert.equal(categorise(p, none), c, p);
  assert.equal(categorise("ok go", { edits: ["tests/test_a.py", "src/a.test.ts"], reads: 0, bash: [] }), "test");
  assert.equal(categorise("ok go", { edits: ["docs/a.md"], reads: 0, bash: [] }), "docs");
  assert.equal(categorise("ok go", { edits: [".github/workflows/ci.yml"], reads: 0, bash: [] }), "ops");
  assert.equal(categorise("ok go", { edits: ["src/a.ts"], reads: 0, bash: [] }), "feature");
  assert.equal(categorise("ok go", { edits: [], reads: 0, bash: ["git push origin x"] }), "ops");
  assert.equal(categorise("hmm", { edits: [], reads: 3, bash: ["ls"] }), "explore");
  assert.equal(categorise("ok go", none), "approve", "a go-ahead that touched nothing");
  assert.equal(categorise("hmm", none), "chore");
  assert.ok(isCorrection("No, use the other file") && isCorrection("[Request interrupted by user]") && isCorrection("actually revert that"));
  assert.ok(!isCorrection("now add the tests"));
});

function taskDb() {
  const db = openStore(":memory:");
  const p = db.prepare("insert into prompts (session, at, text) values (?, ?, ?)");
  p.run("s1", NOW - 3 * HOUR, "fix the flaky login test");
  p.run("s1", NOW - 2 * HOUR, "no, the other one");
  p.run("s2", NOW - HOUR, "add a cart feature");
  p.run("old", NOW - 40 * DAY, "ancient");
  const u = db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached, tokens_write, work, orchestration, text, branch) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
  u.run("s1", "m1", NOW - 3 * HOUR + 1000, "claude-opus-5-5", 1000, 200, 5000, 100, 2, 1, 0, "main");
  u.run("s1/agent-a1", "m2", NOW - 3 * HOUR + 2000, "claude-haiku-4-5", 300, 50, 1000, 0, 1, 0, 0, "main");
  u.run("s1", "m3", NOW - 2 * HOUR + 1000, null, 100, 10, 0, 0, 0, 0, 1, "main");
  u.run("s2", "m4", NOW - HOUR + 1000, "claude-opus-5-5", 500, 100, 2000, 0, 1, 0, 0, "feat");
  u.run("s3", "m5", NOW - HOUR, "claude-opus-5-5", 50, 5, 0, 0, 0, 0, 1, "main");
  u.run("s2", "m0", NOW - HOUR - 1000, "claude-opus-5-5", 1, 1, 0, 0, 0, 0, 1, "feat");
  const r = db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger) values (?, ?, ?, ?, ?, ?, ?, ?)");
  r.run("t1", "tool", "Edit", "s1", NOW - 3 * HOUR + 1500, 100, "ok", "tests/test_login.py");
  r.run("t2", "tool", "Bash", "s1", NOW - 3 * HOUR + 1600, 60_000, "error", "npm test");
  r.run("t3", "tool", "Read", "s1/agent-a1", NOW - 3 * HOUR + 2500, 10, "ok", "src/login.ts");
  r.run("t4", "agent", "Explore", "s1", NOW - 3 * HOUR + 1700, null, "ok", "look");
  r.run("t5", "skill", "tdd", "s1", NOW - 3 * HOUR + 1800, null, "ok", null);
  r.run("t6", "skill", "tdd", "s1", NOW - 3 * HOUR + 1900, null, "ok", null);
  r.run("t7", "tool", "Edit", "s2", NOW - HOUR + 2000, 5, "ok", null);
  r.run("t8", "tool", "Bash", "s2", NOW - HOUR + 2100, 5, "ok", null);
  r.run("t9", "tool", "Write", "nosession", NOW - HOUR, 5, "ok", "x.ts");
  return db;
}

// @req COST-3
test("a task runs from a prompt to the next, with its agents' tokens, its cost, tools, files and correction", () => {
  const db = taskDb();
  const tasks = buildTasks(db, { range: "7d" }, NOW);
  assert.equal(tasks.length, 3);
  const [a, b, c] = tasks;
  assert.equal(a!.category, "bugfix");
  assert.equal(a!.corrected, true);
  assert.equal(a!.tokensNew, 1550);
  assert.equal(a!.tokensCached, 6000);
  assert.equal(a!.toolCalls, 3);
  assert.equal(a!.toolErrors, 1);
  assert.equal(a!.agents, 1);
  assert.deepEqual(a!.skills, ["tdd"]);
  assert.deepEqual(a!.files, ["tests/test_login.py"]);
  assert.deepEqual(Object.keys(a!.models).sort(), ["claude-haiku-4-5", "claude-opus-5-5"]);
  assert.ok(a!.cost > 0);
  assert.equal(a!.durationMs, 61_600);
  assert.equal(a!.work + a!.orchestration, 1550);
  assert.equal(b!.category, "chore");
  assert.equal(b!.models.unknown, 110);
  assert.equal(c!.category, "feature");
  assert.equal(c!.corrected, false);
  assert.equal(buildTasks(db, { range: "7d", session: "s2" }, NOW).length, 1);
  assert.equal(buildTasks(db, { range: "7d", branch: "feat" }, NOW).find((t) => t.session === "s2")!.tokensNew, 600);
  assert.deepEqual(buildTasks(openStore(":memory:"), { range: "7d" }, NOW), []);
});

// @req COST-3 PROD-9
test("a task's category judges its edits by their path in the project, never by the folders above it", () => {
  const db = openStore(":memory:");
  const P = "/home/me/tests/app";
  const prompt = db.prepare("insert into prompts (session, at, text) values (?, ?, 'ok go')");
  const edit = db.prepare("insert into runs (id, kind, name, session, started_at, outcome, trigger, cwd) values (?, 'tool', 'Edit', ?, ?, 'ok', ?, ?)");
  const cases: [string, string, string | null, string][] = [
    ["src", `${P}/src/a.ts`, P, "feature"],
    ["worktree", `${P}/.claude/worktrees/w1/src/a.ts`, `${P}/.claude/worktrees/w1/sub`, "feature"],
    ["no folder", `${P}/src/a.ts`, null, "feature"],
    ["test folder", `${P}/test/helpers.ts`, P, "test"],
    ["shell edit", "test/helpers.ts", P, "test"],
    ["outside the session's folder: its name alone", "/home/me/tests/other/x.ts", P, "feature"],
  ];
  cases.forEach(([s, file, cwd], i) => {
    prompt.run(s, NOW - (i + 1) * HOUR);
    edit.run(`${s}-e`, s, NOW - (i + 1) * HOUR + 1000, file, cwd);
  });
  const tasks = buildTasks(db, { range: "7d" }, NOW);
  for (const [s, file, , want] of cases) {
    const t = tasks.find((x) => x.session === s)!;
    assert.equal(t.category, want, s);
    assert.deepEqual(t.files, [file.startsWith("/") ? file : `${P}/${file}`], "the files are the files written: a shell's path from the folder it ran in, so they can be read");
  }
});

// @req COST-3 PROD-9
test("a session in a subfolder: its task's category judges edits below the checkout or the project, shell paths from the folder they ran in", () => {
  const top = realpathSync(tmp("wit-cat-"));
  try {
    const db = openStore(":memory:");
    const prompt = db.prepare("insert into prompts (session, at, text) values (?, ?, 'ok go')");
    const run = db.prepare("insert into runs (id, kind, name, session, started_at, outcome, trigger, cwd) values (?, 'tool', ?, ?, ?, 'ok', ?, ?)");
    const cases: [string, string, string, string][] = [
      ["edit beside the session's folder", "Edit", `${top}/test/helpers.ts`, `${top}/src`],
      ["shell edit up a folder", "Bash", "sed -i s/a/b/ ../test/helpers.ts", `${top}/src`],
      ["shell edit in a test folder below", "Bash", "sed -i s/a/b/ tests/x.ts", `${top}/src`],
    ];
    cases.forEach(([s, tool, trigger, cwd], i) => {
      prompt.run(s, NOW - (i + 1) * HOUR);
      run.run(`${s}-e`, tool, s, NOW - (i + 1) * HOUR + 1000, trigger, cwd);
    });
    const cats = (tasks: { session: string; category: string }[]) => cases.map(([s]) => tasks.find((t) => t.session === s)!.category);
    // The project's folder given: below it.
    assert.deepEqual(cats(buildTasks(db, { range: "7d" }, NOW, top)), ["test", "test", "test"]);
    assert.deepEqual(cats(tasksReport(db, { range: "7d" }, NOW, { root: top }).list), ["test", "test", "test"], "the report passes it on");
    // None given: below the checkout the session's folder is in, found by its .git.
    mkdirSync(join(top, ".git"));
    assert.deepEqual(cats(buildTasks(db, { range: "7d" }, NOW)), ["test", "test", "test"]);
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});

// @req COST-3 PROD-9
test("a task's files are the files its calls wrote: each shell path from the folder its call ran in (or a leading cd), ~ the home folder", () => {
  const db = openStore(":memory:");
  const prompt = db.prepare("insert into prompts (session, at, text) values (?, ?, 'ok go')");
  const run = db.prepare("insert into runs (id, kind, name, session, started_at, outcome, trigger, cwd) values (?, 'tool', ?, ?, ?, 'ok', ?, ?)");
  prompt.run("s", NOW - 2 * HOUR);
  const calls: [string, string, string | null][] = [
    ["Bash", "sed -i s/a/b/ fixtures.ts", "/p/test"],
    ["Bash", "sed -i s/a/b/ fixtures.ts", "/p/src"],
    ["Bash", "cd ../lib && sed -i s/a/b/ b.ts", "/p/src"],
    ["Bash", "cd ~/x; sed -i s/a/b/ c.ts", "/p"],
    ["Bash", "cd lib && sed -i s/a/b/ e.ts", null],
    ["Edit", "~/y/d.ts", "/p"],
    ["Bash", 'cd "$CLAUDE_PROJECT_DIR" && sed -i s/a/b/ f.ts', "/p"],
  ];
  calls.forEach(([tool, trigger, cwd], i) => run.run(`s-${i}`, tool, "s", NOW - 2 * HOUR + (i + 1) * 1000, trigger, cwd));
  const [t] = buildTasks(db, { range: "7d" }, NOW, "/p");
  assert.deepEqual(t!.files, ["/p/test/fixtures.ts", "/p/src/fixtures.ts", "/p/lib/b.ts", join(homedir(), "x", "c.ts"), "e.ts", "/p/f.ts", join(homedir(), "y", "d.ts")], "same-named files in two folders stay two files; with no folder known, as written");
  // The category sees the folder the shell moved to, not the one the call started in.
  prompt.run("cd", NOW - HOUR);
  run.run("cd-0", "Bash", "cd", NOW - HOUR + 1000, "cd /p/src && sed -i s/a/b/ a.ts", "/p/test");
  const moved = buildTasks(db, { range: "7d" }, NOW, "/p").find((x) => x.session === "cd")!;
  assert.deepEqual([moved.files, moved.category], [["/p/src/a.ts"], "feature"]);
});

// @req COST-3 PROD-9
test("a task's folders count a Windows path's backslashes as separators", () => {
  const db = openStore(":memory:");
  db.prepare("insert into prompts (session, at, text) values ('s', ?, 'ok go')").run(NOW - HOUR);
  const run = db.prepare("insert into runs (id, kind, name, session, started_at, outcome, trigger, cwd) values (?, 'tool', 'Edit', 's', ?, 'ok', ?, null)");
  ["C:\\p\\src\\a.ts", "C:\\p\\src\\b.ts", "C:/p/lib/c.ts"].forEach((f, i) => run.run(`e${i}`, NOW - HOUR + (i + 1) * 1000, f));
  assert.equal(buildTasks(db, { range: "7d" }, NOW)[0]!.dirs, 2, "C:\\p\\src and C:/p/lib");
});

// @req PROD-9
test("a shell command's folder: a leading cd moves it, anything else leaves it where the call ran", () => {
  const table: [string | null, string, string | null][] = [
    ["/p", "cd src && sed -i s/a/b/ a.ts", "/p/src"],
    ["/p", "cd /q; ls", "/q"],
    ["/p", "cd '../my src' && ls", "/my src"],
    ["/p", "cd ~ && ls", homedir()],
    [null, "cd /q && ls", "/q"],
    [null, "cd src && ls", null],
    ["/p", "cd - && ls", "/p"],
    ["/p", "cd && ls", "/p"],
    ["/p", "cd", "/p"],
    ["/p", "cd src", "/p"],
    ["/p", "cd src | ls", "/p"],
    ["/p", "ls && cd src", "/p"],
    ["/p", "", "/p"],
    // A folder the shell expands (a variable, a command's output) is not known: the paths stay where the call ran.
    ["/p", 'cd "$CLAUDE_PROJECT_DIR" && sed -i s/a/b/ src/a.ts', "/p"],
    ["/p", "cd $ROOT/src && ls", "/p"],
    ["/p", 'cd "$(git rev-parse --show-toplevel)" && ls', "/p"],
    ["/p", "cd `pwd`/src && ls", "/p"],
    ["/p", 'cd "app/routes/$userId" && ls', "/p"],
    ["/p", "cd 'app/routes/'$ID && ls", "/p"],
    // An apostrophe inside double quotes is literal: it does not single-quote the $ after it.
    ["/p", "cd \"'$DIR'\" && sed -i s/a/b/ x.ts", "/p"],
    ["/p", "cd \"it's\"/$X/'y' && ls", "/p"],
    // Single quotes keep $ and backticks literal (Remix and TanStack route folders): that folder is followed.
    ["/p", "cd 'app/routes/$userId' && sed -i s/a/b/ loader.ts", "/p/app/routes/$userId"],
    ["/p", "cd 'a`b' && ls", "/p/a`b"],
    ["/p", "cd \"app\"'/$id' && ls", "/p/app/$id"],
    ["/p", "cd /c/p && ls", "/c/p"],
  ];
  for (const [cwd, cmd, want] of table) assert.equal(bashCwd(cwd, cmd), want, cmd);
  // Git Bash on Windows names a drive /c/: a cd there is that drive, not a folder c on the current one.
  assert.equal(bashCwd("C:\\p\\x", "cd /c/p && ls", win32), "C:/p");
  assert.equal(bashCwd("C:\\p", "cd /d; ls", win32), "D:/");
  assert.equal(bashCwd("C:\\p", "cd /cc/p && ls", win32), "/cc/p");
  assert.equal(bashCwd("C:\\p", "cd src && ls", win32), "C:\\p\\src");
});

// @req COST-3 PROD-9
test("practices' tasks take the project's folder too: a nested checkout's tests folder is still a test folder of the project", () => {
  const top = realpathSync(tmp("wit-measure-root-"));
  try {
    const nested = join(top, "pkg", "tests");
    mkdirSync(join(nested, ".git"), { recursive: true });
    const db = openStore(":memory:");
    db.prepare("insert into prompts (session, at, text) values ('s', ?, 'ok go')").run(NOW - HOUR);
    db.prepare("insert into runs (id, kind, name, session, started_at, outcome, trigger, cwd) values ('e', 'tool', 'Edit', 's', ?, 'ok', ?, ?)").run(NOW - HOUR + 1000, join(nested, "a.ts"), nested);
    assert.equal(buildTasks(db, { range: "7d" }, NOW, top)[0]!.category, "test");
    assert.equal(measure(db, NOW, top).tasks[0]!.category, "test");
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});

// @req COST-3 PROD-9
test("wit_tasks gives the task categories the project's folder", () => {
  const root = realpathSync(tmp("wit-cat-tool-"));
  try {
    const p = project(root, { db: ":memory:" });
    p.db.prepare("insert into prompts (session, at, text) values ('s', ?, 'ok go')").run(NOW - HOUR);
    p.db.prepare("insert into runs (id, kind, name, session, started_at, outcome, trigger, cwd) values ('e', 'tool', 'Edit', 's', ?, 'ok', ?, ?)").run(NOW - HOUR + 1000, `${root}/test/helpers.ts`, `${root}/src`);
    const r = TOOLS.find((t) => t.name === "wit_tasks")!.run(p, { range: "7d" }, NOW) as { list: { category: string }[] };
    assert.deepEqual(r.list.map((t) => t.category), ["test"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// @req COST-3
test("the task report totals tokens and cost by category, model and day, and sorts or filters the list", () => {
  const db = taskDb();
  const r = tasksReport(db, { range: "7d" }, NOW);
  assert.equal(r.totals.tasks, 3);
  assert.equal(r.totals.corrected, 1);
  assert.ok(r.totals.cacheHit! > 0.5);
  assert.deepEqual(r.byCategory.map((c) => c.category), ["bugfix", "feature", "chore"]);
  assert.equal(r.byModel[0]!.model, "claude-opus-5-5");
  assert.ok(r.byModel.some((m) => m.model === "unknown"));
  assert.equal(r.days.length, 8);
  assert.equal(r.list[0]!.category, "bugfix");
  assert.equal(tasksReport(db, { range: "7d" }, NOW, { sort: "recent" }).list[0]!.category, "feature");
  assert.equal(tasksReport(db, { range: "7d" }, NOW, { sort: "cost" }).list[0]!.category, "bugfix");
  assert.equal(tasksReport(db, { range: "7d" }, NOW, { sort: "duration" }).list[0]!.category, "bugfix");
  const only = tasksReport(db, { range: "7d" }, NOW, { category: "feature", limit: 5 });
  assert.equal(only.count, 1);
  const all = tasksReport(db, { range: "all" }, NOW);
  assert.equal(all.totals.tasks, 4);
  assert.ok(all.days.length > 30);
  const empty = tasksReport(openStore(":memory:"), { range: "all" }, NOW);
  assert.deepEqual([empty.totals.perTask, empty.totals.costPerTask, empty.totals.cacheHit], [null, null, null]);
  assert.equal(empty.days.length, 1);
});

// @req PRICE-2 PRICE-3
test("the task report marks a model priced as its family (≈) and one with no price, and a task with no price says unpriced, never $0", () => {
  const db = taskDb();
  db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached, tokens_write, work, orchestration, text, branch) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run("s2", "m6", NOW - HOUR + 3000, "claude-sonnet-9-9", 4000, 1000, 0, 0, 0, 0, 1, "feat");
  const r = tasksReport(db, { range: "7d" }, NOW);
  const by = Object.fromEntries(r.byModel.map((m) => [m.model, m]));
  assert.deepEqual([by["claude-opus-5-5"]!.priced, by["claude-opus-5-5"]!.approx], [true, false]);
  assert.deepEqual([by["claude-sonnet-9-9"]!.priced, by["claude-sonnet-9-9"]!.approx], [true, true]);
  assert.deepEqual([by.unknown!.priced, by.unknown!.approx], [false, false]);
  const task = (p: string) => r.list.find((t) => t.prompt === p)!;
  assert.deepEqual([task("no, the other one").priced, task("no, the other one").cost], [false, 0]);
  assert.equal(task("add a cart feature").priced, true);
  const html = renderTokens(r);
  assert.ok(html.includes(`${fmtNum(5000)} · ≈${fmtMoney(by["claude-sonnet-9-9"]!.cost)}`), "the family-priced model's cost is marked ≈");
  assert.ok(html.includes(`<span class="hb-l">unknown</span><span class="stamp">${fmtNum(110)} · unpriced</span>`), "the unpriced model says unpriced, not $0");
  assert.match(html, /no, the other one[\s\S]*?<td class="num">unpriced<\/td>/, "the unpriced task says unpriced, not $0");
  assert.ok(!html.includes(`${fmtNum(110)} · $0`), "nor its category");
  const chore = r.byCategory.find((c) => c.category === "chore")!;
  assert.deepEqual([chore.priced, r.byCategory.find((c) => c.category === "feature")!.priced], [false, true]);
  assert.match(renderAI(quality(db, tmp(), "7d", NOW), r), /chore<\/span><\/td><td class="num">1<\/td><td class="num">110<\/td><td class="num">unpriced<\/td>/);
});

// @req UI-12
test("the AI details' task table waits for the task report rather than saying there are no tasks: the quality answer can come first", () => {
  const db = taskDb();
  const q = quality(db, tmp(), "7d", NOW);
  const byCategory = (html: string) => html.slice(html.indexOf("By task category"));
  const loading = byCategory(renderAI(q, undefined));
  assert.ok(loading.includes("Waiting for the first numbers…"), "the task report not yet answered: waiting");
  assert.ok(!loading.includes("No tasks in this range."), "never the empty notice before the tasks are known");
  assert.ok(byCategory(renderAI(q, null)).includes("No tasks in this range."), "no task report at all: none");
  assert.ok(byCategory(renderAI(q, tasksReport(taskDb(), { range: "7d" }, NOW + 30 * DAY))).includes("No tasks in this range."), "a report with no tasks in range: none");
});

// @req PRICE-2
test("the task totals say approx when a family-priced model added to them, and the cost tiles show the total with ≈", () => {
  const db = taskDb();
  const exact = tasksReport(db, { range: "7d" }, NOW);
  assert.equal(exact.totals.approx, false);
  assert.ok(renderTokens(exact).includes(`<b>${fmtMoney(exact.totals.cost)}</b>`));
  db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached, tokens_write, work, orchestration, text, branch) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run("s2", "m6", NOW - HOUR + 3000, "claude-sonnet-9-9", 4000, 1000, 0, 0, 0, 0, 1, "feat");
  const r = tasksReport(db, { range: "7d" }, NOW);
  assert.equal(r.totals.approx, true);
  const html = renderTokens(r);
  assert.ok(html.includes(`<b>≈${fmtMoney(r.totals.cost)}</b>`), "Estimated cost tile");
  assert.ok(html.includes(`≈${fmtMoney(r.totals.costPerTask)} each`), "Per task tile");
});

// @req DATA-6
test("ps output is parsed and processes are sorted into Claude Code, MCP servers, hooks, commands and Wit", () => {
  const ps = parsePs([
    "  1     0  0.0   100 /sbin/launchd",
    " 10     1  5.0  1000 /Users/me/Library/Application Support/Claude/claude-code/2.1/claude.app/Contents/MacOS/claude --output-format stream-json",
    " 11    10  1.0   200 node /x/wit/dist/surfaces/cli.js mcp",
    " 12    10  0.5   300 bash .claude/hooks/guard.sh",
    " 13    10 50.0  4000 node --test",
    " 14    13 20.0  2000 node worker.js",
    " 20     1  2.0   500 node /usr/lib/node_modules/@anthropic-ai/claude-code/cli.js",
    " 30     1  1.0   100 grep claude",
    " 40    13  3.0   100 node wit-self",
    " 41    40  1.0    50 child-of-self",
    "garbage",
  ].join("\n"));
  assert.equal(ps.length, 10);
  assert.equal(ps[1]!.rss, 1000 * 1024);
  const c = classify(ps, 40);
  assert.deepEqual(c.get("claude"), { cpu: 7, rss: 1500 * 1024, procs: 2 });
  assert.deepEqual(c.get("mcp")!.procs, 1);
  assert.deepEqual(c.get("hook")!.procs, 1);
  assert.deepEqual(c.get("tools"), { cpu: 70, rss: 6000 * 1024, procs: 2 });
  assert.deepEqual(c.get("wit"), { cpu: 4, rss: 150 * 1024, procs: 2 });
  assert.ok(isClaude("claude") && isClaude("/opt/bin/claude --resume") && !isClaude("grep claude") && !isClaude("claudette"));
});

// @req DATA-6
test("a sample stores every scope and the machine; without ps only the machine is sampled", () => {
  const db = openStore(":memory:");
  const root = tmp();
  const m = machine(root);
  assert.ok(m.cores >= 1 && m.memTotal > 0 && m.disk.total > 0);
  assert.equal(machine(join(root, "missing")).disk.total, 0);
  assert.equal(sample(db, root, NOW, () => ` ${process.pid} 1 1.5 100 node self\n 99 1 0 1 /usr/bin/claude\n`), true);
  const scopes = (db.prepare("select scope from resource_samples where at = ? order by scope").all(NOW) as any[]).map((r) => r.scope);
  assert.deepEqual(scopes, ["claude", "disk-free", "hook", "machine", "mcp", "tools", "wit"]);
  assert.equal(sample(db, root, NOW + 1000, () => null), false);
  assert.equal((db.prepare("select count(*) as n from resource_samples where at = ?").get(NOW + 1000) as any).n, 2);
  assert.ok(JSON.parse(getMeta(db, "machine")!).cores >= 1);
  assert.equal(typeof psRunner(), "string");
  const old = process.env.PATH;
  process.env.PATH = tmp();
  try {
    assert.equal(psRunner(), null);
  } finally {
    process.env.PATH = old;
  }
});

// @req DATA-6
test("samples older than a week are averaged to one an hour, and dropped after 90 days", () => {
  const db = openStore(":memory:");
  const put = db.prepare("insert into resource_samples (at, scope, cpu, rss, procs) values (?, ?, ?, ?, ?)");
  const old = Math.floor((NOW - 10 * DAY) / HOUR) * HOUR;
  put.run(old + 1000, "claude", 10, 100, 1);
  put.run(old + 2000, "claude", 30, 300, 3);
  put.run(NOW - 100 * DAY, "claude", 1, 1, 1);
  put.run(NOW - 1000, "claude", 5, 5, 1);
  db.prepare("insert into disk_samples (at, key, bytes) values (?, 'project', 1)").run(NOW - 100 * DAY);
  compact(db, NOW);
  const rows = db.prepare("select at, cpu, rss, procs from resource_samples order by at").all() as any[];
  assert.deepEqual(rows.map((r) => [r.at, r.cpu, r.rss, r.procs]), [[old, 20, 200, 2], [NOW - 1000, 5, 5, 1]]);
  assert.equal((db.prepare("select count(*) as n from disk_samples").get() as any).n, 0);
  put.run(old + 5000, "claude", 1, 1, 1);
  compact(db, NOW + 1000);
  assert.equal((db.prepare("select count(*) as n from resource_samples").get() as any).n, 3, "at most once an hour");
});

// @req DATA-6
test("the disk footprint is measured at most every ten minutes, by folder group", () => {
  const r = new Repo();
  r.commit("init", { "a.txt": "a" }, NOW);
  mkdirSync(join(r.root, "node_modules"));
  writeFileSync(join(r.root, "node_modules", "x.js"), "x".repeat(5000));
  const dbFile = join(tmp(), "s.db");
  writeFileSync(dbFile, "12345");
  writeFileSync(`${dbFile}-wal`, "678");
  const groups = footprintPaths(r.root, dbFile);
  assert.deepEqual(groups.dependencies, [join(r.root, "node_modules")]);
  assert.equal(groups["wit store"]!.length, 2);
  assert.deepEqual(footprintPaths(tmp(), null)["wit store"], []);
  assert.deepEqual(footprintPaths(tmp(), null).git, []);
  const db = openStore(":memory:");
  assert.equal(diskSample(db, r.root, NOW, dbFile), true);
  assert.equal(diskSample(db, r.root, NOW + 1000, dbFile), false);
  const by = Object.fromEntries((db.prepare("select key, bytes from disk_samples").all() as any[]).map((x) => [x.key, x.bytes]));
  assert.ok(by.dependencies >= 4096);
  assert.ok(by.project >= by.dependencies);
  assert.equal(by.transcripts, 0);
  assert.ok(by["wit store"] >= 8);
  // A stand-in du that can't size anything: those groups get no size, not zero, and wait a day.
  const db2 = openStore(":memory:");
  const asked: string[][] = [];
  const none = (ps: string[]) => (asked.push(ps), new Map<string, number>());
  diskSample(db2, r.root, NOW, join(tmp(), "gone.db"), none);
  const keys = (db2.prepare("select key, bytes from disk_samples").all() as any[]).map((x) => `${x.key}:${x.bytes}`).sort();
  assert.deepEqual(keys, ["build output:0", "transcripts:0", "wit store:0"], "only groups with nothing to size are written");
  assert.deepEqual(resources(db2, "7d", NOW).disk.unmeasured, ["project", "git", "dependencies"]);
  assert.ok(asked[0]!.includes(r.root));
  diskSample(db2, r.root, NOW + 11 * 60_000, null, none);
  assert.ok(!asked[1]!.includes(r.root), "a folder that could not be sized waits a day");
  diskSample(db2, r.root, NOW + DISK_RETRY_MS + 1, null, none);
  assert.ok(asked[2]!.includes(r.root), "and is tried again after it");
  assert.deepEqual(resources(openStore(":memory:"), "7d", NOW).disk.unmeasured, []);
  assert.equal(duRunner([join(tmp(), "missing")]).size, 0);
});

// @req DATA-6
test("resources: latest per scope, chart series, peaks, disk footprint and timed test and build commands", () => {
  const db = openStore(":memory:");
  const put = db.prepare("insert into resource_samples (at, scope, cpu, rss, procs) values (?, ?, ?, ?, ?)");
  for (const [at, rss] of [[NOW - 60_000, 100], [NOW - 30_000, 900], [NOW, 300]] as const) {
    put.run(at, "tools", 10, rss, 1);
    put.run(at, "claude", 5, 50, 1);
    put.run(at, "machine", 40, 1000, 8);
    put.run(at, "disk-free", 0, 5000, 0);
  }
  db.prepare("insert into disk_samples (at, key, bytes) values (?, ?, ?)").run(NOW, "project", 10);
  db.prepare("insert into meta (key, value) values ('machine', ?)").run(JSON.stringify({ cores: 8, memTotal: 2000, diskTotal: 9000 }));
  const r = db.prepare("insert into runs (id, kind, name, session, started_at, duration_ms, outcome, trigger) values (?, 'tool', 'Bash', 's', ?, ?, ?, ?)");
  r.run("a", NOW - 40_000, 20_000, "ok", "cd x && npm test");
  r.run("b", NOW - 10_000, 1000, "error", "pytest -q");
  r.run("c", NOW - 9000, null, "ok", "npm run build");
  r.run("d", NOW - 8000, 5, "ok", "ls");
  r.run("e", NOW - 7000, 5, "ok", null);
  r.run("f", NOW - 600_000, 5, "ok", "go test ./...");
  const res = resources(db, "1h", NOW);
  assert.equal(res.sampledAt, NOW);
  assert.equal(res.now.tools!.rss, 300);
  assert.equal(res.now.mcp, null);
  assert.equal(res.peak.tools, 900);
  assert.equal(res.machine.diskFree, 5000);
  assert.equal(res.machine.cores, 8);
  assert.ok(res.memory.tools!.length >= 1);
  assert.equal(res.disk.latest.project, 10);
  assert.equal(res.commands.test.runs, 3);
  assert.equal(res.commands.test.failed, 1);
  assert.equal(res.commands.build.runs, 1);
  assert.equal(res.commands.build.p50, null);
  assert.equal(res.commands.recent.find((x) => x.command === "cd x && npm test")!.peakRss, 900);
  assert.equal(res.commands.recent.find((x) => x.command === "go test ./...")!.peakRss, null);
  const all = resources(openStore(":memory:"), "all", NOW);
  assert.deepEqual([all.sampledAt, all.disk.at, all.machine.diskFree], [null, null, null]);
  assert.deepEqual(bucket([{ at: 0 }, { at: 1 }, { at: 10 }], 0, 10, 2, (x) => x.at), [{ at: 0, v: 0.5 }, { at: 10, v: 10 }]);
  assert.ok(TEST_CMD.test("python -m pytest") && BUILD_CMD.test("cargo build") && !BUILD_CMD.test("make test"));
});

// @req QUAL-2
test("rework counts AI and other lines removed again within 30 days, at most the lines added", () => {
  const r = rework([
    { sha: "a", path: "src/x.ts", added: 10, deleted: 0, at: 0, ai: 1 },
    { sha: "b", path: "src/x.ts", added: 2, deleted: 4, at: DAY, ai: 0 },
    { sha: "c", path: "src/x.ts", added: 0, deleted: 50, at: 32 * DAY, ai: 0 },
    { sha: "d", path: "src/y.ts", added: 5, deleted: 0, at: 0, ai: 0 },
    { sha: "d", path: "src/y.ts", added: 0, deleted: 9, at: 0, ai: 0 },
    { sha: "e", path: "README.md", added: 5, deleted: 0, at: 0, ai: 1 },
    { sha: "f", path: "src/z.ts", added: 3, deleted: 0, at: -DAY, ai: 1 },
  ], 0);
  assert.deepEqual(r.ai, { added: 10, reworked: 4, rate: 0.4 });
  assert.deepEqual(r.human, { added: 7, reworked: 0, rate: 0 }, "deletions outside the window or in the same commit do not count");
  assert.deepEqual(rework([], 0).ai.rate, null);
  assert.ok(isTestPath("tests/test_a.py") && isTestPath("src/a.test.ts") && isTestPath("pkg/a_test.go") && isTestPath("FooTest.java") && !isTestPath("src/a.ts"));
});

// @req QUAL-2
test("quality: AI share, rework, efficiency, process signals, test ratio, hotspots and changed-code coverage", () => {
  const r = new Repo();
  const ai = "\n\nCo-Authored-By: Claude <noreply@anthropic.com>";
  r.commit(`Add cart${ai}`, { "src/cart.ts": "a\nb\nc\nd\n", "tests/cart.test.ts": "t\nt\n" }, NOW - 5 * DAY);
  r.commit("Tweak cart", { "src/cart.ts": "a\nB\nc\n", "src/blank.ts": "x\n" }, NOW - 4 * DAY);
  r.commit("Blank", { "src/blank.ts": "" }, NOW - 4 * DAY + 1000);
  r.commit(`Add docs${ai}`, { "README.md": "hi\n" }, NOW - 3 * DAY);
  r.git("checkout", "-q", "-b", "f");
  r.commit("branch work", { "src/gone.ts": "x\n" }, NOW - 2 * DAY);
  r.git("checkout", "-q", "main");
  r.merge("f", "Merge f", NOW - DAY);
  r.git("rm", "-q", "src/gone.ts");
  r.commit("remove", {}, NOW - DAY + 1000);
  const db = openStore(":memory:");
  ingestGit(db, r.root, { ...DEFAULTS });
  db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached, tokens_write) values ('s', 'm', ?, 'claude-opus-5-5', 1000, 1000, 8000, 0)").run(NOW - DAY);
  db.prepare("insert into prompts (session, at, text) values ('s', ?, 'go')").run(NOW - DAY);
  for (const t of ["compact", "denied", "interrupt"]) db.prepare("insert into marks (session, at, type) values ('s', ?, ?)").run(NOW - DAY, t);
  db.prepare("insert into runs (id, kind, name, session, started_at, outcome) values ('x', 'tool', 'Edit', 's', ?, 'error'), ('y', 'tool', 'Read', 's', ?, 'ok')").run(NOW - DAY, NOW - DAY);
  db.prepare("insert into test_reports (path, hash, at, kind) values ('lcov.info', 'aaaaaaaaaaaaaaaa', ?, 'coverage')").run(NOW);
  db.prepare("insert into coverage_files (report, file, lines_total, lines_hit, at) values ('lcov.info@aaaaaaaaaaaa', 'src/cart.ts', 4, 3, ?), ('lcov.info@aaaaaaaaaaaa', 'src/empty.ts', 0, 0, ?), ('lcov.info@aaaaaaaaaaaa', 'src/blank.ts', 2, 2, ?)").run(NOW, NOW, NOW);
  const q = quality(db, r.root, "30d", NOW, { tasks: 4, corrected: 1 });
  assert.equal(q.commits, 6);
  assert.equal(q.ai.commits, 2);
  assert.equal(q.ai.share, 2 / 6);
  assert.ok(q.rework.ai.rate! > 0);
  assert.equal(q.efficiency.tokensPerCommit, 1000);
  assert.equal(q.efficiency.cacheHit, 8000 / 9000);
  assert.deepEqual([q.process.compactions, q.process.denials, q.process.interrupts, q.process.sessions], [1, 1, 1, 1]);
  assert.equal(q.process.correctionRate, 0.25);
  assert.equal(q.process.toolErrorRate, 0.5);
  assert.equal(q.tests.ai.test, 2);
  assert.equal(q.hotspots[0]!.path, "src/cart.ts");
  assert.equal(q.hotspots[0]!.lines, 4);
  assert.equal(q.hotspots.find((h) => h.path === "src/gone.ts")!.lines, 0);
  assert.equal(q.hotspots.find((h) => h.path === "src/blank.ts")!.lines, 0);
  assert.equal(q.changedCoverage.measured, 2);
  assert.equal(q.changedCoverage.lines, 5 / 6);
  assert.deepEqual(q.changedCoverage.lowest.map((l) => l.path), ["src/cart.ts", "src/blank.ts"]);
  assert.equal(q.range, "30d");
  const empty = quality(openStore(":memory:"), tmp(), "today", NOW);
  assert.equal(empty.range, "7d");
  assert.deepEqual([empty.ai.share, empty.ai.lineShare, empty.efficiency.tokensPerCommit, empty.efficiency.tokensPerLine, empty.efficiency.cacheHit, empty.process.correctionRate, empty.process.toolErrorRate, empty.tests.all.ratio, empty.changedCoverage.lines], [null, null, null, null, null, null, null, null, null]);
  assert.equal(empty.process.corrections, null);
});

// @req QUAL-3
test("grades, bands and the worst metric decide each stage", () => {
  assert.deepEqual([grade(0.9, 0.8, 0.6, true), grade(0.7, 0.8, 0.6, true), grade(0.1, 0.8, 0.6, true), grade(null, 1, 1, true), grade(NaN, 1, 1, true)], ["good", "warn", "bad", "unknown", "unknown"]);
  assert.deepEqual([grade(0.05, 0.1, 0.2, false), grade(0.15, 0.1, 0.2, false), grade(0.5, 0.1, 0.2, false)], ["good", "warn", "bad"]);
  assert.deepEqual(["elite", "high", "medium", "low", null].map((b) => bandStatus(b as never)), ["good", "good", "warn", "bad", "unknown"]);
  const m = (status: string) => ({ id: "", label: "", value: 1, unit: "pct" as const, target: "", status: status as never });
  assert.equal(worst([m("good"), m("bad"), m("warn")]), "bad");
  assert.equal(worst([m("unknown"), m("good")]), "good");
  assert.equal(worst([m("unknown")]), "unknown");
  // A metric shown for context only does not grade its stage (FLOW-8).
  assert.equal(worst([{ ...m("bad"), graded: false }, m("good")]), "good");
  assert.equal(worst([{ ...m("bad"), graded: false }]), "unknown");
});

const inputs = (over: Partial<HealthInputs> = {}): HealthInputs => ({
  dora: { frequency: { perWeek: 10, band: "elite" }, leadTime: { p50: HOUR, band: "elite" }, failureRate: { rate: 0.2, band: "low" }, restore: { p50: HOUR, band: "high" }, deploys: 10, ci: { passRate: 0.95, runs: 20 } },
  tasks: { totals: { tasks: 10, corrected: 1, cacheHit: 0.8 } },
  quality: { rework: { ai: { rate: 0.05 } }, process: { toolErrorRate: 0.02 }, efficiency: { contextPerReply: 120_000 }, changedCoverage: { lines: 0.7 } },
  tests: { node: { tests: 10, passed: 9, failed: 1, flaky: 0, coverage: { lines: 0.85 } } },
  pipeline: { runs: 0, stopped: 0, failRate: null },
  ghOn: true,
  ...over,
});

// @req QUAL-3
test("the health scorecard grades every stage, scores the measured ones and explains missing data", () => {
  const db = openStore(":memory:");
  db.prepare("insert into commits (sha, at, authored_at, landed, is_merge) values ('a', ?, ?, 1, 1), ('b', ?, ?, 1, 0)").run(NOW - DAY, NOW - DAY, NOW - DAY, NOW - DAY);
  const h = health(db, "30d", NOW, inputs());
  const by = Object.fromEntries(h.stages.map((s) => [s.key, s]));
  assert.equal(by.plan!.status, "good");
  assert.equal(by.review!.status, "good", "the PR's batch took the direct commit landing with it: one landing, reviewed");
  assert.equal(by.test!.status, "bad", "a failing test makes the stage bad");
  assert.equal(by.operate!.status, "bad");
  assert.equal(by.build!.hint, null);
  assert.equal(h.measured, 8);
  assert.ok(h.score! > 0 && h.score! < 100);
  const none = health(openStore(":memory:"), "today", NOW, inputs({
    dora: { frequency: { perWeek: 0, band: null }, leadTime: { p50: null, band: null }, failureRate: { rate: null, band: null }, restore: { p50: null, band: null }, deploys: 0, ci: { passRate: null, runs: 0 } },
    tasks: { totals: { tasks: 0, corrected: 0, cacheHit: null } },
    quality: { rework: { ai: { rate: null } }, process: { toolErrorRate: null }, efficiency: { contextPerReply: null }, changedCoverage: { lines: null } },
    tests: { node: { tests: 5, passed: 0, failed: 0, flaky: 0, coverage: null } },
    ghOn: false,
  }));
  assert.equal(none.score, null);
  assert.equal(none.measured, 0);
  assert.ok(none.stages.every((s) => s.status === "unknown"));
  assert.ok(none.stages.find((s) => s.key === "build")!.hint!.includes('"gh": true'));
  assert.ok(none.stages.find((s) => s.key === "test")!.hint!.includes("coverage"));
  const noRuns = health(openStore(":memory:"), "7d", NOW, inputs({ dora: { ...inputs().dora, ci: { passRate: null, runs: 0 } } }));
  assert.ok(noRuns.stages.find((s) => s.key === "build")!.hint!.includes("No CI runs"));
});

// @req FLOW-8
test("changes landed by squash-merged PRs or approved by a review agent count as reviewed", () => {
  const db = openStore(":memory:");
  const c = db.prepare("insert into commits (sha, at, authored_at, landed, is_merge, subject) values (?, ?, ?, ?, 0, ?)");
  // A squash-merged PR, then two cherry-picked batches of two commits each, and one commit off main.
  c.run("p", NOW - 5 * DAY, NOW - 5 * DAY, 1, "feat: sign-in (#12)");
  c.run("a1", NOW - 3 * DAY, NOW - 3 * DAY, 1, "fix: one");
  c.run("a2", NOW - 3 * DAY + 60_000, NOW - 3 * DAY, 1, "fix: two");
  c.run("b1", NOW - 2 * DAY, NOW - 2 * DAY, 1, null);
  c.run("b2", NOW - 2 * DAY + BATCH_GAP_MS, NOW - 2 * DAY, 1, "docs");
  c.run("x", NOW - 2 * DAY, NOW - 2 * DAY, 0, "on a branch (#3)");
  const a = db.prepare("insert into agents (agent_id, agent_type, first_at, verdict) values (?, ?, ?, ?)");
  a.run("r1", "dfh-review", NOW - 3 * DAY, "approve");
  a.run("r2", "dfh-review", NOW - 2 * DAY, "changes-required");
  a.run("r3", "code-reviewer", null, "approve");
  a.run("r4", "dfh-review", NOW - 40 * DAY, "approve");
  const l = landings(db, NOW - 30 * DAY);
  assert.deepEqual([l.commits, l.viaPr, l.batches, l.approvals, l.prShare, l.reviewedShare], [5, 1, 3, 1, 0.2, 1 / 3]);
  a.run("r5", "dfh-review", NOW - DAY, "approve");
  a.run("r6", "dfh-review", NOW - DAY, "LGTM");
  a.run("r7", "dfh-review", NOW - DAY, "approve");
  assert.equal(landings(db, NOW - 30 * DAY).reviewedShare, 1, "capped at every landing");
  const review = health(db, "30d", NOW, inputs()).stages.find((s) => s.key === "review")!;
  // The PR and the batch r1 approved are reviewed; the approvals after the last landing review nothing, though they fill the capped agent share.
  assert.equal(landings(db, NOW - 30 * DAY).landedReviewedShare, 2 / 3);
  assert.deepEqual(review.metrics.map((m) => [m.label, m.status]), [["Landings reviewed by either route", "warn"], ["Changes landed by merge or PR", "bad"], ["Landings approved by a review agent", "good"]]);
  assert.equal(review.status, "warn", "graded on landings reviewed by either route only");
  const noReviews = openStore(":memory:");
  noReviews.prepare("insert into commits (sha, at, authored_at, landed, is_merge, subject) values ('z', ?, ?, 1, 0, 'chore')").run(NOW - DAY, NOW - DAY);
  assert.equal(landings(noReviews, NOW - 30 * DAY).reviewedShare, null, "no agent reviews: no second metric");
  assert.equal(health(noReviews, "30d", NOW, inputs()).stages.find((s) => s.key === "review")!.metrics.length, 2);
});

// @req DATA-12
test("generated files are left out of rework, hotspots and changed coverage", () => {
  assert.deepEqual(
    ["package-lock.json", "packages/data/src/database.types.ts", "web/a.min.js", "src/__snapshots__/a.snap", "src/generated/x.ts", "x_pb2.py", "api.gen.go", "src/app.ts", "src/builder.ts"].map((p) => GENERATED.test(p)),
    [true, true, true, true, true, true, true, false, false],
  );
  assert.deepEqual(
    [["*.pb.ts", "a/b/x.pb.ts"], ["api/gen/**", "api/gen/a/b.ts"], ["api/gen/**", "x/api/gen/a.ts"], ["/schema.ts", "schema.ts"], ["/schema.ts", "a/schema.ts"], ["vendor/", "lib/vendor/a.js"], ["docs/?.md", "docs/a.md"]].map(([g, p]) => globRegex(g!).test(p!)),
    [true, true, false, true, false, true, true],
  );
  const root = tmp();
  writeFileSync(join(root, ".gitattributes"), "# generated\n\napi/gen/** linguist-generated\n*.svg binary\nschema.graphql linguist-generated=true\nkeep.ts linguist-generated=false\n");
  const gen = generatedTest(root);
  assert.deepEqual(["api/gen/client.ts", "a/schema.graphql", "keep.ts", "logo.svg", "yarn.lock"].map(gen), [true, true, false, false, true]);
  assert.equal(generatedTest(tmp())("src/app.ts"), false, "no .gitattributes");
  const db = openStore(":memory:");
  const c = db.prepare("insert into commits (sha, at, authored_at, ai, added, deleted, files, landed, is_merge) values (?, ?, ?, 1, 10, 0, 1, 1, 0)");
  const f = db.prepare("insert into commit_files (sha, path, added, deleted) values (?, ?, ?, ?)");
  for (const [i, sha] of ["c1", "c2", "c3"].entries()) {
    c.run(sha, NOW - (5 - i) * DAY, NOW - (5 - i) * DAY);
    f.run(sha, "api/gen/client.ts", 100, 100);
    f.run(sha, "src/app.ts", 5, i ? 5 : 0);
  }
  const q = quality(db, root, "30d", NOW);
  assert.deepEqual(q.hotspots.map((h) => h.path), ["src/app.ts"]);
  assert.equal(q.rework.ai.added, 15, "only the hand-written file's lines count");
});
