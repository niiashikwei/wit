/**
 * The next improvements to a project's Claude Code setup, ranked by return on the effort. Each rule
 * reads the measured numbers and proposes a change with its evidence:
 *   ROI = (minutes saved a week + 30 × risk) / hours of work
 * where risk (0–3) is how much a problem lets slip through. Each also gets the backlog score
 * (backlog.ts), which the list is ranked by, and CI bottlenecks join as candidates. Rules know nothing about any one
 * project: they look at hooks, rules, skills, agents, tools and tokens as Claude Code defines them.
 */

import type { Bottleneck } from "../analyze/ci.ts";
import { ciCandidates, scoreOf } from "./backlog.ts";

/** How many the dashboard shows. */
export const SHOWN = 10;
/** Context per reply above which a session is worth splitting (quality.ts uses the same line). */
export const HEAVY_CONTEXT = 200_000;
/** A wait for an answer past this long suggests the person was away. */
export const SLOW_ANSWER_MS = 15 * 60_000;

export interface Improvement {
  id: string;
  title: string;
  evidence: string;
  how: string;
  area: "hook" | "skill" | "agent" | "tool" | "tokens" | "setup" | "flow";
  minutesPerWeek: number;
  risk: number;
  effortHours: number;
  roi: number;
  /** The backlog score (backlog.ts): minutes a week × confidence ÷ (effort × (1 + change risk)). */
  score: number;
  /** How sure the saving is, 0–1 (0.5 when unknown). */
  confidence?: number;
  /** Risk of making the change: 0 configuration, 0.5 workflow, 1 test code. */
  changeRisk?: number;
  /** Rough size of the change, for the small-batch rule. */
  changedLines?: number;
  /** The table row it's about, for the drill-down. */
  link: { kind: "hook" | "rule" | "skill" | "agent"; name: string } | null;
  /** Every skill or agent it is about, when it is about several (an unused one's removal names them all). */
  items?: { kind: "skill" | "agent"; name: string }[];
}

interface Stat {
  name: string;
  runs: number;
  p50: number | null;
  p95: number | null;
  totalMs: number;
  outcomes: Record<string, number>;
  lastAt: number | null;
}
type Split = { work: number; orchestration: number; replies: number; cached: number };

export interface Inputs {
  /** How many weeks the numbers cover, so counts become weekly rates. */
  weeks: number;
  now: number;
  /** `event*`: the same numbers for the hook's runs on its main event, when it runs on several. */
  hooks: (Stat & { event?: string | null; eventRuns?: number; eventP50?: number | null; eventP95?: number | null })[];
  rules: (Stat & { workedAround: number })[];
  skills: (Stat & { hintedNotLoaded: number })[];
  agents: (Stat & { tokens: number; verdicts?: Record<string, number> })[];
  tools: Stat[];
  kpis: { hints: number; hintsConverted: number; overrides: number };
  /** What the project defines, and where (project, user, plugin). */
  defined: {
    hooks: string[];
    skills: string[];
    agents: string[];
    where?: Record<string, string>;
    skillChars?: Record<string, number>;
    hookEvents?: Record<string, string>;
  };
  /** Skills and agents whose work came up without them (metrics.ts, coverage). */
  coverage?: { kind: string; name: string; missed: number; used: number; status?: string }[];
  /** Where the tokens went (metrics.ts, tokens). */
  tokens?: {
    agents: { type: string; runs: number; own: Split }[];
    hooks: { name: string; runs: number; tokens: number }[];
    skills: { name: string; loads: number; tokens: number }[];
    shares: { work: number; orchestration: number; replies: number };
  };
  /** Context carried per reply by session (quality.ts, contextBySession), heaviest bill first. */
  sessions?: { session: string; replies: number; contextPerReply: number; cacheReadCost: number }[];
  /** Time sessions waited on the person (flow.ts, waitedOnYou). */
  waiting?: { blocking: number; answered: number; totalMs: number; p90: number | null; slow: number };
  /** The pipeline Claude runs in the background (flow.ts, localPipeline). */
  pipeline?: { steps: { step: string; label: string | null; runs: number; failed: number; lostMs: number }[] };
  /** Review agents' catch rates (flow.ts, reviewers). */
  reviewers?: { name: string; runs: number; approved: number; changes: number; cost: number }[];
  /** Cost levers (levers.ts): context bands, CI watching, hooks on every call. */
  levers?: {
    context: { replies: number; heavyReplies: number; overCap: number; overCapShare: number | null };
    ci: { calls: number; cost: number; perCall: number | null; contextPerCall: number | null; kinds: { kind: string; calls: number; cost: number }[] };
    hooks: { name: string; event: string | null; runs: number; p50: number; lostMs: number; hot: boolean }[];
  };
  /** CI stages on the critical path (analyze/ci.ts), raised as candidates too. */
  ci?: Bottleneck[];
  /** Model-fit patterns (analyze/modelFit.ts): routing changes with their weekly saving. */
  modelFit?: { id: string; title: string; evidence: string; how: string; promptsPerWeek: number; link: { kind: "agent"; name: string } | null }[];
  /** When the last session was active, to tell a silent hook from a quiet day. */
  lastActivity: number | null;
  /** When any hook began timing every run; before it, quiet hooks may just not have printed. */
  timingSince: number | null;
  /** Wit's own budget (core/budget.ts), when one is set. */
  budget?: { amount: number; period: string; spent: number; share: number } | null;
  /** AI products set up in this project with no session in the last 30 days, with the rule-file tokens they still add. */
  idleProducts?: { family: string; label: string; markers: string[]; standingTokens: number }[];
}

