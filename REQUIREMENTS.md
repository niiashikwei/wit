# Wit requirements

Wit is a Claude Code plugin that cuts wasted tokens (the **token optimizer**: hooks, tuner, statusline and audit) and shows how the project is delivered and what it costs (the **dashboard**, a live local web page).

Requirements are grouped by domain. Each domain has an ID prefix:

- **HOOK**: what the token optimizer's hooks do in a session
- **PRIV**: what Wit records, and what it never records or sends
- **TUNE**: how the background tuner adjusts the hooks
- **SAVE**: how saved tokens and hours are counted
- **DATA**: where Wit reads data from and how the store stays correct
- **PROD**: the AI coding products Wit reads (Claude Code, Codex, Gemini CLI, Aider, Copilot, Cursor), each through one adapter port
- **PRICE**: the price book: what each vendor's model usage costs
- **INV**: what a project has set up, including which AI products it uses and where
- **TIME**: what changed in the toolset, and when
- **CMP**: the one compare engine behind every verdict: experiments, practices, Actions and product against product
- **FLOW**: delivery speed and where work waits
- **CI**: where continuous-integration time goes
- **QUAL**: tests, coverage and AI-written code quality
- **COST**: where tokens and money go
- **PRAC**: the working practices you can switch on, and how well they work with and without
- **IMPR**: the ranked list of improvements and experiments
- **TARGET**: your targets: what "good" means for this project, and how close it is
- **BUD**: what Wit itself spends, and a budget for it
- **SNAP**: `wit export`, the offline snapshot page
- **DISC**: Discover and Scan: what the project could use, and Recommendations
- **TRIAL**: trials of a tool Discover suggests, judged before and after
- **BENCH**: benchmarks of arms (product, model, files) on your own tasks
- **COACH**: the Prompt Coach: scoring, coaching and starting fresh
- **MODEL**: model fit: whether each prompt ran on the right model
- **ACT**: Actions: findings turned into what to do next, applied, undone and measured
- **ROUTE**: the opt-in model router: sending each prompt to the cheapest model that can do it, and what that saved
- **UI**: the dashboard, CLI and MCP tools
- **DEF**: the metric definitions registry
- **PKG**: packaging and repository rules
- **PERF**: speed budgets and storage limits
- **UPD**: self-update

An ID is the prefix plus a number (`HOOK-3`). IDs are stable and never reused. Every test in `plugins/wit/test/*.test.ts` has a `// @req ID …` line directly above its `test(`. `traceability.test.ts` fails the build when a requirement has no test, a test names an unknown ID, or a test has no tag. `npm run trace` prints the requirement-to-test matrix. The old R1–R88 IDs are mapped in [docs/requirements-map.md](docs/requirements-map.md); metric terms are explained in [docs/glossary.md](docs/glossary.md).

## Hooks: context shaping and the read guard (HOOK)

What the token optimizer's hooks do inside a session.

| ID | Requirement |
|---|---|
| HOOK-1 | At session start, Wit adds a short token-etiquette brief (≤ 1,200 chars), up to 3 learned tips, and a warning when the project's CLAUDE.md is longer than the configured line limit. |
| HOOK-2 | Reads of small files, and ranged reads (`offset`/`limit`) of any file, pass silently. A full read of a file over the line threshold triggers the read guard. Binary, notebook and image files are never guarded. |
| HOOK-3 | In `nudge` mode (a nudge is a one-time denial with advice), the guard denies the first full read of a large file in a session and **always allows** the retry, so it can never block work. |
| HOOK-4 | The guard mode is `off`, `warn` (default) or `nudge`. It is set in `tuning.json` and can be overridden per shell with `WIT_GUARD`. `off` turns the guard off. |
| HOOK-5 | Bash hints fire only for command families learned to be noisy, and not when the command already limits output (`-q`, `\| tail`, `\| head`). Hints never deny. |
| HOOK-6 | Hooks never break a session: on malformed input, missing files or an unwritable data directory they exit 0 and print nothing. |

## Privacy (PRIV)

What Wit records, and what it never records or sends.

