/**
 * A History range's ends as a tool takes them (ARCH-25, §Links): `from`, `to` and `at` each name a
 * commit as 7–64 hex characters, a tag, a release name (`releaseRange`) or `HEAD` (B₀), never a date
 * as in wit_compare. A malformed value is refused (`Invalid: …`, a 400 or MCP's isError, naming the
 * accepted forms); a well-formed one no tag, release or stored commit has is a named state with the
 * default range still drawn. Pure: the tags, B₀ and the commit lookup are handed in.
 */
import { type DefaultRange, type RangeEnd, releaseRange, type ReleaseTag, type Rule } from "./range.ts";

/**
 * The grammar every History tool's `from`, `to` and `at` carry in their inputSchema: a ref of 1–100
 * name characters starting with a letter or digit (so never an option), with no `..`, no `~`, `^` or
 * `:` (so no revision arithmetic), not ending `.lock`, and not a date.
 */
export const REF_PATTERN = "^(?!.*\\.\\.)(?!.*\\.lock$)(?!\\d{4}-\\d{2}-\\d{2}$)[A-Za-z0-9][A-Za-z0-9._/+-]{0,99}$";
const REF = new RegExp(REF_PATTERN);

/** What a History tool's description and its refusals say about the ends. */
export const REF_FORMS = "at/from/to are commits (SHA, tag, release or HEAD), not dates as in wit_compare: 7–64 hex characters, a tag name, a release name such as v2.11, or HEAD";

/** A ref from a tool's input: none when absent or empty; `Invalid: …` naming the accepted forms when malformed. */
export function refInput(v: unknown, name: "from" | "to" | "at"): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || !REF.test(v)) throw new Error(`Invalid: ${name}: ${REF_FORMS}`);
  return v;
}

/** What resolving a range reads: every tag and the release tags pinned to main's line, B₀, the first commit held, a stored commit's position by SHA prefix, a position's SHA, and the default range. */
export type RefContext = {
  tags: readonly ReleaseTag[];
  releases: readonly ReleaseTag[];
  b0: number;
  first: number;
  commit: (hex: string) => number | null;
  sha: (pos: number) => string;
  defaults: DefaultRange;
};
/** A range as asked, resolved: its ends, `at`, the rule that chose it (null when asked for), its commits, and the named state when it isn't what was asked. */
export type Resolved = { from: RangeEnd; to: RangeEnd; at: number; rule: Rule | null; n: number; notice: string | null };

const HEX = /^[0-9a-fA-F]{7,64}$/;
const short = (s: string) => s.slice(0, 7);

/** One end: HEAD is B₀; a tag; a release name's last patch; a stored commit; else what it is not. */
function endOf(ref: string, ctx: RefContext): RangeEnd | string {
  if (ref === "HEAD") return { pos: ctx.b0, tag: null };
  const tag = ctx.tags.find((t) => t.name === ref);
  if (tag) return { pos: tag.pos, tag: tag.name };
  const release = releaseRange(ref, ctx.releases);
  if (release) return release.to;
  const pos = HEX.test(ref) ? ctx.commit(ref.toLowerCase()) : null;
  if (pos !== null) return { pos, tag: ctx.tags.find((t) => t.pos === pos)?.name ?? null };
  return HEX.test(ref) ? `Commit ${short(ref)} isn't in this clone` : `No release ${ref}`;
}

/** The release before `to` by rule 2 (releaseRange's start for a release), else the latest release below it, else the first commit held. */
function before(to: RangeEnd, ctx: RefContext): RangeEnd {
  const named = to.tag === null ? null : releaseRange(to.tag, ctx.releases);
  if (named) return named.from;
  const prev = ctx.releases.filter((r) => r.pos < to.pos).sort((x, y) => x.pos - y.pos).at(-1);
  return prev ? { pos: prev.pos, tag: prev.name } : { pos: ctx.first, tag: null };
}

/**
 * The range asked for: both ends absent is the default range; only `from` runs to B₀; only `to` starts
 * at the release before it. An end nothing names gives the default range with its named state ("No
 * release v2.99", "Commit a1b2c3 isn't in this clone"); A after B is kept as asked with "swap from and
 * to"; `at` is B unless it names a commit in [A, B].
 */
export function resolveRange(q: { from: string | null; to: string | null; at: string | null }, ctx: RefContext): Resolved {
  const d = ctx.defaults;
  const fallback = (notice: string | null): Resolved => ({ from: d.from, to: d.to, at: d.to.pos, rule: d.rule, n: d.n, notice });
  if (q.from === null && q.to === null) return withAt({ from: d.from, to: d.to, rule: d.rule, n: d.n }, q.at, ctx);
  const a = q.from === null ? null : endOf(q.from, ctx);
  const b = q.to === null ? { pos: ctx.b0, tag: null } : endOf(q.to, ctx);
  if (typeof a === "string") return fallback(a);
  if (typeof b === "string") return fallback(b);
  const from = a ?? before(b, ctx);
  const named = (e: RangeEnd) => `${e.tag ?? short(ctx.sha(e.pos))}, ${short(ctx.sha(e.pos))}`;
  if (from.pos > b.pos) return { from, to: b, at: b.pos, rule: null, n: 0, notice: `from (${named(from)}) is after to (${named(b)}): swap from and to` };
  return withAt({ from, to: b, rule: null, n: b.pos - from.pos }, q.at, ctx);
}

/** `at` in a range: B unless it names a commit in [A, B], else B with what it is not. */
function withAt(range: Omit<Resolved, "at" | "notice">, ref: string | null, ctx: RefContext): Resolved {
  const { from, to } = range;
  const at = ref === null ? to : endOf(ref, ctx);
  if (typeof at === "string") return { ...range, at: to.pos, notice: at };
  if (at.pos < from.pos || at.pos > to.pos) return { ...range, at: to.pos, notice: `at (${ref}) is outside the range: showing its end` };
  return { ...range, at: at.pos, notice: null };
}
