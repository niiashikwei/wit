/**
 * How each product runs a benchmark task headless (BENCH-2), one adapter per product: the command
 * (the prompt is an argument, never read by a shell) and what its output reports. A new product is
 * a new entry.
 */
import type { BenchArm } from "./suite.ts";

export interface Report {
  cost: number | null;
  tokens: number | null;
}

export interface AgentRunner {
  family: string;
  command(arm: BenchArm, prompt: string): { cmd: string; args: string[] };
  report(stdout: string): Report;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const NONE: Report = { cost: null, tokens: null };

export const RUNNERS: AgentRunner[] = [
  {
    family: "claude-code",
    command: (arm, prompt) => ({ cmd: "claude", args: ["-p", prompt, "--output-format", "json", "--permission-mode", "acceptEdits", ...(arm.model ? ["--model", arm.model] : []), ...arm.args] }),
    report(stdout) {
      try {
        const r = JSON.parse(stdout);
        const u = r.usage ?? {};
        return { cost: typeof r.total_cost_usd === "number" ? r.total_cost_usd : null, tokens: num(u.input_tokens) + num(u.output_tokens) + num(u.cache_read_input_tokens) + num(u.cache_creation_input_tokens) || null };
      } catch {
        return NONE;
      }
    },
  },
  {
    family: "codex",
    command: (arm, prompt) => ({ cmd: "codex", args: ["exec", "--json", "--full-auto", ...(arm.model ? ["-m", arm.model] : []), ...arm.args, prompt] }),
    report(stdout) {
      // One JSON event a line; each finished turn reports its usage. Codex reports no price.
      let tokens = 0;
      for (const line of stdout.split("\n")) {
        try {
          const e = JSON.parse(line);
          if (e.type === "turn.completed") tokens += num(e.usage?.input_tokens) + num(e.usage?.output_tokens);
        } catch {
          /* not an event */
        }
      }
      return { cost: null, tokens: tokens || null };
    },
  },
];

export const BENCH_PRODUCTS = RUNNERS.map((r) => r.family);
