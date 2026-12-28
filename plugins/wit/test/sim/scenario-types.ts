/**
 * The simulated project's declarations: what a scenario is and what its truth records. Part of the
 * declaration layer (with time.ts, infra.ts, truth.ts and scenarios/**), which never imports Wit's code,
 * so the right answers it gives are worked out independently of the code they check.
 */
import { type InfraInput, infraEntities, infraProblems, plantedForms, renderInfra } from "./infra.ts";

export type { InfraInput };

/** What the generator wrote, for checking Wit's numbers against (test/sim/truth.ts). */
export type Truth = {
  /** Release tags (Wit's deploys under the "auto" rule) and when each was made. */
  tags: { name: string; at: number }[];
  /** Commits on main's first-parent line: what main's history shows, merges as one. */
  mainCommits: { at: number; ai: "claude" | "codex" | null }[];
  /** The release that shipped a change later reverted, and the hotfix release after it. */
  failed: { tag: string; at: number; hotfix: string; hotfixAt: number } | null;
  ci: { at: number; end: number; branch: string; red: boolean }[];
  gemini: { sessions: number; prompts: number; tokens: number; at: number[] };
};

/** A file's content (mode 100644), the same with another mode (100755, or 120000 for a symlink whose content is its target), or null: deleted. */
export type FileValue = string | { mode: "100644" | "100755" | "120000"; content: string } | null;
export type Files = Record<string, FileValue>;

export type TestCase = { name: string; status: "passed" | "failed" | "skipped"; suite?: string; file?: string };
export type CoveredFile = { file: string; lines: number; hit: number };
/** One version of a test or coverage report, as a runner writes it. */
export type Report = {
  /** Names this version in the truth. */
  id: string;
  /** Where the runner writes it, relative to the checkout it ran in. */
  path: string;
  /** Its modification time: when it was written. */
  at: number;
  /** Written in the worktree .claude/worktrees/<name> instead of the main checkout. */
  worktree?: string;
  /** Uncommitted changes in that checkout when it was written (so Wit reads its code as HEAD+hash). */
  dirty?: Files;
} & ({ kind: "junit"; cases: TestCase[] } | { kind: "lcov"; files: CoveredFile[] });

/**
 * One commit, and what happened around it. Reports are written after the commit, in order; they are
 * read (ingested) at this step, whatever their time says.
 */
export type Step = {
  /** Names the step; its commit carries a `Scenario-Step: <id>` trailer. */
  id: string;
  /** Author and committer time, in whole seconds (ms). */
  at: number;
  msg: string;
  /** What the commit changes; a merge brings in its branches' changes as well. */
  files: Files;
  /** Trailers after the message, in order (Co-Authored-By and the like). */
  trailers?: Record<string, string>;
  /** The branch the commit is on: main unless named. */
  branch?: string;
  /** Step ids: the first is the commit it builds on, any others are merged. Default: its branch's newest commit, or main's for a new branch. */
  parents?: string[];
  /** A tag on this commit (or on step `on`): lightweight when a plain name, annotated when it has a message. */
  tag?: string | { name: string; message?: string; on?: string; move?: true; delete?: true };
  reports?: Report[];
  /** Merged into .claude/wit.json. */
  config?: Record<string, unknown>;
  /** The step's branch is checked out in the worktree .claude/worktrees/<name>. */
  worktree?: string;
  sessions?: unknown[];
  ci?: unknown[];
  rewrite?: "amend" | "force-push" | "shallow";
  /** Findings the commit makes hold, each by its declared id (the fid); an id that held before and ended reopens: reintroduced. */
  introduces?: Flag[];
  /** Findings whose severity or subjects the commit changes, keeping their ids (worse, better, a cycle that grows or shrinks). */
  updates?: FlagUpdate[];
  /** Findings the commit ends, by id: fixed. */
  removes?: string[];
  /** SCCs the commit splits or merges, each naming the id that survives. */
  regroups?: Regroup[];
  /** Event findings the commit is (git-proxy TDD, the design breach): they occur in it and never close. */
  events?: Flag[];
  /** Entities (2.14: endpoints, tables, columns, CI jobs) the commit removes, adds or changes (its name or attributes), each by declared id, in that order. */
  entities?: { adds?: Entity[]; changes?: Entity[]; removes?: string[] };
  /** Replay TDD's finished run of the commit (2.14, PRAC-31): its verdict, and the files a replayed flag names. */
  replays?: Replay;
  /** Infra files (2.15) the commit writes from their declared structure, or deletes (null): the DSL renders their text into the tree and declares their entities (infra.ts). */
  infra?: Record<string, InfraInput | null>;
};

