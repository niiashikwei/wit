// Every practice's measure, scenario by scenario: one row per situation, with the value it must
// give (PRAC-7). Undefined means the practice does not apply to the task. The defect log
// (docs/practices-defects.md) names the rows that failed before their fix.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { coverageScripts, measure, type TaskOptions } from "../src/analyze/practices.ts";
import { openStore } from "../src/core/store.ts";
import { AT, END, MIN, type Scenario, sc, store, T0 } from "./helpers/scenarios.ts";

const DAY = 86_400_000;

type Row = [name: string, s: () => Scenario, want: number | undefined, opts?: TaskOptions];

const near = (a: number | undefined, b: number | undefined) => (a === undefined || b === undefined ? a === b : Math.abs(a - b) < 1e-6);


async function table(t: TestContext, id: string, rows: Row[]) {
  for (const [name, s, want, opts] of rows)
    await t.test(name, () => {
      const got = s().values(opts).values[id];
      assert.ok(near(got, want), `${id}: ${name}: got ${got}, want ${want}`);
    });
}

const SRC = "/p/src/a.ts";
const UNIT = "/p/test/a.test.ts";
/** A red → green episode with one runner. */
const redGreen = (cmd: string) => () => sc().test().run(cmd, false).edit().run(cmd);

// @req PRAC-7
test("TDD scenarios: the share of code episodes that saw a new test fail first", async (t) => {
  await table(t, "tdd", [
    ["test first, red then green", redGreen("npm test"), 100],
    ["code first, then the test", () => sc().edit().test().run(), 0],
    ["test and code written in one step", () => sc().sh(`cat > ${UNIT} && cat > ${SRC}`).run(), 0],
    ["a test never seen failing is not red-first", () => sc().test().edit().run(), 0],
    ["tests only: not a code task", () => sc().test().run("npm test", false), undefined],
    ["no source edits: not a code task", () => sc().read().sh("ls"), undefined],
    ["a config-only change is not a code task (no episodes to divide by)", () => sc().edit("/p/package.json").run(), undefined],
    ["a refactor under green tests is not held against it", () => sc().run().edit().run(), undefined],
    ["a refactor beside a red-first episode leaves it at 100", () => sc().run().edit("/p/src/b.ts").run().test().run("npm test", false).edit().run(), 100],
    ["code with no test run before it is not a refactor", () => sc().edit().run(), 0],
    ["several episodes: one red-first of two", () => sc().test().run("npm test", false).edit().run().edit("/p/src/b.ts"), 50],
    ["a test written in an earlier prompt of the same work item counts", () => sc().before((b) => b.test().run("npm test", false)).edit().run(), 100],
    ["a test from an earlier coding task does not count", () => sc().earlier((b) => b.test().run("npm test", false)).edit().run(), 0],
    ["a shell script edit does not open an episode", () => sc().edit("/p/scripts/build.sh").run().test().run("npm test", false).edit().run(), 100],
    ["a fixture is not a test", () => sc().write("/p/test/fixtures/users.json").run("npm test", false).edit().run(), 0],
    ["a red run's cause is unknown (output isn't stored): a compile error counts as red", () => sc().test().run("npx tsc && npm test", false).edit().run(), 100],
    ["a piped run's exit status is the pipe's, so it is neither red nor green", () => sc().test().run("npm test 2>&1 | tail -n 60", true).edit().run(), 0],
    ["a piped run under pipefail keeps its status", () => sc().test().run("set -o pipefail; npm test 2>&1 | tail -n 60", false).edit().run(), 100],
    ["runner: pytest", redGreen("pytest -q"), 100],
    ["runner: python -m pytest", redGreen("python -m pytest tests"), 100],
    ["runner: go test", redGreen("go test ./..."), 100],
    ["runner: cargo test", redGreen("cargo test"), 100],
    ["runner: jest", redGreen("npx jest src"), 100],
    ["runner: vitest", redGreen("npx vitest run"), 100],
    ["runner: node --test", redGreen("node --test test/"), 100],
    ["runner: bun test", redGreen("bun test"), 100],
    ["runner: dotnet test", redGreen("dotnet test"), 100],
    ["runner: gradle wrapper", redGreen("./gradlew test"), 100],
    ["runner: the project's verify script", redGreen("npm run verify"), 100],
    ["runner: the project's check script", redGreen("npm run check"), 100],
  ]);
});

