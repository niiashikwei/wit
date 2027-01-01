/**
 * The metric definitions registry: one entry for every number Wit shows (dashboard tiles and
 * charts, API and MCP tool outputs, the statusline and savings). The dashboard's tooltips, the
 * glossary (docs/glossary.md, generated), the `wit_definitions` tool and the health scorecard's
 * thresholds all read from here, so a metric's meaning and bands are written down once.
 */

/** Which way is better: more, less, or neither (a count to read in context). */
                                                       
/** The dashboard view a metric lives in (Quality is now the Code tab's Tests View, UI-34, and Flow its Delivery View, FLOW-14). */
                                                                                         
/** The View a metric lives on, when not its view's default: Code's Tests or Delivery (Flow's metrics since 2.16, FLOW-14; else the Map), Practices' Tools, Products or Machine (else By practice, 2.16). */
                                                                          
                                                                                                                                             

/**
 * Bands: `good`/`ok` thresholds (good when at or past `good`, needs a look up to `ok`, bad beyond,
 * in the metric's direction), or the four DORA bands (elite/high/medium thresholds).
 */
                                                                                                   

                             
             
               
                                          
                
                                                      
                     
                  
                                
                 
             
                       
                
                                                                    
                    
             
                                                                 
            
                
 

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

const TRANSCRIPTS = "Claude Code's session transcripts";
const GIT = "the project's git history";
const REPORTS = "test and coverage reports your test runs leave";
const GH = "GitHub Actions through the gh CLI (when turned on)";
const HOOKLOG = "Wit's hook timing and decision logs, else the transcripts";
const PS = "process samples from ps and the operating system";
const PROMPTS = "your prompts in Claude Code's transcripts, scored by Wit's rules";
const PRACTICES = "the practice switches, the arms recorded per session (practices/arms.jsonl) and each task's edits, test runs and reads in Claude Code's transcripts";
const ROUTER = "the log of each routing decision (router/route-prompt.py) and each prompt's cost in Claude Code's transcripts";
const MODELS = "the model, effort and tool calls of each reply in Claude Code's transcripts, priced at list prices";

                                                       
const group = (view      , name        , entries                       , pic      )               =>
  Object.entries(entries).map(([id, e]) => ({ id, ...e, view, ...(pic ? { pic } : {}), group: name }));

