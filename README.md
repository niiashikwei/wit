# Wit

**Wit** is a Claude Code plugin with two parts, for any project in any language:

- **Token optimizer.** It cuts token usage without slowing delivery. It **measures privately, learns from every session, tunes itself**, and tells you how many tokens it saved.
- **SDLC dashboard.** A live, local, tabbed dashboard you open beside any Claude Code project: SDLC health, DORA metrics, the testing pyramid with coverage, tokens and cost per task, AI effectiveness, code quality, resource use, and how your hooks, skills and agents are running.

Requires Claude Code and Node 24 (or 23.6+), with no dependencies: the token optimizer's hooks and the Wit dashboard and its MCP tools are both TypeScript on Node. Each part works without the other.

## Install (once, works in every project)

```bash
claude plugin marketplace add niiashikwei/wit
```

```bash
claude plugin install wit@wit
```

Restart Claude Code afterwards.

**Updates.** Once a day Wit checks for a newer version, and the next session tells you when one is out. Run `/wit:update` to install it (then restart), or `/wit:update auto` to have Wit update itself in the background whenever a new version is out. Wit has no network code of its own: the check asks Claude Code to refresh Wit's marketplace (`claude plugin marketplace update wit`) and reads the version from that copy. Turn checking off with `"update": {"check": false}` in `~/.claude/wit/tuning.json` or `WIT_UPDATE_CHECK=off`.

For a team, you can add the marketplace and plugin to a project's `.claude/settings.json` (`extraKnownMarketplaces` + `enabledPlugins`) so everyone who opens the project is offered it.

Optional statusline (model · context % · cache hit % · tokens saved · cost): clone this repo, then add to `~/.claude/settings.json`:
```json
"statusLine": { "type": "command", "command": "node /path/to/wit/plugins/wit/dist/surfaces/statusline.js" }
```

## What's inside

| Piece | Strategy | Can it slow you down? |
|---|---|---|
| `SessionStart` hook | ~120-token etiquette brief + **learned tips** + CLAUDE.md size warning | No |
| `PreToolUse:Read` guard | Large full-file reads → warn (default) or **nudge** (deny once per file, the 2nd attempt is always allowed) | At most one retry per file |
| `PreToolUse:Bash` hint | Warns only for command families **observed** to produce large output | No (context only) |
| `PostToolUse` / `PreCompact` (async) | Privacy-safe metrics | No (runs in background) |
| `SessionEnd` → the tuner (background) | Summarizes usage, re-tunes, regenerates tips | No |
| `scout` (Haiku), `implementer` (Sonnet) | Cheap subagents keep the main context lean | No |
| `token-steward` agent + `/token-audit` skill | Static audit + metrics → ranked fixes | On demand |
| `api-cost-review` skill | Caching / batch / routing / output review for Claude API code | On demand |
| `wit` MCP server | Read-only tools over this project's hooks, skills, agents and tokens | On demand |
| `/wit:dashboard`, `/wit:process-report` | The Wit dashboard in your browser; a text summary with top improvements | On demand |
| `/wit:update` | Check for a newer Wit and install it; `/wit:update auto` keeps it up to date on its own | On demand; checked daily |
| `process-review` skill | Answers "how is my Claude Code setup working?" from Wit's tools | On demand |

Hook overhead is about 30ms per call, measured.

## Self-optimization loop

At the end of each session the tuner looks at the last 14 days of metrics and:

- **Read guard:** in `warn` mode, if large full-file reads persist (≥2/session over ≥5 sessions), it promotes to `nudge`. In `nudge` mode, if more than 40% of nudges are overridden it raises `max_lines` ×1.25, and above 60% it falls back to `warn`. If under 10% are overridden it tightens ×0.9 (bounds 400–4000).
- **Bash:** learns which command families average more than 20KB of output and hints only for those.
- **Tips:** top token sink, heavy MCP tools, low cache-hit rate, Opus-heavy output, frequent compaction.

Every change is logged with its reason in `~/.claude/wit/tuning.json` → `history`. Preview the next pass with `node plugins/wit/dist/hooks/tuner.js --dry-run`.

## Tokens saved

The plugin shows its savings in three places:
- **Each new session:** a one-line message, e.g. `Wit: saved ~12.4k tokens last session, ~210.0k over the last 30 days (14 sessions).`
- **Live in the statusline:** `… · saved ~4.2k · …` (needs the statusline setting above).
- **`/token-audit`:** totals broken down by source, plus how much work was offloaded to subagents.