const cov = (lines: [number, number], branches: [number, number] = [0, 0], at = END - MIN, file = "src/a.ts") => ({
  coverage: [{ at, file, linesTotal: lines[0], linesHit: lines[1], branchesTotal: branches[0], branchesHit: branches[1] }],
});
const covered = (cmd: string) => () => sc().edit().test().run(cmd);

// @req PRAC-7
test("coverage scenarios: a passing coverage run after the last source edit, at 100% where a report says", async (t) => {
  await table(t, "coverage", [
    ["a coverage run after the last edit", covered("npm test -- --coverage"), 100],
    ["a coverage run before the last edit", () => sc().edit().test().run("npm test -- --coverage").edit("/p/src/b.ts"), 0],
    ["a failing coverage run", () => sc().edit().test().run("npm test -- --coverage", false), 0],
    ["no coverage run at all", () => sc().edit().test().run(), 0],
    ["`rm -rf coverage` is not a coverage run", () => sc().edit().test().sh("rm -rf coverage"), 0],
    ["`cat coverage/lcov.info` is not a coverage run", () => sc().edit().test().sh("cat coverage/lcov.info"), 0],
    ["`ls coverage` is not a coverage run", () => sc().edit().test().sh("ls coverage"), 0],
    ["tool: node's own coverage", covered("node --test --experimental-test-coverage"), 100],
    ["tool: c8", covered("npx c8 npm test"), 100],
    ["tool: nyc", covered("nyc mocha"), 100],
    ["tool: pytest-cov", covered("pytest --cov=src"), 100],
    ["tool: coverage.py", covered("coverage run -m pytest"), 100],
    ["tool: go test -cover", covered("go test -cover ./..."), 100],
    ["tool: go test -coverprofile", covered("go test -coverprofile=c.out ./..."), 100],
    ["tool: cargo llvm-cov", covered("cargo llvm-cov"), 100],
    ["tool: cargo tarpaulin", covered("cargo tarpaulin"), 100],
    ["tool: vitest --coverage", covered("npx vitest run --coverage"), 100],
    ["tool: an npm coverage script", covered("npm run coverage"), 100],
    ["the project's test script runs coverage", covered("npm test"), 100, { coverageScripts: ["test"] }],
    ["the project's verify script runs coverage through its chain", covered("npm run verify"), 100, { coverageScripts: ["verify", "check", "test"] }],
    ["npm test whose script doesn't run coverage", covered("npm test"), 0, { coverageScripts: ["coverage"] }],
    ["a report below 100% on the changed file", covered("npm test -- --coverage"), 0, cov([10, 6])],
    ["a report with a branch missed on the changed file", covered("npm test -- --coverage"), 0, cov([10, 10], [4, 3])],
    ["a report at 100% on the changed file", covered("npm test -- --coverage"), 100, cov([10, 10], [4, 4])],
    ["a report after the last edit counts with any test run (a verify script)", covered("npm run verify"), 100, cov([10, 10])],
    ["a report about other files says nothing about this change", covered("npm test -- --coverage"), 100, cov([10, 1], [0, 0], END - MIN, "src/other.ts")],
    ["the newest report after the last edit decides", covered("npm test -- --coverage"), 100, { coverage: [...cov([10, 6], [0, 0], END - 3 * MIN).coverage, ...cov([10, 10], [0, 0], END - MIN).coverage, ...cov([10, 2], [0, 0], END - 2 * MIN).coverage] }],
    ["a report from before the last edit does not count", covered("npm test"), 0, cov([10, 10], [0, 0], END - 60 * MIN)],
  ]);
});

