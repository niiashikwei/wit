# A static code analysis view for Wit: research and plan

Status: **revised plan for approval (placement decided: a section inside Quality), nothing built.** Written 2026-12-11 from three parallel research passes (code metrics, test metrics, and a read of Wit's own code). Evidence is graded **[V]** (confirmed in a source the researcher read), **[K]** (from background knowledge, not re-verified). Researchers read search summaries and abstracts, not every full paper; where that matters it is said.

## 1. What we are building, in one paragraph

A **Code analysis section inside the Quality view** (under "Show details"), answering *"Where is this codebase risky, and are the tests where they need to be?"* from static analysis of the selected project plus the git history and test reports Wit already reads. It shows **hotspots**, **cyclomatic complexity**, the **test pyramid** and its layers, and **coverage where it matters**, then deeper detail behind each. It is local, needs no new dependencies, labels approximate figures as approximate, and works in all five designs through the existing view model.

You asked for three things by name, and each has a prominent place: **test coverage**, **cyclomatic complexity**, and **the test pyramid with its layers**.

**What "a section" means for the headline.** Quality's four key-number slots (failing tests, line coverage, flaky tests, guardrails) are full, and UI-9 caps a view at three or four. So the new figures live in the details section as tiles, each with its own definition and "Why?", and the existing four key numbers stay as they are. Section 9 asks whether you want any of them promoted.

## 2. What the research says (so the view earns its numbers)

### Code metrics
- **Process metrics beat product metrics.** Across 85 releases of 12 open-source projects, change-history metrics (churn, authors, history) predicted defects better than static code metrics, and were more portable between projects; a 2020 re-run on 700 GitHub projects held up (Rahman and Devanbu, ICSE 2013; Majumder et al.) **[V]**. Consequence: **hotspots (change × complexity) lead, raw complexity follows.**
- **Relative churn, not absolute.** Churned lines relative to file size predicted fault-prone binaries well; absolute churn did not (Nagappan and Ball, ICSE 2005) **[V]**.
- **Ownership.** The number of minor contributors predicted failures better than anything else Microsoft measured on Windows Vista and 7 (Bird et al., 2011), but a replication on open-source Java did not generalise **[V]**. Medium evidence for company teams, weak for open source. Shown as aggregates only, never per person.
- **Cyclomatic complexity is moderately linked to size.** At method level across 17.8M Java methods the correlation with lines of code is only moderate (Landman et al.) **[V]**, so it adds information beyond size, but is confounded by it. The classic limit is 10 [K, McCabe 1976].
- **Cognitive complexity's limit of 15 is tuned, not derived.** Sonar started from 10, found it too noisy, and raised it to 15 **[V]**. Wit will approximate cognitive complexity and say so; it will not claim to be Sonar's score.
- **Low "code health" code is riskier.** In 39 proprietary codebases (30,737 files) low-health code had about 15× more defects and took about 124% longer to resolve (Tornhill and Borg, "Code Red", 2022) **[V]**, though the metric's author wrote the paper.
- **AI-assisted code.** Vendor studies report rising duplication, falling "moved" (refactored) code and more churn of recently written code (GitClear, 211M lines, 2020 to 2024), and about 1.7× more review findings in AI co-authored pull requests (CodeRabbit, 470 PRs) **[V, both vendor-sourced and correlational]**. DORA's 2024 survey links higher AI adoption to lower delivery stability **[V]**. These justify showing **duplication, young-code churn and complexity change per commit split by AI and human commits**, with honest caveats about the evidence.
- **Weak or contested, so left out or buried:** Maintainability Index (built on Halstead, coefficients fitted to 1990s data, tracks size), technical-debt ratio and "debt hours" (rule authors' guesses), Halstead scores, comment density, composite A to F grades, and any per-developer ranking **[K, with the Sonar and Code Climate behaviour unverified]**.

### Test metrics
- **Coverage is a map of untested code, not a quality score.** On large Java programs, coverage had only a low to moderate correlation with how many injected faults a suite catches once suite size is controlled, and stronger coverage criteria were no better (Inozemtseva and Holmes, ICSE 2014) **[V]**. Google emphasises coverage **on the changeset at review time** (Ivanković et al., FSE 2019) **[V abstract only]**. Consequence: lead with **patch coverage and coverage on risky files**; total coverage is a secondary figure.
- **Mutation score is the stronger signal.** Mutant detection correlates with real-fault detection independently of coverage (Just et al., FSE 2014) **[V]**. It is too slow to run inside Wit, so Wit **reads a Stryker or PIT report if the project has one** and otherwise says "not measured", never zero.
- **AI-written tests can inflate coverage.** One study of LLM-generated tests got 100% line and branch coverage with a 4% mutation score on one subject; mutation-guided prompting raised it to about 89% (MutGen) **[V, one small benchmark]**. Meta's TestGen-LLM filters candidates by "builds, passes reliably, adds coverage" **[V]**. Consequence: show the **coverage minus mutation gap** when both exist, and assertion density.
- **The pyramid shape is a heuristic.** The pyramid (Cohn, Fowler), honeycomb (Spotify) and trophy (Dodds) disagree, and the researcher found **no empirical study showing one shape gives better outcomes and no authoritative healthy ratios** (70/20/10 is folklore) **[V for the models, absence of evidence stated]**. Consequence: **describe the shape, never grade it.** Flag an inversion (end-to-end share above unit share) as "differs from the classic pyramid".
- **Flaky tests are common** (Google reported about 1.5% of test runs and about 16% of tests showing flakiness) **[V via blog and citing papers]**. Wit already measures flaky tests.

## 3. What Wit already has (from the code map)

This changes the plan: much of the test side exists.

- **Coverage parsers** for lcov, Cobertura, JaCoCo, coverage.py and Istanbul JSON, Go cover and Jest JSON (`src/collect/testreports.ts`), with discovery, dedupe and per-layer tagging.
- **A test pyramid** (`src/analyze/pyramid.ts`): finds test files in seven language families, classifies layers (config, then `e2e/` or `integration/` paths, default unit), joins results and coverage, groups by layer, module, file or suite. It lacks confidence, framework-import rules, and runtime share.
- **Hotspots** (`src/analyze/quality.ts` lines 180 to 193): commits × churn per file. No complexity.
- **Git facts**: `commits`, `commit_files` (per-file added and deleted lines), an AI flag per commit (Co-Authored-By trailers and similar), `author` name only. **No per-file authorship or blame.**
- **Metric plumbing**: definitions (`src/core/definitions.ts`) with formula, bands and glossary generation; key numbers, "Why?", trend and bands in `web/src/nav.js`.
- **Not present anywhere:** complexity, cyclomatic, Halstead, duplication, dependency or import graphs, `.gitignore` handling.
- **A trap:** the tool `wit_coverage` is hook, skill and agent coverage (Setup), **not** test coverage. Test coverage lives in `wit_tests` and `wit_quality`. The new tool gets a clear name (`wit_code`).
- **The Quality view's four key-number slots are full**, and UI-9 caps a view at three or four. So complexity and the new numbers cannot go there.

## 4. The metrics

### Four lead figures (tiles at the top of the new section; not key numbers, see section 1)
| # | Key number | What it is | Why it leads |
|---|---|---|---|
| 1 | **Hotspots** (`code.hotspots`) | Files in the top tenth for relative churn over the window (default 90 days) that also contain a function over the complexity limit. Value: count of files; Why? lists them with their churn, complexity and coverage. | Best-evidenced prioritiser; needs only static analysis plus history Wit already reads. |
| 2 | **Complexity** (`code.complexity`) | Share of functions with cyclomatic complexity above 10 (configurable), with p90 and the worst functions in Why?. Trend over commits. | You asked for cyclomatic complexity by name. Shown as a distribution, never an average. |
| 3 | **Test pyramid** (`code.pyramid`) | Unit share of tests, with bars for each layer by count, by runtime and by covered lines, a shape label, and how sure the classification is. | You asked for the pyramid and its layers. Descriptive, with a stated confidence. |
| 4 | **Coverage where it matters** (`code.patchCoverage`) | Share of changed lines covered by tests over the window; Why? shows total coverage, coverage on hotspots, and coverage per layer. | The form of coverage the evidence and Google support. |

Each is a defined metric (formula, source, bands, direction) with its own "Why?" so it is explained like any key number, and appears in the glossary. Direction and bands: complexity and hotspots "lower is better" with provisional bands (shown as defaults a project can change in `.claude/wit/goals.yml`); the pyramid is "read in context" (neutral).

### Details (behind "Show details"), grouped as sections
1. **Complexity:** histogram of cyclomatic complexity, the top functions (file, name, cyclomatic, cognitive (approximate), nesting, length, parameters), by directory, and the complexity change per recent commit. Cognitive complexity, nesting, function length and parameter count sit here, not on top.
2. **Hotspots:** a quadrant (change versus complexity), table with relative churn, code age, distinct authors (an aggregate count, never names), coverage, and the AI-authored share of recent change. Later: change coupling (files that change together).
3. **Tests and pyramid:** per layer count, share of tests, share of runtime, covered lines and slowest tests; **the rule that classified each test** (marker, framework import, path, I/O, duration, or default) with its confidence; user overrides by glob; the inversion note; test-to-code ratio; skipped and disabled tests; assertion density and tests with no assertions. Flaky and failing tests keep their home in Quality and are linked.
4. **Coverage:** line and branch by layer and directory, patch coverage history, coverage on hotspots, uncovered functions in changed files. **Mutation score** if a Stryker or PIT report is found (with mutant count and date, "covered but survived" apart from "not covered"); the **coverage minus mutation gap**.
5. **Duplication:** clone share and the biggest clone clusters (exact and renamed-identifier clones).
6. **Structure (later phase):** import cycles, fan-in and fan-out, escape hatches (`any`, `@ts-ignore`, lint-disable, `# type: ignore`) and TODO age, code age, change coupling.
7. **AI lens (uses Wit's own data):** complexity delta, duplication and patch coverage split by AI-assisted and human commits; young-code churn (lines rewritten within 14 days). Says how authorship was determined, because attribution is inferred from commit trailers and is partial.

### Deliberately left out
Maintainability Index, technical-debt ratio or hours, Halstead as a score, comment density, composite A to F grades, Martin's instability and abstractness (little validation, meaningless outside object-oriented code), the object-oriented CK metrics (need a real parser), and **any per-developer ranking or names**. Every figure reads as "where to look", never "your score".

## 5. Architecture

### The scanner (the new core)
- **Dependency-free, token-based**, in the style of Lizard **[K]**: per-language tokenizer that strips strings, comments and regex literals; function boundaries by brace depth (indentation for Python); cyclomatic complexity = 1 + decision tokens (`if`, `for`, `while`, `case`, `catch`, `&&`, `||`, `?:` and language equivalents); cognitive complexity approximated from the same stream and nesting; function length, parameter count and nesting.
- **Languages in phase 1:** JavaScript and TypeScript, Python, Go, Java and Kotlin, C#, Rust, C and C++. Ruby and PHP after. Others are counted for size only and labelled "not analysed".
- **Honest accuracy:** the view carries an "approximate, token-based" mark; a tree-sitter parse would be more exact but needs native or WebAssembly binaries and breaks Wit's no-dependency rule. Each language is tested against hand-counted fixtures, so we know and state where it is off (templates, macros, decorators, JSX).
- **Files:** respect `.gitignore` by listing files through `git ls-files`; skip generated and vendored paths (reuse `quality.ts` GENERATED and `.gitattributes`), files over 1 MB, and cap at 20,000 files.
- **Cache by git blob hash** in new tables (`code_files`, `code_functions`; store the metrics and function names, never source text). New tables need a store VERSION bump; they are rebuildable from the working tree, so they go in `TABLES` (rebuilt), not `KEPT`.
- **Incremental:** rescan only blobs whose hash changed; one `git log --numstat` pass (already done by `ingestGit`) supplies churn, authors and coupling, so no per-file git calls.
- **Budgets, enforced by a test:** cold scan of a 200,000-line project within 5 seconds; refresh after editing 50 files under 300 ms; the view's tool answers within the existing Overview budget class.

### Reuse and extend
- **Pyramid:** extend `layerOf` in `pyramid.ts` with the researched rule order, each rule recording its confidence: explicit markers and config (about 0.9) → framework imports such as Playwright, Cypress, Selenium, Supertest, Testcontainers, Pact (about 0.85) → path and file-name conventions (about 0.6) → I/O heuristics (about 0.4) → run time from reports (tie-breaker, about 0.35) → default unit, labelled "assumed" (0.3). Add runtime share from `test_cases` durations.
- **Coverage:** reuse the parsers and `latestCoverage`; compute **patch coverage** by joining added lines from `commit_files` and the diff with line-level coverage (changed-code coverage already exists at `quality.ts` around line 194: extend, do not duplicate); add Stryker JSON and PIT XML ingest for mutation score.
- **Hotspots:** extend the existing `quality.hotspots` with the complexity column and relative churn.
- **Consolidate** the two duplicate "is this a code file" lists (`src/core/code.ts` and `quality.ts`).

### Wiring a section into Quality (far narrower than a new view)
- `web/src/paradigms/model.js` `DETAIL_SECTIONS` (add a "Code analysis" entry to `quality`), `web/src/shell.html` `DETAIL_RENDER` (quality gets `renderCodeAnalysis`), and `web/src/views.js` (new `renderCodeAnalysis`, next to `renderTests` and `renderQuality`).
- `src/core/definitions.ts`: a new "Code analysis" group of definitions under the Quality view (hotspots, complexity, pyramid shape, patch coverage and their detail metrics); `docs/glossary.md` is regenerated.
- `src/surfaces/api.ts`: extend `wit_quality` with a `code` section (read-only, also over MCP) rather than a new tool, or a small `wit_code` read tool if the payload is large; `cli.ts`: `wit quality` shows it.
- `paradigms/items.js`: hotspot files, complex functions and tests by layer join the Quality view's items (Matrix's Wire level, Bleach's Bankai).
- No new `VIEWS` entry, so none of the "ten views" literals, tab counts or Matrix grid change. The parity gate still proves every design shows every new metric, "Why?" and action.

### Config
`.claude/wit.json` gains a `code` block (complexity limit, include and exclude globs, language overrides) and the pyramid keeps its existing `layers` globs; targets go in `.claude/wit/goals.yml` like the others.

### Privacy
Everything is computed locally from files and git already on disk. No network, nothing sent. Stored: counts, file paths and function names (code identifiers, local only), never source text, never author names per file. Author counts are aggregates.

## 6. Delivery in three releases

**Phase 1:** scanner for the phase-1 languages (cyclomatic, nesting, length, parameters), `code_*` tables, hotspots with complexity, the **Code analysis section in Quality** with the four lead tiles, pyramid classifier upgrade (confidence, runtime share, per-layer coverage), patch coverage, the `code` section of `wit_quality`, definitions, glossary, README, all five designs through parity. This delivers everything you named.

**Phase 2:** duplication (clones), approximate cognitive complexity, mutation-report ingest and the coverage-minus-mutation gap, assertion density and no-assertion tests, skipped-test counts, the AI lens.

**Phase 3:** structure (import cycles, fan-in and fan-out, change coupling, escape hatches, TODO age, code age), offline dependency facts from lockfiles (counts, duplicates; vulnerability data needs the network and stays opt-in and out of scope until you decide).

## 7. How it is tested (TDD, 100% coverage held)

- **Scanner:** hand-counted fixture sources per language with expected cyclomatic and cognitive values; tokenizer edge cases (keywords inside strings and comments, regex literals, template strings, JSX, decorators, lambdas, arrow functions); property tests (adding one `if` raises cyclomatic complexity by exactly one; renaming or reformatting changes nothing); determinism; cache hit by blob hash; skip rules; the two performance budgets.
- **Classifier:** a table-driven test for every rule, rule priority, confidence, overrides, and "assumed" default.
- **Coverage and patch coverage:** fixtures for every report format joined to a known diff; mutation report parsing (Stryker, PIT), including "not measured".
- **Metrics:** definitions rules (DEF-1, DEF-2), bands, trend, "not enough data" behaviour; the four lead figures per view model; every figure has a "Why?" and a definition; Quality's existing four key numbers are unchanged (pinned).
- **Integration:** a real temporary git repository with commits, a coverage file and a test report produces the whole `wit_code` answer; privacy test that no source text is stored.
- **UI** (headless Chrome, all five designs, light and dark, 360 px, reduced motion, keyboard only, axe, no off-site requests); the parity gate; requirement rows with `// @req` traces.
- **Process:** each phase ends with `npm run verify` at exit 0, the three practice reviewers, then your go-ahead to release.

## 8. Risks and decisions

- **Accuracy of a dependency-free scanner.** Mitigated by labelling it approximate, testing per language, and being explicit about which constructs it mishandles. Tree-sitter is the upgrade path if you ever accept a dependency.
- **Thresholds and bands are provisional.** The research gives defaults (cyclomatic 10, cognitive 15) but not universal truths; they ship as defaults you can change, and the view says so.
- **AI attribution is partial** (commit trailers only). The AI lens must state how it was inferred.
- **Evidence is mostly secondary.** The researchers read summaries, not all the full papers; vendor reports are marked as such. Before shipping the Why? texts, any specific number quoted from a study should be checked against its primary source.
- **A section is less discoverable than a view.** The new figures are one click deeper than the key numbers. Mitigation: the Quality headline links to the section, and ⌘K gets entries for "hotspots", "complexity" and "pyramid".
- **Quality gets heavier.** Its Details gain a large section; each design's Quality page grows, so UI tests and the 360 px check cover it.
- **Not verified by the researchers:** current headline metrics of SonarQube, CodeScene, Codacy, DeepSource and Qlty; GitHub's current code-quality features; Lizard's internals; the primary pages for Fowler, Spotify and Dodds; any healthy pyramid ratio (none found).

## 9. Decisions I need from you

1. **Placement: decided**, a section inside Quality.
2. **Promote any figure to a Quality key number?** Default: no, the four existing key numbers stay. The alternative is to replace *line coverage* with *patch coverage* (the better-evidenced figure), which changes a number users already know; I would only do that if you ask.
3. **Phase 1 scope** as in section 6.
4. **Order:** dollars next to tokens first (small, approved, waiting for the Bleach commit), then this Phase 1, then voice.

## 10. Sources

Evidence: Rahman and Devanbu, ICSE 2013 (https://2013.icse-conferences.org/content/how-and-why-process-metrics-are-better.html); Majumder et al. (https://arxiv.org/pdf/2008.09569); Nagappan and Ball, ICSE 2005 (https://www.st.cs.uni-saarland.de/edu/recommendation-systems/papers/ICSE05Churn.pdf); Bird et al., "Don't touch my code" (https://www.microsoft.com/en-us/research/?p=161465); Landman et al., cyclomatic complexity versus size (https://homepages.cwi.nl/~jurgenv/papers/JSEP-2015.pdf); Tornhill and Borg, Code Red (https://arxiv.org/abs/2203.04374); Sonar cognitive complexity whitepaper (https://sonarsource.com/resources/white-papers/cognitive-complexity/) and the 15 default (https://community.sonarsource.com/t/s3776-reason-for-the-current-default-value-of-15/127103); GitClear 2025 (https://www.gitclear.com/ai_assistant_code_quality_2025_research); CodeRabbit (https://www.coderabbit.ai/blog/state-of-AI-vs-human-code-generation-report); DORA 2024 (https://dora.dev/report/2024).

Tests: Inozemtseva and Holmes, ICSE 2014 (https://cs.ubc.ca/~rtholmes/papers/icse_2014_inozemtseva.pdf); Code Coverage at Google (https://research.google/pubs/code-coverage-at-google/); Just et al., mutants and real faults (https://homes.cs.washington.edu/%7Emernst/pubs/mutation-effectiveness-fse2014.pdf); Google, Practical Mutation Testing at Scale (https://arxiv.org/abs/2102.11378); Meta TestGen-LLM (https://arxiv.org/abs/2402.09171); MutGen (https://arxiv.org/abs/2506.02954); Google flaky tests (https://testing.googleblog.com/2016/05/flaky-tests-at-google-and-how-we.html); web.dev on the pyramid, trophy and honeycomb (https://web.dev/articles/ta-strategies); test smells (https://arxiv.org/abs/2104.14640); LLM-generated tests and smells (https://arxiv.org/html/2404.10185v1).

Cited from memory, not fetched: McCabe 1976; Halstead 1977; Oman and Hagemeister (Maintainability Index); Chidamber and Kemerer 1994; Tornhill, *Your Code as a Crime Scene*; Avelino et al. 2016 (truck factor); Lizard (github.com/terryyin/lizard); jscpd (github.com/kucherenko/jscpd).
