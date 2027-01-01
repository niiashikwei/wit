// The vendor-neutral questions inside Wit: products, compare, the snapshot export and the CLI commands (UI-16, UI-17, CMP-7, SNAP-1..3).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, test } from "node:test";
import { answer, project, TOOLS } from "../src/surfaces/api.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { main } from "../src/surfaces/cli.ts";
import { atOf, compareView, daysOf, toolInput } from "../src/surfaces/tools.ts";
import { compareText } from "../src/surfaces/commands.ts";
import { VIEWS as VIEW_DEFS } from "../web/src/nav.js";
import { exportPage, HIDDEN, RANGED_TOOLS, snapshot, snapshotKey, SNAPSHOT_TOOLS, tildeHome, withoutPrompts } from "../src/surfaces/export.ts";
import { comparePeriods } from "../src/improve/compare.ts";
import { openStore } from "../src/core/store.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 1);
const ENV = ["WIT_HOME", "WIT_DB", "CLAUDE_CONFIG_DIR", "CLAUDE_PROJECT_DIR"] as const;
const saved = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-absorbed-")));
before(() => {
  process.env.WIT_HOME = join(tmp, "data");
  process.env.WIT_DB = ":memory:";
  process.env.CLAUDE_CONFIG_DIR = join(tmp, "claude");
  delete process.env.CLAUDE_PROJECT_DIR;
});
after(() => {
  for (const k of ENV) if (saved[k] === undefined) delete process.env[k];
  else process.env[k] = saved[k];
  rmSync(tmp, { recursive: true, force: true });
});

/** A store with sessions in two products, a session per day over the 12 days before `now`. */
function seeded(root: string, now = NOW) {
  const p = project(root, { db: ":memory:", projectsDir: join(tmp, "none") });
  const use = p.db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached, product) values (?, ?, ?, 'claude-sonnet-4-5', ?, 100, 0, ?)");
  const prompt = p.db.prepare("insert into prompts (session, at, text, product) values (?, ?, 'do it', ?)");
  for (let i = 0; i < 12; i++)
    for (const product of ["claude-code", "codex"]) {
      const s = `${product}-${i}`;
      use.run(s, `${s}-m`, now - (i + 1) * DAY, product === "codex" ? 500 : 5000, product);
      prompt.run(s, now - (i + 1) * DAY, product);
    }
  return p;
}

// @req UI-16
test("the absorbed tools are read-only over MCP; their changes never reach it", () => {
  const list = (handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call: () => null }) as any).result.tools.map((t: any) => t.name);
  for (const n of ["wit_products", "wit_compare", "wit_targets", "wit_budget", "wit_project_choices"]) assert.ok(list.includes(n), n);
  for (const n of ["wit_targets_init", "wit_budget_set", "wit_pick_folder"]) {
    assert.ok(!list.includes(n), n);
    assert.equal(TOOLS.find((t) => t.name === n)!.write, true);
  }
  assert.equal(daysOf({}), 30);
  assert.equal(daysOf({ days: 9999 }), 365);
  assert.equal(daysOf({ days: "7" }), 7);
});

// @req UI-16
test("products and budget answer for the range", () => {
  const p = seeded(join(tmp, "p1"));
  const r = TOOLS.find((t) => t.name === "wit_products")!.run(p, {}, NOW) as any;
  assert.deepEqual(r.products.map((x: any) => x.family).sort(), ["claude-code", "codex"]);
  assert.ok(Array.isArray(r.found));
  answer("wit_budget_set", { amount: 3, period: "week" }, { root: p.root });
  const b = answer("wit_budget", {}, { root: p.root }) as any;
  assert.deepEqual([b.budget.amount, b.set.period, b.days, b.parts.length], [3, "week", 30, 6]);
  assert.equal((answer("wit_budget_set", { amount: 0 }, { root: p.root }) as any).budget, null);
});

