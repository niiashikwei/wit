/**
 * The range-truth oracle (§3 lifecycle): for any range (A, B] on main's first-parent line, what each
 * declared finding is in it, worked out from the step declarations alone by interval arithmetic over
 * declared ids. A finding's lifetimes are the runs of first-parent commits it holds at; nothing here
 * looks at a commit's files or works out a finding from code, so the answers never come from the
 * code they check. Part of the declaration layer: it imports only scenario-types.ts and truth.ts.
 *
 * - **Introduced**: it holds at B, and its current lifetime started in (A, B].
 * - **Reintroduced**: the same, and an earlier lifetime closed in (A, B].
 * - **Worse**: it holds at A and B in one lifetime, with a higher severity at B; **worse since** is its
 *   latest rise in (A, B].
 * - **Carried**: it holds at A and B in one lifetime, not worse.
 * - **Fixed**: it held at A and not at B.
 * - An **event** (git-proxy TDD, the design breach) in (A, B] is introduced at its commit and never
 *   carried or fixed.
 *
 * Entities (2.14) are added, changed or removed by their declared state at A against B (`entityTruth`).
 *
 * A commit's Replay (2.14, PRAC-31; `replays`): red-then-green clears its git-proxy TDD events (family
 * tdd, likely); already passed and did not pass clear them too and add a replayed flag, an event
 * (`replayed@<step>`, tdd, not likely) on the files it names and those of the test-afters it clears
 * (none: no flag); inconclusive, not
 * runnable and no tests change nothing (`replayTruth`).
 *
 * Blame is the commit that started the lifetime (for fixed: the one that ended it), named on main's
 * line; a finding that came in through a merge also names the side commit it came from (`via`).
 */
import { entityStates, type Family, type FlagState, flagStates, type LifecycleClass, parentsOf, same, type Scenario, type Step, taggedSteps } from "./scenario-types.ts";
import { firstParents, releaseTags } from "./truth.ts";

export type { LifecycleClass };

/** The lifecycle classes, in the words the catalogue uses ("worse-since" is a worse finding's latest rise). */
export const CLASSES = ["introduced", "reintroduced", "worse", "worse-since", "carried", "fixed"] as const;

export type RangeFinding = {
  id: string;
  class: LifecycleClass;
  family: Family;
  rule: string;
  /** At B (at A for a fixed one). */
  severity: number;
  subjects: string[];
  likely: boolean;
  event: boolean;
  /** Introduced in (the start of its current lifetime), or fixed in; `via` the side commit a merge brought it from; exact unless it starts at or below the lowest commit read (`folded`). */
  blame: { step: string; via?: string; exact: boolean };
  worseSince?: string;
  /** For a cycle fixed by merging into another: the survivor. */
  into?: string;
};

export type RangeTruth = { from: string; to: string; swap?: true; findings: RangeFinding[]; order: string[][] };

/** Main's first-parent line, oldest first, and each commit's position on it. */
export function mainLine(s: Scenario): { steps: Step[]; pos: Map<string, number> } {
  const steps = firstParents(s);
  return { steps, pos: new Map(steps.map((st, i) => [st.id, i])) };
}

/** Main's first-parent line, and each range end's position on it: an id off the line is refused by name. */
function placed(s: Scenario): { steps: Step[]; at: (id: string) => number } {
  const { steps, pos } = mainLine(s);
  const at = (id: string) => {
    const p = pos.get(id);
    if (p === undefined) throw new Error(`${id} is not a commit on main's first-parent line`);
    return p;
  };
  return { steps, at };
}

/** The step a commit is pinned to on main's line: itself, or the line commit it was cut from. */
export function cutFrom(s: Scenario, id: string): string {
  const { pos } = mainLine(s);
  const parents = parentsOf(s);
  let at: string | undefined = id;
  while (at !== undefined && !pos.has(at)) at = parents.get(at)![0];
  if (at === undefined) throw new Error(`${id} was never cut from main`);
  return at;
}

