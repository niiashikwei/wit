"""Shared fixtures: every test runs against a throwaway HOME so nothing touches your real logs or settings."""
import importlib.util
import io
import json
import os
import sys
from datetime import datetime, timezone

import pytest

ROUTER_PY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "route-prompt.py")


def load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture
def home(tmp_path, monkeypatch):
    """A throwaway HOME with the router switched on (it is off by default)."""
    monkeypatch.setenv("HOME", str(tmp_path))
    for var in ("WIT_HOME", "ROUTER_RULES", "ROUTER_TUNING", "ROUTER_MIN_CONF", "ROUTER_TIMEOUT",
                "ROUTER_FAKE_LLM", "ROUTER_DISABLE_LLM", "ROUTER_INNER", "ANTHROPIC_API_KEY",
                "WIT_METRICS"):
        monkeypatch.delenv(var, raising=False)
    (tmp_path / ".claude/wit/router").mkdir(parents=True)
    (tmp_path / ".claude/wit/router/enabled").write_text("")
    return tmp_path


@pytest.fixture
def router(home):
    return load(ROUTER_PY, "route_prompt")


def log_text(home):
    """What the router logged (one JSON object per line), or '' if it logged nothing."""
    p = home / ".claude/wit/router/route.jsonl"
    return p.read_text() if p.exists() else ""


def last_log(home):
    return json.loads(log_text(home).splitlines()[-1])


def run_hook(mod, payload, monkeypatch, capsys):
    """Run route-prompt main() like Claude Code would. -> (exit code, parsed additionalContext or None)."""
    raw = payload if isinstance(payload, str) else json.dumps(payload)
    monkeypatch.setattr(sys, "stdin", io.StringIO(raw))
    with pytest.raises(SystemExit) as e:
        mod.main()
    out = capsys.readouterr().out.strip()
    ctx = json.loads(out)["hookSpecificOutput"]["additionalContext"] if out else None
    return e.value.code, ctx


def utc(dt):
    """Local naive datetime -> transcript-style UTC timestamp."""
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def jl(path, records):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w") as f:
        for r in records:
            f.write((r if isinstance(r, str) else json.dumps(r, separators=(",", ":"))) + "\n")


def user(pid, text, ts, sid="s1", **kw):
    return {"type": "user", "promptId": pid, "sessionId": sid, "timestamp": utc(ts),
            "message": {"role": "user", "content": text}, **kw}


def asst(model, req, out=100, cin=0, cw5=0, cw1=0, cr=0, sid="s1", **kw):
    return {"type": "assistant", "requestId": req, "sessionId": sid,
            "message": {"model": model, "content": [{"type": "text", "text": "ok"}],
                        "usage": {"input_tokens": cin, "output_tokens": out, "cache_read_input_tokens": cr,
                                  "cache_creation": {"ephemeral_5m_input_tokens": cw5, "ephemeral_1h_input_tokens": cw1}}},
            **kw}


def tsv(path, rows):
    with open(path, "a") as f:
        for ts, rule, route, snip in rows:
            f.write(f"{ts:%Y-%m-%d %H:%M:%S}\trule={rule}\troute={route}\t{snip}\n")


@pytest.fixture
def now():
    return datetime.now().replace(microsecond=0)
