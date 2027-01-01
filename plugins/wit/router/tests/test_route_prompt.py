"""Requirements for the level-2 router hook (route-prompt.py), one test per behaviour and branch."""
import io
import json
import os
import runpy
import subprocess
import sys
import time
import types

import pytest

from conftest import ROUTER_PY, jl, last_log, load, log_text, run_hook


def transcript(home, model="claude-opus-5-5", text="Earlier answer.", extra=()):
    p = home / "t.jsonl"
    jl(p, [*extra, {"type": "assistant", "message": {"model": model, "content": [{"type": "text", "text": text}]}}])
    return str(p)


# ---------------------------------------------------------------- where it keeps its files
@pytest.mark.parametrize("wit_home,at", [
    ("~/elsewhere", "{home}/elsewhere"),
    ("~", "{home}"),
    ("", "{home}/.claude/wit"),
    ("~other/x", "~other/x"),
    ("/abs/wit", "/abs/wit"),
])
def test_wit_home_is_read_as_wit_reads_it(home, monkeypatch, wit_home, at):
    """PRIV-4: a leading ~ is the home folder and an empty WIT_HOME is unset, as Wit's hooks and dashboard read it."""
    monkeypatch.setenv("WIT_HOME", wit_home)
    assert load(ROUTER_PY, "route_prompt").DIR == at.format(home=home) + "/router"


def test_wit_home_unset_is_the_default(router, home):
    assert router.DIR == f"{home}/.claude/wit/router"


# ---------------------------------------------------------------- helpers
def test_family_matches_known_tiers(router):
    assert router.family("claude-opus-5-5") == "opus"
    assert router.family("claude-haiku-5-5") == "haiku"
    assert router.family("claude-fable-5-2") == "fable"
    assert router.family("gpt-5") is None
    assert router.family(None) is None


def test_load_tuning_defaults_when_missing(router):
    assert router.load_tuning() == (0.7, [])


def test_load_tuning_defaults_when_corrupt(router, home):
    (home / ".claude/wit/router/tuning.json").write_text("{nope")
    assert router.load_tuning() == (0.7, [])


def test_load_tuning_reads_threshold_and_last_20_examples(router, home):
    ex = [{"prompt": f"p{i}", "route": "main"} for i in range(25)]
    (home / ".claude/wit/router/tuning.json").write_text(json.dumps({"min_conf": 0.8, "examples": ex}))
    conf, got = router.load_tuning()
    assert conf == 0.8 and len(got) == 20 and got[0]["prompt"] == "p5"


def test_load_tuning_handles_null_examples(router, home):
    (home / ".claude/wit/router/tuning.json").write_text(json.dumps({"examples": None}))
    assert router.load_tuning() == (0.7, [])


def test_env_threshold_beats_tuner(router, home, monkeypatch):
    (home / ".claude/wit/router/tuning.json").write_text(json.dumps({"min_conf": 0.8}))
    monkeypatch.setenv("ROUTER_MIN_CONF", "0.55")
    assert router.load_tuning()[0] == 0.55


def test_system_prompt_names_main_model_and_lists_precedents(router):
    s = router.system_prompt("opus", [{"prompt": "fix the flaky test", "route": "opus"}])
    assert "The main session runs Opus" in s
    assert '"fix the flaky test" -> opus' in s
    assert '{"route":"main|haiku|sonnet|opus"' in s


def test_system_prompt_defaults_to_sonnet_without_precedents(router):
    s = router.system_prompt(None, [])
    assert "The main session runs Sonnet" in s and "Precedents" not in s


def test_log_writes_one_json_line(router, home):
    router.log("llm", "haiku", "where\tis\nit", confidence=0.9)
    j = last_log(home)
    assert j["source"] == "llm" and j["route"] == "haiku" and j["prompt"] == "where is it" and j["confidence"] == 0.9


def test_emit_without_context_prints_nothing(router, capsys):
    with pytest.raises(SystemExit) as e:
        router.emit("template", "main", "x")
    assert e.value.code == 0 and capsys.readouterr().out == ""


def test_emit_with_context_prints_hook_json(router, capsys):
    with pytest.raises(SystemExit):
        router.emit("llm", "opus", "x", "Route: go")
    out = json.loads(capsys.readouterr().out)
    assert out == {"hookSpecificOutput": {"hookEventName": "UserPromptSubmit", "additionalContext": "Route: go"}}