/** Per line commit, the side commits its merge brings in (those its merged parents reach and its first parent doesn't), oldest first. */
function broughtIn(s: Scenario, line: Step[]): Step[][] {
  const parents = parentsOf(s);
  const ancestors = (from: string[]) => {
    const seen = new Set<string>();
    for (const todo = [...from]; todo.length; ) {
      const x = todo.pop()!;
      if (!seen.has(x)) (seen.add(x), todo.push(...parents.get(x)!));
    }
    return seen;
  };
  return line.map((st) => {
    const [first, ...merged] = parents.get(st.id)!;
    if (!merged.length) return [];
    const mine = ancestors(first === undefined ? [] : [first]);
    const side = ancestors(merged);
    return s.steps.filter((x) => side.has(x.id) && !mine.has(x.id));
  });
}

/** Whether a step's own declarations start a lifetime for `id`: it introduces it, or regroups into it as a new group. */
const starts = (st: Step, id: string) => (st.introduces ?? []).some((f) => f.id === id) || (st.regroups ?? []).some((r) => r.survivor !== id && r.into.some((f) => f.id === id));
/** The survivor a step merges `id` into, if it does. */
const mergedInto = (st: Step, id: string) => (st.regroups ?? []).find((r) => r.survivor !== id && r.from.includes(id) && !r.into.some((f) => f.id === id))?.survivor;

const GROUP: Record<LifecycleClass, number> = { introduced: 0, reintroduced: 0, worse: 0, carried: 1, fixed: 2 };
/** Cycles and layer breaks (the coupling and layering family) come first. */
const weight = (f: RangeFinding) => (f.family === "cycles" || f.family === "coupling" ? 0 : 1);
const rankKey = (f: RangeFinding) => [GROUP[f.class], weight(f), -f.severity, f.blame.exact ? 0 : 1];

/**
 * The order rankFindings must give (§Summary): introduced, reintroduced and worse; then carried; then
 * fixed; then family weight (cycles and layer breaks first); then severity, higher first; then exact
 * blame before bounded. The plan orders nothing further, so findings equal on all of these form one
 * tier (listed by id), and any order within a tier is right.
 */
export function ranked(fs: RangeFinding[]): string[][] {
  const sorted = [...fs].sort((x, y) => {
    const [kx, ky] = [rankKey(x), rankKey(y)];
    const d = kx.findIndex((v, i) => v !== ky[i]);
    return d >= 0 ? kx[d]! - ky[d]! : x.id < y.id ? -1 : 1;
  });
  const out: string[][] = [];
  sorted.forEach((f, i) => {
    if (i && rankKey(sorted[i - 1]!).join() === rankKey(f).join()) out.at(-1)!.push(f.id);
    else out.push([f.id]);
  });
  return out;
}

/**
 * Each declared finding's class in (A, B] (step ids on main's first-parent line), with its blame, and
 * the order rankFindings must give. `folded` is the lowest commit read: a lifetime starting there or
 * earlier is only known to start at or before it (bounded). A after B is no range: it says to swap.
 */
