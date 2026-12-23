/**
 * Seeds for the cost-area browser tests (req-cost-*.spec.ts): Claude Code transcripts written the
 * way Claude Code writes them (a session's own file, its agents' files under <session>/subagents with
 * their meta), at fixed times before the frozen NOW, so every figure the dashboard shows is known.
 *
 * `richSessions` adds, beside the harness's two Sonnet sessions:
 * - pay1 (branch feature/pay, Opus 4.5): a status question, a feature that starts a `searcher` agent on
 *   Opus (which starts a nested `helper` on Haiku) and loads the `ship` skill, a go-ahead that edits a
 *   test file, a bare go-ahead, a hook that printed 800 chars, a compaction summary, and Claude Code's
 *   own running cost total;
 * - heavy (no branch, Opus 4.5): one prompt and 60 replies each carrying 350k tokens of context, 32 of
 *   them only watching CI (20 `gh run watch`, 8 `gh pr checks`, 4 poll loops);
 * - fam (branch main): a model with no price entry of its own, priced as its family (Sonnet), and a
 *   correction of its first answer;
 * - unk (branch main): a model with no price at all.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { slug } from "../../src/core/paths.ts";
import { MIN } from "../sim/time.ts";
import { NOW } from "./now.ts";

export type Tool = { name: string; input: Record<string, unknown>; error?: boolean; agent?: string };
export type Reply = { model: string; in?: number; out?: number; read?: number; write?: number; tools?: Tool[]; text?: string };
export type Turn = { prompt: string; replies: Reply[]; compactSummary?: boolean };
export type Agent = { id: string; type: string; parent?: string; replies: Reply[] };
export type Session = { id: string; branch: string | null; start: number; turns: Turn[]; agents?: Agent[]; costUsd?: number; hookChars?: number };

const STEP = 20_000;

/** The folder Claude Code keeps a project's transcripts in, under the throwaway Claude home. */
export const projectsDir = (root: string, tmp: string) => join(tmp, "claude", "projects", slug(root));

/** The transcript lines of one reply (and the results of its tool calls) at `at`. */
function replyLines(base: Record<string, unknown>, id: string, r: Reply, at: number, extra: Record<string, unknown> = {}) {
  const usage = { input_tokens: r.in ?? 1000, output_tokens: r.out ?? 300, cache_read_input_tokens: r.read ?? 0, cache_creation_input_tokens: r.write ?? 0 };
  const content = [
    ...(r.text ? [{ type: "text", text: r.text }] : []),
    ...(r.tools ?? []).map((t, i) => ({ type: "tool_use", id: `${id}-t${i}`, name: t.name, input: t.input })),
  ];
  if (!content.length) content.push({ type: "text", text: "Done." });
  const lines = [{ ...base, ...extra, type: "assistant", timestamp: new Date(at).toISOString(), uuid: id, message: { id: `msg-${id}`, model: r.model, role: "assistant", usage, content } }];
  (r.tools ?? []).forEach((t, i) =>
    lines.push({
      ...base, ...extra, type: "user", timestamp: new Date(at + 1000).toISOString(), uuid: `${id}-r${i}`,
      ...(t.agent ? { toolUseResult: { agentId: t.agent } } : {}),
      message: { role: "user", content: [{ type: "tool_result", tool_use_id: `${id}-t${i}`, content: t.error ? "Error: failed" : "ok", ...(t.error ? { is_error: true } : {}) }] },
    } as never),
  );
  return lines;
}

