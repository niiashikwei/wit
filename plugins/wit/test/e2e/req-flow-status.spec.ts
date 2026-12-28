/**
 * Where things stand (FLOW-4) end to end, in headless Chrome: Overview, the first tab (the old Status
 * tab's links land there), shows what waits on the person (the newest unanswered ask per session and a
 * session whose API calls fail), oldest first; work running on its own with its expected finish (the
 * median of earlier completed runs of the same kind, overdue past their 90th percentile, no estimate
 * with fewer than two runs); a monitor with its newest event; a foreground agent still writing; CI still
 * running on GitHub (a stand-in `gh` on the PATH); the sessions active in the last day with their state,
 * branch, worktree and last prompt; and what finished in the last six hours. While Overview is open it
 * reads wit_status again every ten seconds (the page's clock is moved on, no sleep); on another view it
 * does not. The same answer comes from the local HTTP API. Expected text comes from that answer.
 *
 * Run: npm run build && npx playwright test req-flow-status
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fmtAgo, fmtClock, fmtMs, fmtUntil } from "../../web/src/format.js";
import { answersFor, openPage, ready, uiTest, watch, type Page } from "./fixtures.ts";
import { HOUR, MIN, NOW, projectDir, Session, writeSession } from "./req-flow-seed.ts";

const SEC = 1000;
const iso = (t: number) => new Date(t).toISOString();

function seed(root: string, tmp: string) {
  const dir = projectDir(root, tmp);
  // s4, in a worktree: unit tests in the background (two earlier runs took 3 and 5 min), now asking a question.
  const s4 = new Session("s4", `${root}/.claude/worktrees/docs-wt`, "docs");
  s4.prompt(NOW - 3 * HOUR - MIN, "publish the docs");
  s4.background(NOW - 3 * HOUR, "t1", "npm test", "Run unit tests", { at: NOW - 3 * HOUR + 3 * MIN, status: "completed" });
  s4.background(NOW - 2 * HOUR, "t2", "npm test", "Run unit tests", { at: NOW - 2 * HOUR + 5 * MIN, status: "completed" });
  s4.background(NOW - 2 * MIN - 30 * SEC, "t3", "npm test", "Run unit tests", null);
  s4.call(NOW - MIN - 30 * SEC, "q4", "AskUserQuestion", { questions: [{ question: "Publish to the docs site?" }] });
  writeSession(dir, s4);
  // s5: a build (earlier runs 2 and 4 min) running ten minutes, a deploy script never run before, a monitor, a plan waiting, a foreground agent.
  const s5 = new Session("s5", root, "main");
  s5.prompt(NOW - 4 * HOUR - MIN, "plan the migration");
  s5.background(NOW - 4 * HOUR, "m1", "npm run build", "Build the app", { at: NOW - 4 * HOUR + 2 * MIN, status: "completed" });
  s5.background(NOW - 3 * HOUR - 30 * MIN, "m2", "npm run build", "Build the app", { at: NOW - 3 * HOUR - 26 * MIN, status: "completed" });
  s5.background(NOW - 10 * MIN - 30 * SEC, "m3", "npm run build", "Build the app", null);
  s5.background(NOW - 50 * MIN - 30 * SEC, "m4", "bash scripts/deploy.sh staging", "Deploy to staging", null);
  s5.call(NOW - 40 * MIN - 30 * SEC, "p5", "ExitPlanMode", { plan: "Migrate in three steps." });
  s5.call(NOW - 5 * MIN - 30 * SEC, "mon1", "Monitor", { description: "Watch the deploy log", command: "tail -f deploy.log" });
  s5.result(NOW - 5 * MIN - 29 * SEC, "mon1", "Monitor started (task mon-1)");
  s5.lines.push(JSON.stringify({ sessionId: "s5", cwd: root, gitBranch: "main", timestamp: iso(NOW - 2 * MIN - 30 * SEC), uuid: "s5-ev", type: "user", message: { role: "user", content: "<task-notification>\n<task-id>mon-1</task-id>\n<status>running</status>\n<event>deploy step 3 of 5 passed</event>\n</task-notification>" } }));
  s5.call(NOW - 4 * MIN - 30 * SEC, "ag1", "Task", { subagent_type: "Explore", description: "map the parser", prompt: "Map the parser." });
  writeSession(dir, s5);
  const sub = join(dir, "s5", "subagents");
  mkdirSync(sub, { recursive: true });
  const agentLine = (t: number) => JSON.stringify({ sessionId: "s5", isSidechain: true, agentId: "ex1", cwd: root, timestamp: iso(t), uuid: `ex1-${t}`, type: "assistant", message: { id: `m-ex1-${t}`, model: "claude-haiku-4-5", role: "assistant", usage: { input_tokens: 100, output_tokens: 20 }, content: [{ type: "text", text: "Reading." }] } });
  writeFileSync(join(sub, "agent-ex1.jsonl"), [agentLine(NOW - 4 * MIN - 20 * SEC), agentLine(NOW - MIN - 30 * SEC)].join("\n") + "\n");
  writeFileSync(join(sub, "agent-ex1.meta.json"), JSON.stringify({ agentType: "Explore", description: "map the parser", finished: false, toolUseId: "ag1" }));
  // s6: its last reply half an hour ago, then its API calls failed.
  const s6 = new Session("s6", root, "fix/login");
  s6.prompt(NOW - 31 * MIN - 30 * SEC, "fix the login");
  s6.call(NOW - 30 * MIN - 30 * SEC, "r6", "Read", { file_path: "login.ts" });
  s6.lines.push(JSON.stringify({ sessionId: "s6", cwd: root, gitBranch: "fix/login", timestamp: iso(NOW - 29 * MIN - 30 * SEC), uuid: "s6-err", type: "system", subtype: "api_error" }));
  writeSession(dir, s6);
  // GitHub, through a stand-in gh: two finished "ci" runs (8 and 10 min) and one in progress for 3 min.
  writeFileSync(join(root, ".claude", "wit.json"), JSON.stringify({ gh: true }));
  const run = (id: number, from: number, to: number, status: string, conclusion: string) => ({ databaseId: id, workflowName: "ci", createdAt: iso(from), updatedAt: iso(to), status, conclusion, headSha: null, headBranch: "main", event: "push", attempt: 1 });
  const runs = [run(71, NOW - 5 * HOUR, NOW - 5 * HOUR + 8 * MIN, "completed", "success"), run(72, NOW - 4 * HOUR, NOW - 4 * HOUR + 10 * MIN, "completed", "success"), run(73, NOW - 3 * MIN - 30 * SEC, NOW - MIN, "in_progress", "")];
  const bin = join(tmp, "status-bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "gh"), `#!${process.execPath}\nconst a = process.argv.slice(2);\nprocess.stdout.write(a[0] === "run" && a[1] === "list" ? ${JSON.stringify(JSON.stringify(runs))} : "[]");\n`);
  chmodSync(join(bin, "gh"), 0o755);
  // The server's environment is copied from the worker's after this hook: the stand-in comes first on its PATH.
  process.env.PATH = `${bin}:${process.env.PATH}`;
}

// The page's clock runs on from NOW, so the ten-second refresh can be moved forward without a sleep.
const test = uiTest("wit-flow-status", { extra: seed }, "running");

type Status = {
  now: number;
  waiting: { session: string; kind: string; text: string | null; blocked: boolean; since: number }[];
  inFlight: { kind: string; session: string; label: string | null; startedAt: number; p50: number | null; p90: number | null; eta: number | null; overdue: boolean; samples: number; detail: string | null }[];
  sessions: { session: string; branch: string | null; worktree: string | null; prompt: string | null; state: string; running: number; lastAt: number }[];
  recent: { kind: string; label: string | null; at: number; durationMs: number | null; status: string }[];
  updates: { event: string; label: string | null; at: number }[];
};
const text = (page: Page, sel: string) => page.$eval(sel, (e) => (e as HTMLElement).innerText.replace(/\s+/g, " ").trim());
/** A section of the status details (by heading): its list items or table rows, as text. */
const items = (page: Page, heading: string) =>
  page.$$eval("#rightnow section", (ss, h) => {
    const s = ss.find((x) => x.querySelector("h2")?.textContent === h)!;
    const rows = [...s.querySelectorAll("tbody tr, li")];
    return rows.map((r) => (r as HTMLElement).innerText.replace(/\s+/g, " ").trim());
  }, heading);

