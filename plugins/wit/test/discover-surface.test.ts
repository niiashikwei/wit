// Discover, Scan, trials and benchmarks through the API, MCP and the CLI (DISC-1, DISC-5, DISC-6, TRIAL-1, BENCH-5, BENCH-6, SNAP-1). No real network, no real agent.
import { REF_PATTERN } from "../src/analyze/history/refs.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { project, TOOLS } from "../src/surfaces/api.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { main } from "../src/surfaces/cli.ts";
import { benchRun, benchView, discoverView, scanView, setBenchRunner, setScanWiring } from "../src/surfaces/discover.ts";
import { benchText, discoverText } from "../src/surfaces/commands.ts";
import { readScan } from "../src/collect/scan/catalog.ts";
import { readTrials } from "../src/improve/discover/trials.ts";
import { readSpend, setBudget } from "../src/core/budget.ts";
import { slug } from "../src/core/paths.ts";
import type { ProcessRunner } from "../src/improve/bench/sandbox.ts";
import { fakeNet } from "./scan-helpers.ts";
import { byProduct } from "../src/analyze/products.ts";
import { compareProducts } from "../src/improve/compare.ts";

const DAY = 86_400_000;
const NOW = Date.now();
const ENV = ["WIT_HOME", "WIT_DB", "CLAUDE_CONFIG_DIR", "CLAUDE_PROJECT_DIR"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-discover-surface-")));
const home = join(tmp, "claude");
before(() => {
  process.env.WIT_HOME = join(tmp, "data");
  process.env.WIT_DB = ":memory:";
  process.env.CLAUDE_CONFIG_DIR = home;
  delete process.env.CLAUDE_PROJECT_DIR;
});
after(() => {
  setScanWiring();
  setBenchRunner();
  for (const k of ENV) if (saved[k] === undefined) delete process.env[k];
  else process.env[k] = saved[k];
  rmSync(tmp, { recursive: true, force: true });
});

/** A TypeScript project on GitHub with an unused agent, much reading, AI commits, an MCP server first used 10 days ago, and two products. */
function seeded(name: string) {
  const root = join(tmp, name);
  mkdirSync(join(root, ".claude", "agents"), { recursive: true });
  writeFileSync(join(root, ".claude", "agents", "idle.md"), "---\nname: idle\ndescription: never used\n---\n");
  writeFileSync(join(root, "tsconfig.json"), "{}");
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["remote", "add", "origin", "https://github.com/me/app.git"], { cwd: root });
  const p = project(root, { db: ":memory:", projectsDir: join(tmp, "none") });
  const use = p.db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached, product) values (?, ?, ?, 'claude-sonnet-4-5', ?, 100, 0, ?)");
  const ask = p.db.prepare("insert into prompts (session, at, text, product) values (?, ?, 'x', ?)");
  const run = p.db.prepare("insert into runs (id, kind, name, session, started_at, outcome, product) values (?, 'tool', ?, ?, ?, 'ok', ?)");
  for (let i = 0; i < 28; i++) {
    const at = NOW - (i + 1) * DAY;
    for (const product of ["claude-code", "codex"]) {
      const s = `${product}-${i}`;
      use.run(s, `${s}m`, at, product === "codex" ? 500 : i < 10 ? 2000 : 8000, product);
      ask.run(s, at, product);
    }
    for (let k = 0; k < 3; k++) run.run(`r${i}-${k}`, "Read", `claude-code-${i}`, at, "claude-code");
    if (i < 10) run.run(`m${i}`, "mcp__lint__check", `claude-code-${i}`, at, "claude-code");
    p.db.prepare("insert into commits (sha, at, authored_at, ai) values (?, ?, ?, 1)").run(`c${i}`, at, at);
  }
  return p;
}

const tool = (name: string) => TOOLS.find((t) => t.name === name)!;

