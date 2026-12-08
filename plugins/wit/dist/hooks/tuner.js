/**
 * Self-tuning loop. Runs in the background at SessionEnd (or by hand:
 * `node dist/hooks/tuner.js [--session s] [--transcript t] [--cwd c] [--dry-run]`).
 *
 * 1. Summarizes the finished session's token usage from its transcript (numbers only).
 * 2. Re-tunes guard thresholds/modes from observed outcomes:
 *    - read guard: too many overrides -> loosen (or fall back to warn); rarely overridden ->
 *      tighten; frequent large full reads in warn mode -> promote to nudge.
 *    - bash: learns which command families produce large outputs.
 * 3. Regenerates the "learned tips" injected at SessionStart.
 * Every change is appended to tuning.json["history"] with its reason.
 */
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { floorDiv, get, lines, num, pyFixed, pyIndent, pyPct, pyRepr, pyText, truthy } from "./compat.js";
import { h, loadTuning, log, metricsFile, saveTuning, stateDir } from "./store.js";

const WINDOW_DAYS = 14;
const MAX_METRIC_LINES = 20000;
                              

/** A hashable key for a JSON value, as Python's set would compare it. */
function key(v         )         {
  if (v !== null && typeof v === "object") throw new TypeError("unhashable type");
  if (v === undefined || v === null) return "None";
  return typeof v === "string" ? `s:${v}` : `n:${Number(v)}`;
}

const add = (m                     , k        , n        ) => m.set(k, (m.get(k) ?? 0) + n);

export function summarizeTranscript(path        , sessionId        , cwd        ) {
  if (!path || !existsSync(path)) return;
  const seen = new Set        ();
  const tot = new Map                ();
  const models = new Map                ();
  const n = (u         , k        ) => num(get(u, k, 0) || 0);
  for (const line of lines(pyText(readFileSync(path)))) {
    let rec         ;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    const msg = get(rec, "message") || {};
    const usage = get(msg, "usage");
    if (get(rec, "type") !== "assistant" || !truthy(usage)) continue;
    const mid = key(get(msg, "id") || get(rec, "uuid"));
    if (seen.has(mid)) continue;
    seen.add(mid);
    add(tot, "in", n(usage, "input_tokens"));
    add(tot, "out", n(usage, "output_tokens"));
    add(tot, "cr", n(usage, "cache_read_input_tokens"));
    add(tot, "cc", n(usage, "cache_creation_input_tokens"));
    add(models, String(get(msg, "model", "?")), n(usage, "output_tokens"));
  }
  if (!seen.size) return;
  log({ e: "session", s: h(sessionId), p: h(cwd), turns: seen.size, ...Object.fromEntries(tot), models: Object.fromEntries(models) });
}

/** The last 14 days of events, trimming metrics.jsonl to its newest 20,000 lines first. */
export function loadEvents()       {
  let all          ;
  try {
    all = lines(pyText(readFileSync(metricsFile())));
  } catch (e) {
    if ((e                         ).syscall) return [];
    throw e;
  }
  if (all.length > MAX_METRIC_LINES) {
    all = all.slice(-MAX_METRIC_LINES);
    writeFileSync(metricsFile(), all.join(""));
  }
  const cutoff = Date.now() / 1000 - WINDOW_DAYS * 86400;
  const out       = [];
  for (const line of all) {
    let ev         ;
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }
    if (num(get(ev, "ts", 0)) >= cutoff) out.push(ev      );
  }
  return out;
}

                         
             
                 
                 
 