export const DEFINITIONS               = [
  ...group("overview", "Health", {
    "health.score": {
      name: "Health score", short: "One number for how well every delivery stage is doing.",
      definition: "Each delivery stage (plan, code, review, test, build, deploy, operate, AI efficiency) is graded good, needs a look or bad by its worst metric. The score averages the graded stages.",
      formula: "100 × (good stages + 0.5 × needs-a-look stages) ÷ graded stages", source: "every other metric on the scorecard",
      unit: "score", direction: "higher", bands: { good: 80, ok: 50 }, related: ["dora.deployFrequency", "coverage.lines", "tokens.cacheHitRate"],
    },
    "improvements.score": {
      name: "Improvement score", short: "How worthwhile a suggested fix is, for the effort.",
      definition: "Ranks the improvement backlog. Time it saves each week, weighted by how sure Wit is, divided by the effort and how risky the change is.",
      formula: "minutes saved a week × confidence ÷ (effort hours × (1 + change risk))", source: "Wit's improvement rules over the last 7 days",
      unit: "score", direction: "higher", related: ["improvements.minutesPerWeek", "experiments.verdict"],
    },
    "improvements.minutesPerWeek": {
      name: "Minutes saved a week", short: "Time a suggested fix would give back each week.",
      definition: "An estimate of the time an improvement would save once made, with 30 minutes added for each point of risk it removes.",
      formula: "rule-specific estimate + 30 × risk removed", source: "Wit's improvement rules",
      unit: "minutes", direction: "higher", related: ["improvements.score"],
    },
  }),
  ...group("overview", "Briefing", {
    "briefing.critical": {
      name: "Needs you now", short: "Briefing items that rank critical, before any dollar figure.",
      definition: "An item is critical when one of five rules applies, in this order: a session waiting on you, failing on main (CI or local tests), a guardrail broken at HEAD, a missed target from your goals file, a bad health stage. Critical items rank first, by rule, whatever they are worth.",
      formula: "count of items under the 5 critical rules", source: "wit_briefing: Right now, CI on main, local test reports, guardrails, your goals file and Health",
      unit: "count", direction: "lower", bands: { good: 0, ok: 0 }, related: ["status.waiting", "health.score", "briefing.flagged"],
    },
    "briefing.flagged": {
      name: "Also flagged", short: "Unpriced items banded warn or bad: below the cards, or among them.",
      definition: "Items the briefing can't put a dollar figure on (a risky file, the change failure rate, rising spend) whose band is needs a look or bad: the Also flagged strip below the top 5 cards (up to 3, one per page), and any that is already one of the cards, as when nothing is critical. They rank after every priced item, by band, then how sure.",
      formula: "the Also flagged strip's items + the unpriced items banded warn or bad among the top 5", source: "wit_briefing: Code's scan, DORA, spend and the other unpriced sources",
      unit: "count", direction: "lower", bands: { good: 0, ok: 3 }, related: ["briefing.critical", "code.changeRisk", "dora.changeFailureRate"],
    },
    "briefing.valueUsdMonth": {
      name: "Value a month, expected", short: "What the priced changes are worth a month, weighted by odds.",
      definition: "Each priced change's worth a month (minutes a week × 4.33 ÷ 60 × your hourly rate, $100/h by default, or tokens' dollars a week × 4.33) times how sure it is: the item's own odds, else its evidence grade (A 0.9 · B 0.7 · C 0.4 · D 0.2), else 0.5 when the odds are unknown. Critical items and the Keep are in no sum. Switches away from the busiest product are priced on the same prompts, so only the one worth most is counted.",
      formula: "Σ (low + high) ÷ 2 × confidence, per month (× 4.33 weeks)", source: "wit_briefing: Improvements' rules, actions and the Catalogue's recommendations, each in its own window",
      unit: "usd", direction: "neutral", related: ["improvements.minutesPerWeek", "cost.estimated", "briefing.critical"],
    },
  }),
  ...group("overview", "Right now", {
    "status.waiting": {
      name: "Waiting on you", short: "Questions, plans and go-aheads sessions need you to answer.",
      definition: "The newest unanswered ask in each session, plus sessions whose API calls are failing. Work in those sessions is stopped until you respond.",
      formula: "count of open asks", source: TRANSCRIPTS,
      unit: "count", direction: "lower", related: ["wait.total", "status.running"],
    },
    "status.running": {
      name: "Running now", short: "Background commands, agents, monitors and CI still in progress.",
      definition: "Work started to run on its own that hasn't finished. Each is overdue once it passes the 90th percentile of earlier runs of the same kind.",
      formula: "count of unfinished background tasks", source: `${TRANSCRIPTS} and ${GH}`,
      unit: "count", direction: "neutral", related: ["status.finished", "pipeline.failRate"],
    },
    "status.sessionsWorking": {
      name: "Sessions working", short: "Sessions active in the last day that are busy now.",
      definition: "Sessions seen in the last day whose state is working, as opposed to waiting on you or idle.",
      formula: "count of sessions in the working state", source: TRANSCRIPTS,
      unit: "count", direction: "neutral", related: ["status.waiting"],
    },
    "status.finished": {
      name: "Finished lately", short: "Background work that finished in the last six hours.",
      definition: "Background work that completed, failed or was stopped in the last six hours.",
      formula: "count of tasks ended in the last 6 hours", source: TRANSCRIPTS,
      unit: "count", direction: "neutral", related: ["status.running"],
    },
  }),
  ...group("code", "Delivery (DORA)", {
    "dora.deployFrequency": {
      name: "Deploy frequency", short: "How often changes reach production.",
      definition: "Deploys per week over the range. DORA (DevOps Research and Assessment) rates it elite at daily or more. A deploy is each change landing on main, a release tag, a GitHub deployment or workflow, as configured.",
      formula: "deploys ÷ days in range (shown per week)", source: `${GIT}, or ${GH}`,
      unit: "per week", direction: "higher", bands: { elite: 1, high: 1 / 7, medium: 1 / 30 }, related: ["dora.leadTime", "dora.deploys", "cost.perDeploy"],
    },
    "dora.leadTime": {
      name: "Lead time for changes", short: "How long a commit takes to reach a deploy.",
      definition: "The median time from a commit being written to the deploy that shipped it. Shorter means work reaches users sooner.",
      formula: "median(deploy time − commit author time)", source: GIT,
      unit: "ms", direction: "lower", bands: { elite: DAY, high: WEEK, medium: 30 * DAY }, related: ["ci.medianRun", "review.prShare", "wait.total"],
    },
    "dora.changeFailureRate": {
      name: "Change failure rate", short: "Share of deploys that needed a fix afterwards.",
      definition: "A deploy fails when a revert, hotfix or rollback, a failed status, or an incident follows it within the failure window.",
      formula: "failed deploys ÷ deploys", source: `${GIT}, or ${GH}`,
      unit: "percent", direction: "lower", bands: { elite: 0.05, high: 0.1, medium: 0.15 }, related: ["dora.timeToRestore", "tests.failingShare", "coverage.changedCode"],
    },
    "dora.timeToRestore": {
      name: "Time to restore", short: "How long a broken deploy takes to fix.",
      definition: "The median time from a failed deploy to the deploy that fixed it.",
      formula: "median(fixing deploy time − failed deploy time)", source: `${GIT}, or ${GH}`,
      unit: "ms", direction: "lower", bands: { elite: HOUR, high: DAY, medium: WEEK }, related: ["dora.changeFailureRate", "ci.medianRun"],
    },
    "dora.deploys": {
      name: "Deploys", short: "Number of deploys in the range.",
      definition: "How many deploys the configured deploy rule found in the range.",
      formula: "count of deploys", source: `${GIT}, or ${GH}`,
      unit: "count", direction: "neutral", related: ["dora.deployFrequency"],
    },
    "cost.perDeploy": {
      name: "Claude cost per deploy", short: "What Claude cost for each deploy shipped.",
      definition: "The estimated cost of the priced usage in the range divided by its deploys; none when there were no deploys or nothing was priced. Tokens with no price are counted apart, never as $0.",
      formula: "estimated cost in range ÷ deploys", source: `${TRANSCRIPTS} and ${GIT}`,
      unit: "usd", direction: "lower", related: ["cost.estimated", "dora.deployFrequency"],
    },
    "review.prShare": {
      name: "Changes landed by merge or PR", short: "Share of changes that reached main through a merge or pull request.",
      definition: "Landings on main that came through a merge commit or a squash-merged pull request. Commits landed within ten minutes of each other count as one landing.",
      formula: "landings via merge or PR ÷ landings", source: GIT,
      unit: "percent", direction: "higher", bands: { good: 0.8, ok: 0.4 }, related: ["review.agentApproval", "dora.leadTime"],
    },
    "review.agentApproval": {
      name: "Landings approved by a review agent", short: "Share of landings a review agent approved.",
      definition: "Approvals from review agents (agent types with \"review\" in the name) over landings on main, capped at all of them.",
      formula: "min(1, review-agent approvals ÷ landings)", source: `${TRANSCRIPTS} and ${GIT}`,
      unit: "percent", direction: "higher", bands: { good: 0.8, ok: 0.4 }, related: ["review.prShare", "reviewers.catchRate"],
    },
    "review.landedReviewed": {
      name: "Landings reviewed by either route", short: "Share of landings reviewed through a PR or a review agent.",
      definition: "A landing on main (commits landed within ten minutes of each other count as one) is reviewed when a merge commit or squash-merged pull request brought it, or when a review agent (an agent type with \"review\" or \"practice-\" in the name) approved after the previous landing and up to this one. The Review stage is graded on this alone.",
      formula: "landings via merge or PR, or approved by a review agent since the previous landing ÷ landings", source: `${TRANSCRIPTS} and ${GIT}`,
      unit: "percent", direction: "higher", bands: { good: 0.8, ok: 0.4 }, related: ["review.prShare", "review.agentApproval", "reviewers.catchRate"],
    },
  }, "delivery"),
  ...group("code", "CI", {
    "ci.passRate": {
      name: "CI runs passing", short: "Share of CI runs that succeeded.",
      definition: "Finished GitHub Actions runs that passed, out of all finished runs in the range.",
      formula: "successful runs ÷ finished runs", source: GH,
      unit: "percent", direction: "higher", bands: { good: 0.9, ok: 0.75 }, related: ["ci.medianRun", "tests.flaky"],
    },
    "ci.medianRun": {
      name: "Median CI run", short: "Typical time a CI run takes from start to finish.",
      definition: "The median wall-clock time of finished CI runs in the range.",
      formula: "median(run end − run start)", source: GH,
      unit: "ms", direction: "lower", related: ["ci.criticalPath", "ci.bottleneckShare"],
    },
    "ci.runs": {
      name: "CI runs", short: "Number of finished CI runs (with their jobs read).",
      definition: "Finished GitHub Actions run attempts in the range; on the critical-path panel, those whose jobs Wit has read.",
      formula: "count of finished run attempts", source: GH,
      unit: "count", direction: "neutral", related: ["ci.passRate"],
    },
    "ci.buildDuration": {
      name: "Build duration", short: "Typical time a green build on the main branch takes.",
      definition: "The median wall-clock time of the main branch's successful CI runs in the range, each run counted once at its latest attempt. Ten minutes or less keeps the feedback loop short.",
      formula: "median(run end − run start) over green main-branch runs", source: GH,
      unit: "ms", direction: "lower", bands: { good: 600_000, ok: 600_000 }, related: ["ci.buildSuccess", "ci.medianRun"],
    },
    "ci.buildSuccess": {
      name: "Build success", short: "Share of main-branch builds that finished green.",
      definition: "Finished CI runs on the main branch that succeeded, each run counted once at its latest attempt so a rerun doesn't hide the failure before it. A red main branch blocks everyone.",
      formula: "green main-branch runs ÷ finished main-branch runs", source: GH,
      unit: "percent", direction: "higher", bands: { good: 0.98, ok: 0.95 }, related: ["ci.buildDuration", "ci.passRate"],
    },
    "git.commitsToMain": {
      name: "Commits to main", short: "Commits landing on the main branch a week.",
      definition: "Commits on the main branch's first-parent line in the range, a week. Frequent small commits to main are a sign of continuous integration; read it as a trend.",
      formula: "commits landing on main ÷ weeks in range", source: GIT,
      unit: "count", direction: "neutral", related: ["ci.buildSuccess", "dora.deployFrequency"],
    },
    "ci.criticalPath": {
      name: "Median critical path", short: "Typical time someone actually waited on CI.",
      definition: "A run's critical path is the chain of jobs someone waited on: from the last job to finish, back through the job that finished just before each one started. Waits for a runner count as queue time.",
      formula: "median critical-path length over run attempts", source: GH,
      unit: "ms", direction: "lower", related: ["ci.bottleneckShare", "ci.stageMinutes"],
    },
    "ci.bottleneckShare": {
      name: "Bottleneck share", short: "How much of the CI wait one stage takes.",
      definition: "Each CI stage (install, build, lint, unit tests and so on) ranked by critical-path minutes a week, with its share of the critical path and whether it is rising or falling.",
      formula: "stage critical-path minutes ÷ all critical-path minutes", source: GH,
      unit: "percent", direction: "lower", related: ["tests.slowest", "ci.stageMinutes", "improvements.score"],
    },
    "ci.stageMinutes": {
      name: "Stage minutes (heat map)", short: "Critical-path minutes each CI stage took per day or week.",
      definition: "A grid of CI stages by day (or week), each cell the minutes that stage spent on the critical path.",
      formula: "sum of stage critical-path time per period", source: GH,
      unit: "minutes", direction: "lower", related: ["ci.bottleneckShare"],
    },
  }, "delivery"),
  ...group("code", "Local pipeline and waiting", {
    "pipeline.runs": {
      name: "Background runs", short: "Commands Claude ran on its own in the background.",
      definition: "Background shell commands in the range that run a step (a script or tool), not ones that only wait or look.",
      formula: "count of background step runs", source: TRANSCRIPTS,
      unit: "count", direction: "neutral", related: ["pipeline.failRate"],
    },
    "pipeline.failRate": {
      name: "Runs failing", short: "Share of background runs that failed.",
      definition: "Background runs that failed, out of those that finished. Runs stopped by hand count as neither.",
      formula: "failed runs ÷ (runs − stopped)", source: TRANSCRIPTS,
      unit: "percent", direction: "lower", bands: { good: 0.05, ok: 0.15 }, related: ["pipeline.lostTime", "tests.flaky"],
    },
    "pipeline.lostTime": {
      name: "Time in failed runs", short: "Time spent on background runs that had to be redone.",
      definition: "The total time failed background runs took.",
      formula: "sum of failed run durations", source: TRANSCRIPTS,
      unit: "ms", direction: "lower", related: ["pipeline.failRate"],
    },
    "wait.total": {
      name: "Sessions waited on you", short: "Total time sessions sat stopped waiting for your answer.",
      definition: "Each blocking ask (a question or plan until answered, a go-ahead until your next prompt) adds the time the session waited.",
      formula: "sum of blocking-ask waits", source: TRANSCRIPTS,
      unit: "ms", direction: "lower", related: ["wait.p50", "status.waiting"],
    },
    "wait.p50": {
      name: "Usual time to answer", short: "Median time you took to answer a blocking ask.",
      definition: "The median wait over blocking asks; the 90th percentile shows the slowest tenth.",
      formula: "median(blocking-ask wait)", source: TRANSCRIPTS,
      unit: "ms", direction: "lower", bands: { good: 15 * 60_000, ok: 15 * 60_000 }, related: ["wait.total"],
    },
    "hooks.waitPerPrompt": {
      name: "Hooks hold each prompt", short: "Time hooks make you wait, per prompt.",
      definition: "Time spent in hooks that block work (before prompts, before tool calls, permission requests and turn ends), divided by prompts.",
      formula: "blocking hook time ÷ prompts", source: HOOKLOG,
      unit: "ms", direction: "lower", bands: { good: 10_000, ok: 30_000 }, related: ["hooks.p95", "levers.hotHooks"],
    },
  }, "delivery"),
  ...group("code", "Tests", {
    "tests.count": {
      name: "Tests", short: "Tests found in the source code.",
      definition: "Every test Wit finds in the project's source, joined with its latest result where a report has one.",
      formula: "count of discovered tests", source: `the project's source and ${REPORTS}`,
      unit: "count", direction: "neutral", related: ["tests.failingShare", "coverage.lines", "tests.pyramidShape"],
    },
    "tests.failingShare": {
      name: "Failing tests", short: "Share of run tests whose latest result is a failure.",
      definition: "Tests that failed out of tests that ran (passed or failed). Tests that never ran don't count.",
      formula: "failed ÷ (passed + failed)", source: REPORTS,
      unit: "percent", direction: "lower", bands: { good: 0, ok: 0.05 }, related: ["tests.flaky", "ci.passRate"],
    },
    "tests.flaky": {
      name: "Flaky tests", short: "Tests that both passed and failed on the same code.",
      definition: "A test is flaky when it passed and failed on the same commit and working tree; without commit information, when it had more than one outcome. Skips don't count.",
      formula: "count of tests with mixed outcomes on one commit", source: REPORTS,
      unit: "count", direction: "lower", bands: { good: 0, ok: 3 }, related: ["tests.failingShare", "ci.passRate", "pipeline.failRate"],
    },
    "tests.slowest": {
      name: "Slowest tests", short: "The tests that take longest to run.",
      definition: "The ten tests with the longest latest run time. They are usually what to speed up first when the test stage is a CI bottleneck.",
      formula: "top 10 by duration", source: REPORTS,
      unit: "ms", direction: "lower", related: ["tests.flaky", "tests.duration", "ci.bottleneckShare"],
    },
    "tests.duration": {
      name: "Test time", short: "Total time the latest test results took.",
      definition: "The sum of the latest run time of every test at this level of the pyramid.",
      formula: "sum of test durations", source: REPORTS,
      unit: "ms", direction: "lower", related: ["tests.slowest"],
    },
    "tests.pyramidShape": {
      name: "Pyramid shape", short: "Whether unit tests outnumber slower integration and end-to-end tests.",
      definition: "A healthy testing pyramid has many fast unit tests and fewer integration and end-to-end tests. Inverted means the slow layers dominate.",
      formula: "unit tests ≥ integration + end-to-end tests", source: "the project's source",
      unit: "status", direction: "neutral", related: ["tests.count", "tests.duration"],
    },
    "tests.ratio": {
      name: "Test lines per code line", short: "Test code added for each line of product code.",
      definition: "Lines added to test files divided by lines added to other source files, generated files left out; also shown for AI co-authored commits alone.",
      formula: "test lines added ÷ source lines added", source: GIT,
      unit: "ratio", direction: "higher", related: ["coverage.changedCode", "ai.commitShare"],
    },
    "guardrails.ok": {
      name: "Guardrails", short: "Whether coverage and test count held, and no test was weakened.",
      definition: "Fails when line or branch coverage drops more than 0.1 points, the test count falls (beyond declared duplicates), or a diff skips a test or removes an assertion.",
      formula: "all guardrail checks pass", source: `${REPORTS} history and the diff given`,
      unit: "status", direction: "higher", related: ["coverage.lines", "tests.count", "experiments.verdict"],
    },
  }, "tests"),
  ...group("code", "Test coverage", {
    "coverage.lines": {
      name: "Test coverage (lines)", short: "Share of code lines your tests run.",
      definition: "Lines executed by the test suite out of all measurable lines, from the newest coverage report. This is test coverage, not setup coverage.",
      formula: "lines hit ÷ lines measured", source: REPORTS,
      unit: "percent", direction: "higher", bands: { good: 0.8, ok: 0.6 }, related: ["coverage.branches", "coverage.changedCode", "tests.count"],
    },
    "coverage.branches": {
      name: "Test coverage (branches)", short: "Share of code branches (if/else paths) your tests take.",
      definition: "Decision branches taken by the tests out of all branches measured.",
      formula: "branches hit ÷ branches measured", source: REPORTS,
      unit: "percent", direction: "higher", related: ["coverage.lines"],
    },
    "coverage.changedCode": {
      name: "Changed code covered", short: "Test coverage of the files changed recently.",
      definition: "Line coverage over the files changed in the range (generated files left out), so new work is judged on its own.",
      formula: "lines hit ÷ lines measured, over changed files", source: `${GIT} and ${REPORTS}`,
      unit: "percent", direction: "higher", bands: { good: 0.8, ok: 0.6 }, related: ["coverage.lines", "ai.rework"],
    },
    "code.patchCoverage": {
      name: "Patch coverage", short: "Share of lines changed in the range that tests cover.",
      definition: "Lines added to source files in the range, each taken as covered at its file's line rate in the newest coverage report, so an estimate. Empty, not zero, when there is no report or it measures none of the changed files. The bands are provisional defaults.",
      formula: "Σ (lines added × the file's lines hit ÷ its lines measured) ÷ lines added, over changed files the report measures", source: `${GIT} and ${REPORTS}`,
      unit: "percent", direction: "higher", bands: { good: 0.8, ok: 0.6 }, related: ["coverage.changedCode", "coverage.lines", "code.hotspots"],
    },
  }, "tests"),
  ...group("code", "Code structure", {
    "arch.modules": {
      name: "Modules", short: "Folders the code is grouped into for the Code view.",
      definition: "The folders at the depth below the common source root that gives 4 to 15 of them, or the depth set as architecture.depth in .claude/wit.json. Each sums its files' size, functions, symbols, churn, coverage and hotspots.",
      formula: "distinct folders cut to the module depth, over scanned files", source: "Wit's scan of the tracked source (approximate)",
      unit: "count", direction: "neutral", related: ["arch.instability", "arch.cycles", "code.hotspots"],
    },
    "history.flagsHeld": {
      name: "Flags held", short: "Flags a section held at the range's start and at its end.",
      definition: "In History, each section (Architecture, Design, Tests, API, Data, Infra) counts the flags its families held at A and at B: cycles, layer breaks, complexity, hubs, coupling and test flags, or for API, Data and Infra the files of that kind. Read with the flags introduced, worse and fixed in between, it says whether the range left the code better or worse.",
      formula: "flags whose lifetime holds at A (and at B), per section; API, Data, Infra: files of the class", source: `${GIT}, folded commit by commit (History)`,
      unit: "count", direction: "lower", related: ["history.regressions", "arch.cycles"],
    },
    "history.regressions": {
      name: "Regressions in a range", short: "Flags introduced, reintroduced or made worse in the range.",
      definition: "The flags History classes as introduced (first held after A), reintroduced (held again after a fix in the range) or worse (a higher severity at B than at A), each blamed on the commit that brought it. Fewer is better; compare with the flags fixed in the same range.",
      formula: "count of range flags whose class is introduced, reintroduced or worse", source: `${GIT}, folded commit by commit (History)`,
      unit: "count", direction: "lower", bands: { good: 0, ok: 3 }, related: ["history.flagsHeld", "arch.cycles", "code.complexity"],
    },
    "arch.cycles": {
      name: "Import cycles", short: "Groups of modules or files that import one another in a loop.",
      definition: "Strongly connected components of the import graph with more than one member, or a file importing itself. Code in a cycle can't be changed, tested or reused apart. Any cycle needs attention.",
      formula: "strongly connected components (Tarjan) of more than one node, plus self-imports", source: "imports in Wit's scan of the tracked source (approximate)",
      unit: "count", direction: "lower", bands: { good: 0, ok: 0 }, related: ["arch.modules", "arch.ruleBreaks", "arch.instability"],
    },
    "arch.ruleBreaks": {
      name: "Layering rule breaks", short: "Imports the architecture rules in .claude/wit.json forbid.",
      definition: "Each import from a file matching a rule's from glob into a file matching its mustNot glob. With no rules there are none: Wit never guesses your layers.",
      formula: "resolved imports matching a rule's from and mustNot globs", source: "imports in Wit's scan and the rules in .claude/wit.json",
      unit: "count", direction: "lower", bands: { good: 0, ok: 0 }, related: ["arch.cycles", "arch.modules"],
    },
    "arch.hubs": {
      name: "Hub files", short: "Files many others import that also import many.",
      definition: "Source files with at least 5 distinct files importing them and at least 5 they import. A change to a hub reaches far, so a hub under 50% line coverage or that is a hotspot needs a look.",
      formula: "source files with fan-in ≥ 5 and fan-out ≥ 5 (distinct files; tests left out)", source: "imports in Wit's scan of the tracked source (approximate)",
      unit: "count", direction: "neutral", related: ["arch.instability", "code.hotspots", "coverage.lines"],
    },
    "arch.orphans": {
      name: "Orphan files", short: "Source files nothing imports that aren't entry points.",
      definition: "Source files no other file imports that are not entry points (main, index, cli, server, app or mod files, package.json main, bin or exports, Go main packages, files under bin/ or scripts/). Each is unused, or loaded in a way the scan can't see.",
      formula: "source files with fan-in 0, entry points and tests left out", source: "imports in Wit's scan and the project's package.json",
      unit: "count", direction: "lower", related: ["arch.hubs", "arch.modules"],
    },
    "arch.instability": {
      name: "Instability", short: "How much a module leans on others rather than others on it.",
      definition: "The share of a module's dependencies that go out: 0 when only others import it (stable, costly to change), 1 when it only imports others (free to change). Empty when it has neither.",
      formula: "fan-out ÷ (fan-in + fan-out)", source: "imports in Wit's scan of the tracked source (approximate)",
      unit: "ratio", direction: "lower", bands: { good: 0.2, ok: 0.4 }, related: ["arch.modules", "arch.coupling", "arch.hubs", "arch.cycles"],
    },
    "arch.coupling": {
      name: "Coupling", short: "Links the typical source file has to other files.",
      definition: "For each source file, the files that import it plus the files it imports; shown as the median over source files, and as a share of the other files. Best read as a trend: rising coupling means changes spread further.",
      formula: "median over source files of (dependents + dependencies)", source: "imports in Wit's scan of the tracked source (approximate)",
      unit: "count", direction: "neutral", related: ["arch.instability", "arch.hubs"],
    },
    "arch.externals": {
      name: "External packages", short: "Outside packages the code imports, with how many files use each.",
      definition: "Imports that resolve to no file in the repository, by package name (a scoped name, the first path part, or the top Python module), with the number of distinct files importing each.",
      formula: "distinct importing files per external package", source: "imports in Wit's scan of the tracked source (approximate)",
      unit: "count", direction: "neutral", related: ["arch.modules", "arch.orphans"],
    },
  }),
  ...group("code", "Code metrics", {
    "tests.testedness": {
      name: "Testedness", short: "Assertions in the tests for every hundred lines of source.",
      definition: "Assertion calls counted in test files (assert, expect, should and each language's equivalents) per hundred lines of source code. Coverage says which lines ran; this says how much the tests check. Set a floor for the team rather than a target.",
      formula: "assertions in test files ÷ source lines of code × 100", source: "Wit's scan of the tracked source (approximate)",
      unit: "count", direction: "neutral", related: ["coverage.lines", "tests.count"],
    },
    "code.changeRisk": {
      name: "Change risk (CRAP)", short: "Share of covered files with a function risky to change.",
      definition: "The CRAP score (Change Risk Anti-Patterns) of a function is its cyclomatic complexity squared times the share of its file's lines no test covers, cubed, plus its complexity: complex code without tests scores high. A file scores its worst function; at 30 or more it is risky to change. Files the coverage report doesn't measure are left out.",
      formula: "files with max(cyclomatic² × (1 − line coverage)³ + cyclomatic) ≥ 30 ÷ files the report measures", source: "Wit's scan of the tracked source and the coverage report",
      unit: "percent", direction: "lower", bands: { good: 0.05, ok: 0.1 }, related: ["code.complexity", "coverage.lines", "code.hotspots"],
    },
    "code.cohesion": {
      name: "Cohesion", short: "How much a class's methods work on the same data.",
      definition: "Two methods of a class are connected when they use the same field or one calls the other. Cohesion is the connected pairs out of every pair of methods, summed over classes with two or more methods: low cohesion suggests a class doing several jobs. Read from tokens, so approximate.",
      formula: "connected method pairs ÷ method pairs", source: "Wit's scan of the tracked source (approximate)",
      unit: "percent", direction: "higher", bands: { good: 0.7, ok: 0.4 }, related: ["code.size", "code.maintainability"],
    },
    "code.cognitive": {
      name: "Hard-to-follow functions", short: "Share of functions with cognitive complexity over 15.",
      definition: "Cognitive complexity scores how hard a function is to read: each break in the flow (if, loop, catch, jump) adds one, plus one for each level it is nested in, so deep nesting costs more than a flat list. Shown as the share of source functions over 15, the threshold SonarSource uses; tests are left out.",
      formula: "functions with cognitive complexity > 15 ÷ functions scanned", source: "Wit's scan of the tracked source (approximate)",
      unit: "percent", direction: "lower", bands: { good: 0.05, ok: 0.1 }, related: ["code.complexity", "code.nesting", "code.maintainability"],
    },
    "code.nesting": {
      name: "Deeply nested functions", short: "Share of functions nested more than four levels deep.",
      definition: "The deepest level of blocks inside a function (loops, conditions, callbacks). Past four levels, a reader has to hold too much in mind at once. Tests are left out; the bands are provisional defaults.",
      formula: "functions with nesting depth > 4 ÷ functions scanned", source: "Wit's scan of the tracked source (approximate)",
      unit: "percent", direction: "lower", bands: { good: 0.05, ok: 0.1 }, related: ["code.cognitive", "code.complexity"],
    },
    "code.maintainability": {
      name: "Maintainability index", short: "How easy the code is to maintain, 0 to 100.",
      definition: "The maintainability index combines a function's Halstead volume (how many operators and operands it uses), its cyclomatic complexity and its lines of code into one score, here in the 0 to 100 form Visual Studio uses. Wit averages it over source functions weighted by their lines; 20 or more is good, 10 to 19 moderate and under 10 hard to maintain.",
      formula: "per function max(0, (171 − 5.2·ln(Halstead volume) − 0.23·cyclomatic − 16.2·ln(lines)) × 100 ÷ 171), mean weighted by lines", source: "Wit's scan of the tracked source (approximate)",
      unit: "score", direction: "higher", bands: { good: 20, ok: 10 }, related: ["code.complexity", "code.cognitive", "code.duplication"],
    },
    "code.duplication": {
      name: "Duplicated code", short: "Share of code lines repeated elsewhere in the code.",
      definition: "Runs of 50 or more tokens that appear more than once, in one file or across files, with names and literals ignored so renamed copies count. Shown as the share of source code lines inside such runs, with the copies listed; tests are left out. Copies have to be fixed twice and drift apart.",
      formula: "lines inside repeated 50-token runs (fingerprinted by winnowing) ÷ code lines", source: "Wit's scan of the tracked source (approximate)",
      unit: "percent", direction: "lower", bands: { good: 0.03, ok: 0.1 }, related: ["code.maintainability", "code.size"],
    },
    "code.size": {
      name: "Code size", short: "Lines of code, files and functions in the source.",
      definition: "Lines that hold code (not blank, not only a comment) in the scanned source files, with the number of files and functions. Tests and skipped files are left out. Size alone isn't good or bad, but it sets the scale for every other number.",
      formula: "Σ code lines, count of files and of functions, over scanned source files", source: "Wit's scan of the tracked source (approximate)",
      unit: "count", direction: "neutral", related: ["code.duplication", "arch.modules"],
    },
    "code.churn": {
      name: "Code churn", short: "Source lines added and deleted a week in the range.",
      definition: "Lines added plus lines deleted in source files by the commits in the range, divided by its weeks; tests and generated files are left out. High churn in complex code predicts defects, so read it with the hotspots.",
      formula: "Σ (lines added + deleted) in source files ÷ weeks in the range", source: GIT,
      unit: "count", direction: "neutral", related: ["code.hotspots", "code.complexity"],
    },
  }),
  ...group("code", "Code analysis", {
    "code.hotspots": {
      name: "Code hotspots", short: "Files that change a lot and hold complex code.",
      definition: "Source files in the top tenth for relative churn (lines changed in the range for each line of code) that also have a function with cyclomatic complexity over 10. Change history predicts defects better than code metrics alone, so these are where to look first. The bands are provisional defaults.",
      formula: "count of files in the top 10% by (lines added + deleted) ÷ code lines with a function over cyclomatic 10; ranked by relative churn × max cyclomatic", source: `${GIT} and Wit's scan of the tracked source (approximate)`,
      unit: "count", direction: "lower", bands: { good: 0, ok: 5 }, related: ["code.complexity", "quality.hotspots", "code.patchCoverage"],
    },
    "code.designBreaks": {
      name: "Likely design breaks", short: "Overrides that refuse their base's work (L), part-stubbed interfaces (I).",
      definition: "SOLID's L and I, each likely: a class that overrides a member its base implements with a body that only refuses or is empty (Liskov substitution), and a class that stubs some of an interface's members while it implements others (interface segregation). Each file is read on its own and the reads are joined across the project by type name, in Now and at each commit History reads.",
      formula: "count of L flags (Subtype.member) and I flags (Implementer : Interface) over the source files", source: "Wit's scan of the tracked source (approximate)",
      unit: "count", direction: "lower", related: ["history.flagsHeld", "code.size"],
    },
    "code.complexity": {
      name: "Complex functions", short: "Share of functions with cyclomatic complexity over 10.",
      definition: "Cyclomatic complexity counts the paths through a function: one plus each if, loop, case, catch, && and ||. Shown as the share over 10 with the median, the 90th percentile and the worst functions, counted by a token-based scanner, so approximate; tests are left out. The bands are provisional defaults.",
      formula: "functions with cyclomatic complexity > 10 ÷ functions scanned", source: "Wit's scan of the tracked source (approximate)",
      unit: "percent", direction: "lower", bands: { good: 0.05, ok: 0.1 }, related: ["code.hotspots", "code.patchCoverage"],
    },
    "quality.hotspots": {
      name: "Churn hotspots", short: "Files changed most often.",
      definition: "Files with the most changes in the range, generated files left out. Frequently changed files are where bugs and rework gather.",
      formula: "files ranked by changes", source: GIT,
      unit: "count", direction: "lower", related: ["ai.rework", "coverage.changedCode", "code.hotspots"],
    },
  }),
  ...group("code", "Code analysis", {
    "code.pyramidShape": {
      name: "Test pyramid layers", short: "Share of tests in the unit layer, with every layer's share.",
      definition: "Tests sorted into unit, integration and end-to-end layers, each with its share of tests, of run time and of covered lines, and how sure the sorting is. Described, never graded: no shape is proven better, and more end-to-end than unit tests is noted as differing from the classic pyramid.",
      formula: "unit tests ÷ tests; per layer: tests, run time and covered lines ÷ the whole", source: `the project's source and ${REPORTS}`,
      unit: "percent", direction: "neutral", related: ["tests.pyramidShape", "tests.count", "code.patchCoverage"],
    },
  }, "tests"),
  ...group("cost", "AI effectiveness", {
    "ai.commitShare": {
      name: "AI co-authored commits", short: "Share of commits Claude helped write.",
      definition: "Commits with a Claude Co-Authored-By trailer or Claude Code footer, out of all commits on main; the share of added lines is shown beside it.",
      formula: "AI co-authored commits ÷ commits", source: GIT,
      unit: "percent", direction: "neutral", related: ["ai.rework", "cost.perCommit"],
    },
    "ai.rework": {
      name: "AI lines redone within 30 days", short: "Share of AI-written lines changed again within 30 days.",
      definition: "Lines added in AI co-authored commits that were rewritten or deleted within 30 days, beside the same rate for everyone else's lines. High rework means the code didn't stick.",
      formula: "AI lines reworked within 30 days ÷ AI lines added", source: GIT,
      unit: "percent", direction: "lower", bands: { good: 0.1, ok: 0.2 }, related: ["ai.commitShare", "quality.hotspots", "process.corrections"],
    },
    "reviewers.catchRate": {
      name: "Reviewers' catch rate", short: "Share of review verdicts that asked for changes.",
      definition: "For agents with \"review\" in their name: change requests out of all verdicts. A reviewer that approves everything may not be catching anything.",
      formula: "change requests ÷ (approvals + change requests)", source: TRANSCRIPTS,
      unit: "percent", direction: "neutral", related: ["review.agentApproval", "agents.runs"],
    },
    "process.corrections": {
      name: "Corrections", short: "Share of prompts that pushed back on Claude's last answer.",
      definition: "Tasks whose next prompt corrected or interrupted Claude, out of all tasks. A task is one prompt and everything it set off.",
      formula: "corrected tasks ÷ tasks", source: TRANSCRIPTS,
      unit: "percent", direction: "lower", bands: { good: 0.1, ok: 0.25 }, related: ["process.interrupts", "ai.rework"],
    },
    "process.interrupts": {
      name: "Interrupts", short: "Times you stopped Claude mid-task.",
      definition: "How often you interrupted Claude while it was working.",
      formula: "count of interrupts", source: TRANSCRIPTS,
      unit: "count", direction: "lower", related: ["process.corrections"],
    },
    "process.denials": {
      name: "Permission denials", short: "Tool calls you turned down.",
      definition: "Tool calls Claude asked to make that you refused at the permission prompt.",
      formula: "count of denied tool calls", source: TRANSCRIPTS,
      unit: "count", direction: "lower", related: ["process.toolErrorRate"],
    },
    "process.toolErrorRate": {
      name: "Tool calls failing", short: "Share of edits, commands and reads that errored.",
      definition: "Tool calls that returned an error, out of tool calls that finished. A call with no result yet is left out.",
      formula: "failed tool calls ÷ tool calls that finished", source: TRANSCRIPTS,
      unit: "percent", direction: "lower", bands: { good: 0.05, ok: 0.1 }, related: ["process.denials", "context.size"],
    },
  }),
  ...group("cost", "Tokens and cost", {
    "tokens.new": {
      name: "New tokens", short: "Input and output tokens not served from the prompt cache.",
      definition: "Tokens Claude processed fresh: uncached input, cache writes and output. They cost more than cached reads.",
      formula: "input + cache writes + output tokens", source: TRANSCRIPTS,
      unit: "tokens", direction: "lower", related: ["tokens.cached", "cost.estimated"],
    },
    "tokens.cached": {
      name: "Cached reads", short: "Input tokens read back from the prompt cache.",
      definition: "The prompt cache stores the conversation so far; each reply reads it back at a tenth of the input price.",
      formula: "sum of cache-read tokens", source: TRANSCRIPTS,
      unit: "tokens", direction: "neutral", related: ["tokens.cacheHitRate", "context.size"],
    },
    "tokens.cacheHitRate": {
      name: "Cache hit rate", short: "Share of input read from the cheaper prompt cache.",
      definition: "Cached reads out of all input tokens. Higher is cheaper; a low rate means context keeps changing or the cache expires between replies.",
      formula: "cache reads ÷ (input + cache writes + cache reads)", source: TRANSCRIPTS,
      unit: "percent", direction: "higher", bands: { good: 0.7, ok: 0.5 }, related: ["context.size", "cost.perTask"],
    },
    "cost.estimated": {
      name: "Estimated cost", short: "What the tokens would cost at API list prices.",
      definition: "Tokens priced at each model's list price, cache writes and reads priced apart (1-hour cache writes at twice the input rate, 5-minute writes at 1.25 times). An estimate, not a bill.",
      formula: "Σ tokens × list price per token type and model", source: TRANSCRIPTS,
      unit: "usd", direction: "lower", related: ["cost.perTask", "cost.byBranch", "cost.reported"],
    },
    "cost.perTask": {
      name: "Cost per task", short: "Estimated cost of one prompt and everything it set off.",
      definition: "A task is one prompt and all the work until the next prompt, its agents included. This is the estimated cost divided by tasks.",
      formula: "estimated cost ÷ tasks", source: TRANSCRIPTS,
      unit: "usd", direction: "lower", related: ["tokens.cacheHitRate", "tokens.perTask", "context.size"],
    },
    "tokens.perTask": {
      name: "New tokens per task", short: "Fresh tokens spent on each task.",
      definition: "New (uncached) tokens divided by tasks.",
      formula: "new tokens ÷ tasks", source: TRANSCRIPTS,
      unit: "tokens", direction: "lower", related: ["cost.perTask"],
    },
    "tasks.count": {
      name: "Tasks", short: "Prompts you gave, each with the work it set off.",
      definition: "One task per prompt; each gets a category such as feature, bugfix, test or review.",
      formula: "count of prompts", source: TRANSCRIPTS,
      unit: "count", direction: "neutral", related: ["cost.perTask", "cost.byCategory"],
    },
    "cost.byCategory": {
      name: "Cost by task category", short: "Where cost went by kind of work.",
      definition: "Estimated cost grouped by task category (feature, bugfix, test, refactor, docs, review, explore, ops, chore, status, approve, interrupt), and by model and day.",
      formula: "Σ task cost per category", source: TRANSCRIPTS,
      unit: "usd", direction: "neutral", related: ["cost.perTask"],
    },
    "cost.byBranch": {
      name: "Cost by branch", short: "Estimated cost per git branch, across sessions.",
      definition: "Each reply records its git branch; this sums cost by branch across sessions and the agents they started.",
      formula: "Σ reply cost per branch", source: TRANSCRIPTS,
      unit: "usd", direction: "neutral", related: ["cost.estimated"],
    },
    "cost.perCommit": {
      name: "Tokens and cost per AI commit", short: "Fresh tokens (and cost) behind each AI co-authored commit.",
      definition: "New tokens and the estimated cost of the priced usage in the range divided by AI co-authored commits; per added line too. There is no cost when nothing was priced.",
      formula: "new tokens ÷ AI commits; ÷ AI lines added", source: `${TRANSCRIPTS} and ${GIT}`,
      unit: "tokens", direction: "lower", related: ["ai.commitShare", "cost.estimated"],
    },
    "cost.reported": {
      name: "Cost Claude Code reports", short: "Claude Code's own running cost total for sessions.",
      definition: "The highest cost total Claude Code recorded for each session active in the range, over its whole life, beside Wit's estimate for the same sessions' main threads.",
      formula: "Σ max reported cost per session", source: TRANSCRIPTS,
      unit: "usd", direction: "lower", related: ["cost.estimated", "cost.session"],
    },
    "cost.session": {
      name: "Session cost (statusline)", short: "This session's cost so far, in the statusline.",
      definition: "The running cost Claude Code passes to the statusline for the current session.",
      formula: "cost.total_cost_usd from Claude Code", source: "the statusline input Claude Code sends",
      unit: "usd", direction: "lower", related: ["cost.reported", "context.windowUsed"],
    },
    "cost.mainShare": {
      name: "Main session's share", short: "Share of cost spent by the main thread, not its agents.",
      definition: "For sessions that started agents: the main conversation's estimated cost out of the session's total including agents.",
      formula: "main-thread cost ÷ (main + agents)", source: TRANSCRIPTS,
      unit: "percent", direction: "lower", bands: { good: 0.6, ok: 0.6 }, related: ["agents.tokens", "context.size"],
    },
    "tokens.split": {
      name: "Work, orchestration and replies", short: "How tokens divide between doing, coordinating and talking.",
      definition: "Work is tool calls that change or build things; orchestration is coordination tools and commands that only look or wait; replies are Claude's text. Shown as tokens and shares.",
      formula: "tokens per category ÷ all tokens", source: TRANSCRIPTS,
      unit: "percent", direction: "neutral", related: ["levers.ciWatching", "cost.mainShare"],
    },
    "tokens.hookContext": {
      name: "Hook context (estimate)", short: "Tokens hooks add to the conversation.",
      definition: "Text hooks print goes into Claude's context. Estimated as characters of hook output ÷ 4.",
      formula: "hook output chars ÷ 4", source: HOOKLOG,
      unit: "tokens", direction: "lower", related: ["tokens.skillContext", "context.size"],
    },
    "tokens.skillContext": {
      name: "Skill context (estimate)", short: "Tokens loaded skills add to the conversation.",
      definition: "Each skill load puts its SKILL.md into context. Estimated as loads × SKILL.md size ÷ 4.",
      formula: "loads × SKILL.md chars ÷ 4", source: `${TRANSCRIPTS} and the skills' files`,
      unit: "tokens", direction: "lower", related: ["tokens.hookContext", "skills.loads"],
    },
  }),
  ...group("cost", "Context and cost levers", {
    "context.size": {
      name: "Context per reply", short: "Tokens of conversation Claude re-reads on every reply.",
      definition: "Every reply re-reads the whole conversation so far. This is the average context carried per reply in main sessions; compacting or starting fresh brings it down.",
      formula: "Σ (input + cache reads + cache writes) ÷ replies", source: TRANSCRIPTS,
      unit: "tokens", direction: "lower", bands: { good: 150_000, ok: 300_000 }, related: ["context.rereadCost", "context.over200k", "process.compactions"],
    },
    "context.rereadCost": {
      name: "Re-reading context", short: "What re-reading the conversation on each reply cost.",
      definition: "The estimated cost of cached reads, with its share of the bill.",
      formula: "cache-read tokens × cache-read price; ÷ estimated cost", source: TRANSCRIPTS,
      unit: "usd", direction: "lower", bands: { good: 0.5, ok: 0.5 }, related: ["context.size"],
    },
    "context.over200k": {
      name: "Context over 200k", short: "Cost of carrying more than 200k tokens of context.",
      definition: "Main-session replies banded by context size; cache reads spent above 200k tokens are what starting fresh or compacting sooner would have saved, with their share of the main sessions' cost.",
      formula: "Σ cache reads above 200k × price; ÷ main-session cost", source: TRANSCRIPTS,
      unit: "percent", direction: "lower", bands: { good: 0.15, ok: 0.35 }, related: ["context.size", "improvements.score"],
    },
    "context.windowUsed": {
      name: "Context used (statusline)", short: "How full the model's context window is right now.",
      definition: "The latest reply's input, cache reads and cache writes as a share of the model's context window.",
      formula: "latest reply context ÷ context window", source: "the session transcript, read by the statusline",
      unit: "percent", direction: "lower", related: ["context.size", "tokens.cacheHitRate"],
    },
    "levers.ciWatching": {
      name: "Watching CI and PRs", short: "Cost of the main session checking CI and pull requests.",
      definition: "Calls that only watch CI or a pull request (gh run watch, poll loops, monitors), each costed as the main-session reply after it. A background command or cheap agent can watch instead.",
      formula: "Σ cost of the reply after each watch call", source: TRANSCRIPTS,
      unit: "usd", direction: "lower", bands: { good: 5, ok: 50 }, related: ["tokens.split", "ci.medianRun"],
    },
    "levers.hotHooks": {
      name: "Hooks on every call", short: "Time slow hooks add to every tool call or prompt.",
      definition: "For hooks that ran 100 times or more: the time their runs took above 100 ms, what a fast hook takes.",
      formula: "Σ max(0, run time − 100 ms)", source: HOOKLOG,
      unit: "ms", direction: "lower", related: ["hooks.p95", "hooks.waitPerPrompt"],
    },
    "process.compactions": {
      name: "Compactions", short: "Times a session summarised its history to shrink context.",
      definition: "Compaction replaces the conversation with a summary, shrinking the context each reply carries.",
      formula: "count of compactions", source: TRANSCRIPTS,
      unit: "count", direction: "neutral", related: ["context.size"],
    },
    "process.apiErrors": {
      name: "API errors", short: "API calls that failed and were retried.",
      definition: "Failed calls to the model that the session retried; the session stalled meanwhile.",
      formula: "count of retried API errors", source: TRANSCRIPTS,
      unit: "count", direction: "lower", related: ["status.waiting"],
    },
    "process.silentTurns": {
      name: "Gone quiet", short: "Turns where Claude worked long without saying anything.",
      definition: "Turns where Claude worked too long without a word to you.",
      formula: "count of quiet turns", source: TRANSCRIPTS,
      unit: "count", direction: "lower", related: ["process.interrupts"],
    },
  }),
  ...group("cost", "Savings", {
    "savings.tokens": {
      name: "Tokens saved", short: "Tokens Wit's hooks saved when you heeded a nudge or hint.",
      definition: "Counted only for heeded interventions: an accepted read nudge (full file minus the ranged read done) and a heeded Bash hint (usual output minus actual). Shown at session start, in the statusline and in the audit.",
      formula: "Σ max(0, expected − actual) over heeded interventions", source: "the token optimizer's local metrics",
      unit: "tokens", direction: "higher", related: ["savings.developerHours", "context.size"],
    },
    "savings.developerHours": {
      name: "Developer hours saved", short: "Time adopted CI changes save developers.",
      definition: "Only experiments Wit judged adopted count: seconds saved per CI run × runs a week since the change, per week and all told.",
      formula: "Σ seconds saved per run × runs per week ÷ 3600", source: `${GH} and experiment results`,
      unit: "hours", direction: "higher", related: ["experiments.verdict", "savings.tokens"],
    },
    "experiments.verdict": {
      name: "Experiment verdict", short: "Whether a change made CI (or tokens) measurably better.",
      definition: "Compares runs before and after a change with the compare engine. Adopt needs a mean gain whose 90% bootstrap interval clears zero and that is at least 30 s and 5%; clearly worse or a failed guardrail rejects; fewer than 10 runs a side is inconclusive. The periods differing is always listed as a confounder.",
      formula: "90% bootstrap interval of mean(after) − mean(before), seeded", source: GH,
      unit: "status", direction: "neutral", related: ["savings.developerHours", "guardrails.ok"],
    },
  }),
  ...group("practices", "Hooks", {
    "hooks.runs": {
      name: "Hook runs", short: "How many times hooks ran.",
      definition: "Runs of every hook script in the range, by script name.",
      formula: "count of hook runs", source: HOOKLOG,
      unit: "count", direction: "neutral", related: ["hooks.time", "hooks.p95"],
    },
    "hooks.time": {
      name: "Hook time", short: "Total time spent running hooks.",
      definition: "The summed time of all hook runs in the range.",
      formula: "Σ hook run durations", source: HOOKLOG,
      unit: "ms", direction: "lower", related: ["hooks.p95", "hooks.waitPerPrompt"],
    },
    "hooks.p95": {
      name: "Hook p95 time", short: "Time 95% of hook runs finish within.",
      definition: "The 95th percentile of hook run time; p50 and max are shown beside it. Slow hooks hold up every event they run on.",
      formula: "95th percentile of run durations", source: HOOKLOG,
      unit: "ms", direction: "lower", related: ["levers.hotHooks", "hooks.time"],
    },
    "hooks.blocks": {
      name: "Blocks", short: "Times a hook stopped an action.",
      definition: "Hook verdicts that denied or blocked a tool call or prompt.",
      formula: "count of blocking verdicts", source: HOOKLOG,
      unit: "count", direction: "neutral", related: ["hooks.overrides"],
    },
    "hooks.overrides": {
      name: "Worked around", short: "Blocks that were retried and allowed anyway.",
      definition: "A block followed by the same action going ahead, so the hook didn't change the outcome.",
      formula: "count of overridden blocks", source: HOOKLOG,
      unit: "count", direction: "lower", related: ["hooks.blocks"],
    },
    "hints.followed": {
      name: "Hints followed", short: "Hook hints that Claude acted on.",
      definition: "A hint naming a skill counts as followed when that skill was loaded later in the session.",
      formula: "hints followed ÷ hints", source: `${HOOKLOG} and ${TRANSCRIPTS}`,
      unit: "percent", direction: "higher", related: ["skills.loads", "setup.coverage"],
    },
  }, "tools"),
  ...group("practices", "Skills, agents and sessions", {
    "skills.loads": {
      name: "Skill loads", short: "Times a skill was loaded into a session.",
      definition: "Each time Claude loaded a skill's instructions.",
      formula: "count of skill loads", source: TRANSCRIPTS,
      unit: "count", direction: "neutral", related: ["tokens.skillContext", "setup.coverage"],
    },
    "agents.runs": {
      name: "Agent runs", short: "Times a subagent was started.",
      definition: "Subagent runs by agent type, nested agents under the type that started them.",
      formula: "count of agent runs", source: TRANSCRIPTS,
      unit: "count", direction: "neutral", related: ["agents.tokens", "reviewers.catchRate"],
    },
    "agents.tokens": {
      name: "Agent tokens", short: "Tokens subagents used, new and cached.",
      definition: "New and cached tokens spent inside subagents.",
      formula: "Σ agent reply tokens", source: TRANSCRIPTS,
      unit: "tokens", direction: "lower", related: ["cost.mainShare", "agents.runs"],
    },
    "sessions.count": {
      name: "Sessions", short: "Claude Code sessions in the range.",
      definition: "Distinct Claude Code sessions with activity in the range.",
      formula: "count of sessions", source: TRANSCRIPTS,
      unit: "count", direction: "neutral", related: ["tasks.count"],
    },
    "setup.coverage": {
      name: "Setup coverage", short: "Which hooks, skills and agents you set up actually get used.",
      definition: "Every hook, rule, skill and agent defined for the project, your user folder or plugins, marked active (used), missed (its work came up without it), idle (not needed) or off. Not to be confused with test coverage.",
      formula: "count per status: active, missed, idle, off", source: `the .claude/ setup and ${TRANSCRIPTS}`,
      unit: "count", direction: "neutral", related: ["hints.followed", "skills.loads", "improvements.score"],
    },
  }, "tools"),
  ...group("practices", "Resources", {
    "resources.memory": {
      name: "Memory in use", short: "Memory used by Claude Code, MCP servers, hooks, tools and Wit.",
      definition: "Resident memory of each group of processes, with its peak over the range.",
      formula: "Σ resident memory per process group", source: PS,
      unit: "bytes", direction: "lower", related: ["resources.cpu"],
    },
    "resources.cpu": {
      name: "CPU use", short: "Processor time used by each group of processes.",
      definition: "CPU percentage of Claude Code, its MCP servers, hooks, other commands and Wit, sampled over time.",
      formula: "Σ CPU % per process group", source: PS,
      unit: "percent", direction: "lower", related: ["resources.machineLoad", "resources.memory"],
    },
    "resources.machineLoad": {
      name: "Machine load", short: "How busy the whole computer is.",
      definition: "The machine's load and memory in use, beside Claude Code's share.",
      formula: "load average ÷ cores", source: PS,
      unit: "percent", direction: "lower", related: ["resources.cpu"],
    },
    "resources.freeDisk": {
      name: "Free disk", short: "Disk space left on the machine.",
      definition: "Free space on the disk; under 20% needs a look, under 10% is bad.",
      formula: "free bytes ÷ total bytes", source: PS,
      unit: "percent", direction: "higher", bands: { good: 0.2, ok: 0.1 }, related: ["resources.diskFootprint"],
    },
    "resources.diskFootprint": {
      name: "Disk footprint", short: "Space the project, its dependencies, build output and transcripts take.",
      definition: "Measured at most every ten minutes; a folder that couldn't be sized in time is shown as unsized, not zero.",
      formula: "Σ bytes per folder group", source: "the project's folders",
      unit: "bytes", direction: "lower", related: ["resources.freeDisk"],
    },
    "commands.testTime": {
      name: "Test command time", short: "Typical time the test commands Claude ran took.",
      definition: "Median (and p95) time of Bash commands that ran tests, with how many failed.",
      formula: "median test command duration", source: TRANSCRIPTS,
      unit: "ms", direction: "lower", related: ["tests.duration", "commands.buildTime"],
    },
    "commands.buildTime": {
      name: "Build command time", short: "Typical time the build commands Claude ran took.",
      definition: "Median (and p95) time of Bash commands that ran builds, with how many failed.",
      formula: "median build command duration", source: TRANSCRIPTS,
      unit: "ms", direction: "lower", related: ["commands.testTime", "ci.medianRun"],
    },
  }, "machine"),
  ...group("coach", "Prompting", {
    "coach.promptScore": {
      name: "Prompt score", short: "How well your prompts set Claude up, last 14 days.",
      definition: "Each prompt is scored 0–100 on the skills that apply to what it was for (a question isn't asked for a test to run), less a little when your next message corrected it or tool calls kept failing. The headline averages the last 14 days, pulled toward 65 while there are few prompts.",
      formula: "(Σ prompt scores + 65 × 5) ÷ (prompts + 5), last 14 days", source: PROMPTS,
      unit: "score", direction: "higher", bands: { good: 70, ok: 60 }, related: ["coach.weakestSkill", "coach.successCheckRate", "coach.calibration"],
    },
    "coach.calibration": {
      name: "Calibration", short: "Prompts scored so far; the score shows from 10.",
      definition: "Until 10 prompts are scored the Coach says Calibrating rather than show a score that a couple of prompts could swing.",
      formula: "count of scored prompts since the last reset", source: PROMPTS,
      unit: "count", direction: "neutral", related: ["coach.promptScore"],
    },
    "coach.personalBest": {
      name: "Personal best", short: "Your highest 14-day prompt score so far.",
      definition: "The best the 14-day score has been since you started (or last started fresh). A new best gets a quiet note, nothing more.",
      formula: "max over time of the 14-day prompt score", source: PROMPTS,
      unit: "score", direction: "higher", related: ["coach.promptScore"],
    },
    "coach.weakestSkill": {
      name: "Weakest skill", short: "The prompting skill with the most room to grow.",
      definition: "Of the six skills, the one with the lowest score over its last 20 prompts (at least 3). The week's one focus tip is about it.",
      formula: "min over skills of the mean skill score", source: PROMPTS,
      unit: "score", direction: "higher", bands: { good: 70, ok: 55 }, related: ["coach.promptScore", "coach.skillSuccess"],
    },
    "coach.successCheckRate": {
      name: "Success-check rate", short: "Fix and feature prompts that say how to check the result.",
      definition: "The share of your fix and feature prompts in the last 14 days that name a test or command to run, an expected result, steps to reproduce, or ask Claude to verify. A check lets Claude prove its work instead of guessing.",
      formula: "fix and feature prompts with a success check ÷ fix and feature prompts", source: PROMPTS,
      unit: "percent", direction: "higher", bands: { good: 0.6, ok: 0.3 }, related: ["coach.skillSuccess", "process.corrections"],
    },
    "coach.skillContext": {
      name: "Context skill", short: "Points Claude at files, symbols or the exact error.",
      definition: "Whether a prompt names the file (@file or a path), the function, or pastes the error. Scored 0–100 by rules, only for prompts where it applies; the level (Learning, Practising, Proficient, Mastered) comes from your last 20 such prompts.",
      formula: "mean skill score over the last 20 prompts it applies to", source: PROMPTS,
      unit: "score", direction: "higher", bands: { good: 70, ok: 55 }, related: ["coach.skillSpecificity", "coach.promptScore"],
    },
    "coach.skillSuccess": {
      name: "Success-check skill", short: "Says how to tell the work is done.",
      definition: "Whether a prompt names a test or command, the expected result or a way to reproduce. Scored 0–100 by rules, only for prompts where it applies; the level (Learning, Practising, Proficient, Mastered) comes from your last 20 such prompts.",
      formula: "mean skill score over the last 20 prompts it applies to", source: PROMPTS,
      unit: "score", direction: "higher", bands: { good: 70, ok: 55 }, related: ["coach.successCheckRate", "coach.promptScore"],
    },
    "coach.skillSpecificity": {
      name: "Specificity skill", short: "Names a concrete change and where it goes.",
      definition: "Whether a prompt has a concrete verb and object rather than “fix it” or “make it better”. Scored 0–100 by rules, only for prompts where it applies; the level (Learning, Practising, Proficient, Mastered) comes from your last 20 such prompts.",
      formula: "mean skill score over the last 20 prompts it applies to", source: PROMPTS,
      unit: "score", direction: "higher", bands: { good: 70, ok: 55 }, related: ["coach.skillContext", "coach.promptScore"],
    },
    "coach.skillScope": {
      name: "Scope skill", short: "Says what's in and out of bounds.",
      definition: "Whether a prompt limits the change: “only touch X”, “don't change Y”, out-of-scope notes. Scored 0–100 by rules, only for prompts where it applies; the level (Learning, Practising, Proficient, Mastered) comes from your last 20 such prompts.",
      formula: "mean skill score over the last 20 prompts it applies to", source: PROMPTS,
      unit: "score", direction: "higher", bands: { good: 70, ok: 55 }, related: ["coach.skillSpecificity", "coach.promptScore"],
    },
    "coach.skillExamples": {
      name: "Examples skill", short: "Shows the shape you want or states a preference.",
      definition: "Whether a prompt points at an example to follow, shows code, or says “prefer A over B”. Scored 0–100 by rules, only for prompts where it applies; the level (Learning, Practising, Proficient, Mastered) comes from your last 20 such prompts.",
      formula: "mean skill score over the last 20 prompts it applies to", source: PROMPTS,
      unit: "score", direction: "higher", bands: { good: 70, ok: 55 }, related: ["coach.skillContext", "coach.promptScore"],
    },
    "coach.skillFit": {
      name: "Fit skill", short: "Length suits the task, and needs no correction.",
      definition: "Whether a prompt's length suits its task (no essay for a rename, no three words for a feature), less when the next message had to correct it. Scored 0–100 by rules, only for prompts where it applies; the level (Learning, Practising, Proficient, Mastered) comes from your last 20 such prompts.",
      formula: "mean skill score over the last 20 prompts it applies to", source: PROMPTS,
      unit: "score", direction: "higher", bands: { good: 70, ok: 55 }, related: ["coach.promptScore", "process.corrections"],
    },
  }),
  ...group("coach", "Model fit", {
    "model.fit": {
      name: "Model fit", short: "Prompts handled by a model suited to the job.",
      definition: "The share of your prompts in the last 14 days that ran on a model suited to how demanding they turned out to be, weighted by what each cost. It counts once 10 prompts are judged, shrunk toward 65 as if 5 average prompts had scored it.",
      formula: "100 × (cost of right-sized prompts + 65% of 5 average prompts) ÷ (cost of judged prompts + 5 average prompts)", source: MODELS,
      unit: "score", direction: "higher", bands: { good: 70, ok: 50 }, related: ["model.avoidable", "model.demand", "model.underpowered"],
    },
    "model.demand": {
      name: "Task demand", short: "How hard a prompt's task turned out to be.",
      definition: "Light, Moderate, Heavy or Deep, worked out mostly from what happened: files edited, tool calls, folders, failed calls, test runs, agents started and output written, plus hard-problem words in the ask (architecture, race, migration, security). Light suits Haiku, Moderate Sonnet, Heavy Sonnet or Opus, Deep Opus.",
      formula: "points from intent, files (Bash edits and git's view included), tool calls, folders, failures, test runs, agents and output → Light ≤ 1 < Moderate ≤ 4 < Heavy ≤ 8 < Deep by default; the cuts learn from your \"this verdict is wrong\" and corrected downgrades", source: MODELS,
      unit: "status", direction: "neutral", related: ["model.fit", "cost.perTask"],
    },
    "model.underpowered": {
      name: "Underpowered prompts", short: "Prompts where a weaker model struggled, with evidence.",
      definition: "Prompts whose model was below what the task needed and that show it: the next prompt corrected it, three or more tool calls failed, or the same ask was redone on a stronger model. A hard task at low effort that struggled counts too.",
      formula: "count of prompts with a correction next, 3+ failed tool calls or a redo on a stronger model, on a model below the task's ceiling", source: MODELS,
      unit: "count", direction: "lower", related: ["model.fit", "process.corrections"],
    },
  }),
  ...group("practices", "Practices", {
    "practices.on": {
      name: "Practices on", short: "How many working practices are switched on.",
      definition: "The working practices (TDD, coverage, pyramid, SOLID, requirements, research, plan, mockup, parallel work) and the model router that are switched on. A practice that is off does nothing and adds no rule to your prompts.",
      formula: "count of switches on ÷ practices", source: PRACTICES,
      unit: "count", direction: "higher", related: ["practices.adherence", "practices.gain"],
    },
    "practices.adherence": {
      name: "Practice adherence", short: "How often tasks followed the practices that are on.",
      definition: "The share of tasks that did what each switched-on practice asks, in sessions that were given its rule. It is measured from what the session did (the order of edits, test runs and reads), not from what it said.",
      formula: "mean over the percentage practices that are on of tasks that followed the practice ÷ tasks it applied to, in the with arm", source: PRACTICES,
      unit: "percent", direction: "higher", related: ["practices.on", "practices.gain"],
    },
    "tasks.verified": {
      name: "Verified tasks", short: "Fixes and features Claude checked with a passing run.",
      definition: "The share of fix and feature tasks that changed source code where a passing test or check run followed the last source edit. Once the project's check command stands in CLAUDE.md, this is what the success-check action is judged by, not what each prompt says.",
      formula: "fix and feature tasks with a passing run after their last source edit ÷ fix and feature tasks that changed source", source: "each task's prompt, edits and test runs in Claude Code's transcripts",
      unit: "percent", direction: "higher", related: ["coach.successCheckRate", "practices.adherence"],
    },
    "practices.gain": {
      name: "Gain so far", short: "What the practices saved, once they are proven.",
      definition: "Dollars saved by practices whose with-versus-without verdict is Helping, from the per-task difference in cost (the same 90% interval as the verdict, resampled by session) times the tasks that ran with the practice. Each task counts once: a task in the with-arm of several helping practices is credited only the largest of their per-task savings. Practices still too early to tell add nothing, and before/after results never claim a saving.",
      formula: "Σ over tasks with a helping practice of the largest per-task saving among them (the middle of each practice's range)", source: PRACTICES,
      unit: "usd", direction: "higher", related: ["practices.on", "practices.adherence", "router.saved"],
    },
    "practices.itemsOn": {
      name: "Hooks, skills and agents on", short: "How many hooks, skills and agents affecting this project are on.",
      definition: "Every hook, skill and agent the project sees, in three groups: Wit's own, the project's (.claude/ and plugins enabled for it) and your home folder's (~/.claude and plugins installed for you, shown but never changed). A skill or agent is off when a permissions.deny rule (Skill(name), Agent(name) or its old name Task(name)) in the project's, its local or your settings matches it, or its plugin is off in enabledPlugins; a project hook when Wit moved it into .claude/wit-disabled-hooks.json; one of Wit's hooks when .claude/wit.json lists it in disabled_hooks. Changes take effect in your next session.",
      formula: "count of items on ÷ items, over the three groups", source: "the project's .claude/ settings, skills, commands and agents, your ~/.claude ones, installed plugins and Wit's own plugin",
      unit: "count", direction: "higher", related: ["practices.on"],
    },
  }),
  ...group("practices", "Router", {
    "router.saved": {
      name: "Router saved", short: "What routing prompts to cheaper models really saved.",
      definition: "For each prompt the router sent to Haiku, Sonnet or Opus, the agents that ran for it priced on the session's own model, less what they and the prompt really cost. Only prompts whose route the router logged are counted.",
      formula: "Σ over rerouted prompts (main + agents priced on the main model − actual cost)", source: ROUTER,
      unit: "usd", direction: "higher", related: ["router.wouldSave", "router.followed", "model.avoidable"],
    },
    "router.wouldSave": {
      name: "Would have saved", short: "What today's router would have saved across your past prompts.",
      definition: "Every past prompt is run through today's free rules (overrides, system messages, short follow-ups, regex rules) and priced on the route they pick. A delegated prompt keeps its first two main turns on the main model and prices the rest of its main thread at the target model; agents that really ran keep their cost. With the session on Sonnet, anything stronger is priced as Sonnet too; it assumes each hint is followed, and Haiku's classifier is not replayed.",
      formula: "Σ over prompts (actual cost − cost on the replayed route), over the last 7 days here", source: ROUTER,
      unit: "usd", direction: "higher", related: ["router.saved", "model.avoidable", "model.fit"],
    },
    "router.score": {
      name: "Reroute score", short: "How well the router's reroutes worked, 0 to 100.",
      definition: "Each reroute starts at 100 and loses points for: its hint being ignored (40), escalating to a stronger model (30), you correcting it next (30), you overriding the next prompt (20), a small task sent to Opus (20), a system message sent to Opus (30). 80 or more is good, 50 to 79 mixed, below 50 poor.",
      formula: "mean of reroute scores", source: ROUTER,
      unit: "score", direction: "higher", bands: { good: 80, ok: 50 }, related: ["router.followed", "router.saved"],
    },
    "router.followed": {
      name: "Router hints followed", short: "Reroutes where the main model actually delegated.",
      definition: "A routing hint only saves tokens when the main model follows it by starting an agent of the target model. This counts reroutes that were followed.",
      formula: "reroutes with an agent on the target model ÷ reroutes", source: ROUTER,
      unit: "count", direction: "higher", related: ["router.score", "router.saved"],
    },
  }),
  ...group("cost", "Model fit", {
    "model.avoidable": {
      name: "Avoidable spend", short: "What right-sizing models would have saved.",
      definition: "For each overpowered prompt or agent run in the range (the last 14 days in the Coach), its cost less what the same tokens cost on the suggested cheaper model. It leaves out kinds of task where your cheaper runs were corrected. Shown as a range: the high end is a new session on the cheaper model, the low end a switch mid-session, which re-sends the context once uncached.",
      formula: "Σ over overpowered prompts and agent runs (cost − cost of the same tokens on the suggested model)", source: MODELS,
      unit: "usd", direction: "lower", bands: { good: 1, ok: 10 }, related: ["model.fit", "cost.perTask", "cost.estimated"],
    },
  }),
  ...group("overview", "Targets", {
    "targets.met": {
      name: "Targets met", short: "How many of your targets are met, of those measured.",
      definition: "Your targets (from .claude/wit/goals.yml, or the defaults) say what good means for this project: test-first share, cost per prompt, AI code that survives 30 days and the like. A target is met when its value over the last 30 days reaches it; one with no data yet is not counted.",
      formula: "targets met ÷ targets with data, over the last 30 days", source: "your targets file (or the defaults) scored against this project's store",
      unit: "count", direction: "higher", related: ["targets.score", "health.score"],
    },
    "targets.score": {
      name: "Target score", short: "How close the project is to all its targets, 0 to 100.",
      definition: "Each target's attainment (how much of it is reached, at most all of it) weighted by its weight in the targets file, averaged over the targets with data.",
      formula: "Σ weight × attainment ÷ Σ weight, over targets with data, × 100", source: "your targets file (or the defaults) scored against this project's store",
      unit: "score", direction: "higher", bands: { good: 80, ok: 50 }, related: ["targets.met", "health.score"],
    },
  }),
  ...group("cost", "Wit's own spend", {
    "budget.spent": {
      name: "Wit's own spend", short: "What Wit itself spent: judges, benchmarks and scans.",
      definition: "Dollars Wit spent on your behalf: the Coach's judge, the SOLID judge, benchmark runs and Scan's registry requests. Spend with no known price is counted apart as unpriced, never as $0.",
      formula: "Σ recorded spend in the range, by part", source: "Wit's spend log in its data home (spend.jsonl)",
      unit: "usd", direction: "lower", related: ["budget.share", "cost.estimated"],
    },
    "budget.share": {
      name: "Budget used", short: "How much of Wit's own budget is used this period.",
      definition: "When you set a budget for Wit's own spend (a day, week, month or year, rolling), the share of it used. From 80% Wit warns; at 100% benchmark runs are blocked.",
      formula: "spend over the budget's rolling period ÷ budget", source: "Wit's budget file and spend log in its data home",
      unit: "percent", direction: "lower", bands: { good: 0.5, ok: 0.8 }, related: ["budget.spent"],
    },
    "budget.witTokens": {
      name: "Wit's own tokens", short: "What Wit cost this project: last hour, day, 30 days, since start.",
      definition: "Model tokens that exist because of Wit, for this project, over the rolling last hour, day and 30 days and since the project began: the context its hooks inject, its tool results read in this project's sessions, and what its judges, benchmark runs and scans spend for it. Its tool results are counted from Claude Code's usage (a result alone in its turn as the turn's input growth, priced as a cache write and then a cache read on each later turn until a compaction; results sharing a turn split it by characters, ≈), and the injected context is priced as an estimate (≈) at about 4 characters a token at the input price of the model used most in the last 30 days, with what has no price shown as unpriced, never $0. Spend from before Wit tagged it by project is shown apart, never in the project's figure, so a window with some reads \"or more\" (+); since start is kept by closed day, so it outlives the transcripts Claude Code deletes.",
      formula: "Σ tokens in each window, now − 1 h, 24 h or 30 days (or the project's first session) up to now, by part", source: "Wit's spend log in its data home (spend.jsonl: hook injections, judges, benchmark runs, scans, each tagged with its project), this project's transcripts (Wit's tool results and Claude Code's usage) and the store's kept daily totals",
      unit: "tokens", direction: "lower", related: ["budget.injected", "budget.spent"],
    },
    "budget.injected": {
      name: "Context Wit injected", short: "Tokens of context Wit's hooks added to your sessions.",
      definition: "Each hook answer the model reads (SessionStart's etiquette, a working practice's rules, the read guard's warning or reason) counted when the hook ran at about 4 characters a token, rounded up: an estimate. A hook isn't told the model, so its dollars are an estimate too (≈): the tokens at the input price of the model used most in the last 30 days; with no usage to pick a model from it is unpriced, never $0. Only the size and event are kept, never the text.",
      formula: "Σ ⌈characters the model reads ÷ 4⌉ per hook answer", source: "Wit's spend log in its data home (spend.jsonl), written by its hooks",
      unit: "tokens", direction: "lower", related: ["budget.witTokens", "tokens.hookContext"],
    },
  }),
  ...group("practices", "AI products", {
    "products.used": {
      name: "AI products in use", short: "How many AI coding products worked in this project.",
      definition: "Products with a session, prompt or tool call in the range: Claude Code, Codex, Gemini CLI, Aider, Copilot, Cursor. Products set up but idle are listed apart.",
      formula: "count of products with activity in the range", source: "each product's own local history, read by its adapter",
      unit: "count", direction: "neutral", related: ["products.cost", "products.uses"],
    },
    "products.cost": {
      name: "Cost by product", short: "Each product's spend at list prices, honestly marked.",
      definition: "Each product's replies priced at list prices. ≈ marks a total that includes a model priced as its family; tokens of a model with no known price are shown as unpriced, never as $0; a product that records no tokens shows none.",
      formula: "Σ replies' tokens × the price book's rate for their model, per product", source: "each product's own local history, priced by the price book",
      unit: "usd", direction: "lower", related: ["products.used", "cost.estimated"],
    },
    "products.uses": {
      name: "Uses", short: "How often a tool, server, skill, agent or hook ran.",
      definition: "One ranking of everything used in the range across products: built-in tools, MCP servers (their tools counted together), skills, agents and hooks.",
      formula: "count of runs in the range, per item", source: "each product's own local history",
      unit: "count", direction: "neutral", related: ["products.used", "hooks.runs"],
    },
  }, "products"),
  ...group("improvements", "Catalogue and trials", {
    "discover.recommendations": {
      name: "Recommendations", short: "Things to remove, keep, reconsider, switch to or try.",
      definition: "The Catalogue's ranked suggestions: remove an idle tool, keep or reconsider one from its before/after verdict, switch products from a product comparison, or try a listing that meets a need found in this project. Ranked by value a month and evidence.",
      formula: "count of recommendations", source: "this project's store, what is set up here, and the catalog (local, plus the last scan)",
      unit: "count", direction: "neutral", related: ["discover.value", "discover.grade", "trials.open"],
    },
    "discover.value": {
      name: "Value a month", short: "What acting on the top recommendation is likely worth.",
      definition: "Dollars a month, with a low–high range from the comparison's 90% interval, always marked ≈: it is what acting would change, never a bill. It counts only the prompts of the sessions compared (a tool's sessions since it arrived; the busiest product's, for a switch) and never exceeds what those sessions cost a month. With no interval, or nothing priced, it is not known yet, never a point estimate.",
      formula: "min(Δ cost per prompt × the compared sessions' prompts a month, their spend a month)", source: "the compare engine over this project's sessions",
      unit: "usd", direction: "higher", related: ["discover.recommendations", "discover.grade"],
    },
    "discover.grade": {
      name: "Evidence grade", short: "How a recommendation is known: A measured here … D claims.",
      definition: "A means measured here: a side-by-side comparison with at least 8 sessions and 10 tasks a side, the bar Practices use. B means tried here: thinner evidence, or before and after only, marked weaker evidence because the periods differ. C means widely used (reviewed, or many downloads and recent changes), D claims only, and low grades are shown muted.",
      formula: "the best evidence available for the recommendation", source: "the compare engine, trials and the catalog's signals",
      unit: "status", direction: "neutral", related: ["discover.trust", "discover.value"],
    },
    "discover.trust": {
      name: "Trust score", short: "How much a listing can be trusted, 0 to 100.",
      definition: "The weighted share of trust checks a listing passes: reviewed before listing, publisher verified, fixed version, public source, open-source licence, changed in 6 months, not archived, runs locally, needs no secrets. An unknown counts as not passed.",
      formula: "Σ weight of checks passed ÷ Σ weight of all checks × 100", source: "the catalog's listings and, after a scan, the registries and GitHub",
      unit: "score", direction: "higher", bands: { good: 70, ok: 40 }, related: ["discover.grade"],
    },
    "trials.open": {
      name: "Trials running", short: "Tools you are trying, judged before and since.",
      definition: "Open trials: you installed a suggested tool and Wit compares your sessions before and since it arrived. A trial is ready after 14 days or once each side has 5 sessions, then says keep, revert or inconclusive.",
      formula: "count of trials not ended", source: "Wit's trials file and this project's sessions",
      unit: "count", direction: "neutral", related: ["discover.recommendations", "compare.costPerPrompt"],
    },
    "trials.finished": {
      name: "Trials finished", short: "Trials you ended, kept or reverted.",
      definition: "Trials you ended by choosing keep or revert, each with the verdict it had when you chose. Shown as how many you kept and how many you reverted.",
      formula: "count of ended trials, by keep and revert", source: "Wit's trials file",
      unit: "count", direction: "neutral", related: ["trials.open", "trials.lastVerdict"],
    },
    "trials.sessionsSince": {
      name: "Sessions since", short: "The running trial's sessions since its tool arrived, of those needed.",
      definition: "Sessions on this project since the trial's tool arrived. A verdict needs 5 on each side (before and since), or the trial's 14 days; past 5 it says how many beyond.",
      formula: "sessions since the tool arrived, of the 5 needed", source: "this project's sessions and Wit's timeline",
      unit: "count", direction: "higher", related: ["trials.open", "trials.finished"],
    },
    "trials.lastVerdict": {
      name: "Last trial's verdict", short: "What you chose for the trial you ended last, and why.",
      definition: "Kept or reverted, for the trial ended most recently, with the day you ended it and the headline of its comparison then. It shows that a change you tried was judged on its figures, beside the guardrails that say nothing got worse.",
      formula: "the decision of the trial with the latest end", source: "Wit's trials file",
      unit: "status", direction: "neutral", related: ["trials.finished", "guardrails.ok"],
    },
    "discover.needs": {
      name: "Needs", short: "What this project could use, found in its files and sessions.",
      definition: "Gaps found in this project: languages read without a language server, test-first below its target, low cache use, standing context re-read, services it depends on. Each lists how many catalogue listings fit it.",
      formula: "count of needs found", source: "this project's files and sessions",
      unit: "count", direction: "lower", related: ["discover.recommendations", "discover.lastScan"],
    },
    "discover.lastScan": {
      name: "Last scan", short: "How long ago the registries were scanned, and the candidates found.",
      definition: "Hours since Wit last read the registries (the MCP registry, npm, GitHub) for listings that fit this project's needs; never until you scan. The candidates are the listings the scan kept.",
      formula: "now − the catalog's fetch time", source: "the cached catalog in Wit's data folder",
      unit: "hours", direction: "lower", related: ["discover.needs", "discover.recommendations"],
    },
  }),
  ...group("improvements", "Compare", {
    "compare.costPerPrompt": {
      name: "Cost per prompt", short: "Dollars per prompt, compared between two sets of sessions.",
      definition: "Each side's priced cost divided by its prompts, compared with a 90% bootstrap interval. A difference counts only when the interval clears zero and it is at least 5% of the first side; otherwise it is no difference or too early.",
      formula: "Σ cost ÷ Σ prompts per side; B − A with a 90% interval", source: "the compare engine over this project's sessions",
      unit: "usd", direction: "lower", related: ["compare.tokensPerPrompt", "cost.perTask"],
    },
    "compare.tokensPerPrompt": {
      name: "Tokens per prompt", short: "Tokens per prompt, compared between two sets of sessions.",
      definition: "Each side's input, output and cached tokens divided by its prompts, compared with a 90% bootstrap interval and the same rules as cost per prompt.",
      formula: "Σ tokens ÷ Σ prompts per side; B − A with a 90% interval", source: "the compare engine over this project's sessions",
      unit: "tokens", direction: "lower", related: ["compare.costPerPrompt"],
    },
    "compare.cacheHit": {
      name: "Input served from cache", short: "Share of input read from cache, compared.",
      definition: "Each side's cached input over all input. As a rate, a difference counts only when it is at least 2 points and its 90% interval clears zero.",
      formula: "Σ cached ÷ Σ input per side; B − A with a 90% interval", source: "the compare engine over this project's sessions",
      unit: "percent", direction: "higher", related: ["tokens.cacheHitRate", "compare.costPerPrompt"],
    },
    "compare.toolErrors": {
      name: "Tool calls that fail", short: "Share of tool calls that errored, compared.",
      definition: "Each side's failed tool calls over tool calls that finished. As a rate, a difference counts only when it is at least 2 points and its 90% interval clears zero.",
      formula: "Σ failed calls ÷ Σ calls that finished per side; B − A with a 90% interval", source: "the compare engine over this project's sessions",
      unit: "percent", direction: "lower", related: ["compare.costPerPrompt"],
    },
  }),
];

