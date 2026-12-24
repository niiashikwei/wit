/**
 * Tasks: what each prompt you gave Claude cost and did. A task runs from one of your prompts to the
 * next in the same session, and includes the agents it started. Each gets a category (feature,
 * bugfix, test, refactor, docs, review, explore, ops, chore) from its prompt and what it touched,
 * its tokens split new / cached, its estimated cost, its time and its tool calls.
 */
import * as nodePath from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { costOf, quote } from "../core/pricing.ts";
import { isTestCommand } from "../core/code.ts";
import { baseOf, classifyPath, type PathApi, sessionFile } from "../core/paths.ts";
import { PROMPT_EXCERPT } from "../core/store.ts";
import { dayKey, dayKeys, type Scope, since } from "./metrics.ts";
import { fitAll, fitView } from "./modelFit.ts";

import { type Category, categorise } from "./category.ts";
export { CATEGORIES, type Category, categorise } from "./category.ts";

/** A prompt that pushes back on what came before: a correction of the last task. */
export const isCorrection = (prompt: string) =>
  /^\s*(no\b|nope|stop\b|wait\b|undo|revert|that'?s (not|wrong)|wrong\b|don'?t\b|actually\b|not what|instead\b|you (broke|missed|forgot))/i.test(prompt) ||
  /^\[request interrupted/i.test(prompt);

export const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
export const READ_TOOLS = new Set(["Read", "Grep", "Glob", "WebFetch", "WebSearch", "LS"]);

export interface Task {
  id: string;
  session: string;
  at: number;
  endAt: number;
  prompt: string;
  category: Category;
  corrected: boolean;
  tokensNew: number;
  tokensIn: number;
  tokensOut: number;
  tokensCached: number;
  cost: number;
  work: number;
  orchestration: number;
  toolCalls: number;
  toolErrors: number;
  agents: number;
  skills: string[];
  files: string[];
  models: Record<string, number>;
  durationMs: number;
  /** The main thread's own replies: the model that wrote most of them, their tokens, cost, effort and fast mode. */
  main: Spend & { model: string | null; effort: string | null; fast: boolean };
  /** Distinct folders of the files edited. */
  dirs: number;
  /** Test runs among the commands it ran. */
  tests: number;
  /** Each agent it started, with that agent's own replies and tool calls. */
  subagents: SubTask[];
  /** Times the main thread changed model during it (a `/model` switch). */
  switches: number;
}

/** Tokens and their cost, kept apart so they can be priced again on another model. */
export interface Spend {
  tokensIn: number; tokensOut: number; tokensCached: number; tokensWrite: number; tokensWrite1h: number; cost: number;
  /** The largest context one reply read (input and cache), what switching model mid-session re-sends uncached. */
  context?: number;
}
export interface SubTask extends Spend {
  session: string;
  /** The agent type (scout, implementer…), when its meta file named it. */
  type: string;
  model: string | null;
  toolCalls: number;
  toolErrors: number;
  edits: number;
}

const spend = (): Spend => ({ tokensIn: 0, tokensOut: 0, tokensCached: 0, tokensWrite: 0, tokensWrite1h: 0, cost: 0, context: 0 });

/** A word that names a project file: not a flag, a stream, a variable, a temp or log file, or a cut-off excerpt. */
const fileWord = (w: string) => !!w && !w.startsWith("-") && !/^(\/dev\/|\/tmp\/|\/private\/|\/var\/|\$)/.test(w) && !/[*?{}()$`…]/.test(w) && !/\.log$/.test(w);

/** A command line as words and operators, each word with its quotes removed (`w`) and as typed (`raw`). */
function shellTokens(cmd: string): { w: string; op: boolean; raw: string }[] {
  const out: { w: string; op: boolean; raw: string }[] = [];
  for (const m of cmd.matchAll(/(\d?>>?|&>|&&|\|\||[|;\n])|((?:'[^']*'|"(?:[^"\\]|\\.)*"|[^\s|;&<>'"]+)+)|&|</g)) {
    if (m[1]) out.push({ w: m[1].trim() || ";", op: true, raw: m[1] });
    else if (m[2] != null) out.push({ w: m[2].replace(/'([^']*)'|"((?:[^"\\]|\\.)*)"/g, "$1$2"), op: false, raw: m[2] });
  }
  return out;
}

/** A command line as words and operators, quotes kept together and removed. */
export function shellWords(cmd: string): { w: string; op: boolean }[] {
  return shellTokens(cmd).map(({ w, op }) => ({ w, op }));
}

/** A word as typed that the shell expands: a `$` or backtick outside single quotes (an apostrophe inside double quotes is literal). */
const expands = (raw: string) => /[$`]/.test(raw.replace(/("(?:[^"\\]|\\.)*")|'[^']*'/g, "$1"));

/**
 * Files a shell command changes: `sed -i`, `>` and `>>` (not `2>`), `tee`, `mv`, `cp`, `rm`,
 * `git apply` (the patch itself: its files are inside it) and `git checkout -- <files>`. Globs,
 * variables and /dev/ targets are not files.
 */
export function bashEdits(cmd: string): string[] {
  const out = new Set<string>();
  const add = (f: string | undefined) => f && fileWord(f) && out.add(f);
  const words = shellWords(cmd);
  let current: string[] = [];
  const flush = () => {
    const at = current.findIndex((w) => !/^[A-Z_][A-Z0-9_]*=/.test(w) && w !== "sudo" && w !== "command");
    const [c, ...args] = at < 0 ? [] : current.slice(at);
    const plain = args.filter((w, i) => fileWord(w) && args[i - 1] !== "-e");
    if (c === "sed" && args.some((w) => /^-[a-zA-Z]*i/.test(w) || w.startsWith("--in-place"))) plain.slice(args.includes("-e") ? 0 : 1).forEach(add);
    else if (c === "tee" || c === "rm" || c === "mv" || c === "cp") plain.forEach(add);
    else if (c === "git" && args[0] === "apply") plain.slice(1).forEach(add);
    else if (c === "git" && args[0] === "checkout" && args.includes("--")) args.slice(args.indexOf("--") + 1).forEach(add);
    current = [];
  };
  for (let i = 0; i < words.length; i++) {
    const { w, op } = words[i]!;
    if (!op) current.push(w);
    else if (/^(>>?|&>)$/.test(w)) add(words[++i]?.op ? undefined : words[i]?.w);
    else if (/^\d>>?$/.test(w)) i++;
    else flush();
  }
  flush();
  return [...out];
}
/**
 * The folder a shell command's file paths are taken from: a leading `cd <dir>` joined by `&&` or `;`
 * moves it from the folder the call ran in (`cwd`); anything else leaves it there. A `<dir>` the shell
 * expands (`$VAR`, `$(…)`, backticks, outside single quotes) is not known, so it leaves it there too;
 * on Windows, Git Bash's `/c/…` is drive C. A relative `<dir>` with no `cwd` known leaves it unknown.
 */
export function bashCwd(cwd: string | null | undefined, cmd: string, p: PathApi = nodePath): string | null | undefined {
  const [c, dir, op] = shellTokens(cmd);
  const moves = c?.w === "cd" && dir && !dir.op && !dir.w.startsWith("-") && !expands(dir.raw) && (op?.w === "&&" || op?.w === ";");
  if (!moves) return cwd;
  const named = p.sep === "\\" ? dir.w.replace(/^\/([a-zA-Z])(?=\/|$)\/?/, (_, d: string) => `${d.toUpperCase()}:/`) : dir.w;
  const to = sessionFile(cwd, named, p);
  return p.isAbsolute(to) ? to : cwd;
}

/** Commands that only talk to git or GitHub: their commits are the work of earlier tasks. */
const GIT_ONLY = /^\s*(git|gh)\b/;

interface PromptRow { session: string; at: number; text: string }
interface UsageRow { session: string; at: number; model: string | null; tokens_in: number; tokens_out: number; tokens_cached: number; tokens_write: number; tokens_write_1h: number; work: number; orchestration: number; speed?: string | null; effort?: string | null }
interface RunRow { session: string; started_at: number; kind: string; name: string; trigger: string | null; outcome: string; duration_ms: number | null; cwd: string | null }

/** The latest index in a sorted list of times at or before `t`, or -1. */
export function at(times: readonly number[], t: number): number {
  let lo = 0;
  let hi = times.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid]! <= t) ((found = mid), (lo = mid + 1));
    else hi = mid - 1;
  }
  return found;
}

