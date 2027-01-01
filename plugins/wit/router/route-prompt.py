#!/usr/bin/env python3
"""Wit's model router (opt-in): a UserPromptSubmit hook that routes each prompt to the cheapest model that can do it right.

Off by default. It does nothing until you turn it on (`wit router on`, or the switch in the dashboard's
Cost view), which creates <wit home>/router/enabled. While on, it may send the prompt to Haiku (the
Anthropic API when ANTHROPIC_API_KEY is set, else your own `claude -p`) to classify it. That is the one
place Wit sends a prompt anywhere, and why this is a separate, opt-in script (PRIV-5).

Order:
  1. Free deterministic pass: recursion guard, !overrides, app/system templates, short follow-ups.
  2. Haiku classifier (sees the prompt, the end of the last assistant reply, the session's real main
     model, and precedents learned from past routing). It injects a route only when it is confident,
     the route is not "main", and the route is not the model the session already runs on.
  3. If Haiku is unavailable or times out: the regex rules in rules.json (shared with Wit's replay),
     with the same "don't send it to the model it is already on" filter.

Every decision is appended to <wit home>/router/route.jsonl. Tuning (learned precedents and the
confidence threshold) is read from <wit home>/router/tuning.json, written by `wit router tune`.
Env knobs: ROUTER_DISABLE_LLM=1 (rules only), ROUTER_MIN_CONF (overrides tuning), ROUTER_TIMEOUT
(seconds, default 10), ROUTER_FAKE_LLM='<json>' (testing), WIT_HOME, WIT_METRICS=off (route, log nothing).
"""
import json, os, re, subprocess, sys, time, urllib.request
from datetime import datetime

HOME = os.path.expanduser("~")
# Wit's home as Wit itself reads it (PRIV-4): WIT_HOME, a leading ~ the home folder and empty the same as unset.
WIT_HOME = os.environ.get("WIT_HOME") or "~/.claude/wit"
WIT_HOME = HOME + WIT_HOME[1:] if WIT_HOME == "~" or WIT_HOME.startswith("~/") else WIT_HOME
DIR = f"{WIT_HOME}/router"
LOG_JSONL = f"{DIR}/route.jsonl"
ENABLED = f"{DIR}/enabled"          # presence switches the router on; absent means it does nothing
RECORDING = os.environ.get("WIT_METRICS", "on").lower() != "off"   # PRIV-2, as src/hooks/store.ts reads it
TUNING = os.environ.get("ROUTER_TUNING", f"{DIR}/tuning.json")
RULES_FILE = os.environ.get("ROUTER_RULES", os.path.join(os.path.dirname(os.path.abspath(__file__)), "rules.json"))
TIMEOUT = float(os.environ.get("ROUTER_TIMEOUT", "10"))
HAIKU_ID = "claude-haiku-5-5"
TIERS = ("haiku", "sonnet", "opus", "fable")

try:
    with open(RULES_FILE, encoding="utf-8") as rules_file:
        R = json.load(rules_file)
    ESC = R["escalation"]
    ROUTES = R["routes"]
    OVERRIDES = {k: tuple(v) for k, v in R["overrides"].items()}
    FOLLOWUP = re.compile(R["followup"])
    TEMPLATE = re.compile(R["template"])
    RULE_LIST = R["rules"]
except (OSError, ValueError, KeyError, TypeError, AttributeError):  # missing or broken: main() then does nothing (ROUTE-12)
    R = None

SYSTEM = """You route coding-assistant requests to the cheapest model that will still do them right the first time.
The main session runs {main}. Routes:
- main: stay in the main session. Conversation, explanations, questions, follow-ups that depend on the
  conversation so far, and small or medium tasks. Delegating has overhead (brief + fresh context), so
  this is the default whenever delegation would not clearly help.
- haiku: read-only search or lookup across a codebase or logs where only the conclusion matters
  ("where is X handled", "find all usages of Y", "summarize these logs").
- sonnet: a well-specified routine edit with clear targets (rename, add a test, bump a version,
  wire up a field) that is big enough to be worth handing off.
- opus: genuinely hard or high-stakes work: architecture or design decisions with real trade-offs,
  debugging with an unknown root cause (flaky, intermittent, races, leaks), large cross-module
  refactors, and risky or irreversible actions (production, migrations, security, auth, payments,
  data deletion). Mentioning one of these topics is not enough; the task itself must be hard.
Under-routing a hard task costs a redo; over-routing an easy one costs money. When unsure, say main.
Reply with JSON only: {{"route":"main|haiku|sonnet|opus","confidence":0.0-1.0,"reason":"<=12 words"}}"""


