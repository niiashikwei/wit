# Wit glossary

<!-- Generated from plugins/wit/src/core/definitions.ts by `npm run build`; do not edit by hand. -->

Every number Wit shows, by dashboard view. 170 metrics. Ask for one with the `wit_definitions` tool.

## Overview

### Health score (`health.score`)

One number for how well every delivery stage is doing. Each delivery stage (plan, code, review, test, build, deploy, operate, AI efficiency) is graded good, needs a look or bad by its worst metric. The score averages the graded stages.

- **Formula:** 100 × (good stages + 0.5 × needs-a-look stages) ÷ graded stages
- **Source:** every other metric on the scorecard
- **Unit:** score · **Better:** higher
- **Bands:** good ≥ 80, needs a look ≥ 50, else bad
- **Group:** Health
- **Related:** `dora.deployFrequency`, `coverage.lines`, `tokens.cacheHitRate`

### Improvement score (`improvements.score`)

How worthwhile a suggested fix is, for the effort. Ranks the improvement backlog. Time it saves each week, weighted by how sure Wit is, divided by the effort and how risky the change is.

- **Formula:** minutes saved a week × confidence ÷ (effort hours × (1 + change risk))
- **Source:** Wit's improvement rules over the last 7 days
- **Unit:** score · **Better:** higher
- **Bands:** –
- **Group:** Health
- **Related:** `improvements.minutesPerWeek`, `experiments.verdict`

### Minutes saved a week (`improvements.minutesPerWeek`)

Time a suggested fix would give back each week. An estimate of the time an improvement would save once made, with 30 minutes added for each point of risk it removes.

- **Formula:** rule-specific estimate + 30 × risk removed
- **Source:** Wit's improvement rules
- **Unit:** minutes · **Better:** higher
- **Bands:** –
- **Group:** Health
- **Related:** `improvements.score`

### Needs you now (`briefing.critical`)

Briefing items that rank critical, before any dollar figure. An item is critical when one of five rules applies, in this order: a session waiting on you, failing on main (CI or local tests), a guardrail broken at HEAD, a missed target from your goals file, a bad health stage. Critical items rank first, by rule, whatever they are worth.

- **Formula:** count of items under the 5 critical rules
- **Source:** wit_briefing: Right now, CI on main, local test reports, guardrails, your goals file and Health
- **Unit:** count · **Better:** lower
- **Bands:** good ≤ 0, needs a look ≤ 0, else bad
- **Group:** Briefing
- **Related:** `status.waiting`, `health.score`, `briefing.flagged`

### Also flagged (`briefing.flagged`)

Unpriced items banded warn or bad: below the cards, or among them. Items the briefing can't put a dollar figure on (a risky file, the change failure rate, rising spend) whose band is needs a look or bad: the Also flagged strip below the top 5 cards (up to 3, one per page), and any that is already one of the cards, as when nothing is critical. They rank after every priced item, by band, then how sure.

- **Formula:** the Also flagged strip's items + the unpriced items banded warn or bad among the top 5
- **Source:** wit_briefing: Code's scan, DORA, spend and the other unpriced sources
- **Unit:** count · **Better:** lower
- **Bands:** good ≤ 0, needs a look ≤ 3, else bad
- **Group:** Briefing
- **Related:** `briefing.critical`, `code.changeRisk`, `dora.changeFailureRate`

### Value a month, expected (`briefing.valueUsdMonth`)

What the priced changes are worth a month, weighted by odds. Each priced change's worth a month (minutes a week × 4.33 ÷ 60 × your hourly rate, $100/h by default, or tokens' dollars a week × 4.33) times how sure it is: the item's own odds, else its evidence grade (A 0.9 · B 0.7 · C 0.4 · D 0.2), else 0.5 when the odds are unknown. Critical items and the Keep are in no sum. Switches away from the busiest product are priced on the same prompts, so only the one worth most is counted.

- **Formula:** Σ (low + high) ÷ 2 × confidence, per month (× 4.33 weeks)
- **Source:** wit_briefing: Improvements' rules, actions and the Catalogue's recommendations, each in its own window
- **Unit:** usd · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Briefing
- **Related:** `improvements.minutesPerWeek`, `cost.estimated`, `briefing.critical`

### Waiting on you (`status.waiting`)

Questions, plans and go-aheads sessions need you to answer. The newest unanswered ask in each session, plus sessions whose API calls are failing. Work in those sessions is stopped until you respond.

- **Formula:** count of open asks
- **Source:** Claude Code's session transcripts
- **Unit:** count · **Better:** lower
- **Bands:** –
- **Group:** Right now
- **Related:** `wait.total`, `status.running`

### Running now (`status.running`)

Background commands, agents, monitors and CI still in progress. Work started to run on its own that hasn't finished. Each is overdue once it passes the 90th percentile of earlier runs of the same kind.

- **Formula:** count of unfinished background tasks
- **Source:** Claude Code's session transcripts and GitHub Actions through the gh CLI (when turned on)
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Right now
- **Related:** `status.finished`, `pipeline.failRate`

### Sessions working (`status.sessionsWorking`)

Sessions active in the last day that are busy now. Sessions seen in the last day whose state is working, as opposed to waiting on you or idle.

- **Formula:** count of sessions in the working state
- **Source:** Claude Code's session transcripts
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Right now
- **Related:** `status.waiting`

### Finished lately (`status.finished`)

Background work that finished in the last six hours. Background work that completed, failed or was stopped in the last six hours.

- **Formula:** count of tasks ended in the last 6 hours
- **Source:** Claude Code's session transcripts
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Right now
- **Related:** `status.running`

### Targets met (`targets.met`)

How many of your targets are met, of those measured. Your targets (from .claude/wit/goals.yml, or the defaults) say what good means for this project: test-first share, cost per prompt, AI code that survives 30 days and the like. A target is met when its value over the last 30 days reaches it; one with no data yet is not counted.

- **Formula:** targets met ÷ targets with data, over the last 30 days
- **Source:** your targets file (or the defaults) scored against this project's store
- **Unit:** count · **Better:** higher
- **Bands:** –
- **Group:** Targets
- **Related:** `targets.score`, `health.score`

### Target score (`targets.score`)

How close the project is to all its targets, 0 to 100. Each target's attainment (how much of it is reached, at most all of it) weighted by its weight in the targets file, averaged over the targets with data.

- **Formula:** Σ weight × attainment ÷ Σ weight, over targets with data, × 100
- **Source:** your targets file (or the defaults) scored against this project's store
- **Unit:** score · **Better:** higher
- **Bands:** good ≥ 80, needs a look ≥ 50, else bad
- **Group:** Targets
- **Related:** `targets.met`, `health.score`

## Code

### Deploy frequency (`dora.deployFrequency`)

How often changes reach production. Deploys per week over the range. DORA (DevOps Research and Assessment) rates it elite at daily or more. A deploy is each change landing on main, a release tag, a GitHub deployment or workflow, as configured.

- **Formula:** deploys ÷ days in range (shown per week)
- **Source:** the project's git history, or GitHub Actions through the gh CLI (when turned on)
- **Unit:** per week · **Better:** higher
- **Bands:** elite ≥ 7/week, high ≥ 1/week, medium ≥ 0.23/week, else low
- **Group:** Delivery (DORA)
- **Related:** `dora.leadTime`, `dora.deploys`, `cost.perDeploy`

### Lead time for changes (`dora.leadTime`)

How long a commit takes to reach a deploy. The median time from a commit being written to the deploy that shipped it. Shorter means work reaches users sooner.

- **Formula:** median(deploy time − commit author time)
- **Source:** the project's git history
- **Unit:** ms · **Better:** lower
- **Bands:** elite ≤ 1 d, high ≤ 7 d, medium ≤ 30 d, else low
- **Group:** Delivery (DORA)
- **Related:** `ci.medianRun`, `review.prShare`, `wait.total`

### Change failure rate (`dora.changeFailureRate`)

Share of deploys that needed a fix afterwards. A deploy fails when a revert, hotfix or rollback, a failed status, or an incident follows it within the failure window.

- **Formula:** failed deploys ÷ deploys
- **Source:** the project's git history, or GitHub Actions through the gh CLI (when turned on)
- **Unit:** percent · **Better:** lower
- **Bands:** elite ≤ 5%, high ≤ 10%, medium ≤ 15%, else low
- **Group:** Delivery (DORA)
- **Related:** `dora.timeToRestore`, `tests.failingShare`, `coverage.changedCode`

### Time to restore (`dora.timeToRestore`)

How long a broken deploy takes to fix. The median time from a failed deploy to the deploy that fixed it.

- **Formula:** median(fixing deploy time − failed deploy time)
- **Source:** the project's git history, or GitHub Actions through the gh CLI (when turned on)
- **Unit:** ms · **Better:** lower
- **Bands:** elite ≤ 1 h, high ≤ 1 d, medium ≤ 7 d, else low
- **Group:** Delivery (DORA)
- **Related:** `dora.changeFailureRate`, `ci.medianRun`

### Deploys (`dora.deploys`)

Number of deploys in the range. How many deploys the configured deploy rule found in the range.

- **Formula:** count of deploys
- **Source:** the project's git history, or GitHub Actions through the gh CLI (when turned on)
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Delivery (DORA)
- **Related:** `dora.deployFrequency`

### Claude cost per deploy (`cost.perDeploy`)

What Claude cost for each deploy shipped. The estimated cost of the priced usage in the range divided by its deploys; none when there were no deploys or nothing was priced. Tokens with no price are counted apart, never as $0.

- **Formula:** estimated cost in range ÷ deploys
- **Source:** Claude Code's session transcripts and the project's git history
- **Unit:** usd · **Better:** lower
- **Bands:** –
- **Group:** Delivery (DORA)
- **Related:** `cost.estimated`, `dora.deployFrequency`

### Changes landed by merge or PR (`review.prShare`)

Share of changes that reached main through a merge or pull request. Landings on main that came through a merge commit or a squash-merged pull request. Commits landed within ten minutes of each other count as one landing.

- **Formula:** landings via merge or PR ÷ landings
- **Source:** the project's git history
- **Unit:** percent · **Better:** higher
- **Bands:** good ≥ 80%, needs a look ≥ 40%, else bad
- **Group:** Delivery (DORA)
- **Related:** `review.agentApproval`, `dora.leadTime`

### Landings approved by a review agent (`review.agentApproval`)

Share of landings a review agent approved. Approvals from review agents (agent types with "review" in the name) over landings on main, capped at all of them.

- **Formula:** min(1, review-agent approvals ÷ landings)
- **Source:** Claude Code's session transcripts and the project's git history
- **Unit:** percent · **Better:** higher
- **Bands:** good ≥ 80%, needs a look ≥ 40%, else bad
- **Group:** Delivery (DORA)
- **Related:** `review.prShare`, `reviewers.catchRate`

### Landings reviewed by either route (`review.landedReviewed`)

