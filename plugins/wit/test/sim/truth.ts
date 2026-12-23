/**
 * What Wit should say about the simulated project, worked out from what the generator wrote
 * (scenario-types.ts's Truth) and not from Wit's own code: each value follows the metric's definition
 * in REQUIREMENTS.md and src/core/definitions.ts. `check` lists every number Wit gets wrong.
 */
import { type Family, parentsOf, type Report, type Scenario, type Step, trees, type Truth } from "./scenario-types.ts";
import { DAY } from "./time.ts";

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

/** The utf-8 bytes of a string, counted without Buffer (the declaration layer imports nothing). */
const bytes = (s: string) => new TextEncoder().encode(s).length;

/**
 * HEAD as the scenario declares it (`expect.head`): every file in its tree; the universe the Map
 * draws (regular files, modes 100644 and 100755, less the ones declared outside it); each universe
 * file's area (its declared bytes); and each declared module's files, area and family counts.
 */
export function headTruth(s: Scenario) {
  const head = s.head ?? "main";
  const tip = s.steps.filter((st) => (st.branch ?? "main") === head).at(-1)!;
  const tree = trees(s).get(tip.id)!;
  const outside = new Set(s.expect.head?.outside ?? []);
  const files = [...tree.keys()].sort();
  const universe = files.filter((p) => {
    const v = tree.get(p)!;
    return !outside.has(p) && (typeof v === "string" || v.mode !== "120000");
  });
  const area = Object.fromEntries(universe.map((p) => {
    const v = tree.get(p)!;
    return [p, bytes(typeof v === "string" ? v : v.content)];
  }));
  const modules: Record<string, { files: number; area: number; families: Partial<Record<Family, number>> }> = {};
  for (const [m, families] of Object.entries(s.expect.head?.modules ?? {})) {
    const inside = universe.filter((p) => p.startsWith(`${m}/`));
    modules[m] = { files: inside.length, area: inside.reduce((n, p) => n + area[p]!, 0), families };
  }
  return { files, universe, area, modules };
}

/** Main's first-parent line, oldest first: the commits whose state Wit reports. */
export function firstParents(s: Scenario): Step[] {
  const parents = parentsOf(s);
  const byId = new Map(s.steps.map((st) => [st.id, st]));
  const line: Step[] = [];
  for (let st = s.steps.filter((x) => (x.branch ?? "main") === "main").at(-1); st; st = byId.get(parents.get(st.id)![0]!)) line.unshift(st);
  return line;
}

/** The step a branch's checkout holds once `upTo` (a step id) has happened: its newest commit so far, or none yet. */
function headAt(s: Scenario, branch: string, upTo: string): Step | undefined {
  const until = s.steps.findIndex((st) => st.id === upTo);
  return s.steps.slice(0, until + 1).filter((st) => (st.branch ?? "main") === branch).at(-1);
}

/**
 * Each report version and its commit (QUAL-5), as `sha` (the code it ran on) and `mapped` (the
 * first-parent commit whose state its results are). A report belongs to the checkout it was written in:
 * the project's (on the scenario's `head` branch) or its worktree's (on the branch a step checks out
 * there), holding that branch's newest commit when the report is read, at its step.
 * - Written at or after that commit was made, it ran on the checkout's code, test and coverage reports
 *   alike: `sha` is the commit's step, with `+` when the checkout had uncommitted changes (Wit adds their
 *   hash). It is that commit's state only when clean and the commit is on main's first-parent line.
 * - Written before (read late), `sha` is null, and `mapped` is the newest first-parent commit at or
 *   before its time when the checkout is on main; off main, none.
 * - A checkout with no commit yet holds nothing: both null.
 */
export function reportTruth(s: Scenario) {
  const line = firstParents(s);
  const onLine = new Set(line.map((c) => c.id));
  const branchOf = new Map(s.steps.flatMap((st) => (st.worktree === undefined ? [] : [[st.worktree, st.branch ?? "main"] as const])));
  const out: Record<string, { report: Report; step: string; sha: string | null; mapped: string | null; failed: number | null }> = {};
  for (const st of s.steps) {
    for (const r of st.reports ?? []) {
      const head = headAt(s, r.worktree === undefined ? (s.head ?? "main") : branchOf.get(r.worktree)!, st.id);
      const onMain = !!head && onLine.has(head.id);
      let sha: string | null = null;
      let mapped: string | null = null;
      if (head && r.at >= head.at) {
        sha = r.dirty === undefined ? head.id : `${head.id}+`;
        mapped = r.dirty === undefined && onMain ? head.id : null;
      } else if (onMain) mapped = line.filter((c) => c.at <= r.at).at(-1)?.id ?? null;
      out[r.id] = { report: r, step: st.id, sha, mapped, failed: r.kind === "junit" ? r.cases.filter((c) => c.status === "failed").length : null };
    }
  }
  return out;
}