def family(model):
    for f in TIERS:
        if model and f in model:
            return f
    return None


def load_tuning():
    """-> (min_conf, examples). ROUTER_MIN_CONF beats the tuner; a missing or broken file means defaults."""
    try:
        t = json.load(open(TUNING))
    except (OSError, ValueError):
        t = {}
    conf = os.environ.get("ROUTER_MIN_CONF")
    return float(conf if conf else t.get("min_conf", 0.7)), list(t.get("examples") or [])[-20:]


def system_prompt(main_family, examples):
    s = SYSTEM.format(main=(main_family or "sonnet").capitalize())
    if examples:
        s += "\n\nPrecedents learned from past routing (follow them for similar requests):\n" + "\n".join(
            f'- "{e["prompt"][:140]}" -> {e["route"]}' for e in examples)
    return s


# The masks of redact() (src/collect/parse.ts), in its order: change both together. One table of secret shapes
# (test/fixtures/secrets.json) runs through both and must give the same text (ROUTE-9). JavaScript's classes are
# spelled out: \w and \b are ASCII there, and its \s is this set. \s stands only inside [] below, so the set
# can take its place.
SPACE = r"\t-\r \xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def js(pattern, flags=0):
    return re.compile(pattern.replace(r"\s", SPACE), flags | re.A)


NAME = r"(?:key|token|secret|password|passwd|pwd|pass|auth|credential)s?"
GLUED = r"""-p(?:'[^']*'|"[^"]*"|[^\s]+)"""
MASKS = [
    (js(r"\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,}"), "[jwt]"),
    (js(r"\b(?:sk|pk|rk|sb|ghp|gho|github_pat|xox[abp])[_-][\w-]{12,}", re.I), "[key]"),
    (js(r"\bAKIA[0-9A-Z]{16}\b"), "[key]"),
    (js(r"\bAIza[\w-]{30,}"), "[key]"),
    (js(r"://[^:/\s@]+:[^@\s]+@"), "://[user]:[masked]@"),
    (js(r"\b(bearer|basic)[\s]+[\w.~+/=-]{6,}", re.I), r"\1 [masked]"),
    (js(r"\b(token)[\s]+[\w.~+/=-]{20,}", re.I), r"\1 [masked]"),
    (js(rf"({NAME}[\"']?[\s]*[:=][\s]*)([\"'])(?:(?!\2)[^\n\r\u2028\u2029])*\2", re.I), r"\1\2[masked]\2"),
    (js(rf"({NAME}[\"']?[\s]*[:=][\s]*[\"']?)(?!\[masked\])[^\s\"',}}&]+", re.I), r"\1[masked]"),
    (js(r"--(password|passwd|token|secret|key|value)([= ])[^\s]+", re.I), r"--\1\2[masked]"),
    (js(r"(^|[\s])-u[\s]+[^\s:]+:[^\s]+"), r"\1-u [user]:[masked]"),
]
SSHPASS = js(rf"(\bsshpass[\s]+){GLUED}", re.I)
SPACES = js(r"[\s]+")
GLUED_P = js(GLUED, re.I)
# What redact() looks for behind a mysql-style -p; Python's re can't look behind by a varying length, so the text
# just before each flag is matched on its own. BEHIND_MAX: the longest command, 200 characters, a space, one before.
MYSQL = js(r"\b(?:mysql|mysqldump|mysqladmin|mysqlimport|mysqlshow|mysqlcheck|mariadb(?:-dump|-admin)?)\b[^|;&\n]{0,200}[\s]\Z", re.I)
BEHIND_MAX = 215


