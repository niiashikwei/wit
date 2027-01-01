/**
 * The one compare engine: says whether B differs from A, how sure we can be, and what else might
 * explain it. Every comparison in Wit goes through it: experiments (before and after a change),
 * practice arms (with and without), Actions (since applied), products (one against another) and,
 * later, trials.
 *
 * Each side is a set of units (a session, a task, a CI run), each a numerator and a denominator, so
 * a metric is a ratio of sums: a mean when every denominator is 1, a rate otherwise. The difference
 * B − A gets a 90% percentile-bootstrap interval from a seeded generator, so the same data always
 * gives the same answer. A difference counts only when its interval clears zero and it is at least
 * the smallest change worth calling one: 2 points for a rate, else 5% of A (and never under the
 * caller's own minimum). The labels are Wit's: Helping, No difference, Hurting, Too early. Known
 * confounders are always listed beside the verdict.
 *
 * Units can belong to a cluster (a session, CMP-10): tasks of one session share its model, its
 * project and its person's mood, so they are not independent. Clustered units are resampled a
 * cluster at a time, and the minimum counts clusters, so thirty tasks of one session are one piece
 * of evidence, not thirty.
 */
import type { DatabaseSync } from "node:sqlite";
import { isCodeFile, isTestFile } from "../core/code.ts";
import { count } from "../core/count.ts";
import { costOf, isPriced } from "../core/pricing.ts";

export type Verdict = "helping" | "none" | "hurting" | "early";
export const VERDICT_LABEL: Record<Verdict, string> = { helping: "Helping", none: "No difference", hurting: "Hurting", early: "Too early" };

/** One unit of evidence: its numerator and denominator. A unit with a zero denominator drops out. */
export interface Unit {
  num: number;
  den: number;
  /** The cluster it belongs to (a session); units of one cluster are resampled together. None: a cluster of its own. */
  cluster?: string;
}

export interface Interval {
  /** A's and B's ratio of sums; null when a side has nothing to count. */
  a: number | null;
  b: number | null;
  /** b − a. */
  delta: number | null;
  /** The interval for b − a; null when either side has too few units. */
  lo: number | null;
  hi: number | null;
  /** The interval for b / a, which reads better than a difference for costs and counts. */
  rlo: number | null;
  rhi: number | null;
  nA: number;
  nB: number;
  /** Clusters each side (equal to nA and nB when no unit names one). */
  kA: number;
  kB: number;
}

export interface Options {
  /** Which way is better for the metric. */
  better: "higher" | "lower";
  /** A rate (0..1): its smallest difference worth calling one is 2 points, not 5% of A. */
  rate?: boolean;
  /** The smallest difference worth calling one, at least; 0 by default. */
  minEffect?: number;
  /** Clusters (units, when none is named) each side needs before there is an interval; 5 by default. */
  minUnits?: number;
  /** Units each side needs too, however they cluster; 0 by default. */
  minObs?: number;
  seed?: number;
  resamples?: number;
  /** Two-sided coverage; 0.9 by default. */
  level?: number;
}

export interface Comparison extends Interval {
  verdict: Verdict;
  label: string;
  /** The interval spans zero but not only small differences: no difference shown yet. */
  unclear: boolean;
  /** The smallest difference that counted. */
  threshold: number | null;
  level: number;
  /** What else might explain a difference: always listed, empty only when none is known. */
  confounders: string[];
}

/** mulberry32: a small, fast, seedable generator of numbers in [0, 1). */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ratio = (units: Unit[]) => {
  let num = 0, den = 0;
  for (const u of units) {
    num += u.num;
    den += u.den;
  }
  return den ? num / den : null;
};

/** Units summed by cluster: what the bootstrap draws. A unit with no cluster is one of its own. */
function clustersOf(units: Unit[]): Unit[] {
  const out = new Map<unknown, Unit>();
  units.forEach((u, i) => {
    const key = u.cluster ?? i;
    const c = out.get(key);
    if (c) (c.num += u.num, (c.den += u.den));
    else out.set(key, { num: u.num, den: u.den });
  });
  return [...out.values()];
}

