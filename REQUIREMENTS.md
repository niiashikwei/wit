# Wit requirements

Wit is one Claude Code plugin with two parts: the **token optimizer** (hooks, tuner, statusline and audit) and the **dashboard**, a live local view of how the project is delivered and what it costs.

Requirements are grouped by domain. Each has a stable ID made of the domain's prefix and a number (`HOOK-3`); IDs are never reused. Every test in `plugins/wit/test/*.test.ts` has a `// @req ID …` line just above its `test(`, and `traceability.test.ts` fails the build if a requirement has no test, a test cites an unknown ID, or a test has no tag. Print the matrix with `npm run trace`. The mapping from the old numbered IDs (R1–R88) is in [docs/requirements-map.md](docs/requirements-map.md); metric terms are explained in [docs/glossary.md](docs/glossary.md).

## Hooks: context shaping and the read guard (HOOK)

What the token optimizer's hooks do inside a session.

| ID | Requirement |
|---|---|
| HOOK-1 | At session start, Wit injects a short token-etiquette brief (≤ 1,200 chars), up to 3 learned tips, and a warning when the project's CLAUDE.md exceeds the configured line limit. |
| HOOK-2 | Reads of small files, and ranged reads (`offset`/`limit`) of any file, pass silently. A full read of a file above the line threshold triggers the guard. Binary/notebook/image files are never guarded. |
| HOOK-3 | In `nudge` mode the guard denies the first full read of a large file per session and **always allows** a repeat attempt, so it can never block work. |
| HOOK-4 | Guard mode is `off`, `warn` (default) or `nudge`, set in `tuning.json` and overridable per shell with `WIT_GUARD`. `off` disables the guard. |
| HOOK-5 | Bash hints fire only for command families learned to be noisy, and not when the command already limits output (`-q`, `\| tail`, `\| head`). Hints never deny. |
| HOOK-6 | Hooks never break a session: on malformed input, missing files, or an unwritable data directory they exit 0 with no output. |

## Privacy (PRIV)

What Wit records and what it never records or sends.

| ID | Requirement |
|---|---|
| PRIV-1 | The token optimizer's metrics never contain file paths, file contents, prompts, full commands or tool output. Paths/sessions/projects are stored as salted hashes. The salt is random per machine and stored with `0600` permissions. Command families come from a fixed allowlist; everything else is recorded as `other`. Tool names (built-in and MCP, e.g. `mcp__server__tool`) are recorded so tips can name heavy tools, but never their inputs. |
| PRIV-2 | `WIT_METRICS=off` records nothing. |
| PRIV-3 | The token optimizer makes no network calls: no networking modules are imported by any hooks module (`src/hooks/`); `child_process` only starts the background tuner and Claude Code's own `claude plugin` commands. |
| PRIV-4 | Wit keeps commands and hook output only as short excerpts with secret-shaped strings masked (mysql-style `-p` passwords too, while other `-p` flags stay readable), prompts only as short excerpts, and never stores an agent's message bodies, only its verdict. Its store is local: one SQLite file per project. |
| PRIV-5 | Wit makes no outbound network calls of its own; the only network access is through the `gh` CLI, and only when the project opts in (DATA-4). Its web server binds to 127.0.0.1 and refuses requests not addressed to localhost (DNS rebinding). |

## Self-tuning (TUNE)

How the background tuner adjusts the hooks from what happened.

