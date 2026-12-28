// Discover's judgement, deduped: listings, trust, evidence, needs, Recommendations, trials (DISC-1..4, TRIAL-1..3).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { listing, mergeListings, NO_SIGNALS, normalizeRepo, type Listing } from "../src/improve/discover/listing.ts";
import { EFFORTS, effortOf, gradeListing, GRADES, matchScore, TRUST_CHECKS, trustOf } from "../src/improve/discover/judge.ts";
import { detectLanguages, detectNeeds, type NeedContext, projectFacts } from "../src/improve/discover/needs.ts";
import { candidates, MAX_TRIES, MEASURED_SESSIONS, MEASURED_TASKS, rank, recommend, type RecommendInput, type Scope, worth } from "../src/improve/discover/recommend.ts";
import { NEEDED, NEEDED_SESSIONS } from "../src/analyze/practices.ts";
import { endTrial, readTrials, startTrial, trialView } from "../src/improve/discover/trials.ts";
import { openStore } from "../src/core/store.ts";
import { comparePeriods } from "../src/improve/compare.ts";

const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 5);
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "wit-discover-")));
const saved = process.env.WIT_HOME;
before(() => (process.env.WIT_HOME = join(tmp, "home")));
after(() => {
  if (saved === undefined) delete process.env.WIT_HOME;
  else process.env.WIT_HOME = saved;
  rmSync(tmp, { recursive: true, force: true });
});
const make = (o: Partial<Listing> = {}, signals: Partial<Listing["signals"]> = {}): Listing => ({ ...listing({ id: "plugin:x", kind: "plugin", name: "x", source: "dir", ...o }), signals: { ...NO_SIGNALS, ...signals } });

// @req DISC-2
test("a repository URL is written one way, so the same project listed twice is one", () => {
  assert.equal(normalizeRepo("https://github.com/Obra/Superpowers.git"), "https://github.com/obra/superpowers");
  assert.equal(normalizeRepo("git+https://github.com/a/b/tree/main/x"), "https://github.com/a/b");
  assert.equal(normalizeRepo("git@github.com:a/b.git"), "https://github.com/a/b");
  assert.equal(normalizeRepo("https://gitlab.com/A/b"), "https://gitlab.com/A/b");
  assert.equal(normalizeRepo("https://codeberg.org/a/b.git/"), "https://codeberg.org/a/b");
  for (const bad of ["not a url", "", null, 3]) assert.equal(normalizeRepo(bad), null);
});

// @req DISC-2
test("listings of one tool from several catalogs merge, keeping what each knows; a warning sign from any source wins", () => {
  const plugin = (o: Partial<Parameters<typeof listing>[0]>) => listing({ id: "plugin:sp", kind: "plugin", name: "Superpowers", source: "dir", ...o });
  const a = plugin({ summary: "Core skills", repository: "https://github.com/obra/sp", signals: { reviewed: true, updatedAt: 10, stars: 5, archived: false, remote: false } });
  const b = plugin({ name: "superpowers", source: "market", keywords: ["tdd"], install: ["i"], uninstall: ["u"], toolId: "plugin:sp", publisher: "obra", homepage: "h", npm: null, signals: { reviewed: false, pinned: true, updatedAt: 20, stars: 3, archived: true, secrets: ["A"], license: "MIT", remote: true, downloadsMonthly: 7 } });
  const c = plugin({ source: "third", install: ["other"], signals: { secrets: ["A", "B"] } });
  const [m, ...rest] = mergeListings([[a], [b], [c]]);
  assert.equal(rest.length, 0);
  assert.deepEqual([m!.sources, m!.summary, m!.keywords, m!.install, m!.uninstall, m!.toolId, m!.publisher, m!.homepage], [["dir", "market", "third"], "Core skills", ["tdd"], ["i"], ["u"], "plugin:sp", "obra", "h"]);
  assert.deepEqual(m!.signals, { reviewed: true, verifiedPublisher: null, pinned: true, license: "MIT", updatedAt: 20, archived: true, downloadsMonthly: 7, stars: 5, remote: true, secrets: ["A", "B"] });
  const npmA = listing({ id: "mcp:io.x/fs", kind: "mcp", name: "io.x/fs", source: "registry", npm: "@x/fs", signals: { secrets: ["X"] } });
  const npmB = listing({ id: "mcp:npm:@x/fs", kind: "mcp", name: "@x/fs", source: "npm", npm: "@x/fs", summary: "files" });
  assert.deepEqual(mergeListings([[npmA], [npmB]]).map((l) => [l.id, l.summary, l.signals.secrets]), [["mcp:io.x/fs", "files", ["X"]]], "the same npm package");
  assert.equal(mergeListings([[make()], [make()]])[0]!.signals.secrets, null, "no source says");
  const r1 = plugin({ id: "plugin:r", name: "Review", repository: "https://github.com/a/r" }), r2 = plugin({ id: "plugin:r", name: "review", repository: "https://github.com/b/r" });
  assert.equal(mergeListings([[r1], [r2]]).length, 2, "same name, different repositories");
  assert.equal(mergeListings([[listing({ id: "plugin:codex", kind: "plugin", name: "Codex", source: "d" })], [listing({ id: "product:codex", kind: "product", name: "Codex", source: "b" })]]).length, 2);
});