Share of landings reviewed through a PR or a review agent. A landing on main (commits landed within ten minutes of each other count as one) is reviewed when a merge commit or squash-merged pull request brought it, or when a review agent (an agent type with "review" or "practice-" in the name) approved after the previous landing and up to this one. The Review stage is graded on this alone.

- **Formula:** landings via merge or PR, or approved by a review agent since the previous landing ÷ landings
- **Source:** Claude Code's session transcripts and the project's git history
- **Unit:** percent · **Better:** higher
- **Bands:** good ≥ 80%, needs a look ≥ 40%, else bad
- **Group:** Delivery (DORA)
- **Related:** `review.prShare`, `review.agentApproval`, `reviewers.catchRate`

### CI runs passing (`ci.passRate`)

Share of CI runs that succeeded. Finished GitHub Actions runs that passed, out of all finished runs in the range.

- **Formula:** successful runs ÷ finished runs
- **Source:** GitHub Actions through the gh CLI (when turned on)
- **Unit:** percent · **Better:** higher
- **Bands:** good ≥ 90%, needs a look ≥ 75%, else bad
- **Group:** CI
- **Related:** `ci.medianRun`, `tests.flaky`

### Median CI run (`ci.medianRun`)

Typical time a CI run takes from start to finish. The median wall-clock time of finished CI runs in the range.

- **Formula:** median(run end − run start)
- **Source:** GitHub Actions through the gh CLI (when turned on)
- **Unit:** ms · **Better:** lower
- **Bands:** –
- **Group:** CI
- **Related:** `ci.criticalPath`, `ci.bottleneckShare`

### CI runs (`ci.runs`)

Number of finished CI runs (with their jobs read). Finished GitHub Actions run attempts in the range; on the critical-path panel, those whose jobs Wit has read.

- **Formula:** count of finished run attempts
- **Source:** GitHub Actions through the gh CLI (when turned on)
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** CI
- **Related:** `ci.passRate`

### Build duration (`ci.buildDuration`)

Typical time a green build on the main branch takes. The median wall-clock time of the main branch's successful CI runs in the range, each run counted once at its latest attempt. Ten minutes or less keeps the feedback loop short.

- **Formula:** median(run end − run start) over green main-branch runs
- **Source:** GitHub Actions through the gh CLI (when turned on)
- **Unit:** ms · **Better:** lower
- **Bands:** good ≤ 10 min, needs a look ≤ 10 min, else bad
- **Group:** CI
- **Related:** `ci.buildSuccess`, `ci.medianRun`

### Build success (`ci.buildSuccess`)

Share of main-branch builds that finished green. Finished CI runs on the main branch that succeeded, each run counted once at its latest attempt so a rerun doesn't hide the failure before it. A red main branch blocks everyone.

- **Formula:** green main-branch runs ÷ finished main-branch runs
- **Source:** GitHub Actions through the gh CLI (when turned on)
- **Unit:** percent · **Better:** higher
- **Bands:** good ≥ 98%, needs a look ≥ 95%, else bad
- **Group:** CI
- **Related:** `ci.buildDuration`, `ci.passRate`

### Commits to main (`git.commitsToMain`)

Commits landing on the main branch a week. Commits on the main branch's first-parent line in the range, a week. Frequent small commits to main are a sign of continuous integration; read it as a trend.

- **Formula:** commits landing on main ÷ weeks in range
- **Source:** the project's git history
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** CI
- **Related:** `ci.buildSuccess`, `dora.deployFrequency`

### Median critical path (`ci.criticalPath`)

Typical time someone actually waited on CI. A run's critical path is the chain of jobs someone waited on: from the last job to finish, back through the job that finished just before each one started. Waits for a runner count as queue time.

- **Formula:** median critical-path length over run attempts
- **Source:** GitHub Actions through the gh CLI (when turned on)
- **Unit:** ms · **Better:** lower
- **Bands:** –
- **Group:** CI
- **Related:** `ci.bottleneckShare`, `ci.stageMinutes`

### Bottleneck share (`ci.bottleneckShare`)

How much of the CI wait one stage takes. Each CI stage (install, build, lint, unit tests and so on) ranked by critical-path minutes a week, with its share of the critical path and whether it is rising or falling.

- **Formula:** stage critical-path minutes ÷ all critical-path minutes
- **Source:** GitHub Actions through the gh CLI (when turned on)
- **Unit:** percent · **Better:** lower
- **Bands:** –
- **Group:** CI
- **Related:** `tests.slowest`, `ci.stageMinutes`, `improvements.score`

### Stage minutes (heat map) (`ci.stageMinutes`)

Critical-path minutes each CI stage took per day or week. A grid of CI stages by day (or week), each cell the minutes that stage spent on the critical path.

- **Formula:** sum of stage critical-path time per period
- **Source:** GitHub Actions through the gh CLI (when turned on)
- **Unit:** minutes · **Better:** lower
- **Bands:** –
- **Group:** CI
- **Related:** `ci.bottleneckShare`

### Background runs (`pipeline.runs`)

Commands Claude ran on its own in the background. Background shell commands in the range that run a step (a script or tool), not ones that only wait or look.

- **Formula:** count of background step runs
- **Source:** Claude Code's session transcripts
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Local pipeline and waiting
- **Related:** `pipeline.failRate`

### Runs failing (`pipeline.failRate`)

Share of background runs that failed. Background runs that failed, out of those that finished. Runs stopped by hand count as neither.

- **Formula:** failed runs ÷ (runs − stopped)
- **Source:** Claude Code's session transcripts
- **Unit:** percent · **Better:** lower
- **Bands:** good ≤ 5%, needs a look ≤ 15%, else bad
- **Group:** Local pipeline and waiting
- **Related:** `pipeline.lostTime`, `tests.flaky`

### Time in failed runs (`pipeline.lostTime`)

Time spent on background runs that had to be redone. The total time failed background runs took.

- **Formula:** sum of failed run durations
- **Source:** Claude Code's session transcripts
- **Unit:** ms · **Better:** lower
- **Bands:** –
- **Group:** Local pipeline and waiting
- **Related:** `pipeline.failRate`

### Sessions waited on you (`wait.total`)

Total time sessions sat stopped waiting for your answer. Each blocking ask (a question or plan until answered, a go-ahead until your next prompt) adds the time the session waited.

- **Formula:** sum of blocking-ask waits
- **Source:** Claude Code's session transcripts
- **Unit:** ms · **Better:** lower
- **Bands:** –
- **Group:** Local pipeline and waiting
- **Related:** `wait.p50`, `status.waiting`

### Usual time to answer (`wait.p50`)

Median time you took to answer a blocking ask. The median wait over blocking asks; the 90th percentile shows the slowest tenth.

- **Formula:** median(blocking-ask wait)
- **Source:** Claude Code's session transcripts
- **Unit:** ms · **Better:** lower
- **Bands:** good ≤ 15 min, needs a look ≤ 15 min, else bad
- **Group:** Local pipeline and waiting
- **Related:** `wait.total`

### Hooks hold each prompt (`hooks.waitPerPrompt`)

Time hooks make you wait, per prompt. Time spent in hooks that block work (before prompts, before tool calls, permission requests and turn ends), divided by prompts.

- **Formula:** blocking hook time ÷ prompts
- **Source:** Wit's hook timing and decision logs, else the transcripts
- **Unit:** ms · **Better:** lower
- **Bands:** good ≤ 10 s, needs a look ≤ 30 s, else bad
- **Group:** Local pipeline and waiting
- **Related:** `hooks.p95`, `levers.hotHooks`

### Tests (`tests.count`)

Tests found in the source code. Every test Wit finds in the project's source, joined with its latest result where a report has one.

- **Formula:** count of discovered tests
- **Source:** the project's source and test and coverage reports your test runs leave
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Tests
- **Related:** `tests.failingShare`, `coverage.lines`, `tests.pyramidShape`

### Failing tests (`tests.failingShare`)

Share of run tests whose latest result is a failure. Tests that failed out of tests that ran (passed or failed). Tests that never ran don't count.

- **Formula:** failed ÷ (passed + failed)
- **Source:** test and coverage reports your test runs leave
- **Unit:** percent · **Better:** lower
- **Bands:** good ≤ 0%, needs a look ≤ 5%, else bad
- **Group:** Tests
- **Related:** `tests.flaky`, `ci.passRate`

### Flaky tests (`tests.flaky`)

Tests that both passed and failed on the same code. A test is flaky when it passed and failed on the same commit and working tree; without commit information, when it had more than one outcome. Skips don't count.

- **Formula:** count of tests with mixed outcomes on one commit
- **Source:** test and coverage reports your test runs leave
- **Unit:** count · **Better:** lower
- **Bands:** good ≤ 0, needs a look ≤ 3, else bad
- **Group:** Tests
- **Related:** `tests.failingShare`, `ci.passRate`, `pipeline.failRate`

### Slowest tests (`tests.slowest`)

The tests that take longest to run. The ten tests with the longest latest run time. They are usually what to speed up first when the test stage is a CI bottleneck.

- **Formula:** top 10 by duration
- **Source:** test and coverage reports your test runs leave
- **Unit:** ms · **Better:** lower
- **Bands:** –
- **Group:** Tests
- **Related:** `tests.flaky`, `tests.duration`, `ci.bottleneckShare`

### Test time (`tests.duration`)

Total time the latest test results took. The sum of the latest run time of every test at this level of the pyramid.

- **Formula:** sum of test durations
- **Source:** test and coverage reports your test runs leave
- **Unit:** ms · **Better:** lower
- **Bands:** –
- **Group:** Tests
- **Related:** `tests.slowest`

### Pyramid shape (`tests.pyramidShape`)

Whether unit tests outnumber slower integration and end-to-end tests. A healthy testing pyramid has many fast unit tests and fewer integration and end-to-end tests. Inverted means the slow layers dominate.

- **Formula:** unit tests ≥ integration + end-to-end tests
- **Source:** the project's source
- **Unit:** status · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Tests
- **Related:** `tests.count`, `tests.duration`

### Test lines per code line (`tests.ratio`)

Test code added for each line of product code. Lines added to test files divided by lines added to other source files, generated files left out; also shown for AI co-authored commits alone.

- **Formula:** test lines added ÷ source lines added
- **Source:** the project's git history
- **Unit:** ratio · **Better:** higher
- **Bands:** –
- **Group:** Tests
- **Related:** `coverage.changedCode`, `ai.commitShare`

### Guardrails (`guardrails.ok`)

Whether coverage and test count held, and no test was weakened. Fails when line or branch coverage drops more than 0.1 points, the test count falls (beyond declared duplicates), or a diff skips a test or removes an assertion.

- **Formula:** all guardrail checks pass
- **Source:** test and coverage reports your test runs leave history and the diff given
- **Unit:** status · **Better:** higher
- **Bands:** –
- **Group:** Tests
- **Related:** `coverage.lines`, `tests.count`, `experiments.verdict`

### Test coverage (lines) (`coverage.lines`)

Share of code lines your tests run. Lines executed by the test suite out of all measurable lines, from the newest coverage report. This is test coverage, not setup coverage.

