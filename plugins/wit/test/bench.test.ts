// Benchmarks: the suite, the runners, the sandbox, rounds within Wit's budget, and the gates around them (BENCH-1..6).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { LEGACY_DIR, slug } from "../src/core/paths.ts";
import { LEGACY_BENCH_FILE, BENCH_FILE, EXAMPLE_SUITE, initSuite, loadSuite, parseSuite, type BenchSuite } from "../src/improve/bench/suite.ts";
import { BENCH_PRODUCTS, RUNNERS } from "../src/improve/bench/runners.ts";
import { gitSandbox, nodeRunner, type ProcessRunner, type Sandbox } from "../src/improve/bench/sandbox.ts";
import { benchResults, estimateFor, order, planBench, readRounds, roundsFile, runBench, type BenchDeps, type Round } from "../src/improve/bench/run.ts";
import { readSpend, setBudget, budgetStatus } from "../src/core/budget.ts";

const NOW = Date.UTC(2026, 11, 5);
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-bench-")));
const saved = process.env.WIT_HOME;
before(() => (process.env.WIT_HOME = join(tmp, "home")));
after(() => {
  if (saved === undefined) delete process.env.WIT_HOME;
  else process.env.WIT_HOME = saved;
  rmSync(tmp, { recursive: true, force: true });
});

const suite = (o: Partial<BenchSuite> = {}): BenchSuite => ({
  runs: 2, ref: "HEAD", maxCostPerRun: 0.5,
  tasks: [{ id: "t1", prompt: "fix it", check: "true", setup: null, timeoutMinutes: 1 }],
  arms: [{ id: "base", product: "claude-code", model: null, files: {}, args: [], permissions: "default", env: {} }, { id: "haiku", product: "claude-code", model: "claude-haiku-4-5", files: { "CLAUDE.md": "x" }, args: [], permissions: "default", env: {} }],
  ...o,
});

