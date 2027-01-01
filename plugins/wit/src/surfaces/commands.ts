/**
 * The CLI's vendor-neutral commands (UI-17): targets, budget, compare and export here;
 * discover, scan, trial and bench in benchCommands.ts. Each prints text, exits 2 on bad usage and 1
 * on an error.
 */
import { count } from "../core/count.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { witHome } from "../core/paths.ts";
import { answer, project, refresh } from "./api.ts";
import { exportPage, historyNote, type HistoryOpts, markdownExport, snapshot, tagRefs } from "./export.ts";
import { closeHistories } from "./evolution.ts";
import { historyFill } from "../collect/filler.ts";
import { readRefs } from "../collect/git.ts";
import { excerptOf } from "../analyze/history/answer.ts";
import type { benchView, discoverView } from "./discover.ts";
import { initSuite } from "../improve/bench/suite.ts";
import type { TargetScore } from "../core/targets.ts";
import type { BudgetStatus } from "../core/budget.ts";

export interface CliIo {
  log: (line: string) => void;
  error: (line: string) => void;
  exit: (code: number) => void;
  /** Progress notes (an export's History fill), on stderr. */
  status?: (text: string) => void;
}

const EXPORT_USAGE = "wit export [--md] [--from <ref>] [--to <ref>] [--out <file>] [--with-prompts] [--with-authors]";
type Flags = Record<string, string | boolean>;

const pct = (n: number) => `${Math.round(n * 100)}%`;
const money = (n: number) => `$${n.toFixed(2)}`;
const shown = (v: number | null, unit: string) => (v === null ? "no data" : unit === "pct" ? pct(v) : unit === "usd" ? money(v) : String(Math.round(v * 10) / 10));

export function targetsText(r: TargetScore & { sentence: string }): string {
  const mark = { met: "[met]   ", close: "[close] ", missed: "[missed]", "no-data": "[ — ]   " } as const;
  return [
    `${r.sentence}${r.from ? ` From ${r.from}.` : " Default targets: `wit targets init` writes them to .claude/wit/goals.yml to tune."}`,
    ...r.targets.map((t) => `${mark[t.status]} ${t.label}: ${shown(t.value, t.unit)} (target ${t.direction === "higher" ? "≥" : "≤"} ${shown(t.target, t.unit)})`),
    ...r.warnings.map((w) => `! ${w}`),
  ].join("\n");
}

export function budgetText(b: { budget: BudgetStatus | null; cost: number; days: number; parts: { label: string; count: number; cost: number; unpriced: number }[] }): string {
  const head = b.budget
    ? `${money(b.budget.spent)} of ${money(b.budget.amount)} a ${b.budget.period} spent (${pct(b.budget.share)})${b.budget.over ? ": over, benchmark runs are blocked" : b.budget.warn ? ": nearly spent" : ""}.`
    : "No budget set: `wit budget 10 month` caps what Wit itself spends.";
  return [head, `Wit's own cost, last ${count(b.days, "day")}: ${money(b.cost)}`, ...b.parts.filter((p) => p.count).map((p) => `  ${p.label}: ${p.count} · ${money(p.cost)}${p.unpriced ? ` (${p.unpriced} unpriced)` : ""}`)].join("\n");
}

export function compareText(c: any): string {
  if (!c.metrics) return c.note;
  const head = c.mode === "periods" ? `Since ${new Date(c.at).toISOString().slice(0, 10)} against before: ${c.label}${c.mixed ? " (mixed)" : ""}.` : `${c.labelB} against ${c.labelA}: ${c.label}${c.mixed ? " (mixed)" : ""}.`;
  const units = `${c.unitsA} and ${c.unitsB} sessions${c.commitsA === null ? "" : `, ${c.commitsA} and ${c.commitsB} commits`}`;
  return [
    `${head} ${units}; per prompt, call or commit, never per session.`,
    ...c.metrics.map((m: any) => `  ${m.name}: ${m.a === null ? "–" : m.a.toPrecision(3)} → ${m.b === null ? "–" : m.b.toPrecision(3)} · ${m.label}`),
    "Confounders:",
    ...c.confounders.map((x: string) => `  - ${x}`),
  ].join("\n");
}

/** Runs one of these commands; false when `cmd` isn't one of them. */
const ASK_RANGES = ["1h", "today", "7d", "30d", "90d", "all"];

/**
 * A small JSON answer (UI-22), as the MCP tools would give Claude: each list's first five (with how
 * many more), numbers to three significant figures, long text cut at 200 characters.
 */
export function compact(v: unknown): unknown {
  if (Array.isArray(v)) return v.slice(0, 5).map(compact);
  if (typeof v === "number") return Number.isInteger(v) && Math.abs(v) < 1000 ? v : Number(v.toPrecision(3));
  if (typeof v === "string") return v.length > 200 ? `${v.slice(0, 199)}…` : v;
  if (!v || typeof v !== "object") return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    out[k] = compact(x);
    if (Array.isArray(x) && x.length > 5) out[`${k}More`] = x.length - 5;
  }
  return out;
}

