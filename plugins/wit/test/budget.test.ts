// Wit's own spend and its budget: recorded, summed by part, warned at 80%, blocking bench runs when over (BUD-1..4).
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { budgetStatus, fits, overhead, PARTS, readBudget, readSpend, recordSpend, scopeSpend, selfCost, setBudget, type Spend, sumParts, WINDOWS } from "../src/core/budget.ts";
import { mainCheckout, slug, witHome } from "../src/core/paths.ts";
import { checkoutOf, slug as keySlug } from "../src/hooks/checkout.ts";
import { projectSlug, recordInjection, setSpendProject } from "../src/hooks/store.ts";
import { rank } from "../src/improve/improvements.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 1);
const saved = process.env.WIT_HOME;
before(() => {
  process.env.WIT_HOME = realpathSync(mkdtempSync(join(tmpdir(), "wit-budget-")));
});
after(() => {
  if (saved === undefined) delete process.env.WIT_HOME;
  else process.env.WIT_HOME = saved;
});

// @req BUD-1
test("a budget is dollars over a rolling day, week, month or year; a bad one is refused; off clears it", () => {
  assert.equal(readBudget(), null);
  assert.deepEqual(setBudget({ amount: 10 }), { amount: 10, period: "month" });
  assert.deepEqual(readBudget(), { amount: 10, period: "month" });
  assert.deepEqual(setBudget({ amount: "5", period: "week" }), { amount: 5, period: "week" });
  assert.throws(() => setBudget({ amount: 0 }), /above 0/);
  assert.throws(() => setBudget({ amount: Infinity }), /above 0/);
  assert.throws(() => setBudget({ amount: 3, period: "fortnight" }), /one of day, week, month, year/);
  assert.equal(setBudget(null), null);
  assert.equal(readBudget(), null);
  appendFileSync(join(witHome(), "budget.json"), '{"amount": -1, "period": "month"}');
  assert.equal(readBudget(), null, "a bad file is no budget");
});

// @req BUD-2
test("each spend is recorded by part; unpriced spend is counted apart, never as $0", () => {
  assert.deepEqual(readSpend(), []);
  recordSpend({ at: NOW - DAY, part: "judge", usd: 0.01, count: 1 });
  recordSpend({ at: NOW - DAY, part: "bench", usd: null, count: 1 });
  recordSpend({ at: NOW - 2 * DAY, part: "scan", usd: 0, count: 12 });
  recordSpend({ at: NOW - 60 * DAY, part: "solid", usd: 5, count: 1 });
  appendFileSync(join(witHome(), "spend.jsonl"), 'not json\n{"at": 1, "part": "other"}\n{"at": 1, "part": "judge", "usd": "x", "count": 0}\n');
  assert.equal(readSpend().length, 5);
  const c = selfCost(NOW - 30 * DAY, NOW);
  assert.equal(c.cost, 0.01);
  assert.deepEqual(c.parts.map((p) => [p.id, p.count, p.unpriced]), [["reads", 0, 0], ["inject", 0, 0], ["judge", 1, 0], ["solid", 0, 0], ["bench", 1, 1], ["scan", 12, 0]]);
});