def mask_mysql(text):
    """The passwords glued to a mysql-style command's -p, each judged on the text as it was."""
    out, done, at = [], 0, 0
    while True:
        m = GLUED_P.search(text, at)
        if not m:
            return "".join(out) + text[done:]
        at = m.start() + 1
        if MYSQL.search(text[max(0, m.start() - BEHIND_MAX):m.start()]):
            out.append(text[done:m.start()] + "-p[masked]")
            done = at = m.end()


def mask(text):
    """Secret-like strings out and whitespace collapsed, as Wit does for every stored prompt (PRIV-4): before any cut."""
    for rx, to in MASKS:
        text = rx.sub(to, text)
    return SPACES.sub(" ", SSHPASS.sub(r"\1-p[masked]", mask_mysql(text))).strip(" ")


def log(source, route, prompt, **extra):
    """One line of the log. Any free text in `extra` (Haiku's reason, an error) comes masked, before it was cut."""
    if not RECORDING:
        return
    os.makedirs(DIR, exist_ok=True)
    snippet = mask(prompt)[:80]
    with open(LOG_JSONL, "a") as f:
        f.write(json.dumps({"ts": datetime.now().isoformat(timespec="seconds"), "source": source,
                            "route": route, "prompt": snippet, **extra}) + "\n")


def emit(source, route, prompt, context="", **extra):
    log(source, route, prompt, **extra)
    if context:
        print(json.dumps({"hookSpecificOutput": {"hookEventName": "UserPromptSubmit",
                                                 "additionalContext": context}}))
    sys.exit(0)


def last_turn(path, limit=1200):
    """-> (end of the previous assistant reply, the model it ran on). Lets Haiku read follow-ups
    like 'build the level 2 version' and lets us skip routes to the model the session already uses."""
    try:
        with open(path, "rb") as f:
            f.seek(0, 2)
            f.seek(max(0, f.tell() - 400_000))
            lines = f.read().decode("utf-8", "ignore").splitlines()
    except (OSError, TypeError):
        return "", None
    text, model = "", None
    for line in reversed(lines):
        try:
            rec = json.loads(line)
        except ValueError:
            continue
        if rec.get("type") != "assistant" or rec.get("isSidechain"):
            continue
        msg = rec.get("message") or {}
        if model is None and str(msg.get("model", "")).startswith("claude-"):
            model = msg["model"]
        if not text:
            content = msg.get("content") or []
            text = " ".join(c.get("text", "") for c in content
                            if isinstance(c, dict) and c.get("type") == "text").strip()[-limit:]
        if text and model:
            break
    return text, model


def ask_haiku(prompt, context, system):
    if os.environ.get("ROUTER_FAKE_LLM"):
        return os.environ["ROUTER_FAKE_LLM"]
    user = (f"Previous assistant reply (end):\n{context}\n\n" if context else "") + \
           f"User request to route:\n{prompt[:4000]}"
    key = os.environ.get("ANTHROPIC_API_KEY")
    if key:
        req = urllib.request.Request(
            "https://api.anthropic.com/v1/messages",
            data=json.dumps({"model": HAIKU_ID, "max_tokens": 80, "system": system,
                             "messages": [{"role": "user", "content": user}]}).encode(),
            headers={"x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json"})
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            return json.load(r)["content"][0]["text"]
    out = subprocess.run(
        ["claude", "-p", "--model", "haiku", "--setting-sources", "", "--strict-mcp-config",
         "--tools", "", "--disable-slash-commands", "--no-session-persistence",
         "--system-prompt", system, user],
        capture_output=True, text=True, timeout=TIMEOUT, cwd=HOME,
        env={**os.environ, "ROUTER_INNER": "1"})
    if out.returncode != 0:
        raise RuntimeError(mask(out.stderr or out.stdout)[:200])
    return out.stdout


def parse(raw):
    m = re.search(r"\{.*\}", raw, re.S)
    d = json.loads(m.group(0)) if m else {}
    route = str(d.get("route", "")).lower()
    if route not in ("main", "haiku", "sonnet", "opus"):
        raise ValueError(f"bad classifier output: {mask(raw)[:120]!r}")
    return route, float(d.get("confidence", 0)), mask(str(d.get("reason", "")))[:100]


