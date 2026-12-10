/**
 * Tasks: what each prompt you gave Claude cost and did. A task runs from one of your prompts to the
 * next in the same session, and includes the agents it started. Each gets a category (feature,
 * bugfix, test, refactor, docs, review, explore, ops, chore) from its prompt and what it touched,
 * its tokens split new / cached, its estimated cost, its time and its tool calls.
 */
                                                
import { costOf } from "../core/pricing.js";
import { PROMPT_EXCERPT } from "../core/store.js";
import { dayKey, dayKeys,             since } from "./metrics.js";
import { fitAll, fitView } from "./modelFit.js";

export const CATEGORIES = ["feature", "bugfix", "test", "refactor", "docs", "review", "explore", "ops", "chore", "status", "approve", "interrupt"]         ;
                                                   

const RULES                       = [
  ["interrupt", /^\[request interrupted/i],
  // Asking where things stand: in a session that runs work on its own, a frequent and costly turn.
  ["status", /\b(status( report| update)?|progress report|where are we|what'?s left|projected times?)\b/i],
  ["review", /\b(review|audit|critique|look over|sanity.check)\b/i],
  ["bugfix", /\b(fix(es|ed|ing)?|bugs?|broken|errors?|fail(s|ing|ed|ure)?|crash(es|ing)?|regression|doesn'?t work|not working|wrong)\b/i],
  ["test", /\b(tests?|testing|coverage|specs?|e2e|tdd)\b/i],
  ["docs", /\b(docs?|readme|documentation|changelog|docstrings?|comments?)\b/i],
  ["refactor", /\b(refactor\w*|clean ?up|rename|simplif\w*|restructur\w*|reorganiz\w*|tidy|dedupe)\b/i],
  ["ops", /\b(deploy\w*|ci|pipelines?|release|docker\w*|k8s|kubernetes|workflows?|publish|merge|commit|push|rebase|pr|pull request|version bump)\b/i],
  ["feature", /\b(add|implement|build|create|support|feature|introduce|make|new|enable|allow)\b/i],
  ["explore", /\b(explain|what|why|how|where|which|investigate|understand|research|find|look into|show me|tell me)\b|\?\s*$/i],
];

const APPROVE = /^(yes|yep|yeah|ok(ay)?|sure|go( ahead)?|approved?|i approve|lgtm|do it|continue|proceed|done|started it)\b/i;

/** A task's category from its prompt, else from what it touched. */
export function categorise(prompt        , touched                                                    )           {
  for (const [c, re] of RULES) if (re.test(prompt)) return c;
  const { edits } = touched;
  if (edits.length) {
    if (edits.every((f) => /(^|\/)(tests?|__tests__|spec)\/|[._-](test|spec)\.|(^|\/)test_/.test(f))) return "test";
    if (edits.every((f) => /\.(md|mdx|rst|txt|adoc)$/i.test(f))) return "docs";
    if (edits.every((f) => /(^|\/)(\.github|\.gitlab-ci|Dockerfile|docker-compose|\.circleci)/.test(f))) return "ops";
    return "feature";
  }
  if (touched.bash.some((c) => /^(git (commit|push|merge|rebase)|gh pr|npm publish|docker)/.test(c))) return "ops";
  // A go-ahead or an answer: the work it set off is categorised above when it edited anything.
  if (APPROVE.test(prompt)) return "approve";
  if (touched.reads) return "explore";
  return "chore";
}

/** A prompt that pushes back on what came before: a correction of the last task. */
export const isCorrection = (prompt        ) =>
  /^\s*(no\b|nope|stop\b|wait\b|undo|revert|that'?s (not|wrong)|wrong\b|don'?t\b|actually\b|not what|instead\b|you (broke|missed|forgot))/i.test(prompt) ||
  /^\[request interrupted/i.test(prompt);

export const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
export const READ_TOOLS = new Set(["Read", "Grep", "Glob", "WebFetch", "WebSearch", "LS"]);

                       
             
                  
             
                
                 
                     
                     
                    
                   
                    
                       
               
               
                        
                    
                     
                 
                   
                  
                                 
                     
                                                                                                                    
                                                                               
                                              
               
                                             
                
                                                                             
                       
                                                                           
                   
 

/** Tokens and their cost, kept apart so they can be priced again on another model. */
                        
                                                                                                                      
                                                                                                                  
                   
 
                                        
                  
                                                                           
               
                       
                    
                     
                
 

const spend = ()        => ({ tokensIn: 0, tokensOut: 0, tokensCached: 0, tokensWrite: 0, tokensWrite1h: 0, cost: 0, context: 0 });

/** A word that names a project file: not a flag, a stream, a variable, a temp or log file, or a cut-off excerpt. */
const fileWord = (w        ) => !!w && !w.startsWith("-") && !/^(\/dev\/|\/tmp\/|\/private\/|\/var\/|\$)/.test(w) && !/[*?{}()$`…]/.test(w) && !/\.log$/.test(w);

/** A command line as words and operators, quotes kept together and removed. */
export function shellWords(cmd        )                               {
  const out                               = [];
  for (const m of cmd.matchAll(/(\d?>>?|&>|&&|\|\||[|;\n])|((?:'[^']*'|"(?:[^"\\]|\\.)*"|[^\s|;&<>'"]+)+)|&|</g)) {
    if (m[1]) out.push({ w: m[1].trim() || ";", op: true });
    else if (m[2] != null) out.push({ w: m[2].replace(/'([^']*)'|"((?:[^"\\]|\\.)*)"/g, "$1$2"), op: false });
  }
  return out;
}

/**
 * Files a shell command changes: `sed -i`, `>` and `>>` (not `2>`), `tee`, `mv`, `cp`, `rm`,
 * `git apply` (the patch itself: its files are inside it) and `git checkout -- <files>`. Globs,
 * variables and /dev/ targets are not files.
 */
export function bashEdits(cmd        )           {
  const out = new Set        ();
  const add = (f                    ) => f && fileWord(f) && out.add(f);
  const words = shellWords(cmd);
  let current           = [];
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
    const { w, op } = words[i] ;
    if (!op) current.push(w);
    else if (/^(>>?|&>)$/.test(w)) add(words[++i]?.op ? undefined : words[i]?.w);
    else if (/^\d>>?$/.test(w)) i++;
    else flush();
  }
  flush();
  return [...out];
}
/** Commands that only talk to git or GitHub: their commits are the work of earlier tasks. */
const GIT_ONLY = /^\s*(git|gh)\b/;
export const TEST_RUN = /\b(npm (run )?test|npm run test:\w+|pnpm test|yarn test|pytest|go test|cargo test|jest|vitest|node --test|mvn test|gradle test)\b/;

                                                                 
                                                                                                                                                                                                                                                                         
                                                                                                                                                         

/** The latest index in a sorted list of times at or before `t`. */
function at(times          , t        )         {
  let lo = 0;
  let hi = times.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid]  <= t) ((found = mid), (lo = mid + 1));
    else hi = mid - 1;
  }
  return found;
}

/** Every task that started in the scope, oldest first. */
export function buildTasks(db              , scope       , now        )         {
  const from = since(scope.range, now);
  const sessionSql = `${scope.session ? "and (session = ? or session like ?)" : ""}${scope.product ? " and product = ?" : ""}`;
  const sessionArgs = [...(scope.session ? [scope.session, `${scope.session}/agent-%`] : []), ...(scope.product ? [scope.product] : [])];
  const prompts = db
    .prepare(`select session, at, coalesce(${PROMPT_EXCERPT}, '') as text from prompts where at >= ? ${sessionSql} order by session, at`)
    .all(from, ...sessionArgs)                          ;
  if (!prompts.length) return [];
  const usage = db
    .prepare(`select session, at, model, tokens_in, tokens_out, tokens_cached, tokens_write, tokens_write_1h, work, orchestration, speed, effort from usage where at >= ? ${sessionSql} ${scope.branch ? "and branch = ?" : ""} order by at`)
    .all(from, ...sessionArgs, ...(scope.branch ? [scope.branch] : []))                         ;
  const runs = db
    .prepare(`select session, started_at, kind, name, trigger, outcome, duration_ms from runs where started_at >= ? and kind in ('tool', 'skill', 'agent') ${sessionSql}`)
    .all(from, ...sessionArgs)                       ;
  const bySession = new Map                     ();
  for (const p of prompts) (bySession.get(p.session) ?? bySession.set(p.session, []).get(p.session) ).push(p);
  const tasks = new Map              ();
  const times = new Map                  ();
  for (const [s, ps] of bySession) {
    times.set(s, ps.map((p) => p.at));
    ps.forEach((p, i) => {
      const id = `${s}:${p.at}`;
      tasks.set(id, {
        id, session: s, at: p.at, endAt: p.at, prompt: p.text, category: "chore",
        corrected: !!ps[i + 1] && isCorrection(ps[i + 1] .text),
        tokensNew: 0, tokensIn: 0, tokensOut: 0, tokensCached: 0, cost: 0, work: 0, orchestration: 0,
        toolCalls: 0, toolErrors: 0, agents: 0, skills: [], files: [], models: {}, durationMs: 0,
        main: { ...spend(), model: null, effort: null, fast: false }, dirs: 0, tests: 0, subagents: [], switches: 0,
      });
    });
  }
  const taskFor = (session        , t        ) => {
    const top = session.split("/agent-")[0] ;
    const ts = times.get(top);
    if (!ts) return null;
    const i = at(ts, t);
    return i < 0 ? null : tasks.get(`${top}:${ts[i]}`) ;
  };
  const types = new Map((db.prepare("select agent_id, agent_type from agents").all()                                                     ).map((a) => [a.agent_id, a.agent_type ?? "agent"]));
  const subs = new Map                 ();
  const mainModels = new Map                                ();
  const lastModel = new Map                ();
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
    const into        = agent
      ? (subs.get(key) ?? subs.set(key, { ...spend(), session: u.session, type: types.get(u.session.split("/agent-")[1] ) ?? "agent", model: u.model, toolCalls: 0, toolErrors: 0, edits: 0 }).get(key) )
      : task.main;
    into.tokensIn += u.tokens_in;
    into.tokensOut += u.tokens_out;
    into.tokensCached += u.tokens_cached;
    into.tokensWrite += u.tokens_write;
    into.tokensWrite1h += u.tokens_write_1h;
    into.cost += cost;
    into.context = Math.max(into.context , u.tokens_in + u.tokens_cached);
    if (!agent) {
      // A switch of model mid-session: the next reply re-reads the context uncached.
      const prev = lastModel.get(u.session);
      if (u.model && u.model !== "<synthetic>") {
        if (prev && prev !== u.model) task.switches++;
        lastModel.set(u.session, u.model);
      }
      const mm = mainModels.get(task.id) ?? mainModels.set(task.id, {}).get(task.id) ;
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
  const touched = new Map                                                               ();
  for (const r of runs) {
    const task = taskFor(r.session, r.started_at);
    if (!task) continue;
    const t = touched.get(task.id) ?? touched.set(task.id, { edits: new Set(), reads: 0, bash: [] }).get(task.id) ;
    task.endAt = Math.max(task.endAt, r.started_at + (r.duration_ms ?? 0));
    if (r.kind === "agent") task.agents++;
    else if (r.kind === "skill") task.skills.includes(r.name) || task.skills.push(r.name);
    else {
      task.toolCalls++;
      if (r.outcome === "error") task.toolErrors++;
      if (EDIT_TOOLS.has(r.name) && r.trigger) t.edits.add(r.trigger);
      if (READ_TOOLS.has(r.name)) t.reads++;
      if (r.name === "Bash" && r.trigger) {
        t.bash.push(r.trigger);
        for (const f of bashEdits(r.trigger)) t.edits.add(f);
      }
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
  const commits = db.prepare("select c.at, f.path from commits c join commit_files f on f.sha = c.sha where c.at >= ? order by c.at").all(from)                                  ;
  for (const task of out) {
    const t = touched.get(task.id) ?? { edits: new Set        (), reads: 0, bash: [] };
    if (!t.edits.size && t.bash.some((c) => !GIT_ONLY.test(c)))
      for (const c of commits) if (c.at >= task.at && c.at <= task.endAt) t.edits.add(c.path);
    task.files = [...t.edits].slice(0, 50);
    task.category = categorise(task.prompt, { edits: [...t.edits], reads: t.reads, bash: t.bash });
    task.durationMs = Math.max(0, task.endAt - task.at);
    task.cost = Math.round(task.cost * 1e6) / 1e6;
    const mm = Object.entries(mainModels.get(task.id) ?? {}).sort((a, b) => b[1] - a[1]);
    task.main.model = mm.length ? mm[0] [0] : null;
    task.dirs = new Set(task.files.map((f) => f.replace(/\/[^/]*$/, ""))).size;
    task.tests = t.bash.filter((c) => TEST_RUN.test(c)).length;
  }
  for (const [key, sub] of subs) tasks.get(key.split("|")[0] ) .subagents.push(sub);
  return out;
}

                                                                 

/** Tokens and cost by category, model and day, plus the task list (sorted) or one task. */
export function tasksReport(db              , scope       , now        , opts                                                                = {}) {
  const all = buildTasks(db, scope, now);
  const cats = new Map                                                                                                                                                                                  ();
  const models = new Map                                                                                 ();
  const days = new Map                                ();
  for (const t of all) {
    const c = cats.get(t.category) ?? { category: t.category, tasks: 0, tokensNew: 0, tokensCached: 0, cost: 0, durationMs: 0, corrected: 0, toolErrors: 0, toolCalls: 0 };
    c.tasks++;
    c.tokensNew += t.tokensNew;
    c.tokensCached += t.tokensCached;
    c.cost += t.cost;
    c.durationMs += t.durationMs;
    c.corrected += t.corrected ? 1 : 0;
    c.toolErrors += t.toolErrors;
    c.toolCalls += t.toolCalls;
    cats.set(t.category, c);
    const d = days.get(dayKey(t.at)) ?? days.set(dayKey(t.at), {}).get(dayKey(t.at)) ;
    d[t.category] = (d[t.category] ?? 0) + t.tokensNew;
  }
  // Models from every reply in range, so replies outside any task (resumed sessions) still count.
  const from = since(scope.range, now);
  for (const u of db.prepare(`select model, tokens_in, tokens_out, tokens_cached, tokens_write, tokens_write_1h from usage where at >= ?${scope.product ? " and product = ?" : ""}`).all(from, ...(scope.product ? [scope.product] : []))                         ) {
    const m = models.get(u.model ?? "unknown") ?? { model: u.model ?? "unknown", tokensNew: 0, cost: 0 };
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
    .all(from, now, ...(scope.product ? [scope.product] : []))                                                                                                                                                     )
    .reduce((m, r) => {
      const b = m.get(r.branch) ?? { branch: r.branch || null, replies: 0, tokensNew: 0, tokensCached: 0, cost: 0, sessions: 0, lastAt: 0 };
      b.replies += r.replies;
      b.tokensNew += r.tin + r.tout;
      b.tokensCached += r.cached;
      b.cost += costOf(r.model, { tokensIn: r.tin, tokensOut: r.tout, tokensCached: r.cached, tokensWrite: r.tw, tokensWrite1h: r.tw1h });
      b.lastAt = Math.max(b.lastAt, r.last_at);
      return m.set(r.branch, b);
    }, new Map                                                                                                                                             ());
  // Sessions per branch, an agent counted with the session that started it.
  for (const r of db
    .prepare(
      `select coalesce(branch, '') as branch, count(distinct case when instr(session, '/agent-') > 0 then substr(session, 1, instr(session, '/agent-') - 1) else session end) as n
         from usage where at >= ? and at <= ?${scope.product ? " and product = ?" : ""} group by coalesce(branch, '')`,
    )
    .all(from, now, ...(scope.product ? [scope.product] : []))                                   )
    branches.get(r.branch) .sessions = r.n;
  // Model fit: each task's verdict, and each model's cost with the overpowered work moved down.
  const judged = fitAll(all);
  const fits = new Map(judged.map((j) => [j.task.id, fitView(j.fit)]));
  const saved = new Map                ();
  let avoidableLow = 0;
  for (const f of judged.flatMap((j) => [j.fit, ...j.agents])) if (f.saving) ((avoidableLow += f.savingLow), saved.set(f.model , (saved.get(f.model ) ?? 0) + f.saving));
  for (const m of models.values()) m.rightSized = m.cost - (saved.get(m.model) ?? 0);
  const sort = opts.sort ?? "tokens";
  const key                                        = { tokens: (t) => t.tokensNew, cost: (t) => t.cost, duration: (t) => t.durationMs, recent: (t) => t.at };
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
    },
    byCategory: [...cats.values()].sort((a, b) => b.tokensNew - a.tokensNew),
    byModel: [...models.values()].sort((a, b) => b.tokensNew - a.tokensNew),
    byBranch: [...branches.values()].sort((a, b) => b.cost - a.cost).slice(0, 15),
    days: dayKeys(scope.range === "all" ? first : from, now).map((d) => ({ day: d, ...(days.get(d) ?? {}) })),
    list: list.slice(0, opts.limit ?? 200).map((t) => ({ ...t, fit: fits.get(t.id)  })),
    overpowered: judged
      .filter((j) => j.fit.verdict === "over")
      .sort((a, b) => b.fit.saving - a.fit.saving)
      .slice(0, 5)
      .map((j) => ({ at: j.task.at, prompt: j.task.prompt, model: j.fit.modelLabel, demand: j.fit.demand, cost: j.fit.cost, saving: j.fit.saving, savingLow: j.fit.savingLow, why: j.fit.why })),
    count: list.length,
  };
}