/** The session whose prompts a row of `session` counts under: an agent's `<session>/agent-<id>` counts for the session that started it. */
export const topSession = (session: string) => session.split("/agent-")[0]!;

/**
 * The task a row of `session` (an agent's `<session>/agent-<id>` counting for the session that
 * started it) at `t` belongs to: its session's latest prompt at or before `t`, as the task id
 * `<session>:<at>`; null before the session's first prompt. `times` holds each session's prompt times, sorted.
 */
export function taskAt(times: ReadonlyMap<string, readonly number[]>, session: string, t: number): string | null {
  const top = topSession(session);
  const ts = times.get(top);
  if (!ts) return null;
  const i = at(ts, t);
  return i < 0 ? null : `${top}:${ts[i]}`;
}

/** A task id's session and prompt time, as taskAt mints it (`<session>:<at>`; a session id may hold a colon). */
export function taskOf(task: string): { session: string; at: number } {
  const i = task.lastIndexOf(":");
  return { session: task.slice(0, i), at: Number(task.slice(i + 1)) };
}

/**
 * Where a task's work item starts (PRAC-7): at the first of the session's prompts (sorted) after its
 * last code change before the task, or with the session when it changed no code before; the
 * practices and History's observed TDD both read it.
 */
export function workStart(prompts: readonly number[], lastCode: number | undefined): number {
  return lastCode === undefined ? -Infinity : (prompts.find((p) => p > lastCode) ?? Infinity);
}