export function rangeTruth(s: Scenario, from: string, to: string, { folded }: { folded?: string } = {}): RangeTruth {
  const { steps, at } = placed(s);
  const [a, b] = [at(from), at(to)];
  const floor = folded === undefined ? -1 : at(folded);
  if (a > b) return { from, to, swap: true, findings: [], order: [] };
  const states = flagStates(s, steps.map((st) => st.id));
  const held = steps.map((st) => states.get(st.id)!);
  const side = broughtIn(s, steps);
  const via = (i: number, id: string) => (starts(steps[i]!, id) ? undefined : side[i]!.findLast((st) => starts(st, id))?.id);
  const closes = (i: number, id: string) => held[i - 1]!.has(id) && !held[i]!.has(id);
  const base = (f: FlagState) => ({ id: f.id, family: f.family, rule: f.rule, severity: f.severity, subjects: f.subjects, likely: f.likely, event: false });
  const findings: RangeFinding[] = [];
  for (const id of new Set([...held[a]!.keys(), ...held[b]!.keys()])) {
    const [atA, atB] = [held[a]!.get(id), held[b]!.get(id)];
    if (!atB) {
      let end = b;
      while (!closes(end, id)) end--;
      const into = [steps[end]!, ...side[end]!].map((st) => mergedInto(st, id)).find((x) => x !== undefined);
      findings.push({ ...base(atA!), class: "fixed", blame: { step: steps[end]!.id, exact: true }, ...(into ? { into } : {}) });
      continue;
    }
    let start = b;
    while (start > 0 && held[start - 1]!.has(id)) start--;
    const blame = { step: steps[start]!.id, ...(via(start, id) ? { via: via(start, id) } : {}), exact: start > floor };
    if (start > a) {
      const back = Array.from({ length: b - a }, (_, k) => a + 1 + k).some((i) => closes(i, id));
      findings.push({ ...base(atB), class: back ? "reintroduced" : "introduced", blame });
    } else if (atB.severity > atA!.severity) {
      let since = b;
      while (held[since]!.get(id)!.severity <= held[since - 1]!.get(id)!.severity) since--;
      findings.push({ ...base(atB), class: "worse", blame, worseSince: steps[since]!.id });
    } else findings.push({ ...base(atB), class: "carried", blame });
  }
  for (let i = a + 1; i <= b; i++) {
    const replay = replayOf(steps[i]!);
    for (const st of [...side[i]!, steps[i]!]) {
      for (const e of st.events ?? []) {
        if (st === steps[i] && replay.cleared.includes(e.id)) continue;
        findings.push({ id: e.id, class: "introduced", family: e.family, rule: e.rule, severity: e.severity ?? 1, subjects: e.subjects, likely: e.likely ?? false, event: true, blame: { step: steps[i]!.id, ...(st === steps[i] ? {} : { via: st.id }), exact: true } });
      }
    }
    // The files it names, and those of the test-afters it clears.
    const afters = (steps[i]!.events ?? []).filter((e) => e.rule === "test-after" && replay.cleared.includes(e.id)).flatMap((e) => e.subjects);
    const subjects = [...new Set([...(steps[i]!.replays?.subjects ?? []), ...afters])].sort();
    if (replay.effect === "flag" && subjects.length) {
      findings.push({ id: `${REPLAYED}@${steps[i]!.id}`, class: "introduced", family: "tdd", rule: REPLAYED, severity: 1, subjects, likely: false, event: true, blame: { step: steps[i]!.id, exact: true } });
    }
  }
  const order = ranked(findings);
  const rank = new Map(order.flat().map((id, i) => [id, i]));
  return { from, to, findings: findings.sort((x, y) => rank.get(x.id)! - rank.get(y.id)!), order };
}

/** The replayed flag's rule. */
const REPLAYED = "replayed";
/** What a commit's replay does to its TDD evidence. */
export type ReplayCase = { step: string; verdict: string; effect: "clears" | "flag" | "none"; cleared: string[] };

/** A step's replay: what it does, and the git-proxy TDD events (family tdd, likely) it clears. */
function replayOf(st: Step): Omit<ReplayCase, "step" | "verdict"> {
  const v = st.replays?.verdict;
  const effect = v === "red-then-green" ? "clears" : v === "tests already passed without the change" || v === "tests did not pass at the commit" ? "flag" : "none";
  return { effect, cleared: effect === "none" ? [] : (st.events ?? []).filter((e) => e.family === "tdd" && e.likely).map((e) => e.id) };
}

/** Each replayed commit on main's first-parent line in (A, B], with what its verdict does to its TDD evidence. */
export function replayTruth(s: Scenario, from: string, to: string): ReplayCase[] {
  const { steps, at } = placed(s);
  return steps.slice(at(from) + 1, at(to) + 1).flatMap((st) => (st.replays ? [{ step: st.id, verdict: st.replays.verdict, ...replayOf(st) }] : []));
}

/** An entity's class in a range (§5): added, changed (its name or attributes differ) or removed, with the step that made it so: where its current life began, its latest change, or where it ended. */
export type EntityChange = { id: string; kind: string; class: "added" | "changed" | "removed"; step: string };

/**
 * Each declared entity whose state at B differs from its state at A, (A, B] on main's first-parent
 * line, sorted by id, with the step that made it so. One added and removed inside the range, or changed and changed back, is left out,
 * as transient findings are.
 */