/** Time budget for a hook by the event it runs on: it holds up every call it guards. */
export const HOOK_BUDGET_MS: Record<string, number> = {
  PreToolUse: 1000,
  PermissionRequest: 1000,
  UserPromptSubmit: 2000,
  PostToolUse: 10_000,
  SubagentStop: 30_000,
  Stop: 60_000,
  SessionStart: 15_000,
  PreCompact: 15_000,
};

const make = (i: Omit<Improvement, "roi" | "score">): Improvement => ({
  ...i,
  minutesPerWeek: Math.round(i.minutesPerWeek),
  roi: Math.round(((i.minutesPerWeek + 30 * i.risk) / Math.max(0.25, i.effortHours)) * 10) / 10,
  score: scoreOf(i),
});

/** The improvement a hook over its event's budget gets, once it has run enough to rank (5 runs): its id, else null. */
export const slowHookImprovementId = (h: { name: string; runs: number; p95: number | null }, budget: number | undefined) =>
  budget && h.p95 != null && h.p95 > budget && h.runs >= 5 ? `slow-hook-${h.name}` : null;
/** The improvement a skill or agent whose work came up without it gets, from 2 misses: its id, else null. */
export const missedImprovementId = (c: { kind: string; name: string; missed: number; status?: string }) =>
  c.missed >= 2 && (c.status ?? "missed") === "missed" ? `missed-${c.kind}-${c.name}` : null;

const secs = (ms: number | null) =>
  ms == null ? "–" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