// @req BENCH-1
test("a suite reads with its defaults, and every problem is named by its field at once", () => {
  const s = parseSuite(JSON.stringify({ tasks: [{ id: "a", prompt: "p", check: "c" }], arms: [{ id: "x", product: "claude-code" }] }), BENCH_PRODUCTS);
  assert.deepEqual([s.runs, s.ref, s.maxCostPerRun, s.tasks[0]!.setup, s.tasks[0]!.timeoutMinutes, s.arms[0]!.model, s.arms[0]!.files, s.arms[0]!.args, s.arms[0]!.permissions, s.arms[0]!.env], [3, "HEAD", null, null, 15, null, {}, [], "default", {}]);
  const set = parseSuite(JSON.stringify({ ...EXAMPLE_SUITE, arms: [{ id: "v", product: "gemini-cli", permissions: "all", env: { GEMINI_API_KEY_FILE: "/k" } }] }), BENCH_PRODUCTS).arms[0]!;
  assert.deepEqual([set.permissions, set.env], ["all", { GEMINI_API_KEY_FILE: "/k" }]);
  assert.throws(() => parseSuite(JSON.stringify({ ...EXAMPLE_SUITE, arms: [{ id: "v", product: "aider", permissions: "some", env: { A: 1 } }, { id: "w", product: "aider", env: { "bad name": "x" } }, { id: "z", product: "aider", env: [] }] }), BENCH_PRODUCTS), (e: Error) =>
    ["arms[0].permissions: \"default\" or \"all\"", "arms[0].env: an object of NAME → text", "arms[1].env", "arms[2].env"].every((x) => e.message.includes(x)));
  assert.deepEqual(parseSuite(JSON.stringify(EXAMPLE_SUITE), BENCH_PRODUCTS).arms.map((a) => a.model), [null, "claude-haiku-4-5"]);
  assert.deepEqual(parseSuite(JSON.stringify({ ...EXAMPLE_SUITE, arms: [{ id: "v", product: "codex", args: ["-v"] }] }), BENCH_PRODUCTS).arms[0]!.args, ["-v"]);
  const bad = { runs: 0, ref: "", maxCostPerRun: -1, tasks: [{ id: "a b", prompt: "", check: 3, setup: "", timeoutMinutes: 500 }, 7, { id: "a b", prompt: "p", check: "c" }], arms: [{ id: "x", product: "cursor", model: "", files: { "../out": "x", "/abs": "y", "C:/w": "z", ok: 4 }, args: "no" }, { id: "x", product: "codex", files: [] }, null] };
  assert.throws(() => parseSuite(JSON.stringify(bad), BENCH_PRODUCTS), (e: Error) => {
    for (const p of ["runs: a whole number from 1 to 20", "ref: a git branch", "maxCostPerRun: a number of dollars", 'tasks[0].id: letters', "tasks[0].prompt", "tasks[0].check", "tasks[0].setup", "tasks[0].timeoutMinutes", "tasks[1]: an object", 'tasks: the id "a b" is used twice', "arms[0].product: one of claude-code, codex, gemini-cli, aider", "arms[0].model", 'arms[0].files["../out"]', 'arms[0].files["/abs"]', 'arms[0].files["C:/w"]', 'arms[0].files["ok"]', "arms[0].args", "arms[1].files: an object", 'arms: the id "x" is used twice', "arms[2]: an object"])
      assert.ok(e.message.includes(p), p);
    return /^The benchmark suite has 21 problems:/.test(e.message);
  });
  assert.throws(() => parseSuite("{}", BENCH_PRODUCTS), /has 2 problems:\n- tasks: at least one task\n- arms: at least one arm/);
  assert.throws(() => parseSuite(JSON.stringify({ tasks: [{ id: "a", prompt: "p", check: "c" }], arms: [{ id: "x", product: "codex" }], runs: 99 }), BENCH_PRODUCTS), /has 1 problem:\n- runs/);
  assert.throws(() => parseSuite("{ nope", BENCH_PRODUCTS), /isn't valid JSON/);
  assert.throws(() => parseSuite("[1]", BENCH_PRODUCTS), /a JSON object with tasks and arms/);
});

// @req BENCH-1
test("the suite is read from .claude/wit/bench.json, else the legacy folder's; init writes the example only when there is none", () => {
  const root = join(tmp, "suite");
  mkdirSync(join(root, LEGACY_DIR), { recursive: true });
  assert.equal(loadSuite(root, BENCH_PRODUCTS), null);
  writeFileSync(join(root, LEGACY_BENCH_FILE), JSON.stringify({ tasks: [{ id: "a", prompt: "p", check: "c" }], arms: [{ id: "old", product: "codex" }] }));
  assert.deepEqual([loadSuite(root, BENCH_PRODUCTS)!.from, loadSuite(root, BENCH_PRODUCTS)!.suite.arms[0]!.id], [LEGACY_BENCH_FILE, "old"]);
  assert.deepEqual(initSuite(root), { path: join(root, BENCH_FILE), wrote: true });
  assert.deepEqual(initSuite(root).wrote, false);
  assert.equal(loadSuite(root, BENCH_PRODUCTS)!.from, BENCH_FILE);
});

// @req BENCH-2
test("each product's runner: the prompt is an argument, never a shell's; its report gives cost and tokens", () => {
  const [claude, codex] = RUNNERS;
  const arm = suite().arms[1]!;
  assert.deepEqual(claude!.command(arm, "fix; rm -rf /"), { cmd: "claude", args: ["-p", "fix; rm -rf /", "--output-format", "json", "--permission-mode", "acceptEdits", "--model", "claude-haiku-4-5"] });
  assert.deepEqual(claude!.command({ ...arm, model: null, args: ["--verbose"] }, "p").args.slice(-1), ["--verbose"]);
  assert.deepEqual(claude!.report(JSON.stringify({ total_cost_usd: 0.12, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 1 } })), { cost: 0.12, tokens: 116 });
  assert.deepEqual(claude!.report(JSON.stringify({ usage: { input_tokens: "x" } })), { cost: null, tokens: null });
  assert.deepEqual(claude!.report("{}"), { cost: null, tokens: null });
  assert.deepEqual(claude!.report("not json"), { cost: null, tokens: null });
  assert.deepEqual(codex!.command(arm, "p"), { cmd: "codex", args: ["exec", "--json", "--full-auto", "-m", "claude-haiku-4-5", "p"] });
  assert.deepEqual(codex!.command({ ...arm, model: null }, "p").args, ["exec", "--json", "--full-auto", "p"]);
  assert.deepEqual(codex!.report('{"type":"turn.completed","usage":{"input_tokens":7,"output_tokens":3}}\nnoise\n{"type":"turn.completed"}\n{"type":"x"}'), { cost: null, tokens: 10 });
  assert.deepEqual(codex!.report(""), { cost: null, tokens: null });
});

