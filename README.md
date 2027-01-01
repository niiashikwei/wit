# Wit

**Wit** is a Claude Code plugin that shows you where your AI coding tokens and money go, cuts the waste without slowing you down, and tells you, from your own project's data, which hooks, skills, agents, prompts, models and AI tools are actually helping. It reads Claude Code, Codex, Gemini CLI, Aider, GitHub Copilot and Cursor side by side, in any project and any language, and everything stays on your machine.

Requires Claude Code and Node 24 (or 23.6+). No other dependencies. Wit picks a Node 23.6+ itself, whatever the project puts first on the PATH: the PATH, nvm, fnm, Volta, asdf, mise, Homebrew and `/usr/bin`, newest first. It runs and remembers the Node file itself, not a version manager's shim or a link, in `~/.claude/wit/node-path`, and checks it again whenever that file changes and at the start of every session (so a Node that stopped running, say after Rosetta was removed, is replaced). A Node on a PATH folder inside the project (direnv, `./bin`, `node_modules/.bin`) is used but not remembered. Set `WIT_NODE` to choose one. The plugin starts Wit with `sh`, which macOS, Linux and WSL always have; on native Windows (not tested) the MCP server is started without a shell, so Git for Windows' `usr\bin` must be on the PATH, or use WSL. The `wit` CLI (`npx github:niiashikwei/wit`, or `node …/cli.js` in a clone) runs on the Node you start it with.