- **Formula:** lines hit ÷ lines measured
- **Source:** test and coverage reports your test runs leave
- **Unit:** percent · **Better:** higher
- **Bands:** good ≥ 80%, needs a look ≥ 60%, else bad
- **Group:** Test coverage
- **Related:** `coverage.branches`, `coverage.changedCode`, `tests.count`

### Test coverage (branches) (`coverage.branches`)

Share of code branches (if/else paths) your tests take. Decision branches taken by the tests out of all branches measured.

- **Formula:** branches hit ÷ branches measured
- **Source:** test and coverage reports your test runs leave
- **Unit:** percent · **Better:** higher
- **Bands:** –
- **Group:** Test coverage
- **Related:** `coverage.lines`

### Changed code covered (`coverage.changedCode`)

Test coverage of the files changed recently. Line coverage over the files changed in the range (generated files left out), so new work is judged on its own.

- **Formula:** lines hit ÷ lines measured, over changed files
- **Source:** the project's git history and test and coverage reports your test runs leave
- **Unit:** percent · **Better:** higher
- **Bands:** good ≥ 80%, needs a look ≥ 60%, else bad
- **Group:** Test coverage
- **Related:** `coverage.lines`, `ai.rework`

### Patch coverage (`code.patchCoverage`)

Share of lines changed in the range that tests cover. Lines added to source files in the range, each taken as covered at its file's line rate in the newest coverage report, so an estimate. Empty, not zero, when there is no report or it measures none of the changed files. The bands are provisional defaults.