/** A tag named like a release (DATA-5, FLOW-2): v1.2, 1.2.3, release-4, in any case. */
const RELEASE_NAME = /^(v|release[-/]?)?\d+(\.\d+)+$|^release[-/]?\d+$/i;

/**
 * A deploy rule's glob as a test of a tag name (wit.json's glob syntax): `*` any run of characters but
 * `/`, `**` any run at all, `?` one character but `/`, `{a,b}` either; a glob with no `/` matches the
 * name or its last `/` part.
 */
function globTest(glob: string): RegExp {
  const lit = (x: string) => x.replace(/[.+^$()|[\]\\]/g, "\\$&");
  const re = glob.replace(/\*\*|\*|\?|\{([^}]*)\}|[^*?{]+|\{/g, (m, alts?: string) =>
    m === "**" ? ".*" : m === "*" ? "[^/]*" : m === "?" ? "[^/]" : alts !== undefined ? `(?:${alts.split(",").map(lit).join("|")})` : lit(m));
  return new RegExp(glob.includes("/") ? `^${re}$` : `(?:^|/)${re}$`);
}

/**
 * The tags that name releases: under a `tag:<glob>` deploy rule (the scenario's wit.json), those the glob
 * matches; under `auto` with two or more tags named like a release, the glob it picks (v* when most are
 * v-tags, release* when most are release-tags, else [0-9]*); otherwise those named like a release.
 */
export function releaseTags(s: Scenario): string[] {
  const tags = s.steps.flatMap((st) => (st.tag === undefined ? [] : [typeof st.tag === "string" ? st.tag : st.tag.name]));
  let rule = s.steps.reduce((d, st) => (typeof st.config?.deploy === "string" ? st.config.deploy : d), "auto");
  const named = tags.filter((t) => RELEASE_NAME.test(t));
  if (rule === "auto" && named.length >= 2) {
    const most = (re: RegExp) => named.filter((t) => re.test(t)).length >= named.length / 2;
    rule = `tag:${most(/^v/i) ? "v*" : most(/^release/i) ? "release*" : "[0-9]*"}`;
  }
  return tags.filter((t) => (rule.startsWith("tag:") ? globTest(rule.slice(4)).test(t) : RELEASE_NAME.test(t)));
}

/** The first-parent commit whose state a report's results are. */
const stateOf = (r: { mapped: string | null }) => r.mapped;

/** Per first-parent commit, how many tests failed in the newest test report (per path) whose state it is; null when none is. */
export function failing(s: Scenario): Record<string, number | null> {
  const truth = Object.values(reportTruth(s)).filter((r) => r.failed !== null);
  return Object.fromEntries(firstParents(s).map((c) => {
    const newest = new Map<string, (typeof truth)[number]>();
    for (const r of truth) if (stateOf(r) === c.id && (newest.get(r.report.path)?.report.at ?? -Infinity) <= r.report.at) newest.set(r.report.path, r);
    return [c.id, newest.size ? [...newest.values()].reduce((n, r) => n + r.failed!, 0) : null];
  }));
}

/**
 * Which versions of each report path retention keeps (DATA-5): the newest `keep`; then, for each
 * release tag's commit, the newest version whose state it is; then, for each first-parent commit, the
 * newest version whose state it is; releases and commits each newest commit first, by the commit's
 * time; at most `cap` in all. Kept in the order chosen; dropped oldest first.
 */
export function retained(s: Scenario, { keep = 60, cap = 200 } = {}): Record<string, { kept: string[]; dropped: string[] }> {
  const truth = Object.values(reportTruth(s));
  const releases = new Set(releaseTags(s));
  const tagged = s.steps.flatMap((st) => {
    const name = typeof st.tag === "string" ? st.tag : st.tag?.name;
    return name !== undefined && releases.has(name) ? [typeof st.tag === "object" ? (st.tag.on ?? st.id) : st.id] : [];
  });
  const at = new Map(s.steps.map((st) => [st.id, st.at]));
  const newestFirst = (ids: string[]) => [...ids].sort((a, b) => at.get(b)! - at.get(a)!);
  const commits = [...newestFirst(tagged), ...newestFirst(firstParents(s).map((c) => c.id))];
  const out: Record<string, { kept: string[]; dropped: string[] }> = {};
  for (const path of new Set(truth.map((r) => r.report.path))) {
    // Newest first; of two at the same time, the one read later.
    const versions = truth.filter((r) => r.report.path === path).reverse().sort((a, b) => b.report.at - a.report.at);
    const kept = new Set(versions.slice(0, keep).map((r) => r.report.id));
    for (const c of commits) {
      if (kept.size >= cap) break;
      const v = versions.find((r) => stateOf(r) === c);
      if (v) kept.add(v.report.id);
    }
    out[path] = { kept: [...kept], dropped: versions.filter((r) => !kept.has(r.report.id)).reverse().map((r) => r.report.id) };
  }
  return out;
}