/**
 * Every unit counts none of its den, or all of it: any resample's sums are then 0 over its dens, or the same sum twice,
 * so it is that ratio (0 or 1) exactly, as the side's own is. A side with no units draws 0/0, no number, so it is drawn.
 */
const drawsOne = (units: Unit[]) => units.length > 0 && (units.every((u) => u.num === 0) || units.every((u) => u.num === u.den));

/** The difference B − A between two ratios of sums, with its bootstrap interval, resampling clusters. */
export function bootstrap(A: Unit[], B: Unit[], o: Pick<Options, "seed" | "resamples" | "minUnits" | "minObs" | "level"> = {}): Interval {
  const { seed = 1, resamples = 1000, minUnits = 5, minObs = 0, level = 0.9 } = o;
  const ua = A.filter((u) => u.den > 0), ub = B.filter((u) => u.den > 0);
  const a = clustersOf(ua), b = clustersOf(ub);
  const ra = ratio(a), rb = ratio(b);
  const out: Interval = { a: ra, b: rb, delta: ra !== null && rb !== null ? rb - ra : null, lo: null, hi: null, rlo: null, rhi: null, nA: ua.length, nB: ub.length, kA: a.length, kB: b.length };
  if (a.length < minUnits || b.length < minUnits || ua.length < minObs || ub.length < minObs) return out;
  const point = out.delta!;
  const r = ra ? rb! / ra : rb ? Infinity : 1;
  // Each side draws one ratio every time (0, or exactly 1): every resample is the estimate, so none is drawn.
  if (drawsOne(a) && drawsOne(b)) return { ...out, lo: point, hi: point, rlo: r, rhi: r };
  const rand = seeded(seed);
  const draw = (units: Unit[]) => {
    let num = 0, den = 0;
    for (let i = 0; i < units.length; i++) {
      const u = units[Math.floor(rand() * units.length)]!;
      num += u.num;
      den += u.den;
    }
    return num / den;
  };
  const diffs: number[] = [], ratios: number[] = [];
  for (let r = 0; r < resamples; r++) {
    const xa = draw(a), xb = draw(b);
    diffs.push(xb - xa);
    ratios.push(xa ? xb / xa : xb ? Infinity : 1);
  }
  const tail = (1 - level) / 2;
  const lowAt = Math.floor(tail * (resamples - 1)), highAt = Math.ceil((1 - tail) * (resamples - 1));
  diffs.sort((x, y) => x - y);
  ratios.sort((x, y) => x - y);
  // The interval always holds the estimate it is around.
  out.lo = Math.min(diffs[lowAt]!, point);
  out.hi = Math.max(diffs[highAt]!, point);
  out.rlo = Math.min(ratios[lowAt]!, r);
  out.rhi = Math.max(ratios[highAt]!, r);
  return out;
}

/** The verdict on an interval under the rules above, and the threshold it used. */
export function judge(r: Interval, o: Pick<Options, "better" | "rate" | "minEffect">): { verdict: Verdict; unclear: boolean; threshold: number | null } {
  if (r.lo === null || r.hi === null) return { verdict: "early", unclear: false, threshold: null };
  const threshold = Math.max(o.minEffect ?? 0, o.rate ? 0.02 : 0.05 * Math.abs(r.a!));
  const up = r.lo > 0, down = r.hi < 0;
  const none = (unclear: boolean) => ({ verdict: "none" as const, unclear, threshold });
  if (Math.abs(r.lo) < threshold && Math.abs(r.hi) < threshold) return none(false);
  if (!up && !down) return none(true);
  if (Math.abs(r.delta!) < threshold) return none(false);
  return { verdict: up === (o.better === "higher") ? "helping" : "hurting", unclear: false, threshold };
}