// @req DISC-6 BENCH-5 SNAP-1
test("over MCP: Discover and the benchmark plan are reads; Scan, trials, runs and exports never run, and nothing writes a file", async () => {
  const listed = (handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call: () => null }) as any).result.tools;
  const list = listed.map((t: any) => t.name);
  for (const n of ["wit_discover", "wit_bench"]) assert.ok(list.includes(n), n);
  for (const n of ["wit_scan", "wit_trial_start", "wit_trial_end", "wit_bench_run"]) assert.ok(!list.includes(n), n);
  for (const n of ["wit_scan", "wit_trial_start", "wit_trial_end", "wit_bench_run"]) assert.equal(tool(n).write, true, n);
  assert.equal(tool("wit_bench").write, undefined, "the plan and rounds are a read");
  assert.ok(listed.find((t: any) => t.name === "wit_bench").annotations.readOnlyHint);
  // No MCP tool exports, and none takes a file to write: a snapshot goes to a path only from the CLI's --out.
  assert.ok(!list.some((n: string) => /export|snapshot/.test(n)), list.join());
  // `to` is allowed only as a commit: its schema carries the ref grammar (History's from/to name commits, never a path).
  for (const t of listed)
    for (const [k, v] of Object.entries<{ pattern?: string }>(t.inputSchema.properties ?? {})) assert.ok(!/^(out|file|output|dest)$/.test(k) && (k !== "to" || v.pattern === REF_PATTERN), `${t.name} takes ${k}`);
  assert.ok(listed.some((t: any) => t.inputSchema.properties?.to), "a tool takes to, as a commit");
  for (const n of ["wit_evolution_page", "wit_evolution_frames", "wit_evolution_authors", "wit_mute", "wit_unmute"]) assert.ok(!list.includes(n), `${n} is never over MCP`);
  for (const n of ["wit_mute", "wit_unmute"]) assert.deepEqual([tool(n).write, tool(n).mcp], [true, false], n);
  // Asked over MCP, the changes are refused, and the reads start no process and ask no network.
  const net = fakeNet({});
  setScanWiring({ fetch: net.fetch });
  const started: string[] = [];
  setBenchRunner({ run: async (cmd) => (started.push(cmd), { code: 0, stdout: "", stderr: "", ms: 1, timedOut: false }) });
  const p = seeded("mcp-reads");
  const call = (name: string, args: Record<string, unknown>) => TOOLS.find((t) => t.name === name)!.run(p, args, NOW);
  for (const n of ["wit_scan", "wit_trial_start", "wit_bench_run"]) {
    const r = handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: n, arguments: { yes: true, listing: "product:codex" } } }, { call }) as any;
    assert.match(JSON.stringify(r), /not offered over MCP/, n);
  }
  handle({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "wit_discover", arguments: {} } }, { call });
  handle({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "wit_bench", arguments: {} } }, { call });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([net.asked.length, started, readTrials().filter((t) => t.root === p.root).length], [0, [], 0]);
  setScanWiring();
  setBenchRunner();
});