| ID | Requirement |
|---|---|
| PRIV-1 | Token optimizer metrics never contain file paths, file contents, prompts, full commands or tool output. Paths, sessions and projects are stored as salted hashes; the salt is random per machine and stored with `0600` permissions. Command families come from a fixed allowlist; anything else is recorded as `other`. Tool names (built-in and MCP, e.g. `mcp__server__tool`) are recorded so tips can name heavy tools, but their inputs never are. |
| PRIV-2 | With `WIT_METRICS=off`, Wit records nothing. |
| PRIV-3 | The token optimizer makes no network calls: no hooks module (`src/hooks/`) imports a networking module, and `child_process` is used only to start the background tuner and Claude Code's own `claude plugin` commands. |
| PRIV-4 | Wit stores commands and hook output only as short excerpts with secret-like strings masked (including mysql-style `-p` passwords; other `-p` flags stay readable). Your prompts are stored in full (up to 8 KB each) with secrets masked, only in the local per-project store, never in metrics, logs or hook output (the one exception is the opt-in router's own log, ROUTE-9), and you can delete them (COACH-7); every other view shows them as 160-character excerpts. An agent's message bodies are never stored, only its verdict. The store is local: one SQLite file per project. |
| PRIV-5 | Wit makes no outbound network calls of its own except Scan (DISC-5), and only when you ask for one (`wit scan` or the page's button). Scan's one network module (`src/collect/scan/net.ts`, which no hook can import and the only module that calls `fetch`) makes HTTPS GET requests only to registry.modelcontextprotocol.io, registry.npmjs.org, api.npmjs.org and api.github.com, with no credentials or cookies, no redirects, a generic user agent and a 10-second timeout; it sends Wit's own fixed topic words and public package and repository names, never anything from the project; its answers are cached for 7 days and it makes at most 30 GitHub lookups a scan. Otherwise its only network access is the `gh` CLI, only when the project opts in (DATA-4), and your own `claude` CLI, only when you ask the Coach's judge about one prompt (COACH-8) or run a benchmark (BENCH-4), plus the opt-in model router's one call per prompt to Haiku while it is switched on (ROUTE-1, ROUTE-9). Its web server binds to 127.0.0.1 and rejects requests not addressed to localhost (blocking DNS rebinding). |
| PRIV-6 | The local server answers 400 to any request (a read, the stream or a change) whose `project` isn't an existing folder given as an absolute path; an empty or missing one means the project the server was started for. |
| PRIV-7 | The test suite never reads or writes the account's real `~/.claude`: a preload (`test/setup.ts`) points `HOME`, `WIT_HOME` and `CLAUDE_CONFIG_DIR` at one throwaway folder, and under the test runner `witHome()` and `claudeHome()` throw if a path inside the real folder is asked for. |

## Self-tuning (TUNE)

How the background tuner adjusts the hooks based on what happened.

| ID | Requirement |
|---|---|
| TUNE-1 | The tuner adjusts the read guard from outcomes. It moves `warn`→`nudge` when large full reads persist (≥ 2 per session over ≥ 5 sessions). It loosens the threshold ×1.25 when > 40% of nudges are overridden, falls back to `warn` above 60%, and tightens ×0.9 below 10%. The threshold stays within 400–4000 lines, and changes need ≥ 8 nudges of evidence. |
| TUNE-2 | The tuner marks a Bash family noisy after ≥ 3 samples averaging > `noisy_bytes`, and unmarks families that become quiet. |
| TUNE-3 | Every tuning change is logged in `history` with a reason (at most 50 entries). `pinned: true` freezes settings (savings still update). `--dry-run` writes nothing. |
| TUNE-4 | The tuner regenerates up to 4 learned tips from metrics, for: a tool producing > 40% of output bytes, an MCP tool averaging > 10 KB per call (≥ 3 calls), a cache hit rate < 50% (≥ 3 sessions), > 85% of output on Opus, and > 0.5 compactions per session. |
| TUNE-5 | The tuner summarizes each finished session's token usage from its transcript, reading numbers only and counting each message ID once. |

## Savings (SAVE)

How saved tokens and developer hours are counted and shown.

| ID | Requirement |
|---|---|
| SAVE-1 | Savings count only when advice was followed: an accepted nudge (full file size minus the ranged read actually done) and a heeded Bash hint (learned average minus actual output). Overridden nudges and negative differences count as zero. |
| SAVE-2 | Savings are shown at session start (last session and 30-day total), live in the statusline, and in the `/token-audit` report. |
| SAVE-3 | Token savings are shown next to developer hours saved. Only adopted CI experiments count: seconds saved per run × runs per week since the change, shown per week and in total. |

## Data home and ingest (DATA)

Where Wit reads its data from, and how it keeps the local store correct.

| ID | Requirement |
|---|---|
| DATA-1 | Wit reads only files Claude Code already writes (session and subagent transcripts, the `.claude/` setup, optional hook logs), so it works for any project in any language with nothing installed in the project. Ingest is incremental and idempotent (re-reading changes nothing): a half-written line waits, a shorter file is re-read from the start, a character split across reads is kept, a finished run stays finished, and each reply's tokens count once however many lines it spans. |
| DATA-2 | Hooks are named after their script. Their runs, time, verdicts, blocks and overrides come from the hook timing log (`runs.jsonl`) and decision log (`events.jsonl`) when present, else from transcripts. One hook's timing log does not hide another hook's transcript records, and a session's rule table counts only that session's blocks. |
| DATA-3 | Wit reads git history by running `git` directly (never a shell): commits reachable from the main branch with their files and line counts, which landed on main, whether Claude co-authored them (Co-Authored-By trailer or Claude Code footer), and what they revert. Reading is incremental and restarts when history is rewritten. Optional `.claude/wit.json` settings are validated; unknown keys and wrongly shaped values fall back to defaults. |
| DATA-4 | GitHub data (CI runs, deployments, incident issues) is read through the `gh` CLI only when `.claude/wit.json` sets `"gh": true`, at most every ten minutes. When off, no `gh` process runs; a missing or signed-out `gh` is skipped silently. |
| DATA-5 | Test results and coverage are read from report files that test runs leave (JUnit XML, lcov, Cobertura, JaCoCo, coverage.py JSON, Istanbul JSON, Go cover profiles), in the usual output paths or configured ones. Each version of a report is stored once, by content hash, with a bounded history. |
| DATA-6 | Resource use is sampled from `ps` and the OS: CPU and memory of Claude Code, its MCP servers, hooks, other commands and Wit itself, plus machine load, memory and free disk. Command lines are read only to tell processes apart and are never stored. The project's disk footprint is measured at most every ten minutes. Samples older than a week are averaged to one per hour and deleted after 90 days. Test and build commands Claude ran are timed. |
| DATA-7 | A session that moved between worktrees has a copy of its transcript in each worktree's folder. Wit reads only the largest copy of each session's and agent's transcript, so every line is read and counted once. Agent meta files are read after all transcripts. |
| DATA-8 | From transcripts, Wit reads: Stop and SubagentStop hooks from their summary lines (each command's time, and whether it failed or stopped the turn); failed API calls the session retried; turns where Claude worked too long without replying; and pull requests a session opened or worked on (one row each, with first and last seen times). |
| DATA-9 | Reports are also found in monorepo packages (the folders named by `package.json` `workspaces`, else apps, packages, libs, services, modules and crates) and in worktrees under `.claude/worktrees` (the 20 most recently changed); the newest copy of each report path wins. Paths in reports are mapped to the project: absolute paths become relative (a worktree path counts as the project's), and package-relative paths are joined to the package. Jest and Vitest JSON results are read too. |
| DATA-10 | From transcripts, Wit reads: each session's given name; work started to run on its own (background commands, agents, monitors) with its task id; notices that it finished, failed, was stopped or reported an event; and what Claude asked the person (a question, a plan to approve, or a go-ahead, and whether the session stops until answered). A question or plan is answered by its result; a go-ahead by the person's next prompt. |
| DATA-11 | A Bash command counts as a test or build run only when one of its commands actually runs one. Heredoc bodies and quoted text are ignored (except text quoted after `-c`), as are commands that read, search or edit text (sed, cat, grep, echo, git and similar). |
| DATA-12 | Generated files (lockfiles, generated database types, snapshots, minified bundles, protobuf and other generated code, `generated/`, `dist/` and `build/` folders, and anything marked `linguist-generated` in `.gitattributes`) are excluded from rework, churn hotspots, the test-to-code ratio and coverage of changed code. |

## AI products (PROD)

Wit reads every AI coding product a project uses, not only Claude Code, into one store.

| ID | Requirement |
|---|---|
| PROD-1 | Each AI coding product is one adapter behind a single Product port, listed in one registry with Claude Code first. A refresh reads every product in the registry for the project, each told the project folder and the user's home folder; whether a product needs the home folder is its own capability (Claude Code and Aider don't), never a check on its name. Adding a product is adding one adapter. |
| PROD-2 | Every usage row, tool run and prompt in the store records the product that wrote it (`claude-code` by default). Adding the column raised the store version, so an older store is read again from the source logs. |
| PROD-3 | Codex: the rollouts in `~/.codex/sessions` and `archived_sessions` (or `CODEX_HOME`) whose working folder is the project or inside it, with their prompts, replies' tokens (cached input apart), tool calls and their outcomes; a subagent's or reviewer's rollout counts in its parent's session. |
| PROD-4 | Gemini CLI: the chats filed under the sha256 of the project's folder in `~/.gemini/tmp/<hash>/chats/`, with their prompts, replies' tokens (cached input apart, thoughts as output) and tool calls. |
| PROD-5 | Aider: the project's `.aider.chat.history.md`, with each session's model, prompts, replies' tokens and edits, in order, so reading it again changes nothing. |
| PROD-6 | GitHub Copilot: the chats VS Code (and Insiders, VSCodium) keeps for a workspace whose folder is the project or inside it. |
| PROD-7 | Cursor: the conversations a project's workspace lists, read from Cursor's databases opened read-only; a database Cursor holds locked is read on a later refresh. |
| PROD-8 | Every product adapter keeps the same promises, checked by one shared contract suite: every source it names exists, a log has a parser and a document a mark, parsers never throw and give nothing for junk, a project with no activity has no sources, and reading a project it has no data for reads nothing. |
| PROD-9 | One set of rules says what a file or command is (source, test, a test run and whether it failed, the files a shell command or patch writes), shared by the product adapters, git, quality, the testing pyramid (which then sorts tests into unit, integration and end-to-end), task categories, the test guardrails and the practices; no other module keeps its own rule for what a test file is. |
| PROD-10 | A product's log is read on from where the last read stopped; a document it rewrites is read whole only when it changed, and reading it again counts nothing twice. Each event becomes Wit's own rows tagged with the product. Each product's data is looked for where it keeps it on macOS, Windows and Linux. |
| PROD-11 | A commit is AI-written when any AI product co-wrote it (a Co-Authored-By trailer naming Claude, Copilot, Cursor, Codex, Gemini, Windsurf or Aider, Claude Code's footer, or Aider's author mark). Each commit records which products co-wrote it and whether it touches tests. |
| PROD-12 | For a range, each product's sessions, prompts, replies, tokens and cost, the costliest first. Cost is marked approximate when a reply was priced as its family; unpriced tokens are counted apart; a product that records no tokens or prices shows none, never 0. |
| PROD-13 | The product lens: `product` in a scope keeps only that AI product's sessions, prompts, replies and runs (tasks, tokens, items, tools), so Cost and Setup can be read for one product; views not split by product say so. |

## Inventory (INV)

What a project has set up, wherever it comes from.

| ID | Requirement |
|---|---|
| INV-1 | Wit detects the AI products a project uses (Claude Code, Cursor, Windsurf, Codex, Gemini CLI, Aider, Copilot) from the files they leave in the project and the user's home folder. A product is set up in the project when the project has its files, else in the user's home only; its rule files' size (about four characters a token) is what it adds to every session. |
| INV-2 | The toolset (hooks, skills and agents with where each is defined, and the AI products detected) is snapshotted only when it changed: by an async SessionStart hook in every session (it starts `wit snapshot` detached and returns at once, so it never blocks the session and fails silently; a sub-folder or worktree counts as its repository's main checkout), and when the dashboard opens a project and whenever it re-reads the setup, which catches changes made mid-session. Snapshots are kept through store rebuilds. |
| INV-3 | One ranking across products: the most used tools, skills, agents, hooks and MCP servers in a range (an MCP server's tools count as the server), each with the products that used it, its uses and when last used (`wit_products.ranking`). |

## What changed (TIME)

One timeline of changes to the toolset and the way of working.

| ID | Requirement |
|---|---|
| TIME-1 | The timeline lists what was added, updated (with the version change, `?` when unknown) or removed between snapshots, and when each skill, agent, MCP server and AI product was first used, newest first; the same change twice in a day is one event. The first snapshot starts the history and adds no events. |
| TIME-2 | The tuner's changes to the hooks (with their reasons) and the practices switched on join the same timeline. |
| TIME-3 | `wit_what_changed` (read-only, also over MCP and in the snapshot) returns the timeline, newest first, at most 200 events, optionally only the last n days; the dashboard's Setup shows it, and each change opens a before/after comparison (CMP-8). |

## Compare engine (CMP)

One engine decides every "did it differ" question in Wit.

| ID | Requirement |
|---|---|
| CMP-1 | Each side of a comparison is a set of units (a session, a task, a run), each a numerator and a denominator; the metric is their ratio of sums (a mean when every denominator is 1). B − A gets a 90% percentile-bootstrap interval (1,000 resamples) from a seeded generator, and B / A one too; a unit with nothing to count drops out, and a side with fewer than the minimum units (5 unless the caller asks for more) gets no interval. |
| CMP-2 | The verdict uses Wit's labels: Too early without an interval; Helping or Hurting (by which way is better) only when the interval clears zero and the difference is at least the smallest worth calling one (2 points for a rate, else 5% of A, and never under the caller's minimum); otherwise No difference, marked unclear when the interval spans zero but not only small differences. |
| CMP-3 | Every verdict carries its known confounders; a before/after comparison always names that the periods differ. |
| CMP-4 | Property-tested: the interval always holds the point estimate, a verdict of Helping or Hurting always has a difference of at least the threshold and an interval clear of zero, and the same data and seed always give the same result. |
| CMP-5 | One product's work can be compared with another's over a range. The units are sessions and commits, but no metric is per session (cost per session swings with the mix of short and long sessions): per prompt, cost (priced sessions only) and tokens; per call, the share of input served from cache and the share of tool calls that fail; per commit, from each product's commits by its co-author trailers (`commits.products`), code files per commit, commits that include tests and commits later reverted. Each metric has its verdict; the overall verdict is Helping or Hurting only when every decided metric agrees, else No difference (marked mixed when some are better and some worse). Confounders list sessions leaning to different ends of the range, a different model mix, sessions of different size, and different kinds of work. |
| CMP-6 | Experiments (IMPR-4), practice arms (PRAC-8) and Actions measuring (ACT-8) are judged by this engine alone; there is no other significance test. |
| CMP-7 | Sessions and commits since a moment are compared with the same span before it (across products, or one product's), on the same metrics and verdict rule as CMP-5, always naming that the periods differ. `wit_compare` and `wit compare` ask for either a product pair (by default the two busiest in the range) or a moment (`at`, a date or epoch ms). |
| CMP-8 | The dashboard's Compare drawer (not a view) opens from a metric's Why?, the scope bar, ⌘K ("compare Claude vs Codex", "before/after enabling X") and What changed; its question is kept in the URL; it shows the verdict with each metric's interval, the confounders, the mixed flag, and says plainly when it is too early. |
| CMP-9 | Sessions in a range that used a tool (a skill, an agent or an MCP server, its tools counted as the server) can be compared with sessions that didn't, on the per-prompt and per-call metrics of CMP-5 (commits have no tools of their own), naming that a tool is picked for the task. `wit_compare` takes `tool` (default the tool with the most sessions on its thinner side), lists the tools that can be compared (used in some sessions but not all), and `wit compare --tool <id>` and the Compare drawer's "With / without a tool" ask the same. |
| CMP-10 | A unit can name its cluster (a session): units of one cluster are resampled together, the minimum counts clusters, and a caller can ask for a minimum of units as well, so thirty tasks of one session are one piece of evidence, not thirty. Each side reports its units and its clusters. |

## Price book (PRICE)

What model usage costs, for every vendor Wit reads.

| ID | Requirement |
|---|---|
| PRICE-1 | Wit prices Anthropic, OpenAI and Google models from list prices per million tokens. A model id matches an entry it starts with unless what follows is a newer version (a digit or a dot); a partner cloud's prefix is dropped. OpenAI and Google cache writes cost the input rate. |
| PRICE-2 | A model with no entry of its own is priced as its family's entry (Opus, Sonnet, Haiku, Fable, GPT-5, o-series, Gemini Pro, Flash and Flash-Lite) and marked approximate, so totals that include it are shown with `≈`. |
| PRICE-3 | Usage of a model with no price (unknown or synthetic) is never counted as $0: its tokens are totalled apart as unpriced. |
| PRICE-4 | `prices.json` in Wit's data home (`~/.claude/wit/prices.json`) adds or overrides prices per model, in dollars per million tokens; input and output are required, cache rates left out follow Anthropic's multiples, and anything malformed is ignored. |

## Flow and delivery (FLOW)

How fast work moves from idea to production, and where it waits.

| ID | Requirement |
|---|---|
| FLOW-1 | Wit shows the four DORA metrics (industry delivery measures: deployment frequency, lead time for changes, change failure rate, time to restore) with their State of DevOps bands and a weekly trend. A deploy is, as configured, each change landing on main, matching tags, GitHub deployments or a GitHub workflow. A deploy fails when, within the failure window, it is followed by a revert of what it shipped, a hotfix or rollback, a failed status or an incident. |
| FLOW-2 | The main branch is the remote's default (`origin/HEAD`), else main, master or trunk, read from whichever of the local and remote copies is ahead. The deploy rule defaults to `auto`: release tags (v1.2, 1.2.3, release-4) when the project has two or more, else each change landing on main. A rule set in `.claude/wit.json` is kept, and the Delivery tab says when the rule was picked automatically. |
| FLOW-3 | Time that hooks hold up work (UserPromptSubmit, PreToolUse, PermissionRequest, Stop and SubagentStop hooks) is totalled and shown per prompt, graded against 10 and 30 seconds. |
| FLOW-4 | A Status tab (first in the dashboard) and a `wit_status` tool show where things stand without asking Claude: what waits on the person (newest unanswered ask per session, and sessions whose API calls are failing), oldest first; work running on its own with its expected finish (median of earlier completed runs of the same kind, overdue past their 90th percentile, no estimate with fewer than two runs); monitors with their newest event (stopped after 30 minutes); foreground agents still writing; CI still running; sessions active in the last day with state (waiting, working, idle), branch, worktree and last prompt; and what finished in the last six hours. The tab refreshes every ten seconds while open. |
| FLOW-5 | Wit measures how long sessions sat stopped waiting on the person. Each blocking ask lasts from the question or plan until its answer, or from a go-ahead until the next prompt. Wit reports the total, median and 90th-percentile wait, the longest, and how many waited over 15 minutes. When three or more waited that long and the 90th percentile exceeds it, an improvement suggests notifications and batching questions. The AI tab shows time waited and usual time to answer. |
| FLOW-6 | Wit keeps each background shell command with its description and names the step by its script or tool and subcommand (`bash scripts/ship.sh full --fast` is "ship.sh full"). Commands that only wait or look (poll loops, sleeps, tail) are not steps. Over the DORA range, the Delivery tab's local pipeline shows background runs, the share that failed (runs stopped by hand count as neither), time spent on failed runs, and per step: runs, failures, stops, usual time and time lost, most failures first. A step failing three or more times and in at least a fifth of its runs raises an improvement (at most three). |
| FLOW-7 | The Delivery tab shows Claude cost per deploy over the DORA range: all usage in the range divided by its deploys, or nothing when there were no deploys. |
| FLOW-8 | The Review stage counts a change as reviewed if it landed by either route: a merge commit or squash-merged pull request (subject ending in its number, like "(#12)"), or a review agent's approval. Landed commits within ten minutes of each other count as one landing (a rebased or cherry-picked batch). The agent metric is approvals ÷ landings, capped at 100%, and shows only when a review agent approved something. The stage uses the better of the two. |

## CI analysis (CI)

Where continuous-integration (CI) time goes.

| ID | Requirement |
|---|---|
| CI-1 | With GitHub on (DATA-4), each finished workflow run attempt's jobs are fetched once through `gh api …/actions/runs/{id}/attempts/{n}/jobs` (pages of 100) and stored. Jobs that never started or haven't finished are skipped. At most 40 run attempts are fetched per read (newest first). A failed fetch is not marked read, so it is retried next time. |
| CI-2 | Each CI job maps to a pipeline stage (install, build, lint, typecheck, unit, integration, e2e, security, deploy, other) by common job names. `"ciStages"` in `.claude/wit.json` (job name → stage) overrides the built-in rules. |
| CI-3 | Each CI run attempt's critical path is the chain of jobs someone waited on: start from the last job to finish, then repeatedly step back to the job that finished most recently before the current one started. Waits for a runner (gaps over one second, and the wait before the first job) count as queue time. Skipped jobs are ignored. |
| CI-4 | CI stages are ranked by critical-path minutes per week, with their share of the critical path and a trend (rising or falling when the window's second half differs from its first by more than 10%). |
| CI-5 | A heat map shows each stage's critical-path minutes per day (or per week, starting Monday), one row per stage, hottest first. |
| CI-6 | `wit_ci` returns the critical paths, bottlenecks, heat map and recent runs. `wit_improvements` returns the scored backlog, guardrails, experiments and savings. Both are available over MCP, and the Delivery tab shows the CI critical path and bottlenecks. |

## Quality (QUAL)

Whether tests, coverage and AI-written code are holding up.

| ID | Requirement |
|---|---|
| QUAL-1 | The testing pyramid lists every test found in source (Python, JS/TS, Go, Java/Kotlin, Ruby, Rust, C#) with its latest result. Tests are classed as unit, integration or end-to-end by configured globs, then by convention, and grouped by layer → module → file → class → test, or by feature (configured globs, requirement tags, else module). Every level shows test count, results, flaky tests, time, and coverage of the code its tests target, naming which coverage it is. |
| QUAL-2 | Quality and AI effectiveness metrics: AI co-authored share of commits and lines, AI lines redone within 30 days versus everyone else's (the one rework window, shared with SOLID's survival proxy, PRAC-15), tokens and cost per AI commit and line, cache hit rate, corrections, interrupts, permission denials, compactions, tool error rate, test-to-code ratio, churn hotspots and coverage of changed code. |
| QUAL-3 | The health scorecard grades each SDLC stage (plan, code, review, test, build and CI, deploy, operate, AI efficiency) as good, needs a look, bad or no data, using its worst measured metric. It shows each metric's target and explains how to enable a stage with no data. Tests that never ran count as no data. |
| QUAL-4 | `npm run verify` (run locally; there is no CI) fails when unit-test coverage of the Node code (hooks, server, collectors, metrics and dashboard modules) drops below 100% of lines, branches or functions. Coverage-ignore comments are used only on truly unreachable lines, each with a reason. |
| QUAL-5 | A test is flaky when it both passed and failed on the same commit (reports are tagged with the commit checked out when read). Results with no commit fall back to "had more than one outcome". Skips don't count. There is only one flaky definition. |
| QUAL-6 | Guardrails based on test-report history: line or branch coverage may not drop by more than 0.1 points, and the test count may not fall unless the change declares that many exact duplicates. Unmeasured values are not judged. |
| QUAL-7 | In a unified diff, each line in a test file that skips or disables a test, or removes an assertion, fails a guardrail, reported with its file and text. |
| QUAL-8 | For each review agent (an agent type with "review" in its name), Wit shows runs, approvals, change requests, runs with no verdict, catch rate (change requests ÷ verdicts), cost and cost per change request. A reviewer that approved all of ten or more verdicts raises an improvement. The AI tab lists reviewers with the overall catch rate. |
| QUAL-9 | `wit guard` checks the staged diff (`git diff --cached`) with the QUAL-7 guardrail. It exits 1 and lists each offending file and line when tests were skipped or assertions removed, 0 otherwise, and 2 when no diff can be read. It is opt-in (run by hand or from a git hook). |
| QUAL-10 | Every table in the store schema is either dropped and re-read on a version bump (`TABLES`) or deliberately kept because it cannot be re-read (`KEPT`: the Coach's reset point and the inventory snapshots), never both and never neither; a test over the schema fails when a new table is in neither list, and proves a rebuild drops the first kind and keeps the second. |

## Tokens and cost (COST)

Where tokens and money go.

| ID | Requirement |
|---|---|
| COST-1 | `wit tokens` summarizes sessions, cache hit rate, tool output sizes, guard outcomes, savings and tuning history, and works when there is no data. |
| COST-2 | Tokens are split into work, orchestration (coordination tools, and commands that only look or wait) and replies; by session (its own separate from its agents'), by agent type (nested agents under the type that started them) and per day. Hook context is estimated as output chars ÷ 4 and skill context as loads × SKILL.md size ÷ 4, both labelled as estimates. |
| COST-3 | A task is one prompt plus everything until the next prompt in its session, including its agents. Each task gets a category (feature, bugfix, test, refactor, docs, review, explore, ops, chore, status, approve, interrupt), new and cached tokens, an estimated cost from list prices (cache writes and reads priced separately), time, tool calls, errors, and whether the next prompt corrected it. Totals are given by category, model and day. |
| COST-4 | Every reply re-reads the whole conversation, so Wit measures context carried per reply (by session and in total) and what re-reading it costs, including its share of the bill. The health scorecard's AI stage is graded on context per reply (≤ 150k tokens good, ≤ 300k needs a look), not on compactions, which shrink it. Sessions averaging over 200k tokens per reply with 50 or more replies are listed, highest cache-read cost first, and raise one improvement to start fresh sessions sooner. The AI tab shows these with API errors, quiet turns and pull requests. |
| COST-5 | Task categories include status (asking where things stand) and approve (a go-ahead or an answer). A go-ahead whose task edited files is categorised by those edits. |
| COST-6 | Cost is summed per git branch across sessions and the agents they started (each reply records its branch), most expensive first, with replies, new and cached tokens and sessions. Replies with no branch are shown as such. |
| COST-7 | For sessions that started agents, Wit shows each session's main-thread cost beside its agents' cost (an agent reply is one recorded with an agent id or in the agent's own transcript), with the main thread's share overall and per session. The AI tab shows the share and a table of sessions. |
| COST-8 | Wit keeps Claude Code's own running cost total per session (its highest value). For sessions active in the range, the AI tab shows it over the session's whole life, beside Wit's token-based estimate for the same main threads (Claude Code's total excludes agents with their own transcript). A compaction summary is not counted as a prompt. A folder the disk footprint could not size in time shows as unsized, not zero, and is retried a day later. |
| COST-9 | Wit groups main-session replies (not agents') by context size (under 100k, 100–200k, 200–400k, 400–800k, over 800k tokens) with each band's replies and cost. It prices cache reads spent on context above 200k as what starting fresh or compacting sooner would have saved, with its share of main-session cost. The heavy-context improvement quotes that figure. |
| COST-10 | Wit counts main-session calls that only watch CI or a pull request (`gh run/pr/workflow` watch, view, checks, list or status; `gh api` on check runs, workflow runs, statuses or pulls; poll loops starting with sleep, until or while; Monitor, ScheduleWakeup, TaskOutput and PR tools), grouped by kind. Each is costed as the next main-session reply (the context re-read). Twenty or more such calls costing $5 or more raise an improvement to hand watching to a background command or a cheap agent. |
| COST-11 | Wit reads how many of each reply's cache writes went to the 1-hour cache and prices them at 2× the input rate (5-minute writes at 1.25×), never exceeding the reply's total writes. A reply without this split is priced as 5-minute writes. |

## Improvements (IMPR)

The ranked list of fixes, experiments, and the audit.

| ID | Requirement |
|---|---|
| IMPR-1 | Improvements are ranked by return on effort, each with evidence, the fix, minutes saved per week, risk and effort. Rules cover: hooks wired without timing (set up timing first; no silent-hook alarm before timing exists), hooks slow for their event's budget, tools that often fail, the project's unused skills and agents, work done without its skill or agent, review agents without verdicts, agents that mostly coordinate, chatty hooks and heavy skills. When nothing is wrong, the list is empty. |
| IMPR-2 | Every improvement gets a backlog score = minutes saved per week (plus 30 per point of risk removed) × confidence (0.5 by default, or a technique's track record as a Beta(1,1) mean) ÷ (hours of effort × (1 + change risk: 0 config, 0.5 workflow, 1 test code)). The list is ranked by this score. CI stages taking 5 or more critical-path minutes per week become candidates. Invalid inputs throw an error. |
| IMPR-3 | Small-batch rule: an item over 200 changed lines, or missing its hypothesis or target metric, is held out of the ranking with the reason. Ties are ranked by id. |
| IMPR-4 | A before/after experiment around a commit or date compares successful CI run times (or fresh tokens per session). Under 10 runs on either side is inconclusive. It is judged by the compare engine (CMP): adopt needs Helping, a mean gain whose 90% interval clears zero and that is at least 30 s (no minimum for tokens) and at least 5%. Hurting, or any failed guardrail, rejects. Anything else is inconclusive. Experiments come from `"experiments"` in `.claude/wit.json` or the `around` input. |
| IMPR-5 | Experiments use no statistics of their own: the same runs always give the same verdict, with the 90% interval of the change and its confounders. |
| IMPR-6 | Wit ranks hooks with 100 or more runs by their time above 100 ms per run (what a fast hook takes), with event, runs and median. A hook on every tool call or prompt (PreToolUse, PostToolUse, PermissionRequest, UserPromptSubmit) with a median of 250 ms or more raises an improvement worth all that added time, replacing the slow-hook improvement. The AI tab shows all three levers. |
| IMPR-7 | `wit audit [dir]` outputs JSON, ranked by severity, flagging: an oversized CLAUDE.md (including `@imports`), > 5 MCP servers, agents without `model:`, over-long skill descriptions, and large or generated files not denied in settings. |
| IMPR-8 | Product and budget insight rules are part of this one registry, not run beside it: an AI product set up in the project (its marker files) with no session in the last 30 days raises an improvement naming its rule files and their standing tokens, and Wit's own spend at 80% or more of its budget raises one (saying benchmark runs are blocked when over). Slow hooks, failing tools and unused skills and agents were already rules (IMPR-1, IMPR-6). |

## Prompt Coach (COACH)

How Wit scores, teaches and tracks your prompting, without nagging or gamifying volume.

| ID | Requirement |
|---|---|
| COACH-1 | Each prompt gets the intent it was for (explore, question, fix, feature, refactor, review, ops) from the task categoriser; replies such as "yes" or an interrupt are kept but not scored. A skill counts only for the intents it fits: questions and exploring are never asked for a success check, scope or examples. |
| COACH-2 | Six skills (context, success check, specificity, scope and constraints, examples and preferences, fit) are each scored 0–100 by rule-based detectors, and a prompt's score is their weighted mean. A correction or interrupt as the next message within 30 minutes takes 40 off the prompt's fit, and three or more failed tool calls before the next prompt take 4 off its score. |
| COACH-3 | Anti-gaming: a prompt whose words are at least 85% the same as one of the last 30 scored prompts earns no keyword credit for success check, scope or examples; keywords count only for intents they fit; a score of 85 or more is flagged for the on-demand judge. |
| COACH-4 | The headline is the last 14 days' prompt scores, shrunk toward 65 as if 5 more prompts had scored it, shown as "Calibrating (n/10)" until 10 prompts are scored, with bands 85+ Sharp, 70–84 Solid, 60–69 Developing, under 60 Needs work, its change against the fortnight before, and a one-sentence summary. |
| COACH-5 | Each prompt gets one specific strength, one gap (its weakest applicable skill under 70; a vague ask comes first) and a minimal rewrite that adds only the missing part, highlighted. Each skill has a mastery level (Learning, Practising, Proficient, Mastered) from its last 20 applicable prompts, at least 5 to move past Learning. Exactly one focus tip is shown, for the weakest skill, with a before/after from your own prompts. |
| COACH-6 | Prompts are read from the transcripts, so past ones are scored when the store is first built or rebuilt and new ones as they arrive, live on the dashboard. The `UserPromptSubmit` hook writes only a marker (a hashed session and the prompt's size), never the text, within the hook latency budget. |
| COACH-7 | Starting fresh (`wit prompts reset`, or "Start fresh" on the dashboard behind a dialog that says it can't be undone) deletes the project's prompt scores and the Coach's tuning and, unless asked to keep it, the stored text of every prompt so far. A reset point that survives store rebuilds keeps those prompts from being scored or stored again. Resetting is never offered over MCP. |
| COACH-8 | The judge (`wit_prompt_judge`, or "Show a better version") runs `claude -p --model haiku` with a fixed rubric only when you ask, never from a hook, shows its estimated token cost first, and caches its answer for 24 hours. The web server takes the Coach's changes only as a POST with Wit's own header from its own origin, never as a GET. |
| COACH-9 | "This tip is wrong" lowers that skill's weight by 10% (never below half), dismisses the tip, and logs the change with its reason (the last 50 kept). |
| COACH-10 | Rewards stay quiet and about skill: a new personal best, a mastery level-up and a first success check each show once as a small toast that respects reduced motion, plus a weekly recap (biggest gain, personal best, next focus) and the Coach's sentence on the Overview once a week. There are no streaks, points, leaderboards or volume-based rewards. |
| COACH-11 | The Coach view follows the dashboard's levels (headline, key numbers with registry definitions, "Why?", details with skills, recap, the prompt timeline with each prompt's coaching card, and starting fresh); `wit_prompts` serves it over the API and MCP, and ⌘K finds it ("how's my prompting", "prompt coach", "start fresh"). |
| COACH-12 | Six local clarity checks are part of the Coach, each in one skill: names the target (context), pastes the error (context), says what done looks like (success check), one ask or a numbered list (scope), not just "fix it" (specificity) and trims pasted logs (fit). A passing check gives a skill with no detector hit its credit (none for a repeated template); a failing one marks the skill down. Each prompt carries the checks that applied. |
| COACH-13 | Each prompt's task has a Cost size (Light under $0.05, Typical under $0.50, Heavy under $2, else Very heavy; by tokens, 250k/1M/5M, when a model it used has no price), and the Coach counts prompts per size. |
| COACH-14 | `/wit:coach` coaches a prompt in your own session for free: it reads `wit prompts`, names one strength and one gap, and rewrites the prompt adding only what was missing, changing nothing; the paid judge stays separate. |
| COACH-15 | The Coach's prompt list has a cost header over the range: how many prompts, the median cost and where the top 10% starts, from priced turns only (unpriced ones are counted and left out, never $0), beside the Cost size bands. |
| COACH-16 | A prompt's card says why it cost what it did: how many replies its turn took and how much conversation each re-read, tokens from cache, new input and output, the subagents it started and its three largest tool outputs. |
| COACH-17 | Suggestions: up to three habits, the weakest skills first (the first is the week's focus), each with a before→after from your own prompts and, when Compare's rules (CMP-2) find a clear difference in the range, what turns that did it cost against those that didn't. |

## Model fit (MODEL)

Whether each prompt ran on the right model for how demanding it turned out to be, and which model to use for what.

| ID | Requirement |
|---|---|
| MODEL-1 | Each reply's fast mode (`usage.speed`) and effort (the `effort` Claude Code writes beside it) are stored with its tokens, when the transcript records them; the store version is raised so past sessions are read again. |
| MODEL-2 | Models sit on a tier ladder (Haiku 1, Sonnet 2, Opus 3, Fable 4) from their family names. A reply's tokens can be priced again on another tier, on that family's model of the same generation when it has a list price (Opus 5.5 → Sonnet 5.5), else on the family's default. Models show by name and version ("Opus 5.5"). |
| MODEL-3 | Each prompt's task gets a demand (Light, Moderate, Heavy, Deep) from points for its intent, hard-problem words (architecture, race, migration, security…), files edited, tool calls, folders, three or more failed calls, three or more test runs, agents started and output tokens. Light fits Haiku or Sonnet, Moderate Sonnet, Heavy Sonnet or Opus, Deep Opus or Fable. |
| MODEL-4 | A prompt is Right-sized, Overpowered (above its demand's tiers with no sign of trouble and cheaper elsewhere, with the cost on the suggested model and the saving) or Underpowered (only with evidence: a correction next, three or more failed tool calls, or the same ask redone on a stronger model; below Opus, or a hard task at low or medium effort, which gets "higher effort"). High effort or fast mode on a light task is noted. A go-ahead that set off little is judged with the task before it; a prompt with no model is not judged. Each verdict has one sentence on why and one suggestion. |
| MODEL-5 | Agents are judged on their own replies and tool calls: an overpowered search suggests `scout` (Haiku), an overpowered edit `implementer` (Sonnet). Setup shows, for each agent type over 14 days, its model, runs, share of light runs and whether its model fits ("Did 70% light tasks: consider Sonnet"; two or more struggling runs: a stronger model). |
| MODEL-6 | The model-fit score (0–100) is the share of the last 14 days' judged prompts that were right-sized, weighted by cost, shrunk toward 65 as if 5 average prompts had scored it, and "Calibrating (n/10)" until 10 are judged. A cheaper model is not suggested for a kind of task (questions, fixes in 1–2 files, cross-file changes, ops and reviews) where at least a third of two or more runs at or below it were corrected or churned. The routing playbook shows each kind's model from your own history and how often you matched it. |
| MODEL-7 | Model fit shows beside what is there: the Coach's Model fit key number, a model row on each prompt card (model with effort and fast mode, demand, verdict, why, suggestion), a lettered model dot in the timeline, the playbook in details, and model fit as the week's one focus when it is further behind than the weakest skill; the Cost view's Avoidable spend key number (its "Why?" lists the most overpowered prompts), right-sized cost per model and a verdict per task; Setup's agent models; improvements for routing questions to Haiku, defaulting the project to Sonnet and an agent's `model:`; the Overview's weekly sentence with the weekly saving; and `wit_model_fit` over the API and MCP. The Coach and Cost views keep four key numbers each: Model fit replaces Personal best (still in the recap) and Avoidable spend replaces Developer hours saved (still in Improvements). |
| MODEL-8 | The SessionStart tip about Opus is data-backed: the prompt marker carries a light-question flag (a class from cheap regexes, never the text), and the tip shows only when nearly all output is on Opus and at least 40% of five or more prompts were light questions. |
| MODEL-9 | With `WIT_MODEL_HINT=on`, the `UserPromptSubmit` hook adds one line when a short question that asks for no change goes to Opus or Fable (the model the session started on, else `ANTHROPIC_MODEL`), naming Haiku or `scout`. It uses regexes only, loads no store, stays within the hook latency budget and is off by default. |
| MODEL-10 | Verdicts hold across every demand × model (Haiku, Sonnet, Opus, Fable) × effort (low, high) × outcome (clean, corrected, errored): a clean run is never Underpowered, a run with trouble is never Overpowered, and a stronger model is never Underpowered where a weaker one was Right-sized (a seeded property test). |

## Actions (ACT)

Findings made visible, explained and actionable: what to do differently, applied in one click where Wit can, and whether it worked.

| ID | Requirement |
|---|---|
| ACT-1 | A task's files include those its shell commands changed: `sed -i`, `>` and `>>` (not `2>`, `/dev/`, temp or log files), `tee`, `mv`, `cp`, `rm`, `git apply` and `git checkout -- <files>`. When a task edited nothing Wit could see but ran commands other than git, the files committed during it count (git's view); a commit-only task does not take on the files it commits. |
| ACT-2 | Avoidable spend is a range: the high end is a new session on the cheaper model, the low end a switch mid-session, which re-sends the largest context once as a cache write on the new model. Both ends are never negative, the low end never passes the high end, and a model with no price has no saving. Sentences and patterns show the range ("~$0.90–1.40/week"). |
| ACT-3 | A mid-session model change is counted on the task. With the live hint on, the hint uses the latest model: the transcript's last reply or `/model` switch (from its last 64 KB), else the last model a hook was sent, else the session's start, else `ANTHROPIC_MODEL`. |
| ACT-4 | Agent definitions are read from the project's `.claude/agents`, `~/.claude/agents` and installed plugins (named `plugin:agent`), with the `model:` of their frontmatter and its tier (none for no frontmatter, `inherit` or an unknown model); a project agent takes the place of a user one of the same name. Setup shows each agent's configured model and where it is defined beside the model it ran on. |
| ACT-5 | Coaching rewrites are filled from the project: the check command (package.json's verify, check or test script, else `make test`), a recently edited file that exists for `@file` and the place to change, and the failing test from the latest report; placeholders it can't fill stay. |
| ACT-6 | The demand cut-offs are learned per user and stored with the Coach's state: "This verdict is wrong" (`wit_model_feedback`) on an overpowered call makes tasks like it read harder, on any other easier; a downgrade that was then corrected counts once as harder. Each cut moves one point at a time within bounds, light < moderate < heavy always holds, and starting fresh resets them. |
| ACT-7 | Each finding becomes an Action with what to do, why (its evidence), a one-line principle and its glossary entry, its impact ($ a week as a range, or prompt-score points), a confidence, and how: Apply (a shown diff to an agent's `model:` or description, the project's settings.json, or CLAUDE.md), Copy (a snippet or template) or Practise (a Coach tip). Actions exist for overpowered agents (a built-in one gets a project agent of its name; a plugin one is Copy), a strong-by-design agent given light work (its description says what it is not for), light questions on Opus (default to Sonnet, or the live hint when a cheaper default is set), heavy tasks at low effort, a low context score (a template filled from your last prompt) and few success checks. An invalid settings file is never rewritten. Actions are ranked by impact × confidence ÷ effort with the backlog's formula. |
| ACT-8 | An Action's status moves Suggested → Applied → Measuring (relevant samples since) → Worked or Didn't help after 10, compared before and after through the compare engine (or by means when there are fewer than 10 before). Dismissing one, with a reason, hides it and ranks its kind lower (×0.8, never under 0.3). Applied ones stay listed after their finding goes. |
| ACT-9 | SessionStart shows one line, the top open Action (a Practise one only while it is the Coach's focus), from a file the dashboard or `wit actions` writes under Wit's data home; the hook loads no store. |
| ACT-10 | Apply writes only the project's or user's Claude config (`CLAUDE.md`, `settings.json`, `agents/*.md`), backs the file's exact bytes up under Wit's data home first, refuses when the file changed since the diff was shown, and is a no-op when the change is already in place. Undo restores the exact bytes (or removes a file Wit created), and refuses when the file was edited after Wit wrote it unless forced. |
| ACT-11 | `wit_actions` lists Actions over the API and MCP. Applying, undoing and dismissing are never offered over MCP: the web server takes them only as a POST with Wit's header from a local origin, and the CLI as `wit apply <id>` (which prints the diff) and `wit undo <id> [--force]`; `wit actions` lists them. Nothing is ever applied automatically. |
| ACT-12 | The Overview shows "Do this next" (the top 1–3 open Actions) under its headline without adding key numbers; each "Why?" ends with its matching Action's button; Improvements lists every Action with its status chip and before/after result; Coach and Cost show "Since you…" progress; prompt cards say "Next time:"; Apply opens a dialog with the exact diff (added and removed lines also named in words) and needs a click. |

## Model router (ROUTE)

An opt-in hook that sends each prompt to the cheapest model that can do it, and the numbers on what that saved. It lives in `plugins/wit/router/`; Wit's own hooks (`src/hooks/`) stay free of network calls.

| ID | Requirement |
|---|---|
| ROUTE-1 | The router is off until switched on, and does nothing while off: its script exits before reading the prompt unless `router/enabled` exists in Wit's data home, and logs nothing. While on, a prompt is first handled by free rules (overrides, system messages, short follow-ups) and only otherwise sent to Haiku, through `ANTHROPIC_API_KEY` or your own `claude -p`. |
| ROUTE-2 | The `!opus`, `!sonnet`, `!haiku` and `!main` overrides, app and system message templates, short follow-ups and the regex rules are defined once, in `router/rules.json`, read by the live hook and by Wit's replay; a test runs the real hook and the replay on the same prompts and requires the same route. |
| ROUTE-3 | Haiku's route is injected only when it is confident (at or above the learned threshold, default 0.7), is not `main`, and is not the model the session already runs on. When Haiku is unavailable, times out or answers badly, the regex rules decide, with the same same-model filter, and the failure is logged. |
| ROUTE-4 | Every past prompt is replayed through today's free rules and priced on the route they pick, from Wit's own per-prompt costs: a delegated prompt keeps its first two main turns on the main model and prices the rest of its main thread at the target tier; agents that ran keep their cost. Two estimates are kept: router only, and router with the session on Sonnet (anything stronger priced as Sonnet). Totals, the last 7 days, per day and per week, and per prompt are shown; the replay says it assumes hints are followed and stands in regex rules for Haiku. |
| ROUTE-5 | Each real reroute is scored 0–100 from what happened next: hint ignored (−40), escalated to a stronger model (−30), corrected next (−30), the next prompt overridden (−20), a small task sent to Opus (−20), a system message sent to Opus (−30); 80+ is good, 50–79 mixed, below 50 poor. The record shows what each prompt was sent to, where it would otherwise have gone, who decided, and why it scored as it did, with what the routing really saved. |
| ROUTE-6 | `wit router tune` (and the dashboard) lets the router learn: your overrides and poorly scored reroutes become labelled examples (the latest 20 go to Haiku as precedents), and the confidence threshold moves 0.05 when at least 10 downward Haiku reroutes show over 15% poor (tighten) or, with 20, under 5% (relax), within 0.6–0.9. |
| ROUTE-7 | What to do next (log in, run sessions on Sonnet, enforce hints, set an API key, correct routes) is ranked by value per minute, and what the router is doing to improve itself (system messages kept on the main model, learning, threshold tuning, fallback) by impact. |
| ROUTE-8 | `wit_router` is read-only over the API and MCP. Switching the router and tuning it (`wit_router_toggle`, `wit_router_tune`) are write tools: a same-origin POST from the dashboard only, never MCP. |
| ROUTE-9 | Turning the router on copies its script and rules into `router/` in Wit's data home, backs up the user's `settings.json` and adds the hook there (replacing any older standalone router entry so a prompt is never routed twice), then creates the flag; it refuses, changing nothing, when settings are not valid JSON. Turning it off only removes the flag. Its log keeps the first 80 characters of each prompt it routed, secrets masked, in Wit's data home only, to match decisions to prompts and to learn from overrides. |
| ROUTE-10 | The Practices view's Router card (PRAC-10) holds the router section, with the switch, what it would have saved (router only or with Sonnet, by day or week), the lists from ROUTE-7, the record from ROUTE-5 and a table of every prompt with what it would have cost and saved, filterable by replayed route and by saving; `wit router` prints the same totals. Its numbers have registry definitions (`router.saved`, `router.wouldSave`, `router.score`, `router.followed`). |

## Working practices (PRAC)

Nine working practices (TDD, 100% coverage, a healthy testing pyramid, SOLID, fully met requirements, research first, plan first, mockups first, parallel work) plus the model router, each a switch whose effect is measured with and without it.

| ID | Requirement |
|---|---|
| PRAC-1 | The practices are one fixed list (`src/hooks/practices.ts`): the router, TDD, coverage, pyramid, SOLID, requirements, research, plan, mockup and parallel, each with a label, responsibility, one short rule (none for the router), a reviewer agent or none, and what its card measures. Every practice is off until switched on, and a missing or broken state file means all off. |
| PRAC-2 | Switching a practice on or off (`wit practices on|off <id>`, or the dashboard's same-origin POST) writes `practices/state.json` in Wit's data home (written beside and renamed over, so a reader never sees half a file) and records the switch in `history.jsonl`; repeating a switch changes nothing; an unknown id is refused naming the known ones. The router's switch stays its own (ROUTE-9) and is shown beside the others. |
| PRAC-3 | The testing, design and requirements practices each have a read-only reviewer agent (`practice-tests`, `practice-design`, `practice-requirements`, Sonnet, no edit tools) that ends its report with one machine-readable `PRACTICE-VERDICT` line (`tdd=pass coverage=fail …`). The line is parsed (the last well-formed one counts; a missing, template or garbled line gives no verdict; unknown items are ignored), stored as the agent's verdict, counted among reviewers' verdicts, and each card shows how many of its reviewer's verdicts on it passed (none when the reviewer never gave one). The other practices need no agent because they are measured from the session itself. |
| PRAC-4 | While a practice is on, about one session in five runs without it: the arm is a stable hash of the session and the practice, recorded once per session and practice in `arms.jsonl` (session id, practice, arm; never prompt text) and read back once per session and practice (the first record), so there is a concurrent control group. |
| PRAC-5 | The prompt hook adds the one-line rules of the practices that are on, for sessions whose arm is "with", as additional context, in the same answer as the live model hint. Sessions in the holdout get no rule. The prompt hook runs synchronously, so the rules reach the prompt they are for; a failure to record the arm never costs the prompt its rules; each delivery is logged (session hash and rule count, no text). Subagents don't receive the rules. |
| PRAC-6 | The practice code the hook loads reads local files only (no network, PRIV-3) and keeps the prompt hook inside its latency budget with every practice on. |
| PRAC-7 | Every practice's primary measure is computed from the session transcripts (a subagent's tool calls counting for the task that started it), git and the test reports for every task, whichever arm it ran in, and each task is joined to its arm. A task looks back over its work item: the prompts since its session's last coding task. Source is code in a programming language that isn't a test, in the project (a file in an agent's scratchpad, or outside the project's folder when it is known, is not an edit the measures count); a test is a test-named code file (fixtures are not); a test run is the one rule in `core/code.ts` (the project's `verify`/`check` scripts included), and a run piped into another command without `pipefail` has an unknown result. TDD (by episodes, analyze/tdd.ts: the work item's code edits split into episodes at each test edit or test run; its value is the share of episodes where a newly written test was run and failed before the code changed, an episode that starts under passing tests with no new test and ends green being a refactor that is left out; a failure before any new test is not red; a failure's cause is not known, so a compile error counts as red), coverage (where a coverage report written after the last source edit lists changed files, all of them at 100% of lines and branches; otherwise a passing run of a coverage tool or flag, or of one of the project's npm scripts that runs one directly or through another script, after the last source edit, never a command that merely names `coverage`), pyramid (the share of the tests a task writes or changes that are unit tests, by the project's layer globs and then each language's conventions), requirements (a test named for a changed file, names compared word by word with each word singular, and a passing test run after the last source edit), research (research calls before the first edit, up to 10), plan (a plan exit and a clarifying question before the first edit), mockup (for UI work, a mockup, meaning an artifact or a page written under a mockup, prototype, scratch or temp path, followed by an approval, meaning a question or plan approval, before the first edit), parallel (for tasks with two or more agents of known length, their wall time as a share of their summed time; an agent run's length comes from its transcript when the run has none). |
| PRAC-8 | Each card contrasts with and without on the primary measure and on corrected-after rate, rework, cost per task and duration, with the number of sessions and tasks in each arm and a verdict from the compare engine, resampled by session because the arm is a session's (CMP-10): Too early below 8 sessions or 10 tasks per arm; Helping, No difference or Hurting after, needing a difference of at least 5% of the without-arm (never under 0.05), or 2 points for a share where higher is better. On data with no real difference (five tasks a session), Helping or Hurting comes up at most about one time in seven (property-tested; tasks treated as independent gave nearly one in two). "So far" shows dollars, minutes and what was avoided as ranges from the same 90% bootstrap interval as the verdict, only once the verdict is Helping, and says there isn't enough data otherwise; it never invents a saving. |
| PRAC-9 | SOLID is scored by a blind judge (the arm is hidden) on a sample of code-changing tasks, only when the user asks ("Score now" or `wit practices score`), because it sends diffs to Claude and spends tokens (PRIV-5); until it has run, the card says so. A task it skips (no readable code, or no score) is recorded with why and not tried again; a relative path is read from the session's folder; it stops once Wit's budget has nothing left (BUD-3). |
| PRAC-10 | The dashboard has a Practices view, "Which working practices are on, and are they paying off?", with four key numbers (practices on, adherence, gain so far, router saved) and one card per practice grouped Cost, Testing, Design, Requirements and Process. The Router's section lives in its card and leaves the Cost view. |
| PRAC-11 | `wit_practices` is read-only over the API and MCP; `wit_practice_toggle` and `wit_practice_score` are same-origin POST tools that never reach MCP. |
| PRAC-12 | `wit practices` prints each practice with its switch, its arm counts and its verdict; `on`, `off` and `score` change it; a bad usage exits 2 and an error exits 1. |
| PRAC-13 | Each Practices card collapses and expands from a button in its header. Collapsed, it shows a one-line gist (the verdict, the with and without numbers, what it has saved so far; for the Router what it would have saved, really saved and its reroute score) and a "Show details" button, with its on/off switch still working. Expanded, it shows the full contrast, trend and details and a way to collapse. Cards start collapsed. |
| PRAC-14 | A switch above the cards turns every practice, the model router included, on or off at once (`wit practices on all`, `wit practices off all`, and the page's write-only `wit_practices_all`, which never reaches MCP): on when all are, off when none, a half state when some are, and clicking it turns everything on unless everything already is. A practice that can't be switched (the router, when its settings file isn't valid JSON) is reported and the rest still change. The Router card shows the router's own on/off flag. |
| PRAC-15 | SOLID has a free layer from git that runs on every report, for any language and AI product: over the last 30 days, the median source files per commit, the share of added source lines in files the commit created, the share that went into files already 400+ lines long, and the share of AI and of other added lines not redone within 30 days (QUAL-2's rework). Tests and merges don't count; no commits gives no proxies, not zeros. The LLM judge (PRAC-9) stays on demand. |
| PRAC-16 | The Practices total saving counts each task once: a task in the with-arm of several helping practices is credited only the largest of their per-task savings (dollars and minutes each), because the practices' arms overlap and their effects may too. |
| PRAC-17 | The router has no holdout (it routes every prompt while on), so its card makes no with/without claim: its state is "counterfactual", it shows what each prompt would have cost under today's rules (ROUTE-10), and it is never counted as too early. |
| PRAC-18 | Beside the holdout, each practice that has been on (not the router or SOLID) has a history before/after, labelled "since you switched it on" and graded as weaker evidence: tasks while it was off (before its first switch-on, or in a spell it was off, from `history.jsonl`; the state file's own switch-on time when the history has none) against tasks while it was on in sessions of its with-arm (the holdout's without-sessions are in neither group, and no task is in both). Only the products the rules reach (Claude Code) count before. It uses the same engine, minimums and rules as the holdout (PRAC-8), always lists the period confounder (CMP-3), and the holdout's verdict wins when both have one, a disagreement being flagged; when the holdout is too early and before/after has a verdict, the card's state is "before-after". |
| PRAC-19 | Each practice card explains its state in words. Too early names what is short (the pill shows the first of: sessions without, tasks without, sessions with, tasks with) and the card says "Needs N sessions without it; you have X. 1 session in 5 runs without it on purpose." with what a typical effect needs (from the power script); a verdict says it was judged session by session. The card shows the sessions and tasks in each arm, the before/after result with its "since you switched it on" and weaker-evidence labels, its period confounder and whether it agrees with the holdout, the reviewer's PRACTICE-VERDICT findings (or that there are none yet) for practices with a reviewer, and what parallel's % means (wall time as a share of the agents' summed time, lower is more parallel). Its states are too early, helping, hurting, no difference, before/after only, not scored (SOLID), off, and the router's replay (PRAC-17). |
| PRAC-20 | The Practices report reads each practice through one entry in a measure table (`MEASURES` in `src/analyze/practices.ts`), one per practice in the list's order: its unit, direction, how a task's value and arm are read (none for the router and SOLID), whether it is on, any state its card shows whatever the evidence, whether it has a holdout, and whether it shows SOLID's git proxies. Adding a practice is adding an entry; the report has no per-practice branches. |
| PRAC-21 | The Practices analysis reads the practice files (history, arms, state, the judge's scores) only through a `PracticeSource` (`src/hooks/practices.ts`; the files in Wit's data home by default), so an in-memory source gives the same report, and its output for a pinned seeded store (`test/fixtures/practices-report.json`) stays identical across refactors. |
| PRAC-22 | `npm run tdd:evidence -- <range>` replays each commit's test files against the commit's parent in a temporary worktree and writes `docs/tdd-evidence.md`: per commit, the tests it added, how many were red against the parent, and a plain verdict (red-then-green, tests already passed without the change, tests did not pass at the commit, inconclusive, no tests). A test whose module is missing counts as red. The practice-tests reviewer runs it on the diff and quotes its verdict lines for the TDD finding. |

## Dashboard, CLI and MCP surfaces (UI)

How people and Claude reach the numbers.

| ID | Requirement |
|---|---|
| UI-1 | The overview and tables show sessions, hints followed (a hint counts when its skill was loaded earlier in the session), blocks, agent active time and tokens, and p50/p95/max (median, 95th percentile, maximum) per hook, rule, skill, agent and tool (MCP tools grouped by server). Ranges are 1 hour, today, 7, 30 or 90 days or all time, and can be narrowed to a session, branch or project. |
| UI-2 | The timeline lists one session's hooks, hints, skills and agents in order, with nested agents indented under the call that started them. Coverage lists every hook, rule, skill and agent defined in the project, the user's folder and installed plugins, marking each active, missed, idle or off; a skill loaded after its gate counts as active again. |
| UI-3 | The dashboard is one self-contained page (no CDN) that works from the local server and as a claude.ai artifact through the MCP server. Its views are pure functions from tool data to HTML, built from `web/src` into the single file `web/dashboard.html`. Each view reads only its own tools. State is never shown by colour alone. |
| UI-4 | A prompt hook in a Stop summary (prose a model checks, as `/goal` sets) is labelled "prompt hook", not the event name, so it never looks like a second copy of the event's script hooks. |
| UI-5 | The MCP server (stdio) answers `initialize`, lists read-only tools (`wit_overview`, `_live`, `_items`, `_item`, `_timeline`, `_coverage`, `_tokens`, `_inventory`, `_projects`, `_health`, `_dora`, `_tests`, `_tasks`, `_resources`, `_quality`, `_status`, `_ci`, `_improvements`, `_definitions`, `_prompts`, `_router`, `_practices`, `_actions`, `_model_fit`, and the vendor-neutral tools, UI-16) plus the Coach's `wit_prompt_judge` and `wit_prompt_feedback` marked not read-only, never offers `wit_prompts_reset`, and returns structured results as objects. |
| UI-6 | The CLI (`serve`, `report`, `mcp`, `init`, `ingest`, `projects`) reads its flags (`--port`, `--range`, `--project`, `--open`, `--port=…`). The project defaults to the git repository's main checkout, so worktrees count as one project; a sub-folder or worktree given as the project (`--project`, the page's switcher, a tool's `project`) opens the main checkout too. |
| UI-7 | `wit init` routes each simple hook command in `.claude/settings.json` and `settings.local.json` through the hook timer. It leaves commands with shell operators alone, never wraps twice, and `--undo` restores them. The timer passes the hook's stdin, stdout, stderr and exit code through unchanged and logs one JSON line per run. |
| UI-8 | The dashboard has five views (Overview, Flow, Quality, Cost, Setup) plus the Practices view (PRAC-10), the Coach, Discover, Improvements and a Glossary, each answering one question; the router's numbers live inside the Practices view (ROUTE-10, PRAC-10), not in Cost. Together they show every number the nine old tabs showed, each exactly once, and old tab links open the view that replaced them. |
| UI-9 | Every view uses the same levels of detail: a one-sentence headline generated from its data; 3–4 key numbers, each with a trend arrow, a good/needs-a-look/bad band from the metric registry, and an ⓘ popover with its definition, formula and source; clicking a number opens "Why?" with its driver chart and Related chips from the registry; "Show details" reveals the full charts and tables. A breadcrumb shows the current level; nothing beyond the key numbers shows by default. |
| UI-10 | ⌘K / Ctrl+K opens a keyboard-navigable command palette that fuzzy-matches views, metrics (name, id, synonyms), hooks, skills, agents, sessions and questions ("why is CI slow" → Flow › CI critical path, "what costs the most" → Cost, "flaky tests" → Quality). |
| UI-11 | One scope bar (project, branch, session, range: 1 hour, today, 7, 30 or 90 days, all) is shared by all views. The view, scope, open "Why?" and details are kept in the URL hash so links and back/forward work. Defaults are 7 days, the project the server reads (never just the first one listed) and all branches. Choices persist in `wit-*` localStorage keys. |
| UI-12 | Views show skeletons while loading, errors in place, and empty states that explain how to get the data (e.g. turn on `gh` in `.claude/wit.json` for CI). |
| UI-13 | The dashboard meets WCAG 2.2 AA accessibility: axe-core finds no serious or critical violation in light or dark mode on any view or level; tabs, dialogs and popovers have ARIA roles; everything works by keyboard with visible focus; motion respects prefers-reduced-motion; the categorical palette passes the colourblind-safety validator; numbers use tabular figures; a keyboard-accessible light/dark/system theme toggle is saved in `wit-theme` (system follows prefers-color-scheme); there is no horizontal page scroll down to 360 px wide; a table that scrolls sideways is a keyboard-reachable named region. A headless Chrome smoke test checks each view renders with no console error, and skips with a message when Chrome is not installed. |
| UI-14 | The Glossary lists every registry metric by view with its definition, formula, source and related metrics, can be filtered by text, and is linked from every ⓘ. |
| UI-15 | The project switcher's choices (`wit_project_choices`): this project, its sibling folders that are git repositories, and the projects Claude Code was used in most recently that still exist, each with home shown as `~`. A pasted path must be a full path (or `~/…`) to an existing folder, else it says why. `wit_pick_folder` opens the platform's folder dialog (macOS, Windows, zenity or kdialog) and returns the folder or null when cancelled or when there is no dialog; it is a same-origin POST that never reaches MCP. |
| UI-16 | Vendor-neutral questions are read-only `wit_*` tools: `wit_products` (each product's sessions, prompts, replies, tokens and honest cost, and where it is set up), `wit_compare`, `wit_targets`, `wit_budget` and `wit_project_choices`, beside Wit's own overview, items, prompts and definitions. Their changes (`wit_targets_init`, `wit_budget_set`, `wit_pick_folder`) are POST-only and never reach MCP. A change's answer may arrive later (a dialog, a scan): the web server waits for it. |
| UI-17 | The CLI answers the same questions: `wit targets [init]`, `wit budget [<dollars> [period] \| off]`, `wit compare [<a> <b> \| --tool <id> \| --at <date>] [--days n]` and `wit export [--out file] [--with-prompts]`; bad usage exits 2 and an error exits 1. |
| UI-18 | The scope bar has a product lens: chips (All, then each product with sessions in the last year, UI-25) in fixed colour-blind-safe identity colours (validated in light and dark), each with its name, kept in the URL as `product`. |
| UI-19 | The scope bar's Switch… opens the project switcher: siblings, recent projects, the native folder dialog (`wit_pick_folder`, Wit's own page only) and a pasted path; the chosen project is kept in the URL. |
| UI-20 | Each new or changed view passes the design checklist in `docs/design-checklist.md` (hierarchy, density, copy, focus order), and Overview's answer appears within 300 ms on a warm load. |
| UI-21 | Every number on Overview, Coach and Discover follows the range picked (7, 30 or 90 days), unless a test's range-free list names it with its reason (the prompt score's 14 days, skills' last 20 prompts, the weekly recap, model fit's 30 days, targets, trials, needs, the scan's catalog, the 7-day Improvements backlog, all-time milestones). The Coach takes the range for its prompt list, cost sizes and cost header. |
| UI-22 | `wit ask [--range …]` prints the overview, the Coach and Discover together as one small JSON answer, as the MCP tools give Claude: each list's first five with how many more, numbers to three significant figures, long text cut at 200 characters. It is for when the MCP server isn't loaded. |
| UI-23 | Where something is set up reads the same in every view: "This project", "Home folder · all projects", "A plugin" or "Built-in or elsewhere". A product whose tokens Wit can't read says "tokens not recorded", never 0 or $0. |
| UI-24 | A product lens with nothing from that product in the range (Cost with no tasks, Setup with no sessions) says "No sessions for <product> in this range." with no figures, never $0 or a healthy headline. Counts read right for one ("1 run", "Project agent scout never ran"), never "1 project agents". |
| UI-25 | Product lens chips come only from products with sessions in the last 365 days (not the range picker, so a chip does not vanish when the range narrows). A product found only by its set-up marker gets no chip, and Setup lists it as "set up, no sessions yet". |

## Targets (TARGET)

What "good" means for this project (called targets so they don't clash with `/goal`).

| ID | Requirement |
|---|---|
| TARGET-1 | Targets are read from `.claude/wit/goals.yml`, else the legacy folder's `goals.yml` (read for one release), else every target with a default is used. The file is a small YAML subset (a key with a value, or a one-level map with `target` and `weight`), and every problem names its line; an unknown target or one without a number is a warning, and a broken file falls back to the defaults with a warning. `wit targets init` (or the page's POST) writes the defaults with what each means, only when there is no file. |
| TARGET-2 | Twelve targets (test-first, red→green, verified, AI commits with tests, files per commit, large-file growth, new code in new files, 30-day AI survival, tool errors, cache hits, cost per prompt and monthly spend) are each measured over the range from the sessions' TDD episodes, git and usage, beside the window before. Each scores how much of its target is reached (higher is better: value ÷ target, at most 1; lower: 1 when at or under, else target ÷ value): met at 1, close from 0.8, missed below, no data when unmeasured; unpriced spend is no data, never $0. The weighted mean is the targets score. |
| TARGET-3 | A target that covers a health metric (cache hits, tool errors, AI rework) grades it in place of the default threshold, and the metric shows "your target". |
| TARGET-4 | The Overview's answer carries the headline against your targets ("3 of 5 targets met", naming those not yet measured and those missed). |
| TARGET-5 | The Overview's headline opens with targets met of those measured, and its key numbers include it, with the missed targets and where to change them in its Why?. |

## Wit's own spend (BUD)

| ID | Requirement |
|---|---|
| BUD-1 | A budget is dollars over a rolling day, week, month or year, kept in Wit's data home; a bad amount or period is refused naming what is allowed, and `off` (or 0) clears it. |
| BUD-2 | Wit records what it spends as it spends it, by part: the Coach's judge and the SOLID judge (each estimated at its model's list price), benchmark runs and Scan's requests. Unpriced spend is counted apart, never as $0. `wit_budget` and `wit budget` show it by part over the range. |
| BUD-3 | The budget's status over its own period gives spent, left and share used, warns from 80% and is over at 100%. A benchmark run whose likely cost doesn't fit what is left, or any run once nothing is left, is not started; the SOLID judge sends nothing more once nothing is left. |
| BUD-4 | A budget nearly or fully spent raises an improvement (IMPR-8). |
| BUD-5 | The Cost view shows Wit's own spend by part (unpriced parts said, never $0) and the budget's status with a meter, and sets or clears the budget on Wit's own page only (a POST); elsewhere it names `wit budget`. |
| BUD-6 | Wit's own cost includes its tool results read in your sessions, as an estimate: each Wit MCP tool result's size (about 4 characters a token, kept from the transcript) at the input price of the model that read it, unpriced when that model has no price. It shows as its own part; the budget's blocking counts only what Wit spends itself (BUD-3). |

## Snapshot (SNAP)

| ID | Requirement |
|---|---|
| SNAP-1 | `wit export` writes one offline HTML page: the dashboard with this project's answers to every read-only tool it reads (wit_items once per kind) embedded, so it opens with no server; a tool that fails keeps its error, and the page is read-only. It is written to Wit's data home, or to `--out <file>` from the CLI; no MCP tool exports. |
| SNAP-2 | In the page your home folder is shown as `~` (also inside escaped text), and nothing in the data can close its script tag. |
| SNAP-3 | Prompt text (prompts, excerpts, rewrites) is replaced with a note unless `--with-prompts` is given. |
| SNAP-4 | The snapshot keeps the answers that follow the range (Overview, tokens, tasks, the Coach, Discover, products, budget, Compare) for 7, 30 and 90 days, the bench rounds with their results, and per range Compare of the top products and of the three tools with the most evidence, each with and without. The page finds each by the same key `wit export` stored it under, and for another range says the snapshot has 7, 30 and 90 days rather than showing another range's numbers. |

## Discover (DISC)

What this project could use more of, and what to do about what it has. Its suggestions are called Recommendations.

| ID | Requirement |
|---|---|
| DISC-1 | Discover ranks Recommendations of five kinds: remove (a project skill or agent never used, or an AI product set up but idle), keep or reconsider (a tool added or first used in the range whose sessions since did better, or worse or mixed, than the same span before, at most 5 tools), switch (another product whose sessions did better than the busiest one's, or mixed) and try (a listing that fits a need). Each carries its evidence graded A measured here, B tried here, C widely used or D claims only; trust for a listing; what switching takes (effort, steps, how to undo); and its value a month in dollars with a range from the comparison's interval (null when it can't be told). They are ranked by evidence, then value, trust, effort and title. Wit installs and removes nothing: it shows the steps. Keep and reconsider rest on a before/after, so they are grade B at best and labelled weaker evidence; a switch is grade A only at the DISC-11 bar. |
| DISC-2 | Listings come from this machine (the AI products Wit reads and the plugins of every Claude Code marketplace you added, those of a marketplace listed as reviewing its plugins, by name or repository (Anthropic's official one), counting as reviewed) and from the last scan (the official MCP registry, npm packages tagged mcp, and GitHub's stars, archive flag, last push and licence for a repository). The same tool listed in several places is one listing, matched by npm package, else by kind and name unless their repositories differ; merging keeps what each source knows, and a warning sign (archived, remote) from any source wins. A repository holding several listings lends none of them its stars. |
| DISC-3 | A listing's trust is the weighted share of nine checks it passes (reviewed, publisher verified, pinned version, public source, open-source licence, changed in 6 months, not archived, runs locally, needs no secrets); what no source says is unknown and doesn't count as passed. Its grade is C when reviewed, or downloaded 1,000+ a month or starred 100+ and changed within a year, else D. Effort: a minute for a plugin, an hour for an MCP server that needs secrets, days for a new product. A listing fits a need when each group of the need's words appears in its name, keywords or summary (whole words). |
| DISC-4 | Needs come from the project's own data, each with its evidence, from a registry of rules: a language server (its language from the top folder's files, when the agent read and searched files 50+ times), test-first habits (below your target), a review step (5+ AI commits), the code host from the git remote (GitHub, GitLab, Bitbucket), each service the project depends on by its packages or top-folder files (a database such as PostgreSQL, payments, deployment or monitoring), a browser for a web front end without browser tests, a warmer cache (under 50% cached on 1M+ tokens), and leaner standing context (10,000+ tokens of rule files in every session, with replies in the range to re-read them). A need an installed tool already meets, by its name or its listing, isn't raised. AI products are compared (switch), never suggested to try. |
| DISC-5 | Scan asks the networked registries about the needs' topics, then looks up on GitHub the repositories of what Discover would suggest trying (at most 30, skipping one looked up within 7 days), keeps the answers in Wit's data home for 7 days (stale after), shows each source's state and error, and records its request count as Wit's own spend (part scan). A failing topic doesn't lose the others. |
| DISC-6 | `wit_discover` (read-only, also over MCP) and `wit discover` read this machine and the cache only; `wit_scan` (POST-only, never MCP) and `wit scan` are the only way to the network. Over MCP nothing scans, starts or ends a trial, runs a benchmark or writes a file: no MCP tool takes a path to write. |
| DISC-7 | The Discover view shows one primary decision card (the recommendation, why, its evidence grade A–D with low grades muted, its value a month always with ≈ (DISC-12), its switching cost with steps and undo, expandable trust checks, Start a 14-day trial and Dismiss), the rest under More; dismissed ones stay hidden in this browser until asked. Its Scan button first names every host it will contact and what it sends. |
| DISC-8 | Every registry a scan asks is a `CatalogSource` that keeps one contract, checked by a test over all of them: an id and label, one request a topic to an allowed host over HTTPS with the topic encoded, rows it can't read skipped rather than thrown, no topics no requests, and an error only when every topic failed. |
| DISC-9 | Discover's value a month never exceeds what the compared sessions cost, scaled to a month (whole cents, rounded down), and says when it was capped. With no 90% cost interval, or nothing priced, it is "Not known yet", never a point estimate. |
| DISC-10 | A value a month counts only the prompts of the sessions compared: a tool's sessions since it arrived (at least a day) and the busiest product's sessions for a switch, never the project's total. |
| DISC-11 | Grade A (measured here) takes Practices' bar: a side-by-side comparison with at least 8 sessions (the compare engine's clusters) and 10 tasks (prompts) a side; a test keeps these equal to Practices' NEEDED_SESSIONS and NEEDED. Thinner evidence is B; before/after evidence is never A and is labelled "Tried here · weaker evidence". |
| DISC-12 | Every value Discover shows is a counterfactual and carries ≈, whatever its grade or kind. |

## Trials (TRIAL)

| ID | Requirement |
|---|---|
| TRIAL-1 | A trial is started from a catalog listing (`wit trial start <id>`, or the page's POST; one open trial per tool and project) and ended with keep or revert; both are kept in Wit's data home. A Recommendation to try a tool names its open trial. |
| TRIAL-2 | A trial waits until its tool appears on the timeline (added or first used, at or after the trial's start; else the first thing added since), then compares the sessions since with the same span before (at least 14 days) through the one compare engine (CMP-7). |
| TRIAL-3 | It is ready after 14 days, or sooner once each side has 5 sessions: Helping advises keep, Hurting revert, and no difference or a mixed result is inconclusive, saying which metrics went which way. |
| TRIAL-4 | The Discover view lists trials with their status (waiting, running, ready, ended), sessions before and since, the verdict with its confounders, and keep or revert on Wit's own page. |

## Benchmarks (BENCH)

| ID | Requirement |
|---|---|
| BENCH-1 | A suite is read from `.claude/wit/bench.json`, else the legacy folder's `bench.json` (read for one release): runs (1–20, default 3), the commit to start from (default HEAD), a cost limit per run, tasks (an id, a prompt, a check command that exits 0 when done, an optional setup, a time limit up to 120 minutes, default 15) and arms (an id, a product that can run headless, an optional model, files written first at paths inside the project, more arguments, `permissions` (`default` accepts edits only, `all` uses the product's own skip-permissions switch) and `env` (variables set for the agent only, on top of Wit's own)); the first arm is the baseline. Every problem is reported at once by its field. `wit bench init` writes an example only when there is none. |
| BENCH-2 | Each product runs through its own adapter: Claude Code (`claude -p … --output-format json`, its report giving cost and tokens), Codex (`codex exec --json`, its turns giving tokens, no price), Gemini CLI (`gemini -p … --output-format json`, its stats giving tokens, no price) and Aider (`aider --message … --yes-always --no-auto-commits`, its Tokens and Cost lines giving both). The prompt is an argument, never read by a shell. |
| BENCH-3 | Each run happens in a fresh clone of the commit under Wit's data home, never inside the project, with repository hooks off and the arm's files committed on top; what it changed (files, lines, whether tests were touched) is its diff from there. Programs run with a time limit (asked to stop, then made to), and a sandbox outside the sandboxes folder can't be removed. |
| BENCH-4 | A round runs every task with every arm, a repetition at a time with the arms' order rotated each repetition; each run is kept as it finishes (an error kept as an error), so a round can be resumed, and its spend is recorded as Wit's own (part bench). |
| BENCH-5 | Before each run its likely cost (the arm's earlier runs, else the limit per run) is checked against what's left of Wit's budget (BUD-3); a run that doesn't fit stops the round, saying why, and a round that can't start isn't started. A round starts only with `--yes` in the CLI or `yes: true` from the page; a run never starts from MCP (`wit_bench_run` isn't offered there), while `wit_bench`, the suite, plan and rounds, is a read-only tool there too. |
| BENCH-6 | Each arm's runs are compared with the baseline's through the one compare engine: pass rate, cost and minutes, with the confounder that tasks are a sample of your work. `wit bench [plan]` shows the plan, the budget and each round's results. |
| BENCH-7 | The dashboard's Bench panel (Wit's own page; runs from there or the CLI only) shows the plan, its likely cost against the budget and any block, and runs a round only after a confirm dialog that is the `--yes`; results show each arm against the baseline. |
| BENCH-8 | Every runner keeps the AgentRunner contract, checked by one test over all of them: a program name, the prompt exactly one argument, the model and the arm's arguments passed through (no model, no flag), `all` permissions changing the call where the product has permissions, and a report it can't read giving null cost and tokens, never 0. |

## Metric definitions (DEF)

One written-down meaning for every number.

| ID | Requirement |
|---|---|
| DEF-1 | Every number Wit shows (dashboard tiles and charts, API and MCP tool outputs, the statusline, savings) has exactly one entry in the definitions registry (`src/core/definitions.ts`) with: a unique id, a name, a plain-language summary of at most 12 words, a 1–3 sentence definition, a formula, a data source, a unit, which direction is better, its dashboard view (overview, flow, quality, cost, setup or coach) and a group. |
| DEF-2 | Each definition lists related metrics, and every related id exists in the registry, so the relationship map has no broken links. |
| DEF-3 | Every API tool that shows metrics declares which parts of its answer are which metric ids; each declared part is present in the answer and each id is defined. Health scorecard metrics carry their id and are graded with the registry's bands, and DORA bands come from the registry. |
| DEF-4 | `wit_definitions` (API and MCP) returns the whole registry, one metric with its related metrics by id, or one view's metrics. An unknown id is an error. MCP tool descriptions name the metric ids their answers contain. |
| DEF-5 | `npm run build` generates `docs/glossary.md` from the registry, and `npm run check` fails when it is out of date. |

## Design paradigms (UX)

Wit's dashboard can be read in four designs. Classic is today's and the default; the others re-present the same numbers, never different ones.

| ID | Requirement |
|---|---|
| UX-1 | The scope bar has a keyboard-operable "Design" radiogroup (Classic, Samsara, Google Earth, Hybrid). The choice is saved in `wit-paradigm` and kept in the URL as `paradigm` (Classic left out); a bad value is Classic and a link without one keeps the saved choice. It sets `<html data-paradigm>` and re-renders without losing the view, range or disclosure state. |
| UX-2 | Every paradigm shows, for every view, what Classic shows: each metric (`data-metric`, visible by default), 3 or 4 key numbers each with "Why?" and ⓘ, the headline, the details control, the actions, every control and link, and a tab for every view including the Glossary. All of it comes from one shared view model. |
| UX-3 | Classic's output is pinned byte for byte by a snapshot of every view at every level. |
| UX-4 | Every paradigm meets UI-13 in light and dark: axe finds no serious or critical violation, its tokens follow the theme toggle, everything works by keyboard, and there is no console error. |
| UX-5 | A paradigm's tokens and CSS are scoped to `data-paradigm` and change presentation only, never the data. |
| UX-6 | Samsara turns its wheel by dragging, by keys and by links: dragging the realms turns the view and dragging the rim turns the time range; the view tabs' arrow keys, the turn links and a click on a realm turn it too, keeping the scope and dropping the open "Why?" and details. Its page wiring exists only while Samsara is shown. Under reduced motion the turn does not animate. |
| UX-7 | Google Earth's altitude is the disclosure level (orbit, region with a "Why?" open, street with details): its altitude control has + and −, a compass and the levels, and a change of level flies to it. The time range is a time slider and ⌘K is its search box. Under reduced motion every change of level is instant. |
| UX-8 | Hybrid has a reading-level dial (answer, numbers, "Why?", details) with the current step marked, which closes an open "Why?" and toggles details. Overview's Pulse gives way to its ranked list on narrow screens (360 px). It has no entrance animations. |
| UX-9 | No paradigm makes a network request beyond Wit's own server: no map tiles, fonts, images, stylesheets or libraries from another host. |
| UX-10 | A paradigm never changes the data: the view model is the same whichever paradigm shows it, and no paradigm's renderer writes to the model or the data it is given. |
| UX-11 | The Design radiogroup (UX-1) lives in its own design bar at the very top of the page, before the brand header and the view tabs in the DOM and the tab order: a full-width dark strip of lens tiles (a drawn glyph, the name and one line each) with a sliding indicator, never a `.btn`, that reads no paradigm token and so looks the same in every paradigm and theme. It is axe clean in light and dark, the indicator does not animate under reduced motion, and at 360 px it is one row of icons that keep their accessible names. |
| UX-14 | Items feed (a prerequisite of UX-12): every view but the Glossary can list the items behind its numbers (tasks, deploys and CI runs, failing, flaky and slow tests, prompts, hook, skill and agent runs, practices, recommendations, actions), and a metric may pick a closer list. A paradigm loads them on demand through `ctx.items(view, metric?)`, from Wit's own local tools with the page's scope only, and a row never shows more than that view's Classic details already show (prompts only as the Coach's excerpts). The view model names the source, never the data. |
| UX-15 | The paradigm contract gives a design hooks of its own: its place in the URL as `alt` (left out when unset; changing it alone reads no data again); a page API for its `mount` (items, go, state, rerender, ask); and an optional `ask` that answers a plain question from the data. When the shown design has `ask`, ⌘K offers "Ask: <text>" first and Enter hands the answer back to it in `ctx.answers` (newest first, malformed answers dropped) and its optional `askSlot` fills the page's `#ask` slot; for other designs ⌘K is unchanged. Switching design clears the answers and the slot. |

## Packaging and project rules (PKG)

How Wit ships, and the rules the repository enforces on itself.

| ID | Requirement |
|---|---|
| PKG-1 | Plugin and marketplace manifests are valid JSON with matching names; every hook command points at an existing script; agents and skills have valid frontmatter (`name`, `description`); and every agent pins a cheaper `model`. |
| PKG-2 | The plugin connects the `wit` MCP server to `dist/surfaces/cli.js`, which is committed and built from `src` (`npm run verify` fails if `dist/` is out of date). The dashboard page and hook timer ship with it. `/wit:dashboard` and `/wit:process-report` call the same CLI. |
| PKG-3 | Shipped files use no retired product names: nothing under `plugins/wit/` or in the README names the old dashboard or CI products, except lines marked `@legacy` that read old settings, data or tool names for one release, and the plugin's dashboard folder name until the source layout moves. |
| PKG-4 | Every requirement has at least one test, every test has a `// @req` line naming known requirement IDs (`PREFIX-n`), and `npm run trace` prints the requirement ↔ test matrix. |
| PKG-5 | Verification runs locally, not in CI: `npm run verify` runs the typecheck, tests with the coverage gate, traceability, performance budgets, the build-up-to-date check, and headless UI and accessibility tests. `wit init --pre-push` (or `npm run hooks:install`) adds an opt-in git pre-push hook that runs it, idempotently and alongside any existing hook; `--undo` (`npm run hooks:uninstall`) removes only Wit's part. The repository has no `.github/workflows`. |
| PKG-6 | The plugin's `/wit:*` commands cover discover, compare, bench, export and coach, each with a description and each calling Wit's own CLI (`dist/surfaces/cli.js`), never the network. |
| PKG-7 | The absorbed-requirements table maps AT-1 to AT-30, in order, each to at least one Wit requirement that has a test; requirement traceability (PKG-4) does not count AT rows as requirements. |
| PKG-8 | Strict test-first: no production code without a test that demanded it (written in CLAUDE.md), and `npm test` fails below 100% of lines, branches and functions over `src/`, `web/src/` and the page builder, with nothing excluded; the only lines it skips are a program's `import.meta.main` entry guard. |
| PKG-9 | Source modules import one another without cycles: types every surface shares (the watched project, a tool) live in leaf modules imported type-only, and a module several others need (a task's category, a prepared statement, the improvements) is its own module rather than reached through one of them. A test walks the imports. |
| PKG-10 | Untrusted strings (prompts, file, branch and tool names, commands, registry listings, errors) reach the page only as text: escaped by `esc()` into the markup each renderer returns, or set as `textContent`; the page never uses `insertAdjacentHTML`, `outerHTML` or `document.write`. A test renders every view with every string poisoned and finds no markup of its own. |
| PKG-11 | TypeScript uses erasable syntax only (no enums, namespaces or parameter properties; type-only imports marked), so Node ≥23.6 runs the source as it is; the typecheck that enforces it is the first step of `npm run verify`. |
| PKG-12 | The competitors page (`docs/wit-competitors.md`) does not claim Wit reads Claude Code only, and its "More agents" line names every product Wit reads (Claude Code, Codex CLI, Gemini CLI, Aider, GitHub Copilot, Cursor); a test checks both. |

## Performance and storage limits (PERF)

Speed budgets and storage bounds.

| ID | Requirement |
|---|---|
| PERF-1 | Storage is bounded: metrics are trimmed to the latest 20,000 lines, and per-session state older than 2 days is deleted. |
| PERF-2 | Hook latency: the p95 (95th percentile) per call of the built runner (`dist/hooks/run.js`, which loads only Node built-ins and `src/hooks`) is ≤ 60 ms (typically ~30 ms; slower machines can relax it with `WIT_PERF_BUDGET_MS`). `session_end` and the SessionStart `snapshot` hook return within the same budget by handing their work (tuning, recording the toolset) to a background process. |
| PERF-3 | The guard stays fast on huge files (line counting stops at 20 MB; ≤ 300 ms on a 50 MB file), and the tuner processes a full 20,000-line metrics file in ≤ 2 s. |
| PERF-4 | Overview's daily series reads its whole window in one query, so the statements it runs do not grow with the length of the range, and its hook filter uses an index (`runs_kind_name_source`) so the time grows linearly with the history: a 90-day history of 90,000 runs answers within 300 ms (`WIT_PERF_OVERVIEW_MS`; skipped under coverage). Its output is pinned by a fixture. |

## Self-update (UPD)

How Wit finds and installs newer versions of itself.

| ID | Requirement |
|---|---|
| UPD-1 | Wit checks for a newer version at most once a day (or on demand with `update.js check --force`) without network code of its own: it asks Claude Code to refresh the marketplace Wit came from (`claude plugin marketplace update <marketplace>`), then reads Wit's version from that local copy (still read if the `claude` command is missing). Versions compare numerically; an unreadable version is never newer. Failures are recorded, never raised. `"update": {"check": false}` in `tuning.json` or `WIT_UPDATE_CHECK=off` turns off checking (and automatic updates). |
| UPD-2 | At session start, when a newer Wit is known, the person is told (installed version, new version, and `/wit:update`) and Claude is asked to offer the update once. Nothing is said when up to date or when checking is off. A check older than a day runs detached in the background, so the session never waits for it. |
| UPD-3 | `/wit:update` (and `update.js apply`) refreshes the marketplace, runs `claude plugin update wit@<marketplace>` and records the outcome; the next session start asks for a restart, or reports the error and how to retry. With automatic updates on (`/wit:update auto`, `update.js auto on`, or `WIT_AUTO_UPDATE=on`), session start runs the update in the background as soon as a newer Wit is known, and says so. |

## Absorbed requirements (AT)

History note: Wit 2.0 absorbed ai-ted, a separate vendor-neutral AI tool evaluation dashboard, and its requirements AT-1 to AT-30. Each row says which Wit requirements now meet it; where Wit already had the concept, Wit's version absorbed it rather than running beside it. The AT wording here is a summary, checked against that tool's README and conventions. A deliberate difference or drop says so in its row, with the reason. A test fails if a row is missing, maps to nothing, or maps to a requirement without a test (PKG-7).

| AT | Was | Met by | How |
|---|---|---|---|
| AT-1 | Inventory: detect the AI products a project uses from their marker files, with project or user scope | INV-1 INV-2 UI-6 UI-23 | Absorbed by Wit's inventory: detection and scope added to the existing setup reader; scope reads "This project" or "Home folder · all projects" everywhere, and a sub-folder or worktree opens its main checkout. |
| AT-2 | Read every product's usage (sessions, prompts, replies, tokens, tools) through one adapter port, only reading the products' own files | PROD-1 PROD-2 PROD-3 PROD-4 PROD-5 PROD-6 PROD-7 PROD-10 PROD-12 PROD-13 DATA-1 | Claude Code's reader became the first adapter; every row is tagged with its product and the dashboard has a product lens. Products' files are only read (Cursor's databases opened read-only). |
| AT-3 | Pricing for every vendor, ≈ for family prices, unpriced never $0, a local price override; honest cost: approximate prices marked, unpriced counted apart, "tokens not recorded" said | PRICE-1 PRICE-2 PRICE-3 PRICE-4 PROD-12 UI-23 | Absorbed by Wit's price book and per-product totals. |
| AT-4 | A Most used ranking across products and kinds | INV-3 | New in Setup. |
| AT-5 | Git signals: AI co-author trailers from every vendor, commits that touch tests | PROD-11 | Absorbed by Wit's git reader. |
| AT-6 | A toolset timeline: installs, updates, removals and first uses | TIME-1 TIME-2 TIME-3 | Merged with the tuner's and practices' change log into one timeline. |
| AT-7 | Insights: idle products, evaluator budget | IMPR-8 BUD-4 | Absorbed by Wit's one improvements registry; duplicates merged. |
| AT-8 | TDD episodes: test-first, red→green, verified | PRAC-7 TARGET-2 | Replaced the binary TDD check behind the TDD practice. |
| AT-9 | SOLID from git proxies and AI-code survival | PRAC-15 PRAC-9 QUAL-2 | Free git layer beside the on-demand judge. |
| AT-10 | Goals: what good means for the project | TARGET-1 TARGET-2 TARGET-3 TARGET-4 TARGET-5 | Renamed Targets (so not to clash with `/goal`); they drive bands, health and the Overview headline. |
| AT-11 | Compare with bootstrap intervals, minimum effect and confounders | CMP-1 CMP-2 CMP-3 CMP-4 CMP-5 CMP-6 CMP-7 CMP-8 | One engine behind experiments, practice arms, Actions, trials, benchmarks and the Compare drawer; Mann–Whitney removed. |
| AT-12 | Prompt clarity checks, cost bands, suggestions, the cost median and top 10%, and why a prompt cost | COACH-12 COACH-13 COACH-15 COACH-16 COACH-17 | Merged into the Coach's six skills; cost bands renamed Cost size; up to three suggestions (the first is the week's focus), a cost header and a "why it cost" row on each prompt's card. |
| AT-13 | A definition behind every metric | DEF-1 DEF-2 DEF-3 DEF-4 DEF-5 | Wit's registry kept; missing definitions ported in. |
| AT-14 | Dashboard: views over 7, 30 or 90 days, in light and dark, a product filter; every number follows the range unless range-free | UI-8 UI-9 UI-11 UI-13 UI-18 UI-21 UI-24 PKG-10 | Absorbed by Wit's views and scope bar (90 days added); Discover added as a view. A test checks every Overview, Coach and Discover number follows the range or is listed range-free with its reason. Deliberate difference: untrusted strings are escaped into the markup each pure renderer returns (testable without a DOM) rather than built as DOM text nodes, because Wit's renderers are string functions; a test renders every view with every string poisoned. |
| AT-15 | Project switcher: siblings, recent, native folder picker, project in the URL | UI-15 UI-19 | Added to Wit's scope bar. |
| AT-16 | Discover: needs, catalog, Remove/Keep/Reconsider/Switch/Try with grades, trust, switching cost, value | DISC-1 DISC-2 DISC-3 DISC-4 DISC-6 DISC-7 DISC-8 | New Discover view and `wit discover`; needs include the services a project depends on and heavy standing context; one contract test over every registry source. |
| AT-17 | Trials that end in keep, revert or inconclusive | TRIAL-1 TRIAL-2 TRIAL-3 TRIAL-4 | Judged by the one compare engine. |
| AT-18 | Benchmarks: tasks and arms run in clones, budget-checked, `--yes` gated, on Claude Code, Codex, Gemini CLI and Aider, with arm permissions and environment | BENCH-1 BENCH-2 BENCH-3 BENCH-4 BENCH-5 BENCH-6 BENCH-7 BENCH-8 | Runners for all four products behind one contract. Deliberate deviation (BENCH-5): runs start only from the CLI or Wit's own page, never from MCP, because a run spends money and changes files; MCP gets the read-only `wit_bench`. |
| AT-19 | The tool's own cost with a budget, including its tool results read in other turns | BUD-1 BUD-2 BUD-3 BUD-5 BUD-6 | Wit's own spend (judge, SOLID judge, bench, scan) with a rolling budget, plus an estimate of its MCP tool results read in your sessions (shown, not blocked). |
| AT-20 | Read-only MCP tools, and an ask command for when the server isn't loaded | UI-5 UI-16 UI-22 DISC-6 | Absorbed as `wit_*` tools on Wit's one MCP server; `wit ask` prints the overview, Coach and Discover as one compact JSON answer. |
| AT-21 | Snapshot export: one offline HTML file with 7, 30 and 90 days, bench rounds and Compare for the top tools and products | SNAP-1 SNAP-2 SNAP-3 SNAP-4 | `wit export`, written to Wit's data home or `--out`. |
| AT-22 | No network except an opt-in scan of a few named hosts | PRIV-5 DISC-5 | PRIV-5 amended to allow exactly Scan. |
| AT-23 | The local server answers only on loopback, and only for a project that is an existing folder | PRIV-5 PRIV-6 | Already Wit's design (localhost only, same-origin POST with Wit's header); a project that isn't an existing absolute folder now gets 400. |
| AT-24 | Writes only when asked | ACT-10 ACT-11 TARGET-1 BENCH-1 | Reconciled: Wit writes through Actions you approve, plus `goals.yml` and `bench.json` when you ask. |
| AT-25 | Contract tests for every adapter: products, catalogs and agent runners | PROD-8 DISC-8 BENCH-8 | One shared contract suite each for product adapters, registry sources and bench runners. |
| AT-26 | Strict test-first development with a 100% coverage gate | QUAL-4 PKG-4 PKG-8 | Wit's gate already failed below 100% of lines, branches and functions; the rule "No production code without a test that demanded it" is now in CLAUDE.md and a test checks the gate is wired with nothing excluded. |
| AT-27 | Compare is per prompt and per commit, never per session | CMP-5 CMP-7 CMP-9 | Compare's units are sessions read per prompt or call, and commits (code files, tests, reverts); with and without a tool added. |
| AT-28 | An async SessionStart hook records the toolset, so changes are dated | INV-2 HOOK-6 PERF-2 | A second SessionStart hook runs `wit snapshot` in the background; it never blocks and fails silently. The dashboard's own snapshot stays, to catch changes mid-session. |
| AT-29 | One slash command for the tool's questions | COACH-14 UI-17 PKG-6 | Became Wit's `/wit:*` commands: discover, compare, bench, export and coach. |
| AT-30 | Platform: Node ≥ 23.6, no new runtime dependencies, UI tests in headless Chrome | PKG-5 PKG-11 PERF-2 UI-13 | Deliberate change for Wit, because running TypeScript by type stripping needs Node ≥ 23.6 (erasable syntax only) and the pages are checked in headless Chrome with axe; no runtime dependency was added. |