# ---------------------------------------------------------------- last_turn
def test_last_turn_missing_path(router):
    assert router.last_turn(None) == ("", None)
    assert router.last_turn("/nonexistent/file.jsonl") == ("", None)


def test_last_turn_reads_text_and_model_skipping_noise(router, home):
    p = home / "t.jsonl"
    jl(p, [
        {"type": "assistant", "message": {"model": "claude-sonnet-5-5", "content": [{"type": "text", "text": "old"}]}},
        {"type": "assistant", "message": {"model": "claude-opus-5-5", "content": [{"type": "text", "text": "final words"}]}},
        "not json",
        {"type": "user", "message": {"content": "hi"}},
        {"type": "assistant", "isSidechain": True, "message": {"model": "claude-haiku-5-5", "content": [{"type": "text", "text": "sub"}]}},
    ])
    assert router.last_turn(str(p)) == ("final words", "claude-opus-5-5")


def test_last_turn_model_from_record_without_text(router, home):
    p = home / "t.jsonl"
    jl(p, [
        {"type": "assistant", "message": {"model": "claude-opus-5-5", "content": [{"type": "text", "text": "answer"}]}},
        {"type": "assistant", "message": {"model": "<synthetic>", "content": []}},
        {"type": "assistant", "message": {"model": "claude-sonnet-5-5", "content": [{"type": "tool_use"}]}},
    ])
    assert router.last_turn(str(p)) == ("answer", "claude-sonnet-5-5")


def test_last_turn_keeps_newest_text_while_looking_further_back_for_model(router, home):
    p = home / "t.jsonl"
    jl(p, [
        {"type": "assistant", "message": {"model": "claude-sonnet-5-5", "content": [{"type": "text", "text": "older"}]}},
        {"type": "assistant", "message": {"model": "<synthetic>", "content": [{"type": "text", "text": "newest"}]}},
    ])
    assert router.last_turn(str(p)) == ("newest", "claude-sonnet-5-5")


def test_last_turn_text_only_runs_off_the_start(router, home):
    p = home / "t.jsonl"
    jl(p, [{"type": "assistant", "message": {"content": [{"type": "text", "text": "x" * 2000}]}}])
    text, model = router.last_turn(str(p))
    assert len(text) == 1200 and model is None


# ---------------------------------------------------------------- ask_haiku / parse
def test_ask_haiku_fake(router, monkeypatch):
    monkeypatch.setenv("ROUTER_FAKE_LLM", '{"route":"main"}')
    assert router.ask_haiku("p", "", "sys") == '{"route":"main"}'