/** Compares B (with, after, the product asked about) against A (without, before, the baseline). */
export function compareUnits(A: Unit[], B: Unit[], o: Options, confounders: string[] = []): Comparison {
  const r = bootstrap(A, B, o);
  const j = judge(r, o);
  return { ...r, ...j, label: VERDICT_LABEL[j.verdict], level: o.level ?? 0.9, confounders };
}

/**
 * Compares plain values (seconds, dollars, scores): each is a unit, so the metric is a mean. With
 * `clusters`, each value's cluster (its session) sits at the same index.
 */
export function compareValues(a: readonly number[], b: readonly number[], o: Options, confounders: string[] = [], clusters?: { a: readonly string[]; b: readonly string[] }): Comparison {
  const units = (xs: readonly number[], c?: readonly string[]) => xs.map((num, i): Unit => (c ? { num, den: 1, cluster: c[i] } : { num, den: 1 }));
  return compareUnits(units(a, clusters?.a), units(b, clusters?.b), o, confounders);
}

export function median(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Before and after a moment are different times: anything else that changed then may explain a difference. */
export const PERIOD_CONFOUNDER = "Before and after are different periods: anything else that changed in that time (models, the work itself, other tools) may explain some of the difference.";

// ---------------------------------------------------------------- sessions and commits compared

const DAY = 86_400_000;

interface SessionFact {
  start: number;
  prompts: number;
  replies: number;
  tokens: number;
  cost: number;
  priced: boolean;
  input: number;
  cached: number;
  calls: number;
  errors: number;
  models: Map<string, number>;
  /** The skills, agents and MCP servers it used: skill:x, agent:x, mcp:server. */
  tools: Set<string>;
}

/** One commit: its code files, whether it touched tests, whether a later commit reverted it, and who co-wrote it. */
interface CommitFact {
  at: number;
  codeFiles: number;
  tests: boolean;
  reverted: boolean;
  products: string[];
}

export interface MetricComparison extends Comparison {
  id: string;
  name: string;
  unit: "usd" | "tokens" | "pct" | "count";
  /** What one unit of evidence is: a session (its metric per prompt or per call) or a commit. */
  per: "session" | "commit";
}

interface MetricDef<T> {
  id: string;
  name: string;
  unit: MetricComparison["unit"];
  better: "higher" | "lower";
  unitOf: (x: T) => Unit;
}

/**
 * The units are sessions, but every metric is normalised per prompt or per tool call, never per
 * session: cost per session swings with the mix of short and long sessions.
 */
export const SESSION_METRICS: MetricDef<SessionFact>[] = [
  { id: "costPerPrompt", name: "Cost per prompt", unit: "usd", better: "lower", unitOf: (s) => (s.priced && s.replies ? { num: s.cost, den: s.prompts } : { num: 0, den: 0 }) },
  { id: "tokensPerPrompt", name: "Tokens per prompt", unit: "tokens", better: "lower", unitOf: (s) => (s.replies ? { num: s.tokens, den: s.prompts } : { num: 0, den: 0 }) },
  { id: "cacheHit", name: "Input served from cache", unit: "pct", better: "higher", unitOf: (s) => ({ num: s.cached, den: s.input }) },
  { id: "toolErrors", name: "Tool calls that fail", unit: "pct", better: "lower", unitOf: (s) => ({ num: s.errors, den: s.calls }) },
];

/** Per commit: each product's commits are those it co-wrote (its Co-Authored-By trailer or mark). */
export const COMMIT_METRICS: MetricDef<CommitFact>[] = [
  { id: "filesPerCommit", name: "Code files per commit", unit: "count", better: "lower", unitOf: (c) => ({ num: c.codeFiles, den: 1 }) },
  { id: "testsInCommits", name: "Commits that include tests", unit: "pct", better: "higher", unitOf: (c) => ({ num: c.tests ? 1 : 0, den: 1 }) },
  { id: "revertedCommits", name: "Commits later reverted", unit: "pct", better: "lower", unitOf: (c) => ({ num: c.reverted ? 1 : 0, den: 1 }) },
];

/** The tool id a tool, skill or agent run counts toward, if any: the skill, the agent, or an MCP tool's server. */
function toolOf(kind: string, name: string): string | null {
  if (kind === "skill" || kind === "agent") return `${kind}:${name}`;
  const m = name.match(/^mcp__(.+?)__/);
  return m ? `mcp:${m[1]}` : null;
}

/** Each session in the range, of one product or (null) of any: its facts, from the store. */
function sessions(db: DatabaseSync, product: string | null, from: number, to: number): SessionFact[] {
  const facts = new Map<string, SessionFact>();
  const get = (id: string, at: number) => {
    let f = facts.get(id);
    if (!f) facts.set(id, (f = { start: at, prompts: 0, replies: 0, tokens: 0, cost: 0, priced: true, input: 0, cached: 0, calls: 0, errors: 0, models: new Map(), tools: new Set() }));
    f.start = Math.min(f.start, at);
    return f;
  };
  const q = { p: product, from, to };
  const usage = db.prepare("select session, at, model, tokens_in, tokens_out, tokens_cached, tokens_write, tokens_write_1h from usage where (:p is null or product = :p) and at >= :from and at <= :to").all(q) as { session: string; at: number; model: string | null; tokens_in: number; tokens_out: number; tokens_cached: number; tokens_write: number; tokens_write_1h: number }[];
  for (const u of usage) {
    const f = get(u.session, u.at);
    const t = u.tokens_in + u.tokens_out + u.tokens_cached;
    f.replies++;
    f.tokens += t;
    f.cost += costOf(u.model, { tokensIn: u.tokens_in, tokensOut: u.tokens_out, tokensCached: u.tokens_cached, tokensWrite: u.tokens_write, tokensWrite1h: u.tokens_write_1h });
    f.priced &&= isPriced(u.model);
    f.input += u.tokens_in + u.tokens_cached;
    f.cached += u.tokens_cached;
    const model = u.model ?? "unknown";
    f.models.set(model, (f.models.get(model) ?? 0) + t);
  }
  for (const p of db.prepare("select session, at from prompts where (:p is null or product = :p) and at >= :from and at <= :to").all(q) as { session: string; at: number }[]) get(p.session, p.at).prompts++;
  for (const c of db.prepare("select session, started_at as at, kind, name, outcome from runs where kind in ('tool', 'skill', 'agent') and (:p is null or product = :p) and started_at >= :from and started_at <= :to").all(q) as { session: string; at: number; kind: string; name: string; outcome: string }[]) {
    const f = get(c.session, c.at);
    const tool = toolOf(c.kind, c.name);
    if (tool) f.tools.add(tool);
    if (c.kind !== "tool" || (c.outcome !== "ok" && c.outcome !== "error")) continue;
    f.calls++;
    if (c.outcome === "error") f.errors++;
  }
  return [...facts.values()];
}

/** Each commit in the range (merges left out), of one product's (null: any). */
function commits(db: DatabaseSync, product: string | null, from: number, to: number): CommitFact[] {
  // A revert names what it reverts by a full or short sha ("?" when it doesn't say).
  const reverts = (db.prepare("select revert_of from commits where length(revert_of) >= 7").all() as { revert_of: string }[]).map((r) => r.revert_of);
  // Only the product's own commits (its name one of the trailer's comma-separated list), and their files in one read:
  // a read per commit, or of every commit's files, took most of Discover's time on a long history.
  const mine = "c.is_merge = 0 and c.at >= :from and c.at <= :to and (:product is null or instr(',' || c.products || ',', ',' || :product || ',') > 0)";
  const q = { from, to, product };
  const rows = db.prepare(`select c.sha, c.at, c.products, c.tests from commits c where ${mine} order by c.at`).all(q) as { sha: string; at: number; products: string; tests: number }[];
  const codeFiles = new Map<string, number>();
  for (const f of db.prepare(`select f.sha, f.path from commit_files f join commits c on c.sha = f.sha where ${mine}`).all(q) as { sha: string; path: string }[])
    if (isCodeFile(f.path) && !isTestFile(f.path)) codeFiles.set(f.sha, (codeFiles.get(f.sha) ?? 0) + 1);
  return rows.map((c) => ({
    at: c.at,
    codeFiles: codeFiles.get(c.sha) ?? 0,
    tests: c.tests === 1,
    reverted: reverts.some((r) => c.sha.startsWith(r)),
    products: c.products ? c.products.split(",") : [],
  }));
}

function topModel(facts: SessionFact[]): { model: string; share: number } | null {
  const m = new Map<string, number>();
  let total = 0;
  for (const f of facts) for (const [k, v] of f.models) (m.set(k, (m.get(k) ?? 0) + v), (total += v));
  const top = [...m].sort((x, y) => y[1] - x[1])[0];
  return top && total ? { model: top[0], share: top[1] / total } : null;
}

/**
 * What else differs between two sets of sessions, beside what is being compared. `among` puts a
 * side's label in a sentence ("in Codex CLI", "with github").
 */
function confoundersOf(A: SessionFact[], B: SessionFact[], la: string, lb: string, o: { among: (l: string) => string; work: string }): string[] {
  const out: string[] = [];
  const ma = median(A.map((s) => s.start)), mb = median(B.map((s) => s.start));
  if (ma !== null && mb !== null && Math.abs(mb - ma) > 14 * DAY)
    out.push(`Sessions ${o.among(lb)} are mostly ${mb > ma ? "more recent" : "earlier"} (by about ${Math.round(Math.abs(mb - ma) / DAY)} days), so other changes in that time may explain some of the difference.`);
  const ta = topModel(A), tb = topModel(B);
  if (ta && tb && (ta.model !== tb.model || Math.abs(ta.share - tb.share) > 0.3))
    out.push(`The model mix differs: ${o.among(la)} it is ${Math.round(ta.share * 100)}% ${ta.model}, ${o.among(lb)} ${Math.round(tb.share * 100)}% ${tb.model}. The model changes cost and quality as much as anything compared here.`);
  const pa = median(A.map((s) => s.prompts)), pb = median(B.map((s) => s.prompts));
  if (pa && pb && (pa / pb > 2 || pb / pa > 2))
    out.push(`Sessions differ in size: a typical session has ${count(pa, "prompt")} ${o.among(la)} and ${pb} ${o.among(lb)}. Different kinds of work cost differently.`);
  out.push(o.work);
  return out;
}

/** A side-by-side of two sets of sessions (and, when given, commits), metric by metric, with one overall verdict about B. */
function byMetric(A: SessionFact[], B: SessionFact[], confounders: string[], o: Pick<Options, "seed" | "resamples" | "minUnits">, commitsAB: [CommitFact[], CommitFact[]] | null = null) {
  const compare = <T,>(m: MetricDef<T>, a: T[], b: T[], per: MetricComparison["per"]): MetricComparison => ({ id: m.id, name: m.name, unit: m.unit, per, ...compareUnits(a.map(m.unitOf), b.map(m.unitOf), { ...o, better: m.better, rate: m.unit === "pct" }, confounders) });
  const metrics: MetricComparison[] = [
    ...SESSION_METRICS.map((m) => compare(m, A, B, "session")),
    ...(commitsAB ? COMMIT_METRICS.map((m) => compare(m, commitsAB[0], commitsAB[1], "commit")) : []),
  ];
  const decided = metrics.filter((m) => m.verdict !== "early");
  const gains = metrics.filter((m) => m.verdict === "helping").map((m) => m.name);
  const losses = metrics.filter((m) => m.verdict === "hurting").map((m) => m.name);
  const verdict: Verdict = !decided.length ? "early" : gains.length && !losses.length ? "helping" : losses.length && !gains.length ? "hurting" : "none";
  return {
    unitsA: A.length, unitsB: B.length,
    commitsA: commitsAB ? commitsAB[0].length : null, commitsB: commitsAB ? commitsAB[1].length : null,
    metrics, verdict, label: VERDICT_LABEL[verdict], mixed: gains.length > 0 && losses.length > 0, gains, losses, confounders,
  };
}

/**
 * Sessions and commits since a moment (B) against the same span before it (A), across products, or
 * one product's (CMP-7): what Discover's trials and "before/after" questions are judged by. The
 * periods always differ.
 */
export function comparePeriods(db: DatabaseSync, at: number, from: number, to: number, o: Pick<Options, "seed" | "resamples" | "minUnits"> & { product?: string | null } = {}) {
  const p = o.product ?? null;
  const A = sessions(db, p, from, at - 1), B = sessions(db, p, at, to);
  return { at, labelA: "Before", labelB: "Since", ...byMetric(A, B, [PERIOD_CONFOUNDER], o, [commits(db, p, from, at - 1), commits(db, p, at, to)]) };
}

/**
 * One product's sessions and commits (B) against another's (A) in the same range, metric by metric:
 * per prompt (cost, tokens), per call (cache use, tool errors) and per commit (each product's commits
 * by its co-author trailer). A verdict is about B: Helping means B does better.
 */
export function compareProducts(db: DatabaseSync, a: string, b: string, from: number, to: number, labels: { a: string; b: string } = { a, b }, o: Pick<Options, "seed" | "resamples" | "minUnits"> = {}) {
  const A = sessions(db, a, from, to), B = sessions(db, b, from, to);
  const confounders = confoundersOf(A, B, labels.a, labels.b, { among: (l) => `in ${l}`, work: "The two products may have been used for different kinds of work." });
  return { a, b, labelA: labels.a, labelB: labels.b, ...byMetric(A, B, confounders, o, [commits(db, a, from, to), commits(db, b, from, to)]) };
}

/**
 * Sessions in the range that used a tool (B: a skill, an agent or an MCP server) against those that
 * didn't (A). Commits can't be told apart by the tools their sessions used, so only session metrics.
 */
export function compareTool(db: DatabaseSync, tool: string, from: number, to: number, label = tool.replace(/^\w+:/, ""), o: Pick<Options, "seed" | "resamples" | "minUnits"> = {}) {
  const all = sessions(db, null, from, to);
  const B = all.filter((s) => s.tools.has(tool)), A = all.filter((s) => !s.tools.has(tool));
  const labelA = `Without ${label}`, labelB = `With ${label}`;
  const confounders = confoundersOf(A, B, labelA, labelB, { among: (l) => l.charAt(0).toLowerCase() + l.slice(1), work: `Sessions that used ${label} may have been a different kind of work from those that didn't: a tool is picked for the task.` });
  return { tool, labelA, labelB, ...byMetric(A, B, confounders, o) };
}

/** Tools that can be compared over a range: used in some sessions but not all, the most evidence a side first. */
export function comparableTools(db: DatabaseSync, from: number, to: number): { id: string; label: string; with: number; without: number }[] {
  const all = sessions(db, null, from, to);
  const counts = new Map<string, number>();
  for (const s of all) for (const id of s.tools) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts]
    .filter(([, n]) => n < all.length)
    .map(([id, n]) => ({ id, label: id.replace(/^\w+:/, ""), with: n, without: all.length - n }))
    .sort((x, y) => Math.min(y.with, y.without) - Math.min(x.with, x.without) || y.with - x.with || x.id.localeCompare(y.id));
}