const BY_ID = new Map(DEFINITIONS.map((d) => [d.id, d]));

/** One definition by id. */
export function definition(id        )                         {
  return BY_ID.get(id);
}

/** A metric's bands as `good`/`ok` thresholds; throws for a metric without them (a programming error). */
export function bandsOf(id        )                               {
  const b = BY_ID.get(id)?.bands;
  if (!b || !("good" in b)) throw new Error(`No good/ok bands for ${id}`);
  return b;
}

/** A metric's DORA band thresholds. */
export function doraBands(id        )                                                  {
  const b = BY_ID.get(id)?.bands;
  if (!b || !("elite" in b)) throw new Error(`No DORA bands for ${id}`);
  return b;
}

/** The registry for the `wit_definitions` tool: everything, one id, or one view. */
export function definitionsView(input                          = {}) {
  if (typeof input.id === "string" && input.id) {
    const d = BY_ID.get(input.id);
    if (!d) throw new Error(`No metric ${input.id}`);
    return { definition: d, related: d.related.map((r) => BY_ID.get(r) ) };
  }
  const view = typeof input.view === "string" ? input.view : null;
  // "quality" names what the Quality tab held before 2.12: the metrics now on Code › Tests.
  if (view === "quality") return { definitions: DEFINITIONS.filter((d) => d.view === "code" && d.pic === "tests") };
  // Flow is Code › Delivery since 2.16 (FLOW-14): its old name asks for Delivery's metrics.
  if (view === "flow") return { definitions: DEFINITIONS.filter((d) => d.view === "code" && d.pic === "delivery") };
  // Discover is Improvements › Next since 2.16: its old name asks for Improvements' metrics.
  if (view === "discover") return { definitions: DEFINITIONS.filter((d) => d.view === "improvements") };
  // Setup is Practices › Tools, Products and Machine since 2.16: its old name asks for what it held.
  if (view === "setup") return { definitions: DEFINITIONS.filter((d) => d.view === "practices" && d.pic) };
  return { definitions: view ? DEFINITIONS.filter((d) => d.view === view) : DEFINITIONS };
}