// @req DISC-3
test("trust is the weighted share of checks passed; what no source says is unknown, not passed", () => {
  const best = make({ repository: "https://github.com/a/x" }, { reviewed: true, verifiedPublisher: true, pinned: true, license: "MIT", updatedAt: NOW - DAY, archived: false, remote: false, secrets: [] });
  assert.deepEqual([trustOf(best, NOW).score, trustOf(best, NOW).known], [100, TRUST_CHECKS.length]);
  const unknown = trustOf(make(), NOW);
  assert.deepEqual([unknown.score, unknown.known, unknown.checks.find((c) => c.id === "source")!.status], [0, 1, "fail"]);
  const risky = trustOf(make({ repository: "r" }, { reviewed: false, archived: true, remote: true, secrets: ["K"], license: "UNLICENSED", updatedAt: NOW - 400 * DAY }), NOW);
  assert.deepEqual(Object.fromEntries(risky.checks.map((c) => [c.id, c.status])), { reviewed: "fail", publisher: "unknown", pinned: "unknown", source: "pass", license: "fail", maintained: "fail", active: "fail", local: "fail", secrets: "fail" });
  assert.equal(trustOf(make({ kind: "product" }), NOW).checks.find((c) => c.id === "source")!.status, "unknown", "a closed product's source isn't a warning sign");
});

// @req DISC-3
test("evidence grades, switching effort and how well a listing fits a need", () => {
  assert.deepEqual(GRADES.map((g) => g.grade), ["A", "B", "C", "D"]);
  assert.equal(gradeListing(make({}, { reviewed: true }), NOW).grade, "C");
  assert.equal(gradeListing(make({}, { downloadsMonthly: 5000, updatedAt: NOW - DAY }), NOW).grade, "C");
  assert.equal(gradeListing(make({}, { stars: 300, updatedAt: NOW - DAY }), NOW).grade, "C");
  assert.equal(gradeListing(make({}, { stars: 300, updatedAt: NOW - 400 * DAY }), NOW).grade, "D", "not kept up");
  assert.match(gradeListing(make({}, { reviewed: true, archived: true }), NOW).basis, /Archived/);
  assert.match(gradeListing(make({}, { downloadsMonthly: 5000, stars: 300, reviewed: true, updatedAt: NOW }), NOW).basis, /reviewed before listing, 5,000 downloads a month, 300 stars/);
  assert.match(gradeListing(make({}, { stars: 3 }), NOW).basis, /Only its own description/);
  assert.deepEqual(EFFORTS.map((e) => e.id), ["minute", "hour", "day", "days"]);
  assert.deepEqual([effortOf(make()), effortOf(make({ kind: "mcp" }, { secrets: [] })), effortOf(make({ kind: "mcp" }, { secrets: ["K"] })), effortOf(make({ kind: "product" }))], ["minute", "minute", "hour", "days"]);
  const lsp = [["lsp", "language server"], ["typescript"]];
  assert.equal(matchScore(make({ name: "typescript-lsp", summary: "TypeScript language server" }), lsp), 6);
  assert.equal(matchScore(make({ name: "pyright-lsp", summary: "Python language server" }), lsp), 0);
  assert.equal(matchScore(make({ name: "pay", keywords: ["stripe"] }), [["stripe"]]), 2);
  assert.equal(matchScore(make({ summary: "Works with Stripe" }), [["stripe"]]), 1);
  assert.equal(matchScore(make({ summary: "the stripes" }), [["stripe"]]), 0, "whole words only");
});