// @req DISC-1 DISC-4
test("Discover reads this machine and the cache: needs from the project's data, a Recommendation per kind it can tell", () => {
  const p = seeded("app");
  assert.equal(discoverView(p, {}, NOW).recommendations.length > 0, true, "no plugins file");
  mkdirSync(join(home, "plugins"), { recursive: true });
  writeFileSync(join(home, "plugins", "installed_plugins.json"), JSON.stringify({ plugins: {} }));
  assert.equal(discoverView(p, {}, NOW).recommendations.length > 0, true, "no plugins installed");
  writeFileSync(join(home, "plugins", "installed_plugins.json"), JSON.stringify({ version: 2 }));
  assert.equal(discoverView(p, {}, NOW).recommendations.length > 0, true);
  writeFileSync(join(home, "plugins", "installed_plugins.json"), JSON.stringify({ plugins: { "lint-helper@market": [] } }));
  const r = tool("wit_discover").run(p, {}, NOW) as ReturnType<typeof discoverView>;
  assert.deepEqual(r.needs.map((n) => n.id), ["language-server:typescript", "code-review", "code-host:github"]);
  assert.deepEqual([r.catalog.fetchedAt, r.catalog.stale, r.catalog.listings > 5, r.days], [null, true, true, 30]);
  const kinds = r.recommendations.map((x) => x.id);
  assert.ok(kinds.includes("remove:unused-agents"), kinds.join());
  assert.ok(r.recommendations.find((x) => x.id === "remove:unused-agents")!.tools!.every((t) => t.kind === "agent"), "it names the agents it takes out");
  assert.ok(kinds.includes("switch:codex"), kinds.join());
  assert.ok(kinds.some((k) => /^(keep|reconsider):mcp:lint$/.test(k)), kinds.join());
  const sw = r.recommendations.find((x) => x.id === "switch:codex")!;
  assert.ok(sw.value.monthly! > 0 && sw.evidence.grade === "A");
  assert.match(discoverText(r), /^Catalog: \d+ listings; last scan never \(stale[^]*Needs:[^]*Recommendations:\n  1\. /);
  writeFileSync(join(p.root, "CLAUDE.md"), "rule ".repeat(9000));
  writeFileSync(join(p.root, "package.json"), JSON.stringify({ dependencies: { stripe: "1" } }));
  const more = discoverView(p, {}, NOW).needs.map((n) => n.id);
  assert.ok(more.includes("service:stripe") && more.includes("context"), more.join());
});

// @req DISC-9 DISC-10 DISC-11
test("Discover's switch is worth the busiest product's prompts at the other's rate, within their spend; A only on 8 sessions a side", () => {
  const p = seeded("honest");
  const from = NOW - 30 * DAY;
  const sw = discoverView(p, {}, NOW).recommendations.find((x) => x.id === "switch:codex")!;
  const cc = byProduct(p.db, from, NOW).find((a) => a.family === "claude-code")!;
  const m = compareProducts(p.db, "claude-code", "codex", from, NOW).metrics.find((x) => x.id === "costPerPrompt")!;
  assert.equal(cc.prompts, 28, "Claude Code's prompts, not the project's 56");
  assert.equal(sw.value.monthly, Math.round(-m.delta! * cc.prompts * 100) / 100);
  assert.ok(sw.value.high! <= cc.cost!, `${sw.value.high} within Claude Code's $${cc.cost} a month`);
  assert.equal(sw.evidence.grade, "A");
  const thin = discoverView(p, { days: 5 }, NOW).recommendations.find((x) => x.id === "switch:codex")!;
  assert.equal(thin.evidence.grade, "B", "five sessions a side");
  // An unpriced product since lint arrived: its spend is unknown, so the cap is what the priced ones cost.
  p.db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached, product) values ('ai', 'aim', ?, 'mystery-model', 10, 10, 0, 'aider')").run(NOW - DAY);
  const lint = discoverView(p, {}, NOW).recommendations.find((x) => /^(keep|reconsider):mcp:lint$/.test(x.id))!;
  assert.deepEqual([lint.evidence.grade, lint.evidence.label], ["B", "Tried here · weaker evidence"], "before and after only");
  assert.ok(lint.value.monthly === null || lint.value.high! <= byProduct(p.db, NOW - 10 * DAY, NOW).reduce((n, a) => n + (a.cost ?? 0), 0) * 3, "within the spend of the 10 days since it arrived, scaled to 30");
  const unpriced = seeded("unpriced");
  unpriced.db.prepare("update usage set model = 'mystery-model'").run();
  const none = discoverView(unpriced, {}, NOW).recommendations.find((x) => x.id === "switch:codex")!;
  assert.deepEqual([none.value.monthly, /Not known yet/.test(none.value.basis)], [null, true], "nothing priced: no spend, no value");
});

// @req DISC-5 DISC-2 BUD-16
test("a scan asks the registries about Wit's own topics only, then Discover suggests what fits", async () => {
  const p = seeded("scanned");
  const net = fakeNet({
    "https://registry.modelcontextprotocol.io/v0/servers?search=review": { servers: [{ server: { name: "io.github.acme/pr-review", description: "Code review for pull requests", repository: { url: "https://github.com/acme/pr-review" }, packages: [{ registryType: "npm", identifier: "@acme/pr-review", version: "1.0.0" }] } }] },
    "https://registry.npmjs.org/": { objects: [] },
    "https://api.github.com/repos/acme/pr-review": { stargazers_count: 500, archived: false, pushed_at: new Date(NOW).toISOString(), license: { spdx_id: "MIT" } },
  });
  setScanWiring({ fetch: net.fetch });
  const r = (await tool("wit_scan").run(p, {}, NOW)) as ReturnType<typeof discoverView>;
  const asked = net.asked.map((a) => decodeURIComponent(a.url));
  assert.ok(asked.every((u) => !u.includes("app") && !u.includes("scanned") && !u.includes(tmp)), "nothing from the project");
  assert.ok(asked.some((u) => u.includes("search=review")));
  assert.equal(asked.filter((u) => u.startsWith("https://api.github.com")).length, 1);
  const pr = r.recommendations.find((x) => x.id === "try:mcp:io.github.acme/pr-review")!;
  assert.deepEqual([pr.listing!.stars, pr.evidence.grade, pr.switching.steps], [500, "C", ["claude mcp add pr-review -- npx -y @acme/pr-review@1.0.0"]]);
  assert.equal(r.catalog.stale, false);
  assert.equal(readScan()!.requests, net.asked.length);
  assert.deepEqual(readSpend().filter((s) => s.part === "scan" && s.at === NOW).map((s) => s.project), [slug(p.root)], "the scan's requests are tagged with the project scanned for (BUD-16)");
  setScanWiring();
});