const unit = (...files: string[]) => () => files.reduce((s, f) => s.write(f), sc());

// @req PRAC-7
test("pyramid scenarios: the share of the tests a task writes that are unit tests, by each language's conventions", async (t) => {
  await table(t, "pyramid", [
    ["a TypeScript unit test", unit("/p/test/a.test.ts"), 100],
    ["a Python unit test", unit("/p/tests/test_users.py"), 100],
    ["a Go unit test", unit("/p/pkg/users/users_test.go"), 100],
    ["a Java unit test", unit("/p/src/test/java/UsersTest.java"), 100],
    ["a Ruby unit spec", unit("/p/spec/models/user_spec.rb"), 100],
    ["an e2e folder", unit("/p/e2e/login.spec.ts"), 0],
    ["a Playwright test", unit("/p/tests/login.pw.ts"), 0],
    ["a Cypress test", unit("/p/cypress/e2e/login.cy.ts"), 0],
    ["an integration folder", unit("/p/test/integration/db.test.ts"), 0],
    ["a Python integration folder", unit("/p/tests/integration/test_db.py"), 0],
    ["a Go integration test", unit("/p/pkg/db/db_integration_test.go"), 0],
    ["a Java integration test (IT)", unit("/p/src/test/java/UsersIT.java"), 0],
    ["a Ruby feature spec", unit("/p/spec/features/login_spec.rb"), 0],
    ["a Rust integration test (the crate's tests/ folder)", unit("/p/tests/api.rs"), 0],
    ["a mixed set, each file once", unit("/p/test/a.test.ts", "/p/test/b.test.ts", "/p/e2e/flow.e2e.ts", "/p/test/a.test.ts"), 200 / 3],
    ["no tests", () => sc().edit(), undefined],
    ["a fixture is not a test", unit("/p/test/fixtures/users.json"), undefined],
    ["the project's layer globs win over conventions", unit("/p/test/db/users.test.ts"), 0, { root: "/p", layers: { integration: ["test/db/**"] } }],
    ["without layer globs, conventions decide", unit("/p/test/db/users.test.ts"), 100, { root: "/p", layers: {} }],
  ]);
});

// @req PRAC-7
test("requirements scenarios: tests written for the change pass after its last source edit", async (t) => {
  await table(t, "requirements", [
    ["tests for the change, passing", () => sc().edit().test().run(), 100],
    ["tests unrelated to the change", () => sc().edit().test("/p/test/billing.test.ts").run(), 0],
    ["tests edited without a run", () => sc().edit().test(), 0],
    ["the run came before the last edit", () => sc().edit().test().run().edit("/p/src/a.ts"), 0],
    ["a failing run", () => sc().edit().test().run("npm test", false), 0],
    ["a test named for its module and topic", () => sc().edit("/p/src/analyze/practices.ts").test("/p/test/practices-analyze.test.ts").run(), 100],
    ["a Python test for its module", () => sc().edit("/p/app/users.py").test("/p/tests/test_users.py").run("pytest"), 100],
    ["a Go test beside its file", () => sc().edit("/p/pkg/users.go").test("/p/pkg/users_test.go").run("go test ./..."), 100],
    ["tests written in an earlier prompt of the work item", () => sc().before((b) => b.test()).edit().run(), 100],
    ["a piped run is no proof that tests pass", () => sc().edit().test().run("npm test | tail -n 5"), 0],
    ["a test named for the singular of a plural module", () => sc().edit("/p/web/src/views.js").test("/p/test/practices-view.test.ts").run(), 100],
    ["a scratch script written after the run is not a source edit", () => sc().edit().test().run().write("/private/tmp/claude-501/s/1/scratchpad/ed1.py"), 100],
    ["a script in a temp folder outside the project is not a source edit", () => sc().edit().test().run().write("/var/folders/7t/x/T/fix.py"), 100, { root: "/p" }],
    ["without the project's folder, a temp script still counts (a project may live in a temp folder)", () => sc().in(null).edit("src/a.ts").test("test/a.test.ts").run().write("/var/folders/7t/x/T/fix.py"), 0],
    ["a file outside the project is not a source edit", () => sc().edit().test().run().write("/elsewhere/tool.ts"), 100, { root: "/p" }],
    ["a file inside the project still is", () => sc().edit().test().run().write("/p/src/b.ts"), 0, { root: "/p" }],
    // A project that itself lives under a folder named scratchpad: only a scratchpad inside it is scratch.
    ["a project under a scratchpad folder: its own test-first change counts", () => sc().edit("/w/scratchpad/p/src/a.ts").test("/w/scratchpad/p/test/a.test.ts").run(), 100, { root: "/w/scratchpad/p" }],
    ["a project under a scratchpad folder: its own file edited after the run still counts", () => sc().edit("/w/scratchpad/p/src/a.ts").test("/w/scratchpad/p/test/a.test.ts").run().write("/w/scratchpad/p/src/b.ts"), 0, { root: "/w/scratchpad/p" }],
    ["a scratchpad inside the project is still scratch", () => sc().edit("/w/p/src/a.ts").test("/w/p/test/a.test.ts").run().write("/w/p/scratchpad/try.py"), 100, { root: "/w/p" }],
  ]);
});