// @req FLOW-4
test("Overview, the first tab, shows what waits on you oldest first, what runs with when it should finish, monitors, agents, CI, the sessions and what finished", async ({ S, request }) => {
  const st = answersFor(S, [["wit_status", {}]])[0] as Status;
  const now = st.now;
  // What waits: the plan (40 min), the failing session (29 min), the question (1 min): oldest first.
  assert.deepEqual(st.waiting.map((w) => [w.session, w.kind]), [["s5", "plan"], ["s6", "api"], ["s4", "question"]]);
  // What runs: the overdue build first, then by expected finish; no estimate under two earlier runs.
  const by = Object.fromEntries(st.inFlight.map((f) => [f.label, f]));
  assert.deepEqual([by["Build the app"]!.overdue, by["Build the app"]!.p50, by["Build the app"]!.p90], [true, 2 * MIN, 4 * MIN]);
  assert.deepEqual([by["Run unit tests"]!.overdue, by["Run unit tests"]!.eta, by["Run unit tests"]!.samples], [false, by["Run unit tests"]!.startedAt + 3 * MIN, 2]);
  assert.deepEqual([by["ci"]!.kind, by["ci"]!.eta, by["ci"]!.detail], ["ci", by["ci"]!.startedAt + 8 * MIN, "main"]);
  assert.deepEqual([by["Deploy to staging"]!.eta, by["Watch the deploy log"]!.detail, by["map the parser"]!.kind], [null, "deploy step 3 of 5 passed", "agent"]);
  assert.equal(st.inFlight[0]!.label, "Build the app");

  // Overview is the first tab, and the old Status tab's links land on it.
  const { page, errors } = await openPage(S, "#overview?details=1");
  assert.equal(await page.$eval('[role="tab"]', (t) => t.id), "tab-overview");
  await page.evaluate(() => { location.hash = "#cost"; });
  await ready(page, "cost");
  await page.evaluate(() => { location.hash = "#status?details=1"; });
  await ready(page, "overview");
  assert.equal(await page.$eval('[role="tab"][aria-selected="true"]', (t) => t.id), "tab-overview");
  // Status is Overview's Right now (OVER-1), collapsed: opened, it shows what the Status tab did.
  await page.waitForSelector("#rightnow > summary");
  await page.click("#rightnow > summary");
  await page.waitForSelector("#rightnow .kpis");
  const tiles = await page.$$eval("#rightnow .kpi", (ks) => ks.map((k) => (k as HTMLElement).innerText.replace(/\s+/g, " ").trim()));
  assert.deepEqual(tiles, [
    `Waiting on you 3 oldest ${fmtAgo(NOW - 40 * MIN - 30 * SEC, now)}`,
    `Running now ${st.inFlight.length} 1 running past the usual time`,
    `Sessions working ${st.sessions.filter((s) => s.state === "working").length} ${st.sessions.length} active in the last day`,
    `Finished lately ${st.recent.length} 0 failed or stopped, last six hours`,
  ]);
  // Waiting on you: kind, session, how long, and that the session is stopped.
  const waits = await items(page, "Waiting on you");
  assert.deepEqual(waits, [
    `! Plan to approve s5 ${fmtAgo(NOW - 40 * MIN - 30 * SEC, now)} · the session is stopped until you answer A plan to approve`,
    `! Sign-in s6 ${fmtAgo(NOW - 29 * MIN - 30 * SEC, now)} · the session is stopped until you answer API calls are failing: the sign-in may have expired`,
    `! Question s4 ${fmtAgo(NOW - MIN - 30 * SEC, now)} · the session is stopped until you answer Publish to the docs site?`,
  ]);
  // Running now: each with its kind, session and expected finish.
  const running = await items(page, "Running now");
  const row = (label: string) => running.find((r) => r.startsWith(label))!;
  assert.match(row("Build the app"), new RegExp(`^Build the app Command s5 ${fmtAgo(by["Build the app"]!.startedAt, now)} .*overdue: usually done by ${fmtClock(by["Build the app"]!.startedAt + 4 * MIN)}.*from 2 earlier runs$`));
  // Right now draws when it is opened, on the page's running clock, so the time left is at most the answer's.
  const left = /\(in (\d+) s\)/.exec(row("Run unit tests"))?.[1];
  assert.ok(left !== undefined && Number(left) <= Number(/\d+/.exec(fmtUntil(by["Run unit tests"]!.eta, now))![0]), row("Run unit tests"));
  assert.match(row("Run unit tests"), new RegExp(`^Run unit tests Command s4 .*about ${fmtClock(by["Run unit tests"]!.eta)} \\(in \\d+ s\\).*from 2 earlier runs$`));
  assert.match(row("ci"), new RegExp(`^ci main CI GitHub .*about ${fmtClock(by["ci"]!.eta)}`));
  assert.match(row("Deploy to staging"), /^Deploy to staging Command s5 .*no history yet$/);
  assert.match(row("Watch the deploy log"), /^Watch the deploy log deploy step 3 of 5 passed Monitor s5 /);
  assert.match(row("map the parser"), /^map the parser Explore Agent s5 /);
  // Sessions: state, branch, worktree, last prompt; those waiting on you first.
  const sessions = await items(page, "Sessions");
  assert.deepEqual(sessions.map((r) => r.split(" ")[0]), st.sessions.map((x) => x.session));
  assert.deepEqual(st.sessions.slice(0, 3).map((x) => x.state), ["waiting", "waiting", "waiting"]);
  assert.match(sessions.find((r) => r.startsWith("s4"))!, /^s4 worktree docs-wt .*Waiting on you docs publish the docs/);
  assert.match(sessions.find((r) => r.startsWith("s1"))!, /^s1 .*Idle main fix the failing test/);
  // What finished in the last six hours, newest first: the background runs and the deploys.
  const finished = await items(page, "Finished lately");
  assert.deepEqual(finished, st.recent.map((r) => `✓ ${r.status} ${r.kind === "deploy" ? "Deploy" : "Command"} ${r.label} ${r.durationMs != null ? `${fmtMs(r.durationMs)} · ` : ""}${fmtAgo(r.at, now)}`));
  assert.ok(finished.some((f) => f.startsWith("✓ completed Command Run unit tests 5 min")));
  // The monitor's newest event.
  assert.deepEqual(await items(page, "Latest updates"), [`deploy step 3 of 5 passed Watch the deploy log · ${fmtAgo(NOW - 2 * MIN - 30 * SEC, now)}`]);

  // The same answer over the local HTTP API, read-only.
  const r = await request.get(`${S.base}api/wit_status`);
  assert.ok(r.ok());
  assert.deepEqual(await r.json(), st);
  assert.deepEqual(errors, []);
});

