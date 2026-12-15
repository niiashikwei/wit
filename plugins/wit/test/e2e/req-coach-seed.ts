/**
 * Seeds for the Coach, Practices and Setup requirement specs (req-coach-*.spec.ts): Claude Code
 * transcripts written the way Claude Code writes them, at fixed times before the frozen NOW, into a
 * spec's own throwaway Claude home (through uiTest's `extra` hook). Nothing here starts a server.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { slug } from "../../src/core/paths.ts";
import { NOW } from "./now.ts";

export const MIN = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

/** One reply's usage: tokens in, out and read from cache. */
export type Usage = { in: number; out: number; cached?: number };
/** A tool the reply called, and what it returned (its length is what Wit counts). */
export type Tool = { name: string; input: Record<string, unknown>; result?: string; error?: boolean };
/** A subagent the reply started: its type and its own usage (its transcript goes under the session's subagents folder). */
export type Sub = { id: string; type: string; usage: Usage };
/** One prompt and the reply to it. */
export type Turn = { at: number; prompt: string; model?: string; usage?: Usage; tools?: Tool[]; sub?: Sub };

/** The project's transcripts folder in the throwaway Claude home. */
export const projectDir = (root: string, tmp: string) => join(tmp, "claude", "projects", slug(root));

/** Removes the default seed's two sessions (s1, s2), for a spec that needs only its own prompts. */
export function dropDefaultSessions(root: string, tmp: string) {
  for (const s of ["s1", "s2"]) rmSync(join(projectDir(root, tmp), `${s}.jsonl`), { force: true });
}

/**
 * The lines of one Claude Code session: each turn's prompt, then its reply as Claude Code writes it,
 * one assistant message per tool call a second apart (the first carries the turn's usage), each
 * tool's result just after its call.
 */
export function sessionLines(session: string, root: string, turns: Turn[], branch = "main"): string[] {
  const b = { sessionId: session, cwd: root, gitBranch: branch };
  const lines: string[] = [];
  turns.forEach((t, i) => {
    const iso = (dt: number) => new Date(t.at + dt).toISOString();
    lines.push(JSON.stringify({ ...b, type: "user", timestamp: iso(0), uuid: `${session}-u${i}`, message: { role: "user", content: t.prompt } }));
    const tools = [...(t.tools ?? []), ...(t.sub ? [{ name: "Task", input: { subagent_type: t.sub.type, prompt: "look", description: "look" } } as Tool] : [])];
    const u = t.usage ?? { in: 1200, out: 400, cached: 30_000 };
    const usage = { input_tokens: u.in, output_tokens: u.out, cache_read_input_tokens: u.cached ?? 0 };
    const model = t.model ?? "claude-sonnet-4-5";
    if (!tools.length) lines.push(JSON.stringify({ ...b, type: "assistant", timestamp: iso(1000), uuid: `${session}-a${i}`, message: { model, role: "assistant", usage, content: [{ type: "text", text: "Done." }] } }));
    tools.forEach((x, k) => {
      const id = `${session}-t${i}-${k}`;
      lines.push(JSON.stringify({ ...b, type: "assistant", timestamp: iso(1000 + k * 1000), uuid: `${session}-a${i}-${k}`, message: { model, role: "assistant", ...(k ? {} : { usage }), content: [{ type: "tool_use", id, name: x.name, input: x.input }] } }));
      lines.push(JSON.stringify({ ...b, type: "user", timestamp: iso(1500 + k * 1000), uuid: `${session}-r${i}-${k}`, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: x.result ?? "ok", ...(x.error ? { is_error: true } : {}) }] } }));
    });
  });
  return lines;
}

