/**
 * Discover, Scan, trials and benchmarks over the API (DISC-1..6, TRIAL-1..3, BENCH-1..6). Discover
 * reads this machine and the last scan's cache only; Scan is the one thing that asks the network,
 * and only as the page's same-origin POST or `wit scan`. Trials and benchmark runs change state, so
 * they are POST-only too and never reach MCP; over MCP the benchmark plan and rounds are a read.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { budgetStatus } from "../core/budget.js";
import { claudeHome, slug, witHome } from "../core/paths.js";
import { detectProducts } from "../collect/inventory.js";
import { productLabel } from "../collect/products/port.js";
import { toolset } from "../collect/snapshots.js";
import { catalogOf, freshness, readScan, scan } from "../collect/scan/catalog.js";
import {             httpGet } from "../collect/scan/net.js";
import { githubFacts, marketplaceListings, productListings, SCAN_SOURCES } from "../collect/scan/sources.js";
import { byProduct,                      } from "../analyze/products.js";
import { keptTargets } from "../analyze/targets.js";
import { firstUse, whatChanged } from "../analyze/timeline.js";
import { comparePeriods, compareProducts } from "../improve/compare.js";
import {              } from "../improve/discover/listing.js";
import { detectNeeds, projectFacts,           } from "../improve/discover/needs.js";
import { candidates, recommend,            } from "../improve/discover/recommend.js";
import { endTrial, readTrials, startTrial, trialView,            } from "../improve/discover/trials.js";
import { BENCH_PRODUCTS, RUNNERS } from "../improve/bench/runners.js";
import { benchResults, planBench, readRounds, runBench } from "../improve/bench/run.js";
import { gitSandbox, nodeRunner,                    } from "../improve/bench/sandbox.js";
import { loadSuite } from "../improve/bench/suite.js";
import { improvements } from "./improvements.js";
                                                  
import { daysOf } from "./tools.js";

const DAY = 86_400_000;
const READS = ["Read", "Grep", "Glob"];
const TOOL_KINDS = /^(mcp|skill|agent|plugin):/;
/** Tools compared before and after they arrived, newest first. */
export const TOOLS_COMPARED = 5;

/** Plugins installed for this user: plugin:<name>. */
function installedPluginIds(home        )           {
  try {
    return Object.keys(JSON.parse(readFileSync(join(home, "plugins", "installed_plugins.json"), "utf8")).plugins ?? {}).map((k) => `plugin:${k.split("@")[0]}`);
  } catch {
    return [];
  }
}

/** Everything set up or in use here, by the ids listings use. */
function installed(p         , home        ) {
  const items = [
    ...toolset(p.def, detectProducts(p.root)).map((i) => ({ id: i.id, label: i.label })),
    ...installedPluginIds(home).map((id) => ({ id, label: id.slice(7) })),
    ...firstUse(p.db).filter((f) => f.id.startsWith("mcp:")).map((f) => ({ id: f.id, label: f.label })),
  ];
  return [...new Map(items.map((i) => [i.id, i])).values()];
}

/** The prompts and spend of some products' sessions over `days`: what a month's value is scoped to and capped at. */
const scopeOf = (rows                   , days        )        => ({
  prompts: rows.reduce((n, r) => n + r.prompts, 0),
  spend: rows.some((r) => r.cost !== null) ? rows.reduce((n, r) => n + (r.cost ?? 0), 0) : null,
  days,
});

/** A need as the page shows it: its candidates counted, and the open trial of one of them (in trial), or null. */
const needView = ({ terms: _t, topics: _p, ...n }      , fits           , trials         ) => ({
  ...n,
  candidates: fits.length,
  trial: trials.find((t) => t.endedAt === null && fits.some((l) => l.id === t.listing))?.id ?? null,
});

export const localListings = (home = claudeHome())              => [productListings(), marketplaceListings(home)];