/** Replay TDD's verdicts (PRAC-22's vocabulary): written out here, as the declaration layer imports no Wit code. */
export const REPLAY_VERDICTS = ["red-then-green", "tests already passed without the change", "tests did not pass at the commit", "inconclusive: a test run hung", "no tests"] as const;
export type ReplayVerdict = (typeof REPLAY_VERDICTS)[number] | `not runnable: ${string}`;
/** A commit's replay: its verdict and, for already passed and did not pass, the code files its replayed flag names. */
export type Replay = { verdict: ReplayVerdict; subjects?: string[] };
/** Whether a verdict is one Replay gives: a listed one, or "not runnable: " with its reason. */
export const isReplayVerdict = (v: string): v is ReplayVerdict => (REPLAY_VERDICTS as readonly string[]).includes(v) || /^not runnable: \S/.test(v);

/** The structural families of flags a module carries (the Map's legend; SOLID's L and I from 2.14). */
export type Family = "tdd" | "solid" | "solid-l" | "solid-i" | "coupling" | "cycles" | "complexity" | "hotspot" | "temporal";

/**
 * A finding as a scenario declares it (§3). Its id is its fid: what Wit's id for it must stay mapped to
 * through renames, moves, growth, splits and merges, so the right answer never depends on how Wit
 * detects it.
 */
export type Flag = {
  id: string;
  family: Family;
  rule: string;
  /** The rule's ordinal bucket of the ratio to its limit (1 at 1×, 2 at 1.5×, 3 at 2×): 1 when not named. */
  severity?: number;
  /** What it is on: an SCC's member files or modules, a rule break's two ends, a file rule's file. */
  subjects: string[];
  /** Proxy evidence, shown "likely" (hollow); observed otherwise. */
  likely?: boolean;
};
/** A finding's state, defaults filled in. */
export type FlagState = Required<Flag>;
export type FlagUpdate = { id: string; severity?: number; subjects?: string[] };
/**
 * SCCs regrouped in one commit: every `from` id ends but the survivor, every `into` group holds after it.
 * The survivor is one of `from` and the id of one `into` group: in a split it is the part that keeps the
 * id, in a merge the whole; the other parts are new ids, the other merged ones end.
 */
export type Regroup = { from: string[]; into: Flag[]; survivor: string };
/** An entity (2.14) by declared id: its eid. `attrs` holds what a change to it is read from (§5): its relations (a table's FK targets, an endpoint's handler) and the like. */
export type Entity = { id: string; kind: string; name: string; attrs?: Record<string, unknown> };
/** HEAD as the scenario declares it: each module's flag counts per family, and the regular files it puts outside the Map's universe (lockfiles, binaries, generated files). */
export type HeadExpect = { modules?: Record<string, Partial<Record<Family, number>>>; outside?: string[] };
export type Expect = {
  head?: HeadExpect;
  /** Per report path, the versions retention drops, oldest first; every other version is kept (DATA-5). */
  dropped?: Record<string, string[]>;
  /** Per report version: the first-parent step whose state it is (its clean checkout's commit on main, or the commit its time maps it to), or null (QUAL-5). */
  stateOf?: Record<string, string | null>;
  /** Per first-parent step: how many tests failed in its newest report, or null with none (QUAL-5). */
  failing?: Record<string, number | null>;
  /** Hand-written lifecycle truth for ranges (A, B] on main's first-parent line (§3), checked against the oracle (lifecycle.ts). */
  ranges?: RangeExpect[];
  /** The default range: its rule and its ends (Time model). */
  defaultRange?: { rule: 1 | 2 | 3; from: string; to: string };
  /** Release names (`v2.11`, `v2.10.1`, `compare v2.10 to v2.11`) and the steps each resolves to, or null: "No release <name>". */
  releases?: Record<string, { from: string; to: string } | null>;
  /** Hand-written answers to the named-range insight tasks (2.13 acceptance). */
  asks?: {
    /** "Which commit introduced the cycle in X?": per module, the step. */
    cycleIntroducedIn?: Record<string, string>;
    /** "Which module has the most TDD breaks in <release>?": TDD events per module in that release. */
    tddBreaksByModule?: { range: string; modules: Record<string, number> };
    /** "What was <release>'s first chapter?": its step. */
    firstChapter?: { range: string; step: string };
  };
};
/** A finding's class in a range (§3); a worse one's latest rise is its "worse since". */
export type LifecycleClass = "introduced" | "reintroduced" | "worse" | "carried" | "fixed";
/** Every finding in (from, to] by id with its class; the blame and worse-since steps and the rank order (tiers) where named. */
export type RangeExpect = { from: string; to: string; classes: Record<string, LifecycleClass>; blame?: Record<string, string>; worseSince?: Record<string, string>; order?: string[][] };
/** Scale constants a scenario runs small with (§2's `limits`). */
export type Limits = Record<string, number>;
export type Scenario = { name: string; steps: Step[]; expect: Expect; limits?: Limits; head?: string };