// @req BENCH-2
test("Gemini CLI and Aider run headless too: Gemini's JSON stats give tokens, Aider's last Tokens/Cost line gives both", () => {
  const gemini = RUNNERS.find((r) => r.family === "gemini-cli")!;
  const aider = RUNNERS.find((r) => r.family === "aider")!;
  const arm = { ...suite().arms[1]!, product: "gemini-cli" };
  assert.deepEqual(gemini.command(arm, "p"), { cmd: "gemini", args: ["-p", "p", "--output-format", "json", "--approval-mode", "auto_edit", "-m", "claude-haiku-4-5"] });
  assert.deepEqual(gemini.command({ ...arm, model: null, permissions: "all" }, "p").args, ["-p", "p", "--output-format", "json", "--yolo"]);
  assert.deepEqual(gemini.report(JSON.stringify({ response: "ok", stats: { models: { "gemini-2.5-pro": { tokens: { total: 120 } }, "gemini-2.5-flash": { tokens: { total: 30 } }, odd: {} } } })), { cost: null, tokens: 150 });
  assert.deepEqual(gemini.report(JSON.stringify({ response: "ok" })), { cost: null, tokens: null });
  assert.deepEqual(aider.command({ ...arm, product: "aider" }, "p"), { cmd: "aider", args: ["--message", "p", "--yes-always", "--no-auto-commits", "--no-stream", "--no-check-update", "--model", "claude-haiku-4-5"] });
  assert.deepEqual(aider.command({ ...arm, product: "aider", model: null, permissions: "all" }, "p").args, ["--message", "p", "--yes-always", "--no-auto-commits", "--no-stream", "--no-check-update"]);
  const out = "Aider v0.80\nTokens: 2.3k sent, 120 received. Cost: $0.01 message, $0.01 session.\nApplied edit\nTokens: 1.1M sent, 1k received. Cost: $0.02 message, $0.03 session.\n";
  assert.deepEqual(aider.report(out), { cost: 0.03, tokens: 1_103_420 }, "every reply's tokens, the session's cost");
  assert.deepEqual(aider.report("Tokens: 900 sent, 100 received.\n"), { cost: null, tokens: 1000 });
});

// @req BENCH-8
test("every runner keeps the AgentRunner contract: the prompt is one argument, the model and arm's arguments pass through, all-permissions changes the call, an unreadable report is null", () => {
  assert.deepEqual(BENCH_PRODUCTS, ["claude-code", "codex", "gemini-cli", "aider"]);
  assert.equal(new Set(BENCH_PRODUCTS).size, RUNNERS.length, "one runner per family");
  const prompt = "fix it; rm -rf / && echo $HOME `id`";
  for (const r of RUNNERS) {
    const arm = { id: "a", product: r.family, model: "some-model", files: {}, args: ["--extra"], permissions: "default" as const, env: {} };
    const c = r.command(arm, prompt);
    assert.match(c.cmd, /^[a-z-]+$/, `${r.family}: a program name, never a shell`);
    assert.equal(c.args.filter((a) => a === prompt).length, 1, `${r.family}: the prompt is exactly one argument`);
    assert.ok(c.args.includes("some-model"), `${r.family}: the model passes through`);
    assert.ok(!r.command({ ...arm, model: null }, prompt).args.includes("some-model"), `${r.family}: no model, no flag`);
    assert.ok(c.args.includes("--extra"), `${r.family}: the arm's arguments pass through`);
    if (r.family !== "aider") assert.notDeepEqual(r.command({ ...arm, permissions: "all" }, prompt).args, c.args, `${r.family}: all permissions changes the call`);
    for (const bad of ["", "not json", "{}", "[]", "null"]) assert.deepEqual(r.report(bad), { cost: null, tokens: null }, `${r.family}: ${JSON.stringify(bad)} reports nothing, never 0`);
  }
});

