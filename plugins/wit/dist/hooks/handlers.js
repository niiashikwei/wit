/**
 * Wit's hook handlers, one per Claude Code event. Hooks must never break the session: every
 * failure path exits 0 silently. See store.ts for the privacy contract.
 */
import { spawn } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { floorDiv, get, isDict, num, pyDumps, pyInt, pyLen, pyStr, truthy } from "./compat.js";
import {
  commandFamily,
  countLines,
  emit,
  fmtTokens,
  h,
  home,
  limitsOutput,
  loadState,
  loadTuning,
  log,
  recordSaving,
  setSpendProject,
             
  withState,
} from "./store.js";
import { notice } from "./update.js";
import { latestModel, lightAsk, modelHint } from "./modelHint.js";
import { practiceRules, subagentRules } from "./practices.js";
import { snapshot } from "./snapshot.js";

/** The live model hint is opt-in. */
const hintOn = () => (process.env.WIT_MODEL_HINT ?? "").toLowerCase() === "on";

                                 
                                  

const guardMode = (t        ) => {
  const mode = process.env.WIT_GUARD ?? t.read_guard.mode;
  if (typeof mode !== "string") throw new TypeError("guard mode must be a string");
  return mode.toLowerCase();
};

/** The noun for a count, one or many: core/count.ts's rule, written here as a hook imports only its own folder. */
const noun = (n         , one        ) => (num(n) === 1 ? one : `${one}s`);

/** `t.get("tips", [])[:3]`: a list's first three, or a string's first three characters. */
function firstTips(tips         )            {
  if (typeof tips === "string") return [...tips].slice(0, 3);
  if (Array.isArray(tips)) return tips.slice(0, 3);
  throw new TypeError(`'${typeof tips}' object is not subscriptable`);
}

export function session_start(inp       , t        ) {
  const cwd = get(inp, "cwd", process.cwd());
  log({ e: "start", s: h(get(inp, "session_id", "")), p: h(cwd), src: get(inp, "source", "") });
  // The model the session starts on, for the opt-in hint (UserPromptSubmit isn't told it).
  if (hintOn() && typeof inp.model === "string") withState(h(get(inp, "session_id", "")), (s) => void (s.model = inp.model));
  const lines = [
    "Token etiquette (Wit plugin):",
    "- Grep/Glob before Read; read large files with offset/limit.",
    "- Delegate broad codebase searches to the `scout` subagent; delegate routine edits to `implementer`.",
    "- Keep tool output small: quiet/failures-only test flags, pipe long logs through tail.",
    "- Be concise in replies; don't restate file contents you just read.",
  ];
  const md = join(cwd, "CLAUDE.md");
  try {
    const n = countLines(md);
    if (n > num(t.claude_md_max_lines))
      lines.push(`- CLAUDE.md is ${n} lines (loaded every session). Suggest running /token-audit to trim it.`);
  } catch {
    /* no CLAUDE.md */
  }
  for (const tip of firstTips(get(t, "tips", []))) lines.push(`- Learned: ${pyStr(tip)}`);
  const sv = get(t, "savings") || {};
  let msg                = null;
  if (truthy(get(sv, "last_30d")))
    msg =
      `Wit: saved ~${fmtTokens(get(sv, "last_session", 0))} ${noun(get(sv, "last_session", 0), "token")} last session, ` +
      `~${fmtTokens(sv.last_30d)} over the last 30 days (${pyStr(get(sv, "sessions", 0))} ${noun(get(sv, "sessions", 0), "session")}).`;
  // The top open Action, written by the dashboard or `wit actions` (never computed here: no store in hooks).
  let brief                = null;
  try {
    brief = readFileSync(join(home(), "briefs", `${h(cwd)}.txt`), "utf8").trim() || null;
  } catch {
    /* none yet */
  }
  if (brief) msg = msg ? `${msg}\n${brief}` : brief;
  let note                = null;
  let line                = null;
  try {
    [note, line] = notice(); // a newer Wit, and the automatic update when it's on
  } catch {
    /* a broken update check never breaks the session */
  }
  if (line) lines.push(line);
  emit("SessionStart", [msg, note].filter(Boolean).join("\n") || null, { additionalContext: lines.join("\n") });
}

const UNGUARDED = new Set([".ipynb", ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".webp"]);

/** Spends a file's one denial of the session, so it is never denied again (HOOK-3); returns its size in tokens, or undefined with none pending. */
function spendDenial(s       , ph        ) {
  const full = s.denied[ph];
  if (full != null) {
    delete s.denied[ph];
    (s.overridden ??= []).push(ph);
  }
  return full;
}