/** What doesn't hold together in a scenario: ids named twice or before they exist, times git can't keep, a worktree on the checked-out branch. */
export function problems(s: Scenario): string[] {
  const out: string[] = [];
  if (!s.steps.length) out.push("no steps");
  const seen = new Set<string>();
  const reports = new Set<string>();
  const head = s.head ?? "main";
  const asFiles = new Set(s.steps.flatMap((st) => Object.keys(st.files)));
  const asInfra = new Set<string>();
  for (const st of s.steps) {
    if (seen.has(st.id)) out.push(`${st.id}: named twice`);
    for (const [p, input] of Object.entries(st.infra ?? {})) {
      if (asFiles.has(p) && !asInfra.has(p)) out.push(`${p} is written both as a file and as an infra input`);
      asInfra.add(p);
      if (input) for (const why of infraProblems(p, input)) out.push(`${st.id}: ${why}`);
    }
    if (st.at % 1000) out.push(`${st.id}: its time is not whole seconds`);
    for (const p of st.parents ?? []) if (!seen.has(p)) out.push(`${st.id}: parent ${p} is not an earlier step`);
    seen.add(st.id);
    const on = typeof st.tag === "object" ? st.tag.on : undefined;
    if (on !== undefined && !seen.has(on)) out.push(`${st.id}: tags ${on}, which is not this or an earlier step`);
    if (st.worktree !== undefined && (st.branch ?? "main") === head) out.push(`${st.id}: worktree ${st.worktree} would check out ${head}, which the checkout has`);
    if (st.replays && !isReplayVerdict(st.replays.verdict)) out.push(`${st.id}: replays "${st.replays.verdict}", which isn't a Replay verdict`);
    if (st.replays && (st.parents?.length ?? 0) > 1) out.push(`${st.id}: replays a merge, which Replay never runs`);
    for (const r of st.reports ?? []) {
      if (reports.has(r.id)) out.push(`${st.id}: report ${r.id} named twice`);
      if (r.at % 1000) out.push(`${st.id}: report ${r.id}'s time is not whole seconds`);
      reports.add(r.id);
    }
  }
  return out.length ? out : declaredProblems(s);
}

/** Where a scenario's declared findings, events and entities don't hold together, step by step. */
function declaredProblems(s: Scenario): string[] {
  const out: string[] = [];
  const kinds = new Map<string, string>();
  const events = new Set<string>();
  const kindOf = (st: Step, f: Flag) => {
    const was = kinds.get(f.id);
    const now = `${f.family}/${f.rule}`;
    if (was !== undefined && was !== now) out.push(`${st.id}: ${f.id} was ${was}, now ${now}`);
    kinds.set(f.id, now);
  };
  fold<FlagState>(s, (st, before) => {
    for (const f of [...(st.introduces ?? []), ...(st.regroups ?? []).flatMap((r) => r.into)]) kindOf(st, f);
    for (const e of st.events ?? []) {
      if (events.has(e.id)) out.push(`${st.id}: event ${e.id} named twice`);
      events.add(e.id);
    }
    return flagChanges(st, before, (why) => out.push(`${st.id}: ${why}`));
  });
  const entityKinds = new Map<string, string>();
  const kindOfEntity = (st: Step, e: Entity) => {
    const was = entityKinds.get(e.id);
    if (was !== undefined && was !== e.kind) out.push(`${st.id}: entity ${e.id} was ${was}, now ${e.kind}`);
    entityKinds.set(e.id, e.kind);
  };
  const declared = fold<Entity>(s, (st, before) => entityChanges(st, before, (why) => out.push(`${st.id}: ${why}`), (e) => kindOfEntity(st, e)));
  return [...out, ...infraEntityProblems(s, declared, entityKinds)];
}