// @req CMP-5 CMP-7
test("compare: two products by default the busiest two, or before and after a moment, always with confounders", () => {
  const p = seeded(join(tmp, "p2"));
  const c = compareView(p, {}, NOW) as any;
  assert.equal(c.mode, "products");
  assert.deepEqual([c.unitsA + c.unitsB, c.confounders.length > 0], [24, true]);
  assert.equal((compareView(p, { a: "codex", b: "claude-code" }, NOW) as any).labelA, "Codex CLI");
  const per = compareView(p, { at: new Date(NOW - 6 * DAY).toISOString().slice(0, 10) }, NOW) as any;
  assert.deepEqual([per.mode, per.labelA, per.labelB], ["periods", "Before", "Since"]);
  assert.match(per.confounders[0], /different periods/);
  assert.equal((compareView(p, { at: String(NOW - 6 * DAY), product: "codex" }, NOW) as any).unitsB, 6);
  assert.throws(() => atOf("soon"), /at is a date/);
  assert.throws(() => atOf(undefined), /at is a date/);
  const empty = compareView(project(join(tmp, "p3"), { db: ":memory:", projectsDir: join(tmp, "none") }), {}, NOW) as any;
  assert.match(empty.note, /two of them/);
  const db = openStore(":memory:");
  assert.equal(comparePeriods(db, NOW, NOW - DAY, NOW + DAY).verdict, "early");
  assert.match(compareText(empty), /two of them/);
  assert.match(compareText(per), /^Since \d{4}-\d\d-\d\d against before: /);
  assert.match(compareText({ ...c, mixed: true, metrics: [{ name: "x", a: null, b: 1, label: "Too early" }] }), /\(mixed\)[^]*x: – → 1\.00 · Too early/);
  assert.match(compareText({ ...per, mixed: true }), /\(mixed\)/);
  assert.match(compareText(c), /12 and 12 sessions, 0 and 0 commits; per prompt, call or commit, never per session\./);
});

// @req CMP-9 UI-17
test("compare with and without a tool: the tool asked for, else the one with most evidence; the CLI's --tool", async () => {
  const p = seeded(join(tmp, "tools"));
  const run = p.db.prepare("insert into runs (id, kind, name, session, started_at, outcome, product) values (?, ?, ?, ?, ?, 'ok', 'claude-code')");
  for (let i = 0; i < 12; i++) if (i % 2) run.run(`r${i}`, "tool", "mcp__docs__search", `claude-code-${i}`, NOW - (i + 1) * DAY);
  run.run("s1", "skill", "ship", "codex-1", NOW - 2 * DAY);
  const t = compareView(p, { mode: "tool" }, NOW) as any;
  assert.deepEqual([t.mode, t.tool, t.labelB, t.unitsB, t.unitsA], ["tool", "mcp:docs", "With docs", 6, 18]);
  assert.deepEqual(t.tools.map((x: any) => x.id), ["mcp:docs", "skill:ship"]);
  assert.equal((compareView(p, { tool: "skill:ship" }, NOW) as any).labelB, "With ship");
  assert.equal((compareView(p, { tool: "rm -rf /" }, NOW) as any).tool, "mcp:docs", "only a tool id is taken");
  assert.equal(toolInput("agent:wit:scout"), "agent:wit:scout");
  assert.equal(toolInput("hook:x"), null);
  assert.match(compareText(t), /^With docs against Without docs: [^]*18 and 6 sessions; per prompt/);
  const none = compareView(project(join(tmp, "notools"), { db: ":memory:", projectsDir: join(tmp, "none") }), { mode: "tool" }, NOW) as any;
  assert.deepEqual([none.mode, none.tools], ["tool", []]);
  assert.match(compareText(none), /used in some sessions in the range but not all/);
  const out: string[] = [];
  await main(["compare", "--tool", "mcp:docs", "--project", join(tmp, "notools")], { log: (l: string) => void out.push(l), error: () => {}, exit: () => {}, status: () => {} } as never);
  assert.match(out.pop()!, /^With docs against Without docs: Too early\. 0 and 0 sessions/, "a tool asked for is compared even with nothing to compare yet");
});