export async function runMore(cmd: string, args: string[], flags: Flags, root: string, io: CliIo): Promise<boolean> {
  const { log, error, exit } = io;
  const usage = (text: string) => (error(`Usage: ${text}`), exit(2), true);
  try {
    switch (cmd) {
      case "targets": {
        if (args[0] === "init") {
          const r = answer("wit_targets_init", {}, { root }) as { file: string; written: boolean };
          log(r.written ? `Wrote ${r.file}: tune or remove targets there.` : `${r.file} is already there; nothing changed.`);
          return true;
        }
        if (args[0]) return usage("wit targets [init]");
        refresh(project(root), 0);
        log(targetsText(answer("wit_targets", {}, { root }) as any));
        return true;
      }
      case "ask": {
        const range = flags.range ?? "7d";
        if (!ASK_RANGES.includes(range as string)) return usage(`wit ask [--range ${ASK_RANGES.join("|")}]`);
        refresh(project(root), 0);
        const days = { "1h": 1, today: 1, "7d": 7, "30d": 30, "90d": 90, all: 365 }[range as string];
        log(JSON.stringify(compact({ range, overview: answer("wit_overview", { range }, { root }), prompts: answer("wit_prompts", { range, limit: 5 }, { root }), discover: answer("wit_discover", { days }, { root }) })));
        return true;
      }
      case "budget": {
        if (args[0] === "off") answer("wit_budget_set", { amount: 0 }, { root });
        else if (args[0]) {
          if (!Number(args[0])) return usage("wit budget [<dollars> [day|week|month|year] | off]");
          answer("wit_budget_set", { amount: Number(args[0]), period: args[1] ?? "month" }, { root });
        }
        log(budgetText(answer("wit_budget", {}, { root }) as any));
        return true;
      }
      case "compare": {
        refresh(project(root), 0);
        const input = typeof flags.at === "string" ? { at: flags.at } : typeof flags.tool === "string" ? { tool: flags.tool } : { a: args[0], b: args[1] };
        log(compareText(answer("wit_compare", { ...input, days: flags.days }, { root })));
        return true;
      }
      case "export": {
        if (flags.from === true || flags.to === true) return usage(EXPORT_USAGE);
        const p = project(root);
        refresh(p, 0);
        const now = Date.now();
        const ask = (name: string, input: Record<string, unknown>) => answer(name, input, { root });
        // History's range (SNAP-5): asked through the tools (so a release name resolves by releaseRange), its fill run in-process within the cap.
        const history: HistoryOpts = {
          ...(typeof flags.from === "string" ? { from: flags.from } : {}),
          ...(typeof flags.to === "string" ? { to: flags.to } : {}),
          withAuthors: !!flags["with-authors"],
          fill: async () => {
            await historyFill(p.root);
            closeHistories();
            // A filler another process holds the lease for is waited on, not raced.
            await new Promise((r) => setTimeout(r, 250));
          },
          progress: (k) => io.status?.(`Reading History: ${k}%\n`),
        };
        const prompts = flags["with-prompts"] ? "with" : "without";
        // Into Wit's data home unless --out names a file: nothing is written inside the project unasked.
        const dated = (ext: string) => join(witHome(), "exports", `wit-${flags.md ? "history" : "snapshot"}-${basename(p.root)}-${new Date(now).toISOString().slice(0, 10)}.${ext}`);
        const out = typeof flags.out === "string" ? flags.out : dated(flags.md ? "md" : "html");
        mkdirSync(dirname(out), { recursive: true });
        if (flags.md) {
          const { md, label } = await markdownExport(ask, { ...history, withPrompts: !!flags["with-prompts"], excerpt: excerptOf(p.db) });
          writeFileSync(out, md);
          log(`Wrote ${out}: History ${label} as Markdown, home shown as ~, ${prompts} prompt text${flags["with-authors"] ? ", with authors" : ""}.`);
          return true;
        }
        const { answers, meta } = await snapshot(ask, { withPrompts: !!flags["with-prompts"], ...history });
        writeFileSync(out, exportPage(answers, { project: p.root, at: now, refs: { tags: tagRefs(readRefs(p.root)) }, evolution: meta }));
        log(`Wrote ${out}: an offline page, home shown as ~${historyNote(meta)}, ${prompts} prompt text.`);
        return true;
      }
      case "discover":
      case "scan": {
        refresh(project(root), 0);
        const r = cmd === "scan" ? await (answer("wit_scan", { days: flags.days }, { root }) as Promise<unknown>) : answer("wit_discover", { days: flags.days }, { root });
        log(discoverText(r as any));
        return true;
      }
      case "trial": {
        if (args[0] === "start" && args[1]) {
          const t = answer("wit_trial_start", { listing: args[1] }, { root }) as { id: number; name: string };
          log(`Trial #${t.id} of ${t.name} started: install it, work as usual, and Wit compares your sessions before and after it arrives.`);
        } else if (args[0] === "end" && Number(args[1]) && (args[2] === "keep" || args[2] === "revert")) {
          answer("wit_trial_end", { id: Number(args[1]), decision: args[2] }, { root });
          log(`Trial #${args[1]} ended: ${args[2]}.`);
        } else return usage("wit trial start <listing-id> | wit trial end <id> keep|revert");
        return true;
      }
      case "bench": {
        if (args[0] === "init") {
          const r = initSuite(root);
          log(r.wrote ? `Wrote ${r.path}: an example suite to edit.` : `${r.path} is already there; nothing changed.`);
          return true;
        }
        if (args[0] === "run") {
          const v = answer("wit_bench", {}, { root }) as ReturnType<typeof benchView>;
          if (!flags.yes) {
            log(benchText(v));
            return usage("wit bench run --yes (benchmark runs spend tokens)");
          }
          const r = (await (answer("wit_bench_run", { yes: true, ...(Number(flags.round) ? { round: Number(flags.round) } : {}) }, { root }) as Promise<any>));
          log(`Round ${r.id}: ${r.status}${r.note ? `. ${r.note}` : ""}`);
          log(benchText(answer("wit_bench", {}, { root }) as ReturnType<typeof benchView>));
          return true;
        }
        if (args[0] && args[0] !== "plan") return usage("wit bench [init | plan | run --yes [--round n]]");
        log(benchText(answer("wit_bench", {}, { root }) as ReturnType<typeof benchView>));
        return true;
      }
    }
  } catch (e) {
    error((e as Error).message);
    exit(1);
    return true;
  }
  return false;
}