/** A project that lives under folders named tests and scratchpad, as a temp folder can. */
const NESTED = "/home/me/scratchpad/tests/app";
const nestedTdd = (base = NESTED) => sc().test(`${base}/test/a.test.ts`).run("npm test", false).edit(`${base}/src/a.ts`).run();

// @req PRAC-7 PROD-9
test("a project under a test-named folder: each edit is judged by its path in the project, never by the folders above it", async (t) => {
  await t.test("with the project's folder, a source edit is code and the change is test-first", () => {
    const v = nestedTdd().values({ root: NESTED });
    assert.deepEqual([v.coded, v.values.tdd, v.values.requirements], [true, 100, 100]);
  });
  await t.test("with only the session's folder (a worktree), the same", () => {
    const wt = `${NESTED}/.claude/worktrees/w1`;
    const v = sc().in(`${wt}/sub`).test(`${wt}/test/a.test.ts`).run("npm test", false).edit(`${wt}/src/a.ts`).run().values();
    assert.deepEqual([v.coded, v.values.tdd, v.values.requirements], [true, 100, 100]);
    const out = sc().in(`${wt}/sub`).edit(`${wt}/src/a.ts`).test(`${wt}/test/a.test.ts`).run().write("/private/tmp/claude-501/s/1/scratchpad/ed1.py").values();
    assert.equal(out.values.requirements, 100, "a script outside the session's project is no source edit after the run");
  });
  await t.test("with no folder known at all, only file names count", () => {
    const v = sc().in(null).test(`${NESTED}/test/a.test.ts`).run("npm test", false).edit(`${NESTED}/src/a.ts`).run().values();
    assert.deepEqual([v.coded, v.values.tdd], [true, 100]);
  });
  await t.test("a test folder inside the project is still a test folder", () => {
    const v = sc().write(`${NESTED}/src/tests/x.ts`).write(`${NESTED}/e2e/a.spec.ts`).run().values({ root: NESTED });
    assert.deepEqual([v.coded, v.values.pyramid], [false, 50], "tests only: a unit test and an end-to-end one");
  });
  await t.test("a scratchpad inside the project is still scratch; a page there is a mockup", () => {
    const v = sc().write(`${NESTED}/scratchpad/mock.html`).ask().edit(`${NESTED}/web/views.js`).write(`${NESTED}/scratchpad/try.py`).values({ root: NESTED });
    assert.deepEqual([v.coded, v.values.mockup], [true, 100]);
  });
  await t.test("the project's own pages under a mockup-named ancestor are not mockups", () => {
    const P = "/home/me/mockups/app";
    const v = sc().edit(`${P}/web/index.html`).ask().edit(`${P}/web/views.js`).values({ root: P });
    assert.equal(v.values.mockup, 0);
  });
  await t.test("measure takes the session's folder from the store", () => {
    const db = openStore(":memory:");
    const s = sc().in(NESTED);
    s.test(`${NESTED}/test/a.test.ts`).run("npm test", false).edit(`${NESTED}/src/a.ts`).run();
    store(db, "n", [{ at: AT, text: "change a" }], s.evs);
    const v = measure(db, END + DAY).per.get(`n:${AT}`)!;
    assert.deepEqual([v.coded, v.values.tdd], [true, 100]);
  });
});