- **Formula:** Σ (lines added × the file's lines hit ÷ its lines measured) ÷ lines added, over changed files the report measures
- **Source:** the project's git history and test and coverage reports your test runs leave
- **Unit:** percent · **Better:** higher
- **Bands:** good ≥ 80%, needs a look ≥ 60%, else bad
- **Group:** Test coverage
- **Related:** `coverage.changedCode`, `coverage.lines`, `code.hotspots`

### Modules (`arch.modules`)

Folders the code is grouped into for the Code view. The folders at the depth below the common source root that gives 4 to 15 of them, or the depth set as architecture.depth in .claude/wit.json. Each sums its files' size, functions, symbols, churn, coverage and hotspots.

- **Formula:** distinct folders cut to the module depth, over scanned files
- **Source:** Wit's scan of the tracked source (approximate)
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Code structure
- **Related:** `arch.instability`, `arch.cycles`, `code.hotspots`

### Flags held (`history.flagsHeld`)

Flags a section held at the range's start and at its end. In History, each section (Architecture, Design, Tests, API, Data, Infra) counts the flags its families held at A and at B: cycles, layer breaks, complexity, hubs, coupling and test flags, or for API, Data and Infra the files of that kind. Read with the flags introduced, worse and fixed in between, it says whether the range left the code better or worse.

- **Formula:** flags whose lifetime holds at A (and at B), per section; API, Data, Infra: files of the class
- **Source:** the project's git history, folded commit by commit (History)
- **Unit:** count · **Better:** lower
- **Bands:** –
- **Group:** Code structure
- **Related:** `history.regressions`, `arch.cycles`

### Regressions in a range (`history.regressions`)

Flags introduced, reintroduced or made worse in the range. The flags History classes as introduced (first held after A), reintroduced (held again after a fix in the range) or worse (a higher severity at B than at A), each blamed on the commit that brought it. Fewer is better; compare with the flags fixed in the same range.

- **Formula:** count of range flags whose class is introduced, reintroduced or worse
- **Source:** the project's git history, folded commit by commit (History)
- **Unit:** count · **Better:** lower
- **Bands:** good ≤ 0, needs a look ≤ 3, else bad
- **Group:** Code structure
- **Related:** `history.flagsHeld`, `arch.cycles`, `code.complexity`

### Import cycles (`arch.cycles`)

Groups of modules or files that import one another in a loop. Strongly connected components of the import graph with more than one member, or a file importing itself. Code in a cycle can't be changed, tested or reused apart. Any cycle needs attention.

- **Formula:** strongly connected components (Tarjan) of more than one node, plus self-imports
- **Source:** imports in Wit's scan of the tracked source (approximate)
- **Unit:** count · **Better:** lower
- **Bands:** good ≤ 0, needs a look ≤ 0, else bad
- **Group:** Code structure
- **Related:** `arch.modules`, `arch.ruleBreaks`, `arch.instability`

### Layering rule breaks (`arch.ruleBreaks`)

Imports the architecture rules in .claude/wit.json forbid. Each import from a file matching a rule's from glob into a file matching its mustNot glob. With no rules there are none: Wit never guesses your layers.

- **Formula:** resolved imports matching a rule's from and mustNot globs
- **Source:** imports in Wit's scan and the rules in .claude/wit.json
- **Unit:** count · **Better:** lower
- **Bands:** good ≤ 0, needs a look ≤ 0, else bad
- **Group:** Code structure
- **Related:** `arch.cycles`, `arch.modules`

### Hub files (`arch.hubs`)

Files many others import that also import many. Source files with at least 5 distinct files importing them and at least 5 they import. A change to a hub reaches far, so a hub under 50% line coverage or that is a hotspot needs a look.

- **Formula:** source files with fan-in ≥ 5 and fan-out ≥ 5 (distinct files; tests left out)
- **Source:** imports in Wit's scan of the tracked source (approximate)
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Code structure
- **Related:** `arch.instability`, `code.hotspots`, `coverage.lines`

### Orphan files (`arch.orphans`)

Source files nothing imports that aren't entry points. Source files no other file imports that are not entry points (main, index, cli, server, app or mod files, package.json main, bin or exports, Go main packages, files under bin/ or scripts/). Each is unused, or loaded in a way the scan can't see.

- **Formula:** source files with fan-in 0, entry points and tests left out
- **Source:** imports in Wit's scan and the project's package.json
- **Unit:** count · **Better:** lower
- **Bands:** –
- **Group:** Code structure
- **Related:** `arch.hubs`, `arch.modules`

### Instability (`arch.instability`)

How much a module leans on others rather than others on it. The share of a module's dependencies that go out: 0 when only others import it (stable, costly to change), 1 when it only imports others (free to change). Empty when it has neither.

- **Formula:** fan-out ÷ (fan-in + fan-out)
- **Source:** imports in Wit's scan of the tracked source (approximate)
- **Unit:** ratio · **Better:** lower
- **Bands:** good ≤ 0.2, needs a look ≤ 0.4, else bad
- **Group:** Code structure
- **Related:** `arch.modules`, `arch.coupling`, `arch.hubs`, `arch.cycles`

### Coupling (`arch.coupling`)

Links the typical source file has to other files. For each source file, the files that import it plus the files it imports; shown as the median over source files, and as a share of the other files. Best read as a trend: rising coupling means changes spread further.

- **Formula:** median over source files of (dependents + dependencies)
- **Source:** imports in Wit's scan of the tracked source (approximate)
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Code structure
- **Related:** `arch.instability`, `arch.hubs`

### External packages (`arch.externals`)

Outside packages the code imports, with how many files use each. Imports that resolve to no file in the repository, by package name (a scoped name, the first path part, or the top Python module), with the number of distinct files importing each.

- **Formula:** distinct importing files per external package
- **Source:** imports in Wit's scan of the tracked source (approximate)
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Code structure
- **Related:** `arch.modules`, `arch.orphans`

### Testedness (`tests.testedness`)

Assertions in the tests for every hundred lines of source. Assertion calls counted in test files (assert, expect, should and each language's equivalents) per hundred lines of source code. Coverage says which lines ran; this says how much the tests check. Set a floor for the team rather than a target.

- **Formula:** assertions in test files ÷ source lines of code × 100
- **Source:** Wit's scan of the tracked source (approximate)
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Code metrics
- **Related:** `coverage.lines`, `tests.count`

### Change risk (CRAP) (`code.changeRisk`)

Share of covered files with a function risky to change. The CRAP score (Change Risk Anti-Patterns) of a function is its cyclomatic complexity squared times the share of its file's lines no test covers, cubed, plus its complexity: complex code without tests scores high. A file scores its worst function; at 30 or more it is risky to change. Files the coverage report doesn't measure are left out.

- **Formula:** files with max(cyclomatic² × (1 − line coverage)³ + cyclomatic) ≥ 30 ÷ files the report measures
- **Source:** Wit's scan of the tracked source and the coverage report
- **Unit:** percent · **Better:** lower
- **Bands:** good ≤ 5%, needs a look ≤ 10%, else bad
- **Group:** Code metrics
- **Related:** `code.complexity`, `coverage.lines`, `code.hotspots`

### Cohesion (`code.cohesion`)

How much a class's methods work on the same data. Two methods of a class are connected when they use the same field or one calls the other. Cohesion is the connected pairs out of every pair of methods, summed over classes with two or more methods: low cohesion suggests a class doing several jobs. Read from tokens, so approximate.

- **Formula:** connected method pairs ÷ method pairs
- **Source:** Wit's scan of the tracked source (approximate)
- **Unit:** percent · **Better:** higher
- **Bands:** good ≥ 70%, needs a look ≥ 40%, else bad
- **Group:** Code metrics
- **Related:** `code.size`, `code.maintainability`

### Hard-to-follow functions (`code.cognitive`)

Share of functions with cognitive complexity over 15. Cognitive complexity scores how hard a function is to read: each break in the flow (if, loop, catch, jump) adds one, plus one for each level it is nested in, so deep nesting costs more than a flat list. Shown as the share of source functions over 15, the threshold SonarSource uses; tests are left out.

- **Formula:** functions with cognitive complexity > 15 ÷ functions scanned
- **Source:** Wit's scan of the tracked source (approximate)
- **Unit:** percent · **Better:** lower
- **Bands:** good ≤ 5%, needs a look ≤ 10%, else bad
- **Group:** Code metrics
- **Related:** `code.complexity`, `code.nesting`, `code.maintainability`

### Deeply nested functions (`code.nesting`)

Share of functions nested more than four levels deep. The deepest level of blocks inside a function (loops, conditions, callbacks). Past four levels, a reader has to hold too much in mind at once. Tests are left out; the bands are provisional defaults.

- **Formula:** functions with nesting depth > 4 ÷ functions scanned
- **Source:** Wit's scan of the tracked source (approximate)
- **Unit:** percent · **Better:** lower
- **Bands:** good ≤ 5%, needs a look ≤ 10%, else bad
- **Group:** Code metrics
- **Related:** `code.cognitive`, `code.complexity`

### Maintainability index (`code.maintainability`)

How easy the code is to maintain, 0 to 100. The maintainability index combines a function's Halstead volume (how many operators and operands it uses), its cyclomatic complexity and its lines of code into one score, here in the 0 to 100 form Visual Studio uses. Wit averages it over source functions weighted by their lines; 20 or more is good, 10 to 19 moderate and under 10 hard to maintain.

- **Formula:** per function max(0, (171 − 5.2·ln(Halstead volume) − 0.23·cyclomatic − 16.2·ln(lines)) × 100 ÷ 171), mean weighted by lines
- **Source:** Wit's scan of the tracked source (approximate)
- **Unit:** score · **Better:** higher
- **Bands:** good ≥ 20, needs a look ≥ 10, else bad
- **Group:** Code metrics
- **Related:** `code.complexity`, `code.cognitive`, `code.duplication`

### Duplicated code (`code.duplication`)

Share of code lines repeated elsewhere in the code. Runs of 50 or more tokens that appear more than once, in one file or across files, with names and literals ignored so renamed copies count. Shown as the share of source code lines inside such runs, with the copies listed; tests are left out. Copies have to be fixed twice and drift apart.

- **Formula:** lines inside repeated 50-token runs (fingerprinted by winnowing) ÷ code lines
- **Source:** Wit's scan of the tracked source (approximate)
- **Unit:** percent · **Better:** lower
- **Bands:** good ≤ 3%, needs a look ≤ 10%, else bad
- **Group:** Code metrics
- **Related:** `code.maintainability`, `code.size`

### Code size (`code.size`)

Lines of code, files and functions in the source. Lines that hold code (not blank, not only a comment) in the scanned source files, with the number of files and functions. Tests and skipped files are left out. Size alone isn't good or bad, but it sets the scale for every other number.

- **Formula:** Σ code lines, count of files and of functions, over scanned source files
- **Source:** Wit's scan of the tracked source (approximate)
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Code metrics
- **Related:** `code.duplication`, `arch.modules`

### Code churn (`code.churn`)

Source lines added and deleted a week in the range. Lines added plus lines deleted in source files by the commits in the range, divided by its weeks; tests and generated files are left out. High churn in complex code predicts defects, so read it with the hotspots.

- **Formula:** Σ (lines added + deleted) in source files ÷ weeks in the range
- **Source:** the project's git history
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Code metrics
- **Related:** `code.hotspots`, `code.complexity`

### Code hotspots (`code.hotspots`)

Files that change a lot and hold complex code. Source files in the top tenth for relative churn (lines changed in the range for each line of code) that also have a function with cyclomatic complexity over 10. Change history predicts defects better than code metrics alone, so these are where to look first. The bands are provisional defaults.

- **Formula:** count of files in the top 10% by (lines added + deleted) ÷ code lines with a function over cyclomatic 10; ranked by relative churn × max cyclomatic
- **Source:** the project's git history and Wit's scan of the tracked source (approximate)
- **Unit:** count · **Better:** lower
- **Bands:** good ≤ 0, needs a look ≤ 5, else bad
- **Group:** Code analysis
- **Related:** `code.complexity`, `quality.hotspots`, `code.patchCoverage`

### Likely design breaks (`code.designBreaks`)

Overrides that refuse their base's work (L), part-stubbed interfaces (I). SOLID's L and I, each likely: a class that overrides a member its base implements with a body that only refuses or is empty (Liskov substitution), and a class that stubs some of an interface's members while it implements others (interface segregation). Each file is read on its own and the reads are joined across the project by type name, in Now and at each commit History reads.

- **Formula:** count of L flags (Subtype.member) and I flags (Implementer : Interface) over the source files
- **Source:** Wit's scan of the tracked source (approximate)
- **Unit:** count · **Better:** lower
- **Bands:** –
- **Group:** Code analysis
- **Related:** `history.flagsHeld`, `code.size`

### Complex functions (`code.complexity`)

Share of functions with cyclomatic complexity over 10. Cyclomatic complexity counts the paths through a function: one plus each if, loop, case, catch, && and ||. Shown as the share over 10 with the median, the 90th percentile and the worst functions, counted by a token-based scanner, so approximate; tests are left out. The bands are provisional defaults.

- **Formula:** functions with cyclomatic complexity > 10 ÷ functions scanned
- **Source:** Wit's scan of the tracked source (approximate)
- **Unit:** percent · **Better:** lower
- **Bands:** good ≤ 5%, needs a look ≤ 10%, else bad
- **Group:** Code analysis
- **Related:** `code.hotspots`, `code.patchCoverage`

### Churn hotspots (`quality.hotspots`)

Files changed most often. Files with the most changes in the range, generated files left out. Frequently changed files are where bugs and rework gather.

- **Formula:** files ranked by changes
- **Source:** the project's git history
- **Unit:** count · **Better:** lower
- **Bands:** –
- **Group:** Code analysis
- **Related:** `ai.rework`, `coverage.changedCode`, `code.hotspots`

### Test pyramid layers (`code.pyramidShape`)

Share of tests in the unit layer, with every layer's share. Tests sorted into unit, integration and end-to-end layers, each with its share of tests, of run time and of covered lines, and how sure the sorting is. Described, never graded: no shape is proven better, and more end-to-end than unit tests is noted as differing from the classic pyramid.

- **Formula:** unit tests ÷ tests; per layer: tests, run time and covered lines ÷ the whole
- **Source:** the project's source and test and coverage reports your test runs leave
- **Unit:** percent · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Code analysis
- **Related:** `tests.pyramidShape`, `tests.count`, `code.patchCoverage`

## Cost

### AI co-authored commits (`ai.commitShare`)

Share of commits Claude helped write. Commits with a Claude Co-Authored-By trailer or Claude Code footer, out of all commits on main; the share of added lines is shown beside it.

- **Formula:** AI co-authored commits ÷ commits
- **Source:** the project's git history
- **Unit:** percent · **Better:** neither (read in context)
- **Bands:** –
- **Group:** AI effectiveness
- **Related:** `ai.rework`, `cost.perCommit`

### AI lines redone within 30 days (`ai.rework`)

Share of AI-written lines changed again within 30 days. Lines added in AI co-authored commits that were rewritten or deleted within 30 days, beside the same rate for everyone else's lines. High rework means the code didn't stick.

- **Formula:** AI lines reworked within 30 days ÷ AI lines added
- **Source:** the project's git history
- **Unit:** percent · **Better:** lower
- **Bands:** good ≤ 10%, needs a look ≤ 20%, else bad
- **Group:** AI effectiveness
- **Related:** `ai.commitShare`, `quality.hotspots`, `process.corrections`

### Reviewers' catch rate (`reviewers.catchRate`)

Share of review verdicts that asked for changes. For agents with "review" in their name: change requests out of all verdicts. A reviewer that approves everything may not be catching anything.

- **Formula:** change requests ÷ (approvals + change requests)
- **Source:** Claude Code's session transcripts
- **Unit:** percent · **Better:** neither (read in context)
- **Bands:** –
- **Group:** AI effectiveness
- **Related:** `review.agentApproval`, `agents.runs`

### Corrections (`process.corrections`)

Share of prompts that pushed back on Claude's last answer. Tasks whose next prompt corrected or interrupted Claude, out of all tasks. A task is one prompt and everything it set off.

- **Formula:** corrected tasks ÷ tasks
- **Source:** Claude Code's session transcripts
- **Unit:** percent · **Better:** lower
- **Bands:** good ≤ 10%, needs a look ≤ 25%, else bad
- **Group:** AI effectiveness
- **Related:** `process.interrupts`, `ai.rework`

### Interrupts (`process.interrupts`)

Times you stopped Claude mid-task. How often you interrupted Claude while it was working.

- **Formula:** count of interrupts
- **Source:** Claude Code's session transcripts
- **Unit:** count · **Better:** lower
- **Bands:** –
- **Group:** AI effectiveness
- **Related:** `process.corrections`

### Permission denials (`process.denials`)

Tool calls you turned down. Tool calls Claude asked to make that you refused at the permission prompt.

- **Formula:** count of denied tool calls
- **Source:** Claude Code's session transcripts
- **Unit:** count · **Better:** lower
- **Bands:** –
- **Group:** AI effectiveness
- **Related:** `process.toolErrorRate`

### Tool calls failing (`process.toolErrorRate`)

Share of edits, commands and reads that errored. Tool calls that returned an error, out of tool calls that finished. A call with no result yet is left out.

- **Formula:** failed tool calls ÷ tool calls that finished
- **Source:** Claude Code's session transcripts
- **Unit:** percent · **Better:** lower
- **Bands:** good ≤ 5%, needs a look ≤ 10%, else bad
- **Group:** AI effectiveness
- **Related:** `process.denials`, `context.size`

### New tokens (`tokens.new`)

Input and output tokens not served from the prompt cache. Tokens Claude processed fresh: uncached input, cache writes and output. They cost more than cached reads.

- **Formula:** input + cache writes + output tokens
- **Source:** Claude Code's session transcripts
- **Unit:** tokens · **Better:** lower
- **Bands:** –
- **Group:** Tokens and cost
- **Related:** `tokens.cached`, `cost.estimated`

### Cached reads (`tokens.cached`)

Input tokens read back from the prompt cache. The prompt cache stores the conversation so far; each reply reads it back at a tenth of the input price.

- **Formula:** sum of cache-read tokens
- **Source:** Claude Code's session transcripts
- **Unit:** tokens · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Tokens and cost
- **Related:** `tokens.cacheHitRate`, `context.size`

### Cache hit rate (`tokens.cacheHitRate`)

Share of input read from the cheaper prompt cache. Cached reads out of all input tokens. Higher is cheaper; a low rate means context keeps changing or the cache expires between replies.

- **Formula:** cache reads ÷ (input + cache writes + cache reads)
- **Source:** Claude Code's session transcripts
- **Unit:** percent · **Better:** higher
- **Bands:** good ≥ 70%, needs a look ≥ 50%, else bad
- **Group:** Tokens and cost
- **Related:** `context.size`, `cost.perTask`

### Estimated cost (`cost.estimated`)

What the tokens would cost at API list prices. Tokens priced at each model's list price, cache writes and reads priced apart (1-hour cache writes at twice the input rate, 5-minute writes at 1.25 times). An estimate, not a bill.

- **Formula:** Σ tokens × list price per token type and model
- **Source:** Claude Code's session transcripts
- **Unit:** usd · **Better:** lower
- **Bands:** –
- **Group:** Tokens and cost
- **Related:** `cost.perTask`, `cost.byBranch`, `cost.reported`

### Cost per task (`cost.perTask`)

Estimated cost of one prompt and everything it set off. A task is one prompt and all the work until the next prompt, its agents included. This is the estimated cost divided by tasks.

- **Formula:** estimated cost ÷ tasks
- **Source:** Claude Code's session transcripts
- **Unit:** usd · **Better:** lower
- **Bands:** –
- **Group:** Tokens and cost
- **Related:** `tokens.cacheHitRate`, `tokens.perTask`, `context.size`

### New tokens per task (`tokens.perTask`)

Fresh tokens spent on each task. New (uncached) tokens divided by tasks.

- **Formula:** new tokens ÷ tasks
- **Source:** Claude Code's session transcripts
- **Unit:** tokens · **Better:** lower
- **Bands:** –
- **Group:** Tokens and cost
- **Related:** `cost.perTask`

### Tasks (`tasks.count`)

Prompts you gave, each with the work it set off. One task per prompt; each gets a category such as feature, bugfix, test or review.

- **Formula:** count of prompts
- **Source:** Claude Code's session transcripts
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Tokens and cost
- **Related:** `cost.perTask`, `cost.byCategory`

### Cost by task category (`cost.byCategory`)

Where cost went by kind of work. Estimated cost grouped by task category (feature, bugfix, test, refactor, docs, review, explore, ops, chore, status, approve, interrupt), and by model and day.

- **Formula:** Σ task cost per category
- **Source:** Claude Code's session transcripts
- **Unit:** usd · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Tokens and cost
- **Related:** `cost.perTask`

### Cost by branch (`cost.byBranch`)

Estimated cost per git branch, across sessions. Each reply records its git branch; this sums cost by branch across sessions and the agents they started.

- **Formula:** Σ reply cost per branch
- **Source:** Claude Code's session transcripts
- **Unit:** usd · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Tokens and cost
- **Related:** `cost.estimated`

### Tokens and cost per AI commit (`cost.perCommit`)

Fresh tokens (and cost) behind each AI co-authored commit. New tokens and the estimated cost of the priced usage in the range divided by AI co-authored commits; per added line too. There is no cost when nothing was priced.

- **Formula:** new tokens ÷ AI commits; ÷ AI lines added
- **Source:** Claude Code's session transcripts and the project's git history
- **Unit:** tokens · **Better:** lower
- **Bands:** –
- **Group:** Tokens and cost
- **Related:** `ai.commitShare`, `cost.estimated`

### Cost Claude Code reports (`cost.reported`)

Claude Code's own running cost total for sessions. The highest cost total Claude Code recorded for each session active in the range, over its whole life, beside Wit's estimate for the same sessions' main threads.

- **Formula:** Σ max reported cost per session
- **Source:** Claude Code's session transcripts
- **Unit:** usd · **Better:** lower
- **Bands:** –
- **Group:** Tokens and cost
- **Related:** `cost.estimated`, `cost.session`

### Session cost (statusline) (`cost.session`)

This session's cost so far, in the statusline. The running cost Claude Code passes to the statusline for the current session.

- **Formula:** cost.total_cost_usd from Claude Code
- **Source:** the statusline input Claude Code sends
- **Unit:** usd · **Better:** lower
- **Bands:** –
- **Group:** Tokens and cost
- **Related:** `cost.reported`, `context.windowUsed`

### Main session's share (`cost.mainShare`)

Share of cost spent by the main thread, not its agents. For sessions that started agents: the main conversation's estimated cost out of the session's total including agents.

- **Formula:** main-thread cost ÷ (main + agents)
- **Source:** Claude Code's session transcripts
- **Unit:** percent · **Better:** lower
- **Bands:** good ≤ 60%, needs a look ≤ 60%, else bad
- **Group:** Tokens and cost
- **Related:** `agents.tokens`, `context.size`

### Work, orchestration and replies (`tokens.split`)

How tokens divide between doing, coordinating and talking. Work is tool calls that change or build things; orchestration is coordination tools and commands that only look or wait; replies are Claude's text. Shown as tokens and shares.

- **Formula:** tokens per category ÷ all tokens
- **Source:** Claude Code's session transcripts
- **Unit:** percent · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Tokens and cost
- **Related:** `levers.ciWatching`, `cost.mainShare`

### Hook context (estimate) (`tokens.hookContext`)

Tokens hooks add to the conversation. Text hooks print goes into Claude's context. Estimated as characters of hook output ÷ 4.

- **Formula:** hook output chars ÷ 4
- **Source:** Wit's hook timing and decision logs, else the transcripts
- **Unit:** tokens · **Better:** lower
- **Bands:** –
- **Group:** Tokens and cost
- **Related:** `tokens.skillContext`, `context.size`

### Skill context (estimate) (`tokens.skillContext`)

Tokens loaded skills add to the conversation. Each skill load puts its SKILL.md into context. Estimated as loads × SKILL.md size ÷ 4.

- **Formula:** loads × SKILL.md chars ÷ 4
- **Source:** Claude Code's session transcripts and the skills' files
- **Unit:** tokens · **Better:** lower
- **Bands:** –
- **Group:** Tokens and cost
- **Related:** `tokens.hookContext`, `skills.loads`

### Context per reply (`context.size`)

Tokens of conversation Claude re-reads on every reply. Every reply re-reads the whole conversation so far. This is the average context carried per reply in main sessions; compacting or starting fresh brings it down.

- **Formula:** Σ (input + cache reads + cache writes) ÷ replies
- **Source:** Claude Code's session transcripts
- **Unit:** tokens · **Better:** lower
- **Bands:** good ≤ 150000, needs a look ≤ 300000, else bad
- **Group:** Context and cost levers
- **Related:** `context.rereadCost`, `context.over200k`, `process.compactions`

### Re-reading context (`context.rereadCost`)

What re-reading the conversation on each reply cost. The estimated cost of cached reads, with its share of the bill.

- **Formula:** cache-read tokens × cache-read price; ÷ estimated cost
- **Source:** Claude Code's session transcripts
- **Unit:** usd · **Better:** lower
- **Bands:** good ≤ 0.5, needs a look ≤ 0.5, else bad
- **Group:** Context and cost levers
- **Related:** `context.size`

### Context over 200k (`context.over200k`)

Cost of carrying more than 200k tokens of context. Main-session replies banded by context size; cache reads spent above 200k tokens are what starting fresh or compacting sooner would have saved, with their share of the main sessions' cost.

- **Formula:** Σ cache reads above 200k × price; ÷ main-session cost
- **Source:** Claude Code's session transcripts
- **Unit:** percent · **Better:** lower
- **Bands:** good ≤ 15%, needs a look ≤ 35%, else bad
- **Group:** Context and cost levers
- **Related:** `context.size`, `improvements.score`

### Context used (statusline) (`context.windowUsed`)

How full the model's context window is right now. The latest reply's input, cache reads and cache writes as a share of the model's context window.

- **Formula:** latest reply context ÷ context window
- **Source:** the session transcript, read by the statusline
- **Unit:** percent · **Better:** lower
- **Bands:** –
- **Group:** Context and cost levers
- **Related:** `context.size`, `tokens.cacheHitRate`

### Watching CI and PRs (`levers.ciWatching`)

Cost of the main session checking CI and pull requests. Calls that only watch CI or a pull request (gh run watch, poll loops, monitors), each costed as the main-session reply after it. A background command or cheap agent can watch instead.

- **Formula:** Σ cost of the reply after each watch call
- **Source:** Claude Code's session transcripts
- **Unit:** usd · **Better:** lower
- **Bands:** good ≤ 5, needs a look ≤ 50, else bad
- **Group:** Context and cost levers
- **Related:** `tokens.split`, `ci.medianRun`

### Hooks on every call (`levers.hotHooks`)

Time slow hooks add to every tool call or prompt. For hooks that ran 100 times or more: the time their runs took above 100 ms, what a fast hook takes.

- **Formula:** Σ max(0, run time − 100 ms)
- **Source:** Wit's hook timing and decision logs, else the transcripts
- **Unit:** ms · **Better:** lower
- **Bands:** –
- **Group:** Context and cost levers
- **Related:** `hooks.p95`, `hooks.waitPerPrompt`

### Compactions (`process.compactions`)

Times a session summarised its history to shrink context. Compaction replaces the conversation with a summary, shrinking the context each reply carries.

- **Formula:** count of compactions
- **Source:** Claude Code's session transcripts
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Context and cost levers
- **Related:** `context.size`

### API errors (`process.apiErrors`)

API calls that failed and were retried. Failed calls to the model that the session retried; the session stalled meanwhile.

- **Formula:** count of retried API errors
- **Source:** Claude Code's session transcripts
- **Unit:** count · **Better:** lower
- **Bands:** –
- **Group:** Context and cost levers
- **Related:** `status.waiting`

### Gone quiet (`process.silentTurns`)

Turns where Claude worked long without saying anything. Turns where Claude worked too long without a word to you.

- **Formula:** count of quiet turns
- **Source:** Claude Code's session transcripts
- **Unit:** count · **Better:** lower
- **Bands:** –
- **Group:** Context and cost levers
- **Related:** `process.interrupts`

### Tokens saved (`savings.tokens`)

Tokens Wit's hooks saved when you heeded a nudge or hint. Counted only for heeded interventions: an accepted read nudge (full file minus the ranged read done) and a heeded Bash hint (usual output minus actual). Shown at session start, in the statusline and in the audit.

- **Formula:** Σ max(0, expected − actual) over heeded interventions
- **Source:** the token optimizer's local metrics
- **Unit:** tokens · **Better:** higher
- **Bands:** –
- **Group:** Savings
- **Related:** `savings.developerHours`, `context.size`

### Developer hours saved (`savings.developerHours`)

Time adopted CI changes save developers. Only experiments Wit judged adopted count: seconds saved per CI run × runs a week since the change, per week and all told.

- **Formula:** Σ seconds saved per run × runs per week ÷ 3600
- **Source:** GitHub Actions through the gh CLI (when turned on) and experiment results
- **Unit:** hours · **Better:** higher
- **Bands:** –
- **Group:** Savings
- **Related:** `experiments.verdict`, `savings.tokens`

### Experiment verdict (`experiments.verdict`)

Whether a change made CI (or tokens) measurably better. Compares runs before and after a change with the compare engine. Adopt needs a mean gain whose 90% bootstrap interval clears zero and that is at least 30 s and 5%; clearly worse or a failed guardrail rejects; fewer than 10 runs a side is inconclusive. The periods differing is always listed as a confounder.

- **Formula:** 90% bootstrap interval of mean(after) − mean(before), seeded
- **Source:** GitHub Actions through the gh CLI (when turned on)
- **Unit:** status · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Savings
- **Related:** `savings.developerHours`, `guardrails.ok`

### Avoidable spend (`model.avoidable`)

What right-sizing models would have saved. For each overpowered prompt or agent run in the range (the last 14 days in the Coach), its cost less what the same tokens cost on the suggested cheaper model. It leaves out kinds of task where your cheaper runs were corrected. Shown as a range: the high end is a new session on the cheaper model, the low end a switch mid-session, which re-sends the context once uncached.

- **Formula:** Σ over overpowered prompts and agent runs (cost − cost of the same tokens on the suggested model)
- **Source:** the model, effort and tool calls of each reply in Claude Code's transcripts, priced at list prices
- **Unit:** usd · **Better:** lower
- **Bands:** good ≤ 1, needs a look ≤ 10, else bad
- **Group:** Model fit
- **Related:** `model.fit`, `cost.perTask`, `cost.estimated`

### Wit's own spend (`budget.spent`)

What Wit itself spent: judges, benchmarks and scans. Dollars Wit spent on your behalf: the Coach's judge, the SOLID judge, benchmark runs and Scan's registry requests. Spend with no known price is counted apart as unpriced, never as $0.

- **Formula:** Σ recorded spend in the range, by part
- **Source:** Wit's spend log in its data home (spend.jsonl)
- **Unit:** usd · **Better:** lower
- **Bands:** –
- **Group:** Wit's own spend
- **Related:** `budget.share`, `cost.estimated`

### Budget used (`budget.share`)

How much of Wit's own budget is used this period. When you set a budget for Wit's own spend (a day, week, month or year, rolling), the share of it used. From 80% Wit warns; at 100% benchmark runs are blocked.

- **Formula:** spend over the budget's rolling period ÷ budget
- **Source:** Wit's budget file and spend log in its data home
- **Unit:** percent · **Better:** lower
- **Bands:** good ≤ 50%, needs a look ≤ 80%, else bad
- **Group:** Wit's own spend
- **Related:** `budget.spent`

### Wit's own tokens (`budget.witTokens`)

What Wit cost this project: last hour, day, 30 days, since start. Model tokens that exist because of Wit, for this project, over the rolling last hour, day and 30 days and since the project began: the context its hooks inject, its tool results read in this project's sessions, and what its judges, benchmark runs and scans spend for it. Its tool results are counted from Claude Code's usage (a result alone in its turn as the turn's input growth, priced as a cache write and then a cache read on each later turn until a compaction; results sharing a turn split it by characters, ≈), and the injected context is priced as an estimate (≈) at about 4 characters a token at the input price of the model used most in the last 30 days, with what has no price shown as unpriced, never $0. Spend from before Wit tagged it by project is shown apart, never in the project's figure, so a window with some reads "or more" (+); since start is kept by closed day, so it outlives the transcripts Claude Code deletes.

- **Formula:** Σ tokens in each window, now − 1 h, 24 h or 30 days (or the project's first session) up to now, by part
- **Source:** Wit's spend log in its data home (spend.jsonl: hook injections, judges, benchmark runs, scans, each tagged with its project), this project's transcripts (Wit's tool results and Claude Code's usage) and the store's kept daily totals
- **Unit:** tokens · **Better:** lower
- **Bands:** –
- **Group:** Wit's own spend
- **Related:** `budget.injected`, `budget.spent`

### Context Wit injected (`budget.injected`)

Tokens of context Wit's hooks added to your sessions. Each hook answer the model reads (SessionStart's etiquette, a working practice's rules, the read guard's warning or reason) counted when the hook ran at about 4 characters a token, rounded up: an estimate. A hook isn't told the model, so its dollars are an estimate too (≈): the tokens at the input price of the model used most in the last 30 days; with no usage to pick a model from it is unpriced, never $0. Only the size and event are kept, never the text.

- **Formula:** Σ ⌈characters the model reads ÷ 4⌉ per hook answer
- **Source:** Wit's spend log in its data home (spend.jsonl), written by its hooks
- **Unit:** tokens · **Better:** lower
- **Bands:** –
- **Group:** Wit's own spend
- **Related:** `budget.witTokens`, `tokens.hookContext`

## Practices

### Hook runs (`hooks.runs`)

How many times hooks ran. Runs of every hook script in the range, by script name.

- **Formula:** count of hook runs
- **Source:** Wit's hook timing and decision logs, else the transcripts
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Hooks
- **Related:** `hooks.time`, `hooks.p95`

### Hook time (`hooks.time`)

Total time spent running hooks. The summed time of all hook runs in the range.

- **Formula:** Σ hook run durations
- **Source:** Wit's hook timing and decision logs, else the transcripts
- **Unit:** ms · **Better:** lower
- **Bands:** –
- **Group:** Hooks
- **Related:** `hooks.p95`, `hooks.waitPerPrompt`

### Hook p95 time (`hooks.p95`)

Time 95% of hook runs finish within. The 95th percentile of hook run time; p50 and max are shown beside it. Slow hooks hold up every event they run on.

- **Formula:** 95th percentile of run durations
- **Source:** Wit's hook timing and decision logs, else the transcripts
- **Unit:** ms · **Better:** lower
- **Bands:** –
- **Group:** Hooks
- **Related:** `levers.hotHooks`, `hooks.time`

### Blocks (`hooks.blocks`)

Times a hook stopped an action. Hook verdicts that denied or blocked a tool call or prompt.

- **Formula:** count of blocking verdicts
- **Source:** Wit's hook timing and decision logs, else the transcripts
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Hooks
- **Related:** `hooks.overrides`

### Worked around (`hooks.overrides`)

Blocks that were retried and allowed anyway. A block followed by the same action going ahead, so the hook didn't change the outcome.

- **Formula:** count of overridden blocks
- **Source:** Wit's hook timing and decision logs, else the transcripts
- **Unit:** count · **Better:** lower
- **Bands:** –
- **Group:** Hooks
- **Related:** `hooks.blocks`

### Hints followed (`hints.followed`)

Hook hints that Claude acted on. A hint naming a skill counts as followed when that skill was loaded later in the session.

- **Formula:** hints followed ÷ hints
- **Source:** Wit's hook timing and decision logs, else the transcripts and Claude Code's session transcripts
- **Unit:** percent · **Better:** higher
- **Bands:** –
- **Group:** Hooks
- **Related:** `skills.loads`, `setup.coverage`

### Skill loads (`skills.loads`)

Times a skill was loaded into a session. Each time Claude loaded a skill's instructions.

- **Formula:** count of skill loads
- **Source:** Claude Code's session transcripts
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Skills, agents and sessions
- **Related:** `tokens.skillContext`, `setup.coverage`

### Agent runs (`agents.runs`)

Times a subagent was started. Subagent runs by agent type, nested agents under the type that started them.

- **Formula:** count of agent runs
- **Source:** Claude Code's session transcripts
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Skills, agents and sessions
- **Related:** `agents.tokens`, `reviewers.catchRate`

### Agent tokens (`agents.tokens`)

Tokens subagents used, new and cached. New and cached tokens spent inside subagents.

- **Formula:** Σ agent reply tokens
- **Source:** Claude Code's session transcripts
- **Unit:** tokens · **Better:** lower
- **Bands:** –
- **Group:** Skills, agents and sessions
- **Related:** `cost.mainShare`, `agents.runs`

### Sessions (`sessions.count`)

Claude Code sessions in the range. Distinct Claude Code sessions with activity in the range.

- **Formula:** count of sessions
- **Source:** Claude Code's session transcripts
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Skills, agents and sessions
- **Related:** `tasks.count`

### Setup coverage (`setup.coverage`)

Which hooks, skills and agents you set up actually get used. Every hook, rule, skill and agent defined for the project, your user folder or plugins, marked active (used), missed (its work came up without it), idle (not needed) or off. Not to be confused with test coverage.

- **Formula:** count per status: active, missed, idle, off
- **Source:** the .claude/ setup and Claude Code's session transcripts
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Skills, agents and sessions
- **Related:** `hints.followed`, `skills.loads`, `improvements.score`

### Memory in use (`resources.memory`)

Memory used by Claude Code, MCP servers, hooks, tools and Wit. Resident memory of each group of processes, with its peak over the range.

- **Formula:** Σ resident memory per process group
- **Source:** process samples from ps and the operating system
- **Unit:** bytes · **Better:** lower
- **Bands:** –
- **Group:** Resources
- **Related:** `resources.cpu`

### CPU use (`resources.cpu`)

Processor time used by each group of processes. CPU percentage of Claude Code, its MCP servers, hooks, other commands and Wit, sampled over time.

- **Formula:** Σ CPU % per process group
- **Source:** process samples from ps and the operating system
- **Unit:** percent · **Better:** lower
- **Bands:** –
- **Group:** Resources
- **Related:** `resources.machineLoad`, `resources.memory`

### Machine load (`resources.machineLoad`)

How busy the whole computer is. The machine's load and memory in use, beside Claude Code's share.

- **Formula:** load average ÷ cores
- **Source:** process samples from ps and the operating system
- **Unit:** percent · **Better:** lower
- **Bands:** –
- **Group:** Resources
- **Related:** `resources.cpu`

### Free disk (`resources.freeDisk`)

Disk space left on the machine. Free space on the disk; under 20% needs a look, under 10% is bad.

- **Formula:** free bytes ÷ total bytes
- **Source:** process samples from ps and the operating system
- **Unit:** percent · **Better:** higher
- **Bands:** good ≥ 20%, needs a look ≥ 10%, else bad
- **Group:** Resources
- **Related:** `resources.diskFootprint`

### Disk footprint (`resources.diskFootprint`)

Space the project, its dependencies, build output and transcripts take. Measured at most every ten minutes; a folder that couldn't be sized in time is shown as unsized, not zero.

- **Formula:** Σ bytes per folder group
- **Source:** the project's folders
- **Unit:** bytes · **Better:** lower
- **Bands:** –
- **Group:** Resources
- **Related:** `resources.freeDisk`

### Test command time (`commands.testTime`)

Typical time the test commands Claude ran took. Median (and p95) time of Bash commands that ran tests, with how many failed.

- **Formula:** median test command duration
- **Source:** Claude Code's session transcripts
- **Unit:** ms · **Better:** lower
- **Bands:** –
- **Group:** Resources
- **Related:** `tests.duration`, `commands.buildTime`

### Build command time (`commands.buildTime`)

Typical time the build commands Claude ran took. Median (and p95) time of Bash commands that ran builds, with how many failed.

- **Formula:** median build command duration
- **Source:** Claude Code's session transcripts
- **Unit:** ms · **Better:** lower
- **Bands:** –
- **Group:** Resources
- **Related:** `commands.testTime`, `ci.medianRun`

### Practices on (`practices.on`)

How many working practices are switched on. The working practices (TDD, coverage, pyramid, SOLID, requirements, research, plan, mockup, parallel work) and the model router that are switched on. A practice that is off does nothing and adds no rule to your prompts.

- **Formula:** count of switches on ÷ practices
- **Source:** the practice switches, the arms recorded per session (practices/arms.jsonl) and each task's edits, test runs and reads in Claude Code's transcripts
- **Unit:** count · **Better:** higher
- **Bands:** –
- **Group:** Practices
- **Related:** `practices.adherence`, `practices.gain`

### Practice adherence (`practices.adherence`)

How often tasks followed the practices that are on. The share of tasks that did what each switched-on practice asks, in sessions that were given its rule. It is measured from what the session did (the order of edits, test runs and reads), not from what it said.

- **Formula:** mean over the percentage practices that are on of tasks that followed the practice ÷ tasks it applied to, in the with arm
- **Source:** the practice switches, the arms recorded per session (practices/arms.jsonl) and each task's edits, test runs and reads in Claude Code's transcripts
- **Unit:** percent · **Better:** higher
- **Bands:** –
- **Group:** Practices
- **Related:** `practices.on`, `practices.gain`

### Verified tasks (`tasks.verified`)

Fixes and features Claude checked with a passing run. The share of fix and feature tasks that changed source code where a passing test or check run followed the last source edit. Once the project's check command stands in CLAUDE.md, this is what the success-check action is judged by, not what each prompt says.

- **Formula:** fix and feature tasks with a passing run after their last source edit ÷ fix and feature tasks that changed source
- **Source:** each task's prompt, edits and test runs in Claude Code's transcripts
- **Unit:** percent · **Better:** higher
- **Bands:** –
- **Group:** Practices
- **Related:** `coach.successCheckRate`, `practices.adherence`

### Gain so far (`practices.gain`)

What the practices saved, once they are proven. Dollars saved by practices whose with-versus-without verdict is Helping, from the per-task difference in cost (the same 90% interval as the verdict, resampled by session) times the tasks that ran with the practice. Each task counts once: a task in the with-arm of several helping practices is credited only the largest of their per-task savings. Practices still too early to tell add nothing, and before/after results never claim a saving.

- **Formula:** Σ over tasks with a helping practice of the largest per-task saving among them (the middle of each practice's range)
- **Source:** the practice switches, the arms recorded per session (practices/arms.jsonl) and each task's edits, test runs and reads in Claude Code's transcripts
- **Unit:** usd · **Better:** higher
- **Bands:** –
- **Group:** Practices
- **Related:** `practices.on`, `practices.adherence`, `router.saved`

### Hooks, skills and agents on (`practices.itemsOn`)

How many hooks, skills and agents affecting this project are on. Every hook, skill and agent the project sees, in three groups: Wit's own, the project's (.claude/ and plugins enabled for it) and your home folder's (~/.claude and plugins installed for you, shown but never changed). A skill or agent is off when a permissions.deny rule (Skill(name), Agent(name) or its old name Task(name)) in the project's, its local or your settings matches it, or its plugin is off in enabledPlugins; a project hook when Wit moved it into .claude/wit-disabled-hooks.json; one of Wit's hooks when .claude/wit.json lists it in disabled_hooks. Changes take effect in your next session.

- **Formula:** count of items on ÷ items, over the three groups
- **Source:** the project's .claude/ settings, skills, commands and agents, your ~/.claude ones, installed plugins and Wit's own plugin
- **Unit:** count · **Better:** higher
- **Bands:** –
- **Group:** Practices
- **Related:** `practices.on`

### Router saved (`router.saved`)

What routing prompts to cheaper models really saved. For each prompt the router sent to Haiku, Sonnet or Opus, the agents that ran for it priced on the session's own model, less what they and the prompt really cost. Only prompts whose route the router logged are counted.

- **Formula:** Σ over rerouted prompts (main + agents priced on the main model − actual cost)
- **Source:** the log of each routing decision (router/route-prompt.py) and each prompt's cost in Claude Code's transcripts
- **Unit:** usd · **Better:** higher
- **Bands:** –
- **Group:** Router
- **Related:** `router.wouldSave`, `router.followed`, `model.avoidable`

### Would have saved (`router.wouldSave`)

What today's router would have saved across your past prompts. Every past prompt is run through today's free rules (overrides, system messages, short follow-ups, regex rules) and priced on the route they pick. A delegated prompt keeps its first two main turns on the main model and prices the rest of its main thread at the target model; agents that really ran keep their cost. With the session on Sonnet, anything stronger is priced as Sonnet too; it assumes each hint is followed, and Haiku's classifier is not replayed.

- **Formula:** Σ over prompts (actual cost − cost on the replayed route), over the last 7 days here
- **Source:** the log of each routing decision (router/route-prompt.py) and each prompt's cost in Claude Code's transcripts
- **Unit:** usd · **Better:** higher
- **Bands:** –
- **Group:** Router
- **Related:** `router.saved`, `model.avoidable`, `model.fit`

### Reroute score (`router.score`)

How well the router's reroutes worked, 0 to 100. Each reroute starts at 100 and loses points for: its hint being ignored (40), escalating to a stronger model (30), you correcting it next (30), you overriding the next prompt (20), a small task sent to Opus (20), a system message sent to Opus (30). 80 or more is good, 50 to 79 mixed, below 50 poor.

- **Formula:** mean of reroute scores
- **Source:** the log of each routing decision (router/route-prompt.py) and each prompt's cost in Claude Code's transcripts
- **Unit:** score · **Better:** higher
- **Bands:** good ≥ 80, needs a look ≥ 50, else bad
- **Group:** Router
- **Related:** `router.followed`, `router.saved`

### Router hints followed (`router.followed`)

Reroutes where the main model actually delegated. A routing hint only saves tokens when the main model follows it by starting an agent of the target model. This counts reroutes that were followed.

- **Formula:** reroutes with an agent on the target model ÷ reroutes
- **Source:** the log of each routing decision (router/route-prompt.py) and each prompt's cost in Claude Code's transcripts
- **Unit:** count · **Better:** higher
- **Bands:** –
- **Group:** Router
- **Related:** `router.score`, `router.saved`

### AI products in use (`products.used`)

How many AI coding products worked in this project. Products with a session, prompt or tool call in the range: Claude Code, Codex, Gemini CLI, Aider, Copilot, Cursor. Products set up but idle are listed apart.

- **Formula:** count of products with activity in the range
- **Source:** each product's own local history, read by its adapter
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** AI products
- **Related:** `products.cost`, `products.uses`

### Cost by product (`products.cost`)

Each product's spend at list prices, honestly marked. Each product's replies priced at list prices. ≈ marks a total that includes a model priced as its family; tokens of a model with no known price are shown as unpriced, never as $0; a product that records no tokens shows none.

- **Formula:** Σ replies' tokens × the price book's rate for their model, per product
- **Source:** each product's own local history, priced by the price book
- **Unit:** usd · **Better:** lower
- **Bands:** –
- **Group:** AI products
- **Related:** `products.used`, `cost.estimated`

### Uses (`products.uses`)

How often a tool, server, skill, agent or hook ran. One ranking of everything used in the range across products: built-in tools, MCP servers (their tools counted together), skills, agents and hooks.

- **Formula:** count of runs in the range, per item
- **Source:** each product's own local history
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** AI products
- **Related:** `products.used`, `hooks.runs`

## Coach

### Prompt score (`coach.promptScore`)

How well your prompts set Claude up, last 14 days. Each prompt is scored 0–100 on the skills that apply to what it was for (a question isn't asked for a test to run), less a little when your next message corrected it or tool calls kept failing. The headline averages the last 14 days, pulled toward 65 while there are few prompts.

- **Formula:** (Σ prompt scores + 65 × 5) ÷ (prompts + 5), last 14 days
- **Source:** your prompts in Claude Code's transcripts, scored by Wit's rules
- **Unit:** score · **Better:** higher
- **Bands:** good ≥ 70, needs a look ≥ 60, else bad
- **Group:** Prompting
- **Related:** `coach.weakestSkill`, `coach.successCheckRate`, `coach.calibration`

### Calibration (`coach.calibration`)

Prompts scored so far; the score shows from 10. Until 10 prompts are scored the Coach says Calibrating rather than show a score that a couple of prompts could swing.

- **Formula:** count of scored prompts since the last reset
- **Source:** your prompts in Claude Code's transcripts, scored by Wit's rules
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Prompting
- **Related:** `coach.promptScore`

### Personal best (`coach.personalBest`)

Your highest 14-day prompt score so far. The best the 14-day score has been since you started (or last started fresh). A new best gets a quiet note, nothing more.

- **Formula:** max over time of the 14-day prompt score
- **Source:** your prompts in Claude Code's transcripts, scored by Wit's rules
- **Unit:** score · **Better:** higher
- **Bands:** –
- **Group:** Prompting
- **Related:** `coach.promptScore`

### Weakest skill (`coach.weakestSkill`)

The prompting skill with the most room to grow. Of the six skills, the one with the lowest score over its last 20 prompts (at least 3). The week's one focus tip is about it.

- **Formula:** min over skills of the mean skill score
- **Source:** your prompts in Claude Code's transcripts, scored by Wit's rules
- **Unit:** score · **Better:** higher
- **Bands:** good ≥ 70, needs a look ≥ 55, else bad
- **Group:** Prompting
- **Related:** `coach.promptScore`, `coach.skillSuccess`

### Success-check rate (`coach.successCheckRate`)

Fix and feature prompts that say how to check the result. The share of your fix and feature prompts in the last 14 days that name a test or command to run, an expected result, steps to reproduce, or ask Claude to verify. A check lets Claude prove its work instead of guessing.

- **Formula:** fix and feature prompts with a success check ÷ fix and feature prompts
- **Source:** your prompts in Claude Code's transcripts, scored by Wit's rules
- **Unit:** percent · **Better:** higher
- **Bands:** good ≥ 60%, needs a look ≥ 30%, else bad
- **Group:** Prompting
- **Related:** `coach.skillSuccess`, `process.corrections`

### Context skill (`coach.skillContext`)

Points Claude at files, symbols or the exact error. Whether a prompt names the file (@file or a path), the function, or pastes the error. Scored 0–100 by rules, only for prompts where it applies; the level (Learning, Practising, Proficient, Mastered) comes from your last 20 such prompts.

- **Formula:** mean skill score over the last 20 prompts it applies to
- **Source:** your prompts in Claude Code's transcripts, scored by Wit's rules
- **Unit:** score · **Better:** higher
- **Bands:** good ≥ 70, needs a look ≥ 55, else bad
- **Group:** Prompting
- **Related:** `coach.skillSpecificity`, `coach.promptScore`

### Success-check skill (`coach.skillSuccess`)

Says how to tell the work is done. Whether a prompt names a test or command, the expected result or a way to reproduce. Scored 0–100 by rules, only for prompts where it applies; the level (Learning, Practising, Proficient, Mastered) comes from your last 20 such prompts.

- **Formula:** mean skill score over the last 20 prompts it applies to
- **Source:** your prompts in Claude Code's transcripts, scored by Wit's rules
- **Unit:** score · **Better:** higher
- **Bands:** good ≥ 70, needs a look ≥ 55, else bad
- **Group:** Prompting
- **Related:** `coach.successCheckRate`, `coach.promptScore`

### Specificity skill (`coach.skillSpecificity`)

Names a concrete change and where it goes. Whether a prompt has a concrete verb and object rather than “fix it” or “make it better”. Scored 0–100 by rules, only for prompts where it applies; the level (Learning, Practising, Proficient, Mastered) comes from your last 20 such prompts.

- **Formula:** mean skill score over the last 20 prompts it applies to
- **Source:** your prompts in Claude Code's transcripts, scored by Wit's rules
- **Unit:** score · **Better:** higher
- **Bands:** good ≥ 70, needs a look ≥ 55, else bad
- **Group:** Prompting
- **Related:** `coach.skillContext`, `coach.promptScore`

### Scope skill (`coach.skillScope`)

Says what's in and out of bounds. Whether a prompt limits the change: “only touch X”, “don't change Y”, out-of-scope notes. Scored 0–100 by rules, only for prompts where it applies; the level (Learning, Practising, Proficient, Mastered) comes from your last 20 such prompts.

- **Formula:** mean skill score over the last 20 prompts it applies to
- **Source:** your prompts in Claude Code's transcripts, scored by Wit's rules
- **Unit:** score · **Better:** higher
- **Bands:** good ≥ 70, needs a look ≥ 55, else bad
- **Group:** Prompting
- **Related:** `coach.skillSpecificity`, `coach.promptScore`

### Examples skill (`coach.skillExamples`)

Shows the shape you want or states a preference. Whether a prompt points at an example to follow, shows code, or says “prefer A over B”. Scored 0–100 by rules, only for prompts where it applies; the level (Learning, Practising, Proficient, Mastered) comes from your last 20 such prompts.

- **Formula:** mean skill score over the last 20 prompts it applies to
- **Source:** your prompts in Claude Code's transcripts, scored by Wit's rules
- **Unit:** score · **Better:** higher
- **Bands:** good ≥ 70, needs a look ≥ 55, else bad
- **Group:** Prompting
- **Related:** `coach.skillContext`, `coach.promptScore`

### Fit skill (`coach.skillFit`)

Length suits the task, and needs no correction. Whether a prompt's length suits its task (no essay for a rename, no three words for a feature), less when the next message had to correct it. Scored 0–100 by rules, only for prompts where it applies; the level (Learning, Practising, Proficient, Mastered) comes from your last 20 such prompts.

- **Formula:** mean skill score over the last 20 prompts it applies to
- **Source:** your prompts in Claude Code's transcripts, scored by Wit's rules
- **Unit:** score · **Better:** higher
- **Bands:** good ≥ 70, needs a look ≥ 55, else bad
- **Group:** Prompting
- **Related:** `coach.promptScore`, `process.corrections`

### Model fit (`model.fit`)

Prompts handled by a model suited to the job. The share of your prompts in the last 14 days that ran on a model suited to how demanding they turned out to be, weighted by what each cost. It counts once 10 prompts are judged, shrunk toward 65 as if 5 average prompts had scored it.

- **Formula:** 100 × (cost of right-sized prompts + 65% of 5 average prompts) ÷ (cost of judged prompts + 5 average prompts)
- **Source:** the model, effort and tool calls of each reply in Claude Code's transcripts, priced at list prices
- **Unit:** score · **Better:** higher
- **Bands:** good ≥ 70, needs a look ≥ 50, else bad
- **Group:** Model fit
- **Related:** `model.avoidable`, `model.demand`, `model.underpowered`

### Task demand (`model.demand`)

How hard a prompt's task turned out to be. Light, Moderate, Heavy or Deep, worked out mostly from what happened: files edited, tool calls, folders, failed calls, test runs, agents started and output written, plus hard-problem words in the ask (architecture, race, migration, security). Light suits Haiku, Moderate Sonnet, Heavy Sonnet or Opus, Deep Opus.

- **Formula:** points from intent, files (Bash edits and git's view included), tool calls, folders, failures, test runs, agents and output → Light ≤ 1 < Moderate ≤ 4 < Heavy ≤ 8 < Deep by default; the cuts learn from your "this verdict is wrong" and corrected downgrades
- **Source:** the model, effort and tool calls of each reply in Claude Code's transcripts, priced at list prices
- **Unit:** status · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Model fit
- **Related:** `model.fit`, `cost.perTask`

### Underpowered prompts (`model.underpowered`)

Prompts where a weaker model struggled, with evidence. Prompts whose model was below what the task needed and that show it: the next prompt corrected it, three or more tool calls failed, or the same ask was redone on a stronger model. A hard task at low effort that struggled counts too.

- **Formula:** count of prompts with a correction next, 3+ failed tool calls or a redo on a stronger model, on a model below the task's ceiling
- **Source:** the model, effort and tool calls of each reply in Claude Code's transcripts, priced at list prices
- **Unit:** count · **Better:** lower
- **Bands:** –
- **Group:** Model fit
- **Related:** `model.fit`, `process.corrections`

## Improvements

### Recommendations (`discover.recommendations`)

Things to remove, keep, reconsider, switch to or try. The Catalogue's ranked suggestions: remove an idle tool, keep or reconsider one from its before/after verdict, switch products from a product comparison, or try a listing that meets a need found in this project. Ranked by value a month and evidence.

- **Formula:** count of recommendations
- **Source:** this project's store, what is set up here, and the catalog (local, plus the last scan)
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Catalogue and trials
- **Related:** `discover.value`, `discover.grade`, `trials.open`

### Value a month (`discover.value`)

What acting on the top recommendation is likely worth. Dollars a month, with a low–high range from the comparison's 90% interval, always marked ≈: it is what acting would change, never a bill. It counts only the prompts of the sessions compared (a tool's sessions since it arrived; the busiest product's, for a switch) and never exceeds what those sessions cost a month. With no interval, or nothing priced, it is not known yet, never a point estimate.

- **Formula:** min(Δ cost per prompt × the compared sessions' prompts a month, their spend a month)
- **Source:** the compare engine over this project's sessions
- **Unit:** usd · **Better:** higher
- **Bands:** –
- **Group:** Catalogue and trials
- **Related:** `discover.recommendations`, `discover.grade`

### Evidence grade (`discover.grade`)

How a recommendation is known: A measured here … D claims. A means measured here: a side-by-side comparison with at least 8 sessions and 10 tasks a side, the bar Practices use. B means tried here: thinner evidence, or before and after only, marked weaker evidence because the periods differ. C means widely used (reviewed, or many downloads and recent changes), D claims only, and low grades are shown muted.

- **Formula:** the best evidence available for the recommendation
- **Source:** the compare engine, trials and the catalog's signals
- **Unit:** status · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Catalogue and trials
- **Related:** `discover.trust`, `discover.value`

### Trust score (`discover.trust`)

How much a listing can be trusted, 0 to 100. The weighted share of trust checks a listing passes: reviewed before listing, publisher verified, fixed version, public source, open-source licence, changed in 6 months, not archived, runs locally, needs no secrets. An unknown counts as not passed.

- **Formula:** Σ weight of checks passed ÷ Σ weight of all checks × 100
- **Source:** the catalog's listings and, after a scan, the registries and GitHub
- **Unit:** score · **Better:** higher
- **Bands:** good ≥ 70, needs a look ≥ 40, else bad
- **Group:** Catalogue and trials
- **Related:** `discover.grade`

### Trials running (`trials.open`)

Tools you are trying, judged before and since. Open trials: you installed a suggested tool and Wit compares your sessions before and since it arrived. A trial is ready after 14 days or once each side has 5 sessions, then says keep, revert or inconclusive.

- **Formula:** count of trials not ended
- **Source:** Wit's trials file and this project's sessions
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Catalogue and trials
- **Related:** `discover.recommendations`, `compare.costPerPrompt`

### Trials finished (`trials.finished`)

Trials you ended, kept or reverted. Trials you ended by choosing keep or revert, each with the verdict it had when you chose. Shown as how many you kept and how many you reverted.

- **Formula:** count of ended trials, by keep and revert
- **Source:** Wit's trials file
- **Unit:** count · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Catalogue and trials
- **Related:** `trials.open`, `trials.lastVerdict`

### Sessions since (`trials.sessionsSince`)

The running trial's sessions since its tool arrived, of those needed. Sessions on this project since the trial's tool arrived. A verdict needs 5 on each side (before and since), or the trial's 14 days; past 5 it says how many beyond.

- **Formula:** sessions since the tool arrived, of the 5 needed
- **Source:** this project's sessions and Wit's timeline
- **Unit:** count · **Better:** higher
- **Bands:** –
- **Group:** Catalogue and trials
- **Related:** `trials.open`, `trials.finished`

### Last trial's verdict (`trials.lastVerdict`)

What you chose for the trial you ended last, and why. Kept or reverted, for the trial ended most recently, with the day you ended it and the headline of its comparison then. It shows that a change you tried was judged on its figures, beside the guardrails that say nothing got worse.

- **Formula:** the decision of the trial with the latest end
- **Source:** Wit's trials file
- **Unit:** status · **Better:** neither (read in context)
- **Bands:** –
- **Group:** Catalogue and trials
- **Related:** `trials.finished`, `guardrails.ok`

### Needs (`discover.needs`)

What this project could use, found in its files and sessions. Gaps found in this project: languages read without a language server, test-first below its target, low cache use, standing context re-read, services it depends on. Each lists how many catalogue listings fit it.

- **Formula:** count of needs found
- **Source:** this project's files and sessions
- **Unit:** count · **Better:** lower
- **Bands:** –
- **Group:** Catalogue and trials
- **Related:** `discover.recommendations`, `discover.lastScan`

### Last scan (`discover.lastScan`)

How long ago the registries were scanned, and the candidates found. Hours since Wit last read the registries (the MCP registry, npm, GitHub) for listings that fit this project's needs; never until you scan. The candidates are the listings the scan kept.

- **Formula:** now − the catalog's fetch time
- **Source:** the cached catalog in Wit's data folder
- **Unit:** hours · **Better:** lower
- **Bands:** –
- **Group:** Catalogue and trials
- **Related:** `discover.needs`, `discover.recommendations`

### Cost per prompt (`compare.costPerPrompt`)

Dollars per prompt, compared between two sets of sessions. Each side's priced cost divided by its prompts, compared with a 90% bootstrap interval. A difference counts only when the interval clears zero and it is at least 5% of the first side; otherwise it is no difference or too early.

- **Formula:** Σ cost ÷ Σ prompts per side; B − A with a 90% interval
- **Source:** the compare engine over this project's sessions
- **Unit:** usd · **Better:** lower
- **Bands:** –
- **Group:** Compare
- **Related:** `compare.tokensPerPrompt`, `cost.perTask`

### Tokens per prompt (`compare.tokensPerPrompt`)

Tokens per prompt, compared between two sets of sessions. Each side's input, output and cached tokens divided by its prompts, compared with a 90% bootstrap interval and the same rules as cost per prompt.

- **Formula:** Σ tokens ÷ Σ prompts per side; B − A with a 90% interval
- **Source:** the compare engine over this project's sessions
- **Unit:** tokens · **Better:** lower
- **Bands:** –
- **Group:** Compare
- **Related:** `compare.costPerPrompt`

### Input served from cache (`compare.cacheHit`)

Share of input read from cache, compared. Each side's cached input over all input. As a rate, a difference counts only when it is at least 2 points and its 90% interval clears zero.

- **Formula:** Σ cached ÷ Σ input per side; B − A with a 90% interval
- **Source:** the compare engine over this project's sessions
- **Unit:** percent · **Better:** higher
- **Bands:** –
- **Group:** Compare
- **Related:** `tokens.cacheHitRate`, `compare.costPerPrompt`

### Tool calls that fail (`compare.toolErrors`)

Share of tool calls that errored, compared. Each side's failed tool calls over tool calls that finished. As a rate, a difference counts only when it is at least 2 points and its 90% interval clears zero.

- **Formula:** Σ failed calls ÷ Σ calls that finished per side; B − A with a 90% interval
- **Source:** the compare engine over this project's sessions
- **Unit:** percent · **Better:** lower
- **Bands:** –
- **Group:** Compare
- **Related:** `compare.costPerPrompt`