export function retune(t                     , events      )           {
  const changes           = [];
  const rg = t.read_guard;
  const change = (path        , old         , next         , reason        ) =>
    changes.push({ ts: Math.floor(Date.now() / 1000), change: `${path}: ${old} -> ${next}`, reason });

  // --- read guard
  const guards = events.filter((e) => get(e, "e") === "guard" && get(e, "r") === "read");
  const denies = guards.filter((e) => get(e, "d") === "deny").length;
  const overrides = guards.filter((e) => get(e, "d") === "override").length;
  if (rg.mode === "nudge" && denies >= 8) {
    const rate = overrides / denies;
    if (rate > 0.6) {
      change("read_guard.mode", "nudge", "warn", `${pyPct(rate)} of nudges were overridden`);
      rg.mode = "warn";
    } else if (rate > 0.4) {
      const next = Math.min(4000, Math.trunc(rg.max_lines * 1.25));
      change("read_guard.max_lines", rg.max_lines, next, `override rate ${pyPct(rate)} > 40%`);
      rg.max_lines = next;
    } else if (rate < 0.1) {
      const next = Math.max(400, Math.trunc(rg.max_lines * 0.9));
      if (next !== rg.max_lines) {
        change("read_guard.max_lines", rg.max_lines, next, `override rate ${pyPct(rate)} < 10%`);
        rg.max_lines = next;
      }
    }
  } else if (rg.mode === "warn") {
    const sessions = new Set(
      events.filter((e) => get(e, "e") === "session").map((e) => {
        if (!Object.hasOwn(e, "s")) throw new Error("KeyError: 's'");
        return key(e.s);
      }),
    );
    const bigFull = events.filter((e) => get(e, "e") === "read" && truthy(get(e, "big"))).length;
    if (sessions.size >= 5 && bigFull / sessions.size >= 2) {
      change("read_guard.mode", "warn", "nudge", `${pyFixed(bigFull / sessions.size, 1)} large full-file reads per session despite warnings`);
      rg.mode = "nudge";
    }
  }

  // --- bash noisy families
  const byFam = new Map                  ();
  for (const e of events)
    if (get(e, "e") === "tool" && get(e, "t") === "Bash" && get(e, "f", "other") !== "other") {
      const list = byFam.get(e.f) ?? [];
      list.push(num(get(e, "b", 0)));
      byFam.set(e.f, list);
    }
  const noisy                         = {};
  for (const [fam, sizes] of byFam)
    if (sizes.length >= 3) {
      const avg = floorDiv(sizes.reduce((a, b) => a + b, 0), sizes.length);
      if (avg > t.bash.noisy_bytes) noisy[fam] = avg;
    }
  const before = Object.keys(t.bash.noisy_families).sort();
  const after = Object.keys(noisy).sort();
  if (JSON.stringify(before) !== JSON.stringify(after))
    change("bash.noisy_families", pyRepr(before), pyRepr(after), "observed output sizes");
  t.bash.noisy_families = noisy;

  // --- learned tips and savings summary
  t.tips = buildTips(events);
  t.savings = summarizeSavings(get(t, "savings") || {});
  return changes;
}

/** 30-day totals plus the most recent finished session (by last saving event). */
export function summarizeSavings(prev         ) {
  let all          ;
  try {
    all = lines(pyText(readFileSync(metricsFile())));
  } catch (e) {
    if ((e                         ).syscall) return prev;
    throw e;
  }
  const cutoff = Date.now() / 1000 - 30 * 86400;
  const perSession = new Map                ();
  for (const line of all) {
    let ev         ;
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }
    if (get(ev, "e") === "saved" && num(get(ev, "ts", 0)) >= cutoff) {
      const s = key((ev      ).s);
      perSession.set(s, (perSession.get(s) ?? 0) + num(get(ev, "tok", 0)));
    }
  }
  const sessions = new Set(all.filter((l) => l.includes('"e":"session"')).map((l) => key(get(JSON.parse(l), "s"))));
  const order = [...perSession.keys()];
  return {
    last_session: order.length ? perSession.get(order.at(-1) )  : 0,
    last_30d: [...perSession.values()].reduce((a, b) => a + b, 0),
    sessions: Math.max(sessions.size, perSession.size),
  };
}