| ID | Requirement |
|---|---|
| TUNE-1 | The tuner adapts the read guard from outcomes: it promotes `warn`→`nudge` when large full reads persist (≥ 2/session over ≥ 5 sessions), loosens the threshold ×1.25 when > 40% of nudges are overridden, falls back to `warn` above 60%, and tightens ×0.9 below 10%, within bounds 400–4000 lines and only with ≥ 8 nudges of evidence. |
| TUNE-2 | The tuner learns noisy Bash families (≥ 3 samples, average > `noisy_bytes`) and forgets families that become quiet. |
| TUNE-3 | Every tuning change is logged in `history` with a reason (capped at 50 entries). `pinned: true` freezes settings (savings still update). `--dry-run` writes nothing. |
| TUNE-4 | The tuner regenerates up to 4 learned tips from metrics: a tool producing > 40% of output bytes, an MCP tool averaging > 10 KB/call (≥ 3 calls), a cache hit rate < 50% (≥ 3 sessions), > 85% of output on Opus, and > 0.5 compactions per session. |
| TUNE-5 | The tuner summarizes each finished session's token usage from its transcript, counting numbers only and de-duplicating repeated message IDs. |

## Savings (SAVE)

How saved tokens and developer hours are counted and shown.

| ID | Requirement |
|---|---|
| SAVE-1 | Savings are counted only for heeded interventions: an accepted nudge (full size minus the ranged read actually done) and a heeded Bash hint (learned average minus actual output). Overridden nudges, and negative differences, count zero. |
| SAVE-2 | Savings are shown to the user at session start (last session + 30-day total), live in the statusline, and in the `/token-audit` report. |
| SAVE-3 | Savings put the token optimizer's tokens beside developer hours saved: only adopted CI experiments count, as seconds saved per run × runs a week since the change, a week and all told. |

## Data home and ingest (DATA)

Where Wit reads its data from, and how it keeps the local store correct.