// @req SNAP-1
test("a snapshot answers every dashboard tool, each kind of item, and keeps a failing tool's error", async () => {
  const asked: string[] = [];
  const { answers: data, meta } = await snapshot(async (name, input) => {
    asked.push(input.kind ? `${name}:${input.kind}` : name);
    if (name === "wit_ci") throw new Error("no CI");
    return { name };
  });
  assert.ok(SNAPSHOT_TOOLS.every((n) => n in data));
  assert.deepEqual(data.wit_ci, { error: "no CI" });
  assert.deepEqual(data["wit_items?kind=skill"], { name: "wit_items" });
  // The plan's keys, summed: the {} loop, each kind of item, each ranged tool for 30 and 90 days, Compare's tool mode per range, then History's page (SNAP-5: here not complete, so its reading state and no more).
  assert.equal(asked.length, SNAPSHOT_TOOLS.length + 5 + RANGED_TOOLS.length * 2 + 3 + 1);
  assert.deepEqual(Object.keys(data).length, asked.length - 1, "one key an ask but History's page");
  assert.deepEqual(meta, { refs: {}, history: { reading: 0 } }, "History's reading state, beside the answers");
  assert.ok(!SNAPSHOT_TOOLS.some((t) => t.startsWith("wit_evolution")), "History is asked outside the {} loop");
  assert.ok(!asked.includes("wit_evolution_authors") && !asked.includes("wit_replay_status"), "the authors tool (PRIV-8) and wit_replay_status (PRAC-31) are left out by name");
});

// @req SNAP-1
test("the offline page holds an answer for every tool a dashboard view reads, the Code view's included", () => {
  const read = [...new Set((VIEW_DEFS as { tools: string[] }[]).flatMap((v) => v.tools))].filter((t) => t !== "wit_items");
  assert.deepEqual(read.filter((t) => !SNAPSHOT_TOOLS.includes(t)), [], "views whose tool the export leaves out would open empty offline");
  assert.ok(SNAPSHOT_TOOLS.includes("wit_codebase"));
});

