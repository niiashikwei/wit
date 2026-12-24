/**
 * The timeline strip's own rows (ARCH-28, §The stage): what the strip draws around a range, from Tier 0's
 * rows alone (the metadata pass's commits and file spans), so it never waits on the fold. The main band's
 * domain is [A − 10% of the range, max(B, B₀)]: one column per commit, or per bucket of commits past
 * STRIP_COLS, with A, B and B₀ always a column's end, each with its SHA, time, masked subject (a commit's
 * column only: a bucket has none, which keeps the frames within FRAMES_MAX) and the files it changed by section (code, tests, API, Data, Infra: path classes, by file). Around it the whole
 * horizon as an overview band (files changed per bucket), every held tag, and the deploy and failed-CI
 * markers the main store holds for commits History holds. The bucketing is pure; `stripOf` reads.
 */
import type { DatabaseSync } from "node:sqlite";
import { isTestFile } from "../../core/code.ts";
import type { ReleaseTag } from "./range.ts";
import { pathClass, subjectOf } from "./summary.ts";

/** The main band's columns at most: a histogram bucket is at least 2 px, so a strip up to 1,200 px wide needs no more. */
export const STRIP_COLS = 600;
/** The overview band's columns: the whole horizon in a 6 px band. */
export const OVERVIEW_COLS = 120;
/** The most tags and markers listed (the newest), so a repo tagging every commit keeps the answer small. */
export const STRIP_MARKS = 400;
/** The histogram's stack, bottom up: every file a commit changed is in exactly one. */
export const STRIP_SECTIONS = ["code", "tests", "api", "data", "infra"] as const;
export type StripSection = (typeof STRIP_SECTIONS)[number];

/** A changed file's section in the histogram: its path class (API, Data, Infra), else a test, else code (source or not). */
export const stripSection = (path: string): StripSection => pathClass(path) ?? (isTestFile(path) ? "tests" : "code");

/** The main band's domain: from 10% of the range before A (never below the first commit held) to the later of B and B₀. */
export function stripDomain(r: { first: number; from: number; to: number; b0: number }): { from: number; to: number } {
  return { from: Math.max(r.first, r.from - Math.ceil((r.to - r.from) / 10)), to: Math.max(r.to, r.b0) };
}

/**
 * The columns' ends over [from, to]: every commit when there are at most `cols`, else every
 * ceil(n / cols)-th from `from`, with `to` and each of `keep` (A, B, B₀ inside the domain) always an end.
 */
export function stripEnds({ from, to }: { from: number; to: number }, keep: readonly number[], cols = STRIP_COLS): number[] {
  const size = Math.max(1, Math.ceil((to - from + 1) / cols));
  const ends = new Set<number>();
  for (let p = from; p <= to; p += size) ends.add(p);
  for (const p of [to, ...keep]) if (p >= from && p <= to) ends.add(p);
  return [...ends].sort((a, b) => a - b);
}

/** The overview band over [first, last]: `cols` buckets at most, each with its last position and the files changed in it. */
export function overviewOf(rows: readonly { pos: number; files: number }[], first: number, last: number, cols = OVERVIEW_COLS): { bucket: number; pos: number[]; n: number[] } {
  const size = Math.max(1, Math.ceil((last - first + 1) / cols));
  const pos: number[] = [];
  const n: number[] = [];
  for (let p = first; p <= last; p += size) {
    pos.push(Math.min(p + size - 1, last));
    n.push(0);
  }
  for (const r of rows) if (r.pos >= first && r.pos <= last) n[Math.floor((r.pos - first) / size)]! += r.files;
  return { bucket: size, pos, n };
}

/** The newest `max` of a list in position order. */
const newest = <T extends { pos: number }>(xs: T[], max = STRIP_MARKS) => xs.sort((a, b) => a.pos - b.pos).slice(-max);

export type Strip = ReturnType<typeof stripOf>;

/**
 * The strip of the range (A, B] (positions): its domain's columns, the overview of the horizon
 * [refs.first, refs.b0], every held tag in it, and the markers: a deploy, or a CI run that failed, on a
 * commit History holds.
 */
export function stripOf(history: DatabaseSync, store: DatabaseSync, range: { from: number; to: number }, refs: { first: number; b0: number; tags: readonly ReleaseTag[] }, max = STRIP_COLS) {
  const domain = stripDomain({ first: refs.first, from: range.from, to: range.to, b0: refs.b0 });
  const ends = stripEnds(domain, [range.from, range.to, refs.b0], max);
  const bucket = Math.max(1, Math.ceil((domain.to - domain.from + 1) / max));
  const commits = new Map((history.prepare("select pos, sha, at, subject, files from commits_pos where pos >= ? and pos <= ?").all(refs.first, Math.max(domain.to, refs.b0)) as { pos: number; sha: string; at: number; subject: string | null; files: number }[]).map((c) => [c.pos, c]));
  const changed = history.prepare("select f.from_pos as pos, p.path from file_spans f join paths p on p.id = f.path_id where f.from_pos >= ? and f.from_pos <= ?").all(domain.from, domain.to) as { pos: number; path: string }[];
  const cols = { pos: [] as number[], sha: [] as string[], t: [] as number[], subject: [] as (string | null)[], ...Object.fromEntries(STRIP_SECTIONS.map((s) => [s, [] as number[]])) } as { pos: number[]; sha: string[]; t: number[]; subject: (string | null)[] } & Record<StripSection, number[]>;
  const at = new Map(ends.map((p, i) => [p, i]));
  for (const p of ends) {
    const c = commits.get(p)!;
    cols.pos.push(p);
    cols.sha.push(c.sha.slice(0, 12));
    cols.t.push(Math.round(c.at / 1000));
    cols.subject.push(bucket === 1 ? subjectOf(c.subject) : null);
    for (const s of STRIP_SECTIONS) cols[s].push(0);
  }
  // Each change counts in the first column ending at or after it.
  for (const { pos, path } of changed) {
    let i = at.get(pos);
    if (i === undefined) i = ends.findIndex((e) => e >= pos);
    cols[stripSection(path)][i]! += 1;
  }
  const posOf = history.prepare("select pos from commits_pos where sha = ?");
  const marks = (sql: string, kind: "deploy" | "ci") => [...new Set((store.prepare(sql).all() as { sha: string }[]).map((r) => (posOf.get(r.sha) as { pos: number } | undefined)?.pos).filter((p) => p !== undefined))].map((pos) => ({ kind, pos }));
  return {
    domain,
    bucket,
    cols,
    overview: overviewOf([...commits.values()], refs.first, refs.b0),
    horizon: { first: refs.first, b0: refs.b0 },
    tags: newest(refs.tags.filter((t) => t.pos >= refs.first && t.pos <= refs.b0).map((t) => ({ name: t.name, pos: t.pos }))),
    marks: newest([...marks("select distinct sha from deploys where sha is not null", "deploy"), ...marks("select distinct sha from ci_runs where conclusion = 'failure' and sha is not null", "ci")]),
  };
}