/** Where the entities a scenario's infra files give clash: an eid two files (or a file and a step) give at one step, or one whose kind differs from what `kinds` (each declared eid's kind) holds. */
function infraEntityProblems(s: Scenario, declared: Map<string, Map<string, Entity>>, kinds: Map<string, string>): string[] {
  if (!s.steps.some((st) => st.infra)) return [];
  const out: string[] = [];
  // Infra entities are worked out afresh at each step, so each problem is told once, at its first step.
  const told = new Set<string>();
  const tell = (st: Step, why: string) => told.has(why) || (told.add(why), out.push(`${st.id}: ${why}`));
  const infra = infraStates(s);
  for (const st of s.steps) {
    const from = new Map<string, string>();
    for (const [p, input] of infra.get(st.id)!) {
      for (const e of infraEntities(p, input)) {
        const other = from.get(e.id);
        if (other !== undefined) tell(st, `${other} and ${p} both give entity ${e.id}`);
        else if (declared.get(st.id)!.has(e.id)) tell(st, `${p} gives entity ${e.id}, which a step declares`);
        from.set(e.id, p);
        if (kinds.has(e.id) && kinds.get(e.id) !== e.kind) tell(st, `entity ${e.id} was ${kinds.get(e.id)}, now ${e.kind}`);
        else kinds.set(e.id, e.kind);
      }
    }
  }
  return out;
}

/** What a step's entity declarations change in the entities that exist before it: removals, additions, then changes; `wrong` hears of each that doesn't hold together, `seen` of each entity added or changed. */
function entityChanges(st: Step, before: ReadonlyMap<string, Entity>, wrong: (why: string) => void = () => {}, seen: (e: Entity) => void = () => {}): Record<string, Entity | null> {
  const delta: Record<string, Entity | null> = {};
  const exists = (id: string) => (id in delta ? delta[id] !== null : before.has(id));
  for (const id of st.entities?.removes ?? []) {
    if (!exists(id)) wrong(`removes entity ${id}, which doesn't exist`);
    delta[id] = null;
  }
  for (const e of st.entities?.adds ?? []) {
    if (exists(e.id)) wrong(`adds entity ${e.id}, which exists`);
    seen(e);
    delta[e.id] = e;
  }
  for (const e of st.entities?.changes ?? []) {
    if (!exists(e.id)) wrong(`changes entity ${e.id}, which doesn't exist`);
    seen(e);
    delta[e.id] = e;
  }
  return delta;
}

const stateOf = (f: Flag): FlagState => ({ id: f.id, family: f.family, rule: f.rule, subjects: f.subjects, severity: f.severity ?? 1, likely: f.likely ?? false });

/**
 * What a step's declarations change in the findings that hold before it: its regroups, then updates,
 * removals and introductions, each against what holds after the ones before; `wrong` hears of each that
 * doesn't hold together.
 */
function flagChanges(st: Step, before: ReadonlyMap<string, FlagState>, wrong: (why: string) => void = () => {}): Record<string, FlagState | null> {
  const out: Record<string, FlagState | null> = {};
  const held = (id: string) => (id in out ? out[id] : before.get(id)) ?? null;
  for (const r of st.regroups ?? []) {
    const into = r.into.map((f) => f.id);
    if (!r.from.includes(r.survivor)) wrong(`a regroup's survivor ${r.survivor} is not one of the ids it regroups`);
    else if (!into.includes(r.survivor)) wrong(`a regroup's survivor ${r.survivor} is not one of its groups`);
    for (const id of r.from) {
      if (!held(id)) wrong(`regroups ${id}, which doesn't hold`);
      if (id !== r.survivor && into.includes(id)) wrong(`a regroup keeps ${id} as well as its survivor ${r.survivor}`);
    }
    for (const id of into) if (!r.from.includes(id) && held(id)) wrong(`regroups into ${id}, which already holds`);
    for (const id of r.from) out[id] = null;
    for (const f of r.into) out[f.id] = stateOf(f);
  }
  for (const u of st.updates ?? []) {
    const cur = held(u.id);
    if (!cur) wrong(`updates ${u.id}, which doesn't hold`);
    else out[u.id] = { ...cur, ...(u.severity === undefined ? {} : { severity: u.severity }), ...(u.subjects === undefined ? {} : { subjects: u.subjects }) };
  }
  for (const id of st.removes ?? []) {
    if (!held(id)) wrong(`removes ${id}, which doesn't hold`);
    out[id] = null;
  }
  for (const f of st.introduces ?? []) {
    if (held(f.id)) wrong(`introduces ${f.id}, which already holds`);
    out[f.id] = stateOf(f);
  }
  return out;
}