// @req DISC-4
test("a project's facts: its top folder, its packages and its git remote's host", () => {
  const root = join(tmp, "facts");
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { react: "1", typescript: "5" } }));
  writeFileSync(join(root, "tsconfig.json"), "{}");
  writeFileSync(join(root, "requirements.txt"), "Django==5\n# comment\n\n");
  writeFileSync(join(root, "go.mod"), "module x\nrequire github.com/lib/pq v1.0.0\nrequire (\n\tgithub.com/a/b v2\n)\n");
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["remote", "add", "origin", "git@github.com:me/app.git"], { cwd: root });
  const f = projectFacts(root);
  assert.deepEqual([...f.dependencies].sort(), ["django", "github.com/a/b", "github.com/lib/pq", "react", "typescript"]);
  assert.equal(f.remoteHost, "github.com");
  assert.deepEqual(detectLanguages(f).map((l) => l.id), ["typescript", "python", "go"], "TypeScript covers JavaScript");
  writeFileSync(join(root, "package.json"), "{ not json");
  assert.equal(projectFacts(root).dependencies.has("react"), false);
  const none = projectFacts(join(tmp, "missing"));
  assert.deepEqual([none.files.size, none.dependencies.size, none.remoteHost], [0, 0, null]);
  assert.deepEqual(detectLanguages({ files: new Set(["package.json"]), dependencies: new Set(), remoteHost: null }).map((l) => l.id), ["javascript"]);
});

const ctx = (o: Partial<NeedContext> = {}): NeedContext => ({
  facts: { files: new Set(["tsconfig.json"]), dependencies: new Set(["react"]), remoteHost: "gitlab.com" },
  installed: [], listings: [], reads: 80, aiCommits: 6, testFirst: { value: 0.4, target: 0.8 }, cache: { rate: 0.2, tokens: 2_000_000 }, standing: { tokens: 0, replies: 0 }, days: 30, ...o,
});

// @req DISC-4
test("needs come from the project's own data, each with its evidence; one an installed tool meets isn't raised", () => {
  const ids = (c: NeedContext) => detectNeeds(c).map((n) => n.id);
  assert.deepEqual(ids(ctx()), ["language-server:typescript", "tdd", "code-review", "code-host:gitlab", "browser-tests", "cache"]);
  assert.match(detectNeeds(ctx())[0]!.evidence, /read and searched files 80 times in the last 30 days/);
  assert.deepEqual(ids(ctx({ reads: 10, testFirst: { value: 0.9, target: 0.8 }, aiCommits: 1, facts: { files: new Set(), dependencies: new Set(["react", "playwright"]), remoteHost: "example.org" }, cache: { rate: 0.7, tokens: 9e6 } })), []);
  assert.deepEqual(ids(ctx({ testFirst: { value: null, target: 0.8 }, cache: null, facts: { files: new Set(), dependencies: new Set(), remoteHost: null } })), ["code-review"]);
  assert.deepEqual(ids(ctx({ cache: { rate: 0.1, tokens: 10 } })).includes("cache"), false, "too little to matter");
  const met = ctx({ installed: [{ id: "plugin:tdd-guard", label: "tdd-guard" }, { id: "plugin:rev", label: "rev" }], listings: [make({ toolId: "plugin:rev", name: "rev", summary: "Code review for pull requests" })] });
  assert.deepEqual(ids(met).includes("tdd") || ids(met).includes("code-review"), false, "met by name, or by its listing");
});