export function buildTips(events      )           {
  const tips           = [];
  const toolBytes = new Map                ();
  const toolCalls = new Map                ();
  for (const e of events)
    if (get(e, "e") === "tool") {
      const name = String(get(e, "t", "?"));
      add(toolBytes, name, num(get(e, "b", 0)));
      add(toolCalls, name, 1);
    }
  const total = [...toolBytes.values()].reduce((a, b) => a + b, 0);
  if (total) {
    let [top, b] = [...toolBytes][0] ;
    for (const [k, v] of toolBytes) if (v > b) [top, b] = [k, v];
    if (b / total > 0.4) tips.push(`\`${top}\` produces ${pyPct(b / total)} of tool-output bytes; narrow its inputs/outputs first.`);
  }
  for (const [name, b] of toolBytes) {
    const calls = toolCalls.get(name) ;
    if (name.startsWith("mcp__") && calls >= 3 && b / calls > 10000) {
      tips.push(`\`${name}\` averages ${floorDiv(floorDiv(b, calls), 1000)}KB per call; request fewer fields or paginate.`);
      break;
    }
  }
  const sessions = events.filter((e) => get(e, "e") === "session");
  if (sessions.length >= 3) {
    const cr = sessions.reduce((a, e) => a + num(get(e, "cr", 0)), 0);
    const prompt = cr + sessions.reduce((a, e) => a + num(get(e, "in", 0)) + num(get(e, "cc", 0)), 0);
    if (prompt && cr / prompt < 0.5)
      tips.push(
        `Cache hit rate is ${pyPct(cr / prompt)}; avoid editing CLAUDE.md/MCP config mid-session and prefer one long focused session over many restarts.`,
      );
    const outByModel = new Map                ();
    for (const e of sessions) for (const [m, n] of Object.entries(get(e, "models") || {})) add(outByModel, m, num(n));
    const outTotal = [...outByModel.values()].reduce((a, b) => a + b, 0);
    const opus = [...outByModel].filter(([m]) => m.includes("opus")).reduce((a, [, n]) => a + n, 0);
    // Opus earns its price on hard work: tip only when the prompts here are mostly light questions.
    const prompts = events.filter((e) => get(e, "e") === "prompt");
    const light = prompts.filter((e) => num(get(e, "l", 0)) === 1).length;
    if (outTotal && opus / outTotal > 0.85 && prompts.length >= 5 && light / prompts.length >= 0.4)
      tips.push(`${pyPct(light / prompts.length)} of prompts here are light questions, yet nearly all output is on Opus; Haiku handles those (/model haiku, or the \`scout\` agent).`);
  }
  const compacts = events.filter((e) => get(e, "e") === "compact").length;
  if (sessions.length && compacts / sessions.length > 0.5)
    tips.push("Sessions often hit compaction; /clear between unrelated tasks and push exploration into subagents.");
  return tips.slice(0, 4);
}

/** Removes per-session state older than two days. */
export function cleanupState() {
  const cutoff = Date.now() - 2 * 86400 * 1000;
  try {
    for (const name of readdirSync(stateDir())) {
      const p = join(stateDir(), name);
      if (statSync(p).mtimeMs < cutoff) rmSync(p);
    }
  } catch {
    /* nothing to clean */
  }
}

export function parse(argv          ) {
  const a = { session: "", transcript: "", cwd: "", dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i] .split(/=(.*)/s)                                ;
    if (flag === "--dry-run") a.dryRun = true;
    else if (flag === "--session" || flag === "--transcript" || flag === "--cwd") a[flag.slice(2)         ] = inline ?? argv[++i] ?? "";
  }
  return a;
}

/** One tuning pass; returns what to print (or null). */
export function main(argv          , tty = !!process.stdout.isTTY)                {
  const a = parse(argv);
  try {
    summarizeTranscript(a.transcript, a.session, a.cwd);
  } catch {
    /* an unreadable transcript never stops the tuning */
  }
  const t = loadTuning();
  const changes = retune(t, loadEvents());
  if (a.dryRun || truthy(get(t, "pinned"))) {
    if (!a.dryRun) {
      // Pinned freezes tuning, but savings reporting stays current.
      const frozen = loadTuning();
      frozen.savings = t.savings;
      saveTuning(frozen);
    }
    return pyIndent({ proposed: changes, tips: t.tips, savings: t.savings });
  }
  const history = get(t, "history", []);
  if (!Array.isArray(history)) throw new TypeError("history must be a list");
  t.history = [...history, ...changes].slice(-50);
  t.last_tuned = Math.floor(Date.now() / 1000);
  saveTuning(t);
  cleanupState();
  return tty ? pyIndent({ applied: changes, tips: t.tips }) : null;
}

/* node:coverage ignore next 4 */
if (import.meta.main) {
  const out = main(process.argv.slice(2));
  if (out !== null) console.log(out);
}
