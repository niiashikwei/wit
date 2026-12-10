/**
 * How each product runs a benchmark task headless (BENCH-2), one adapter per product: the command
 * (the prompt is an argument, never read by a shell) and what its output reports. A new product is
 * a new entry that keeps the contract its test checks (BENCH-8): the prompt one argument, the model
 * and the arm's arguments passed through, "all" permissions its own switch, and a report it can't
 * read giving nulls, never 0.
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
    command: (arm, prompt) => ({ cmd: "claude", args: ["-p", prompt, "--output-format", "json", ...(arm.permissions === "all" ? ["--dangerously-skip-permissions"] : ["--permission-mode", "acceptEdits"]), ...(arm.model ? ["--model", arm.model] : []), ...arm.args] }),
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
    command: (arm, prompt) => ({ cmd: "codex", args: ["exec", "--json", arm.permissions === "all" ? "--dangerously-bypass-approvals-and-sandbox" : "--full-auto", ...(arm.model ? ["-m", arm.model] : []), ...arm.args, prompt] }),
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
  {
    family: "gemini-cli",
    command: (arm, prompt) => ({ cmd: "gemini", args: ["-p", prompt, "--output-format", "json", ...(arm.permissions === "all" ? ["--yolo"] : ["--approval-mode", "auto_edit"]), ...(arm.model ? ["-m", arm.model] : []), ...arm.args] }),
    report(stdout) {
      // One JSON object; its stats give each model's tokens. Gemini CLI reports no price.
      try {
        const models = Object.values((JSON.parse(stdout) as { stats?: { models?: Record<string, { tokens?: { total?: unknown } }> } })?.stats?.models ?? {});
        return { cost: null, tokens: models.reduce((n, m) => n + num(m.tokens?.total), 0) || null };
      } catch {
        return NONE;
      }
    },
  },
  {
    family: "aider",
    // Aider has no permission prompts to skip: --yes-always answers its questions in both modes.
    command: (arm, prompt) => ({ cmd: "aider", args: ["--message", prompt, "--yes-always", "--no-auto-commits", "--no-stream", "--no-check-update", ...(arm.model ? ["--model", arm.model] : []), ...arm.args] }),
    report(stdout) {
      // "Tokens: 2.3k sent, 120 received. Cost: $0.01 message, $0.05 session." after each reply; the last is the run's.
      const size = (v: string, unit: string) => Number(v) * ({ k: 1e3, M: 1e6 }[unit] ?? 1);
      const lines = [...stdout.matchAll(/Tokens: ([\d.]+)([kM]?) sent, ([\d.]+)([kM]?) received\.(?: Cost: \$[\d.]+ message, \$([\d.]+) session\.)?/g)];
      let tokens = 0, cost: number | null = null;
      for (const m of lines) {
        tokens += size(m[1]!, m[2]!) + size(m[3]!, m[4]!);
        cost = m[5] === undefined ? cost : Number(m[5]);
      }
      return { cost, tokens: tokens || null };
    },
  },
];

export const BENCH_PRODUCTS = RUNNERS.map((r) => r.family);