// @req DISC-4
test("the services a project depends on (database, payments, deployment, monitoring) and heavy standing context are needs too", () => {
  const ids = (c: NeedContext) => detectNeeds(c).map((n) => n.id);
  const facts = { files: new Set(["vercel.json", "Dockerfile"]), dependencies: new Set(["pg", "@stripe/stripe-js", "@sentry/node", "github.com/jackc/pgx/v5"]), remoteHost: null };
  const base = { reads: 0, aiCommits: 0, testFirst: { value: null, target: 0.8 }, cache: null };
  assert.deepEqual(ids(ctx({ ...base, facts })), ["service:postgres", "service:stripe", "service:sentry", "service:docker", "service:vercel"]);
  const pg = detectNeeds(ctx({ ...base, facts })).find((n) => n.id === "service:postgres")!;
  assert.match(pg.evidence, /depends on PostgreSQL \(pg\)/);
  assert.match(pg.label, /PostgreSQL/);
  assert.deepEqual(pg.terms, [["postgres", "postgresql"]]);
  assert.match(detectNeeds(ctx({ ...base, facts })).find((n) => n.id === "service:vercel")!.evidence, /vercel\.json/);
  assert.deepEqual(ids(ctx({ ...base, facts, installed: [{ id: "mcp:postgres", label: "postgres" }] })).includes("service:postgres"), false, "a tool for it is installed");
  assert.deepEqual(ids(ctx({ ...base, facts: { files: new Set(), dependencies: new Set(["pgx"]), remoteHost: null } })), [], "a name that only starts like one isn't one");
  const heavy = ctx({ ...base, facts: { files: new Set(), dependencies: new Set(), remoteHost: null }, standing: { tokens: 12_500, replies: 900 } });
  assert.deepEqual(ids(heavy), ["context"]);
  assert.match(detectNeeds(heavy)[0]!.evidence, /about 12,500 tokens into every session before you type, re-read on each of the 900 replies in the last 30 days/);
  assert.deepEqual(ids({ ...heavy, standing: { tokens: 9_999, replies: 900 } }), [], "under 10,000 tokens");
  assert.deepEqual(ids({ ...heavy, standing: { tokens: 50_000, replies: 0 } }), [], "no replies, nothing re-read");
});

const compared = (verdict: string, o: Record<string, unknown> = {}, k: [number, number] = [8, 8]) => {
  const c = comparePeriods(openStore(":memory:"), NOW, NOW - DAY, NOW);
  const m = c.metrics.map((x) => (x.id === "costPerPrompt" ? { ...x, delta: -0.01, lo: -0.02, hi: -0.005, kA: k[0], kB: k[1] } : x));
  return { ...c, verdict, label: verdict, metrics: m, unitsA: k[0], unitsB: k[1], ...o } as RecommendInput["tools"][number]["compared"];
};
/** 1,000 prompts in 30 days that cost $100: a month of them, and their spend. */
const scope = (o: Partial<Scope> = {}): Scope => ({ prompts: 1000, spend: 100, days: 30, ...o });
const TASKS = { a: 10, b: 10 };
const input = (o: Partial<RecommendInput> = {}): RecommendInput => ({
  now: NOW, days: 30, idle: [], tools: [], products: [], needs: [], listings: [], installed: new Set(), trials: [], ...o,
});

// @req DISC-1
test("a comparison's cost per prompt becomes dollars a month, with its range", () => {
  assert.deepEqual(worth(compared("helping"), 1, scope()), { monthly: 10, low: 5, high: 20, capped: false });
  assert.deepEqual(worth(compared("hurting"), -1, scope()), { monthly: -10, low: -20, high: -5, capped: false });
  assert.deepEqual(worth(compared("helping"), 1, scope({ prompts: 500, days: 15 })), { monthly: 10, low: 5, high: 20, capped: false }, "scaled to 30 days");
  assert.deepEqual(worth(compared("helping"), 1, scope({ prompts: 0 })), { monthly: null, low: null, high: null, capped: false });
  assert.deepEqual(worth(compared("helping"), 1, scope({ days: 0 })).monthly, null);
  const none = compared("early");
  none.metrics = none.metrics.map((x) => ({ ...x, delta: null }));
  assert.deepEqual(worth(none, 1, scope()).monthly, null);
});