// @req SNAP-4
test("a snapshot keeps 7, 30 and 90 days, bench rounds, and Compare for the top products and tools; the page finds each by the same key", async () => {
  const { snapshotKey: pageKey, snapshotAnswer } = await import("../web/src/lens.js");
  const inputs: [string, Record<string, unknown>][] = [];
  const { answers: data } = await snapshot(async (name, input) => {
    inputs.push([name, input]);
    return name === "wit_compare" && input.mode === "tool" && !input.tool ? { tools: [{ id: "mcp:docs" }, { id: "skill:ship" }, { id: "agent:scout" }, { id: "skill:extra" }], days: input.days } : { name, ...input };
  });
  for (const key of ["wit_overview", "wit_overview@30d", "wit_overview@90d", "wit_prompts@90d", "wit_discover@30d", "wit_tasks@90d", "wit_products@30d", "wit_budget@90d", "wit_bench", "wit_compare", "wit_compare@30d", "wit_compare?tool=", "wit_compare?tool=mcp:docs@90d", "wit_compare?tool=agent:scout"])
    assert.ok(key in data, key);
  assert.ok(!("wit_compare?tool=skill:extra" in data), "the top three tools only");
  assert.deepEqual((data["wit_discover@90d"] as any).days, 90);
  assert.deepEqual((data["wit_overview@30d"] as any).range, "30d");
  // What the page asks, mapped back to what the snapshot holds.
  // (History's own keys are export-evolution.test.ts's: here it has no range.)
  const asks = inputs.filter(([name]) => !name.startsWith("wit_evolution"));
  for (const [name, input] of asks) assert.ok(pageKey(name, input) in data, `${name} ${JSON.stringify(input)}`);
  for (const [name, input] of asks) assert.equal(pageKey(name, input), snapshotKey(name, input));
  const matrix: [string, Record<string, unknown>][] = [["wit_items", {}], ["wit_items", { kind: "skill" }], ["wit_overview", {}], ["wit_overview", { range: "1h" }], ["wit_discover", { days: 365 }], ["wit_tests", { grouping: "layer" }],
    ["wit_compare", { days: 30, a: "codex", b: "claude-code" }], ["wit_compare", { a: "codex" }], ["wit_compare", { b: "codex" }], ["wit_compare", { days: 30, at: "5" }], ["wit_compare", { tool: "mcp:x" }], ["wit_compare", { mode: "tool" }], ["wit_compare", {}]];
  for (const [name, input] of matrix) assert.equal(snapshotKey(name, input), pageKey(name, input), `${name} ${JSON.stringify(input)}`);
  assert.deepEqual(matrix.slice(6).map(([n, i]) => pageKey(n, i)), ["wit_compare?a=codex&b=claude-code@30d", "wit_compare?a=codex&b=", "wit_compare?a=&b=codex", "wit_compare?at=5@30d", "wit_compare?tool=mcp:x", "wit_compare?tool=", "wit_compare"]);
  assert.equal(pageKey("wit_discover", { days: 365 }), "wit_discover@365d", "everything recorded is a range of its own");
  assert.equal(pageKey("wit_items", {}), "wit_items?kind=hook");
  assert.equal(pageKey("wit_overview", { range: "1h" }), "wit_overview@1h");
  assert.equal(pageKey("wit_compare", { days: 30, a: "codex", b: "claude-code" }), "wit_compare?a=codex&b=claude-code@30d");
  assert.equal(pageKey("wit_compare", { days: 30, at: "5" }), "wit_compare?at=5@30d");
  assert.equal(pageKey("wit_tests", { grouping: "layer" }), "wit_tests", "a tool without a range has one answer");
  const snap = { answers: data };
  assert.deepEqual(snapshotAnswer(snap, "wit_overview", { range: "90d" }), { name: "wit_overview", range: "90d", days: 90 });
  assert.throws(() => snapshotAnswer(snap, "wit_overview", { range: "1h" }), /7, 30 and 90 days/);
  assert.throws(() => snapshotAnswer(snap, "wit_discover", { days: 365 }), /7, 30 and 90 days/);
  assert.throws(() => snapshotAnswer({ answers: { wit_ci: { error: "no CI" } } }, "wit_ci", {}), /no CI/);
  assert.throws(() => snapshotAnswer(snap, "wit_nope", {}), /Not in this snapshot/);
});