- [The problems Wit solves](#the-problems-wit-solves)
- [How Wit solves them](#how-wit-solves-them)
- [What Wit can do](#what-wit-can-do)
- [Why use Wit](#why-use-wit)
- [Use cases](#use-cases)
- [Install](#install)
- [Your first 5 minutes](#your-first-5-minutes)
- [The token optimizer](#the-token-optimizer)
- [CI and delivery analysis](#ci-and-delivery-analysis)
- [Improvements, guardrails and experiments](#improvements-guardrails-and-experiments)
- [Prompt Coach](#prompt-coach)
- [Model fit](#model-fit)
- [Actions: do this next](#actions-do-this-next)
- [Practices: switch any hook, skill or agent](#practices-switch-any-hook-skill-or-agent)
- [Model router](#model-router)
- [Wit's own tokens, live in every view](#wits-own-tokens-live-in-every-view)
- [Every AI product, Discover and Compare](#every-ai-product-discover-and-compare)
- [Privacy](#privacy)
- [Reference](#reference): commands, CLI, MCP tools, configuration, data location
- [Testing and contributing](#testing-and-contributing)

Metric definitions: [docs/glossary.md](docs/glossary.md). Requirements: [REQUIREMENTS.md](REQUIREMENTS.md). Release notes: [CHANGELOG.md](CHANGELOG.md).

## The problems Wit solves

AI coding tools are easy to start and hard to steer. After a few weeks most teams hit the same walls:

- **You can't see where the tokens and money go.** The bill arrives as one number. Which project, which task, which prompt, which model made it large is invisible.
- **Context bloats and tokens get wasted.** Whole large files are read when a few lines would do, noisy shell output floods the context, a long `CLAUDE.md` is re-sent every turn, and nobody notices.
- **You don't know whether your setup helps.** Hooks, skills, agents and MCP servers accumulate. Some save time, some cost more than they give, and some never run.
- **Prompts never improve.** Nobody scores them, so the same vague "keep going" costs the same every week.
- **The wrong model does the work.** A top-tier model answers a one-line question, or a small one flails on a cross-file change and gets corrected.
- **You can't compare AI tools fairly.** Claude Code against Codex against Cursor is argued from impressions, not from your own sessions and commits.
- **Good practice is claimed, not checked.** "We do TDD" is a belief until something shows how often it happens and whether it pays off.
- **Delivery gets slower and nobody can say why.** CI waits, flaky tests and failed deploys hide inside the average.
- **Tools that fix things are scary.** A change to a config file you can't undo is one you don't make.

## How Wit solves them

| Problem | What Wit does | Where to look |
|---|---|---|
| Can't see where tokens go | Reads each product's own local history into one store and prices it (an estimate is marked ≈, an unpriced model is shown as unpriced, never $0) | Cost view, `wit_tokens` |
| Tangled code | Draws the code as a map coloured by its flags, maps modules and imports, and flags import cycles, layering-rule breaks, untested hubs and orphan files, from the whole codebase down to one function | Code tab, `wit_codebase` |
| Wasted context | Hooks warn on large full-file reads and on noisy shell commands (never a hard block), keep a ~120-token brief, and tune themselves at the end of every session from the last 14 days | [The token optimizer](#the-token-optimizer) |
| Unknown value of hooks, skills, agents | Counts what ran, what it cost and what it saved; ranks what to remove, keep or change | Practices › Tools and Improvements |
| Prompts don't improve | Scores each prompt 0-100 by rules, shows one strength, one gap and a better version, and gives one focus tip a week | Coach view, `/wit:coach` |
| Wrong model | Judges every prompt's demand from what happened (files, tool calls, failures) and says Right-sized, Overpowered or Underpowered, with a reason and a saving | [Model fit](#model-fit) |
| Unfair tool comparison | Compares per prompt and per commit with 90% intervals and a list of confounders, and says "too early" when the data is thin | Compare, `/wit:compare` |
| Practices unchecked | Switches on practices (TDD, coverage, SOLID and more) as session rules and compares sessions with and without them (about one in five runs without) on corrections, rework and cost | Practices view |
| Slow delivery | DORA metrics, each CI run's critical path, flaky and failing tests, and before/after experiments | Code › Delivery and Code › Tests |
| Changes you can't undo | Every action shows the exact diff, backs up the original bytes, refuses if the file changed, and undoes with one command | [Actions](#actions-do-this-next) |

## What Wit can do

- **See everything in one dashboard.** Seven tabs (Overview, Code, Cost, Practices, Coach, Improvements, Glossary) that each lead with a few numbers and a "Why?" for every one. Three designs of the same data: Classic, Samsara (a wheel) and Matrix (six levels from every project down to the real items).
- **See how the code fits together.** The Code tab draws the last commit's files as a map coloured by their flags, maps modules and imports, and flags import cycles, layering-rule breaks, untested hubs and orphan files, from the whole codebase down to one function, with the tests and coverage beside them.
- **Go back in time** (History, since 2.13). Pick a range of commits, by default since the last release, and the Code tab shows what changed in it: which flags were introduced, fixed or got worse, with who (which AI product) brought each in. Step or play through it commit by commit on the Map, Dependencies and Matrix, which keep every file and module where it was.
- **Read six AI products.** Claude Code, Codex, Gemini CLI, Aider, GitHub Copilot and Cursor, tagged per product, so cost, tokens and tasks can be read together or one at a time.
- **Cut token waste automatically** with hooks that hint and never block, subagents on cheaper models, and a self-tuning read guard.
- **Coach your prompts and your model choices**, one next step at a time, with no streaks or leaderboards.
- **Switch any hook, skill or agent on or off** for the project, undoably. Home-directory items show their state but are read-only.
- **Show its own cost.** The header of every view shows the tokens Wit itself used in the last hour, day and 30 days.
- **Tell you what to try, keep, switch or drop** (Improvements › Next and its Catalogue), with an evidence grade, a switching cost and a 14-day trial that ends in keep, revert or inconclusive.
- **Measure changes.** Experiments, benchmarks in fresh clones under a budget you set, and a guard that blocks a commit that skips tests or removes assertions.
- **Stay local.** An offline snapshot export, no telemetry, and a server that listens on 127.0.0.1 only.

## Why use Wit

- **Your data, your answer.** Findings come from your own sessions and commits, not from benchmarks on someone else's code.
- **Honest about what it doesn't know.** Estimates are marked ≈, thin data says "too early to say", and no verdict claims more than its evidence.
- **It never gets in the way.** Hooks add about 30 ms and only ever hint. Nothing applies itself.
- **Everything is reversible.** Every change is backed up, previewed as a diff and undoable.
- **It watches its own overhead.** The live counter shows what Wit costs you, so the tool that saves tokens has to justify its own.
- **Private by default.** Nothing leaves your machine unless you opt in to `gh`, a Coach rewrite or a Scan, and then only as described under [Privacy](#privacy).
- **No setup and no dependencies.** Install the plugin and it starts recording. Everything else is opt-in.

## Use cases

**Cut the bill on a heavy project.** Open the Cost view. See the costliest tasks (the Matrix design's Wire level lists them), what share is avoidable spend, and the per-model split. Take the top Action ("route light questions to Haiku", "narrow these reads") as a diff you can apply and undo, and watch the next week's figure to see whether it worked.

**Find the setup that costs more than it saves.** In Practices › Tools, see which hooks, skills and agents ran, how often, how long and at what cost, and switch the unused ones off there (they come back with one click), and let Improvements track whether the change helped.

**Settle "Claude or Codex?" with evidence.** Run `/wit:compare` on the same project. Get cost and tokens per prompt, tool errors, tests per commit and reverts, each with an interval and the confounders that could explain it, instead of an opinion.

**Check that your team really does TDD.** Switch the TDD practice on in Practices. Wit adds the rule to sessions, keeps about one session in five without it as a fair comparison, and shows whether the sessions with it needed fewer corrections, less rework or less cost per task, or says "too early" until it can tell.

**Write better prompts without a course.** Open Coach. See your weakest recent prompt, what it missed and the same prompt with only the missing part added. One focus a week, with a before and after from your own history.

**Find out why CI got slow.** With `"gh": true` in `.claude/wit.json`, Code › Delivery shows DORA metrics, each run's critical path, flaky tests and recent failed deploys. Start an experiment ("cache deps") and Wit compares run time before and after.

**Roll Wit out to a team.** Add the marketplace and plugin to the project's `.claude/settings.json` so everyone is offered it. Set the project's targets in `.claude/wit/goals.yml` and the Overview leads with "3 of 5 targets met". Add `npx github:niiashikwei/wit guard` to the pre-commit hook so a skipped test never lands.

**Switch a project's hooks and agents off safely.** In Practices, a project's hooks, skills and agents each have a switch. Off writes a deny rule or moves a hook into a stash file, with a backup. Switch it back, or run `wit undo`, and the exact bytes return.

## Install

```bash
claude plugin marketplace add niiashikwei/wit
claude plugin install wit@wit
```

Restart Claude Code. That's it: Wit is active in every project.

For a team, add the marketplace and plugin to the project's `.claude/settings.json` (`extraKnownMarketplaces` and `enabledPlugins`) so everyone who opens the project is offered it.

**Updates.** Once a day Wit asks Claude Code to refresh its marketplace (`claude plugin marketplace update wit`) and tells you at the next session start when a newer version is out. Run `/wit:update` to install it, or `/wit:update auto` to update in the background. Wit has no network code of its own.

## Your first 5 minutes

**What happens automatically.** As soon as Wit is installed, its hooks start working in every session:
- each session starts with a short token-etiquette brief and tips learned from your past sessions;
- full reads of very large files and noisy shell commands get a hint (never a hard block);
- each prompt you send gets the rules of the practices you have switched on (not in the one session in five kept as a comparison), and a one-line model hint if `WIT_MODEL_HINT=on`;
- each subagent gets them too when it starts; for TDD, coverage, pyramid, requirements and research one subagent run in five is kept as its own comparison, so the holdout fills from your delegated work, not only from new sessions (a held-out session holds out its subagents too, so no comparison mixes work done with and without the rule);
- the project's toolset is recorded in the background at session start, and compactions are recorded too;
- privacy-safe metrics are recorded, and at the end of each session Wit re-tunes itself and tells you next time how many tokens it saved.

**Open the dashboard.** Run `/wit:dashboard` (or ask Claude "how are my hooks doing?"). It opens http://localhost:4673. The first load reads the project's Claude Code history (a few seconds per GB); after that it updates live. Without the plugin: `npx github:niiashikwei/wit`.

**Every tab is ready when you click it.** Just after the page opens, every view's numbers are prefetched (the one on screen first, then its neighbours) and kept live in the background: read again whenever Claude writes something new and at least every 30 seconds, paused while the page is hidden. A tab opens at once from what is already there, and "Updated … ago" says how old its numbers are. The server shares and pre-computes its slowest answers, so those reads are quick too.

**Choose a design.** The design bar at the top of the page changes how the same numbers are laid out: **Classic** (the default), **Samsara** (a wheel) or **Matrix** (green on black: follow the code down six levels, from every project to the real items). Every design shows every number, "Why?" and action Classic does; the choice is saved in your browser and can be shared as `paradigm=` in a link (`/#cost?paradigm=matrix`, or `/?paradigm=matrix#cost`). Bleach, Stormlight and Hybrid were removed in 2.12: a saved choice or an old link naming one opens Classic and says so once.

**The tabs**, seven since 2.16, each answering one question:

| View | The question it answers |
|---|---|
| **Overview** | How are things going, and what needs me? A ranked briefing of what matters most across every tab, and what it's worth |
| **Code** | How is the code put together, is it tested, and where is it tangled? Five Views: **Map** (the files as a map coloured by their flags), **Dependencies** (modules and who imports what), **Matrix** (the same as a matrix), **Tests** (failing and flaky tests, coverage and the test pyramid, for the part of the code in focus) and **Delivery** (DORA, CI on main, each run's critical path, recent deploys and the local pipeline); a metrics scorecard: Pipeline (DORA, build duration and success, commits to main) and Code (complexity, maintainability, duplication, coverage, testedness, change risk, churn, instability, coupling and cohesion); story-tracker metrics such as cycle time are left out, since a code base can't measure them |
| **Cost** | Where do tokens and money go, and what did Wit save? |
| **Practices** | Are my practices and tools helping? Four Views: **By practice** (each practice on or off, and whether it pays), **Tools** (every hook, skill and agent by scope, with the Timeline), **Products** (the AI products found and what changed when) and **Machine** (the machine and its test and build commands) |
| **Coach** | How well am I prompting, and what's my next step up? |
| **Improvements** | What should I change next, and what is it worth? Four Views: **Next** (every change ranked by what it's worth, Discover's recommendations among them), **Trials**, **Guardrails** and **Catalogue** (needs, the registry scan and benchmarks) |
| **Glossary** | What does each number mean? |

Setup, Flow and Discover were tabs before 2.16: Setup is **Practices › Tools**, Flow is **Code › Delivery** and Discover is **Improvements › Next**. An old `#setup`, `#flow` or `#discover` link lands there and says so once, and someone upgrading sees one line naming the three moves until they dismiss it.

Each view leads with a few headline numbers; click one to see what drives it, and open **Details** for the full tables.

**The Code tab** (one tab since 2.12: Quality's numbers now live on **Code › Tests**, and an old `#quality` or `#tests` link lands there) asks how the code is put together, where it is risky and whether the tests are there. It has five Views; switching keeps where you are, which lives in the address (`focus=`, `pic=`), so a link or a reload opens the same place.

- **Map** draws the last commit's files as one map, each rectangle a file sized by its bytes, in its folder's box in path order along a curve that keeps neighbours near each other, so a file stays where it is as the code grows. **Colour by** Flags (the default: the more and the worse a file's flags, the stronger), Complexity, Churn, Coverage, Size or Who wrote it (the AI product of its last change). The flags come in families: single responsibility (a source file of 400 lines or more that grew, likely), coupling and layering (an import that breaks your rules), import cycles, complexity and change risk (a function over cyclomatic 10, or a CRAP score of 30 or more) and hotspots. A glyph names each flag on its file, filled when Wit observed it and hollow when it is likely, and each module's header carries its **family count strip** ("S 2 · cycles 1"), so a flag too small to draw is still counted. The **legend** lists each family with its count (select one to show only its files), and "How to read the map" says what every mark means. The Map is one keyboard stop, a tree: the arrows, Home and End move through it, Enter or → opens a folder, a file and then a function (methods as `Owner.name`), Backspace or ← goes up, and + and − zoom; a click selects and a second click opens, ⌘ or Ctrl with the wheel (or a pinch) zooms about the pointer, and the plain wheel scrolls the page. Each level says where it is (L0 System, L1 Module, L2 File, L3 Symbol); above 1× a mini-map shows the part in view. Large codebases (over 6,000 files at a level) are drawn on a canvas, and **3D** (the 3D button or 3) stands each file as tall as its complexity, turned a quarter at a time with q and e (above 3,000 files it shows modules). Where the browser has WebGL2, 3D is drawn on the GPU, and it falls back to the 2.5D canvas without it or under forced colours. Live updates never move your place: focus, selection and the camera stay put. Under the map, **Show all as table** lists every file with its figures; the Map's table twin is always there.
- **Dependencies** shows the modules (the folders at the depth that gives 4 to 15 of them, or `architecture.depth` in `.claude/wit.json`) as a layered map with import arrows, and **Matrix** as a dependency matrix, each with an equal table. Under the picture, insights come first, most serious first, each saying why it matters (an import cycle names its files once under their folder and the lightest import to remove to break it): import cycles, breaks of the layering rules you set (`"architecture": { "rules": [{ "from": "src/analyze/**", "mustNot": "src/surfaces/**" }] }`), hubs that are untested or hotspots, orphan files nothing imports that aren't entry points, and the outside packages used most. **Metrics** scores the codebase on the DORA four (with a link to Delivery's charts) and the common code metrics: complex functions (cyclomatic over 10), hard-to-follow functions (cognitive over 15), the maintainability index (0–100, from Halstead volume, complexity and size), duplicated code (repeated 50-token runs, the copies listed with links), deep nesting, size, line and branch coverage, churn, instability, hotspots and import cycles; each row gives the value, a rating, what it is and how it's measured. A module shows its parts, what it imports and what imports it, its public surface and its instability; a file shows its imports and importers with lines, its classes and functions with complexity, churn, coverage and Claude's reads and edits.
- **Tests** follows the part of the code in focus: failing and flaky tests, line coverage and guardrails, then **Code analysis**: hotspots (files in the top tenth for churn that hold a function over cyclomatic complexity 10), complexity, the **test pyramid** (the unit share, a bar per layer for tests, run time and covered lines; the shape is described, never graded) and **coverage where it matters** (patch coverage, and coverage on the hotspots).

**History** (since 2.13) puts the Code tab in a range of commits: the strip under the picture, or a link with `from=`, `to=` and `at=` (a tag, a branch or a SHA; `from=` alone runs to the last commit and follows it). By default the range is since the last release, else the last release, else the recent commits. In Now the strip is one line naming that range. The **summary** in the panel gives one headline and six sections, Architecture, Design, Tests, API, Data and Infra, each with its flags at A → B. Each flag is introduced, reintroduced, worse, carried or fixed, with when it came in, its AI mark ("AI (<product>)" or "no AI mark", never a person's name) and the TDD and design evidence for it, strongest first (observed, then a guardrail, then a likely proxy). **Show me** opens the flag on the picture, **As table** shows each section as a table and **Copy as Markdown** copies the whole summary.

- **The strip** shows every commit from a little before A to the last one, with tags, deploys and failed CI. Drag or brush A and B, or move them with the keys. The **playhead** is the commit drawn, between A and B.
- **Step and play**: ← and → step a commit, ⋯ sets the step (Auto, Commit or Release), Play runs forward or back at ½× to 4×, and **▶ Play the story** pauses at each chapter. Reduced motion steps without animating, and the status line says one line per step.
- **The Map, Dependencies and Matrix through time** keep one layout over the whole range, so nothing moves as the playhead does: a changed file is outlined, a new flag carries a "+", a file removed in the range is a faded, dashed ghost, one not yet added at the playhead is dotted, and the files the last step touched are ticked. Dependencies and Matrix draw the range's modules and imports, and an import not there at the playhead is faded and dashed ("not at the playhead"). 3D shows each roof's marks at the playhead.
- **Entities.** After the source come three more roots: `api:` (each endpoint), `db:` (each table, with its columns) and `ci:` (each workflow, Dockerfile, compose file and Terraform file, holding its CI jobs, Docker stages, compose services or Terraform resources). Each kind has its own dashed keyline and a line in the Kinds legend. In History the API, Data and Infra sections count them at A → B and list each one added, changed or removed, with its commit and Show me. Helm and Kustomize files are only listed. Kubernetes objects and a diagram of the pipeline are not drawn yet, so under `ci:` the Views offer the Map, Tests and Delivery.
- **Mute** a flag of the selected file from the panel, in History or in Now: it still counts ("3 (1 muted)", in Now's import cycles and rule breaks too) but stops colouring the picture, and survives renames. Press the button again to unmute.
- **Narrow screens** get the panel as a bottom sheet below 720 px wide. Back or Esc closes it.

History is read in the background by a separate process with a lease per repository, never by the dashboard's server, and it uses only what is in your local git (no fetches). It is kept in `history.db`, beside the store. It works in the Claude desktop app's page too. A snapshot shows Now.

Ask ⌘K "who imports src/analyze" or "dependencies of X" (Dependencies), "cycles" or "hotspots in X" (the Map), or "test pyramid" (Tests). It is approximate, and says so: imports and figures are read from tokens, not a parser, so dynamic loading, reflection and dependency injection aren't seen; patch coverage is estimated from each changed file's line rate; anything not measured reads "not measured" (hatched on the Map), never 0. Press **⌘K** (Ctrl+K) to jump to any view, metric, hook, skill, agent or session, or to ask things like "why is CI slow?" or "compare Claude vs Codex". The scope bar holds the project, the AI product lens, the branch, the range and **Compare…**. **Project: <name> ▾** opens the switcher: projects next to this one and recent ones, each with its session count (a filter appears past 12), your folder dialog, or a pasted path. Switching clears the old numbers until the new project's arrive, and the title and a toast name it.

**Optional: time every hook run.** Claude Code only records hooks that print something. To time every run, in the project run `npx github:niiashikwei/wit init` (`--dry-run` to preview, `--undo` to revert). It copies a small bash timer into `.claude/hooks/`, routes simple hook commands through it, and keeps a `.wit-bak` backup of each settings file. Restart your sessions afterwards. The timer is the project's own copy, so run `wit init` again after an update: it replaces the copy and never wraps a hook twice.

## The token optimizer

| Piece | What it does | Can it slow you down? |
|---|---|---|
| Session start | ~120-token brief, up to 3 learned tips, a warning when CLAUDE.md is too long, and last session's savings | No |
| Read guard | Large full-file reads get a warning (`warn`, default) or are denied once per file (`nudge`); a second attempt is always allowed | At most one retry per file |
| Bash hint | Warns only for command families observed to produce large output | No |
| Metrics and tuner | Recorded in the background; the tuner runs at session end | No |
| `scout` (Haiku), `implementer` (Sonnet) agents | Cheap subagents keep the main context lean | No |
| `/wit:token-audit`, `token-steward` agent | Static audit plus your metrics, as ranked fixes | On demand |
| `api-cost-review` skill | Prompt caching, batching, model routing and output limits for Claude API code | On demand |

Hook overhead is about 30 ms per call.

**Self-tuning.** At the end of each session the tuner looks at the last 14 days: it moves the read guard from `warn` to `nudge` when large reads persist, loosens it when nudges are often overridden and tightens it when they aren't (400–4000 lines); it learns which shell command families are noisy; and it regenerates tips (top token sink, heavy MCP tools, low cache hits, Opus-heavy output, frequent compaction). Every change is logged with its reason in `~/.claude/wit/tuning.json` under `history`. Set `"pinned": true` there to freeze it.

**Savings** are shown at session start, in `/wit:token-audit`, in the Cost view and (optionally) in the statusline. Only heeded interventions count: a nudged read followed by a ranged read (full size minus what was read), and a heeded bash hint (the next run of that command that limits its output: learned average minus actual output). These are conservative estimates at ~4 bytes per token.

Optional statusline (model, context %, cache hit %, tokens saved, cost): in `~/.claude/settings.json`, with a clone of this repo. It starts through Wit's Node launcher, as the plugin does, so a project's old Node never runs it:

```json
"statusLine": { "type": "command", "command": "sh /path/to/wit/plugins/wit/bin/wit-node /path/to/wit/plugins/wit/dist/surfaces/statusline.js" }
```

## CI and delivery analysis

Wit reads git, your test reports and Claude Code's transcripts locally with no setup. For CI and deploy data from GitHub, opt in per project in `.claude/wit.json`:

```json
{ "gh": true }
```

Wit then reads CI runs, deployments and `incident` issues through your own `gh` CLI, at most every ten minutes. You get, on Code › Delivery and from `wit_ci` / `wit_dora`:
- the four **DORA** metrics (deploy frequency, lead time, change failure rate, time to restore) with their bands;
- each CI run's **critical path**, the stages that cost the most waiting time, a heat map and trends;
- CI pass rate per workflow and recent deploys with what failed and how fast it was fixed.

What counts as a deploy is set with `deploy` (see [Configuration](#configuration)).

## Improvements, guardrails and experiments

- **Improvements** ranks what to change next, scored as minutes saved a week × confidence ÷ (effort × (1 + risk)), each with its evidence and fix, including CI bottlenecks.
- **Guardrails** check that a change doesn't weaken tests. `wit guard` reads the staged diff and exits 1, listing file and line, when a test was skipped or disabled (`it.skip`, `xit`, `@Disabled`, `{ skip: true }`, …) or an assertion was removed. Add `npx github:niiashikwei/wit guard` to `.git/hooks/pre-commit` to run it on every commit.
- **Experiments** measure a change: list them in `.claude/wit.json` (`"experiments": [{ "name": "cache deps", "at": "2026-11-20", "workflow": "ci" }]`) and Wit compares CI run time (or tokens per session, with `"metric": "tokens"`) before and after, with a verdict.

## Prompt Coach

The dashboard's **Coach** view answers "how well am I prompting, and what's my next step up?" from your own prompts in this project, past ones included (they are read from the transcripts).

- **A score that trends.** Each prompt is scored 0–100 by rules, for what it was for: a fix or feature is asked for context, a success check, scope and examples; a question only for being specific and the right length. The headline is a 14-day average (85+ Sharp, 70–84 Solid, 60–69 Developing), shown as "Calibrating" until 10 prompts are scored. A correction as your next message, or a run of failing tool calls, counts against a prompt.
- **What went well and what to add.** Open any prompt for one strength, one gap and your prompt with only the missing part added, highlighted. "Show a better version" asks Claude (Haiku, through your own `claude` login) for a real rewrite: it shows the token cost first, runs only when you click, and is cached for a day. "This tip is wrong" makes that kind of tip count less.
- **One step at a time.** Six skills with a mastery level each (Learning → Practising → Proficient → Mastered), exactly one focus tip a week with a before/after from your own history, a weekly recap, and a quiet note for a new personal best or a level-up. No streaks, points or leaderboards.
- **Start fresh.** "Start fresh" on the Coach view (behind a confirm dialog) or `wit prompts reset` deletes this project's prompt scores and the stored text of every prompt so far (`--keep-past` keeps the text). Deleted prompts don't come back when Wit rebuilds its store, unless the store was too damaged to read its reset point, or you deleted its `.db` file: prompts still in Claude Code's transcripts are then stored again, and you start fresh once more. If Wit once set a damaged store aside, that file may still hold prompts: the answer names it, and deleting it clears them.

`wit prompts` prints the Coach's sentence and this week's focus; `wit_prompts` serves the same over MCP.

## Model fit

Was each prompt handled by the right model? Too strong a model for a simple task wastes money; too weak a one for a hard task leads to retries and corrections. Wit judges every prompt from what actually happened, not from its wording alone.

- **How demanding was it?** Light, Moderate, Heavy or Deep, from the files edited, tool calls, folders, failed calls, test runs, agents started and output written, plus hard-problem words (architecture, race, migration, security). Light suits Haiku, Moderate Sonnet, Heavy Sonnet or Opus, Deep Opus.
- **A verdict with a reason.** Each prompt is Right-sized, Overpowered ("Light task (1 file, 3 tool calls) on Opus 5.5: Haiku or Sonnet would do it; you'd have saved ~$0.40") or Underpowered, which needs evidence: a correction next, three or more failed tool calls, or the same ask redone on a stronger model. High effort or fast mode on a light task is noted. Wit never suggests a cheaper model for a kind of task where your own cheaper runs were corrected.
- **Agents too.** Each agent run is judged on its own work ("this search could have run on Haiku via `scout`"), and Practices › Tools shows whether each agent type's model fits what it actually does.
- **Where it shows.** The Coach has a Model fit score (14 days, weighted by cost), a model row on every prompt card, a model dot in the timeline and a routing playbook ("your questions → Haiku · fixes in 1–2 files → Sonnet · cross-file changes → Opus", with how often you matched it); model fit can be the week's one focus. The Cost view shows Avoidable spend, right-sized cost per model and a verdict per task. Improvements suggests routing changes with their weekly saving, and the Overview's weekly sentence names it.
- **A live hint, if you want one.** With `WIT_MODEL_HINT=on`, a short question sent to Opus gets a one-line hint ("a light question on Opus; /model haiku would do it"). Off by default, and within the hooks' 60 ms budget.

`wit_model_fit` answers "was I the right model for that?" over MCP, for the project or one prompt.

The judgement counts edits made through the shell (`sed -i`, `>`, `tee`, `mv`, `cp`, `rm`, `git apply`) and, where a script did the work, the files git saw change. Savings are a range: the high end is a new session on the cheaper model, the low end a switch mid-session, which re-sends the context once uncached. "This verdict is wrong" on a prompt card moves the line between demands for you.

## Actions: do this next

Every finding comes with what to do about it.

- **What, why and what it's worth.** Each Action says what to do, the evidence behind it, the principle in one line (with its glossary entry), its impact ($ a week as a range, or prompt-score points) and how sure Wit is.
- **Three ways to act.** *Apply*: Wit shows the exact diff to a Claude config file (an agent's `model:` or description, the project's `.claude/settings.json`, or `CLAUDE.md`) and makes it when you click. *Copy*: a snippet or a prompt template filled from your own project (`npm run verify`, `@src/file.ts`, the failing test). *Practise*: a tip for the Coach's weekly focus.
- **Where.** The Overview's "Do this next" shows the top 1–3, ranked by impact × confidence ÷ effort. Every "Why?" ends with its matching Action. Improvements lists them all, each Suggested, Applied, Measuring, Worked or Didn't help, with before and after (Measured, with the value since, when there's nothing from before to compare). SessionStart names the top one in a line.
- **Safe to try.** Apply writes only Claude config files, backs up the exact bytes under `~/.claude/wit/backups/` first, refuses if the file changed since you saw the diff, and `wit undo <id>` (or Undo on the page) puts them back. It is never offered over MCP and never automatic. Dismiss one with a reason and its kind ranks lower.

`wit actions` lists them, `wit apply <id>` shows the diff and applies it, `wit undo <id>` restores the file.

## Practices: switch any hook, skill or agent

Below the working-practice switches, the Practices view lists every hook, skill and agent that affects the project, each with a switch and its state as a word (on or off), the file it comes from and what off does. Three groups, each split into Hooks, Skills and Agents with counts:

- **Wit**: the hooks, skills and agents Wit's own plugin brings. Switchable, for this project only.
- **This project**: the project's `.claude/` settings hooks, skills, commands and agents, and plugins enabled for the project. Switchable.
- **Home directory (read-only)**: your `~/.claude` settings hooks, skills and agents, and plugins installed for you. They show on or off, but their switches are disabled: Wit never writes your home folder for these. Change them in `~/.claude` yourself. The one exception is switching the [model router](#model-router) on, which adds its hook to `~/.claude/settings.json` after a backup (and, once it is installed, `wit router` or starting the dashboard after an update, which may rewrite that one entry, after a backup too).

On or off is read the way Claude Code reads it: a skill is off when a `permissions.deny` rule `Skill(name)` matches it, an agent when `Agent(name)` (or the older `Task(name)`) does, in the project's `settings.json`, its `settings.local.json` or your user `settings.json` (a deny anywhere wins); a plugin's items go with the plugin's `enabledPlugins` switch. Switching writes only the project's files:

| Item | Off | On |
|---|---|---|
| A skill or agent | adds `Skill(name)` or `Agent(name)` to `.claude/settings.json` | takes that exact rule out again |
| A project hook | moves its exact entry into `.claude/wit-disabled-hooks.json` | puts it back where it was |
| One of Wit's hooks | adds its name to `.claude/wit.json`'s `disabled_hooks` (the hook skips; no plugin file is edited) | takes the name out |

Every switch is backed up first (exact bytes), refuses if the file changed since you saw it, and is undone by switching it back or `wit undo item:<id>`. Switching off a Wit hook that records sessions, tool calls or prompts warns that Wit stops collecting it for the project. An item turned off by a broader rule, a home-folder rule or its plugin shows why and can't be switched on here. Changes take effect in your next session. The switches are only on the dashboard and the CLI (`wit items list`, `wit items on|off <id>`), never over MCP. Every design (Classic, Samsara, Matrix) shows the same switches.

Not yet confirmed: that a deny rule with a plugin's `plugin:name` form (for example `Skill(wit:coach)`) turns off that plugin's skill or agent. Claude Code's docs show the rule with a plain name; if the prefixed form doesn't match, the switch is written but the item stays available.

### Practices

Above the item switches, the Practices view lists a fixed set of working practices. Each is off until you switch it on. While one is on, its short rule is added to your sessions, and Wit compares sessions with and without it.

| Practice | What it asks for |
|---|---|
| Model router | Send each prompt to the cheapest model that can do it (see [Model router](#model-router)) |
| TDD | Write a failing test first, then the code |
| 100% coverage, every requirement and path | Cover every requirement and every line and branch you change |
| Healthy testing pyramid | Mostly unit tests, fewer integration tests, the fewest end-to-end tests |
| SOLID design | Apply the SOLID principles |
| Requirements fully met | Every requirement captured, implemented and tested before a task is done |
| Research first | Read the code and search before planning or editing |
| Plan first, then clarify | Write a plan and clarify it with you before any edit |
| Playable mockup before UI work | Build a clickable mockup and get your approval before UI work |
| Parallelise non-conflicting work | Run independent tasks side by side in separate subagents |

The **All practices** switch turns every practice on or off at once, and so does `wit practices on all` or `wit practices off all`. The switches are kept in `practices/state.json` in Wit's data home. A missing or broken file means all off. The testing, design and requirements practices each have a read-only reviewer agent (`practice-tests`, `practice-design`, `practice-requirements`). The rule asks Claude to run the reviewer on the finished diff, when the work is done.

## Model router

The router sends each prompt to the cheapest model that can do it. It is off until you switch it on, and does nothing while off.

- **How it picks.** Free rules go first: overrides, system messages and short follow-ups. Only the rest goes to Haiku, through `ANTHROPIC_API_KEY` or your own `claude -p`. Haiku's pick is used only when it is confident, is not `main` and is not the model the session already runs on. If Haiku can't be reached, the rules decide.
- **Overrides.** Start a prompt with `!opus`, `!sonnet`, `!haiku` or `!main` to choose the model yourself.
- **Switching it on.** It copies its script and rules into `router/` in Wit's data home, backs up `~/.claude/settings.json` and adds its hook there. It refuses, changing nothing, if that file is not valid JSON. Switching it off only removes the flag: the hook stays and does nothing.
- **Updates.** When Wit starts, an installed router's script and rules are brought up to the ones it ships. Its hook in `settings.json` is rewritten only by `wit router` or the dashboard's start, after a backup. A router you never installed is never added.
- **Removing it.** The hook does nothing once Wit's data home is gone, so it is safe to leave. To take it out, delete the `UserPromptSubmit` entry that names `router/route-prompt.py`.
- **Learning.** `wit router tune` (or the dashboard) turns your overrides and poorly scored reroutes into examples for Haiku and moves the confidence threshold.
- **What it shows.** The Router card in Practices shows what the router would have saved against what it really saved, by day or week, with a score for each real reroute and a table of every prompt. `wit router` prints the same totals. The router has no with/without comparison: it routes every prompt while on.
- **Privacy.** Its log keeps the first 80 characters of each prompt, and Haiku's short reason or the error it met, secrets masked, in Wit's data home only. With `WIT_METRICS=off` it still routes and logs nothing.

## What Wit has cost, live in every view

The header of every view, in every design, shows **Wit cost** in dollars for this project over the rolling last hour, day and 30 days and since the project began, for example `Wit cost 1h ≈$0.02 · 1d ≈$0.41 · 30d ≈$3.10+ · since start (9 Sep) ≈$21.23+`. ≈ means part of it is estimated; + means spend from before Wit tagged it by project is kept apart and might be this project's ("or more"). Click it (or Enter) for the popover: it leads with what Wit has cost since the project's first session, then one By part table with tokens and dollars for each window, where each window counts from, the untagged spend apart and a link to the glossary entry. On a phone the header keeps the day and since start, and the popover is a sheet showing one window at a time. Since start is kept by closed day in the store, so it outlives the transcripts Claude Code deletes; when the project began before the oldest transcript kept, it says "since <date>, the oldest transcript kept".

| Part | What it counts | Measured or estimated |
|---|---|---|
| Injected (hooks) | Each hook answer the model reads (SessionStart's etiquette, a practice's rules, the read guard's warning or reason), recorded when the hook runs: size and event only, never the text | Estimated, about 4 characters a token; its dollars are an estimate too (≈): the tokens at the input price of the model you used most in the last 30 days, named in the popover (a hook isn't told the model), and unpriced when there is no usage to pick a model from |
| Read (tool results) | Wit's MCP tool results read in this project's sessions | Counted from Claude Code's usage: a result alone in its turn is the turn's input growth, priced as a cache write and then a cache read on each later turn until the context is compacted; results that share a turn split it by characters (≈) |
| Judged (Coach, SOLID) | What Wit's judges sent and got back | Estimated from the text sent plus the reply's allowance |
| Benchmarks | Benchmark runs | Measured when the agent reports its usage; otherwise estimated from the run's cost |
| Scans | Registry requests | 0 tokens: they are not model calls |

A figure with any estimate in it, tokens or dollars, has ≈ and is never shown as measured; what cannot be priced says **unpriced**, never $0, and totals include the estimated injection dollars, marked ≈. Spend lines written before 2.5.0 had no tokens: they are estimated from their dollars at the part's model input price (an upper bound). The figure follows the live stream: a new line in `~/.claude/wit/spend.jsonl` (a hook injection, a judge) updates every open page without a reload, and the page also reads it every 10 seconds while visible. If the connection drops or the last read failed or is over 30 seconds old, the chip greys and says **not live**; a `wit export` snapshot shows it as of the snapshot's time. `WIT_METRICS=off` stops the hooks recording injections. The same numbers are `wit_overhead` over MCP and the API.

## Every AI product, Discover and Compare

**Every product, one store.** Wit reads each AI coding product through its own adapter: Claude Code's transcripts, Codex's rollouts, Gemini CLI's chats, Aider's chat history, Copilot's VS Code chats and Cursor's conversations (opened read-only). Every row is tagged with its product, so cost, tokens and tasks can be read for all of them or one at a time with the product lens. Prices cover Anthropic, OpenAI and Google. A price from a model family shows ≈, and usage with no price shows as unpriced, never $0.

**Targets.** `.claude/wit/goals.yml` says what good means for this project (`wit targets init` writes the defaults). The Overview leads with "3 of 5 targets met".

**Compare.** Two products on your own sessions, the sessions before and after a change, or sessions with and without a tool. It compares per prompt and per commit, never per session: each metric (cost and tokens per prompt, cache use, tool errors, code files per commit, commits with tests, reverted commits) gets its 90% interval, and the result lists what else might explain it. It says "too early" when there is too little data. Open it from the scope bar, a metric's Why?, What changed or ⌘K, or run `/wit:compare`.

**Discover** (shown on Improvements › Next and its Catalogue). Wit finds what the project could use more of, from its own data (a language server, a review step, the services it depends on, leaner standing context and more), and ranks recommendations: remove an unused skill, keep one that pays, reconsider, switch to something better, or try something new. Each comes with an evidence grade (A measured here to D claims only), a trust score, the switching cost and its undo, and a value a month. **Start a 14-day trial** and Wit compares your sessions before and since, then says keep, revert or inconclusive. **Scan** is opt-in and asks four public registries (details under Privacy).

**Benchmarks.** `.claude/wit/bench.json` lists tasks and arms (Claude Code, Codex, Gemini CLI or Aider, with a model, files, `permissions` and `env`). `wit bench run --yes` runs them in fresh clones outside the project and compares each arm with the baseline. Every run is checked against **Wit's own budget** first (`wit budget 10 month`). The Cost view shows what Wit itself spends.

**Snapshot.** `wit export` (or `/wit:export`) writes one offline HTML page of the dashboard for 7, 30 and 90 days, with bench rounds and Compare for the top products and tools, to `~/.claude/wit/exports/` (or `--out file`). It holds History for one range too: the default range, or `--from <ref> --to <ref>` (a SHA, tag or release name such as `v2.11`), read first for up to 2 minutes, with its steps and the modules and files in it; a range History was still reading says so. The snapshot's page doesn't step through History offline yet: that comes in 2.17. `wit export --md` writes that range's History summary as Markdown instead. Your home folder shows as `~`, prompt text only with `--with-prompts`, and commit authors only with `--with-authors`.

**Ask.** `wit ask [--range 30d]` prints the overview, the Coach and Discover as one compact JSON answer, for when the MCP server isn't loaded.

## Privacy

Everything stays on your machine. Nothing is sent anywhere unless you set `"gh": true`, and then only through your own `gh` CLI, or you click the Coach's "Show a better version", which sends that one prompt through your own `claude` CLI, or you ask for a **Scan**, or you switch on the model router. The router sends each prompt to Haiku to classify it (through `ANTHROPIC_API_KEY` or your own `claude -p`) and keeps the first 80 characters of each prompt, secrets masked, in its own log in Wit's data home. Scan sends HTTPS GET requests to registry.modelcontextprotocol.io, registry.npmjs.org, api.npmjs.org and api.github.com, with Wit's own topic words only (never your project's name, paths, code or prompts). It makes at most 30 GitHub requests and keeps the answers 7 days. Benchmark runs and the judges use your own CLIs and count toward Wit's budget.

| | Recorded | Never recorded |
|---|---|---|
| Token optimizer metrics (`~/.claude/wit/`) | counts, byte sizes, token totals, tool names, file extensions, command families from a fixed allowlist; paths, sessions and projects only as hashes salted per machine | prompts, file contents, paths, full commands, tool output |
| Dashboard store (`~/.claude/wit/db/`) | what happened in your sessions: short excerpts of commands and hook output with secrets masked, your prompts in full (up to 8 KB, secrets masked) for the Coach, agent verdicts | agents' message bodies; prompts never appear in metrics, logs or hook output (the opt-in router's own log is the one exception: 80 characters, secrets masked) |

The web server listens on 127.0.0.1 only, refuses requests not addressed to localhost, and tells the browser never to show its pages in another page's frame. `WIT_METRICS=off` records nothing but the spend you start yourself (the judges, benchmark runs, Scan): when, which of them, the amounts and the project's folder, never text, so your budget still holds. A project whose hooks an older Wit timed runs its own copy of the timer, which still writes its timings until you run `wit init` again there. Delete a project's `.db` file, and any `.db.broken` files beside it (a damaged store Wit set aside), to forget it, or `rm -rf ~/.claude/wit` to forget everything (if the model router was set up by Wit 2.16.0 or older, start the dashboard or run `wit router` once first: its older hook blocks prompts when its script is gone).

## Reference

### Slash commands, skills and agents

| Name | Kind | What it does |
|---|---|---|
| `/wit:dashboard` | command | Open the dashboard for this project |
| `/wit:process-report [1h\|today\|7d\|30d\|90d\|all]` | command | Text summary of hooks, skills, agents and tokens, with top improvements |
| `/wit:token-audit` | command and skill | Audit setup and metrics for token waste; propose fixes |
| `/wit:update [auto [off]]` | command | Install a newer Wit, or turn automatic updates on or off |
| `/wit:coach [prompt]` | command | Free prompt coaching in this session: a strength, a gap and a better version |
| `/wit:discover [scan]` | command | Discover's recommendations and open trials (Scan only after you say yes) |
| `/wit:compare [a b \| --at date]` | command | Compare two products, or before and after a change, with intervals and confounders |
| `/wit:bench [plan\|init\|run]` | command | The benchmark plan and likely cost, and past rounds; you start a run yourself |
| `/wit:export [--out file] [--with-prompts]` | command | Write an offline snapshot of the dashboard |
| `process-review` | skill | Answers "how is my Claude Code setup working?" from Wit's MCP tools |
| `api-cost-review` | skill | Cost review of code that calls the Claude API |
| `scout`, `implementer`, `token-steward` | agents | Cheap exploration, routine implementation, audit-to-fixes |
| `practice-tests`, `practice-design`, `practice-requirements` | agents | Read-only reviewers of a finished diff for the testing, design and requirements practices |

### CLI

`wit` is `npx github:niiashikwei/wit`, or `node plugins/wit/dist/surfaces/cli.js` in a clone. `--project <dir>` picks the project; by default it is the git repository you're in (its main checkout, so worktrees count as one), else the current folder.

| Command | What it does |
|---|---|
| `wit` / `wit serve [--port 4673] [--open]` | Serve the dashboard |
| `wit report [--range 1h\|today\|7d\|30d\|90d\|all]` | Text summary and top improvements |
| `wit quality [--range 7d]` | The Code analysis section as text: hotspots, complexity, patch coverage, test pyramid |
| `wit snapshot` | Record what the project has set up, when it changed (the SessionStart hook runs it in the background) |
| `wit mcp` | The MCP server (stdio) |
| `wit init [--dry-run \| --undo]` | Time every hook run |
| `wit init --pre-push [--dry-run \| --undo]` | Opt-in git pre-push hook that runs `npm run verify` |
| `wit ingest` | Read new transcripts now |
| `wit projects` | Every project Claude Code has history for |
| `wit audit [dir]` | Static token audit of a project |
| `wit tokens` | Token optimizer metrics and savings |
| `wit guard` | Exit 1 if the staged diff skips tests or removes assertions |
| `wit prompts` | The Prompt Coach's score, model fit and this week's focus |
| `wit prompts reset [--keep-past]` | Delete this project's prompt scores (and prompt text) and start fresh |
| `wit actions` | What to do next: every Action with its impact, status and id |
| `wit apply <id>` | Show an Action's diff and make the change (backed up first) |
| `wit undo <id> [--force]` | Restore the file exactly as it was before `wit apply` |
| `wit router [status \| on \| off \| tune]` | The opt-in model router |
| `wit practices [status \| on <id> \| off <id> \| on all \| off all \| score]` | The working practices, switched and measured: sessions and tasks with and without each (1 session in 5 runs without it on purpose), a verdict once there are 8 sessions and 10 tasks a side, and a weaker before/after since you switched it on |
| `wit items [list \| on <id> \| off <id>]` | Every hook, skill and agent for this project in three groups (this project, Wit, your home folder) with its state, id and file; switch one of Wit's or the project's on or off (backed up; `wit undo item:<id>` undoes it) |
| `wit targets [init]` | Your targets and how many are met; `init` writes `.claude/wit/goals.yml` |
| `wit budget [<dollars> [day\|week\|month\|year] \| off]` | What Wit itself spent, and its budget |
| `wit compare [<a> <b> \| --tool <id> \| --at <date>] [--days n]` | Compare two products, a tool with and without, or before and after a moment |
| `wit ask [--range 7d]` | The overview, Coach and Discover as one compact JSON answer |
| `wit export [--out file] [--with-prompts] [--with-authors] [--from <ref> --to <ref>]` | An offline HTML snapshot of the dashboard, with History for the range |
| `wit export --md [--from <ref> --to <ref>] [--out file] [--with-prompts] [--with-authors]` | History's summary of the range as Markdown |
| `wit discover [--days n]` | Needs, recommendations and trials (this machine and the cache only) |
| `wit scan [--days n]` | Ask the four public registries (the only network call Wit makes) |
| `wit trial start <listing-id> \| end <id> keep\|revert` | Start or end a trial |
| `wit --version`, `wit help` | The version; the list of commands |
| `wit bench [init \| plan \| run --yes [--round n]]` | The benchmark suite, its plan and cost, and rounds |

### MCP tools

The plugin's `wit` MCP server is read-only, except the Coach's judge and feedback (it never offers resetting your history, scanning, trials, benchmark runs or budget changes: those are the dashboard's same-origin POSTs or the CLI). Without the plugin: `claude mcp add wit -- npx -y github:niiashikwei/wit mcp`. The dashboard page also runs as an artifact in the Claude desktop app, reading these tools.

| Tool | Answers |
|---|---|
| `wit_status` | What's running now and what waits on you |
| `wit_health` | One scorecard across plan, code, review, test, build, deploy, operate and AI efficiency |
| `wit_dora` | The four DORA metrics, trend and recent deploys, and the delivery pipeline (`delivery`: build duration and success on the main branch, commits to main a week) |
| `wit_ci` | CI critical path, bottlenecks, heat map |
| `wit_tests` | The testing pyramid by layer or feature, with results and coverage |
| `wit_codebase` | The code's structure at a level (system, module, file, function, a method as `path#Owner.name`): modules, import edges, cycles, layering rule breaks and ranked insights, and the Map's flags (over MCP a summary: counts by family and the 50 most flagged files) |
| `wit_evolution` | History over a range (by default since the last release): the headline, the six sections with their flags at A and B, the top 10 flags by rank (introduced, reintroduced, worse, carried, fixed) with `offset` for more, the top 5 entities changed (narrowed by `focus` `api:`, `db:`, `ci:` or a key under them), one flag's earlier history (`flag`), and `ready` with a reason while History is still being read. `wit_evolution_page` and `wit_evolution_frames` serve the dashboard (in the desktop app too) |
| `wit_quality` | AI share, rework, cost per commit and line, coverage of changed code, hotspots |
| `wit_tasks` | Tokens and cost per task, category, model and day |
| `wit_tokens` | Work vs orchestration vs replies, by session and agent type |
| `wit_resources` | CPU, memory and disk of Claude Code, its tools and Wit |
| `wit_improvements` | Scored backlog, guardrails, experiments and savings |
| `wit_prompts` | The Prompt Coach: score, skills, focus tip, prompt timeline with coaching |
| `wit_model_fit` | Model fit: score, avoidable spend, verdicts, routing playbook, agent models; one prompt's verdict |
| `wit_prompt_judge` | Claude's score and rewrite of one prompt (spends tokens; only when asked; cached a day) |
| `wit_prompt_feedback` | Mark a coaching tip as wrong |
| `wit_model_feedback` | Mark a prompt's model-fit verdict as wrong (moves the demand cut-offs) |
| `wit_actions` | Actions: what to do next, why, impact, how (apply, copy, practise) and status. Applying is only from the page or the CLI |
| `wit_definitions` | What every metric means (same as the Glossary) |
| `wit_briefing` | Start here: what matters most right now and what it's worth, one ranking across every tab, each item with the tool to open next |
| `wit_overview` | Headline hook, skill and agent numbers and the next improvement |
| `wit_live` | Sessions active in the last 10 minutes and the newest runs |
| `wit_items`, `wit_item` | Every hook, rule, skill, agent or tool as a table; one in detail |
| `wit_timeline` | One session's hooks, skills and agents in order |
| `wit_coverage` | Which defined hooks, skills and agents run, are missed or idle |
| `wit_inventory` | What the project has set up and where |
| `wit_projects` | Every project with Claude Code history |
| `wit_router`, `wit_practices` | The model router's would-have-saved numbers; the working practices with and without |
| `wit_products` | Each AI product's sessions, prompts, tokens and honest cost, where it is set up, the most used tools across products, and what Wit could not read (a failed read, skipped log lines, unread documents) |
| `wit_what_changed` | The toolset's changes, newest first |
| `wit_compare` | Two products, or before and after a moment: each metric with its interval, the verdict and confounders |
| `wit_targets` | Your targets, each with its value, how much is reached and whether it is met |
| `wit_budget` | What Wit itself spent, by part, and its budget |
| `wit_overhead` | What Wit has cost this project over the last hour, day, 30 days and since start, by part, ≈ where estimated, untagged spend apart |
| `wit_project_choices` | Where the project switcher can go |
| `wit_discover` | Needs, recommendations and trials (this machine and the cache only) |
| `wit_bench` | The benchmark suite, the likely cost of a round against Wit's budget, and past rounds' results. It never starts a run |

### HTTP API

The dashboard's server answers every read tool at `GET /api/<tool>` (for example `/api/wit_overview`) and pushes live updates over `/api/stream`. The write tools need a `POST` with the header `x-wit: 1`, from the page's own origin, whichever way the address is spelled (`/api/wit_budget_set` or `/api/budget_set`); anything else is refused before the tool runs. They are never offered over MCP: `wit_targets_init`, `wit_budget_set`, `wit_rate_set` (your rate in dollars an hour, machine-wide or for this project; kept in Wit's data home, never in the repo), `wit_pick_folder`, `wit_scan`, `wit_trial_start`, `wit_trial_end`, `wit_bench_run`, `wit_router_toggle`, `wit_router_tune`, `wit_item_toggle`, `wit_practice_toggle`, `wit_practices_all`, `wit_practice_score`, `wit_action_apply`, `wit_action_undo`, `wit_action_dismiss`, `wit_prompts_reset`, `wit_mute`, `wit_unmute`, `wit_replay_run` and `wit_replay_cancel`.

### Configuration

**`.claude/wit.json`** (per project, every key optional):

| Key | Default | Meaning |
|---|---|---|
| `deploy` | `auto` | What counts as a deploy: `auto` (release tags if there are two or more, else `main`), `main`, `tag:<glob>`, `gh-deployments`, `gh-workflow:<name>` |
| `mainBranch` | first of main, master, trunk | The main branch |
| `gh` | `false` | Read CI, deployments and incidents through `gh` |
| `incidentLabel` | `incident` | The GitHub label that marks an incident |
| `failureWindowHours` | `72` | A deploy fails if a revert, hotfix or incident follows within this window |
| `layers` | built-in conventions | Globs that put test files in a layer, e.g. `{ "e2e": ["e2e/**"] }` |
| `features` | none | Feature name → globs over test and source files |
| `coverageReports`, `testReports` | usual output paths | Extra coverage reports (optionally `{ "path", "layer" }`) and JUnit XML globs |
| `sampleSeconds` | `5` | Seconds between resource samples |
| `ciStages` | built-in naming rules | CI job name → pipeline stage |
| `experiments` | none | `{ name, at, workflow?, metric? }` changes to measure |
| `architecture.depth` | the shallowest giving 4–15 modules | The folder depth the Code view groups modules at (1–20) |
| `architecture.rules` | none | Layering rules, `[{ "from": "<glob>", "mustNot": "<glob>" }]`: each import from a `from` file into a `mustNot` file is a rule break in the Code view |
| `disabled_hooks` | none | Wit hook names (e.g. `pre_read`) that skip in this project; the Practices switches write it |

**`~/.claude/wit/tuning.json`** (written by the tuner; safe to edit): `read_guard.mode` (`off`/`warn`/`nudge`), `read_guard.max_lines`, `bash.noisy_bytes`, `claude_md_max_lines`, `pinned`, `update.check`, `update.auto` and the `history` of changes.

**`~/.claude/wit/prices.json`** (optional; you write it) adds or overrides model prices, in dollars per million tokens: `{ "<model>": { "input": 3, "output": 15, "cacheRead": 0.3, "cacheWrite": 3.75, "cacheWrite1h": 6 } }`. `input` and `output` are required; a cache price left out follows Anthropic's multiples. Anything else is ignored, and a missing or broken file adds nothing.

**Environment variables:**

| Variable | Effect |
|---|---|
| `WIT_GUARD=off\|warn\|nudge` | Override the read guard mode |
| `WIT_METRICS=off` | Record nothing: no metrics, hook spend, practice arms or hook timings. Still logged, as amounts and never text, so the budget holds: spend you start yourself (the judges, benchmark runs, Scan). In a project timed by 2.16.0 or older, run `wit init` again: its copy of the timer still writes |
| `WIT_MODEL_HINT=on` | A one-line hint when a light question goes to Opus or Fable |
| `WIT_UPDATE_CHECK=off` | No daily update check |
| `WIT_AUTO_UPDATE=on\|off` | Update automatically when a new version is out |
| `WIT_NODE` | The Node that runs Wit's hooks, MCP server and commands (by default Wit picks the first Node 23.6+ that runs) |
| `WIT_NODE_DIRS` | The fixed folders, colon-separated, that are searched for Node last (default `/opt/homebrew/bin:/usr/local/bin:/usr/bin`) |
| `WIT_HOME` | Wit's data home (default `~/.claude/wit`; a leading `~` is the home folder) |
| `WIT_DB` | Use this one store file |
| `WIT_LOG_DIR` | The hook log folder |
| `WIT_PROJECT` | The project to watch |
| `WIT_PORT` | The dashboard's port |
| `WIT_CLAUDE_BIN` | The `claude` binary used for update checks |

### Data location and upgrading

All of Wit's data lives in `~/.claude/wit/`: `tuning.json` and metrics for the token optimizer, `db/<project>.db` (one SQLite file per project; a damaged one is kept beside it as `<project>.db.broken` and a new one is made) for the dashboard, and `logs/<project>/` for hook logs (`runs.jsonl`, `events.jsonl`; format in [docs/wit-data.md](docs/wit-data.md)). Also there: `spend.jsonl` (what Wit itself spent), `backups/` (the exact bytes before every change), `exports/` (offline snapshots), `practices/` (`state.json`, the switches, and the with/without record), `router/` (the model router's script, rules and log), `prices.json` (your own prices), `scan.json` (the Scan cache) and `trials.json` (Discover's trials).

Upgrading from a release before 1.0.0: data from the old app-data folder and the old per-repository log folders is copied into `~/.claude/wit/` once, the first time it's needed; the old folders are left for you to delete. Environment variables from earlier releases still work for this release; switch to the `WIT_*` names. See [CHANGELOG.md](CHANGELOG.md).

## Testing and contributing

There is no hosted CI; every check runs on your machine.

```bash
npm install
npm run verify          # must pass before you push
npm run hooks:install   # opt-in pre-push hook that runs `npm run verify`
npm run trace           # requirement ↔ test matrix
```

`npm run verify` typechecks; runs the tests with a 100% line, branch and function coverage gate; re-runs the performance budgets (every hook p95 under 60 ms; `WIT_PERF_BUDGET_MS` relaxes it); checks every requirement in [REQUIREMENTS.md](REQUIREMENTS.md) has a tagged unit test, and every one you can see in the dashboard or the HTTP API a tagged Playwright test (the others are listed with their reason in `plugins/wit/test/e2e/not-e2e.json`); rebuilds and checks that the committed `plugins/wit/dist/`, `web/dashboard.html` and `docs/glossary.md` match their sources; and runs the Playwright browser tests in the Chrome you have installed (no browser download; skipped when no Chrome is found; set `CHROME_PATH`, and `WIT_UI_WORKERS` for parallel workers): every view in every design against a frozen clock, an accessibility-tree snapshot of each (`npx playwright test --update-snapshots` re-pins them; review the diff), axe in light and dark, and each requirement's flow. After changing `src/` or `web/src/`, run `npm run build`.

### A simulated project

To see every view filled in, or to check Wit against data whose right answers are known, build a fake project:

```bash
npm run sim -- small          # 30 days: builds in a few seconds and prints a dashboard link
npm run sim -- large          # a year: ~3,000 sessions and ~5,000 commits, about 5 minutes to build
npm run bench:sim -- large    # speed and responsiveness on it, against PERF-7's budgets
```

It is deterministic (the same seed gives the same project) and lives in a temp folder, with its own git history (merges, a revert and its hotfix, weekly release tags), TypeScript, Python and Java code, test and coverage reports, a stand-in `gh` for CI runs, Claude Code, Codex CLI and Gemini CLI sessions, hook runs, the router's log and a budget. The generator records what it wrote, so `npm test` checks that Wit's delivery, CI and product numbers equal the right values over 7, 30 and 90 days, and that every metric a tool names has a value. `bench:sim` times each answer cold and warm, the first open and a restart, each view's first content and click to content, the common interactions and the page's memory, and for the Map (PERF-8) its redraw by file count (which sets the SVG limit), the Code tab's click in frames, the layout of 10,000 files, a frame per renderer and `wit_codebase`'s size over MCP; it writes `build/bench-sim.json`.

Every test carries a `// @req ID` line naming the requirements it verifies. Metric definitions live in `plugins/wit/src/core/definitions.ts`; `docs/glossary.md` is generated from it.

More: [docs/wit-data.md](docs/wit-data.md) (data sources and formats), [docs/wit-analysis.md](docs/wit-analysis.md) (how Wit works and what was fixed), [docs/wit-competitors.md](docs/wit-competitors.md) (where Wit fits).

Issues and PRs welcome. Keep the privacy contract intact (new metrics record numbers, tool names and salted hashes only) and keep Wit local and read-only.

## License

[MIT](LICENSE)