// @req DISC-9
test("a value never exceeds what the compared sessions cost a month, and with no cost interval it is not known yet", () => {
  assert.deepEqual(worth(compared("helping"), 1, scope({ spend: 12 })), { monthly: 10, low: 5, high: 12, capped: true }, "the high end is capped at $12 a month");
  assert.deepEqual(worth(compared("helping"), 1, scope({ spend: 4, days: 15, prompts: 500 })), { monthly: 8, low: 5, high: 8, capped: true }, "spend is scaled to a month too");
  assert.deepEqual(worth(compared("hurting"), -1, scope({ spend: 1 })), { monthly: -10, low: -20, high: -5, capped: false }, "a cost increase is not capped");
  const noInterval = compared("helping");
  noInterval.metrics = noInterval.metrics.map((x) => ({ ...x, lo: null, hi: null }));
  assert.deepEqual(worth(noInterval, 1, scope()), { monthly: null, low: null, high: null, capped: false }, "never a point estimate without an interval");
  assert.deepEqual(worth(compared("helping"), 1, scope({ spend: null })).monthly, null, "unpriced sessions: nothing to cap at, so not known");
  const recs = recommend(input({
    products: [{ family: "codex", label: "Codex CLI", main: "Claude Code", compared: compared("helping"), scope: scope({ spend: 12 }), tasks: TASKS }],
    tools: [{ id: "mcp:a", label: "a", compared: noInterval, scope: scope() }],
  }));
  const by = Object.fromEntries(recs.map((r) => [r.id, r]));
  assert.deepEqual([by["switch:codex"]!.value.high, by["keep:mcp:a"]!.value.monthly], [12, null]);
  assert.match(by["switch:codex"]!.value.basis, /Capped at what those sessions cost a month \(\$12\.00\)\./);
  assert.match(by["keep:mcp:a"]!.value.basis, /Not known yet: no cost interval/);
});

// @req DISC-10
test("the monthly figure counts only the prompts of the sessions compared, not the whole project's", () => {
  const recs = recommend(input({
    products: [{ family: "codex", label: "Codex CLI", main: "Claude Code", compared: compared("helping"), scope: scope({ prompts: 200, spend: 50 }), tasks: TASKS }],
    tools: [{ id: "mcp:a", label: "a", compared: compared("helping"), scope: scope({ prompts: 100, spend: 50, days: 10 }) }],
  }));
  const by = Object.fromEntries(recs.map((r) => [r.id, r]));
  assert.deepEqual([by["switch:codex"]!.value.monthly, by["keep:mcp:a"]!.value.monthly], [2, 3], "$0.01 a prompt × 200 a month; × 100 in 10 days = 300 a month");
  assert.match(by["switch:codex"]!.value.basis, /if your Claude Code prompts cost what they do in Codex CLI/);
});

// @req DISC-11
test("measured here (A) takes 8 sessions and 10 tasks a side, side by side; thinner evidence or before/after is weaker", () => {
  const sw = (k: [number, number], tasks = TASKS) => recommend(input({ products: [{ family: "codex", label: "Codex CLI", main: "Claude Code", compared: compared("helping", {}, k), scope: scope(), tasks }] }))[0]!.evidence;
  assert.equal(sw([8, 8]).grade, "A");
  assert.equal(sw([5, 5]).grade, "B", "five sessions a side cannot be A");
  assert.equal(sw([8, 7]).grade, "B");
  assert.equal(sw([8, 8], { a: 10, b: 9 }).grade, "B", "nine tasks on one side");
  assert.match(sw([5, 5]).basis, /Measured here needs at least 8 sessions and 10 tasks a side/);
  assert.deepEqual([MEASURED_SESSIONS, MEASURED_TASKS], [NEEDED_SESSIONS, NEEDED], "the same bar as Practices");
  const ba = recommend(input({ tools: [{ id: "mcp:a", label: "a", compared: compared("helping", {}, [40, 40]), scope: scope() }] }))[0]!.evidence;
  assert.deepEqual([ba.grade, ba.label], ["B", "Tried here · weaker evidence"], "before/after never grades A, however many sessions");
  assert.match(ba.basis, /different periods/);
});