/** The tools whose calls `runEdits` reads edits from: the edit tools and the shell. */
export const EDIT_NAMES: readonly string[] = [...EDIT_TOOLS, "Bash"];

/** The files a tool call changed, as a task's edits: an edit tool's file, or what a shell command writes (bashEdits). */
export const runEdits = (name: string, trigger: string | null): string[] => (!trigger ? [] : EDIT_TOOLS.has(name) ? [trigger] : name === "Bash" ? bashEdits(trigger) : []);

/** The folder a tool call's edits (runEdits) are taken from: a shell's after its leading cd (bashCwd), any other call's own folder. */
export const runCwd = (name: string, trigger: string | null, cwd: string | null | undefined): string | null | undefined => (name === "Bash" && trigger ? bashCwd(cwd, trigger) : cwd);

/** Every task that started in the scope, oldest first. */
export function buildTasks(db: DatabaseSync, scope: Scope, now: number, root: string | null = null): Task[] {
  const from = since(scope.range, now);
  const sessionSql = `${scope.session ? "and (session = ? or session like ?)" : ""}${scope.product ? " and product = ?" : ""}`;
  const sessionArgs = [...(scope.session ? [scope.session, `${scope.session}/agent-%`] : []), ...(scope.product ? [scope.product] : [])];
  const prompts = db
    .prepare(`select session, at, coalesce(${PROMPT_EXCERPT}, '') as text from prompts where at >= ? ${sessionSql} order by session, at`)
    .all(from, ...sessionArgs) as unknown as PromptRow[];
  if (!prompts.length) return [];
  const usage = db
    .prepare(`select session, at, model, tokens_in, tokens_out, tokens_cached, tokens_write, tokens_write_1h, work, orchestration, speed, effort from usage where at >= ? ${sessionSql} ${scope.branch ? "and branch = ?" : ""} order by at`)
    .all(from, ...sessionArgs, ...(scope.branch ? [scope.branch] : [])) as unknown as UsageRow[];
  const runs = db
    .prepare(`select session, started_at, kind, name, trigger, outcome, duration_ms, cwd from runs where started_at >= ? and kind in ('tool', 'skill', 'agent') ${sessionSql}`)
    .all(from, ...sessionArgs) as unknown as RunRow[];
  const bySession = new Map<string, PromptRow[]>();
  for (const p of prompts) (bySession.get(p.session) ?? bySession.set(p.session, []).get(p.session)!).push(p);
  const tasks = new Map<string, Task>();
  const times = new Map<string, number[]>();
  for (const [s, ps] of bySession) {
    times.set(s, ps.map((p) => p.at));
    ps.forEach((p, i) => {
      const id = `${s}:${p.at}`;
      tasks.set(id, {
        id, session: s, at: p.at, endAt: p.at, prompt: p.text, category: "chore",
        corrected: !!ps[i + 1] && isCorrection(ps[i + 1]!.text),
        tokensNew: 0, tokensIn: 0, tokensOut: 0, tokensCached: 0, cost: 0, work: 0, orchestration: 0,
        toolCalls: 0, toolErrors: 0, agents: 0, skills: [], files: [], models: {}, durationMs: 0,
        main: { ...spend(), model: null, effort: null, fast: false }, dirs: 0, tests: 0, subagents: [], switches: 0,
      });
    });
  }
  const taskFor = (session: string, t: number) => {
    const id = taskAt(times, session, t);
    return id === null ? null : tasks.get(id)!;
  };
  const types = new Map((db.prepare("select agent_id, agent_type from agents").all() as { agent_id: string; agent_type: string | null }[]).map((a) => [a.agent_id, a.agent_type ?? "agent"]));
  const subs = new Map<string, SubTask>();
  const mainModels = new Map<string, Record<string, number>>();
  const lastModel = new Map<string, string>();
  for (const u of usage) {
    const task = taskFor(u.session, u.at);
    if (!task) continue;
    const fresh = u.tokens_in + u.tokens_out;
    const cost = costOf(u.model, { tokensIn: u.tokens_in, tokensOut: u.tokens_out, tokensCached: u.tokens_cached, tokensWrite: u.tokens_write, tokensWrite1h: u.tokens_write_1h });
    task.tokensIn += u.tokens_in;
    task.tokensOut += u.tokens_out;
    task.tokensCached += u.tokens_cached;
    task.tokensNew += fresh;
    task.cost += cost;
    const agent = u.session.includes("/agent-");
    const key = `${task.id}|${u.session}`;
    const into: Spend = agent
      ? (subs.get(key) ?? subs.set(key, { ...spend(), session: u.session, type: types.get(u.session.split("/agent-")[1]!) ?? "agent", model: u.model, toolCalls: 0, toolErrors: 0, edits: 0 }).get(key)!)
      : task.main;
    into.tokensIn += u.tokens_in;
    into.tokensOut += u.tokens_out;
    into.tokensCached += u.tokens_cached;
    into.tokensWrite += u.tokens_write;
    into.tokensWrite1h += u.tokens_write_1h;
    into.cost += cost;
    into.context = Math.max(into.context!, u.tokens_in + u.tokens_cached);
    if (!agent) {
      // A switch of model mid-session: the next reply re-reads the context uncached.
      const prev = lastModel.get(u.session);
      if (u.model && u.model !== "<synthetic>") {
        if (prev && prev !== u.model) task.switches++;
        lastModel.set(u.session, u.model);
      }
      const mm = mainModels.get(task.id) ?? mainModels.set(task.id, {}).get(task.id)!;
      mm[u.model ?? "unknown"] = (mm[u.model ?? "unknown"] ?? 0) + fresh + 1;
      if (u.effort) task.main.effort = u.effort;
      if (u.speed === "fast") task.main.fast = true;
    }
    const calls = u.work + u.orchestration;
    if (calls) {
      const w = Math.round((fresh * u.work) / calls);
      task.work += w;
      task.orchestration += fresh - w;
    }
    const model = u.model ?? "unknown";
    task.models[model] = (task.models[model] ?? 0) + fresh;
    task.endAt = Math.max(task.endAt, u.at);
  }
  // Each edited file as its call wrote it (to read it) and as the project sees it (for its category, PROD-9).
  const touched = new Map<string, { edits: Map<string, string>; reads: number; bash: string[] }>();
  for (const r of runs) {
    const task = taskFor(r.session, r.started_at);
    if (!task) continue;
    const t = touched.get(task.id) ?? touched.set(task.id, { edits: new Map(), reads: 0, bash: [] }).get(task.id)!;
    const edited = (f: string, cwd: string | null | undefined) => {
      const file = sessionFile(cwd, f);
      t.edits.set(file, classifyPath(baseOf(root, r.cwd), file));
    };
    task.endAt = Math.max(task.endAt, r.started_at + (r.duration_ms ?? 0));
    if (r.kind === "agent") task.agents++;
    else if (r.kind === "skill") task.skills.includes(r.name) || task.skills.push(r.name);
    else {
      task.toolCalls++;
      if (r.outcome === "error") task.toolErrors++;
      for (const f of runEdits(r.name, r.trigger)) edited(f, runCwd(r.name, r.trigger, r.cwd));
      if (READ_TOOLS.has(r.name)) t.reads++;
      if (r.name === "Bash" && r.trigger) t.bash.push(r.trigger);
      const sub = subs.get(`${task.id}|${r.session}`);
      if (sub) {
        sub.toolCalls++;
        if (r.outcome === "error") sub.toolErrors++;
        if (EDIT_TOOLS.has(r.name)) sub.edits++;
      }
    }
  }
  const out = [...tasks.values()].sort((a, b) => a.at - b.at);
  // git's view: files committed during a task that edited nothing Wit could see (a script or a
  // generator did the work). Tasks that only ran git commit the work of earlier ones, so not those.
  const commits = db.prepare("select c.at, f.path from commits c join commit_files f on f.sha = c.sha where c.at >= ? order by c.at").all(from) as { at: number; path: string }[];
  const commitTimes = commits.map((c) => c.at);
  for (const task of out) {
    const t = touched.get(task.id) ?? { edits: new Map<string, string>(), reads: 0, bash: [] };
    if (!t.edits.size && t.bash.some((c) => !GIT_ONLY.test(c)))
      for (let i = at(commitTimes, task.at - 1) + 1; i < commits.length && commits[i]!.at <= task.endAt; i++) t.edits.set(commits[i]!.path, commits[i]!.path);
    task.files = [...t.edits.keys()].slice(0, 50);
    task.category = categorise(task.prompt, { edits: [...t.edits.values()], reads: t.reads, bash: t.bash });
    task.durationMs = Math.max(0, task.endAt - task.at);
    task.cost = Math.round(task.cost * 1e6) / 1e6;
    const mm = Object.entries(mainModels.get(task.id) ?? {}).sort((a, b) => b[1] - a[1]);
    task.main.model = mm.length ? mm[0]![0] : null;
    task.dirs = new Set(task.files.map((f) => f.replace(/[\\/][^\\/]*$/, ""))).size;
    task.tests = t.bash.filter(isTestCommand).length;
  }
  for (const [key, sub] of subs) tasks.get(key.split("|")[0]!)!.subagents.push(sub);
  return out;
}