def clause_matches(c, p, raw, words, lines):
    """One clause of a rule from rules.json: every part of it must hold."""
    return (words >= c.get("minWords", 0) and lines >= c.get("minLines", 0)
            and all(re.search(x, p) for x in c.get("all", []))
            and not any(re.search(x, p) for x in c.get("none", []))
            and all(re.search(x, raw) for x in c.get("rawAll", [])))


def rule_route(prompt):
    """The regex rules: -> (route, context, rule id), 'main' when none match. First matching rule wins."""
    p = prompt.strip().lower()
    words, lines = len(p.split()), sum(1 for l in p.splitlines() if re.search("[a-z]", l))
    for rule in RULE_LIST:
        if any(clause_matches(c, p, prompt, words, lines) for c in rule["clauses"]):
            return rule["route"], ROUTES[rule["route"]].rstrip(".") + f" \u2014 {rule['why']}." + ESC, rule["id"]
    return "main", "", "8"


def fallback(prompt, error, main_family, sid):
    """The regex rules. Records why we fell back and drops a route to the model the session already
    runs on (it would change nothing but cost tokens)."""
    log("llm-fail", "-", prompt, error=error, session=sid)
    route, ctx, rule = rule_route(prompt)
    if route == main_family:
        log("same-model", "main", prompt, dropped=route, session=sid)
        sys.exit(0)
    emit("rules", route, prompt, ctx, rule=rule, session=sid)


def pre_route(prompt):
    """The free deterministic layer: -> (source, route, context) or None when the prompt needs a classifier.
    Wit's replay (src/analyze/router.ts) runs the same rules from rules.json."""
    p = prompt.strip().lower()
    for tag, (route, ctx) in OVERRIDES.items():
        if p.startswith(tag):
            return "override", route, ctx
    # App/system messages (scheduled tasks, agent hand-backs, notifications, slash-command
    # expansions): their length says nothing about difficulty, and level 1 sent ~85% of them to opus.
    if TEMPLATE.match(p):
        return "template", "main", ""
    words = len(p.split())
    if words <= R["tinyMaxWords"] or (words <= R["followupMaxWords"] and FOLLOWUP.match(p)):
        return "followup", "main", ""
    return None


def main():
    if os.environ.get("ROUTER_INNER"):          # the classifier's own claude -p call
        sys.exit(0)
    if not os.path.exists(ENABLED):             # opt-in: off until turned on, so do nothing and log nothing
        sys.exit(0)
    if R is None:                               # no rules to route by
        sys.exit(0)
    try:
        data = json.loads(sys.stdin.read())
    except ValueError:
        sys.exit(0)
    prompt = (data.get("prompt") or "") if isinstance(data, dict) else None
    if not isinstance(prompt, str):             # not a prompt hook's input: nothing to route
        sys.exit(0)
    sid = data.get("session_id")

    early = pre_route(prompt)
    if early:
        emit(early[0], early[1], prompt, early[2], session=sid)

    context, main_model = last_turn(data.get("transcript_path"))
    main_family = family(main_model)
    if os.environ.get("ROUTER_DISABLE_LLM"):
        fallback(prompt, "disabled", main_family, sid)

    min_conf, examples = load_tuning()
    t0 = time.time()
    try:
        route, conf, reason = parse(ask_haiku(prompt, context, system_prompt(main_family, examples)))
    except Exception as e:
        fallback(prompt, mask(f"{type(e).__name__}: {e}")[:200], main_family, sid)
    ms = int((time.time() - t0) * 1000)
    info = dict(confidence=conf, reason=reason, ms=ms, session=sid, main=main_family)
    if route == "main" or conf < min_conf or route == main_family:
        emit("llm", "main", prompt, llm_route=route, **info)
    ctx = ROUTES[route].rstrip(".") + (f" — {reason}." if reason else ".") + ESC
    emit("llm", route, prompt, ctx, **info)


if __name__ == "__main__":
    main()