export function pre_read(inp       , t        ) {
  const ti = get(inp, "tool_input", {}) || {};
  const fp = get(ti, "file_path");
  if (!truthy(fp)) return;
  const sid = h(get(inp, "session_id", ""));
  const ph = h(fp);
  const ext = extname(fp).slice(0, 10).toLowerCase();
  if (truthy(get(ti, "limit")) || truthy(get(ti, "offset"))) {
    log({ e: "read", s: sid, ph, x: ext, partial: true });
    return;
  }
  let size        ;
  try {
    size = statSync(fp).size;
  } catch {
    return;
  }
  const maxLines = pyInt(t.read_guard.max_lines);
  // Fast path: small files can't exceed the threshold (~25 bytes/line floor).
  const lines = size > maxLines * 25 ? countLines(fp) : 0;
  const big = lines > maxLines;
  log({ e: "read", s: sid, ph, x: ext, partial: false, lines, big });
  const mode = guardMode(t);
  if (!big || mode === "off" || UNGUARDED.has(ext)) return;
  const msg =
    `This file has ${lines} lines (guard threshold ${maxLines}). Prefer Grep to locate the ` +
    "relevant section, then Read with offset/limit.";
  if (mode === "nudge") {
    const d = withState(sid, (s) => {
      // Escape hatch: a second full read of the same file is always allowed.
      if (spendDenial(s, ph) != null) return "override";
      if ((s.overridden ?? []).includes(ph)) return null; // spent before: no nudge, so nothing to override
      s.denied[ph] = floorDiv(size, 4);
      return "deny";
    });
    // Null without the state too: a denial that can't be recorded would be repeated, so the read is allowed.
    if (d === null) return;
    log({ e: "guard", s: sid, ph, r: "read", d, lines });
    if (d === "override") return;
    emit("PreToolUse", null, {
      permissionDecision: "deny",
      permissionDecisionReason: `${msg} If you truly need the whole file, request the same Read again and it will be allowed.`,
    });
    return;
  }
  log({ e: "guard", s: sid, ph, r: "read", d: "warn", lines });
  emit("PreToolUse", null, { additionalContext: `${msg} Next time, read only what you need.` });
}

export function pre_bash(inp       , t        ) {
  const cmd = get(get(inp, "tool_input", {}) || {}, "command", "");
  const fam = commandFamily(cmd);
  const noisy = t.bash.noisy_families;
  if (isDict(noisy) && Object.hasOwn(noisy, fam) && !limitsOutput(cmd)) {
    const sid = h(get(inp, "session_id", ""));
    withState(sid, (s) => void (s.bash_warn[fam] = noisy[fam]));
    log({ e: "guard", s: sid, r: "bash", f: fam, d: "warn" });
    emit("PreToolUse", null, {
      additionalContext:
        `\`${fam}\` output has averaged ~${floorDiv(num(noisy[fam]), 1000)}KB here. Prefer quiet or failures-only flags, ` +
        "or pipe through `| tail -n 60` after `set -o pipefail;` (so a failure still fails), unless you need the full output.",
    });
  }
}

export function post_tool(inp       , _t        ) {
  const name = get(inp, "tool_name", "");
  const resp = get(inp, "tool_response");
  const size = typeof resp === "string" ? pyLen(resp) : pyDumps(resp).length;
  const sid = h(get(inp, "session_id", ""));
  const ev                          = { e: "tool", s: sid, t: name, b: size };
  const ti = get(inp, "tool_input", {}) || {};
  const changes                         = [];
  if (name === "Bash") {
    const cmd = get(ti, "command", "");
    const fam = commandFamily(cmd);
    ev.f = fam;
    // Only a run that limits its output followed the hint: the hinted run itself comes here first, as it was written.
    if (limitsOutput(cmd))
      changes.push((s) => {
        const avg = s.bash_warn[fam];
        delete s.bash_warn[fam];
        if (avg != null) recordSaving(sid, s, "bash", floorDiv(num(avg) - size, 4));
      });
  } else if (name === "Read" && truthy(get(ti, "file_path"))) {
    const ph = h(ti.file_path);
    ev.ph = ph;
    changes.push((s) => {
      const full = spendDenial(s, ph);
      if (full != null && (truthy(get(ti, "limit")) || truthy(get(ti, "offset")))) recordSaving(sid, s, "read", num(full) - floorDiv(size, 4));
    });
  } else if ((name === "Agent" || name === "Task") && /(scout|implementer)$/.test(pyStr(get(ti, "subagent_type", "")))) {
    // Not a token saving, but work kept out of the main (pricier) context.
    log({ e: "offload", s: sid, a: String(ti.subagent_type).split(":").at(-1), b: size });
  }
  // The model the reply ran on, when Claude Code sends it: a `/model` switch shows up here first.
  if (hintOn() && typeof inp.model === "string") changes.push((s) => void (s.model = inp.model));
  if (changes.length) withState(sid, (s) => changes.forEach((change) => change(s)));
  log(ev);
}