/** Discover's report: needs, ranked Recommendations and trials, from this machine and the cached scan. */
export function discoverView(p         , input                         , now        , home = claudeHome(), found            = []) {
  const days = daysOf(input);
  const from = now - days * DAY;
  const q = { from, to: now };
  const scanned = readScan();
  const listings = catalogOf([...localListings(home), found], scanned);
  const tools = installed(p, home);
  const ids = new Set(tools.map((t) => t.id));
  const reads = (p.db.prepare(`select count(*) as n from runs where kind = 'tool' and name in (${READS.map((r) => `'${r}'`).join(", ")}) and started_at >= :from and started_at <= :to`).get(q)                 ).n;
  const aiCommits = (p.db.prepare("select count(*) as n from commits where ai = 1 and at >= :from and at <= :to").get(q)                 ).n;
  const u = p.db.prepare("select coalesce(sum(tokens_in), 0) as fresh, coalesce(sum(tokens_cached), 0) as cached, coalesce(sum(tokens_in + tokens_out + tokens_cached), 0) as tokens, count(*) as replies from usage where at >= :from and at <= :to").get(q)                                                                      ;
  const tf = keptTargets(p.db, p.root, now, days).targets.find((t) => t.id === "tdd_test_first") ;
  const needs = detectNeeds({
    facts: projectFacts(p.root), installed: tools, listings, reads, aiCommits, days,
    testFirst: tf,
    cache: u.fresh + u.cached ? { rate: u.cached / (u.fresh + u.cached), tokens: u.tokens } : null,
    standing: { tokens: detectProducts(p.root).filter((f) => f.family === "claude-code").reduce((n, f) => n + f.standingTokens, 0), replies: u.replies },
  });
  const events = whatChanged(p.db);
  const arrived = events.filter((e) => (e.kind === "added" || e.kind === "first-use") && TOOL_KINDS.test(e.id) && e.at >= from).slice(0, TOOLS_COMPARED);
  const active = byProduct(p.db, from, now);
  const trials = readTrials().filter((t) => t.root === p.root);
  const recommendations = recommend({
    now, days,
    idle: improvements(p, now).filter((i) => /^(idle-product-|unused-skills|unused-agents)/.test(i.id)).map((i) => ({ id: i.id, title: i.title, why: i.evidence, steps: [i.how], tools: i.items ?? [] })),
    // A tool's value counts the sessions since it arrived (at least a day's worth); a switch's, the busiest product's.
    tools: arrived.map((e) => ({ id: e.id, label: e.label, compared: comparePeriods(p.db, e.at, e.at - Math.max(14 * DAY, now - e.at), now), scope: scopeOf(byProduct(p.db, e.at, now), Math.max(1, (now - e.at) / DAY)) })),
    products: active.slice(1).map((a) => ({
      family: a.family, label: productLabel(a.family), main: productLabel(active[0] .family), compared: { at: from, ...compareProducts(p.db, active[0] .family, a.family, from, now) },
      scope: scopeOf([active[0] ], days), tasks: { a: active[0] .prompts, b: a.prompts },
    })),
    needs, listings, installed: ids, trials,
  });
  const topics = [...new Set(needs.flatMap((n) => n.topics))];
  return {
    days,
    catalog: { ...freshness(scanned, now, topics), sources: scanned?.sources ?? [], listings: listings.length, requests: scanned?.requests ?? 0 },
    topics,
    needs: needs.map((n) => needView(n, candidates(n, listings, ids, now), trials)),
    recommendations,
    trials: trials.map((t) => trialView(t, p.db, events, now)),
    openTrials: trials.filter((t) => t.endedAt === null).length,
  };
}

// ---------------------------------------------------------------- scan: the network, only when asked

                             
               
 
let wiring             = { fetch: globalThis.fetch                     };
/** Tests swap the network out; called with nothing, it puts the real one back. */
export function setScanWiring(w             = { fetch: globalThis.fetch                     }) {
  wiring = w;
}

/** Asks the registries about this project's topics and the best candidates' repositories, then judges again. */
export async function scanView(p         , input                         , now        , home = claudeHome()) {
  let requests = 0;
  const get = httpGet(wiring.fetch, () => requests++);
  const topics = discoverView(p, input, now, home).topics;
  // The repositories of what Discover would suggest trying, given what the registries listed.
  const pick = (found           ) => [...new Set(discoverView(p, input, now, home, found).recommendations.flatMap((x) => (x.kind === "try" && x.listing?.repository ? [x.listing.repository] : [])))];
  await scan(topics, { sources: SCAN_SOURCES.map((source) => source(get)), repos: githubFacts(get), pick, now, requests: () => requests, project: slug(p.root) });
  return discoverView(p, input, now, home);
}

// ---------------------------------------------------------------- benchmarks

let procRunner                = nodeRunner();
/** Tests swap the process runner; called with nothing, it puts Node's back. */
export function setBenchRunner(r                = nodeRunner()) {
  procRunner = r;
}

export function benchView(p         , now        ) {
  const loaded = loadSuite(p.root, BENCH_PRODUCTS);
  const rounds = readRounds(p.root);
  const budget = budgetStatus(now);
  return {
    from: loaded?.from ?? null,
    suite: loaded?.suite ?? null,
    plan: loaded ? planBench(loaded.suite, rounds, budget) : null,
    budget,
    rounds: rounds.map((r) => ({ id: r.id, startedAt: r.startedAt, sha: r.sha, status: r.status, note: r.note, runs: r.runs.length, results: benchResults(r) })),
  };
}