// @req PRAC-7 PROD-9
test("a shell edit is judged by the file it writes: the home folder expanded, a relative path taken from the folder it ran in", async (t) => {
  await t.test("~ is the home folder, so a project under ~/code/tests/ has code", () => {
    const P = join(homedir(), "code", "tests", "myapp");
    const v = sc().in(P).test(`${P}/test/a.test.ts`).run("npm test", false).sh("sed -i s/a/b/ ~/code/tests/myapp/src/a.ts").run().values({ root: P });
    assert.deepEqual([v.coded, v.values.tdd], [true, 100]);
  });
  await t.test("../ from a subfolder of the project is still the project's", () => {
    const v = sc().in("/p/web").test().run("npm test", false).sh("sed -i s/a/b/ ../src/a.ts").run().values({ root: "/p" });
    assert.deepEqual([v.coded, v.values.tdd], [true, 100]);
  });
  await t.test("a relative path from a folder outside the project is not the project's", () => {
    const v = sc().in("/elsewhere").sh("sed -i s/a/b/ src/a.ts").values({ root: "/p" });
    assert.equal(v.coded, false);
  });
  await t.test("a leading cd moves the folder its paths are taken from", () => {
    const v = sc().in("/p/test").test().run("npm test", false).sh("cd /p/src && sed -i s/a/b/ a.ts").run().values({ root: "/p" });
    assert.deepEqual([v.coded, v.values.tdd], [true, 100]);
  });
});

// @req PRAC-7 PROD-9
test("a session in a subfolder of its checkout, with no project folder given: a test beside it is still a test", () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), "wit-sub-")));
  try {
    mkdirSync(join(top, ".git"));
    const v = sc().in(join(top, "src")).test(join(top, "test", "a.test.ts")).run("npm test", false).edit(join(top, "src", "a.ts")).run().values();
    assert.deepEqual([v.coded, v.values.tdd], [true, 100]);
  } finally {
    rmSync(top, { recursive: true, force: true });
  }
});

// @req PRAC-7
test("research scenarios: research calls in this work item before the first source edit", async (t) => {
  await table(t, "research", [
    ["reads and a search in this task", () => sc().read().grep().edit(), 2],
    ["reads in an earlier prompt of the same work item", () => sc().before((b) => b.read().read()).edit(), 2],
    ["reads in an earlier coding task", () => sc().earlier((b) => b.read().read()).edit(), 0],
    ["an agent and a web search", () => sc().agent().web().edit(), 2],
    ["no reads", () => sc().edit(), 0],
    ["reads after the first edit", () => sc().edit().read().read(), 0],
    ["counted up to ten, so one long dig doesn't outweigh many tasks", () => Array.from({ length: 15 }, () => 0).reduce((s) => s.read(), sc()).edit(), 10],
  ]);
});

// @req PRAC-7
test("plan scenarios: a plan and a clarifying question in this work item before the first source edit", async (t) => {
  await table(t, "plan", [
    ["a plan and a question in this task", () => sc().plan().ask().edit(), 100],
    ["a question while planning, then the plan", () => sc().ask().plan().edit(), 100],
    ["a plan and a question in an earlier prompt of the work item", () => sc().before((b) => b.plan().ask()).edit(), 100],
    ["a plan from an earlier coding task", () => sc().earlier((b) => b.plan().ask()).edit(), 0],
    ["a plan without a question", () => sc().plan().edit(), 0],
    ["a question without a plan", () => sc().ask().edit(), 0],
    ["a plan after the first edit", () => sc().edit().plan().ask(), 0],
  ]);
});