// @req BENCH-3
test("programs run with a time limit: stopped when over, an error when they can't start", async () => {
  const run = nodeRunner(20);
  const ok = await run.run("sh", ["-c", "echo out; echo err >&2; exit 3"], { cwd: tmp, timeoutMs: 5000 });
  assert.deepEqual([ok.code, ok.stdout, ok.stderr, ok.timedOut], [3, "out\n", "err\n", false]);
  const slow = await run.run("sh", ["-c", "trap '' TERM; while :; do :; done"], { cwd: tmp, timeoutMs: 50 });
  assert.deepEqual([slow.code, slow.timedOut], [null, true]);
  const gone = await run.run("wit-no-such-program", [], { cwd: tmp, timeoutMs: 1000 });
  assert.deepEqual([gone.code, gone.timedOut, /ENOENT/.test(gone.stderr)], [null, false, true]);
  const capped = await nodeRunner(20, 4).run("sh", ["-c", "printf 123456"], { cwd: tmp, timeoutMs: 5000 });
  assert.equal(capped.stdout, "1234");
  assert.equal(typeof nodeRunner().run, "function");
});

// @req BENCH-3
test("a sandbox is a fresh clone of one commit outside the project, with the arm's files on top; its diff is what the agent changed", async () => {
  const root = join(tmp, "repo");
  mkdirSync(root, { recursive: true });
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: root }).toString().trim();
  git("init", "-q");
  writeFileSync(join(root, "a.ts"), "1\n");
  git("add", "-A");
  git("commit", "-qm", "one");
  const box = gitSandbox(root, join(tmp, "boxes"), nodeRunner());
  const sha = await box.resolve("HEAD");
  assert.equal(sha, git("rev-parse", "HEAD"));
  await assert.rejects(box.resolve("nope"), /No commit "nope"/);
  const plain = await box.create(sha, "r/1", {});
  assert.equal(plain.base, sha);
  assert.deepEqual(await box.diff(plain.dir, plain.base), { files: 0, added: 0, removed: 0, testsTouched: false });
  const armed = await box.create(sha, "r/2", { "CLAUDE.md": "be brief\n", "docs/x.md": "y\n" });
  assert.notEqual(armed.base, sha);
  writeFileSync(join(armed.dir, "a.ts"), "2\n3\n");
  writeFileSync(join(armed.dir, "a.test.ts"), "t\n");
  assert.deepEqual(await box.diff(armed.dir, armed.base), { files: 2, added: 3, removed: 1, testsTouched: true });
  assert.ok(!git("status", "--porcelain"), "the project itself is untouched");
  assert.throws(() => box.remove(root), /Not a sandbox/);
  assert.throws(() => box.remove(join(tmp, "boxes")), /Not a sandbox/);
  box.remove(armed.dir);
  assert.ok(!existsSync(armed.dir));
  await assert.rejects(box.create("0".repeat(40), "r/3", {}), /Couldn't check out/);
});

/** A fake machine: git answers, the agent reports a cost, the check passes per arm. */
function fakes(o: { agent?: Partial<Record<string, unknown>>; check?: (cwd: string) => number; setup?: number; create?: (name: string) => void } = {}) {
  const calls: string[] = [];
  const proc: ProcessRunner = {
    run: async (cmd, args, opt) => {
      calls.push(`${cmd} ${args.slice(0, 2).join(" ")}`);
      if (cmd === "sh") return { code: args[1] === "SETUP" ? (o.setup ?? 0) : (o.check?.(opt.cwd) ?? 0), stdout: "", stderr: "setup broke\nlast line", ms: 1, timedOut: false };
      return { code: 0, stdout: JSON.stringify({ total_cost_usd: 0.1, usage: { input_tokens: 10 } }), stderr: "", ms: 60_000, timedOut: false, ...o.agent };
    },
  };
  const removed: string[] = [];
  const sandbox: Sandbox = {
    resolve: async () => "sha1",
    create: async (_sha, name) => (o.create?.(name), { dir: join(tmp, "fake", name), base: "b" }),
    diff: async () => ({ files: 1, added: 2, removed: 0, testsTouched: false }),
    remove: (d) => void removed.push(d),
  };
  return { proc, sandbox, calls, removed };
}
const deps = (root: string, f: ReturnType<typeof fakes>, o: Partial<BenchDeps> = {}): BenchDeps => ({ root, sandbox: f.sandbox, proc: f.proc, runners: RUNNERS, now: () => NOW, budget: () => null, ...o });