/** Writes one session (and its agents) into the project's transcript folder. */
export function writeSession(dir: string, root: string, s: Session) {
  const base = { sessionId: s.id, cwd: root, ...(s.branch ? { gitBranch: s.branch } : {}) };
  const lines: unknown[] = [];
  const agentStart = new Map<string, number>();
  let t = s.start;
  s.turns.forEach((turn, ti) => {
    lines.push({ ...base, type: "user", timestamp: new Date((t += STEP)).toISOString(), uuid: `${s.id}-u${ti}`, ...(turn.compactSummary ? { isCompactSummary: true } : {}), message: { role: "user", content: turn.prompt } });
    turn.replies.forEach((r, ri) => {
      const at = (t += STEP);
      for (const tool of r.tools ?? []) if (tool.agent) agentStart.set(tool.agent, at);
      lines.push(...replyLines(base, `${s.id}-a${ti}-${ri}`, r, at));
      if (s.hookChars && ti === 1 && ri === 0)
        lines.push({ ...base, type: "attachment", timestamp: new Date(at + 2000).toISOString(), uuid: `${s.id}-hook`, attachment: { type: "hook_success", hookName: "PostToolUse", hookEvent: "PostToolUse", toolUseID: `${s.id}-a${ti}-${ri}-t0`, command: "bash .claude/hooks/lint.sh", stdout: "x".repeat(s.hookChars), durationMs: 40, exitCode: 0 } });
    });
  });
  if (s.costUsd != null) lines.push({ type: "cost-state", sessionId: s.id, totalCostUSD: s.costUsd / 2 }, { type: "cost-state", sessionId: s.id, totalCostUSD: s.costUsd });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${s.id}.jsonl`), `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`);
  for (const a of s.agents ?? []) {
    // An agent's replies start a second after the call that started it, a second apart.
    let at = (agentStart.get(a.id) ?? s.start) + 1000;
    const out: unknown[] = [];
    a.replies.forEach((r, i) => {
      for (const tool of r.tools ?? []) if (tool.agent) agentStart.set(tool.agent, at);
      out.push(...replyLines(base, `${s.id}-${a.id}-${i}`, r, (at += 1000), { isSidechain: true, agentId: a.id }));
    });
    const sub = join(dir, s.id, "subagents");
    mkdirSync(sub, { recursive: true });
    writeFileSync(join(sub, `agent-${a.id}.jsonl`), `${out.map((l) => JSON.stringify(l)).join("\n")}\n`);
    const toolUseId = findToolUse(s, a.id);
    writeFileSync(join(sub, `agent-${a.id}.meta.json`), JSON.stringify({ agentType: a.type, description: a.type, toolUseId, ...(a.parent ? { parentAgentId: a.parent } : {}), finished: true }));
  }
}

/** The id of the tool call that started an agent, in its session's or its parent agent's transcript. */
function findToolUse(s: Session, agent: string): string | undefined {
  for (const [ti, turn] of s.turns.entries())
    for (const [ri, r] of turn.replies.entries())
      for (const [i, tool] of (r.tools ?? []).entries()) if (tool.agent === agent) return `${s.id}-a${ti}-${ri}-t${i}`;
  for (const a of s.agents ?? [])
    for (const [ri, r] of a.replies.entries())
      for (const [i, tool] of (r.tools ?? []).entries()) if (tool.agent === agent) return `${s.id}-${a.id}-${ri}-t${i}`;
  return undefined;
}

export const OPUS = "claude-opus-4-5";
export const SONNET = "claude-sonnet-4-5";
export const HAIKU = "claude-haiku-4-5";
/** No price entry of its own: priced as the Sonnet family, approximately. */
export const FAMILY_MODEL = "claude-sonnet-9-9";
/** No price at all. */
export const UNPRICED_MODEL = "acme-large-1";
/** The ship skill's SKILL.md: 4,000 characters, so each load adds about 1,000 tokens of context. */
export const SKILL_CHARS = 4000;
export const HOOK_CHARS = 800;
/** Claude Code's own running cost total for pay1, its highest value. */
export const PAY1_REPORTED = 2.5;
export const HEAVY_REPLIES = 60;
export const HEAVY_CONTEXT = 350_000;
export const WATCH_RUN = 20;
export const WATCH_PR = 8;
export const WATCH_POLL = 4;

export const PAY1: Session = {
  id: "pay1",
  branch: "feature/pay",
  start: NOW - 150 * MIN,
  costUsd: PAY1_REPORTED,
  hookChars: HOOK_CHARS,
  turns: [
    { prompt: "where are we on the release?", replies: [{ model: OPUS, in: 2000, out: 400, read: 20_000, text: "Two items left." }] },
    {
      prompt: "add a refund endpoint to the payments api",
      replies: [
        { model: OPUS, in: 3000, out: 800, read: 30_000, write: 4000, tools: [{ name: "Skill", input: { skill: "ship" } }, { name: "Task", input: { subagent_type: "searcher", description: "find refunds", prompt: "find the refund code" }, agent: "x1" }] },
        { model: OPUS, in: 1500, out: 1200, read: 40_000, tools: [{ name: "Edit", input: { file_path: "src/pay.ts", old_string: "a", new_string: "b" } }] },
        { model: OPUS, in: 500, out: 300, read: 42_000, text: "Added." },
      ],
    },
    { prompt: "yes go ahead", replies: [{ model: OPUS, in: 800, out: 900, read: 45_000, tools: [{ name: "Edit", input: { file_path: "test/pay.test.ts", old_string: "a", new_string: "b" } }] }] },
    { prompt: "This session is being continued from a previous conversation that ran out of context.", compactSummary: true, replies: [] },
    { prompt: "ok", replies: [{ model: OPUS, in: 300, out: 100, read: 46_000, text: "Noted." }] },
  ],
  agents: [
    {
      id: "x1",
      type: "searcher",
      replies: [
        { model: OPUS, in: 2000, out: 300, read: 10_000, tools: [{ name: "Grep", input: { pattern: "refund" } }, { name: "Task", input: { subagent_type: "helper", description: "help", prompt: "help" }, agent: "x2" }] },
        { model: OPUS, in: 1000, out: 200, read: 12_000, tools: [{ name: "Read", input: { file_path: "src/pay.ts" } }] },
        { model: OPUS, in: 500, out: 400, read: 13_000, text: "Found it in src/pay.ts." },
      ],
    },
    { id: "x2", type: "helper", parent: "x1", replies: [{ model: HAIKU, in: 700, out: 150, read: 0, text: "Helped." }] },
  ],
};

/** 60 replies at 350k tokens of context; replies 0–19 run `gh run watch`, 20–27 `gh pr checks`, 28–31 a poll loop, the rest read files. */
export const HEAVY: Session = {
  id: "heavy",
  branch: null,
  start: NOW - 120 * MIN,
  turns: [
    {
      prompt: "investigate the slow build",
      replies: Array.from({ length: HEAVY_REPLIES }, (_, i): Reply => ({
        model: OPUS, in: 100, out: 200, read: HEAVY_CONTEXT,
        tools: [{ name: i < WATCH_RUN + WATCH_PR + WATCH_POLL ? "Bash" : "Read", input: i < WATCH_RUN ? { command: "gh run watch 42" } : i < WATCH_RUN + WATCH_PR ? { command: "gh pr checks 7" } : i < WATCH_RUN + WATCH_PR + WATCH_POLL ? { command: "sleep 30; gh run view 42" } : { file_path: `src/b${i}.ts` } }],
      })),
    },
  ],
};

export const FAM: Session = {
  id: "fam",
  branch: "main",
  start: NOW - 20 * MIN,
  turns: [
    { prompt: "explain how the parser caches tokens", replies: [{ model: FAMILY_MODEL, in: 4000, out: 1000, read: 10_000, text: "It memoises." }] },
    { prompt: "no, that's wrong: look at the lexer", replies: [{ model: FAMILY_MODEL, in: 2000, out: 500, read: 12_000, text: "Right, the lexer." }] },
  ],
};

export const UNK: Session = {
  id: "unk",
  branch: "main",
  start: NOW - 10 * MIN,
  turns: [{ prompt: "explain the cache layer", replies: [{ model: UNPRICED_MODEL, in: 5000, out: 1000, read: 0, text: "It caches." }] }],
};

/** Adds the rich sessions (and the ship skill they load) to a seeded project. */
export function richSessions(root: string, tmp: string, sessions: Session[] = [PAY1, HEAVY, FAM, UNK]) {
  const skill = join(root, ".claude", "skills", "ship");
  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, "SKILL.md"), `---\nname: ship\ndescription: ships\n---\n${"s".repeat(SKILL_CHARS - 40)}\n`.slice(0, SKILL_CHARS));
  for (const s of sessions) writeSession(projectsDir(root, tmp), root, s);
}

/** Two questions on Haiku, each corrected next: underpowered, and the reason a cheaper model is held back later. */
export const HK: Session = {
  id: "hk",
  branch: "main",
  start: NOW - 200 * MIN,
  turns: [
    { prompt: "what does the retry helper do?", replies: [{ model: HAIKU, in: 1500, out: 300, read: 5000, text: "It retries." }] },
    { prompt: "no, that's wrong, it also backs off", replies: [{ model: HAIKU, in: 800, out: 200, read: 6000, text: "Yes, it backs off." }] },
    { prompt: "what does the cache helper do?", replies: [{ model: HAIKU, in: 1500, out: 300, read: 7000, text: "It caches." }] },
    { prompt: "wrong, look again", replies: [{ model: HAIKU, in: 800, out: 200, read: 8000, text: "It memoises." }] },
  ],
};

/** A question on Opus after those: kept on Opus, because the cheaper runs of questions were corrected. */
export const HO: Session = {
  id: "ho",
  branch: "main",
  start: NOW - 185 * MIN,
  turns: [{ prompt: "what does the queue helper do?", replies: [{ model: OPUS, in: 2000, out: 400, read: 9000, text: "It queues." }] }],
};

/** A one-file change on Opus 5.5: overpowered, priced again on Sonnet 5.5 (its generation has a list price). */
export const O55_MODEL = "claude-opus-5-5";
export const O55: Session = {
  id: "o55",
  branch: "main",
  start: NOW - 175 * MIN,
  turns: [{ prompt: "add a verbose flag to the cli", replies: [{ model: O55_MODEL, in: 6000, out: 2000, read: 20_000, tools: [{ name: "Edit", input: { file_path: "src/cli.ts", old_string: "a", new_string: "b" } }] }, { model: O55_MODEL, in: 500, out: 300, read: 26_000, text: "Added." }] }],
};

/** When each of a session's prompts was written (as writeSession stamps them). */
export function promptTimes(s: Session): number[] {
  let t = s.start;
  return s.turns.map((turn) => {
    const at = (t += STEP);
    t += STEP * turn.replies.length;
    return at;
  });
}
