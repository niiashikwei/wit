import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { project, refreshSdlc, TOOLS, tests, testsView } from "../src/surfaces/api.ts";
import { handle } from "../src/surfaces/mcp.ts";
import { DAY, Repo, tmp } from "./sdlc-helpers.ts";

const NOW = Date.now();
const tool = (name: string) => TOOLS.find((t) => t.name === name)!;

function fixture() {
  const r = new Repo();
  r.write("tests/test_cart.py", "def test_add(): pass\ndef test_remove(): pass\n");
  r.write("e2e/login.spec.ts", 'test("logs in", () => {})\n');
  r.write("src/cart.py", "x = 1\n");
  r.commit("Add cart\n\nCo-Authored-By: Claude <noreply@anthropic.com>", {}, NOW - 2 * DAY);
  r.write("junit.xml", '<testsuite><testcase name="test_add" time="0.5"/><testcase name="logs in" time="2"><failure/></testcase></testsuite>');
  r.write("coverage/lcov.info", "SF:src/cart.py\nLF:10\nLH:8\nend_of_record\n");
  mkdirSync(join(r.root, ".claude"), { recursive: true });
  writeFileSync(join(r.root, ".claude", "wit.json"), JSON.stringify({ gh: true }));
  const projectsDir = tmp();
  const p = project(r.root, { db: ":memory:", projectsDir });
  const calls: string[][] = [];
  p.gh = (args) => (calls.push(args), args[0] === "run" ? JSON.stringify([{ databaseId: 1, workflowName: "ci", createdAt: new Date(NOW - DAY).toISOString(), updatedAt: new Date(NOW - DAY + 60_000).toISOString(), status: "completed", conclusion: "success" }]) : "[]");
  return { r, p, calls };
}

// @req DATA-3 DATA-4 DATA-5
test("the SDLC sources are read with the transcripts, at most every 15 seconds, with wit.json re-read each time", () => {
  const { p, calls } = fixture();
  const n = refreshSdlc(p, NOW);
  assert.ok(n >= 3, "a commit, two reports and a CI run");
  assert.equal(p.cfg.gh, true);
  assert.ok(calls.length > 0);
  assert.equal(refreshSdlc(p, NOW + 1000), 0);
  assert.equal(refreshSdlc(p, NOW + 20_000), 0, "nothing new");
});

// @req QUAL-1
test("tests in the source are found again at most once a minute", () => {
  const { r, p } = fixture();
  const first = tests(p, NOW);
  assert.equal(first.length, 3);
  r.write("tests/test_more.py", "def test_more(): pass\n");
  assert.equal(tests(p, NOW + 1000), first);
  assert.equal(tests(p, NOW + 61_000).length, 4);
});

// @req QUAL-1 UI-3 QUAL-5
test("the tests tool gives the pyramid, a drilled node, history, slowest, failing and the reports read", () => {
  const { p } = fixture();
  refreshSdlc(p, NOW);
  const v = testsView(p, {}, NOW) as any;
  assert.equal(v.grouping, "layer");
  assert.deepEqual(v.path, []);
  assert.equal(v.pyramid.tests, 3);
  assert.equal(v.slowest[0].name, "logs in");
  assert.equal(v.failing[0].name, "logs in");
  assert.deepEqual(v.flaky, []);
  assert.equal(v.reports.length, 2);
  assert.equal(v.history.runs.length, 1);
  const drilled = testsView(p, { path: "unit|tests", grouping: "layer" }, NOW) as any;
  assert.deepEqual(drilled.path, ["unit", "tests"]);
  assert.equal(drilled.node.coverage.lines, 0.8);
  const feature = testsView(p, { grouping: "feature" }, NOW) as any;
  assert.equal(feature.grouping, "feature");
  // Reports are tagged with the commit they were read at; a test that failed on another commit is not flaky.
  const sha = (p.db.prepare("select sha from test_cases where name = 'test_add'").get() as any).sha;
  assert.match(sha, /^[0-9a-f]{40}$/);
  p.db.prepare("insert into test_reports (path, hash, at, kind) values ('older.xml', 'ffffffffffffffff', ?, 'tests')").run(NOW - DAY);
  p.db.prepare("insert into test_cases (report, id, name, status, at, sha) values ('older.xml@ffffffffffff', 'x', 'test_add', 'failed', ?, 'other')").run(NOW - DAY);
  assert.deepEqual((testsView(p, {}, NOW) as any).flaky, []);
  // One that passed and failed on the same commit and working tree is listed as flaky.
  p.db.prepare("update test_cases set sha = ? where report = 'older.xml@ffffffffffff'").run(sha);
  const flaky = testsView(p, {}, NOW) as any;
  assert.deepEqual(flaky.flaky.map((t: any) => t.name), ["test_add"]);
});

// @req UI-5 FLOW-1 COST-3 DATA-6 QUAL-2 QUAL-3 FLOW-4
test("the SDLC tools answer through the API and are listed read-only over MCP", () => {
  const { p } = fixture();
  refreshSdlc(p, NOW);
  const health = tool("wit_health").run(p, { range: "30d" }, NOW) as any;
  assert.equal(health.stages.length, 8);
  assert.equal(health.pyramid.tests, 3);
  assert.equal(health.dora.deploys, 1);
  assert.equal(health.ai.commits, 1);
  assert.ok(Array.isArray(health.improvements));
  const d = tool("wit_dora").run(p, { range: "30d" }, NOW) as any;
  assert.equal(d.ci.runs, 1);
  const t = tool("wit_tasks").run(p, { range: "7d", sort: "cost", category: "feature" }, NOW) as any;
  assert.equal(t.count, 0);
  assert.equal((tool("wit_tasks").run(p, { sort: "bogus", category: "" }, NOW) as any).count, 0);
  const res = tool("wit_resources").run(p, {}, NOW) as any;
  assert.ok(res.sampledAt);
  const again = tool("wit_resources").run(p, {}, NOW + 10) as any;
  assert.equal(again.sampledAt, res.sampledAt, "a fresh sample is reused");
  assert.equal((tool("wit_tests").run(p, { grouping: "feature" }, NOW) as any).grouping, "feature");
  const st = tool("wit_status").run(p, {}, NOW) as any;
  assert.deepEqual(Object.keys(st), ["now", "waiting", "inFlight", "unreported", "sessions", "recent", "updates"]);
  const inv = tool("wit_inventory").run(p, {}, NOW) as any;
  assert.equal(inv.root, p.root);
  const q = tool("wit_quality").run(p, { range: "30d" }, NOW) as any;
  assert.equal(q.ai.commits, 1);
  const list = handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, { call: () => null }) as any;
  const names = list.result.tools.map((x: any) => x.name);
  for (const n of ["wit_status", "wit_health", "wit_dora", "wit_tests", "wit_tasks", "wit_resources", "wit_quality"]) assert.ok(names.includes(n), n);
  // Read-only, except the Coach's judge and feedback; deleting history is never offered over MCP.
  assert.deepEqual(list.result.tools.filter((x: any) => !x.annotations.readOnlyHint).map((x: any) => x.name), ["wit_model_feedback", "wit_prompt_judge", "wit_prompt_feedback"]);
  assert.ok(!names.includes("wit_prompts_reset"));
});