// @req BUD-3
test("the budget's status over its own period warns from 80% and is over at 100%", () => {
  assert.equal(budgetStatus(NOW, null), null);
  const s = [{ at: NOW - DAY, part: "judge" as const, usd: 0.85, count: 1 }];
  const st = budgetStatus(NOW, { amount: 1, period: "week" }, s)!;
  assert.deepEqual([st.days, st.spent, st.warn, st.over], [7, 0.85, true, false]);
  assert.ok(Math.abs(st.left - 0.15) < 1e-9);
  const over = budgetStatus(NOW, { amount: 0.5, period: "day" }, s)!;
  assert.deepEqual([over.over, over.left < 0], [true, true]);
  assert.equal(budgetStatus(NOW, { amount: 1, period: "day" }, [{ ...s[0]!, at: NOW - 2 * DAY }])!.spent, 0, "rolling: older spend has left the period");
  assert.equal(fits(5, null), null);
  assert.match(fits(null, over)!, /has nothing left/);
  assert.match(fits(0.5, st)!, /about \$0\.50, and Wit's budget has \$0\.15 left/);
  assert.equal(fits(0.1, st), null);
  assert.equal(fits(null, st), null);
});

// @req BUD-4 IMPR-8
test("a budget nearly or fully spent, and an idle AI product, raise improvements", () => {
  const base = { weeks: 1, now: NOW, hooks: [], rules: [], skills: [], agents: [], tools: [], kpis: { hints: 0, hintsConverted: 0, overrides: 0 }, defined: { hooks: [], skills: [], agents: [] }, lastActivity: null, timingSince: null };
  assert.deepEqual(rank({ ...base, budget: { amount: 10, period: "month", spent: 7, share: 0.7 } }), []);
  const near = rank({ ...base, budget: { amount: 10, period: "month", spent: 8.5, share: 0.85 } });
  assert.equal(near[0]!.title, "Wit's own budget is nearly spent");
  const spent = rank({ ...base, budget: { amount: 10, period: "month", spent: 12, share: 1.2 } });
  assert.match(spent[0]!.evidence, /benchmark runs are blocked/);
  const idle = rank({ ...base, idleProducts: [{ family: "aider", label: "Aider", markers: [".aider.conf.yml"], standingTokens: 1200 }, { family: "codex", label: "Codex", markers: ["AGENTS.md"], standingTokens: 0 }] });
  assert.deepEqual(idle.map((i) => i.id).sort(), ["idle-product-aider", "idle-product-codex"]);
  assert.match(idle.find((i) => i.id === "idle-product-aider")!.evidence, /about 1,200 tokens/);
  assert.doesNotMatch(idle.find((i) => i.id === "idle-product-codex")!.evidence, /tokens/);
  // Its steps are Improvements › Next's Remove recommendation: the words name no removed tab (2.16).
  assert.match(idle[0]!.how, /its Remove recommendation in Improvements › Next shows the steps\.$/);
  assert.doesNotMatch(idle[0]!.how, /Discover/);
});

// @req BUD-6 BUD-17
test("Wit's own tool results read in your sessions are their own part, read from the transcripts and counted from the turn that read them, at its model's price", async () => {
  const { openStore } = await import("../src/core/store.ts");
  const { parseTranscriptLine } = await import("../src/collect/parse.ts");
  const { apply } = await import("../src/collect/write.ts");
  const { witReads } = await import("../src/analyze/witReads.ts");
  const { priceOf } = await import("../src/core/pricing.ts");
  const db = openStore(":memory:");
  const T = NOW - DAY;
  const line = (o: object) => parseTranscriptLine(JSON.stringify({ sessionId: "s", cwd: "/p", gitBranch: "main", ...o }));
  const reply = (id: string, at: number, input: number, content: object[]) => line({ type: "assistant", uuid: id, timestamp: new Date(at).toISOString(), message: { id: `m${id}`, model: "claude-sonnet-4-5", usage: { input_tokens: input, output_tokens: 100 }, content } });
  const call = (id: string, at: number, name: string, input: number) => reply(id, at, input, [{ type: "tool_use", id, name, input: {} }]);
  const result = (id: string, at: number, text: string) => line({ type: "user", uuid: `r${id}`, timestamp: new Date(at).toISOString(), message: { content: [{ type: "tool_result", tool_use_id: id, content: text }] } });
  for (const p of [call("t1", T, "mcp__plugin_wit_wit__wit_overview", 1000), result("t1", T + 10, "x".repeat(4000)), call("t2", T + 20, "mcp__github__get_issue", 2100), result("t2", T + 30, "y".repeat(400)), reply("t3", T + 40, 2300, [{ type: "text", text: "done" }])]) apply(db, p);
  const r = witReads(db, NOW - 30 * DAY, NOW);
  assert.deepEqual(r.map((x) => [x.part, x.count, x.tokens, x.est]), [["reads", 1, 1000, false], ["reads", 0, 1000, false]], "another server's tools don't count; Wit's result: the turn's growth, then read again");
  assert.ok(Math.abs(r[0]!.usd! - (1000 * priceOf("claude-sonnet-4-5")!.cacheWrite) / 1e6) < 1e-12);
  db.prepare("update usage set model = 'mystery-model'").run();
  assert.ok(witReads(db, NOW - 30 * DAY, NOW).every((x) => x.usd === null), "an unpriced model leaves it unpriced, never $0");
  const c = selfCost(NOW - 30 * DAY, NOW, [], r);
  assert.deepEqual(c.parts.find((p) => p.id === "reads")!.count, 1);
});

const HOUR = 3_600_000;
const line = (ago: number, part: Spend["part"], usd: number | null, tokens: number, project?: string): Spend => ({ at: NOW - ago, part, usd, count: 1, tokens, est: part === "inject", ...(project ? { project } : {}) });

// @req BUD-16
test("a spend line keeps its project; older untagged lines and other projects' never count in this project's figures, and untagged spend is kept apart in every window", () => {
  const spend = [
    line(HOUR / 2, "judge", 0.5, 1000, "-p-acme"),
    line(2 * HOUR, "bench", 2, 50_000, "-p-other"),
    line(3 * HOUR, "scan", 0, 0),
    line(10 * DAY, "solid", 0.25, 9000),
    line(40 * DAY, "bench", 4, 70_000),
    line(50 * DAY, "judge", 0.1, 100, "-p-acme"),
  ];
  const o = overhead(NOW, spend, [], null, { project: "-p-acme", start: NOW - 60 * DAY });
  assert.deepEqual([o.hour.usd, o.day.usd, o.month.usd, o.start.usd], [0.5, 0.5, 0.5, 0.6], "only the project's own tagged lines");
  assert.deepEqual([o.hour.untagged.count, o.day.untagged.count, o.month.untagged.count, o.start.untagged.count], [0, 1, 2, 3], "untagged apart, in every window, the 30 days too");
  assert.deepEqual([o.month.untagged.usd, o.start.untagged.usd, o.start.untagged.tokens], [0.25, 4.25, 79_000]);
  assert.equal(o.taggedFrom, NOW - 50 * DAY, "the oldest tagged line, any project's");
  assert.deepEqual([o.project, o.first], ["-p-acme", { at: NOW - 60 * DAY, partial: false }]);
  assert.equal(o.start.from, NOW - 60 * DAY);
  // Only tagged lines: nothing apart, no + anywhere.
  const tagged = overhead(NOW, spend.filter((s) => s.project), [], null, { project: "-p-acme", start: null });
  assert.ok(["hour", "day", "month", "start"].every((k) => tagged[k as "hour"].untagged.count === 0));
  assert.equal(tagged.start.from, NOW - 50 * DAY, "no first session: since its oldest spend");
  // Only untagged lines: all apart, the project's figures 0, and nothing tagged yet.
  const bare = overhead(NOW, spend.filter((s) => !s.project), [], null, { project: "-p-acme", start: null });
  assert.deepEqual([bare.start.usd, bare.start.untagged.count, bare.taggedFrom, bare.start.from], [0, 0, null, NOW], "no runs and no spend of its own: since start begins now");
  assert.equal(bare.month.untagged.count, 2);
  // Without a project (an older caller) every line counts, as before.
  assert.equal(overhead(NOW, spend).month.usd, 2.75);
});

// @req BUD-16
test("untagged spend apart takes a window's both ends, sums its tokens and dollars with an unpriced line as no dollars, and counts each unpriced line", () => {
  const spend = [
    line(0, "judge", null, 10),
    line(HOUR, "solid", 0.5, 20),
    line(0, "scan", null, 5),
    line(HOUR + 1, "bench", 4, 70_000),
    line(-1, "bench", 8, 1),
  ];
  const { untagged } = overhead(NOW, spend, [], null, { project: "-p-acme", start: null }).hour;
  assert.deepEqual(untagged, { count: 3, tokens: 35, usd: 0.5, unpriced: 2 }, "a line at now and one at the hour's start are in it; one before it and one after now are not");
});

// @req BUD-16 BUD-13
test("every PARTS row is in every window, 0 where none, and the parts add up to the total; since start adds the kept days and the reads since", () => {
  const reads: Spend[] = [{ at: NOW - HOUR, part: "reads", usd: 0.03, count: 1, tokens: 1000, est: false }, { at: NOW - 2 * HOUR, part: "reads", usd: 0.01, count: 1, tokens: 300, est: true }];
  const closed: Spend[] = [{ at: NOW - 5 * DAY, part: "reads", usd: 1, count: 4, tokens: 90_000, est: false, unpriced: 0 }, { at: NOW - 4 * DAY, part: "reads", usd: null, count: 2, tokens: 500, est: true, unpriced: 2 }];
  const spend = [line(HOUR, "inject", null, 400, "p"), line(DAY / 2, "judge", 0.2, 800, "p")];
  const o = overhead(NOW, spend, reads, { model: "claude-sonnet-4-5", usdPerMTok: 3 }, { project: "p", start: NOW - 9 * DAY, closed, tailFrom: NOW - 3 * HOUR });
  for (const k of ["hour", "day", "month", "start"] as const) {
    const w = o[k];
    assert.deepEqual(w.parts.map((p) => p.part), PARTS.map((p) => p.id), k);
    assert.equal(w.parts.reduce((n, p) => n + p.tokens, 0), w.tokens, k);
    assert.ok(Math.abs(w.parts.reduce((n, p) => n + p.usd, 0) - w.usd) < 1e-12, k);
    assert.ok(Math.abs(w.counted + w.estUsd - w.usd) < 1e-12, k);
  }
  const reads30 = o.month.parts.find((p) => p.part === "reads")!;
  assert.deepEqual([reads30.tokens, reads30.count, reads30.approx], [1300, 2, true], "the 30 days read their own reads, not the kept days");
  const r = o.start.parts.find((p) => p.part === "reads")!;
  assert.deepEqual([r.tokens, r.count, r.unpriced, r.approx], [91_800, 8, 2, true], "since start: the kept days and the reads since tailFrom");
  assert.ok(Math.abs(r.estUsd - 0.01) < 1e-12 && Math.abs(r.usd - 1.04) < 1e-12, "the split reads estimated, the lone ones counted");
  const inj = o.start.parts.find((p) => p.part === "inject")!;
  assert.deepEqual([inj.approx, inj.usdEst], [true, true]);
  assert.ok(Math.abs(o.start.estUsd - (0.01 + 0.0012)) < 1e-12, "estimated: split reads and the injected context");
  assert.ok(Math.abs(o.start.counted - 1.23) < 1e-12, "counted: lone reads and the judge");
  const judge = o.start.parts.find((p) => p.part === "judge")!;
  assert.deepEqual([judge.approx, judge.estUsd], [false, 0], "a judge's dollars are counted");
  // Reads before tailFrom come from the kept days only, never twice.
  const twice = overhead(NOW, [], [...reads, { at: NOW - 5 * DAY, part: "reads", usd: 9, count: 1, tokens: 1, est: false }], null, { project: "p", start: NOW - 9 * DAY, closed, tailFrom: NOW - 3 * HOUR });
  assert.equal(twice.start.parts.find((p) => p.part === "reads")!.count, 8);
  assert.equal(WINDOWS.month, 30 * DAY);
});

// @req BUD-16 BUD-2 BUD-7 BUD-8
test("every spend line Wit writes carries its project from now on: the hooks name it from the event without running git", () => {
  const before = readSpend().length;
  recordSpend({ at: NOW, part: "judge", usd: 0.1, count: 1, tokens: 10, est: true, project: "-p-acme" });
  appendFileSync(join(witHome(), "spend.jsonl"), `${JSON.stringify({ at: NOW, part: "scan", usd: 0, count: 1, project: "" })}\n`);
  const got = readSpend().slice(before);
  assert.deepEqual(got.map((s) => s.project), ["-p-acme", undefined], "an empty project is untagged");
  // A folder's project, as the store names it: the checkout holding .git; a worktree's main checkout; outside git the folder.
  const root = realpathSync(mkdtempSync(join(tmpdir(), "wit-slug-")));
  mkdirSync(join(root, "main", ".git", "worktrees", "wt"), { recursive: true });
  mkdirSync(join(root, "main", "src", "deep"), { recursive: true });
  mkdirSync(join(root, "wt"), { recursive: true });
  writeFileSync(join(root, "wt", ".git"), `gitdir: ${join(root, "main", ".git", "worktrees", "wt")}\n`);
  mkdirSync(join(root, "plain"));
  mkdirSync(join(root, "odd"));
  writeFileSync(join(root, "odd", ".git"), "not a gitdir line\n");
  assert.equal(projectSlug(join(root, "main", "src", "deep")), slug(join(root, "main")));
  assert.equal(projectSlug(join(root, "wt")), slug(join(root, "main")));
  assert.equal(projectSlug(join(root, "odd")), slug(join(root, "odd")));
  assert.equal(projectSlug(join(root, "plain")), slug(join(root, "plain")), "outside git: the folder itself");
  // One resolver, shared: the store's project (core/paths.ts) and the hook's are the same function's answer, git-free.
  for (const d of [join(root, "main", "src", "deep"), join(root, "wt"), join(root, "odd"), join(root, "plain")]) {
    assert.equal(projectSlug(d), keySlug(checkoutOf(d)), d);
    assert.equal(mainCheckout(d), checkoutOf(d), d);
  }
  assert.equal(slug, keySlug, "paths.ts' slug is the shared one");
  // A project is named by its real path, as git names it: a link to a checkout (macOS's /var is /private/var) is the checkout; a folder that isn't there stays as given.
  symlinkSync(join(root, "main"), join(root, "link"));
  assert.equal(checkoutOf(join(root, "link", "src")), join(root, "main"));
  assert.equal(checkoutOf(join(root, "gone")), join(root, "gone"));
  mkdirSync(join(root, "stale"));
  writeFileSync(join(root, "stale", ".git"), `gitdir: ${join(root, "removed", ".git", "worktrees", "stale")}\n`);
  assert.equal(checkoutOf(join(root, "stale")), join(root, "stale"), "a worktree whose main checkout is gone: the folder, as git said nothing");
  // An injection names the project the hook ran for, or none when it has none.
  const file = join(witHome(), "spend.jsonl");
  setSpendProject(join(root, "wt"));
  recordInjection("UserPromptSubmit", 40);
  setSpendProject(null);
  recordInjection("UserPromptSubmit", 8);
  const last = readFileSync(file, "utf8").trim().split("\n").slice(-2).map((l) => JSON.parse(l));
  assert.deepEqual(last.map((l) => [l.project, l.tokens]), [[slug(join(root, "main")), 10], [undefined, 2]]);
});

// @req BUD-14 BUD-16 BUD-13
test("each window says whether its total is estimated and what it would be if all its untagged spend was the project's; each part carries its row's mark, whether it is tagged and its latest line", () => {
  assert.deepEqual(PARTS.map((p) => [p.id, p.mark, p.tagged]), [["reads", " (counted + ≈)", false], ["inject", " (≈)", true], ["judge", "", true], ["solid", "", true], ["bench", "", true], ["scan", "", true]], "reads first: the popover's rows in order");
  const spend = [line(HOUR / 2, "judge", 0.2, 800, "p"), line(3 * DAY, "bench", 0.6, 9000, "p"), line(5 * DAY, "bench", 0.9, 9000, "p"), line(10 * DAY, "solid", 2.1, 12_000)];
  const o = overhead(NOW, spend, [], null, { project: "p", start: NOW - 40 * DAY });
  assert.deepEqual([o.hour.approx, o.hour.ifAll], [false, null], "a judge alone is counted, and nothing untagged is apart");
  assert.deepEqual([o.month.approx, Math.round(o.month.ifAll! * 100) / 100], [false, 3.8], "1.7 of the project's and 2.1 untagged");
  assert.deepEqual(o.month.parts.map((p) => [p.part, p.mark, p.tagged]), PARTS.map((p) => [p.id, p.mark, p.tagged]));
  assert.deepEqual([o.start.parts.find((p) => p.part === "bench")!.last, o.hour.parts.find((p) => p.part === "bench")!.last], [NOW - 3 * DAY, null], "the latest round, or none in the window");
  const split = overhead(NOW, spend, [{ at: NOW - HOUR / 4, part: "reads", usd: 0.01, count: 1, tokens: 100, est: true }], null, { project: "p", start: NOW - 40 * DAY });
  assert.equal(split.hour.approx, true, "reads split by characters make it an estimate");
  const inject = overhead(NOW, [line(HOUR / 4, "inject", null, 400, "p")], [], { model: "claude-sonnet-4-5", usdPerMTok: 3 }, { project: "p", start: null });
  assert.equal(inject.hour.approx, true, "so does injected context");
});

// @req BUD-14 BUD-16 BUD-12
test("each part declares how its dollars are estimated and whether an unpriced line takes the input price; scoping and the window sum are their own functions, which overhead composes", () => {
  // In PARTS, not by id elsewhere: reads are ≈ only where split by characters, injected context always, and only it is priced at the input price.
  assert.deepEqual(PARTS.map((p) => [p.id, p.approx, p.inputPriced]), [["reads", "est", false], ["inject", "all", true], ["judge", "none", false], ["solid", "none", false], ["bench", "none", false], ["scan", "none", false]]);
  const price = { model: "claude-sonnet-4-5", usdPerMTok: 3 };
  const spend = [line(HOUR, "inject", null, 1_000_000, "p"), line(HOUR, "judge", null, 10, "p"), line(HOUR, "judge", 0.5, 10), line(HOUR, "scan", 0.1, 0, "q")];
  // This project's lines and the untagged ones apart, each with its tokens and price; another project's left out.
  const scoped = scopeSpend(spend, { project: "p", start: null }, price);
  assert.deepEqual(scoped.mine.map((s) => [s.part, s.usd, s.usdEst]), [["inject", 3, true], ["judge", null, false]], "an unpriced judge stays unpriced: only inject takes the input price");
  assert.deepEqual(scoped.untagged.map((s) => [s.part, s.usd]), [["judge", 0.5]]);
  // With no scope every line counts and nothing is apart; with no price injected context stays unpriced.
  const all = scopeSpend(spend, null, null);
  assert.deepEqual([all.mine.length, all.untagged.length, all.mine[0]!.usd], [4, 0, null]);
  // The window sum: a row per part in PARTS' order, its ≈ from the part's own rule, the counted rest apart.
  const sum = sumParts([...scoped.mine, { ...line(HOUR, "reads", 0.2, 50, "p"), tokens: 50, est: true, usdEst: false }, { ...line(HOUR, "reads", 0.3, 50, "p"), tokens: 50, est: false, usdEst: false }]);
  assert.deepEqual(sum.parts.map((p) => [p.part, p.approx]), [["reads", true], ["inject", true], ["judge", false], ["solid", false], ["bench", false], ["scan", false]]);
  assert.deepEqual([Math.round(sum.usd * 100) / 100, Math.round(sum.estUsd * 100) / 100, Math.round(sum.counted * 100) / 100, sum.unpriced, sum.approx], [3.5, 3.2, 0.3, 1, true]);
  assert.deepEqual(overhead(NOW, spend, [], price, { project: "p", start: null }).hour.parts, sumParts(scoped.mine).parts, "overhead's window is the sum of the scoped lines");
});
