/**
 * The simulated project's declarations: what a scenario is and what its truth records. Part of the
 * declaration layer (with time.ts, truth.ts and scenarios/**), which never imports Wit's code, so the
 * right answers it gives are worked out independently of the code they check.
 */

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
};

/** The structural families of flags a module carries (the Map's legend). */
export type Family = "tdd" | "solid" | "coupling" | "cycles" | "complexity" | "hotspot" | "temporal";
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
};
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
  for (const st of s.steps) {
    if (seen.has(st.id)) out.push(`${st.id}: named twice`);
    if (st.at % 1000) out.push(`${st.id}: its time is not whole seconds`);
    for (const p of st.parents ?? []) if (!seen.has(p)) out.push(`${st.id}: parent ${p} is not an earlier step`);
    seen.add(st.id);
    const on = typeof st.tag === "object" ? st.tag.on : undefined;
    if (on !== undefined && !seen.has(on)) out.push(`${st.id}: tags ${on}, which is not this or an earlier step`);
    if (st.worktree !== undefined && (st.branch ?? "main") === head) out.push(`${st.id}: worktree ${st.worktree} would check out ${head}, which the checkout has`);
    for (const r of st.reports ?? []) {
      if (reports.has(r.id)) out.push(`${st.id}: report ${r.id} named twice`);
      if (r.at % 1000) out.push(`${st.id}: report ${r.id}'s time is not whole seconds`);
      reports.add(r.id);
    }
  }
  return out;
}

/** A scenario, as plain data; throws when its steps don't hold together. */
export function scenario(s: Scenario): Scenario {
  const wrong = problems(s);
  if (wrong.length) throw new Error(`scenario ${s.name}: ${wrong.join("; ")}`);
  return s;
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
const same = (a: FileValue | undefined, b: FileValue | undefined) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Each step's tree, from the declarations alone: its first parent's tree, plus what each merged
 * parent changed since its newest common ancestor with the first, plus the step's own files.
 */
export function trees(s: Scenario): Map<string, Tree> {
  const parents = parentsOf(s);
  const index = new Map(s.steps.map((st, i) => [st.id, i]));
  const ancestors = new Map<string, Set<string>>();
  const out = new Map<string, Tree>();
  for (const st of s.steps) {
    const [first, ...merged] = parents.get(st.id)!;
    const tree: Tree = new Map(first === undefined ? [] : out.get(first));
    for (const m of merged) {
      const base = [...ancestors.get(first!)!].filter((a) => ancestors.get(m)!.has(a)).sort((a, b) => index.get(b)! - index.get(a)!)[0];
      const from = base === undefined ? new Map() : out.get(base)!;
      const to = out.get(m)!;
      for (const p of new Set([...from.keys(), ...to.keys()])) {
        if (same(from.get(p), to.get(p))) continue;
        if (to.has(p)) tree.set(p, to.get(p)!);
        else tree.delete(p);
      }
    }
    for (const [p, v] of Object.entries(st.files)) {
      if (v === null) tree.delete(p);
      else tree.set(p, v);
    }
    out.set(st.id, tree);
    ancestors.set(st.id, new Set([st.id, ...parents.get(st.id)!.flatMap((p) => [...ancestors.get(p)!])]));
  }
  return out;
}

/** What changes `from` into `to`: the paths added or changed, and null for each removed. */
export function changes(from: Tree, to: Tree): Files {
  const out: Files = {};
  for (const [p, v] of to) if (!same(from.get(p), v)) out[p] = v;
  for (const p of from.keys()) if (!to.has(p)) out[p] = null;
  return out;
}