const fmtBand = (d            ) => {
  if (!d.bands) return "–";
  const u = (v        ) =>
    d.unit === "percent" ? `${Math.round(v * 1000) / 10}%` : d.unit === "ms" ? (v >= DAY ? `${v / DAY} d` : v >= HOUR ? `${v / HOUR} h` : v >= 60_000 ? `${v / 60_000} min` : `${v / 1000} s`) : d.unit === "per week" ? `${Math.round(v * 7 * 100) / 100}/week` : String(v);
  const cmp = d.direction === "higher" ? "≥" : "≤";
  if ("elite" in d.bands) return `elite ${cmp} ${u(d.bands.elite)}, high ${cmp} ${u(d.bands.high)}, medium ${cmp} ${u(d.bands.medium)}, else low`;
  return `good ${cmp} ${u(d.bands.good)}, needs a look ${cmp} ${u(d.bands.ok)}, else bad`;
};

/**
 * web/src/code/metric-pics.js, generated from the registry: by view, each metric with a `pic` and that
 * View (Code's other than the Map, Practices' other than By practice). The page reads links
 * (#code?metric=…, #practices?metric=…) before wit_definitions answers, so it keeps this copy; a new
 * metric's `pic` is the one edit (DEF-5). Keyed by view, so one view's View is never read as another's.
 */