// @req DISC-1
test("Recommendations: remove, keep, reconsider, switch and try, ranked by evidence, then value, trust and effort", () => {
  const need = { id: "code-review", label: "A review step", evidence: "6 AI commits.", topics: ["review"], terms: [["review"]] };
  const good = make({ id: "plugin:rev", name: "review", toolId: "plugin:rev", repository: "https://github.com/a/r", install: ["claude plugin install review"], uninstall: ["claude plugin uninstall review"] }, { reviewed: true, license: "MIT" });
  const weak = make({ id: "mcp:rev2", kind: "mcp", name: "review-bot", toolId: "mcp:rev2" }, { secrets: ["KEY"] });
  const product = make({ id: "product:x", kind: "product", name: "review product" });
  const mixed = compared("none", { mixed: true, gains: ["Cost per prompt"], losses: ["Tool calls that fail"] });
  const recs = recommend(input({
    idle: [{ id: "unused-skills", title: "2 skills never loaded", why: "x, y", steps: ["Delete them"], tools: [{ kind: "skill", name: "x" }, { kind: "skill", name: "y" }] }],
    tools: [{ id: "mcp:a", label: "a", compared: compared("helping") }, { id: "mcp:b", label: "b", compared: compared("hurting") }, { id: "skill:c", label: "c", compared: mixed }, { id: "skill:d", label: "d", compared: compared("none") }, { id: "plugin:rev", label: "rev", compared: compared("hurting") }, { id: "mcp:t", label: "t", compared: compared("helping") }].map((t) => ({ ...t, scope: scope() })),
    products: [{ family: "codex", label: "Codex CLI", main: "Claude Code", compared: compared("helping") }, { family: "aider", label: "Aider", main: "Claude Code", compared: mixed }, { family: "cursor", label: "Cursor", main: "Claude Code", compared: compared("hurting") }].map((x) => ({ ...x, scope: scope(), tasks: TASKS })),
    needs: [need, { ...need, id: "again" }], listings: [weak, good, product, make({ id: "product:codex", kind: "product", name: "Codex", toolId: "product:codex" })],
    trials: [{ id: 3, listing: "plugin:rev", toolId: "mcp:t", endedAt: null }, { id: 1, listing: "mcp:rev2", toolId: "mcp:rev2", endedAt: 5 }],
  }));
  assert.deepEqual(recs.map((r) => r.id), ["switch:aider", "switch:codex", "remove:unused-skills", "keep:mcp:a", "reconsider:mcp:b", "reconsider:skill:c", "reconsider:plugin:rev", "try:plugin:rev", "try:mcp:rev2"], "side by side (A) before before/after (B)");
  assert.deepEqual(recs.map((r) => r.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(recs.find((r) => r.id === "remove:unused-skills")!.tools, [{ kind: "skill", name: "x" }, { kind: "skill", name: "y" }], "a removal names the tools it takes out (PRAC-39's candidates)");
  const by = Object.fromEntries(recs.map((r) => [r.id, r]));
  assert.deepEqual([by["keep:mcp:a"]!.value.monthly, by["reconsider:mcp:b"]!.value.monthly], [10, -10]);
  assert.match(by["reconsider:skill:c"]!.why, /better on Cost per prompt; worse on Tool calls that fail/);
  assert.deepEqual(by["reconsider:plugin:rev"]!.switching.steps, ["claude plugin uninstall review"], "its listing's own steps");
  assert.deepEqual(by["reconsider:mcp:b"]!.switching.steps, ["Take b out of where it's set up"]);
  assert.equal(by["switch:codex"]!.listing!.id, "product:codex");
  assert.match(by["switch:aider"]!.why, /Against Claude Code: none \(better on/);
  assert.deepEqual([by["try:plugin:rev"]!.trial, by["try:mcp:rev2"]!.trial, by["try:mcp:rev2"]!.switching.label], [3, null, "an hour"]);
  assert.deepEqual([by["try:plugin:rev"]!.evidence.grade, by["try:plugin:rev"]!.trust!.score > by["try:mcp:rev2"]!.trust!.score], ["C", true]);
  assert.ok(!recs.some((r) => r.id.includes("product:x")), "products are compared, not tried");
  const many = Array.from({ length: 12 }, (_, i) => make({ id: `plugin:r${i}`, name: `tool n${i % 6} ${i}` }));
  const needs = Array.from({ length: 6 }, (_, i) => ({ ...need, id: `n${i}`, terms: [[`n${i}`]] }));
  assert.equal(recommend(input({ needs, listings: many })).length, MAX_TRIES);
  assert.deepEqual(candidates(need, [good, weak], new Set(["plugin:rev"]), NOW).map((l) => l.id), ["mcp:rev2"], "installed ones aren't candidates");
  const tie = (title: string, monthly: number | null, high: number | null) => ({ ...by["keep:mcp:a"]!, title, value: { monthly, low: null, high, basis: "" } });
  assert.deepEqual(rank([tie("b", null, null), tie("a", null, null), tie("c", null, 5)]).map((r) => r.title), ["c", "a", "b"]);
});

// @req TRIAL-1
test("a trial is started once per tool and project, and ended only with keep or revert", () => {
  const l = make({ id: "plugin:rev", name: "review", toolId: "plugin:rev" });
  assert.deepEqual(readTrials(), []);
  const t = startTrial("/p", l, NOW);
  assert.deepEqual([t.id, startTrial("/p", l, NOW + 1).id, startTrial("/q", l, NOW).id], [1, 1, 2]);
  assert.throws(() => endTrial(1, "maybe", NOW), /keep or revert/);
  assert.throws(() => endTrial(9, "keep", NOW), /No open trial #9/);
  assert.deepEqual(endTrial(1, "keep", NOW + DAY).decision, "keep");
  assert.throws(() => endTrial(1, "revert", NOW), /No open trial #1/);
  assert.equal(startTrial("/p", l, NOW + 2 * DAY).id, 3, "a new trial once the last ended");
  writeFileSync(join(tmp, "home", "trials.json"), '{"not":"a list"}');
  assert.deepEqual(readTrials(), []);
});

// @req TRIAL-4
test("a running trial shows the comparison so far, each measure before and since with its change and interval, not yet clear until it clears zero; ending one saves its verdict and figures, read back once ended", () => {
  const db = openStore(":memory:");
  const add = db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached, product) values (?, ?, ?, 'claude-sonnet-4-5', ?, 100, 0, 'claude-code')");
  const ask = db.prepare("insert into prompts (session, at, text, product) values (?, ?, 'x', 'claude-code')");
  const T0 = NOW - 20 * DAY;
  for (let i = 0; i < 16; i++) {
    const at = T0 + (i - 8) * DAY, s = `s${i}`;
    add.run(s, `${s}m`, at, i < 8 ? 9000 : 1000);
    ask.run(s, at);
  }
  const ev = [{ at: T0, kind: "added" as const, id: "plugin:rev", label: "rev", detail: null }];
  const base = { id: 1, root: "/p", listing: "plugin:rev", name: "review", toolId: "plugin:rev", startedAt: T0 - DAY, endedAt: null, decision: null } as const;
  const running = trialView(base, db, ev, T0 + 2 * DAY);
  assert.deepEqual([running.status, running.day], ["running", 3], "its day since it arrived");
  assert.deepEqual([running.days, running.minSessions], [14, 5], "the trial's rules, sent so no page restates them");
  assert.deepEqual([trialView(base, db, [], NOW).days, trialView(base, db, [], NOW).minSessions], [14, 5], "a waiting trial too");
  const cost = running.rows.find((r) => r.name === "Cost per prompt")!;
  assert.deepEqual([cost.unit, cost.before! > cost.since!, cost.change! < 0, cost.clear, cost.label], ["usd", true, true, false, "not yet clear"], "3 sessions since: too few to clear zero");
  assert.ok(running.rows.length >= 3 && running.rows.every((r) => "lo" in r && "hi" in r));
  const ready = trialView(base, db, ev, NOW);
  assert.ok(ready.rows.some((r) => r.clear && r.label !== "not yet clear"), "a measure that clears zero says so");
  // Ending saves the verdict as it stood and its figures, and an ended trial reads them back.
  const l = make({ id: "plugin:rev", name: "review", toolId: "plugin:rev" });
  const t = startTrial("/v", l, T0 - DAY);
  const ended = endTrial(t.id, "keep", NOW, { verdict: ready.verdict, rows: ready.rows });
  assert.deepEqual([ended.decision, ended.verdict, ended.rows], ["keep", ready.verdict, ready.rows]);
  const back = trialView(readTrials().find((x) => x.id === t.id)!, db, [], NOW);
  assert.deepEqual([back.status, back.verdict, back.rows], ["ended", ready.verdict, ready.rows]);
  // Ended with nothing judged yet: no verdict, no figures.
  const u = startTrial("/w", l, NOW);
  assert.deepEqual([endTrial(u.id, "revert", NOW).verdict, trialView(readTrials().find((x) => x.id === u.id)!, db, [], NOW).rows], [null, []]);
});

// @req TRIAL-2 TRIAL-3
test("a trial waits for its tool to arrive, runs, then is judged before and after through the compare engine", () => {
  const db = openStore(":memory:");
  const add = db.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached, product) values (?, ?, ?, 'claude-sonnet-4-5', ?, 100, 0, 'claude-code')");
  const ask = db.prepare("insert into prompts (session, at, text, product) values (?, ?, 'x', 'claude-code')");
  const T0 = NOW - 20 * DAY;
  for (let i = 0; i < 16; i++) {
    const at = T0 + (i - 8) * DAY, s = `s${i}`;
    add.run(s, `${s}m`, at, i < 8 ? 9000 : 1000);
    ask.run(s, at);
  }
  const base = { id: 1, root: "/p", listing: "plugin:rev", name: "review", toolId: "plugin:rev", startedAt: T0 - DAY, endedAt: null, decision: null } as const;
  const ev = (at: number, id = "plugin:rev", kind: "added" | "first-use" | "removed" = "added") => ({ at, kind, id, label: id.slice(7), detail: null });
  assert.equal(trialView({ ...base, endedAt: NOW, decision: "keep" }, db, [], NOW).status, "ended");
  assert.equal(trialView(base, db, [ev(T0 - 5 * DAY)], NOW).status, "waiting", "it arrived before the trial started");
  assert.equal(trialView(base, db, [ev(T0, "plugin:rev", "removed")], NOW).status, "waiting");
  const running = trialView(base, db, [ev(T0)], T0 + 2 * DAY);
  assert.deepEqual([running.status, running.sessions], ["running", { before: 8, since: 3 }]);
  const ready = trialView(base, db, [ev(T0 + DAY, "skill:other", "first-use"), ev(T0)], NOW);
  assert.deepEqual([ready.status, ready.arrived!.at, ready.verdict!.advice], ["ready", T0, "keep"]);
  assert.match(ready.verdict!.headline, /^Helping since it arrived \(Cost per prompt, Tokens per prompt\)/);
  const other = trialView({ ...base, toolId: null }, db, [ev(T0, "plugin:else")], NOW);
  assert.equal(other.arrived!.id, "plugin:else", "with no tool id, the first thing added since");
  const flat = openStore(":memory:");
  const fa = flat.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached, product) values (?, ?, ?, 'claude-sonnet-4-5', 1000, 100, 0, 'claude-code')");
  for (let i = 0; i < 12; i++) fa.run(`f${i}`, `f${i}m`, T0 + (i - 6) * DAY);
  assert.equal(trialView(base, flat, [ev(T0)], NOW).verdict!.advice, "inconclusive");
  assert.match(trialView(base, flat, [ev(T0)], NOW).verdict!.headline, /No measurable difference/);
  const store = (before: [number, number], since: [number, number]) => {
    const d = openStore(":memory:");
    const ins = d.prepare("insert into usage (session, message_id, at, model, tokens_in, tokens_out, tokens_cached, product) values (?, ?, ?, 'claude-sonnet-4-5', ?, 100, ?, 'claude-code')");
    const pr = d.prepare("insert into prompts (session, at, text, product) values (?, ?, 'x', 'claude-code')");
    for (let i = 0; i < 16; i++) {
      const [fresh, cached] = i < 8 ? before : since;
      ins.run(`m${i}`, `m${i}m`, T0 + (i - 8) * DAY, fresh, cached);
      pr.run(`m${i}`, T0 + (i - 8) * DAY);
    }
    return d;
  };
  const worse = trialView(base, store([1000, 0], [9000, 0]), [ev(T0)], NOW);
  assert.deepEqual([worse.verdict!.advice, worse.verdict!.headline], ["revert", "Hurting since it arrived (Cost per prompt, Tokens per prompt)."]);
  const mixed = trialView(base, store([9000, 9000], [1000, 0]), [ev(T0)], NOW);
  assert.deepEqual([mixed.verdict!.advice, mixed.verdict!.headline], ["inconclusive", "Mixed: better on Cost per prompt, Tokens per prompt; worse on Input served from cache."]);
});