// @req TRIAL-1 DISC-13
test("trials start from a catalog listing and end with a decision; Discover shows them", () => {
  const p = seeded("trialled");
  p.db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached, product) values ('z', 'zm', ?, 'm', 1, 1, 0, 'mystery')").run(NOW - DAY);
  assert.throws(() => tool("wit_trial_start").run(p, { listing: "plugin:nope" }, NOW), /Not in the catalog: plugin:nope/);
  const t = tool("wit_trial_start").run(p, { listing: "mcp:io.github.acme/pr-review" }, NOW) as { id: number };
  const view = discoverView(p, {}, NOW);
  assert.deepEqual(view.trials.map((x) => [x.id, x.status]), [[t.id, "waiting"]]);
  assert.match(discoverText(view), /Trial #\d+ io\.github\.acme\/pr-review: waiting/);
  assert.equal(view.recommendations.find((x) => x.listing?.id === "mcp:io.github.acme/pr-review")?.trial ?? t.id, t.id);
  // Each need the trialled listing fits (a pull-request reviewer fits both code review and the GitHub host) is in trial while the trial is open (DISC-13); the others are not.
  assert.deepEqual(view.needs.map((n) => [n.id, n.trial]), [["language-server:typescript", null], ["code-review", t.id], ["code-host:github", t.id]]);
  assert.equal((tool("wit_trial_end").run(p, { id: t.id, decision: "revert" }, NOW) as any).decision, "revert");
  assert.equal(readTrials().find((x) => x.id === t.id)!.endedAt, NOW);
  assert.ok(discoverView(p, {}, NOW).needs.every((n) => n.trial === null), "an ended trial leaves no need in trial");
  // Ending it saves its verdict and figures as they stood (a waiting trial has neither).
  assert.deepEqual([readTrials().find((x) => x.id === t.id)!.verdict, readTrials().find((x) => x.id === t.id)!.rows], [null, []]);
  assert.match(discoverText({ ...view, trials: [{ ...view.trials[0]!, status: "ready", verdict: { advice: "keep", label: "Helping", headline: "Helping." } }], recommendations: [], needs: [] }), /No Recommendations yet\.\nTrial #\d+ .*: ready · keep: Helping\./);
});

// @req TRIAL-1 DEF-3
test("Discover counts the trials still open, an ended one left out, as trials.open", () => {
  const p = seeded("counted");
  const open = tool("wit_trial_start").run(p, { listing: "product:aider" }, NOW) as { id: number };
  const ended = tool("wit_trial_start").run(p, { listing: "product:codex" }, NOW) as { id: number };
  tool("wit_trial_end").run(p, { id: ended.id, decision: "keep" }, NOW);
  const view = discoverView(p, {}, NOW);
  assert.deepEqual(view.trials.map((x) => [x.id, x.status]), [[open.id, "waiting"], [ended.id, "ended"]]);
  assert.equal(view.openTrials, 1);
  assert.equal(tool("wit_discover").metrics!.openTrials, "trials.open");
});

/** A fake machine for the CLI's and the page's benchmark runs. */
const fakeProc: ProcessRunner = {
  run: async (cmd, args) => ({ code: 0, stdout: cmd === "git" ? (args.includes("rev-parse") ? "abc" : "") : cmd === "claude" ? JSON.stringify({ total_cost_usd: 0.01 }) : "", stderr: "", ms: 5, timedOut: false }),
};

// @req BENCH-5 BENCH-6
test("a benchmark round starts only with yes and within the budget; its results come back by arm", async () => {
  setBenchRunner(fakeProc);
  const p = seeded("benched");
  assert.deepEqual(benchView(p, NOW).suite, null);
  assert.match(benchText(benchView(p, NOW)), /^No benchmark suite/);
  await assert.rejects(benchRun(p, { yes: true }, NOW), /No benchmark suite/);
  await assert.rejects(benchRun(p, {}, NOW), /confirm with yes/);
  mkdirSync(join(p.root, ".claude", "wit"), { recursive: true });
  writeFileSync(join(p.root, ".claude", "wit", "bench.json"), JSON.stringify({ runs: 1, maxCostPerRun: 0.5, tasks: [{ id: "t", prompt: "p", check: "true" }], arms: [{ id: "a", product: "claude-code" }, { id: "b", product: "claude-code", model: "m" }] }));
  setBudget({ amount: 0.4, period: "month" });
  assert.match(benchView(p, NOW).plan!.blocked!, /likely cost about \$0\.50/);
  await assert.rejects(benchRun(p, { yes: true }, NOW), /^Error: Not started: it would likely cost/);
  setBudget(null);
  const r = (await tool("wit_bench_run").run(p, { yes: true, keep: true }, NOW)) as any;
  assert.deepEqual([r.status, r.runs.length, r.results.map((x: any) => x.arm)], ["done", 2, ["a", "b"]]);
  const again = (await benchRun(p, { yes: true, round: r.id }, NOW)) as any;
  assert.deepEqual([again.id, again.runs.length], [r.id, 2]);
  const v = tool("wit_bench").run(p, {}, NOW) as ReturnType<typeof benchView>;
  assert.deepEqual([v.from, v.rounds.length, v.plan!.estimate], [join(".claude", "wit", "bench.json"), 1, 0.02]);
  assert.match(benchText(v), /^From \.claude\/wit\/bench\.json: 1 task × 2 arms × 1 runs = 2 runs, likely \$0\.02\.\nNo budget set[^]*Round 1 \(done, 2 runs\)\n  a: 0\/2 passed \(baseline\)|  a: \d\/\d passed \(baseline\)\n  b: \d\/\d passed · pass rate/);
  setBudget({ amount: 5, period: "week" });
  assert.match(benchText(benchView(p, NOW)), /Wit's budget has \$\d+\.\d\d left\./);
  setBudget(null);
  const odd = { ...v, plan: { ...v.plan!, estimate: 1, unknown: 2, blocked: "no" }, suite: { ...v.suite!, tasks: [...v.suite!.tasks, v.suite!.tasks[0]!] }, rounds: [{ ...v.rounds[0]!, note: "Stopped." }] };
  assert.match(benchText(odd), /2 tasks × 2 arms × 1 runs = 2 runs, likely \$1\.00 \(\+2 unpriced\)\.\nBlocked: no\nRound 1 \(done, 2 runs\): Stopped\./);
  assert.match(benchText({ ...odd, plan: { ...odd.plan, estimate: null } }), /likely an unknown cost\./);
  setBenchRunner();
});

// @req DISC-6 BENCH-5 TRIAL-1
test("the CLI's discover, scan, trial and bench commands; bench run needs --yes", async () => {
  setBenchRunner(fakeProc);
  const net = fakeNet({});
  setScanWiring({ fetch: net.fetch });
  const root = join(tmp, "cli");
  mkdirSync(root, { recursive: true });
  const out: string[] = [], err: string[] = [], codes: number[] = [];
  const io = { log: (l: string) => void out.push(l), error: (l: string) => void err.push(l), exit: (c: number) => void codes.push(c), status: () => {} };
  const run = (...a: string[]) => main([...a, "--project", root], io);
  await run("discover");
  assert.match(out.pop()!, /^Catalog: /);
  await run("scan", "--days", "7");
  assert.match(out.pop()!, /^Catalog: /);
  await run("trial", "start", "product:codex");
  assert.match(out.pop()!, /^Trial #\d+ of Codex CLI started/);
  const id = readTrials().at(-1)!.id;
  await run("trial", "end", String(id), "keep");
  assert.equal(out.pop(), `Trial #${id} ended: keep.`);
  await run("trial", "end", String(id), "keep");
  assert.deepEqual([err.pop(), codes.pop()], [`No open trial #${id}.`, 1]);
  await run("trial", "end", "x", "maybe");
  assert.deepEqual([err.pop(), codes.pop()], ["Usage: wit trial start <listing-id> | wit trial end <id> keep|revert", 2]);
  await run("bench");
  assert.match(out.pop()!, /^No benchmark suite/);
  await run("bench", "init");
  assert.match(out.pop()!, /^Wrote .*bench\.json/);
  await run("bench", "init");
  assert.match(out.pop()!, /already there/);
  await run("bench", "plan");
  assert.match(out.pop()!, /^From \.claude\/wit\/bench\.json: 1 task × 2 arms × 3 runs = 6 runs, likely \$3\.00\./);
  await run("bench", "wat");
  assert.equal(codes.pop(), 2);
  execFileSync("git", ["init", "-q"], { cwd: root });
  await run("bench", "run");
  assert.deepEqual([err.pop(), codes.pop()], ["Usage: wit bench run --yes (benchmark runs spend tokens)", 2]);
  await run("bench", "run", "--yes");
  assert.match(out.at(-2)!, /^Round 1: done/);
  await run("bench", "run", "--yes", "--round", "1");
  assert.match(out.at(-2)!, /^Round 1: done/);
  setBudget({ amount: 0.01, period: "day" });
  await run("bench", "run", "--yes");
  assert.deepEqual([/^Not started: /.test(err.pop()!), codes.pop()], [true, 1]);
  setBudget(null);
  assert.ok(readFileSync(join(root, ".claude", "wit", "bench.json"), "utf8").includes("readme-typo"));
  setScanWiring();
  setBenchRunner();
});
