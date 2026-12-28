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
  loadState,
  loadTuning,
  log,
  recordSaving,
  saveState,
  setSpendProject,
             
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
  if (hintOn() && typeof inp.model === "string") {
    const sid = h(get(inp, "session_id", ""));
    const s = loadState(sid);
    s.model = inp.model;
    saveState(sid, s);
  }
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
      `Wit: saved ~${fmtTokens(get(sv, "last_session", 0))} tokens last session, ` +
      `~${fmtTokens(sv.last_30d)} over the last 30 days (${pyStr(get(sv, "sessions", 0))} sessions).`;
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
    const s = loadState(sid);
    if (Object.hasOwn(s.denied, ph) || (s.overridden ?? []).includes(ph)) {
      // Escape hatch: a second full read of the same file is always allowed.
      delete s.denied[ph];
      (s.overridden ??= []).push(ph);
      saveState(sid, s);
      log({ e: "guard", s: sid, ph, r: "read", d: "override", lines });
      return;
    }
    s.denied[ph] = floorDiv(size, 4);
    saveState(sid, s);
    log({ e: "guard", s: sid, ph, r: "read", d: "deny", lines });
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
  if (isDict(noisy) && Object.hasOwn(noisy, fam) && !cmd.includes("| tail") && !cmd.includes("| head") && !cmd.includes(" -q")) {
    const sid = h(get(inp, "session_id", ""));
    const s = loadState(sid);
    s.bash_warn[fam] = noisy[fam];
    saveState(sid, s);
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
  let s               = null;
  if (name === "Bash") {
    const fam = commandFamily(get(ti, "command", ""));
    ev.f = fam;
    s = loadState(sid);
    const avg = s.bash_warn[fam];
    delete s.bash_warn[fam];
    // First run of a hinted family: compare to its usual size.
    if (avg != null) recordSaving(sid, s, "bash", floorDiv(num(avg) - size, 4));
  } else if (name === "Read" && truthy(get(ti, "file_path"))) {
    const ph = h(ti.file_path);
    ev.ph = ph;
    s = loadState(sid);
    const full = s.denied[ph];
    delete s.denied[ph];
    if (full != null && (truthy(get(ti, "limit")) || truthy(get(ti, "offset"))))
      recordSaving(sid, s, "read", num(full) - floorDiv(size, 4));
  } else if ((name === "Agent" || name === "Task") && /(scout|implementer)$/.test(pyStr(get(ti, "subagent_type", "")))) {
    // Not a token saving, but work kept out of the main (pricier) context.
    log({ e: "offload", s: sid, a: String(ti.subagent_type).split(":").at(-1), b: size });
  }
  // The model the reply ran on, when Claude Code sends it: a `/model` switch shows up here first.
  if (hintOn() && typeof inp.model === "string") ((s ??= loadState(sid)), (s.model = inp.model));
  if (s !== null) saveState(sid, s);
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