// @req BENCH-4 BUD-16
test("a round runs every task with every arm, the arms' order rotated each repetition, kept as each run finishes", async () => {
  assert.deepEqual(order(suite()).map((r) => `${r.rep}${r.arm.id}`), ["1base", "1haiku", "2haiku", "2base"]);
  const f = fakes({ check: (cwd) => (cwd.includes("haiku") ? 1 : 0) });
  const seen: number[] = [];
  const round = await runBench(suite(), deps("/p1", f, { onRun: (_r, i, n) => seen.push(i * 10 + n) }));
  assert.deepEqual([round.id, round.status, round.sha, round.runs.length, seen], [1, "done", "sha1", 4, [14, 24, 34, 44]]);
  assert.deepEqual(round.runs.map((r) => [r.arm, r.outcome, r.cost, r.tokens, r.files]), [["base", "passed", 0.1, 10, 1], ["haiku", "failed", 0.1, 10, 1], ["haiku", "failed", 0.1, 10, 1], ["base", "passed", 0.1, 10, 1]]);
  assert.equal(f.removed.length, 4);
  assert.deepEqual(readSpend().filter((s) => s.part === "bench").map((s) => [s.usd, s.tokens, s.est]), [[0.1, 10, false], [0.1, 10, false], [0.1, 10, false], [0.1, 10, false]], "the tokens the agent reported, measured (BUD-7)");
  assert.deepEqual(readSpend().filter((s) => s.part === "bench").map((s) => s.project), Array(4).fill(slug("/p1")), "each run's spend names the project benchmarked (BUD-16)");
  assert.deepEqual(readRounds("/p1").map((r) => r.id), [1]);
  const kept = fakes();
  const second = await runBench(suite({ runs: 1, arms: suite().arms.slice(0, 1) }), deps("/p1", kept, { keep: true }));
  assert.deepEqual([second.id, kept.removed.length, readRounds("/p1").length], [2, 0, 2]);
  writeFileSync(roundsFile("/p1"), "{}");
  assert.deepEqual(readRounds("/p1"), []);
});

// @req BENCH-4
test("a run's errors are kept as errors: the sandbox, the setup, an agent that won't start, one stopped at its limit", async () => {
  const s = suite({ runs: 1, arms: suite().arms.slice(0, 1) });
  const run = async (f: ReturnType<typeof fakes>, x: BenchSuite = s) => (await runBench(x, deps(`/e${Math.random()}`, f))).runs[0]!;
  assert.deepEqual([(await run(fakes({ create: () => { throw new Error("disk full"); } }))).error], ["disk full"]);
  const setup = suite({ runs: 1, arms: s.arms, tasks: [{ ...s.tasks[0]!, setup: "SETUP" }] });
  assert.equal((await run(fakes({ setup: 2 }), setup)).error, "The task's setup failed (exit 2): last line");
  assert.equal((await run(fakes(), setup)).outcome, "passed");
  assert.equal((await run(fakes({ agent: { code: null, stderr: "ENOENT claude " } }))).error, "Couldn't start the agent: ENOENT claude");
  const late = await run(fakes({ agent: { code: null, timedOut: true, stdout: "" } }));
  assert.deepEqual([late.outcome, late.error, late.cost, late.timedOut], ["passed", "Stopped after 1 minutes", null, true]);
});