/** A count with its noun, singular for one: "1 run", "3 runs". */
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const k = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1000)}k`);
const fresh = (s: Split) => s.work + s.orchestration + s.replies;

/** Every improvement the numbers point to, best first. */
export function rank(x: Inputs): Improvement[] {
  const out: Improvement[] = [];
  const perWeek = (n: number) => n / Math.max(1 / 7, x.weeks);
  const inProject = (kind: string, name: string) =>
    (x.defined.where?.[`${kind}:${name}`] ?? "project") === "project";

  // A hook on every tool call or prompt adds its time to all of them: value it by the whole wait.
  const hot = new Map((x.levers?.hooks ?? []).filter((h) => h.hot).map((h) => [h.name, h]));
  for (const h of hot.values())
    out.push(
      make({
        id: `hot-hook-${h.name}`,
        title: `Cut the time ${h.name} adds to every call`,
        evidence: `It runs on ${h.event} and adds ${secs(h.p50)} to each of ${count(h.runs, "call")} (p50): ${(h.lostMs / 3_600_000).toFixed(1)} h of waiting above what a fast hook takes.`,
        how: "Exit at the top when the call can't matter to it (match on the tool input first), replace jq, git and node subprocesses with one process, and narrow its matcher so it runs on fewer calls.",
        area: "hook",
        minutesPerWeek: perWeek(h.lostMs) / 60_000,
        risk: 0,
        effortHours: 2,
        link: { kind: "hook", name: h.name },
      }),
    );
  for (const h0 of x.hooks) {
    const event = h0.event ?? x.defined.hookEvents?.[h0.name] ?? null;
    const budget = event ? HOOK_BUDGET_MS[event] : undefined;
    // Timed on its main event alone when it runs on several.
    const h = h0.eventRuns != null ? { ...h0, runs: h0.eventRuns, p50: h0.eventP50 ?? null, p95: h0.eventP95 ?? null } : h0;
    const slowId = slowHookImprovementId(h, budget);
    if (slowId && !hot.has(h.name))
      out.push(
        make({
          id: slowId,
          title: `Make ${h.name} faster`,
          evidence: `p95 ${secs(h.p95)} against a ${secs(budget!)} budget for ${event} over ${count(h.runs, "run")} (p50 ${secs(h.p50)}).`,
          how: "Profile its slowest branch (subprocesses like jq, git and node add up); exit early when the tool call can't be affected; narrow its matcher.",
          area: "hook",
          minutesPerWeek: (perWeek(h.runs) * Math.max(0, (h.p50 ?? 0) - budget! / 2)) / 60_000,
          risk: 0,
          effortHours: 2,
          link: { kind: "hook", name: h.name },
        }),
      );
    const failed = (h0.outcomes.cancelled ?? 0) + (h0.outcomes.error ?? 0);
    if (failed >= 2)
      out.push(
        make({
          id: `failing-hook-${h.name}`,
          title: `Stop ${h.name} timing out or erroring`,
          evidence: `${failed} of ${count(h0.runs, "run")} timed out or failed: those calls went unchecked.`,
          how: "Read the failed runs in the drill-down; raise the hook's timeout or move the slow part out of it.",
          area: "hook",
          minutesPerWeek: perWeek(failed) * 2,
          risk: 2,
          effortHours: 1,
          link: { kind: "hook", name: h.name },
        }),
      );
  }

  for (const r of x.rules) {
    const blocks = r.outcomes.block ?? 0;
    if (blocks >= 3 && r.workedAround / blocks >= 0.5)
      out.push(
        make({
          id: `noisy-rule-${r.name}`,
          title: `Tune ${r.name}: most of its blocks get worked around`,
          evidence: `${r.workedAround} of ${blocks} blocks were followed within 3 minutes by a passing command.`,
          how: "Read the blocked commands in the drill-down; narrow the pattern, or tell Claude the allowed way in the block message.",
          area: "hook",
          minutesPerWeek: perWeek(blocks) * 3,
          risk: 1,
          effortHours: 1.5,
          link: { kind: "rule", name: r.name },
        }),
      );
    const overrides = r.outcomes.override ?? 0;
    if (overrides >= 2)
      out.push(
        make({
          id: `overridden-${r.name}`,
          title: `Look into the ${overrides} overrides of ${r.name}`,
          evidence: `${overrides} overrides in range.`,
          how: "If the overrides were right, write the case into the rule; if not, make the override harder to reach.",
          area: "hook",
          minutesPerWeek: perWeek(overrides) * 2,
          risk: 2,
          effortHours: 1,
          link: { kind: "rule", name: r.name },
        }),
      );
  }

  if (x.kpis.hints >= 5 && x.kpis.hintsConverted / x.kpis.hints < 0.3) {
    const top = [...x.skills].sort((a, b) => b.hintedNotLoaded - a.hintedNotLoaded)[0];
    out.push(
      make({
        id: "ignored-hints",
        title: `Skill hints are mostly ignored${top?.hintedNotLoaded ? `, ${top.name} most of all` : ""}`,
        evidence: `${x.kpis.hintsConverted} of ${x.kpis.hints} prompt hints naming a skill led to it being loaded before the next prompt.`,
        how: "Name one skill per hint, not a list; sharpen the skill's description so Claude picks it; or have the hook add the skill's checklist itself.",
        area: "skill",
        minutesPerWeek: perWeek(x.kpis.hints - x.kpis.hintsConverted) * 2,
        risk: 2,
        effortHours: 2,
        link: top ? { kind: "skill", name: top.name } : null,
      }),
    );
  }

  for (const a of x.agents) {
    const perRun = a.runs ? a.tokens / a.runs : 0;
    if (a.runs >= 3 && perRun > 150_000)
      out.push(
        make({
          id: `costly-agent-${a.name}`,
          title: `Cut ${a.name}'s token use`,
          evidence: `${k(perRun)} new tokens a run over ${count(a.runs, "run")} (p50 ${secs(a.p50)}).`,
          how: "Brief it with the files or diff that matter and the shape of the answer; trim its tools; don't use it to wait on long commands.",
          area: "agent",
          minutesPerWeek: perWeek(a.runs) * 3,
          risk: 0,
          effortHours: 1,
          link: { kind: "agent", name: a.name },
        }),
      );
  }

  // Long sessions re-read their whole history on every reply: slower replies and a cache-read bill
  // that grows with each turn. One item for all of them, led by the heaviest.
  const heavy = (x.sessions ?? []).filter((s) => s.contextPerReply > HEAVY_CONTEXT && s.replies >= 50);
  if (heavy.length) {
    const top = heavy[0]!;
    const replies = heavy.reduce((n, s) => n + s.replies, 0);
    const extra = heavy.reduce((n, s) => n + s.replies * (s.contextPerReply - HEAVY_CONTEXT), 0) / replies;
    out.push(
      make({
        id: "heavy-context",
        title: heavy.length > 1 ? `Start fresh sessions sooner (${heavy.length} sessions over ${k(HEAVY_CONTEXT)} a reply)` : "Start fresh sessions sooner",
        evidence:
          `Session ${top.session.slice(0, 8)} re-reads ${k(top.contextPerReply)} tokens on each of ${top.replies} replies: $${top.cacheReadCost.toFixed(0)} of cache reads.` +
          (x.levers?.context.overCap
            ? ` Context above ${k(HEAVY_CONTEXT)} cost $${x.levers.context.overCap.toFixed(0)}${x.levers.context.overCapShare != null ? ` (${Math.round(100 * x.levers.context.overCapShare)}% of the main sessions' bill)` : ""}.`
            : ""),
        how: "Hand finished or separable work to a new session (it starts small), keep a short status file the next session reads, and compact or clear between features instead of carrying everything.",
        area: "tokens",
        // Each extra 100k tokens of context adds about a second to every reply.
        minutesPerWeek: (perWeek(replies) * (extra / 100_000)) / 60,
        risk: 1,
        effortHours: 0.5,
        link: null,
      }),
    );
  }

  // Polling CI and PRs from the main session: each check is a reply that re-reads the whole context.
  const ci = x.levers?.ci;
  if (ci && ci.calls >= 20 && ci.cost >= 5) {
    const top = ci.kinds.slice(0, 3).map((c) => `${c.kind} ${c.calls}`).join(", ");
    out.push(
      make({
        id: "watch-ci",
        title: "Let a cheap watcher follow CI and PRs",
        evidence: `${ci.calls} main-session calls checked on CI or PRs (${top}); each re-read about ${k(ci.contextPerCall ?? 0)} tokens, $${ci.cost.toFixed(0)} in all ($${(ci.perCall ?? 0).toFixed(2)} a check).`,
        how: "Wait with one background command that exits when the run finishes (gh run watch, or a Monitor on it) instead of checking in from the main thread, or hand the watch to a Haiku agent that reports back once; turn on the app's CI notifications.",
        area: "tokens",
        minutesPerWeek: (perWeek(ci.calls) * ((ci.contextPerCall ?? 0) / 100_000)) / 60,
        risk: 0,
        effortHours: 0.5,
        link: null,
      }),
    );
  }

  // Sessions stopped for long stretches waiting on an answer: the person was away.
  const w = x.waiting;
  if (w && w.slow >= 3 && (w.p90 ?? 0) > SLOW_ANSWER_MS)
    out.push(
      make({
        id: "slow-answers",
        title: "Get told when a session waits on you",
        evidence: `${w.slow} of ${w.answered} questions, plans and go-aheads waited over ${Math.round(SLOW_ANSWER_MS / 60_000)} minutes for an answer; sessions sat stopped ${(w.totalMs / 3_600_000).toFixed(1)} h in all.`,
        how: "Turn on notifications in the Claude app (or a Notification hook that pings your phone), ask Claude to batch its questions, and give standing approval for routine go-aheads.",
        area: "flow",
        minutesPerWeek: perWeek(w.totalMs / 60_000) / 2,
        risk: 0,
        effortHours: 0.25,
        link: null,
      }),
    );

  // Pipeline steps that keep failing: each failure is a wait and usually a re-run.
  for (const st of (x.pipeline?.steps ?? []).filter((st) => st.failed >= 3 && st.failed / st.runs >= 0.2).slice(0, 3))
    out.push(
      make({
        id: `pipeline:${st.step}`,
        title: `Make "${st.label ?? st.step}" pass first time`,
        evidence: `It failed ${st.failed} of ${count(st.runs, "background run")}: ${Math.round(st.lostMs / 60_000)} minutes of runs that had to be done again.`,
        how: "Read the failures for a common cause (a flaky test, a missing step before it, a timeout), run the quick part first so it fails fast, and fix the flakiest test before the next run.",
        area: "flow",
        minutesPerWeek: perWeek(st.lostMs / 60_000),
        risk: 1,
        effortHours: 1,
        link: null,
      }),
    );

  // Reviewers that let everything through cost money and find nothing.
  for (const r of (x.reviewers ?? []).filter((r) => r.changes === 0 && r.approved >= 10))
    out.push(
      make({
        id: `reviewer:${r.name}`,
        title: `Rethink ${r.name}: it approved all ${r.approved} reviews`,
        evidence: `${r.name} never asked for a change in ${r.approved} verdicts ($${r.cost.toFixed(0)} of runs).`,
        how: "Give it a sharper checklist of what to fail on, run it only on the changes it covers, move it to a cheaper model, or drop it.",
        area: "agent",
        minutesPerWeek: 0,
        risk: 0,
        effortHours: 0.5,
        link: { kind: "agent", name: r.name },
      }),
    );

  // Review agents that never give a verdict can't be counted: one item for all of them.
  const silent = x.agents.filter(
    (a) => /review/i.test(a.name) && a.runs >= 3 && !Object.keys(a.verdicts ?? {}).length,
  );
  if (silent.length)
    out.push(
      make({
        id: "review-verdicts",
        title:
          silent.length === 1
            ? `Have ${silent[0]!.name} end on a verdict line`
            : `Have ${silent.length} review agents end on a verdict line`,
        evidence: `No "VERDICT: …" line in ${silent.map((a) => `${a.name} (${count(a.runs, "run")})`).join(", ")}, so approvals and change requests can't be counted.`,
        how: "End each one's instructions with: finish with one line, VERDICT: approve or VERDICT: changes-required.",
        area: "agent",
        minutesPerWeek: 0,
        risk: 1,
        effortHours: 0.25 * silent.length,
        link: { kind: "agent", name: silent[0]!.name },
      }),
    );

  // Agents whose own tokens mostly coordinate (waiting, messaging, loading) rather than work.
  for (const a of x.tokens?.agents ?? []) {
    const total = fresh(a.own);
    if (a.runs >= 3 && total > 200_000 && a.own.orchestration / total > 0.4)
      out.push(
        make({
          id: `orchestrating-agent-${a.type}`,
          title: `${a.type} spends most of its tokens coordinating`,
          evidence: `${Math.round((100 * a.own.orchestration) / total)}% of its ${k(total)} new tokens went to orchestration (polling, messages, task lists) over ${count(a.runs, "run")}.`,
          how: "Replace polling loops with one blocking wait (a background command notifies when done); give it fewer, larger steps.",
          area: "tokens",
          minutesPerWeek: perWeek(a.runs) * 2,
          risk: 0,
          effortHours: 1,
          link: { kind: "agent", name: a.type },
        }),
      );
  }

  // Hooks that pour text into every turn.
  for (const h of x.tokens?.hooks ?? [])
    if (h.runs >= 10 && perWeek(h.tokens) > 50_000)
      out.push(
        make({
          id: `chatty-hook-${h.name}`,
          title: `Make ${h.name} say less`,
          evidence: `About ${k(perWeek(h.tokens))} tokens a week of output added to the conversation over ${count(h.runs, "run")} (estimate).`,
          how: "Print only when something needs Claude's attention; keep routine success silent (exit 0, no output).",
          area: "tokens",
          minutesPerWeek: 2,
          risk: 0,
          effortHours: 0.5,
          link: { kind: "hook", name: h.name },
        }),
      );

  // Big skills loaded often.
  for (const s of x.tokens?.skills ?? [])
    if (s.loads >= 5 && s.tokens / s.loads > 6000)
      out.push(
        make({
          id: `heavy-skill-${s.name}`,
          title: `Trim ${s.name}: about ${k(s.tokens / s.loads)} tokens a load`,
          evidence: `${s.loads} loads, about ${k(s.tokens)} tokens of context in range (estimate).`,
          how: "Move reference material into files the skill points to, so it's read only when needed; keep the steps.",
          area: "tokens",
          minutesPerWeek: 2,
          risk: 0,
          effortHours: 1,
          link: { kind: "skill", name: s.name },
        }),
      );

  for (const t of x.tools) {
    const failed = (t.outcomes.error ?? 0) + (t.outcomes.block ?? 0);
    if (t.runs >= 20 && failed / t.runs >= 0.25)
      out.push(
        make({
          id: `failing-tool-${t.name}`,
          title: `${t.name} fails ${Math.round((100 * failed) / t.runs)}% of the time`,
          evidence: `${failed} of ${count(t.runs, "call")} came back as an error or were refused.`,
          how: "Look at the failing calls; a missing permission, a hook block or a wrong default path usually explains most of them.",
          area: "tool",
          minutesPerWeek: perWeek(failed) * 0.5,
          risk: 1,
          effortHours: 1,
          link: null,
        }),
      );
  }

  const usedSkills = new Set(x.skills.filter((s) => s.runs > 0).map((s) => s.name));
  const unusedSkills = x.defined.skills.filter(
    (s) => inProject("skill", s) && !usedSkills.has(s),
  );
  if (x.weeks >= 1 && unusedSkills.length)
    out.push(
      make({
        id: "unused-skills",
        title: unusedSkills.length === 1 ? `Project skill ${unusedSkills[0]} was never loaded` : `${unusedSkills.length} project skills were never loaded`,
        evidence: `Never loaded in range: ${unusedSkills.slice(0, 6).join(", ")}${unusedSkills.length > 6 ? "…" : ""}. Every skill's description costs context on every turn.`,
        how: "Sharpen each description to say when to use it, merge it into a skill that is used, or delete it.",
        area: "skill",
        minutesPerWeek: 5,
        risk: 1,
        effortHours: 1.5,
        link: { kind: "skill", name: unusedSkills[0]! },
        items: unusedSkills.map((name) => ({ kind: "skill" as const, name })),
      }),
    );
  const usedAgents = new Set(x.agents.map((a) => a.name));
  const unusedAgents = x.defined.agents.filter(
    (a) => inProject("agent", a) && !usedAgents.has(a),
  );
  if (x.weeks >= 1 && unusedAgents.length)
    out.push(
      make({
        id: "unused-agents",
        title: unusedAgents.length === 1 ? `Project agent ${unusedAgents[0]} never ran` : `${unusedAgents.length} project agents never ran`,
        evidence: `Never run in range: ${unusedAgents.slice(0, 6).join(", ")}.`,
        how: "Have the skill or instruction that should dispatch each one name it as a step, or retire it.",
        area: "agent",
        minutesPerWeek: 0,
        risk: 1,
        effortHours: 1,
        link: { kind: "agent", name: unusedAgents[0]! },
        items: unusedAgents.map((name) => ({ kind: "agent" as const, name })),
      }),
    );

  // A wired hook that stopped running while sessions were active: likely broken or not loaded.
  if (x.timingSince && x.lastActivity && x.now - x.lastActivity < 86_400_000)
    for (const h of x.defined.hooks) {
      const stat = x.hooks.find((s) => s.name === h);
      if (!stat || !stat.lastAt) continue;
      if (x.lastActivity - stat.lastAt > 86_400_000)
        out.push(
          make({
            id: `silent-${h}`,
            title: `${h} hasn't run in a day while sessions were active`,
            evidence: `Last run ${new Date(stat.lastAt).toISOString().slice(0, 16).replace("T", " ")} UTC; sessions active since.`,
            how: "Check the settings file it's wired in, its matcher, and that sessions started after the last settings change (hooks load at session start).",
            area: "hook",
            minutesPerWeek: 0,
            risk: 3,
            effortHours: 0.5,
            link: { kind: "hook", name: h },
          }),
        );
    }

  // Work that happened without the skill or agent made for it (a gate's warnings and blocks).
  for (const c of x.coverage ?? [])
    if (missedImprovementId(c))
      out.push(
        make({
          id: missedImprovementId(c)!,
          title:
            c.kind === "skill"
              ? `Load ${c.name} when its work starts`
              : `Dispatch ${c.name} when its work comes up`,
          evidence: `Its work came up ${c.missed} times without it, against ${c.used} ${c.kind === "skill" ? "loads" : "runs"}.`,
          how:
            c.kind === "skill"
              ? "Read the gate's warnings in the drill-down; if they're right, sharpen the skill's description or block until it's loaded; if not, narrow the gate."
              : "Name the agent as a step in the skill or instructions that lead to it.",
          area: c.kind === "skill" ? "skill" : "agent",
          minutesPerWeek: perWeek(c.missed) * 2,
          risk: 2,
          effortHours: 0.5,
          link: { kind: c.kind as "skill" | "agent", name: c.name },
        }),
      );

  // Without hook timing, hooks that print nothing are invisible.
  if (!x.timingSince && x.defined.hooks.length)
    out.push(
      make({
        id: "setup-timing",
        title: "Time every hook run",
        evidence: `${count(x.defined.hooks.length, "hook is", "hooks are")} wired, but transcripts only keep runs that printed something, so quiet runs and their time are missing.`,
        how: "Run `npx github:niiashikwei/wit init` in the project (or `wit init`): it routes each hook through hooks/wit-time.sh, which logs every run's time and exit code.",
        area: "setup",
        minutesPerWeek: 0,
        risk: 1,
        effortHours: 0.25,
        link: null,
      }),
    );

  // Right-sizing models: a cheaper model also answers sooner, about 15 seconds a prompt.
  for (const m of x.modelFit ?? [])
    out.push(make({ id: m.id, title: m.title, evidence: m.evidence, how: m.how, area: m.link ? "agent" : "tokens", minutesPerWeek: m.promptsPerWeek * 0.25, risk: 0, effortHours: 0.25, link: m.link }));

  // Product and budget insights (IMPR-8): an idle product, and Wit's own spend near its budget.
  for (const p of x.idleProducts ?? [])
    out.push(
      make({
        id: `idle-product-${p.family}`,
        title: `Use ${p.label} here, or take out its setup`,
        evidence: `${p.label} is set up in this project (${p.markers.join(", ")}) but had no session in the last 30 days${p.standingTokens ? `; its rule files still add about ${p.standingTokens.toLocaleString("en-US")} tokens to each of its sessions` : ""}.`,
        how: "If the team no longer uses it, take its rule files and folder out of the project (git keeps them, so it can be undone); its Remove recommendation in Improvements › Next shows the steps.",
        area: "setup",
        minutesPerWeek: 0,
        risk: 0.5,
        effortHours: 0.25,
        link: null,
      }),
    );
  if (x.budget && x.budget.share >= 0.8)
    out.push(
      make({
        id: "wit-budget",
        title: x.budget.share >= 1 ? "Wit's own budget is spent" : "Wit's own budget is nearly spent",
        evidence: `Wit has spent $${x.budget.spent.toFixed(2)} of its $${x.budget.amount.toFixed(2)} a ${x.budget.period} (${Math.round(x.budget.share * 100)}%) on judges, benchmarks and scans${x.budget.share >= 1 ? "; benchmark runs are blocked until it frees up" : ""}.`,
        how: "Raise the budget (`wit budget <dollars> <period>`) or run fewer judgings and benchmark rounds until the period rolls on.",
        area: "setup",
        minutesPerWeek: 0,
        risk: 1,
        effortHours: 0.1,
        link: null,
      }),
    );
  out.push(...ciCandidates(x.ci ?? []));
  return out.sort((a, b) => b.score - a.score);
}