def test_ask_haiku_api_path(router, monkeypatch):
    seen = {}

    class Resp(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def urlopen(req, timeout):
        seen["body"] = json.loads(req.data)
        seen["key"] = req.get_header("X-api-key")
        return Resp(json.dumps({"content": [{"text": '{"route":"haiku"}'}]}).encode())

    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    monkeypatch.setattr(router.urllib.request, "urlopen", urlopen)
    assert router.ask_haiku("find it", "prev reply", "SYS") == '{"route":"haiku"}'
    assert seen["key"] == "test-key"
    assert seen["body"]["model"] == "claude-haiku-5-5" and seen["body"]["system"] == "SYS"
    assert "Previous assistant reply" in seen["body"]["messages"][0]["content"]


def test_ask_haiku_cli_path(router, monkeypatch):
    seen = {}

    def run(cmd, **kw):
        seen["cmd"], seen["env"] = cmd, kw["env"]
        return types.SimpleNamespace(returncode=0, stdout='{"route":"opus"}', stderr="")

    monkeypatch.setattr(router.subprocess, "run", run)
    assert router.ask_haiku("do it", "", "SYS") == '{"route":"opus"}'
    assert seen["cmd"][:4] == ["claude", "-p", "--model", "haiku"]
    assert seen["env"]["ROUTER_INNER"] == "1"
    assert seen["cmd"][-1].startswith("User request to route:")


def test_ask_haiku_cli_failure_raises(router, monkeypatch):
    monkeypatch.setattr(router.subprocess, "run",
                        lambda cmd, **kw: types.SimpleNamespace(returncode=1, stdout="", stderr="login expired"))
    with pytest.raises(RuntimeError, match="login expired"):
        router.ask_haiku("x", "", "s")


def test_ask_haiku_cli_failure_uses_stdout_when_no_stderr(router, monkeypatch):
    monkeypatch.setattr(router.subprocess, "run",
                        lambda cmd, **kw: types.SimpleNamespace(returncode=1, stdout="boom", stderr=""))
    with pytest.raises(RuntimeError, match="boom"):
        router.ask_haiku("x", "", "s")


def test_parse_accepts_wrapped_json(router):
    assert router.parse('Sure: {"route":"Haiku","confidence":0.9,"reason":"lookup"}') == ("haiku", 0.9, "lookup")


def test_parse_defaults_missing_fields(router):
    assert router.parse('{"route":"main"}') == ("main", 0.0, "")


@pytest.mark.parametrize("secret", [
    "use sk-abcdefghijklmnop1234 for it", "ghp_abcdefghijklmnopqrstuv", "AKIAABCDEFGHIJKLMNOP",
    "Authorization: Bearer abc123def456", "postgres://admin:hunter2@db/x", "password=hunter2 then",
    'api_key: "hunter2hunter2"', "eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0NTY3.SflKxwRJSMeKKF2QT4",
])
def test_log_masks_secrets_before_cutting(router, home, secret):
    router.log("llm", "main", "x " + secret)
    line = last_log(home)["prompt"]
    assert "hunter2" not in line and "abcdefghijklmnop" not in line and "abc123def456" not in line
    assert "[" in line


# A secret at every place in a text, so each cut (the reason's 100 characters, the reply's 120, the error's 200)
# falls inside it once: half of this one is too short to be known for a key, so it is masked before the cut or not at all.
SECRET_AT = ["r" * (n - 1) + " sk-hunter2SECRET0123" for n in range(1, 205)]


def errors_in(home):
    return [json.loads(line)["error"] for line in log_text(home).splitlines() if '"error"' in line]


def test_no_secret_in_the_classifiers_reason_reaches_the_log_or_the_session(router, home, monkeypatch, capsys):
    """ROUTE-9: the reason is Haiku's own words about the prompt, so it can quote a secret in it."""
    for reason in SECRET_AT:
        monkeypatch.setenv("ROUTER_FAKE_LLM", json.dumps({"route": "haiku", "confidence": 0.95, "reason": reason}))
        code, ctx = run_hook(router, {"prompt": "where is the retry logic for webhooks"}, monkeypatch, capsys)
        assert "hunt" not in ctx and "hunt" not in log_text(home)
        assert 0 < len(last_log(home)["reason"]) <= 100


@pytest.mark.parametrize("reply", ["%s", '{"route":"main","confidence":"%s"}'])
def test_no_secret_in_a_reply_that_cannot_be_used_reaches_the_log(router, home, monkeypatch, capsys, reply):
    """ROUTE-9: the log's error quotes the reply, whatever stopped it."""
    for text in SECRET_AT:
        monkeypatch.setenv("ROUTER_FAKE_LLM", reply % text)
        run_hook(router, {"prompt": "where is the retry logic for webhooks"}, monkeypatch, capsys)
    errors = errors_in(home)
    assert len(errors) == len(SECRET_AT) and all("ValueError" in e and len(e) <= 200 for e in errors)
    assert not [e for e in errors if "hunt" in e]


def test_no_secret_in_the_clis_error_reaches_the_log(router, home, monkeypatch, capsys):
    """ROUTE-9: the same for what `claude -p` prints when it fails."""
    for text in SECRET_AT:
        monkeypatch.setattr(router.subprocess, "run",
                            lambda cmd, **kw: types.SimpleNamespace(returncode=1, stdout="", stderr=text))
        run_hook(router, {"prompt": "where is the retry logic for webhooks"}, monkeypatch, capsys)
    errors = errors_in(home)
    assert len(errors) == len(SECRET_AT) and all("RuntimeError" in e and len(e) <= 200 for e in errors)
    assert not [e for e in errors if "hunt" in e]


SHAPES = json.load(open(os.path.join(os.path.dirname(ROUTER_PY), "../test/fixtures/secrets.json"), encoding="utf-8"))


@pytest.mark.parametrize("shape", SHAPES, ids=lambda s: ascii(s["text"]))
def test_mask_hides_every_shared_secret_shape(router, shape):
    """ROUTE-9: the table Wit's own masker runs too (test/router-mask.test.ts requires the same text from both)."""
    masked = router.mask(shape["text"])
    assert shape["secret"] is None or shape["secret"] not in masked
    assert shape["secret"] is None or "[" in masked


def test_mask_stays_fast_on_a_long_paste(router):
    t0 = time.process_time()
    router.mask("a" * 100_000 + " " + "-p " * 30_000)
    assert time.process_time() - t0 < 2


@pytest.mark.parametrize("raw", ["no json here", '{"route":"gpt"}'])
def test_parse_rejects_bad_output(router, raw):
    with pytest.raises(ValueError):
        router.parse(raw)


# ---------------------------------------------------------------- the regex rules and the fallback
@pytest.mark.parametrize("prompt,route,rule", [
    ("yes, build v8 now please", "opus", "2a"),
    ("fix all the remaining defects in the report", "opus", "2a"),
    ("where is the retry logic for webhooks handled", "haiku", "2b"),
    ("where do we fix the typo in config.ts", "haiku", "5"),
    ("rotate the production credentials", "opus", "3"),
    ("why does the build keep failing", "opus", "4"),
    ("what is the trade-off between the two designs", "opus", "4"),
    ("add a walkthrough for new users", "opus", "4d"),
    ("rename getUser to fetchUser in api.ts", "sonnet", "6"),
    ("grep for usages of fetchUser", "haiku", "5"),
    ("explain how closures work", "main", "8"),
])
def test_rule_route_first_match_wins(router, prompt, route, rule):
    got = router.rule_route(prompt)
    assert (got[0], got[2]) == (route, rule)
    assert (got[1] == "") == (route == "main")


def test_rule_route_long_multipart_goes_to_opus(router):
    prompt = "please look at the dashboard\nand tidy the labels\nand then update the footer " + "word " * 25
    assert router.rule_route(prompt)[::2] == ("opus", "4c")
    also = "make the table nicer and also keep the header sticky " + "word " * 25
    assert router.rule_route(also)[::2] == ("opus", "4c")


def test_rule_with_raw_clause_needs_a_file_like_target(router):
    assert router.rule_route("rename the thing please")[0] == "main"
    assert router.rule_route("rename the thing in `util`")[0] == "sonnet"


def test_lookup_that_changes_something_is_not_a_lookup(router):
    assert router.rule_route("where is it, and delete the old record")[2] != "2b"


def test_fallback_emits_the_rule_route(router, home, capsys):
    with pytest.raises(SystemExit):
        router.fallback("where is the retry logic for webhooks handled", "err", "opus", "s1")
    assert "(haiku)" in capsys.readouterr().out
    assert [json.loads(l)["source"] for l in log_text(home).splitlines()] == ["llm-fail", "rules"]
    assert last_log(home)["rule"] == "2b"


def test_fallback_drops_route_to_current_model(router, home, capsys):
    with pytest.raises(SystemExit):
        router.fallback("rotate the production credentials", "err", "opus", "s1")
    assert capsys.readouterr().out == ""
    assert last_log(home)["source"] == "same-model"


def test_fallback_with_main_route_still_logs_and_stays_quiet(router, home, capsys):
    with pytest.raises(SystemExit):
        router.fallback("explain how closures work", "err", "opus", None)
    out = capsys.readouterr().out
    assert out == "" and last_log(home)["route"] == "main"


# ---------------------------------------------------------------- pre_route (replayed by Wit from rules.json)
@pytest.mark.parametrize("prompt,expect", [
    ("!opus redesign", ("override", "opus")), ("!MAIN just answer", ("override", "main")),
    ("<scheduled-task a>x", ("template", "main")), ("ok", ("followup", "main")),
    ("yes do it now", ("followup", "main")),
])
def test_pre_route_free_layer(router, prompt, expect):
    assert router.pre_route(prompt)[:2] == expect


def test_pre_route_defers_everything_else(router):
    assert router.pre_route("rename getUser to fetchUser in api.ts please") is None
    assert router.pre_route("") == ("followup", "main", "")


# ---------------------------------------------------------------- main(): the decision order
def test_inner_call_does_nothing(router, monkeypatch, capsys):
    monkeypatch.setenv("ROUTER_INNER", "1")
    assert run_hook(router, {"prompt": "!opus x"}, monkeypatch, capsys) == (0, None)


def test_router_is_off_until_enabled(router, home, monkeypatch, capsys):
    (home / ".claude/wit/router/enabled").unlink()
    assert run_hook(router, {"prompt": "!opus redesign"}, monkeypatch, capsys) == (0, None)
    assert log_text(home) == ""


def test_invalid_stdin_is_ignored(router, monkeypatch, capsys):
    assert run_hook(router, "not json", monkeypatch, capsys) == (0, None)


@pytest.mark.parametrize("prompt,expect", [
    ("!opus redesign this", "deep-reasoner"),
    ("!sonnet rename foo", "wit:implementer"),
    ("!haiku where is x", "wit:scout"),
    ("!main just answer", None),
])
def test_overrides(router, monkeypatch, capsys, prompt, expect):
    code, ctx = run_hook(router, {"prompt": prompt}, monkeypatch, capsys)
    assert code == 0
    assert (ctx is None) if expect is None else (expect in ctx)


@pytest.mark.parametrize("raw", ["[]", "null", '"text"', '{"prompt": 5}', '{"prompt": ["!opus x"]}'])
def test_stdin_of_another_shape_exits_quietly(router, home, monkeypatch, capsys, raw):
    """ROUTE-12: what isn't a prompt is nothing to route: no traceback, no line."""
    assert run_hook(router, raw, monkeypatch, capsys) == (0, None)
    assert log_text(home) == ""


@pytest.mark.parametrize("rules", [None, "{nope", "[]", '{"escalation": ""}', '{"escalation": "", "routes": {}, "overrides": []}'])
def test_missing_or_broken_rules_exits_quietly(home, monkeypatch, capsys, rules):
    """ROUTE-12: with its rules gone or broken the hook has nothing to decide with."""
    if rules is not None:
        (home / "rules.json").write_text(rules)
    monkeypatch.setenv("ROUTER_RULES", str(home / "rules.json"))
    assert run_hook(load(ROUTER_PY, "route_prompt"), {"prompt": "!opus redesign"}, monkeypatch, capsys) == (0, None)
    assert log_text(home) == ""


@pytest.mark.parametrize("off", ["off", "OFF", "Off"])
def test_metrics_off_logs_nothing(home, monkeypatch, capsys, off):
    """PRIV-2: WIT_METRICS=off still routes each prompt, and keeps no record of it."""
    monkeypatch.setenv("WIT_METRICS", off)
    code, ctx = run_hook(load(ROUTER_PY, "route_prompt"), {"prompt": "!opus redesign"}, monkeypatch, capsys)
    assert code == 0 and "deep-reasoner" in ctx
    assert log_text(home) == ""


@pytest.mark.parametrize("on", ["on", "", "0"])
def test_metrics_on_logs(home, monkeypatch, capsys, on):
    monkeypatch.setenv("WIT_METRICS", on)
    run_hook(load(ROUTER_PY, "route_prompt"), {"prompt": "!opus redesign"}, monkeypatch, capsys)
    assert last_log(home)["source"] == "override"


def test_missing_prompt_counts_as_short_followup(router, home, monkeypatch, capsys):
    assert run_hook(router, {}, monkeypatch, capsys) == (0, None)
    assert last_log(home)["source"] == "followup"


@pytest.mark.parametrize("prompt", ['<scheduled-task name="x">do a long thing</scheduled-task>',
                                    "<agent-message from=a>hand-back</agent-message>",
                                    "<task-notification>\n<id>1</id>"])
def test_templates_stay_on_main(router, home, monkeypatch, capsys, prompt):
    assert run_hook(router, {"prompt": prompt}, monkeypatch, capsys) == (0, None)
    assert last_log(home)["source"] == "template"


@pytest.mark.parametrize("prompt", ["thanks", "yes do it", "ok go ahead and continue", "build it"])
def test_short_followups_stay_on_main(router, home, monkeypatch, capsys, prompt):
    assert run_hook(router, {"prompt": prompt}, monkeypatch, capsys) == (0, None)
    assert last_log(home)["source"] == "followup"


def test_longer_non_followup_reaches_classifier(router, home, monkeypatch, capsys):
    monkeypatch.setenv("ROUTER_FAKE_LLM", '{"route":"main","confidence":0.9}')
    run_hook(router, {"prompt": "yes but first rename every handler in the api and then add tests for them"},
             monkeypatch, capsys)
    assert last_log(home)["source"] == "llm"


def test_rules_only_mode_uses_fallback(router, home, monkeypatch, capsys):
    monkeypatch.setenv("ROUTER_DISABLE_LLM", "1")
    code, ctx = run_hook(router, {"prompt": "rename getUser to fetchUser in api.ts please",
                                  "transcript_path": transcript(home)}, monkeypatch, capsys)
    assert "wit:implementer subagent (sonnet)" in ctx


def test_classifier_error_falls_back(router, home, monkeypatch, capsys):
    monkeypatch.setenv("ROUTER_FAKE_LLM", "garbage")
    code, ctx = run_hook(router, {"prompt": "where is the retry logic for webhooks handled"}, monkeypatch, capsys)
    assert "wit:scout subagent (haiku)" in ctx
    assert "bad classifier output" in log_text(home)


def test_classifier_says_main(router, monkeypatch, capsys):
    monkeypatch.setenv("ROUTER_FAKE_LLM", '{"route":"main","confidence":0.99}')
    assert run_hook(router, {"prompt": "explain how the cache layer works here"}, monkeypatch, capsys) == (0, None)


def test_low_confidence_stays_on_main(router, home, monkeypatch, capsys):
    monkeypatch.setenv("ROUTER_FAKE_LLM", '{"route":"opus","confidence":0.5,"reason":"maybe"}')
    assert run_hook(router, {"prompt": "tweak the auth copy on the login page"}, monkeypatch, capsys) == (0, None)
    j = last_log(home)
    assert j["route"] == "main" and j["llm_route"] == "opus"


def test_tuned_threshold_is_applied(router, home, monkeypatch, capsys):
    (home / ".claude/wit/router/tuning.json").write_text(json.dumps({"min_conf": 0.95}))
    monkeypatch.setenv("ROUTER_FAKE_LLM", '{"route":"haiku","confidence":0.9}')
    assert run_hook(router, {"prompt": "where is the retry logic for webhooks"}, monkeypatch, capsys) == (0, None)


def test_route_to_current_main_model_is_skipped(router, home, monkeypatch, capsys):
    monkeypatch.setenv("ROUTER_FAKE_LLM", '{"route":"opus","confidence":0.95,"reason":"hard"}')
    code, ctx = run_hook(router, {"prompt": "why does checkout hang intermittently in CI",
                                  "transcript_path": transcript(home, "claude-opus-5-5")}, monkeypatch, capsys)
    assert ctx is None
    j = last_log(home)
    assert j["main"] == "opus" and j["llm_route"] == "opus"


def test_confident_route_is_injected_with_reason(router, home, monkeypatch, capsys):
    monkeypatch.setenv("ROUTER_FAKE_LLM", '{"route":"opus","confidence":0.95,"reason":"unknown root cause"}')
    code, ctx = run_hook(router, {"prompt": "why does checkout hang intermittently in CI", "session_id": "abc",
                                  "transcript_path": transcript(home, "claude-sonnet-5-5")}, monkeypatch, capsys)
    assert ctx.startswith("Route: delegate to the deep-reasoner subagent (opus) — unknown root cause.")
    assert "retry once one tier up" in ctx
    j = last_log(home)
    assert j["session"] == "abc" and j["route"] == "opus"


def test_confident_route_without_reason(router, monkeypatch, capsys):
    monkeypatch.setenv("ROUTER_FAKE_LLM", '{"route":"haiku","confidence":0.95}')
    code, ctx = run_hook(router, {"prompt": "where is the retry logic for webhooks"}, monkeypatch, capsys)
    assert ctx.startswith("Route: delegate to the wit:scout subagent (haiku); return a short summary, not raw output. If")


def test_script_entry_point(home, monkeypatch, capsys):
    monkeypatch.setenv("ROUTER_INNER", "1")
    monkeypatch.setattr(sys, "stdin", io.StringIO("{}"))
    with pytest.raises(SystemExit) as e:
        runpy.run_path(ROUTER_PY, run_name="__main__")
    assert e.value.code == 0