| ID | Requirement |
|---|---|
| DATA-1 | Wit reads only files Claude Code already writes (session and subagent transcripts, the `.claude/` setup, optional hook logs), so it works for any project in any language with nothing installed in the project. Ingest is incremental and idempotent: reading again changes nothing, a half-written line waits, a shorter file starts over, a character split across reads isn't lost, a finished run stays finished, and each reply's tokens count once however many lines it spans. |
| DATA-2 | Hooks are named by their script. Their runs, time, verdicts, blocks and overrides come from the hook timing log (`runs.jsonl`) and decision log (`events.jsonl`) when present, else from the transcripts; one hook's timing log doesn't hide another hook's transcript records, and a session's rule table counts only that session's blocks. |
| DATA-3 | Wit reads the project's git history with `git` (never a shell): commits reachable from the main branch with their files and line counts, which landed on main, whether Claude co-authored them (Co-Authored-By trailer or Claude Code footer) and what they revert. Reading is incremental, and starts over when history is rewritten. Optional `.claude/wit.json` settings are validated: unknown keys and values of the wrong shape fall back to defaults. |
| DATA-4 | GitHub data (CI runs, deployments, incident issues) is read through the `gh` CLI only when `.claude/wit.json` sets `"gh": true`, at most every ten minutes; with it off no `gh` process runs, and a missing or signed-out `gh` is skipped silently. |
| DATA-5 | Test results and coverage are read from the reports test runs leave (JUnit XML, lcov, Cobertura, JaCoCo, coverage.py JSON, Istanbul JSON, Go cover profiles) in the usual output paths or configured ones. Each version of a report is kept once, by content hash, with a bounded history. |
| DATA-6 | Resource use is sampled from `ps` and the OS: CPU and memory of Claude Code, its MCP servers, hooks and other commands, and Wit itself, plus the machine's load, memory and free disk. Command lines are read only to tell processes apart and never stored. The project's disk footprint is measured at most every ten minutes. Samples older than a week are averaged to one an hour and dropped after 90 days. Test and build commands Claude ran are timed. |
| DATA-7 | A session that moved between worktrees has a copy of its transcript in each worktree's folder. Wit reads only the largest copy of each session's and each agent's transcript, so every line counts once and is read once; agent meta files are read after every transcript. |
| DATA-8 | Wit reads from transcripts: Stop and SubagentStop hooks from their summary lines (each command's time, and whether it failed or stopped the turn), failed API calls the session retried, turns where Claude worked too long without a word, and the pull requests a session opened or worked on (one row each, with when it was first and last seen). |
| DATA-9 | Reports are also found in a monorepo's packages (the folders `package.json` `workspaces` names, else apps, packages, libs, services, modules and crates) and in the project's worktrees under `.claude/worktrees` (the 20 most recently changed), the newest copy of each report path winning. Paths in a report are mapped to the project: absolute paths made relative (a worktree's path counts as the project's), and paths relative to the report's package joined to it. Jest and Vitest JSON results are read too. |
| DATA-10 | Wit reads from transcripts the name each session was given, work started to run on its own (background commands and agents, monitors) with its task id, the notices that say it finished, failed, was stopped or reported an event, and what Claude asked the person (a question, a plan to approve, a go-ahead and whether the session stops until it is answered); a question or plan is answered by its result, a go-ahead by the person's next prompt. |
| DATA-11 | A Bash command counts as a test or build run only when one of its commands runs one: heredoc bodies and quoted text are set aside (text quoted after `-c` is kept), and so are commands that read, search or edit text (sed, cat, grep, echo, git and the like). |
| DATA-12 | Generated files (lockfiles, generated database types, snapshots, minified bundles, protobuf and other generated code, `generated/`, `dist/` and `build/` folders, and anything marked `linguist-generated` in `.gitattributes`) are left out of rework, churn hotspots, the test-to-code ratio and coverage of changed code. |

## Flow and delivery (FLOW)

How fast work moves from idea to production and where it waits.

| ID | Requirement |
|---|---|
| FLOW-1 | DORA metrics (deployment frequency, lead time for changes, change failure rate, time to restore) come with their State of DevOps bands and a weekly trend. A deploy is each change landing on main, matching tags, GitHub deployments or a GitHub workflow, as configured; it fails when a revert of what it shipped, a hotfix or rollback, a failed status or an incident follows within the failure window. |
| FLOW-2 | The main branch is the remote's default branch (`origin/HEAD`), else main, master or trunk, read from whichever of the local and remote copies is ahead. The deploy rule defaults to `auto`: release tags (v1.2, 1.2.3, release-4) when the project has two or more, else each change landing on main; a rule set in `.claude/wit.json` is kept, and the Delivery tab says when the rule was picked automatically. |
| FLOW-3 | The time hooks hold the work up (UserPromptSubmit, PreToolUse, PermissionRequest, Stop and SubagentStop hooks) is totalled and given per prompt, graded against 10 and 30 seconds. |
| FLOW-4 | A Status tab, first in the dashboard, and a `wit_status` tool say where things stand without asking Claude: what waits on the person (the newest unanswered ask per session, and sessions whose API calls are failing), oldest first; work running on its own with when it should finish (the median of earlier completed runs of the same kind of work, overdue past their 90th percentile, nothing given with fewer than two), monitors with their newest event (stopped after 30 minutes), foreground agents still writing, and CI still running; the sessions active in the last day with their state (waiting, working, idle), branch, worktree and last prompt; and what finished in the last six hours. The tab reads it again every ten seconds while open. |
| FLOW-5 | Wit measures how long sessions sat stopped waiting on the person: each blocking ask (a question or plan until its answer, a go-ahead until the person's next prompt), with the total, the median and 90th-percentile wait, the longest, and how many waited over 15 minutes. When three or more waited that long and the 90th percentile is past it, an improvement suggests notifications and batching questions. The AI tab shows the time waited and the usual time to answer. |
| FLOW-6 | Wit keeps each background shell command next to its description and names the step it runs by its script or tool and subcommand (`bash scripts/ship.sh full --fast` is "ship.sh full"); commands that only wait or look (poll loops, sleeps, tail) are not steps. The Delivery tab's local pipeline gives, over the DORA range, background runs, the share that failed (runs stopped by hand count as neither), the time failed runs took, and each step's runs, failures, stops, usual time and time lost, most failures first. A step failing three or more times and in at least a fifth of its runs raises an improvement (three at most). |
| FLOW-7 | The Delivery tab gives what Claude cost per deploy over the DORA range: all usage in the range divided by its deploys, none when there were no deploys. |
| FLOW-8 | The Review stage counts a change as landed through review by either route: a merge commit or a squash-merged pull request (a subject ending in its number, like "(#12)"), or a review agent's approval. Landed commits within ten minutes of each other are one landing (a rebased or cherry-picked batch), and the agent metric is approvals over landings, capped at all of them; it shows only when a review agent approved something. The stage takes the better of the two. |

## CI analysis (CI)

Where continuous-integration (CI) time goes.

| ID | Requirement |
|---|---|
| CI-1 | With GitHub on (DATA-4), each finished workflow run attempt's jobs are fetched once through `gh api …/actions/runs/{id}/attempts/{n}/jobs` (paged at 100) and kept in the store; jobs that never started or haven't finished are left out, at most 40 run attempts are fetched per read (newest first), and a failed fetch is not marked read, so it is tried again next time. |
| CI-2 | A CI job maps to a pipeline stage (install, build, lint, typecheck, unit, integration, e2e, security, deploy, other) by common job names; `"ciStages"` in `.claude/wit.json` (job name → stage) wins over the built-in rules. |
| CI-3 | Each CI run attempt's critical path is the chain of jobs someone waited on: from the last job to finish, back through the job that finished most recently before each one started; waits for a runner (gaps over a second, and the wait before the first job) count as queue; skipped jobs are left out. |
| CI-4 | CI stages are ranked by the critical-path minutes they take a week, with their share of the critical path and a trend (rising or falling when the window's second half differs from its first by more than 10%). |
| CI-5 | A heat map gives each stage's critical-path minutes per day (or per week, Monday first), one row per stage, hottest first. |
| CI-6 | `wit_ci` gives the critical paths, bottlenecks, heat map and recent runs; `wit_improvements` gives the scored backlog, guardrails, experiments and savings; both are on MCP, and the Delivery tab shows the CI critical path and bottlenecks. |

## Quality (QUAL)

Whether tests, coverage and AI-written code are holding up.

| ID | Requirement |
|---|---|
| QUAL-1 | The testing pyramid lists every test found in the source (Python, JS/TS, Go, Java/Kotlin, Ruby, Rust, C#) joined with its latest result, classified into unit, integration and end-to-end by configured globs then conventions, and grouped by layer → module → file → class → test or by feature (configured globs, requirement tags, else module). Every level gives test count, results, flaky tests, time and the coverage of the code its tests target, saying which coverage it is. |
| QUAL-2 | Quality and AI effectiveness: AI co-authored share of commits and lines, AI lines redone within 14 days against everyone else's, tokens and cost per AI commit and line, cache hit rate, corrections, interrupts, permission denials, compactions, tool error rate, test-to-code ratio, churn hotspots and coverage of changed code. |
| QUAL-3 | The health scorecard grades each SDLC stage (plan, code, review, test, build and CI, deploy, operate, AI efficiency) good, needs a look, bad or no data, as its worst measured metric, shows each metric's target, and says how to turn on a stage with no data; never-run tests count as no data. |
| QUAL-4 | `npm run verify` (run locally; there is no CI) fails when unit-test coverage drops below 100% of lines, branches and functions for the Node code (hooks, server, collectors, metrics and the dashboard's modules). Coverage ignore comments are kept to genuinely unreachable lines, each with a reason. |
| QUAL-5 | A test is flaky when it both passed and failed on the same commit (test reports are tagged with the commit checked out when they're read); results without a commit fall back to having had more than one outcome. Skips don't count. There is one flaky definition. |
| QUAL-6 | Guardrails from the project's test-report history: line or branch coverage may not drop more than 0.1 points, and the test count may not fall unless the change declares that many exact duplicates; unmeasured values are not judged. |
| QUAL-7 | A unified diff that skips or disables a test, or removes an assertion, in a test file fails a guardrail per offending line with its file and text. |
| QUAL-8 | Wit gives each review agent (an agent type with "review" in its name) its runs, approvals, change requests, runs with no verdict, catch rate (change requests among verdicts), cost and cost per change request. A reviewer that approved all of ten or more verdicts raises an improvement. The AI tab lists the reviewers with the overall catch rate. |
| QUAL-9 | `wit guard` checks the staged diff (`git diff --cached`) with the QUAL-7 guardrail and exits 1 with each offending file and line when tests were skipped or assertions removed, 0 when not, and 2 when no diff can be read. It is opt-in (run by hand or from a git hook). |

## Tokens and cost (COST)

Where tokens and money go.

| ID | Requirement |
|---|---|
| COST-1 | `wit tokens` summarizes sessions, cache hit rate, tool output sizes, guard outcomes, savings and tuning history, and handles having no data. |
| COST-2 | Tokens split into work, orchestration (coordination tools, commands that only look or wait) and replies, by session (its own apart from its agents'), by agent type (nested agents under the type that started them) and per day. Hook context is estimated as output chars ÷ 4 and skill context as loads × SKILL.md size ÷ 4, both labelled estimates. |
| COST-3 | A task is one prompt and everything until the next prompt in its session, its agents included. Each task gets a category (feature, bugfix, test, refactor, docs, review, explore, ops, chore, status, approve, interrupt), new and cached tokens, an estimated cost from list prices (cache writes and reads priced apart), time, tool calls and errors, and whether the next prompt corrected it; totals come by category, model and day. |
| COST-4 | Every reply re-reads the whole conversation, so Wit measures the context carried per reply, by session and in total, and what re-reading it costs (and its share of the bill). The AI stage of the health scorecard is graded on context per reply (≤ 150k tokens good, ≤ 300k needs a look) rather than on compactions, which shrink it. Sessions over 200k tokens a reply with 50 or more replies are listed, heaviest cache-read bill first, and raise one improvement to start fresh sessions sooner. The AI tab shows these with API errors, quiet turns and pull requests. |
| COST-5 | Task categories include status (asking where things stand) and approve (a go-ahead or an answer); a go-ahead whose task edited files is categorised by those edits. |
| COST-6 | Cost is summed by git branch across sessions and the agents they started (each reply records its branch), most expensive first, with replies, new and cached tokens and sessions; replies with no branch are shown as such. |
| COST-7 | Wit costs each session's main thread next to the agents it started (an agent's reply is one recorded with an agent id or from its own transcript), with the main thread's share overall and per session, for the sessions that started agents. The AI tab shows the share and a table of sessions. |
| COST-8 | Wit keeps Claude Code's own running cost total for each session (its highest), and the AI tab shows it for the sessions active in the range, over their whole life, beside Wit's estimate from token counts for the same sessions' main threads (Claude Code's total leaves out agents that keep their own transcript). A compaction's summary is not counted as a prompt. A folder the disk footprint could not size in time is shown as unsized, not as zero, and tried again a day later. |
| COST-9 | Wit bands the main session's replies (not agents') by the context each carried (under 100k, 100–200k, 200–400k, 400–800k, over 800k tokens) with each band's replies and cost, and prices the cache reads spent on context above 200k as what starting fresh or compacting sooner would have saved, with its share of the main sessions' cost. The heavy-context improvement quotes that figure. |
| COST-10 | Wit counts the main session's calls that only watch CI or a pull request (`gh run/pr/workflow` watch, view, checks, list or status; `gh api` on check runs, workflow runs, statuses or pulls; poll loops starting with sleep, until or while; Monitor, ScheduleWakeup, TaskOutput and PR tools), each costed as the main-session reply that followed it (the context read again), by kind. Twenty or more such calls costing $5 or more raise an improvement to hand the watching to a background command or a cheap agent. |
| COST-11 | Wit reads how many of each reply's cache writes went to the 1-hour cache and prices those at twice the input rate (5-minute writes at 1.25 times), never more than the reply's writes; a reply without the split is priced as 5-minute writes. |

## Improvements (IMPR)

The ranked list of fixes, experiments and the audit.

| ID | Requirement |
|---|---|
| IMPR-1 | Improvements are ranked by return on effort, each with its evidence, the fix, minutes saved a week, risk and effort. Rules: hooks wired without timing (set up first, and no silent-hook alarm before timing exists), hooks slow against their event's budget, tools that often fail, the project's own unused skills and agents, work done without its skill or agent, review agents without verdicts, agents that mostly coordinate, chatty hooks and heavy skills. With nothing wrong, the list is empty. |
| IMPR-2 | Every improvement gets a backlog score, minutes saved a week (with 30 for each point of risk it removes) × confidence (0.5 by default, a technique's record as a Beta(1,1) mean) ÷ (hours of effort × (1 + change risk: 0 config, 0.5 workflow, 1 test code)), and the list is ranked by it; CI stages taking 5 minutes a week or more of the critical path become candidates. Invalid inputs throw. |
| IMPR-3 | Small-batch rule: an item over 200 changed lines, or missing its hypothesis or target metric, is held out of the ranking with the reason; ties rank by id. |
| IMPR-4 | A before/after experiment around a commit or date compares successful CI run times (or fresh tokens per session): under 10 runs on either side is inconclusive; adopt needs Mann–Whitney p < 0.05 and a median gain of at least 30 s (tokens: none) and 5%; a significantly worse result, or any failed guardrail, rejects; anything else is inconclusive. Experiments come from `"experiments"` in `.claude/wit.json` or the `around` input. |
| IMPR-5 | The Mann–Whitney U test is two-sided with a tie-corrected normal approximation, and the median handles odd and even counts. |
| IMPR-6 | Wit ranks hooks that ran 100 times or more by the time their runs took above 100 ms (what a fast hook takes), with event, runs and median; a hook on every tool call or prompt (PreToolUse, PostToolUse, PermissionRequest, UserPromptSubmit) with a median of 250 ms or more raises an improvement valued at that whole added time, in place of the slow-hook one. The AI tab shows all three levers. |
| IMPR-7 | `wit audit [dir]` reports an oversized CLAUDE.md (including `@imports`), > 5 MCP servers, agents without `model:`, over-long skill descriptions, and large/generated files not denied in settings, as JSON ranked by severity. |

## Dashboard, CLI and MCP surfaces (UI)

How people and Claude reach the numbers.

| ID | Requirement |
|---|---|
| UI-1 | The overview and tables give sessions, hints followed (a hint counts when its skill was loaded earlier in the session), blocks, agent active time and tokens, and p50/p95/max per hook, rule, skill, agent and tool (MCP tools grouped by server), over 1 hour, today, 7 days, 30 days or everything, narrowed to a session, branch or project. |
| UI-2 | The timeline lists one session's hooks, hints, skills and agents in order, nested agents one level deeper under the call that started them. Coverage lists every hook, rule, skill and agent defined in the project, the user's folder and installed plugins, and marks each active, missed, idle or off; a skill loaded after its gate counts as active again. |
| UI-3 | The dashboard is one self-contained page (no CDN dependency) that works from the local server and as a claude.ai artifact through the MCP server. Its views are pure functions from tool data to HTML, built from `web/src` into the single `web/dashboard.html`; each view reads only its own tools; state is never shown by colour alone. |
| UI-4 | A prompt hook in a Stop summary (prose a model checks, as `/goal` sets) is named "prompt hook" rather than after the event, so it never reads as a second copy of the event's script hooks. |
| UI-5 | The MCP server (stdio) answers `initialize`, lists only read-only tools (`wit_overview`, `_live`, `_items`, `_item`, `_timeline`, `_coverage`, `_tokens`, `_inventory`, `_projects`, `_health`, `_dora`, `_tests`, `_tasks`, `_resources`, `_quality`, `_status`, `_ci`, `_improvements`, `_definitions`) and returns structured results as objects. |
| UI-6 | The CLI (`serve`, `report`, `mcp`, `init`, `ingest`, `projects`) reads its flags (`--port`, `--range`, `--project`, `--open`, `--port=…`); the project defaults to the git repository's main checkout, so worktrees count as one project. |
| UI-7 | `wit init` routes each simple hook command in `.claude/settings.json` and `settings.local.json` through the hook timer, leaves commands with shell operators alone, never wraps twice, and `--undo` restores them. The timer passes the hook's stdin, stdout, stderr and exit code through untouched and logs one JSON line per run. |
| UI-8 | The dashboard has five views (Overview, Flow, Quality, Cost, Setup) plus Improvements and a Glossary, each answering one question; together they show every number the nine old tabs showed, each once, and old tab links open the view that absorbed them. |
| UI-9 | Every view discloses in the same levels: a one-sentence headline generated from its data; 3–4 key numbers, each with a trend arrow, a good/needs-a-look/bad band from the metric registry and an ⓘ popover with its definition, formula and source; clicking a number opens "Why?" with its driver chart and Related chips from the registry; "Show details" reveals the full charts and tables. A breadcrumb shows the depth; nothing past the key numbers shows by default. |
| UI-10 | ⌘K / Ctrl+K opens a keyboard-navigable command palette that fuzzy-matches views, metrics (name, id, synonyms), hooks, skills, agents and sessions, and questions ("why is CI slow" → Flow › CI critical path, "what costs the most" → Cost, "flaky tests" → Quality). |
| UI-11 | One scope bar (project, branch, session, range) is shared by every view; the view, scope, open "Why?" and details live in the URL hash so links and back/forward work; defaults are 7 days, the project the server reads (never whichever project is listed first) and all branches, and choices persist in `wit-*` localStorage keys. |
| UI-12 | Views show skeletons while loading, errors in place, and empty states that say how to get the data (e.g. turn on `gh` in `.claude/wit.json` for CI). |
| UI-13 | The dashboard meets WCAG 2.2 AA: axe-core finds no serious or critical violation in light or dark on any view or level; tabs, dialogs and popovers carry ARIA roles; everything works by keyboard with visible focus; motion respects prefers-reduced-motion; the categorical palette passes the colourblind-safety validator; numbers use tabular figures; a keyboard-accessible light/dark/system theme toggle is saved in `wit-theme` (system follows prefers-color-scheme); no horizontal page scroll down to 360 px. A headless Chrome smoke test checks each view renders with no console error, skipping with a message when no Chrome is installed. |
| UI-14 | The Glossary lists every registry metric by view with its definition, formula, source and related metrics, filters by words, and is linked from every ⓘ. |

## Metric definitions (DEF)

One written-down meaning for every number.

| ID | Requirement |
|---|---|
| DEF-1 | Every number Wit shows (dashboard tiles and charts, API and MCP tool outputs, the statusline, savings) has exactly one entry in the definitions registry (`src/core/definitions.ts`) with a unique id, a name, a plain-language summary of at most 12 words, a 1–3 sentence definition, a formula, a data source, a unit, which direction is better, its dashboard view (overview, flow, quality, cost or setup) and a group. |
| DEF-2 | Each definition lists related metrics, and every related id exists in the registry, so the relationship map has no dangling links. |
| DEF-3 | Every API tool that shows metrics declares which parts of its answer are which metric ids; each declared part is present in the answer and each id is defined. The health scorecard's metrics carry their id and are graded with the registry's bands, and the DORA bands come from the registry. |
| DEF-4 | `wit_definitions` (API and MCP) returns the whole registry, one metric with its related metrics by id, or one view's metrics; an unknown id is an error. MCP tool descriptions name the metric ids their answers contain. |
| DEF-5 | `docs/glossary.md` is generated from the registry by `npm run build`, and `npm run check` fails when it is out of date. |

## Packaging and project rules (PKG)

How Wit ships and the rules the repository enforces on itself.

| ID | Requirement |
|---|---|
| PKG-1 | Plugin and marketplace manifests are valid JSON with matching names; every hook command points at a script that exists; agents and skills have valid frontmatter (`name`, `description`), and every agent pins a cheaper `model`. |
| PKG-2 | The plugin wires the `wit` MCP server to `dist/surfaces/cli.js`, which is committed and built from `src` (`npm run verify` fails if `dist/` differs); the dashboard page and hook timer ship with it; `/wit:dashboard` and `/wit:process-report` call the same CLI. |
| PKG-3 | No retired product names in shipped files: nothing under `plugins/wit/` or in the README names the old dashboard or CI products, except lines marked `@legacy` that read old settings, data or tool names for one release, and the plugin's dashboard folder name until the source layout moves. |
| PKG-4 | Every requirement has at least one test, every test carries a `// @req` line naming known requirement IDs (`PREFIX-n`), and `npm run trace` prints the requirement ↔ test matrix. |
| PKG-5 | Verification is local, not CI: `npm run verify` runs the typecheck, tests with the coverage gate, traceability, performance budgets, the build-up-to-date check and the headless UI and accessibility tests. `wit init --pre-push` (or `npm run hooks:install`) adds an opt-in git pre-push hook that runs it, idempotently and beside any existing hook; `--undo` (`npm run hooks:uninstall`) removes only Wit's part. The repository has no `.github/workflows`. |

## Performance and storage limits (PERF)

Speed budgets and storage bounds.

| ID | Requirement |
|---|---|
| PERF-1 | Storage is bounded: metrics are trimmed to the most recent 20,000 lines, and per-session state older than 2 days is deleted. |
| PERF-2 | Hook latency: p95 per invocation of the built runner (`dist/hooks/run.js`, which loads only Node built-ins and `src/hooks`) ≤ 60 ms (typically ~30 ms; slower machines relax it via `WIT_PERF_BUDGET_MS`); `session_end` returns within the same budget by handing tuning to a background process. |
| PERF-3 | The guard stays fast on huge files (line counting capped at 20 MB, ≤ 300 ms on a 50 MB file), and the tuner processes a full 20,000-line metrics file in ≤ 2 s. |

## Self-update (UPD)

How Wit learns of and installs newer versions of itself.

| ID | Requirement |
|---|---|
| UPD-1 | Wit checks for a newer version of itself at most once a day (or on demand with `update.js check --force`) without any network code of its own: it asks Claude Code to refresh the marketplace Wit was installed from (`claude plugin marketplace update <marketplace>`), then reads Wit's version from that local copy (still read when the `claude` command is missing). Versions compare by number; anything unreadable is never newer. Failures are recorded, never raised. `"update": {"check": false}` in `tuning.json` or `WIT_UPDATE_CHECK=off` turns checking (and automatic updates) off. |
| UPD-2 | At session start, when a newer Wit is known, the person is told (installed and new version, and `/wit:update`) and Claude is asked to offer the update once; nothing is said when up to date or switched off. A check older than a day runs detached in the background, so the session never waits on it. |
| UPD-3 | `/wit:update` (and `update.js apply`) refreshes the marketplace and runs `claude plugin update wit@<marketplace>`, records the outcome, and the next session start asks for a restart, or reports the error with how to retry. With automatic updates on (`/wit:update auto`, `update.js auto on`, or `WIT_AUTO_UPDATE=on`), session start runs the update in the background as soon as a newer Wit is known and says so. |