What counts as a saving:
- A **nudged large read** that was followed by a ranged read: full file size minus what was actually read. Overridden nudges count 0.
- A **bash hint** that was heeded: the family's learned average output minus the actual output.

These are **conservative estimates** (~4 bytes/token, each counted once). In reality, avoided output would also have been re-sent on every later turn. Warn-only hints and subagent delegation aren't counted as savings: subagent work is reported separately, because it moves tokens to cheaper models rather than removing them.

## The process dashboard

Wit reads the files Claude Code already writes (session transcripts, subagent transcripts, your `.claude/` setup), so it needs **nothing installed in the project**. Everything stays on your machine.

- **Real time:** the page updates within a second of Claude writing something, through a live stream from the local server.
- **History:** 1 hour, today, 7 days, 30 days, or everything. It keeps what it has read even after Claude Code deletes old transcripts.
- **Drill down and scope down:** click any hook, rule, skill, agent or session to see its runs, time histogram, what each run was doing and which sessions it ran in. Narrow the whole page to one session, branch or project.
- **How well it's working, not just how much:** blocks that were worked around; skills that were hinted but not loaded; skills and agents defined but never used; review agents that never give a verdict; hooks over their time budget; and the **work vs orchestration** token split per session and agent type.

### Open it

With the plugin installed, run `/wit:dashboard`, or ask Claude "how are my hooks doing?". Without the plugin, from any project folder:

```bash
npx github:niiashikwei/wit
```

Then open http://localhost:4673. Wit reads the project's Claude Code history once (a few seconds per GB), then keeps up live. Pick another project from the menu at the top right.

### Time every hook run (optional, one command)

Claude Code's transcripts only record hooks that printed something, so quiet hook runs and their time are invisible. To record every run, in the project:

```bash
npx github:niiashikwei/wit init
```

`init` does three things:
- It copies `wit-time.sh` into `.claude/hooks/`. The timer is plain bash and perl, so it needs no Node, jq or project dependencies.
- It routes each simple hook command in `.claude/settings.json` and `settings.local.json` through the timer, and keeps a `.wit-bak` backup of each file.
- It leaves hooks that use pipes or `&&` as they are, and says so.

`--dry-run` shows what it would change; `--undo` puts the hook commands back. Restart your Claude Code sessions afterwards, because hooks load when a session starts.

### Commands

| Command | What it does |
|---|---|
| `wit` / `wit serve [--port 4673] [--open]` | The dashboard at http://localhost:4673 |
| `wit report [--range 7d]` | A text summary and the top improvements |
| `wit mcp` | The MCP server (stdio), for Claude and the Claude desktop app |
| `wit init [--dry-run \| --undo]` | Time every hook run |
| `wit ingest` | Read new transcripts now |
| `wit projects` | Every project Claude Code has history for |
| `wit init --pre-push [--undo]` | Opt-in git pre-push hook that runs `npm run verify` |
| `wit guard` | Exit 1 if the staged diff skips tests or removes assertions |

`wit` is `npx github:niiashikwei/wit`, or `node plugins/wit/dist/surfaces/cli.js` in a clone. `--project <dir>` picks the project; the default is the git repository you're in (its main checkout, so worktrees count as one project), else the current folder.

### Tabs