/** A scenario, as plain data; throws when its steps don't hold together. */
export function scenario(s: Scenario): Scenario {
  const wrong = problems(s);
  if (wrong.length) throw new Error(`scenario ${s.name}: ${wrong.join("; ")}`);
  return s;
}

/** Each tag, in declaration order, with the commit it names: its own step, or the step its `on` names. */
export function taggedSteps(s: Scenario): { name: string; commit: string }[] {
  return s.steps.flatMap((st) => (st.tag === undefined ? [] : typeof st.tag === "string" ? [{ name: st.tag, commit: st.id }] : [{ name: st.tag.name, commit: st.tag.on ?? st.id }]));
}

/** Each step's parents, defaults filled in: the newest step on its branch, else main's newest (none for the first step). */
export function parentsOf(s: Scenario): Map<string, string[]> {
  const tip = new Map<string, string>();
  const out = new Map<string, string[]>();
  for (const st of s.steps) {
    const branch = st.branch ?? "main";
    const ps = st.parents ?? [tip.get(branch) ?? tip.get("main")].filter((p) => p !== undefined);
    out.set(st.id, ps);
    tip.set(branch, st.id);
  }
  return out;
}

/** A commit's files: path to content (or content with a mode). */
export type Tree = Map<string, Exclude<FileValue, null>>;
/**
 * Whether two declared values are equal by value: arrays item by item in order, objects key by key in
 * any order, a key holding undefined read as absent (as JSON reads it). The one equality the fold and
 * the oracle's entity truth share.
 */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  const keys = (o: Record<string, unknown>) => Object.keys(o).filter((k) => o[k] !== undefined);
  const [kx, ky] = [keys(x), keys(y)];
  return kx.length === ky.length && kx.every((k) => same(x[k], y[k]));
}

/**
 * Each step's keyed state, from the declarations alone: its first parent's, plus what each merged
 * parent changed since its newest common ancestor with the first, plus the step's own changes (`own`,
 * given the state so far; null removes a key). Returns the `want`ed steps' states (every step's when
 * not named); any other state is dropped once no later step reads it, and a step that is the last to
 * read its first parent's state takes it over, so a long line of commits holds one state at a time.
 * `onStep` hears each step's changes against its first parent.
 */