export function entityTruth(s: Scenario, from: string, to: string): EntityChange[] {
  const { steps, at } = placed(s);
  const [a, b] = [at(from), at(to)];
  if (a > b) throw new Error(`${from} is after ${to}`);
  const states = entityStates(s, steps.map((st) => st.id));
  const held = steps.map((st) => states.get(st.id)!);
  const out: EntityChange[] = [];
  for (const id of [...new Set([...held[a]!.keys(), ...held[b]!.keys()])].sort()) {
    const [atA, atB] = [held[a]!.get(id), held[b]!.get(id)];
    if (same(atA, atB)) continue;
    const cls = !atA ? "added" : !atB ? "removed" : "changed";
    // Added: where its current life began; removed: where it ended; changed: its latest change.
    const made = { added: (i: number) => !held[i - 1]!.has(id) && held[i]!.has(id), removed: (i: number) => held[i - 1]!.has(id) && !held[i]!.has(id), changed: (i: number) => !same(held[i - 1]!.get(id), held[i]!.get(id)) }[cls];
    let step = b;
    while (!made(step)) step--;
    out.push({ id, kind: (atB ?? atA)!.kind, class: cls, step: steps[step]!.id });
  }
  return out;
}

/** The ranges to check (§Simulated project): every pair of tagged commits, each pinned to main's line, then each step boundary on it. */
export function ranges(s: Scenario): [string, string][] {
  const { steps, pos } = mainLine(s);
  const tagged = [...new Set(taggedSteps(s).map((t) => cutFrom(s, t.commit)))].sort((x, y) => pos.get(x)! - pos.get(y)!);
  const out: [string, string][] = tagged.flatMap((x, i) => tagged.slice(i + 1).map((y): [string, string] => [x, y]));
  const seen = new Set(out.map((r) => r.join()));
  for (let i = 1; i < steps.length; i++) if (!seen.has(`${steps[i - 1]!.id},${steps[i]!.id}`)) out.push([steps[i - 1]!.id, steps[i]!.id]);
  return out;
}

type Release = { name: string; step: string; pos: number; prefix: string; version: [number, number, number] | null };
const VERSION = /^(\D*?)(\d+)\.(\d+)(?:\.(\d+))?$/;
const parse = (name: string) => {
  const m = VERSION.exec(name);
  return m ? { prefix: m[1]!, version: [Number(m[2]), Number(m[3]), Number(m[4] ?? 0)] as [number, number, number], patch: m[4] !== undefined } : null;
};
const byVersion = (x: Release, y: Release) => x.version![0] - y.version![0] || x.version![1] - y.version![1] || x.version![2] - y.version![2];
const minorOf = (v: [number, number, number]) => v[0] * 1e6 + v[1];

/** The release tags (truth.ts's rule), each pinned to main's line, in line order (then version). */
function releasesOf(s: Scenario): Release[] {
  const { pos } = mainLine(s);
  const names = new Set(releaseTags(s));
  return taggedSteps(s)
    .filter((t) => names.has(t.name))
    .map(({ name, commit }) => {
      const step = cutFrom(s, commit);
      const v = parse(name);
      return { name, step, pos: pos.get(step)!, prefix: v?.prefix ?? "", version: v?.version ?? null };
    })
    .sort((x, y) => x.pos - y.pos || (x.version && y.version ? byVersion(x, y) : 0));
}

/** The last patch of the newest minor before `v`'s, by version. */
const previousMinor = (rel: Release[], v: [number, number, number]) => rel.filter((r) => r.version && minorOf(r.version) < minorOf(v)).sort(byVersion).at(-1);
/** The last patch of `v`'s minor, by version. */
const lastPatch = (rel: Release[], v: [number, number, number]) => rel.filter((r) => r.version && minorOf(r.version) === minorOf(v)).sort(byVersion).at(-1);

/** A count and its noun, plural unless one: "1 commit", "2 commits". */
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/**
 * The default range (Time model), restated from the declarations: B₀ is where HEAD's branch left main
 * (main's tip when HEAD is on main); the horizon is the first-parent commits up to it, at most
 * `limits.horizon` (20,000).
 * 1. The last release tag → B₀, if that holds at least max(10, 5% of the horizon) commits;
 * 2. otherwise the previous release → the last release, skipping back past patch releases to the
 *    previous minor's last patch (v2.10.1 → v2.11.1), or the release before when there is no earlier minor;
 * 3. otherwise the last 50 first-parent commits (from the first commit when there are fewer).
 * With its label (rangeLabel's three forms; n is the commits in (from, to]).
 */