// @req BENCH-5
test("before each run its likely cost is checked against Wit's budget: a round that can't afford one stops there and can be resumed", async () => {
  const root = "/budgeted";
  const s = suite();
  assert.equal(estimateFor([], s, "base"), 0.5, "the limit per run until there are runs");
  assert.equal(estimateFor([], { ...s, maxCostPerRun: null }, "base"), null);
  setBudget({ amount: 0.25, period: "day" });
  const status = () => budgetStatus(Date.now());
  const plan = planBench(s, [], status());
  assert.deepEqual([plan.runs.length, plan.estimate, plan.unknown, plan.blocked], [4, 2, 0, "it would likely cost about $0.50, and Wit's budget has $0.25 left."]);
  assert.equal(planBench({ ...s, maxCostPerRun: null }, [], status()).blocked, null, "an unknown cost isn't blocked until nothing is left");
  assert.deepEqual(planBench({ ...s, maxCostPerRun: null }, [], null).estimate, null);
  const f = fakes();
  const stopped = await runBench({ ...s, maxCostPerRun: null }, deps(root, f, { budget: status, now: Date.now }));
  assert.deepEqual([stopped.status, stopped.runs.length], ["stopped", 2]);
  assert.equal(stopped.note, "Stopped before run 3 of 4: it would likely cost about $0.10, and Wit's budget has $0.05 left.");
  assert.equal(estimateFor(readRounds(root), s, "base"), 0.1, "now from the arm's own runs");
  assert.deepEqual(planBench(s, readRounds(root), null, readRounds(root)[0]).runs.map((r) => `${r.rep}${r.arm}`), ["2haiku", "2base"]);
  setBudget(null);
  const resumed = await runBench(s, deps(root, fakes()), stopped.id);
  assert.deepEqual([resumed.id, resumed.status, resumed.note, resumed.runs.length], [stopped.id, "done", null, 4]);
  await assert.rejects(runBench(s, deps(root, fakes()), 99), /No benchmark round 99/);
  assert.equal(planBench(s, [], null, resumed).blocked, null, "nothing left to run");
});

// @req BENCH-6
test("each arm is compared with the baseline through the compare engine: pass rate, cost and time", () => {
  const run = (arm: string, passed: boolean, cost: number | null, ms: number, outcome?: "error") => ({ rep: 1, task: "t", arm, at: 0, outcome: outcome ?? (passed ? "passed" : "failed"), error: null, ms, timedOut: false, cost, tokens: null, files: 0, added: 0, removed: 0, testsTouched: false } as const);
  const round: Round = { id: 1, startedAt: 0, sha: "s", suite: suite(), status: "done", note: null, runs: [
    ...Array.from({ length: 6 }, () => run("base", true, 0.4, 600_000)),
    ...Array.from({ length: 6 }, (_, i) => run("haiku", i < 5, i ? 0.05 : null, 120_000)),
    run("haiku", false, null, 0, "error"),
  ] };
  const [base, haiku] = benchResults(round);
  assert.deepEqual([base!.arm, base!.runs, base!.passed, base!.passRate, base!.cost, base!.minutes], ["base", 6, 6, null, null, null]);
  assert.deepEqual([haiku!.runs, haiku!.passed, haiku!.cost!.label, haiku!.minutes!.label, haiku!.cost!.nB, haiku!.minutes!.nB], [7, 5, "Helping", "Helping", 5, 6]);
  assert.ok(["Hurting", "No difference", "Too early"].includes(haiku!.passRate!.label));
  assert.match(haiku!.cost!.confounders[0]!, /a sample of your work/);
});

// @req BENCH-1 BENCH-3
test("an arm's environment reaches the agent, on top of Wit's own; the suite's own commands don't get it", async () => {
  const r = await nodeRunner(20).run("sh", ["-c", "printf \"$WIT_ARM_X:$HOME\""], { cwd: tmp, timeoutMs: 5000, env: { WIT_ARM_X: "on" } });
  assert.equal(r.stdout, `on:${process.env.HOME}`);
  const f = fakes();
  const envs: (Record<string, string> | undefined)[] = [];
  const run = f.proc.run;
  f.proc.run = (cmd, args, opt) => (envs.push(opt.env), run(cmd, args, opt));
  const s = suite({ runs: 1, arms: [{ ...suite().arms[0]!, env: { ANTHROPIC_BASE_URL: "http://localhost:9" } }] });
  await runBench(s, deps("/p-env", f));
  assert.deepEqual(envs, [{ ANTHROPIC_BASE_URL: "http://localhost:9" }, undefined]);
});