// @req FLOW-4
test("while Overview is open it reads the status again every ten seconds; on another view it stops", async ({ S }) => {
  const page = await S.browser.newPage();
  const w = watch(page);
  await page.goto(`${S.base}#overview`, { waitUntil: "domcontentloaded" });
  await ready(page, "overview");
  const reads = () => w.requests.filter((u) => u.includes("/api/wit_status")).length;
  const before = reads();
  await page.clock.fastForward(10_500);
  await expectMore(reads, before);
  const after = reads();
  await page.clock.fastForward(10_500);
  await expectMore(reads, after);
  // On Code › Delivery, the same ten seconds bring no status read (every answer is still read again in the background once it is 25 s old).
  await page.evaluate(() => { location.hash = "#code?pic=delivery"; });
  await ready(page, "code");
  const onFlow = reads();
  await page.clock.fastForward(10_500);
  // A read of our own as a barrier: any status read the timers started went out before it came back.
  await page.evaluate(() => fetch("/api/wit_definitions").then((r) => r.ok));
  assert.equal(reads(), onFlow, "no status reads on another view");
  assert.deepEqual(w.errors, []);
});

/** Waits (by polling the page's own requests, not a sleep) for a count to grow past `n`. */
async function expectMore(count: () => number, n: number) {
  const end = Date.now() + 10_000;
  while (count() <= n && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
  assert.ok(count() > n, `expected another status read after ${n}`);
}
