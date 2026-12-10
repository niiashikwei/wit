/**
 * The CLI commands absorbed from ai-ted's `/ted` (UI-17): targets, budget, compare and export here;
 * discover, scan, trial and bench in benchCommands.ts. Each prints text, exits 2 on bad usage and 1
 * on an error.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { answer, project, refresh } from "./api.ts";
import { exportPage, snapshot } from "./export.ts";
import type { TargetScore } from "../core/targets.ts";
import type { BudgetStatus } from "../core/budget.ts";

export interface CliIo {
  log: (line: string) => void;
  error: (line: string) => void;
  exit: (code: number) => void;
}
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
  return [head, `Wit's own cost, last ${b.days} days: ${money(b.cost)}`, ...b.parts.filter((p) => p.count).map((p) => `  ${p.label}: ${p.count} · ${money(p.cost)}${p.unpriced ? ` (${p.unpriced} unpriced)` : ""}`)].join("\n");
}

export function compareText(c: any): string {
  if (!c.metrics) return c.note;
  const head = c.mode === "periods" ? `Since ${new Date(c.at).toISOString().slice(0, 10)} against before: ${c.label}${c.mixed ? " (mixed)" : ""}.` : `${c.labelB} against ${c.labelA}: ${c.label}${c.mixed ? " (mixed)" : ""}.`;
  return [
    `${head} ${c.unitsA} and ${c.unitsB} sessions.`,
    ...c.metrics.map((m: any) => `  ${m.name}: ${m.a === null ? "–" : m.a.toPrecision(3)} → ${m.b === null ? "–" : m.b.toPrecision(3)} · ${m.label}`),
    "Confounders:",
    ...c.confounders.map((x: string) => `  - ${x}`),
  ].join("\n");
}

/** Runs one of these commands; false when `cmd` isn't one of them. */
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
        const input = typeof flags.at === "string" ? { at: flags.at } : { a: args[0], b: args[1] };
        log(compareText(answer("wit_compare", { ...input, days: flags.days }, { root })));
        return true;
      }
      case "export": {
        const p = project(root);
        refresh(p, 0);
        const now = Date.now();
        const data = await snapshot((name, input) => answer(name, input, { root }), { withPrompts: !!flags["with-prompts"] });
        const out = typeof flags.out === "string" ? flags.out : join(root, `wit-snapshot-${new Date(now).toISOString().slice(0, 10)}.html`);
        writeFileSync(out, exportPage(data, { project: p.root, at: now }));
        log(`Wrote ${out}: an offline page, home shown as ~, ${flags["with-prompts"] ? "with" : "without"} prompt text.`);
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