export function fold<V>(
  s: Scenario,
  own: (st: Step, before: ReadonlyMap<string, V>) => Record<string, V | null>,
  { want, onStep }: { want?: Iterable<string>; onStep?: (st: Step, delta: Record<string, V | null>) => void } = {},
): Map<string, Map<string, V>> {
  const parents = parentsOf(s);
  const index = new Map(s.steps.map((st, i) => [st.id, i]));
  const keep = want === undefined ? null : new Set(want);
  const wanted = (id: string) => keep === null || keep.has(id);
  const ancestorsOf = (id: string) => {
    const seen = new Set<string>();
    for (const todo = [id]; todo.length; ) {
      const x = todo.pop()!;
      if (!seen.has(x)) (seen.add(x), todo.push(...parents.get(x)!));
    }
    return seen;
  };
  // Each merge's bases, and the last step that reads each state.
  const bases = new Map<string, (string | undefined)[]>();
  const lastRead = new Map<string, number>();
  s.steps.forEach((st, i) => {
    const [first, ...merged] = parents.get(st.id)!;
    if (first !== undefined) lastRead.set(first, i);
    if (!merged.length) return;
    const mine = ancestorsOf(first!);
    bases.set(st.id, merged.map((m) => {
      lastRead.set(m, i);
      const base = [...ancestorsOf(m)].filter((a) => mine.has(a)).sort((a, b) => index.get(b)! - index.get(a)!)[0];
      if (base !== undefined) lastRead.set(base, i);
      return base;
    }));
  });
  const states = new Map<string, Map<string, V>>();
  s.steps.forEach((st, i) => {
    const [first, ...merged] = parents.get(st.id)!;
    // What each merged branch changed since it parted from the first parent, read before anything is written.
    const brought: [string, V | undefined][] = [];
    merged.forEach((m, k) => {
      const base = bases.get(st.id)![k];
      const from = base === undefined ? new Map<string, V>() : states.get(base)!;
      const to = states.get(m)!;
      for (const p of new Set([...from.keys(), ...to.keys()])) if (!same(from.get(p), to.get(p))) brought.push([p, to.get(p)]);
    });
    const start = first === undefined ? new Map<string, V>() : states.get(first)!;
    const state = first !== undefined && lastRead.get(first) === i && !wanted(first) ? start : new Map(start);
    const before = new Map<string, V | undefined>();
    const set = (p: string, v: V | null | undefined) => {
      if (!before.has(p)) before.set(p, state.get(p));
      if (v === null || v === undefined) state.delete(p);
      else state.set(p, v);
    };
    for (const [p, v] of brought) set(p, v);
    for (const [p, v] of Object.entries(own(st, state))) set(p, v);
    if (onStep) {
      const delta: Record<string, V | null> = {};
      for (const [p, was] of before) if (!same(was, state.get(p))) delta[p] = state.get(p) ?? null;
      onStep(st, delta);
    }
    for (const id of [first, ...merged, ...(bases.get(st.id) ?? [])]) if (id !== undefined && lastRead.get(id) === i && !wanted(id)) states.delete(id);
    if (lastRead.has(st.id) || wanted(st.id)) states.set(st.id, state);
  });
  return keep === null ? states : new Map(s.steps.filter((st) => keep.has(st.id)).map((st) => [st.id, states.get(st.id)!]));
}

/** What a step writes: its files, and each infra file rendered from its declaration (null: deleted). */
export function filesOf(st: Step): Files {
  if (!st.infra) return st.files;
  const out: Files = { ...st.files };
  for (const [p, input] of Object.entries(st.infra)) out[p] = input && renderInfra(p, input);
  return out;
}

/** Each step's tree (or only the `want`ed steps'), from the declarations alone (`fold`). */
export function trees(s: Scenario, want?: Iterable<string>): Map<string, Tree> {
  return fold<Exclude<FileValue, null>>(s, filesOf, { want });
}

/** Each step's infra files by path, as declared (or only the `want`ed steps'), from the declarations alone (`fold`). */
function infraStates(s: Scenario, want?: Iterable<string>): Map<string, Map<string, InfraInput>> {
  return fold<InfraInput>(s, (st) => st.infra ?? {}, { want });
}

/** Every secret the scenario's infra inputs plant, in every form their text holds it (raw, and base64 in a Secret's data:), once each, sorted: what no stored row may hold. */
export function plantedSecrets(s: Scenario): string[] {
  return [...new Set(s.steps.flatMap((st) => Object.values(st.infra ?? {}).flatMap((input) => (input ? plantedForms(input) : []))))].sort();
}

/** The findings that hold after each step (or only the `want`ed steps), by declared id, from the declarations alone (`fold`). */
export function flagStates(s: Scenario, want?: Iterable<string>): Map<string, Map<string, FlagState>> {
  return fold<FlagState>(s, (st, before) => flagChanges(st, before), { want });
}

/** The entities that exist after each step (or only the `want`ed steps), by declared id, from the declarations alone (`fold`): those its steps declare, and those its infra files at that step declare. */
export function entityStates(s: Scenario, want?: Iterable<string>): Map<string, Map<string, Entity>> {
  const keep = want === undefined ? undefined : [...want];
  const declared = fold<Entity>(s, (st, before) => entityChanges(st, before), { want: keep });
  if (!s.steps.some((st) => st.infra)) return declared;
  const infra = infraStates(s, keep);
  for (const [id, state] of declared) for (const [p, input] of infra.get(id)!) for (const e of infraEntities(p, input)) state.set(e.id, e);
  return declared;
}

/** What changes `from` into `to`: the paths added or changed, and null for each removed. */
export function changes(from: Tree, to: Tree): Files {
  const out: Files = {};
  for (const [p, v] of to) if (!same(from.get(p), v)) out[p] = v;
  for (const p of from.keys()) if (!to.has(p)) out[p] = null;
  return out;
}