const UI = "/p/web/src/views.js";
const MOCK = "/private/tmp/scratchpad/mockup.html";

// @req PRAC-7
test("mockup scenarios: UI work with a mockup shown and approved before the first edit", async (t) => {
  await table(t, "mockup", [
    ["a mockup approved by a question", () => sc().write(MOCK).ask().edit(UI), 100],
    ["a mockup approved in an earlier prompt of the work item", () => sc().before((b) => b.write(MOCK).ask()).edit(UI), 100],
    ["a mockup not approved", () => sc().write(MOCK).edit(UI), 0],
    ["a mockup in an earlier prompt, never approved", () => sc().before((b) => b.write(MOCK)).edit(UI), 0],
    ["a question before the mockup approves nothing", () => sc().ask().write(MOCK).edit(UI), 0],
    ["an approval from an earlier coding task", () => sc().earlier((b) => b.ask()).write(MOCK).edit(UI), 0],
    ["a mockup and approval from an earlier coding task", () => sc().earlier((b) => b.write(MOCK).ask()).edit(UI), 0],
    ["a published artifact is a mockup", () => sc().tool("mcp__claude-artifacts__publish_version").ask().edit(UI), 100],
    ["a prototype page is a mockup", () => sc().write("/p/design/prototype.html").ask().edit(UI), 100],
    ["reading an artifact is not a mockup", () => sc().tool("mcp__claude-artifacts__read_artifact").ask().edit(UI), 0],
    ["browsing the running app is not a mockup", () => sc().tool("mcp__Claude_Browser__navigate", "http://localhost:3000").ask().edit(UI), 0],
    ["starting the dev server is not a mockup", () => sc().tool("mcp__Claude_Browser__preview_start").ask().edit(UI), 0],
    ["editing the real page is not a mockup", () => sc().edit("/p/web/index.html").ask().edit(UI), 0],
    ["a task that changes no UI: not applicable", () => sc().write(MOCK).ask().edit(SRC), undefined],
  ]);
});

/** Agents of `minutes`, each starting `gap` minutes after the last. */
const agents = (n: number, minutes: number, gap: number) => () => {
  const s = sc();
  for (let i = 0; i < n; i++) s.at(1 + i * gap).agent(minutes);
  return s;
};

// @req PRAC-7
test("parallel scenarios: the wall time of a task's agents as a share of their summed time", async (t) => {
  await table(t, "parallel", [
    ["two agents overlapping", agents(2, 5, 1), 60],
    ["two agents fully side by side", agents(2, 5, 0), 50],
    ["two agents one after another", agents(2, 1, 5), 100],
    ["four agents side by side: the bigger task is not worse", agents(4, 10, 0), 25],
    ["one agent: not parallel work", agents(1, 5, 0), undefined],
    ["agents of unknown length: not measured", agents(2, 0, 1), undefined],
  ]);
});

const sessionOf = (db: DatabaseSync, now: number) => measure(db, now);