// @req SNAP-2
test("the home folder is shown as ~, even escaped inside JSON text; nothing can close the script tag", () => {
  assert.equal(tildeHome('{"a":"/Users/me/x","b":"C:\\\\Users\\\\me\\\\y"}', "/Users/me"), '{"a":"~/x","b":"C:\\\\Users\\\\me\\\\y"}');
  assert.equal(tildeHome('"C:\\\\Users\\\\me\\\\y"', "C:\\Users\\me"), '"~\\\\y"');
  const page = exportPage({ wit_overview: { project: "/Users/me/app", note: "</script><b>" } }, { project: "/Users/me/app", at: 5 }, "<html><head></head><body></body></html>", "/Users/me");
  assert.doesNotMatch(page, /\/Users\/me/);
  assert.match(page, /window\.WIT_SNAPSHOT = \{"project":"~\/app","at":5,"refs":\{\},"history":null,"answers":\{"wit_projects":\[\{"root":"~\/app"/);
  assert.match(page, /\\u003c\/script>/);
  assert.match(page, /<\/script>\n<\/head>/);
  assert.match(exportPage({}, { project: "/p", at: 1 }, "<body>$&</body>", "/h"), /^<script>window.WIT_SNAPSHOT[^]*<body>\$&<\/body>$/);
  assert.match(exportPage({}, { project: "/p", at: 1 }), /<script>window\.WIT_SNAPSHOT/, "the built dashboard by default");
});

// @req SNAP-3
test("prompt text is left out unless asked for", async () => {
  const a = { prompts: [{ excerpt: "fix the bug", score: 80, prompt: "x", nested: { text: "t", before: "b" } }], title: "kept", count: 3, text: 5 };
  assert.deepEqual(withoutPrompts(a), { prompts: [{ excerpt: HIDDEN, score: 80, prompt: HIDDEN, nested: { text: HIDDEN, before: HIDDEN } }], title: "kept", count: 3, text: 5 });
  const { answers: keep } = await snapshot(() => a, { withPrompts: true });
  assert.equal((keep.wit_overview as any).prompts[0].excerpt, "fix the bug");
  // 2.15: a list of prompt texts under a prompt key is hidden too, each one; other lists are kept.
  assert.deepEqual(withoutPrompts({ text: ["a", "b"], prompt: [1, "c"], excerpt: [], tags: ["v1"], before: [{ text: "d" }] }), { text: [HIDDEN, HIDDEN], prompt: [1, HIDDEN], excerpt: [], tags: ["v1"], before: [{ text: HIDDEN }] });
});

// @req UI-17 SNAP-1
test("the CLI's targets, budget, compare and export commands", async () => {
  const root = join(tmp, "cli");
  mkdirSync(root, { recursive: true });
  // The CLI reads the clock, so its sessions are seeded before today: seeded before NOW, they leave the default 30 days once NOW is a month old.
  const today = Date.now();
  seeded(root, today);
  const out: string[] = [], err: string[] = [], codes: number[] = [];
  const io = { log: (l: string) => void out.push(l), error: (l: string) => void err.push(l), exit: (c: number) => void codes.push(c), status: () => {} };
  const run = (...a: string[]) => main([...a, "--project", root], io);
  await run("targets");
  assert.match(out.pop()!, /^(No target has data yet\.|\d of \d targets met).* Default targets: `wit targets init`/);
  await run("targets", "init");
  assert.match(out.pop()!, /^Wrote .*goals\.yml/);
  await run("targets", "init");
  assert.match(out.pop()!, /already there/);
  await run("targets");
  assert.match(out.pop()!, /From \.claude\/wit\/goals\.yml\.\n\[(met|close|missed|—| — )/);
  await run("targets", "wat");
  assert.deepEqual([err.pop(), codes.pop()], ["Usage: wit targets [init]", 2]);
  await run("budget");
  assert.match(out.pop()!, /^No budget set/);
  await run("budget", "2", "week");
  assert.match(out.pop()!, /^\$0\.00 of \$2\.00 a week spent \(0%\)\./);
  await run("budget", "2", "fortnight");
  assert.deepEqual([err.pop(), codes.pop()], ["The period is one of day, week, month, year.", 1]);
  await run("budget", "lots");
  assert.equal(codes.pop(), 2);
  await run("budget", "off");
  assert.match(out.pop()!, /^No budget set/);
  await run("compare");
  assert.match(out.pop()!, /^Codex CLI against Claude Code: |^Claude Code against Codex CLI: /);
  await run("compare", "--at", new Date(today - 6 * DAY).toISOString().slice(0, 10), "--days", "60");
  assert.match(out.pop()!, /^Since /);
  const file = join(tmp, "snap.html");
  await run("export", "--out", file);
  assert.match(out.pop()!, /without prompt text/);
  assert.match(readFileSync(file, "utf8"), /window\.WIT_SNAPSHOT/);
  await run("export", "--with-prompts");
  assert.match(out.pop()!, /with prompt text/);
  // Without --out it goes to Wit's data home, never into the project.
  const name = `wit-snapshot-${basename(root)}-${new Date().toISOString().slice(0, 10)}.html`;
  assert.ok(existsSync(join(process.env.WIT_HOME!, "exports", name)), name);
  assert.ok(!existsSync(join(root, name)) && !existsSync(join(root, `wit-snapshot-${new Date().toISOString().slice(0, 10)}.html`)));
});

// @req UI-17
test("the CLI's text: every target's value and mark, warnings, budget states and spend by part", async () => {
  const { budgetText, targetsText } = await import("../src/surfaces/commands.ts");
  const t = (status: string, unit: string, value: number | null) => ({ status, unit, value, label: "L", target: 0.5, direction: unit === "usd" ? "lower" : "higher" });
  const text = targetsText({ sentence: "1 of 3 targets met.", from: "x.yml", warnings: ["bad"], targets: [t("met", "pct", 0.6), t("missed", "usd", 2), t("close", "count", 4.44), t("no-data", "pct", null)] } as any);
  assert.equal(text, "1 of 3 targets met. From x.yml.\n[met]    L: 60% (target ≥ 50%)\n[missed] L: $2.00 (target ≤ $0.50)\n[close]  L: 4.4 (target ≥ 0.5)\n[ — ]    L: no data (target ≥ 50%)\n! bad");
  const b = (share: number) => ({ amount: 10, period: "month", spent: share * 10, share, over: share >= 1, warn: share >= 0.8 });
  const parts = [{ label: "Judge", count: 2, cost: 0.02, unpriced: 0 }, { label: "Bench", count: 1, cost: 0, unpriced: 1 }, { label: "Scan", count: 0, cost: 0, unpriced: 0 }];
  assert.match(budgetText({ budget: b(1.2) as any, cost: 12, days: 30, parts }), /: over, benchmark runs are blocked\.\nWit's own cost, last 30 days: \$12\.00\n  Judge: 2 · \$0\.02\n  Bench: 1 · \$0\.00 \(1 unpriced\)$/);
  assert.match(budgetText({ budget: b(0.85) as any, cost: 0, days: 7, parts: [] }), /\(85%\): nearly spent\./);
  const p = project(join(tmp, "one"), { db: ":memory:", projectsDir: join(tmp, "none") });
  p.db.prepare("insert into prompts (session, at, text, product) values ('s', ?, 'x', 'mystery')").run(NOW - DAY);
  const one = compareView(p, {}, NOW) as any;
  assert.deepEqual(one.products, ["mystery"], "one product is not enough to compare");
  assert.equal((compareView(p, { a: "mystery", b: "claude-code" }, NOW) as any).labelA, "mystery", "an unknown product is shown by its id");
});

// @req UI-22
test("wit ask prints the overview, prompts and Discover together as one small JSON answer", async () => {
  const { compact } = await import("../src/surfaces/commands.ts");
  assert.deepEqual(compact({ a: [1, 2, 3, 4, 5, 6, 7], b: 0.123456, c: 123456.7, d: "x".repeat(300), e: null, f: { g: [{ h: 1 / 3 }] }, i: true, j: 42 }), {
    a: [1, 2, 3, 4, 5], aMore: 2, b: 0.123, c: 123000, d: `${"x".repeat(199)}…`, e: null, f: { g: [{ h: 0.333 }] }, i: true, j: 42,
  });
  assert.deepEqual(compact([1, 2]), [1, 2]);
  const root = join(tmp, "ask");
  mkdirSync(root, { recursive: true });
  const out: string[] = [], err: string[] = [], codes: number[] = [];
  const io = { log: (l: string) => void out.push(l), error: (l: string) => void err.push(l), exit: (c: number) => void codes.push(c), status: () => {} };
  await main(["ask", "--project", root], io);
  const a = JSON.parse(out.pop()!);
  assert.deepEqual(Object.keys(a), ["range", "overview", "prompts", "discover"]);
  assert.equal(a.range, "7d");
  assert.ok(a.prompts.sentence && "recommendations" in a.discover && "kpis" in a.overview);
  await main(["ask", "--project", root, "--range", "90d"], io);
  assert.equal(JSON.parse(out.pop()!).range, "90d");
  await main(["ask", "--project", root, "--range", "fortnight"], io);
  assert.deepEqual([err.pop(), codes.pop()], ["Usage: wit ask [--range 1h|today|7d|30d|90d|all]", 2]);
});