| Tab | What it answers |
|---|---|
| **Status** | Where things stand right now, without asking Claude: what waits on you (questions, plans to approve, go-aheads, a failing sign-in), the background commands, agents, monitors and CI still running with when each should finish (the usual time for the same kind of work, flagged when it runs past it), the sessions at work with their branch and worktree, and what finished in the last six hours. It refreshes every ten seconds. |
| **Health** | One scorecard for the whole cycle: plan, code, review, test, build & CI, deploy, operate and AI efficiency, each good / needs a look / bad / no data, with the numbers and targets behind it and how to turn on a stage with no data. |
| **Delivery** | The four DORA metrics (deploy frequency, lead time for changes, change failure rate, time to restore) with their State of DevOps bands, deploys per week, the lead-time distribution, CI pass rate per workflow, recent deploys with what failed and how fast it was fixed, Claude's cost per deploy, and the local pipeline: the tests, checks and builds Claude ran in the background, by step, with how often each failed and the time those failures cost. |
| **Tests** | The testing pyramid by layer (unit, integration, end-to-end), sized by share so an inverted suite shows. Click a layer for a treemap of its modules, then files, classes and single tests; use the trail to zoom out, or group by feature instead. Every level shows test count, pass/fail/not run, flaky tests, time and line and branch coverage, plus coverage and failures over time and the slowest tests. |
| **Tokens & cost** | New and cached tokens and estimated cost in total, per day by task category (feature, bugfix, test, refactor, docs, review, explore, ops, status, approve), by model, by git branch (feature work costed whole, across prompts, sessions and agents), and for every task: one prompt and everything it set off, with its tools, agents, skills, files and whether you had to correct it. |
| **AI effectiveness** | How much Claude co-writes, how much of that is redone within 14 days compared with everyone else's code, tokens and cost per commit and per line, cache hit rate, the context carried on every reply and what re-reading it costs, the heaviest sessions, how long hooks hold each prompt, corrections, interrupts, permission denials, API errors, quiet turns, compactions, pull requests and tool errors, by task category; how long sessions waited on you and how fast you usually answer; what the main session costs next to its agents; and how often each review agent asks for changes, against its cost. |
| **Quality** | Coverage of the code that changed, test lines per code line (all commits and Claude's), churn hotspots and tool errors. |
| **Resources** | CPU and memory of Claude Code, its MCP servers, hooks and the commands it runs, and Wit itself; the machine's load, memory and free disk; the project's disk footprint (repo, `.git`, dependencies, build output, transcripts, Wit's store); and how long test and build runs take. |
| **Hooks & agents** | The dashboard's original view, below. |

Where the SDLC data comes from, all local unless you opt in:
- **git** (DORA, AI share, rework, hotspots): commits on the main branch, read with `git`. Claude's commits are those with a `Co-Authored-By: Claude` trailer or Claude Code's footer.
- **Test reports** (pyramid, coverage): tests are found in the source (Python, JS/TS, Go, Java/Kotlin, Ruby, Rust, C#) and joined with the reports your test runs already write: JUnit XML, Jest or Vitest JSON, lcov, Cobertura, JaCoCo, coverage.py JSON, Istanbul JSON or Go cover profiles, in their usual paths, in each package of a monorepo, and in the project's worktrees (the newest copy wins). Each new version is kept, so history builds up as you test.
- **Claude Code transcripts** (tasks, tokens, corrections, compactions) and **`ps`** (resources).
- **GitHub, only if you opt in**: CI runs, deployments and `incident` issues through your `gh` CLI, at most every ten minutes.

Optional settings in `.claude/wit.json` (every key optional):

```json
{
  "deploy": "tag:v*",
  "gh": false,
  "failureWindowHours": 72,
  "layers": { "integration": ["tests/integration/**"], "e2e": ["e2e/**"] },
  "features": { "checkout": ["src/checkout/**", "tests/checkout/**"] },
  "coverageReports": ["coverage/lcov.info", { "path": "coverage/int.xml", "layer": "integration" }],
  "testReports": ["build/junit/*.xml"]
}
```

`deploy` is `auto` (the default: release tags such as `v1.2.0` when the project has two or more, else `main`), `main` (each change landing on the main branch, read from the remote's default branch or the local one, whichever is ahead), `tag:v*` (matching tags), `gh-deployments` or `gh-workflow:<name>`. A deploy fails when a revert of what it shipped, a hotfix or rollback, a failed status or an incident follows within `failureWindowHours`.

### Hooks & agents tab

| Section | What it answers |
|---|---|
| **Next improvements** | What to change first: each with its evidence, the fix, minutes saved a week, risk and effort, and a link to the data. |
| **Running now** | Sessions active in the last 10 minutes, what each is running, and the newest hook, skill and agent runs. |
| **Timeline** | One session's hooks, prompt hints, skills and agents in the order they fired, with nested agents under the one that started them. |
| **Coverage** | Every hook, rule, skill and agent defined in the project, your user folder and installed plugins: active, missed, idle or off. |
| **Usage, speed and effect** | Active time in hooks and agents, hook runs and p95, blocks, hints followed, agent runs and tokens, per day. |
| **Work vs orchestration** | Where the tokens went: work, orchestration (agents, messages, skill loads, plans, waiting) and replies, by session, agent type and day, plus the context hooks and skills add (estimates). |
| **Tables** | Hooks, rules, skills, agents and tools, sortable, each with p50, p95, max, outcomes and a drill-down. |

### Use it from Claude

The plugin's `wit` MCP server exposes read-only tools: `wit_overview`, `wit_live`, `wit_items`, `wit_item`, `wit_timeline`, `wit_coverage`, `wit_tokens`, `wit_inventory`, `wit_projects`, and for the SDLC tabs `wit_status`, `wit_health`, `wit_dora`, `wit_tests`, `wit_tasks`, `wit_resources`, `wit_quality`, `wit_ci` (CI critical path, bottlenecks, heat map), `wit_improvements` (scored backlog, guardrails, experiments, savings) and `wit_definitions` (what every metric means; also in [docs/glossary.md](docs/glossary.md)). To add it without the plugin:

```bash
claude mcp add wit -- npx -y github:niiashikwei/wit mcp
```

The same `web/dashboard.html` also runs as a claude.ai artifact in the Claude desktop app, beside your Claude Code session, where it talks to the `wit` MCP server (as `host:wit`) instead of the local web server. Every tab works there too.

### Optional: richer hook data

Hooks can append one JSON line per decision to `~/.claude/wit/logs/<project>/events.jsonl` (`<project>` is the main checkout's path with every other character a dash; `WIT_LOG_DIR` overrides it):

```json
{"ts":"2026-11-03T10:00:00Z","hook":"no-force-push","type":"block","branch":"main","detail":"git push --force"}
```

That turns on per-rule tables (blocks, warnings, overrides, worked-around rate). A gate that notices work done without its skill or agent can write `"detail": "skill deploy: …"` (or `agent reviewer: …`), and Coverage marks that skill or agent as missed. See [docs/wit-data.md](docs/wit-data.md).

## Privacy

**Token optimizer** (R6–R8):
- Metrics are **local only** (`~/.claude/wit/`) and nothing is sent over the network. The daily update check sends nothing about you: it asks Claude Code to refresh Wit's marketplace, as `claude plugin marketplace update` does.
- What's recorded: counts, byte sizes, token totals, tool names, file extensions, and command families from a fixed allowlist (`pytest`, `npm test`… anything else is `other`).
- Paths, sessions and projects are stored as **salted hashes**. The salt is random per machine, so hashes can't be matched elsewhere.
- **Never recorded:** prompts, file contents, paths, full commands, tool outputs.

**The dashboard** (R30–R31) shows what happened in your sessions, so it keeps more, still only on your machine:
- It reads `~/.claude/projects/<your project>*` and your `.claude/` folders, and writes one SQLite file per project to `~/.claude/wit/db/` and keeps hook logs in `~/.claude/wit/logs/`. Data from earlier releases (their app-data folder, `<git dir>` and `.claude/` log folders) is copied there once, the first time it's needed; the old folders are left for you to delete.
- Commands and hook output are cut to short excerpts, with anything that looks like a secret masked. Prompt text is kept only as a short excerpt, for the Running now panel. Agents' message bodies are never stored, only their verdicts.
- Resource sampling reads `ps` command lines only to tell Claude Code's processes apart; only the process group's totals are stored.
- The web server listens on 127.0.0.1 only and refuses requests not addressed to localhost. Nothing is sent anywhere, unless you set `"gh": true`, and then only through your own `gh` CLI (R37). Delete the `.db` file to forget a project; the next run rebuilds it from the transcripts still on disk.

## Controls

| Setting | Effect |
|---|---|
| `WIT_GUARD=off\|warn\|nudge` (env) | Override the guard mode for a shell |
| `WIT_METRICS=off` (env) | Record nothing |
| `WIT_UPDATE_CHECK=off` (env), `"update": {"check": false}` in `tuning.json` | No daily update check |
| `WIT_AUTO_UPDATE=on\|off` (env), `/wit:update auto` | Update Wit on its own when a new version is out |
| `"pinned": true` in `tuning.json` | Freeze auto-tuning; the tuner only proposes |
| `rm -rf ~/.claude/wit` | Forget all of Wit's data |
| `WIT_HOME`, `WIT_DB`, `WIT_LOG_DIR`, `WIT_PROJECT`, `WIT_PORT` (env) | Wit's data home (default `~/.claude/wit`); one store file; the hook log folder; which project it watches; the dashboard's port. The variables' names from earlier releases still work for one release. |

## Testing

Requirements live in [REQUIREMENTS.md](REQUIREMENTS.md), by domain with stable IDs (`HOOK-*`, `QUAL-*`, `UI-*`, `PKG-*`, …). Every test is tagged with the requirements it verifies, and the build fails if any requirement is untested.

| Suite (`plugins/wit/test/`) | Covers |
|---|---|
| `hooks.test.ts` | Session brief, read guard, nudge escape hatch, guard modes, bash hints (R1–R5) |
| `privacy.test.ts` | No paths/contents/commands/prompts recorded, salted hashes, opt-out, no network imports in the hooks (R6–R8) |
| `tuner.test.ts` | Self-tuning rules and bounds, history, pinning, dry-run, transcript summary, learned tips, storage limits (R9–R12, R18, R22) |
| `savings.test.ts`, `audit.test.ts` | Savings accounting and display, `wit tokens`, `wit audit` (R13–R16) |
| `robustness.test.ts`, `edges.test.ts` | Malformed input, unwritable or corrupt data, unreadable files, boundaries (R17 and others) |
| `perf.test.ts` | Hook latency p50/p95 of the built runner, huge files, full-history tuning (R19–R20) |
| `packaging.test.ts` | Manifests, hook wiring, agent/skill frontmatter, Wit MCP wiring, dist/ parity (R21, R34) |
| `update.test.ts` | The daily update check, the session-start notice, `/wit:update` and automatic updates (R70–R72) |
| the other `*.test.ts` | Wit ingest, metrics, improvements, tokens, MCP, privacy, init, CLI, server (R23–R34), and the SDLC collectors, metrics and dashboard views (R35–R45), long-running and orchestrating sessions, the Status tab, how work flows and what the DFH audit corrected (R46–R69) |
| `traceability.test.ts` | Every requirement has a test; every test is tagged `// @req` with known IDs (R74) |

The hook tests run the hooks exactly as Claude Code does (a fresh `node` process with JSON on stdin) against an isolated data directory.

### Verify locally (there is no CI)

Wit has no hosted CI: every check runs on your machine, and an opt-in git hook can run them before each push.

```bash
npm install
npm run verify          # everything below; must pass before you push
npm run hooks:install   # opt-in: a git pre-push hook that runs `npm run verify` (same as `wit init --pre-push`)
npm run hooks:uninstall # removes only Wit's part of the pre-push hook (`wit init --pre-push --undo`)
npm run trace           # the requirement ↔ test matrix
```

`npm run verify` (an alias of `npm run check`) typechecks Wit; runs its tests (`node --test`, no network) with a **100% line, branch and function coverage gate** over the hooks, server, collectors, metrics and the dashboard's modules; runs the performance budgets again on their own, uninstrumented; checks every requirement has a test; rebuilds and checks that the committed `plugins/wit/dist/`, `web/dashboard.html` and `docs/glossary.md` match their sources; and runs the headless Chrome smoke and axe-core accessibility tests (skipped with a message when no Chrome is installed; set `CHROME_PATH`). The test run also writes `coverage/lcov.info` and `coverage/junit.xml`, so Wit's own Quality view shows its pyramid. `dist/` and the page are committed so `npx` and the plugin run without a build; after changing `src/` or `web/src/`, run `npm run build`.

The pre-push hook is a marked block in `.git/hooks/pre-push` (or `core.hooksPath`): installing twice changes nothing, it sits beside any hook already there, and `git push --no-verify` skips it once.

**Guard against weakened tests (opt-in).** `wit guard` (or `npm run guard`) reads the staged diff (`git diff --cached`) and exits 1, listing each file and line, when a test was skipped or disabled (`it.skip`, `xit`, `@Disabled`, `{ skip: true }`, …) or an assertion was removed from a test file; it exits 0 otherwise. To run it on every commit, add `npx wit guard` (or `node plugins/wit/dist/surfaces/cli.js guard`) to `.git/hooks/pre-commit`.

Measured on an Apple Silicon Mac: every hook p95 ≤ ~40 ms (p50 ~30 ms, mostly Node startup), also with a full 20k-event history; under 50 ms to guard a 50 MB file; the tuner takes ~70 ms over a full 20k-line metrics file. The budget is 60 ms (`WIT_PERF_BUDGET_MS` relaxes it on slow machines). Each measurement runs the built runner alone after warm-up runs, nets out machine-wide slowdowns against a paired bare `node` start (time the hook itself adds still counts in full), and one over budget is measured once more before failing, so a busy machine doesn't fail a fast hook but a slow one still fails. Only when the machine is overloaded (1-minute load above twice the core count) is a result still over budget reported as a skip with its numbers, never a pass; rerun `npm run test:perf` when it is quieter.

## Docs

- [docs/wit-analysis.md](docs/wit-analysis.md): how Wit works, the audit of the version it grew from, and what was fixed
- [docs/wit-competitors.md](docs/wit-competitors.md): other tools in this space and where Wit fits
- [docs/wit-data.md](docs/wit-data.md): data sources, formats, what counts as orchestration, and the metrics' definitions

## Contributing

Issues and PRs welcome. Run both test suites before opening a PR. Keep the token optimizer's privacy contract intact (new metrics may record numbers, tool names and salted hashes only), and keep Wit local and read-only.

## License

[MIT](LICENSE)