// @req PRAC-7
test("measure: each task looks back over its own work item, in its own session, never the window", () => {
  const db = openStore(":memory:");
  const P = T0;
  // Session a: a planning prompt (no code), then the coding prompt: one work item, so the plan counts.
  store(db, "a", [{ at: P, text: "plan the importer" }, { at: P + 30 * MIN, text: "go ahead" }], [
    { at: P + MIN, kind: "tool", name: "ExitPlanMode", trigger: null, outcome: "ok", dur: 5 },
    { at: P + 2 * MIN, kind: "tool", name: "AskUserQuestion", trigger: null, outcome: "ok", dur: 5 },
    { at: P + 31 * MIN, kind: "tool", name: "Edit", trigger: "/p/src/a.ts", outcome: "ok", dur: 5 },
    // The next coding prompt starts a new work item: the plan above is not its plan.
    { at: P + 61 * MIN, kind: "tool", name: "Edit", trigger: "/p/src/b.ts", outcome: "ok", dur: 5 },
  ]);
  db.prepare("insert into prompts (session, at, text) values ('a', ?, 'next change')").run(P + 60 * MIN);
  // Session b, at the same time: its reads are not session a's research.
  store(db, "b", [{ at: P, text: "look around" }], [
    { at: P + 3 * MIN, kind: "tool", name: "Read", trigger: "/p/src/a.ts", outcome: "ok", dur: 5 },
    { at: P + 4 * MIN, kind: "tool", name: "Read", trigger: "/p/src/b.ts", outcome: "ok", dur: 5 },
  ]);
  const { per } = sessionOf(db, P + DAY);
  assert.deepEqual([per.get(`a:${P + 30 * MIN}`)!.values.plan, per.get(`a:${P + 30 * MIN}`)!.values.research], [100, 0]);
  assert.equal(per.get(`a:${P + 60 * MIN}`)!.values.plan, 0, "an earlier work item's plan");
  assert.equal(per.get(`a:${P}`)!.values.plan, undefined, "the planning prompt wrote no code");
});

// @req PRAC-7
test("measure: work delegated to a subagent counts for the task that started it", () => {
  const db = openStore(":memory:");
  const P = T0;
  const ev = (m: number, name: string, trigger: string | null, outcome = "ok") => ({ at: P + m * MIN, kind: "tool", name, trigger, outcome, dur: 5, agent: "x1" });
  store(db, "d", [{ at: P, text: "implement it" }], [
    { at: P + MIN, kind: "agent", name: "Task", trigger: null, outcome: "ok", dur: 0, agent: "x1", agentEnd: P + 9 * MIN },
    ev(2, "Edit", "/p/test/a.test.ts"),
    ev(3, "Bash", "npm test", "error"),
    ev(4, "Edit", "/p/src/a.ts"),
    ev(5, "Bash", "npm test"),
  ]);
  const v = sessionOf(db, P + DAY).per.get(`d:${P}`)!.values;
  assert.deepEqual([v.tdd, v.requirements], [100, 100]);
});

// @req PRAC-7
test("measure: an agent's length comes from its own transcript when its run has none, so parallel work is measured", () => {
  const db = openStore(":memory:");
  const P = T0;
  store(db, "q", [{ at: P, text: "do both" }], [
    { at: P + MIN, kind: "agent", name: "Task", trigger: null, outcome: "ok", dur: 0, agent: "q1", agentEnd: P + 6 * MIN },
    { at: P + 2 * MIN, kind: "agent", name: "Task", trigger: null, outcome: "ok", dur: 0, agent: "q2", agentEnd: P + 7 * MIN },
  ]);
  assert.equal(sessionOf(db, P + DAY).per.get(`q:${P}`)!.values.parallel, 60);
});

// @req PRAC-7
test("the project's npm scripts that run coverage, directly or through another script", () => {
  const dir = mkdtempSync(join(tmpdir(), "wit-covscripts-"));
  try {
    assert.deepEqual(coverageScripts(dir), [], "no package.json");
    writeFileSync(join(dir, "package.json"), "{ not json");
    assert.deepEqual(coverageScripts(dir), [], "a broken package.json");
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "x" }));
    assert.deepEqual(coverageScripts(dir), [], "no scripts");
    writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { test: "node --test --experimental-test-coverage t/", check: "npm run typecheck && npm test", verify: "npm run check", typecheck: "tsc", lint: "eslint .", cov: "c8 mocha", ci: "npm run cov", odd: 3 } }));
    assert.deepEqual(coverageScripts(dir).sort(), ["check", "ci", "cov", "test", "verify"]);
    writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { test: "vitest run --coverage", verify: "pnpm run test", ship: "yarn t" } }));
    assert.deepEqual(coverageScripts(dir).sort(), ["ship", "test", "verify"], "any package runner, the same rule as a command");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