export function metricPicsModule()         {
  const views = [...new Set(DEFINITIONS.filter((d) => d.pic).map((d) => d.view))];
  const rows = views.flatMap((v) => [`  ${v}: {`, ...DEFINITIONS.filter((d) => d.view === v && d.pic).map((d) => `    ${JSON.stringify(d.id)}: ${JSON.stringify(d.pic)},`), "  },"]);
  return [
    "// Generated from plugins/wit/src/core/definitions.ts by `npm run build`; do not edit by hand.",
    "// By view, each metric shown on a View other than the view's default, and that View (the registry's `pic`),",
    "// so a link read before the registry loads lands on the metric's View.",
    "export const METRIC_PICS = {",
    ...rows,
    "};",
    "",
  ].join("\n");
}

/** docs/glossary.md, generated from the registry. */
export function glossary()         {
  const views         = ["overview", "code", "cost", "practices", "coach", "improvements"];
  const out = [
    "# Wit glossary",
    "",
    "<!-- Generated from plugins/wit/src/core/definitions.ts by `npm run build`; do not edit by hand. -->",
    "",
    `Every number Wit shows, by dashboard view. ${DEFINITIONS.length} metrics. Ask for one with the \`wit_definitions\` tool.`,
    "",
  ];
  for (const v of views) {
    out.push(`## ${v[0] .toUpperCase()}${v.slice(1)}`, "");
    for (const d of DEFINITIONS.filter((x) => x.view === v)) {
      out.push(
        `### ${d.name} (\`${d.id}\`)`,
        "",
        `${d.short} ${d.definition}`,
        "",
        `- **Formula:** ${d.formula}`,
        `- **Source:** ${d.source}`,
        `- **Unit:** ${d.unit} · **Better:** ${d.direction === "neutral" ? "neither (read in context)" : d.direction}`,
        `- **Bands:** ${fmtBand(d)}`,
        `- **Group:** ${d.group}`,
        `- **Related:** ${d.related.map((r) => `\`${r}\``).join(", ")}`,
        "",
      );
    }
  }
  return out.join("\n");
}