/** Starts a round (or resumes one) once `yes` is given and the budget allows it. */
export async function benchRun(p         , input                         , now        ) {
  if (input.yes !== true) throw new Error("Benchmark runs spend tokens: confirm with yes.");
  const loaded = loadSuite(p.root, BENCH_PRODUCTS);
  if (!loaded) throw new Error("No benchmark suite: `wit bench init` writes an example to .claude/wit/bench.json.");
  const plan = planBench(loaded.suite, readRounds(p.root), budgetStatus(now));
  if (plan.blocked) throw new Error(`Not started: ${plan.blocked}`);
  const round = await runBench(loaded.suite, {
    root: p.root, proc: procRunner, runners: RUNNERS, now: Date.now, budget: () => budgetStatus(Date.now()),
    sandbox: gitSandbox(p.root, join(witHome(), "sandboxes"), procRunner), keep: input.keep === true,
  }, typeof input.round === "number" ? input.round : undefined);
  return { ...round, results: benchResults(round) };
}

/** Discover's, Scan's, trials' and benchmarks' tools, for the API's registry. */
export function discoverTools()         {
  const project = { type: "string", description: "The project's folder; default the one Wit was started in." };
  const days = { type: "number", description: "The range: the last N days (1–365); default 30." };
  return [
  {
    name: "wit_discover",
    description: "Discover: what this project could use more of (each need with its evidence) and ranked Recommendations to remove, keep, reconsider, switch to or try a tool, each with its evidence grade (A measured here … D claims only), trust checks, what switching takes and how to undo it, and its value a month; plus trials and their verdicts, and openTrials, the count not ended. Reads this machine and the last scan only.",
    inputSchema: { type: "object", properties: { days, project } },
    metrics: { "recommendations": "discover.recommendations", "recommendations[].value.monthly": "discover.value", "recommendations[].evidence.grade": "discover.grade", "recommendations[].trust.score": "discover.trust", "openTrials": "trials.open", "trials[].decision": "trials.finished", "trials[].sessions.since": "trials.sessionsSince", "trials[].endedAt": "trials.lastVerdict", "needs": "discover.needs", "catalog.fetchedAt": "discover.lastScan" },
    run: (p, input, now) => discoverView(p, input, now),
  },
  {
    name: "wit_scan",
    description: "Asks the public registries (MCP registry, npm, GitHub) about this project's topics: HTTPS GET only, Wit's own fixed vocabulary, never project data; cached 7 days.",
    inputSchema: { type: "object", properties: { days, project } },
    write: true,
    mcp: false,
    run: (p, input, now) => scanView(p, input, now),
  },
  {
    name: "wit_trial_start",
    description: "Starts a trial of a listing the Catalogue suggests (you install it yourself).",
    inputSchema: { type: "object", properties: { listing: { type: "string" }, project }, required: ["listing"] },
    write: true,
    mcp: false,
    run(p, input, now) {
      const l = catalogOf(localListings(), readScan()).find((x) => x.id === input.listing);
      if (!l) throw new Error(`Not in the catalog: ${String(input.listing)}`);
      return startTrial(p.root, l, now);
    },
  },
  {
    name: "wit_trial_end",
    description: "Ends a trial with your decision: keep or revert.",
    inputSchema: { type: "object", properties: { id: { type: "number" }, decision: { type: "string", enum: ["keep", "revert"] }, project }, required: ["id", "decision"] },
    write: true,
    mcp: false,
    // The verdict and figures as they stand when it ends are saved with it (TRIAL-4).
    run(p, input, now) {
      const t = readTrials().find((x) => x.id === Number(input.id) && x.endedAt === null);
      const v = t ? trialView(t, p.db, whatChanged(p.db), now) : null;
      return endTrial(Number(input.id), input.decision, now, { verdict: v?.verdict ?? null, rows: v?.rows ?? [] });
    },
  },
  {
    name: "wit_bench",
    description: "The benchmark suite, what a round would run and likely cost against Wit's budget, and each round's results against the baseline arm. Never starts a run: rounds cost money, so `wit bench run --yes` in the terminal (or the dashboard's confirm) starts one.",
    inputSchema: { type: "object", properties: { project } },
    run: (p, _input, now) => benchView(p, now),
  },
  {
    name: "wit_bench_run",
    description: "Runs a benchmark round (yes: true required); stops before a run the budget can't cover.",
    inputSchema: { type: "object", properties: { yes: { type: "boolean" }, round: { type: "number" }, keep: { type: "boolean" }, project }, required: ["yes"] },
    write: true,
    mcp: false,
    run: benchRun,
  },
];
}
