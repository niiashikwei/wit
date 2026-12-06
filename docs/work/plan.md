# Plan: Tell people when a newer Wit is out, and update it for them

Brief for the team orchestrator's checkers (Verifier, stage 5; Reviewer, stage 6).
Requirements: R70, R71, R72 in [REQUIREMENTS.md](../../REQUIREMENTS.md), plus the existing rules this change must not break (R8, R17, R19, R21).

## Change under check

| | |
|---|---|
| Base ref | `dfa2cb5` (Fix what the second DFH audit found Wit getting wrong) |
| Change | `405485a` (Tell people when a newer Wit is out, and update it for them) |
| Head | `ab9dadb` (Release 0.5.0, a version bump only) |
| Diff command | `git diff dfa2cb5 HEAD` |

Files in scope: `plugins/wit/scripts/update.py` (new), `plugins/wit/scripts/tok.py` (session start), `plugins/wit/commands/update.md` (new), `tests/test_update.py` (new), `tests/helpers.py`, `REQUIREMENTS.md`, `README.md`, and the 0.5.0 version bump (`package.json`, `package-lock.json`, `plugins/wit/.claude-plugin/plugin.json`).

Out of scope: Morpheus (`plugins/wit/morpheus/**`), which this change does not touch, and the untracked orchestrator files (`.claude/agents/`, `docs/work/`).

## Goal

Wit checks at most once a day whether a newer version of itself is out, without any network code of its own. It tells the person at session start and offers `/wit:update`. With automatic updates on, it updates itself in the background.

## Acceptance criteria

Each criterion names the requirement it comes from. Python tests tag what they verify with `@req("R…")`, so `grep -n '@req("R70")' tests/` finds the candidate tests. Read the assertions before citing a test.

1. **(R70)** The update check runs at most once a day. `update.py check --force` runs it at once, whenever it last ran.
2. **(R70)** The check has no network code of its own. It runs `claude plugin marketplace update <marketplace>` for the marketplace Wit was installed from, then reads Wit's version from that local copy.
3. **(R70)** When the `claude` command is missing, the version is still read from the local marketplace copy.
4. **(R70)** Versions compare by number (for example, 0.10.0 is newer than 0.9.0), and an unreadable version is never newer.
5. **(R70)** A failed check is recorded and never raised. Neither the check nor session start ends with an exception.
6. **(R70)** `"update": {"check": false}` in `tuning.json` turns off both checking and automatic updates, and so does `WIT_UPDATE_CHECK=off`.
7. **(R71)** When a newer Wit is known, session start tells the person the installed version, the new version and `/wit:update`, and asks Claude to offer the update once.
8. **(R71)** Session start says nothing about updates when Wit is up to date or checking is off.
9. **(R71)** A check older than a day starts detached in the background, so session start never waits for it.
10. **(R72)** `/wit:update` and `update.py apply` refresh the marketplace, run `claude plugin update wit@<marketplace>` and record the outcome.
11. **(R72)** After a successful update, the next session start asks for a restart. After a failed one, it reports the error and how to retry.
12. **(R72)** `/wit:update auto`, `update.py auto on` and `WIT_AUTO_UPDATE=on` each turn on automatic updates. Session start then runs the update in the background as soon as a newer Wit is known, and says so.
13. **(R8, no regression)** No shipped Python script imports a networking module, `update.py` included.
14. **(R17, no regression)** A broken or missing `update.py` never breaks session start: the hook still exits 0.
15. **(R19, no regression)** The session-start hook stays within the hook latency budget with the update check wired in.
16. **(R21, no regression)** The new `/wit:update` command is part of a valid plugin package: manifests parse, names match, and every hook points at a script that exists.
17. **(Traceability)** `python3 tests/traceability.py` exits 0. Every requirement, R70–R72 included, has at least one test, and no test cites an unknown ID.

## Test commands

The full suite is these four commands, all run from the repository root. Report each one's exit code and counts.

```bash
python3 -m unittest discover -s tests -v
```

```bash
python3 tests/traceability.py
```

```bash
npm run typecheck
```

```bash
npm test
```

How we work, so the checkers judge against the same bar as CI ([.github/workflows/test.yml](../../.github/workflows/test.yml)):

- CI runs the Python suite with `WIT_PERF_BUDGET_MS=250`. The local budget is 150 ms. If a performance test fails only locally, rerun it once with `WIT_PERF_BUDGET_MS=250`, then report both results.
- Coverage is gated at 99% for lines and branches (Python, `.coveragerc`) and 99% for lines, branches and functions (Node, `npm test`). The Python gate (`WIT_COVERAGE=1 python3 -m unittest discover -s tests`, then `python3 -m coverage combine` and `python3 -m coverage report --fail-under=99`) writes `.coverage` data files. Run it only if writing those is allowed, and otherwise list it under Notes as not run.
- Do not run `npm run build` or `npm run check`. They regenerate `plugins/wit/morpheus/dist`, which the read-only rule forbids. This change does not touch Morpheus.
- The commit says no network code was added (R8). Criterion 13 needs test evidence, not that claim.

## Steps (as implemented)

1. Add `plugins/wit/scripts/update.py` with `check`, `apply` and `auto on|off` subcommands, plus `notice()` for session start.
2. Wire `update.notice()` into `session_start` in `tok.py`, guarded so a failure there never breaks the hook.
3. Add the `/wit:update` command at `plugins/wit/commands/update.md`.
4. Add `tests/test_update.py` with `@req` tags for R70–R72, and add R70–R72 to `REQUIREMENTS.md` and the README.
5. Release 0.5.0 (version bump).

## Risks for the Reviewer

- Subprocess calls to the `claude` CLI: how commands are built, timeouts, and what happens when `claude` is not on `PATH`.
- The detached background process at session start: it must not leave zombies or hold the hook open.
- Automatic updates change the person's installed plugin without a prompt each time. Confirm it is off by default and that each way of turning it off works.