/**
 * A prompt was sent: only a marker (hashed session, prompt size) goes in the metrics, never the
 * text. The Coach reads and scores the prompt from the transcript at ingest, off the hot path.
 */
export function user_prompt(inp       , _t        ) {
  const sid = h(get(inp, "session_id", ""));
  const prompt = pyStr(get(inp, "prompt", ""));
  // l: a light question (a class from cheap regexes, never the text), for the tuner's routing tip.
  log({ e: "prompt", s: sid, b: pyLen(prompt), l: lightAsk(prompt) ? 1 : 0 });
  // The latest model: the transcript's last reply or `/model` switch, else the last one seen, else the default.
  const hint = hintOn()
    ? modelHint(prompt, latestModel(get(inp, "transcript_path")) ?? (loadState(sid).model                      ) ?? process.env.ANTHROPIC_MODEL)
    : null;
  // The rules of the working practices that are switched on, for sessions in their "with" arm (PRAC-5).
  const rules = practiceRules(pyStr(get(inp, "session_id", "")));
  if (hint || rules) emit("UserPromptSubmit", hint, rules ? { additionalContext: rules } : {});
}

/**
 * A subagent starts: the rules of the practices on for its run's arm go into its context before its
 * first prompt (PRAC-32). Only hashes and a count reach the metrics; the hook can't block.
 */
export function subagent_start(inp       , _t        ) {
  const rules = subagentRules(pyStr(get(inp, "session_id", "")), pyStr(get(inp, "agent_id", "")));
  if (rules) emit("SubagentStart", null, { additionalContext: rules });
}

export function pre_compact(inp       , _t        ) {
  log({ e: "compact", s: h(get(inp, "session_id", "")), trigger: get(inp, "trigger", "") });
}

/** Hands off to the tuner in the background so session exit never waits on it. */
export function session_end(inp       , _t        ) {
  const tuner = join(import.meta.dirname, `tuner${extname(import.meta.filename)}`);
  const args = [tuner, "--session", get(inp, "session_id", ""), "--transcript", get(inp, "transcript_path", ""), "--cwd", get(inp, "cwd", "")];
  if (!args.every((a) => typeof a === "string")) throw new TypeError("expected str");
  const child = spawn(process.execPath, args, { detached: true, stdio: "ignore" });
  child.on("error", () => {});
  child.unref();
}

export const HANDLERS                                                  = {
  session_start,
  pre_read,
  pre_bash,
  post_tool,
  pre_compact,
  user_prompt,
  subagent_start,
  session_end,
  snapshot,
};

/**
 * Whether this project switched this Wit hook off (PRAC-27): its name in the project's
 * .claude/wit.json `disabled_hooks`. The project is CLAUDE_PROJECT_DIR, else the event's cwd.
 */
export function disabledHere(event        , inp       )          {
  const root = process.env.CLAUDE_PROJECT_DIR || (typeof inp.cwd === "string" ? inp.cwd : null);
  if (!root) return false;
  try {
    const list = JSON.parse(readFileSync(join(root, ".claude", "wit.json"), "utf8")).disabled_hooks;
    return Array.isArray(list) && list.includes(event);
  } catch {
    return false;
  }
}

/** Runs one event's handler on the JSON Claude Code sent on stdin. Never throws. */
export function run(event                    ) {
  let inp         ;
  try {
    inp = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    inp = {};
  }
  try {
    const handler = HANDLERS[event ?? ""];
    if (!handler || !Object.hasOwn(HANDLERS, event )) return;
    const input = isDict(inp) ? (inp         ) : {};
    if (disabledHere(event , input)) return;
    setSpendProject(process.env.CLAUDE_PROJECT_DIR || (typeof input.cwd === "string" ? input.cwd : null));
    handler(inp         , loadTuning());
  } catch {
    /* hooks never break the session */
  }
}
