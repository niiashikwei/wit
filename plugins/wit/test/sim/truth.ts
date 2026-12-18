/**
 * What Wit should say about the simulated project, worked out from what the generator wrote
 * (project.ts's Truth) and not from Wit's own code: each value follows the metric's definition
 * in REQUIREMENTS.md and src/core/definitions.ts. `check` lists every number Wit gets wrong.
 */
import { DAY } from "../e2e/req-shell-seed.ts";
import type { Truth } from "./project.ts";

const WEEK = 7 * DAY;
/** The p50 as Wit defines a percentile (nearest rank): the lower of the two middle values when there are two. */
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.ceil(s.length / 2) - 1]!;
}

/** The expected answers over the `days` before `now`. */
export function expected(t: Truth, now: number, days: number) {
  const from = now - days * DAY;
  // A range includes its first instant.
  const inRange = (at: number) => at >= from && at <= now;
  const tags = t.tags.filter((x) => inRange(x.at));
  const runs = t.ci.filter((r) => inRange(r.at));
  const main = runs.filter((r) => r.branch === "main");
  const failed = t.failed && inRange(t.failed.at) ? t.failed : null;
  return {
    "wit_dora.deploys": tags.length,
    "wit_dora.failureRate.failed": failed ? 1 : 0,
    "wit_dora.restore.p50": failed ? failed.hotfixAt - failed.at : null,
    "wit_dora.ci.runs": runs.length,
    "wit_dora.ci.passRate": runs.length ? runs.filter((r) => !r.red).length / runs.length : null,
    "wit_dora.ci.p50": median(runs.map((r) => r.end - r.at)),
    "wit_dora.delivery.builds": main.length,
    "wit_dora.delivery.buildSuccess": main.length ? main.filter((r) => !r.red).length / main.length : null,
    // Over green main-branch runs only.
    "wit_dora.delivery.buildDurationP50": median(main.filter((r) => !r.red).map((r) => r.end - r.at)),
    "wit_dora.delivery.commitsToMainPerWeek": Math.round((t.mainCommits.filter((c) => inRange(c.at)).length / (days * DAY / WEEK)) * 10) / 10,
    "wit_products.gemini-cli.sessions": t.gemini.at.filter(inRange).length,
    // Only the generator writes Gemini chats; the whole history is inside every range the check uses.
    ...(t.gemini.at.every(inRange) ? { "wit_products.gemini-cli.prompts": t.gemini.prompts, "wit_products.gemini-cli.tokens": t.gemini.tokens } : {}),
  };
}

/** A value at a dotted path; `products` entries are found by family (wit_products.<family>.<field>). */
function at(answers: Record<string, any>, path: string): unknown {
  const [tool, ...rest] = path.split(".");
  let v: any = answers[tool!];
  if (tool === "wit_products") {
    const [family, field] = rest;
    return v?.products?.find((p: { family: string }) => p.family === family)?.[field!] ?? 0;
  }
  for (const k of rest) v = v?.[k];
  return v;
}

const close = (a: unknown, b: unknown) =>
  a === b || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)));

/** Every expected value Wit's answers get wrong: "path: Wit says x, expected y". */
export function check(answers: Record<string, unknown>, want: Record<string, unknown>): string[] {
  return Object.entries(want).flatMap(([path, v]) => {
    const got = at(answers, path);
    return close(got, v) ? [] : [`${path}: Wit says ${JSON.stringify(got)}, expected ${JSON.stringify(v)}`];
  });
}

/**
 * The values at a tool's metric path (DEF-3's syntax: keys joined by dots, `key[]` each row of a list,
 * `key[field=value]` the rows whose field is value). A metric has a value when one of them is neither
 * null nor an empty list.
 */
export function valuesAt(v: unknown, path: string): unknown[] {
  const walk = (cur: unknown, [seg, ...rest]: string[]): unknown[] => {
    if (seg === undefined) return [cur];
    const [, key, list, field, value] = /^(\w+)(\[(?:(\w+)=([^\]]+))?\])?$/.exec(seg)!;
    if (!cur || typeof cur !== "object" || !(key! in cur)) return [];
    const next = (cur as Record<string, unknown>)[key!];
    if (!list) return walk(next, rest);
    if (!Array.isArray(next)) return [];
    const rows = field ? next.filter((r) => String((r as Record<string, unknown>)[field]) === value) : next;
    return rows.flatMap((r) => walk(r, rest));
  };
  return walk(v, path.split(/\.(?![^[]*\])/));
}
export const hasValue = (v: unknown, path: string) => valuesAt(v, path).some((x) => x != null && !(Array.isArray(x) && !x.length));