export function defaultRange(s: Scenario): { rule: 1 | 2 | 3; from: string; to: string; n: number; label: string } {
  const { steps, pos } = mainLine(s);
  const head = s.head ?? "main";
  const to = cutFrom(s, s.steps.filter((st) => (st.branch ?? "main") === head).at(-1)!.id);
  const b0 = pos.get(to)!;
  const horizon = Math.min(s.limits?.horizon ?? 20_000, b0 + 1);
  const rel = releasesOf(s).filter((r) => r.pos <= b0);
  const last = rel.at(-1);
  if (last && b0 - last.pos >= Math.max(10, 0.05 * horizon)) return { rule: 1, from: last.step, to, n: b0 - last.pos, label: `Since ${last.name}: ${count(b0 - last.pos, "unreleased commit")}` };
  if (last && rel.length >= 2) {
    const prev = (last.version && previousMinor(rel, last.version)) || rel.at(-2)!;
    const n = last.pos - prev.pos;
    const minor = last.version ? `${last.prefix}${last.version[0]}.${last.version[1]}` : last.name;
    return { rule: 2, from: prev.step, to: last.step, n, label: `What ${minor} shipped (${prev.name} → ${last.name}, ${count(n, "commit")})` };
  }
  const from = Math.max(0, b0 - 50);
  return { rule: 3, from: steps[from]!.id, to, n: b0 - from, label: `Last ${count(b0 - from, "commit")}` };
}

/**
 * A release name's range (releaseRange), restated: `vX.Y` is (the previous minor's last patch, X.Y's
 * last patch] (from the first commit when no minor is earlier); `vX.Y.Z` ends at that tag, from the
 * same start; `compare P to Q` is P's end → Q's end. Null for a name no release has.
 */
export function releaseRange(s: Scenario, name: string): { from: string; to: string } | null {
  const rel = releasesOf(s);
  const end = (n: string) => {
    const v = parse(n);
    if (!v) return undefined;
    return v.patch ? rel.find((r) => r.version && byVersion(r, { ...r, version: v.version }) === 0) : lastPatch(rel, v.version);
  };
  const compare = /^compare (\S+) to (\S+)$/.exec(name);
  if (compare) {
    const [p, q] = [end(compare[1]!), end(compare[2]!)];
    return p && q ? { from: p.step, to: q.step } : null;
  }
  const to = end(name);
  if (!to) return null;
  return { from: previousMinor(rel, to.version!)?.step ?? mainLine(s).steps[0]!.id, to: to.step };
}

/**
 * The chapters of (from, to] in commit order (playback's auto-pause candidates, before it keeps the
 * top k at least ~8 s apart): kind 1 a release tag, 2 a new cycle or layer break, 4 any other new
 * finding (3, a new endpoint or table, is 2.14's); at one commit, by kind.
 */
export function chapters(s: Scenario, from: string, to: string): { step: string; kind: 1 | 2 | 4; what: string }[] {
  const { steps, at } = placed(s);
  const rel = releasesOf(s);
  const out: { step: string; kind: 1 | 2 | 4; what: string }[] = [];
  for (let i = at(from) + 1; i <= at(to); i++) {
    const step = steps[i]!.id;
    for (const r of rel) if (r.pos === i) out.push({ step, kind: 1, what: r.name });
    for (const f of rangeTruth(s, steps[i - 1]!.id, step).findings) {
      if (f.class === "introduced" || f.class === "reintroduced") out.push({ step, kind: weight(f) === 0 ? 2 : 4, what: f.id });
    }
  }
  return out.sort((x, y) => at(x.step) - at(y.step) || x.kind - y.kind);
}

/** Per module (a subject's folder), how many of the findings of `family` touch it. */
export function byModule(fs: RangeFinding[], family: Family): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of fs.filter((x) => x.family === family)) for (const m of new Set(f.subjects.map((p) => p.split("/").slice(0, -1).join("/")))) out[m] = (out[m] ?? 0) + 1;
  return out;
}