/** Writes one session's transcript, and each subagent's transcript and meta file beside it. */
export function writeSession(root: string, tmp: string, session: string, turns: Turn[], branch = "main") {
  const dir = projectDir(root, tmp);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${session}.jsonl`), sessionLines(session, root, turns, branch).join("\n") + "\n");
  turns.forEach((t, i) => {
    if (!t.sub) return;
    const sub = join(dir, session, "subagents");
    mkdirSync(sub, { recursive: true });
    const k = (t.tools ?? []).length;
    const line = { sessionId: session, cwd: root, gitBranch: branch, isSidechain: true, type: "assistant", timestamp: new Date(t.at + 1500).toISOString(), uuid: `${session}-${t.sub.id}-a`, message: { model: "claude-haiku-4-5", role: "assistant", usage: { input_tokens: t.sub.usage.in, output_tokens: t.sub.usage.out, cache_read_input_tokens: t.sub.usage.cached ?? 0 }, content: [{ type: "text", text: "found it" }] } };
    writeFileSync(join(sub, `agent-${t.sub.id}.jsonl`), JSON.stringify(line) + "\n");
    writeFileSync(join(sub, `agent-${t.sub.id}.meta.json`), JSON.stringify({ agentType: t.sub.type, description: "look", finished: true, toolUseId: `${session}-t${i}-${k}` }));
  });
}

/** `n` minutes before NOW. */
export const ago = (minutes: number) => NOW - minutes * MIN;

/** The Coach's own prompts, every kind it treats differently, in one session (c1) the afternoon before NOW. */
export const COACH_PROMPTS = {
  question: "how does the tokenizer handle unicode input?",
  opinion: "what do you think, is zod better than yup for this?",
  reply: "yes",
  corrected: "add a retry to the fetch helper in src/net.ts",
  correction: "no, that's wrong, undo that",
  noError: "the build is broken, fix the error in the loader",
  pasted: "fix the crash: TypeError: Cannot read properties of undefined (reading 'length') at parse (src/parse.ts:12:5)",
  heavy: "refactor the parser module into smaller files, keep the public API the same",
  unpriced: "write docs for the cli flags in docs/cli.md and make sure every flag is listed",
};

/** Three sharp prompts the fortnight before last (20 days before NOW): the headline's change is measured against them. */
export const EARLIER = [
  "Fix `parseRange()` in src/parse.ts so empty input returns []. Only change parse.ts; don't touch tests. Run npm test and it should pass.",
  "Add a --json flag to src/cli.ts like the existing --csv one. Don't add dependencies. Run npm run verify and make sure it passes.",
  "Rename `loadConfig` to `readConfig` in src/config.ts and its callers, e.g. src/serve.ts. Leave the tests as is. Run npm test until it passes.",
];

export function coachSeed(root: string, tmp: string) {
  const P = COACH_PROMPTS;
  writeSession(root, tmp, "c0", EARLIER.map((prompt, i) => ({ at: NOW - 20 * DAY + i * 10 * MIN, prompt })));
  writeSession(root, tmp, "c1", [
    { at: ago(185), prompt: P.opinion },
    { at: ago(180), prompt: P.question },
    { at: ago(176), prompt: P.reply },
    {
      at: ago(170), prompt: P.corrected, usage: { in: 4000, out: 900, cached: 60_000 },
      tools: [{ name: "Read", input: { file_path: `${root}/src/net.ts` }, result: "x".repeat(8000) }, { name: "Grep", input: { pattern: "fetch" }, result: "y".repeat(2000) }],
      sub: { id: "c1scout", type: "scout", usage: { in: 9000, out: 600 } },
    },
    { at: ago(165), prompt: P.correction },
    // Three failed tool calls before the next prompt: 4 off its score (COACH-2).
    { at: ago(150), prompt: P.noError, tools: [1, 2, 3].map((k) => ({ name: "Bash", input: { command: `npm run build:${k}` }, result: "exit 1", error: true })) },
    { at: ago(140), prompt: P.pasted },
    { at: ago(130), prompt: P.heavy, model: "claude-opus-4-1", usage: { in: 120_000, out: 8000, cached: 400_000 } },
    { at: ago(120), prompt: P.unpriced, model: "mystery-model-x", usage: { in: 5000, out: 500 } },
  ]);
}

/** When the holdout seed switched practices on: research and plan 12 days before NOW, coverage 6. */
export const SWITCHED = { research: NOW - 12 * DAY, plan: NOW - 12 * DAY, coverage: NOW - 6 * DAY };

/**
 * Practices with evidence (PRAC-8, PRAC-16, PRAC-18), in Wit's data home and the transcripts:
 * - research and plan, on 12 days: 10 sessions with both (each task reads three times, plans and asks
 *   before its edit, and costs little) and 9 without (straight to the edit, ten times the tokens),
 *   two tasks each, all between 11 and 7 days ago. Both help, and their with-arms are the same tasks.
 * - coverage, on 6 days: 8 sessions with it since (each task runs a passing coverage run after its
 *   edit) and 1 without, so its holdout is too early; every task before the switch-on (the 19 above)
 *   ran no coverage, so its history before/after has a verdict.
 */
export function holdoutSeed(root: string, tmp: string) {
  const arms: string[] = [];
  const arm = (s: string, id: string, a: string, at: number) => arms.push(JSON.stringify({ ts: Math.floor(at / 1000), s, id, arm: a }));
  const edit = (k: number) => ({ name: "Edit", input: { file_path: join(root, `src/m${k}.ts`), old_string: "a", new_string: "b" } });
  const looks = [{ name: "Read", input: { file_path: join(root, "f0.ts") } }, { name: "Grep", input: { pattern: "v0" } }, { name: "Glob", input: { pattern: "*.ts" } }, { name: "ExitPlanMode", input: { plan: "edit m" } }, { name: "AskUserQuestion", input: { question: "ok?" } }];
  const cover = { name: "Bash", input: { command: "npx vitest run --coverage" } };
  const session = (id: string, start: number, kind: "with" | "without" | "covered" | "uncovered") => {
    const turns: Turn[] = [0, 1].map((k) => ({
      at: start + k * 20 * MIN,
      prompt: `change module ${id} part ${k}`,
      usage: kind === "without" ? { in: 20_000, out: 4000 } : { in: 2000, out: 400 },
      tools: kind === "with" ? [...looks, edit(k)] : kind === "covered" ? [edit(k), cover] : [edit(k)],
    }));
    writeSession(root, tmp, id, turns);
    if (kind === "with" || kind === "without") for (const p of ["research", "plan"]) arm(id, p, kind, start - 30_000);
    else arm(id, "coverage", kind === "covered" ? "with" : "without", start - 30_000);
  };
  for (let i = 0; i < 10; i++) session(`hw${i}`, NOW - 11 * DAY + i * 4 * HOUR, "with");
  for (let i = 0; i < 9; i++) session(`ho${i}`, NOW - 11 * DAY + i * 4 * HOUR + 2 * HOUR, "without");
  for (let i = 0; i < 8; i++) session(`hc${i}`, NOW - 5 * DAY + i * 4 * HOUR, "covered");
  session("hu0", NOW - DAY, "uncovered");
  const dir = join(tmp, "data", "practices");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "arms.jsonl"), arms.join("\n") + "\n");
  const sec = (t: number) => Math.floor(t / 1000);
  writeFileSync(join(dir, "state.json"), JSON.stringify(Object.fromEntries(Object.entries(SWITCHED).map(([id, t]) => [id, { on: true, since: sec(t) }]))));
  writeFileSync(join(dir, "history.jsonl"), Object.entries(SWITCHED).map(([id, t]) => JSON.stringify({ ts: sec(t), id, on: true })).join("\n") + "\n");
}