const ago = (at: number | null) => (at === null ? "never" : new Date(at).toISOString().slice(0, 10));

/** Discover's report as text: the catalog's freshness, the needs, then the Recommendations in rank order. */
export function discoverText(r: ReturnType<typeof discoverView>): string {
  const lines = [`Catalog: ${count(r.catalog.listings, "listing")}; last scan ${ago(r.catalog.fetchedAt)}${r.catalog.stale ? " (stale: `wit scan` asks the public registries)" : ""}.`];
  if (r.needs.length) lines.push("Needs:", ...r.needs.map((n) => `  ${n.label}: ${n.evidence} (${n.candidates} candidate${n.candidates === 1 ? "" : "s"})`));
  lines.push(r.recommendations.length ? "Recommendations:" : "No Recommendations yet.");
  for (const x of r.recommendations) {
    const value = x.value.monthly !== null ? ` · ${money(x.value.monthly)}/month` : "";
    lines.push(`  ${x.rank}. ${x.title} [${x.evidence.grade}: ${x.evidence.label}${x.trust ? ` · trust ${x.trust.score}` : ""}${value}] ${x.why}`);
    for (const step of x.switching.steps) lines.push(`       $ ${step}`);
  }
  for (const t of r.trials) lines.push(`Trial #${t.id} ${t.name}: ${t.status}${t.verdict ? ` · ${t.verdict.advice}: ${t.verdict.headline}` : ""}`);
  return lines.join("\n");
}

/** The suite, the plan against the budget, and each round's results against the baseline. */
export function benchText(v: ReturnType<typeof benchView>): string {
  if (!v.suite || !v.plan) return "No benchmark suite: `wit bench init` writes an example to .claude/wit/bench.json.";
  const p = v.plan;
  const lines = [
    `From ${v.from}: ${count(v.suite.tasks.length, "task")} × ${count(v.suite.arms.length, "arm")} × ${count(v.suite.runs, "run")} = ${count(p.runs.length, "run")}, likely ${p.estimate === null ? "an unknown cost" : money(p.estimate)}${p.unknown && p.estimate !== null ? ` (+${p.unknown} unpriced)` : ""}.`,
    p.blocked ? `Blocked: ${p.blocked}` : v.budget ? `Wit's budget has ${money(v.budget.left)} left.` : "No budget set: nothing caps the round but its runs.",
  ];
  for (const r of v.rounds) {
    lines.push(`Round ${r.id} (${r.status}, ${count(r.runs, "run")})${r.note ? `: ${r.note}` : ""}`);
    for (const a of r.results) lines.push(`  ${a.arm}: ${a.passed}/${a.runs} passed${a.passRate ? ` · pass rate ${a.passRate.label} · cost ${a.cost!.label} · time ${a.minutes!.label}` : " (baseline)"}`);
  }
  return lines.join("\n");
}