export type TaskSort = "tokens" | "cost" | "duration" | "recent";

/** Tokens and cost by category, model and day, plus the task list (sorted) or one task. */
export function tasksReport(db: DatabaseSync, scope: Scope, now: number, opts: { sort?: TaskSort; category?: string | null; limit?: number; root?: string | null } = {}) {
  const all = buildTasks(db, scope, now, opts.root);
  const cats = new Map<string, { category: string; tasks: number; tokensNew: number; tokensCached: number; cost: number; priced: boolean; durationMs: number; corrected: number; toolErrors: number; toolCalls: number }>();
  const pricedTask = (t: Task) => Object.keys(t.models).some((m) => quote(m) !== null);
  const models = new Map<string, { model: string; tokensNew: number; cost: number; priced: boolean; approx: boolean; rightSized?: number }>();
  const days = new Map<string, Record<string, number>>();
  for (const t of all) {
    const c = cats.get(t.category) ?? { category: t.category, tasks: 0, tokensNew: 0, tokensCached: 0, cost: 0, priced: false, durationMs: 0, corrected: 0, toolErrors: 0, toolCalls: 0 };
    c.tasks++;
    c.priced ||= pricedTask(t);
    c.tokensNew += t.tokensNew;
    c.tokensCached += t.tokensCached;
    c.cost += t.cost;
    c.durationMs += t.durationMs;
    c.corrected += t.corrected ? 1 : 0;
    c.toolErrors += t.toolErrors;
    c.toolCalls += t.toolCalls;
    cats.set(t.category, c);
    const d = days.get(dayKey(t.at)) ?? days.set(dayKey(t.at), {}).get(dayKey(t.at))!;
    d[t.category] = (d[t.category] ?? 0) + t.tokensNew;
  }
  // Models from every reply in range, so replies outside any task (resumed sessions) still count.
  const from = since(scope.range, now);
  for (const u of db.prepare(`select model, tokens_in, tokens_out, tokens_cached, tokens_write, tokens_write_1h from usage where at >= ?${scope.product ? " and product = ?" : ""}`).all(from, ...(scope.product ? [scope.product] : [])) as unknown as UsageRow[]) {
    // Priced as its family is approximate (≈); no price at all is unpriced, never $0 (PRICE-2, PRICE-3).
    const q = quote(u.model);
    const m = models.get(u.model ?? "unknown") ?? { model: u.model ?? "unknown", tokensNew: 0, cost: 0, priced: q !== null, approx: !!q?.approx };
    m.tokensNew += u.tokens_in + u.tokens_out;
    m.cost += costOf(u.model, { tokensIn: u.tokens_in, tokensOut: u.tokens_out, tokensCached: u.tokens_cached, tokensWrite: u.tokens_write, tokensWrite1h: u.tokens_write_1h });
    models.set(m.model, m);
  }
  // Cost by git branch: every reply records the branch it ran on, so feature work is costed whole,
  // across prompts, sessions and the agents they started.
  const branches = (db
    .prepare(
      `select coalesce(branch, '') as branch, model, count(*) as replies, sum(tokens_in) as tin, sum(tokens_out) as tout, sum(tokens_cached) as cached,
         sum(tokens_write) as tw, sum(tokens_write_1h) as tw1h, max(at) as last_at
         from usage where at >= ? and at <= ?${scope.product ? " and product = ?" : ""} group by coalesce(branch, ''), model`,
    )
    .all(from, now, ...(scope.product ? [scope.product] : [])) as { branch: string; model: string | null; replies: number; tin: number; tout: number; cached: number; tw: number; tw1h: number; last_at: number }[])
    .reduce((m, r) => {
      const b = m.get(r.branch) ?? { branch: r.branch || null, replies: 0, tokensNew: 0, tokensCached: 0, cost: 0, sessions: 0, lastAt: 0 };
      b.replies += r.replies;
      b.tokensNew += r.tin + r.tout;
      b.tokensCached += r.cached;
      b.cost += costOf(r.model, { tokensIn: r.tin, tokensOut: r.tout, tokensCached: r.cached, tokensWrite: r.tw, tokensWrite1h: r.tw1h });
      b.lastAt = Math.max(b.lastAt, r.last_at);
      return m.set(r.branch, b);
    }, new Map<string, { branch: string | null; replies: number; tokensNew: number; tokensCached: number; cost: number; sessions: number; lastAt: number }>());
  // Sessions per branch, an agent counted with the session that started it.
  for (const r of db
    .prepare(
      `select coalesce(branch, '') as branch, count(distinct case when instr(session, '/agent-') > 0 then substr(session, 1, instr(session, '/agent-') - 1) else session end) as n
         from usage where at >= ? and at <= ?${scope.product ? " and product = ?" : ""} group by coalesce(branch, '')`,
    )
    .all(from, now, ...(scope.product ? [scope.product] : [])) as { branch: string; n: number }[])
    branches.get(r.branch)!.sessions = r.n;
  // Model fit: each task's verdict, and each model's cost with the overpowered work moved down.
  const judged = fitAll(all);
  const fits = new Map(judged.map((j) => [j.task.id, fitView(j.fit)]));
  const saved = new Map<string, number>();
  let avoidableLow = 0;
  for (const f of judged.flatMap((j) => [j.fit, ...j.agents])) if (f.saving) ((avoidableLow += f.savingLow), saved.set(f.model!, (saved.get(f.model!) ?? 0) + f.saving));
  for (const m of models.values()) m.rightSized = m.cost - (saved.get(m.model) ?? 0);
  const sort = opts.sort ?? "tokens";
  const key: Record<TaskSort, (t: Task) => number> = { tokens: (t) => t.tokensNew, cost: (t) => t.cost, duration: (t) => t.durationMs, recent: (t) => t.at };
  const list = all.filter((t) => !opts.category || t.category === opts.category).sort((a, b) => key[sort](b) - key[sort](a));
  const totalNew = all.reduce((s, t) => s + t.tokensNew, 0);
  const totalCached = all.reduce((s, t) => s + t.tokensCached, 0);
  const totalIn = all.reduce((s, t) => s + t.tokensIn, 0);
  const first = all[0]?.at ?? now;
  return {
    totals: {
      tasks: all.length,
      tokensNew: totalNew,
      tokensCached: totalCached,
      cost: all.reduce((s, t) => s + t.cost, 0),
      perTask: all.length ? totalNew / all.length : null,
      costPerTask: all.length ? all.reduce((s, t) => s + t.cost, 0) / all.length : null,
      cacheHit: totalCached + totalIn ? totalCached / (totalCached + totalIn) : null,
      corrected: all.filter((t) => t.corrected).length,
      avoidable: [...saved.values()].reduce((a, b) => a + b, 0),
      avoidableLow,
      // A family-priced model added to the totals, so they are shown with ≈ (PRICE-2).
      approx: [...models.values()].some((m) => m.approx && m.cost > 0),
    },
    byCategory: [...cats.values()].sort((a, b) => b.tokensNew - a.tokensNew),
    byModel: [...models.values()].sort((a, b) => b.tokensNew - a.tokensNew),
    byBranch: [...branches.values()].sort((a, b) => b.cost - a.cost).slice(0, 15),
    days: dayKeys(scope.range === "all" ? first : from, now).map((d) => ({ day: d, ...(days.get(d) ?? {}) })),
    // A task none of whose replies had a price is unpriced, not $0.
    list: list.slice(0, opts.limit ?? 200).map((t) => ({ ...t, priced: pricedTask(t), fit: fits.get(t.id)! })),
    overpowered: judged
      .filter((j) => j.fit.verdict === "over")
      .sort((a, b) => b.fit.saving - a.fit.saving)
      .slice(0, 5)
      .map((j) => ({ at: j.task.at, prompt: j.task.prompt, model: j.fit.modelLabel, demand: j.fit.demand, cost: j.fit.cost, saving: j.fit.saving, savingLow: j.fit.savingLow, why: j.fit.why })),
    count: list.length,
  };
}
