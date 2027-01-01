/**
 * The web server's shared answers and warm-up (PERF-5). The dashboard keeps every view live, so the
 * same slow answers are asked for again and again: a short-lived cache keyed by tool and input lets
 * every caller within its window share one computation, and a warm-up computes the default scope's
 * slow answers in the background (on start and after each change) so a page's read is a cache hit.
 * Answers are computed synchronously, so warm-up runs one step at a time, between requests, never
 * while one is in flight; it cannot interrupt a step, so each round and each step is time-boxed.
 */
import { resolve } from "node:path";

/** The default scope's slow answers, with the inputs the dashboard sends for them (from a query string, so strings), Overview's first. */
export const WARM_INPUTS: [string, Record<string, string>][] = [
  ["wit_briefing", { range: "7d", full: "1" }],
  ["wit_health", { range: "7d" }],
  ["wit_overview", { range: "7d" }],
  ["wit_improvements", { range: "7d" }],
  ["wit_prompts", { range: "7d" }],
  ["wit_actions", {}],
  ["wit_quality", { range: "7d" }],
  ["wit_codebase", { range: "7d", full: "1" }],
  ["wit_tests", { grouping: "layer" }],
  ["wit_tasks", { range: "7d", sort: "tokens" }],
  ["wit_practices", {}],
  ["wit_router", {}],
  ["wit_model_fit", {}],
  ["wit_discover", { days: "7" }],
  ["wit_inventory", {}],
];

/**
 * Read-only tools slow enough to keep (100 ms to 2 s each on a busy project): the ones warmed, so the
 * list is written once. Not wit_resources (sampled every 5 s) nor wit_status (cheap, read every 10 s).
 */
export const SLOW_TOOLS: string[] = WARM_INPUTS.map(([name]) => name);

/** A request this recent keeps warm-up waiting, ms; and how long after start warm-up begins, so an opening page goes first. */
export const QUIET_MS = 200;
export const WARM_DELAY_MS = 1000;

/** A tool, the project it reads (the server's own when none is given) and the rest of its input, in any order. */
export function cacheKey(tool: string, input: Record<string, unknown>, root: string): string {
  const project = resolve(typeof input.project === "string" && input.project ? input.project : root);
  const rest = Object.keys(input).filter((k) => k !== "project").sort().map((k) => [k, input[k]]);
  return JSON.stringify([tool, project, rest]);
}

/** Answers kept for `ttlMs` after they were computed; a failure is never kept. */
export function resultCache(opts: { ttlMs: number; now?: () => number }) {
  const now = opts.now ?? Date.now;
  const kept = new Map<string, { at: number; value: unknown }>();
  const fresh = (key: string) => {
    const hit = kept.get(key);
    return !!hit && now() - hit.at < opts.ttlMs;
  };
  return {
    /** Whether `key` has an answer still in its window. */
    fresh,
    get<T>(key: string, compute: () => T): T {
      if (fresh(key)) return kept.get(key)!.value as T;
      const value = compute();
      kept.set(key, { at: now(), value });
      return value;
    },
    clear() {
      kept.clear();
    },
  };
}

export interface WarmOptions {
  steps: [string, Record<string, string>][];
  /** Computes one answer (through the cache). */
  run: (tool: string, input: Record<string, string>) => unknown;
  /** Whether a request is in flight or just was: warm-up waits. */
  busy: () => boolean;
  schedule: (fn: () => void, ms: number) => () => void;
  now: () => number;
  /** Between steps, so a request that arrives gets in, ms. */
  gapMs?: number;
  /** How long to wait while busy before looking again, ms. */
  retryMs?: number;
  /** A round stops when it has run this long, ms. */
  budgetMs?: number;
  /** A step that took longer than this is not warmed again (it would hold requests up too long), ms. */
  stepBudgetMs?: number;
  /** Rounds start at most this often, however often they are asked for (a busy session changes every second), ms. */
  everyMs?: number;
}

/** Warms the steps in order, one at a time; `start` asks for a new round (dropping one under way), at most one every `everyMs`. */
export function warmer(o: WarmOptions) {
  const gap = o.gapMs ?? 50, retry = o.retryMs ?? 250, budget = o.budgetMs ?? 30_000, stepBudget = o.stepBudgetMs ?? 5_000, every = o.everyMs ?? 10_000;
  const slow = new Set<string>();
  let cancel: (() => void) | null = null;
  let lastRound = -Infinity;
  const stop = () => {
    cancel?.();
    cancel = null;
  };
  return {
    start(delayMs = 0) {
      stop();
      let deadline = 0;
      let i = 0;
      const step = () => {
        cancel = null;
        if (i >= o.steps.length || o.now() > deadline) return;
        if (o.busy()) {
          cancel = o.schedule(step, retry);
          return;
        }
        const [tool, input] = o.steps[i++]!;
        if (!slow.has(tool)) {
          const t0 = o.now();
          try {
            o.run(tool, input);
          } catch {
            /* a tool that fails here fails again, with its error, when it is asked for */
          }
          if (o.now() - t0 > stepBudget) slow.add(tool);
        }
        cancel = o.schedule(step, gap);
      };
      const begin = Math.max(o.now() + delayMs, lastRound + every);
      cancel = o.schedule(() => {
        lastRound = o.now();
        deadline = lastRound + budget;
        step();
      }, begin - o.now());
    },
    stop,
    /** The tools left out of warm-up for taking too long. */
    skipped: () => [...slow],
  };
}
