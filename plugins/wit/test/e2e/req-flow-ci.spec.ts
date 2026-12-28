/**
 * The CI critical path (CI-4..CI-6) end to end: GitHub Actions read through a stand-in `gh` on the
 * PATH (six daily runs of one workflow before the frozen NOW, each with a runner wait, install,
 * build, a lint job beside the build, unit and e2e tests; unit tests grow and e2e tests shrink in
 * the last two runs), so Flow's details show the stages ranked by critical-path minutes a week with
 * their share and trend, and the local HTTP API returns the critical paths, bottlenecks, heat map,
 * recent runs and the improvements' backlog, guardrails, experiments and savings. Expected values
 * come from the analysis functions (src/analyze/ci.ts) run on the same seeded jobs, and from the
 * tools' own answers. The heat map (CI-5) is drawn in Flow's details and checked against the API's.
 *
 * Run: npm run build && npx playwright test req-flow-ci
 */
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { criticalPaths, heatMap, rankBottlenecks, type Job } from "../../src/analyze/ci.ts";
import { stageOf } from "../../src/collect/ci.ts";
import { fmtMs } from "../../web/src/format.js";
import { DAY, MIN } from "../sim/time.ts";
import { answersFor, axe, NOW, openPage, uiTest, type Suite } from "./fixtures.ts";

const SEC = 1000;

/** One run a day, 6 days ago to yesterday at 10:00; the last two have slower unit tests and faster e2e tests. */
const RUNS = [6, 5, 4, 3, 2, 1].map((daysAgo, i) => {
  const t0 = NOW - daysAgo * DAY - 2 * 3_600_000;
  const late = daysAgo <= 2;
  const unit = (late ? 9 : 3) * MIN;
  const e2e = (late ? 2 : 8) * MIN;
  const jobs = [
    { name: "install deps", start: 30 * SEC, end: 90 * SEC },
    { name: "build", start: 90 * SEC, end: 210 * SEC },
    { name: "lint", start: 90 * SEC, end: 150 * SEC },
    { name: "unit tests", start: 210 * SEC, end: 210 * SEC + unit },
    { name: "e2e tests", start: 210 * SEC + unit, end: 210 * SEC + unit + e2e },
  ].map((j, k) => ({ id: 1000 + i * 10 + k, name: j.name, created_at: new Date(t0).toISOString(), started_at: new Date(t0 + j.start).toISOString(), completed_at: new Date(t0 + j.end).toISOString(), conclusion: "success" }));
  const end = Math.max(...jobs.map((j) => Date.parse(j.completed_at)));
  return {
    run: { databaseId: 500 + i, workflowName: "CI", createdAt: new Date(t0).toISOString(), updatedAt: new Date(end).toISOString(), conclusion: "success", headSha: `${i}`.repeat(40), headBranch: "main", event: "push", status: "completed", attempt: 1 },
    jobs,
  };
});

/** The same jobs as analyze/ci.ts reads them back from the store. */
const JOBS: Job[] = RUNS.flatMap(({ run, jobs }) =>
  jobs.map((j) => ({ workflow: run.workflowName, runId: String(run.databaseId), attempt: 1, sha: run.headSha, job: j.name, stage: stageOf(j.name), createdAt: Date.parse(j.created_at), startedAt: Date.parse(j.started_at), completedAt: Date.parse(j.completed_at), conclusion: j.conclusion })),
);
const PATHS = criticalPaths(JOBS);
const BOTTLENECKS = rankBottlenecks(PATHS, PATHS[0]!.startedAt, NOW + 1);
const HEAT = heatMap(PATHS, "day");

const test = uiTest("wit-req-ci", {
  extra: (root, tmp) => {
    writeFileSync(join(root, ".claude", "wit.json"), JSON.stringify({ gh: true }));
    const bin = join(tmp, "bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "gh-data.json"), JSON.stringify({ runs: RUNS.map((r) => r.run), jobs: Object.fromEntries(RUNS.map((r) => [r.run.databaseId, r.jobs])) }));
    // A stand-in for the gh CLI: run list, each run attempt's jobs, and nothing else (no deployments, no incidents).
    writeFileSync(
      join(bin, "gh"),
      `#!${process.execPath}
const d = JSON.parse(require("node:fs").readFileSync(${JSON.stringify(join(bin, "gh-data.json"))}, "utf8"));
const a = process.argv.slice(2);
if (a[0] === "run" && a[1] === "list") process.stdout.write(JSON.stringify(d.runs));
else if (a[0] === "api" && /actions\\/runs\\/(\\d+)\\/attempts\\/1\\/jobs/.test(a[1])) {
  const jobs = d.jobs[a[1].match(/runs\\/(\\d+)\\//)[1]] || [];
  process.stdout.write(JSON.stringify({ total_count: jobs.length, jobs }));
} else process.stdout.write("[]");
`,
    );
    chmodSync(join(bin, "gh"), 0o755);
    // The server's environment is copied from the worker's after this hook, so the stand-in comes first on its PATH.
    process.env.PATH = `${bin}:${process.env.PATH}`;
  },
});

const api = async (S: Suite, request: { get: (u: string) => Promise<{ ok: () => boolean; json: () => Promise<any> }> }, path: string) => {
  const r = await request.get(S.base + path);
  assert.ok(r.ok(), `${path} answered`);
  return r.json();
};

// @req CI-4 CI-6
test("Flow's details rank the CI stages by critical-path minutes a week, each with its share of the path and its trend, beside the recent critical paths", async ({ S, request }) => {
  // The seed: unit tests take more of the path late in the week, e2e tests less, and lint (beside the build) is never on it.
  assert.deepEqual(BOTTLENECKS.find((b) => b.stage === "unit")?.trend, "rising");
  assert.deepEqual(BOTTLENECKS.find((b) => b.stage === "e2e")?.trend, "falling");
  assert.ok(!BOTTLENECKS.some((b) => b.stage === "lint"));
  const ci = await api(S, request, "api/wit_ci?range=7d");
  assert.deepEqual(ci.bottlenecks, BOTTLENECKS, "the tool ranks the stages as the analysis does on the seeded jobs");
  assert.deepEqual(ci.bottlenecks.map((b: { minutesPerWeek: number }) => b.minutesPerWeek), [...ci.bottlenecks.map((b: { minutesPerWeek: number }) => b.minutesPerWeek)].sort((a, b) => b - a), "most minutes first");
  const { page, errors } = await openPage(S, "#code?pic=delivery&details=1");
  const sec = page.locator('section:has(> h2:text-is("CI critical path"))');
  await sec.locator(".hbars").waitFor();
  // Tiles: the runs with jobs and the median critical path.
  const kpis = await sec.locator(".kpi").allInnerTexts();
  assert.deepEqual(kpis.map((k) => k.replace(/\s+/g, " ").trim()), [`Runs with jobs ${RUNS.length}`, `Median critical path ${fmtMs(ci.medianPathMs)}`]);
  // The ranking: stage, share of the critical path, minutes a week and trend, in the tool's order.
  const bars = await sec.locator(".hbars .hb-top").evaluateAll((els) => els.map((e) => [e.querySelector(".hb-l")!.textContent, e.querySelector(".stamp")!.textContent]));
  assert.deepEqual(bars, BOTTLENECKS.map((b) => [b.stage, `${b.minutesPerWeek} min/wk · ${b.trend}`]));
  const widths = await sec.locator(".hbars .hb i").evaluateAll((els) => els.map((e) => parseFloat((e as HTMLElement).style.width)));
  const max = Math.max(...BOTTLENECKS.map((b) => b.shareOfCriticalPath));
  assert.deepEqual(widths, BOTTLENECKS.map((b) => Number(((100 * b.shareOfCriticalPath) / max).toFixed(1))), "each bar is its share of the critical path");
  // The newest critical paths, newest first, each job with its time.
  const paths = await sec.locator("ul.plain li").allInnerTexts();
  const newest = [...PATHS].reverse().slice(0, 5);
  assert.equal(paths.length, newest.length);
  for (const [i, p] of newest.entries()) {
    const text = paths[i]!.replace(/\s+/g, " ");
    assert.ok(text.includes(`CI · ${fmtMs(p.totalMs)}`), `path ${i}: ${text}`);
    assert.ok(text.includes(p.segments.map((s) => `${s.job} ${fmtMs(s.ms)}`).join(" › ")), `path ${i} segments: ${text}`);
  }
  // Code › Delivery's key number is the same median.
  await page.evaluate(() => { location.hash = "#code?pic=delivery"; });
  await page.locator("#sum-code").getByRole("button", { name: new RegExp(`^Median critical path ${fmtMs(ci.medianPathMs).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) }).waitFor();
  assert.deepEqual(errors, []);
  await page.close();
});

// @req CI-5
test("the CI heat map in Code › Delivery's details has a row per stage, hottest first, and a column per day, each cell saying its minutes", async ({ S, request }) => {
  const ci = await api(S, request, "api/wit_ci?range=7d");
  assert.deepEqual(ci.heatmap, HEAT);
  assert.equal(ci.heatmap.granularity, "day");
  assert.deepEqual(ci.heatmap.periods, RUNS.map((r) => r.run.createdAt.slice(0, 10)), "one column per day with a run");
  const totals = ci.heatmap.minutes.map((row: number[]) => row.reduce((a, b) => a + b, 0));
  assert.deepEqual(totals, [...totals].sort((a: number, b: number) => b - a), "hottest stage first");
  assert.deepEqual([...ci.heatmap.stages].sort(), ["build", "e2e", "install", "queue", "unit"]);
  // On screen: the same rows and columns, every cell's minutes written in it.
  const { page, errors } = await openPage(S, "#code?pic=delivery&details=1");
  const map = page.getByRole("region", { name: "Critical-path minutes per stage and day" });
  await map.waitFor();
  assert.deepEqual(await map.locator("thead th").allTextContents(), ["Stage", ...HEAT.periods.map((p: string) => p.slice(5))]);
  const rows = await map.locator("tbody tr").evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent)));
  assert.deepEqual(rows, HEAT.stages.map((s: string, i: number) => [s, ...HEAT.minutes[i]!.map(String)]));
  // Shaded cells keep their text readable, in light and dark.
  assert.deepEqual(await axe(page), []);
  await page.emulateMedia({ colorScheme: "dark" });
  assert.deepEqual(await axe(page), []);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req FLOW-10 ARCH-17
test("the Code view's Pipeline group shows the main branch's build duration and success from the runs gh read, and wit_dora returns them", async ({ S, request }) => {
  // Six green main-branch runs, each from its creation to its last job's end.
  const ends = RUNS.map(({ run, jobs }) => Math.max(...jobs.map((j) => Date.parse(j.completed_at))) - Date.parse(run.createdAt));
  const median = [...ends].sort((a, b) => a - b)[2]!;
  const dora = await api(S, request, "api/wit_dora?range=30d");
  assert.equal(dora.delivery.builds, 6);
  assert.equal(dora.delivery.buildSuccess, 1);
  assert.equal(dora.delivery.buildDurationP50, median);
  const { page, errors } = await openPage(S, "#code?range=30d");
  const row = (name: string) => page.locator("#code-view .cv-met-table tr", { has: page.getByRole("rowheader", { name, exact: true }) });
  await row("Build success").waitFor({ timeout: 60_000 });
  assert.equal(await row("Build success").locator("td").first().innerText(), "100% · 6 builds");
  assert.match(await row("Build success").locator("td").nth(1).innerText(), /Good/);
  assert.equal(await row("Build duration").locator("td").first().innerText(), fmtMs(median));
  assert.match(await row("Build duration").locator("td").nth(1).innerText(), median <= 10 * MIN ? /Good/ : /Bad/);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req CI-6
test("wit_ci returns the critical paths, bottlenecks, heat map and recent runs, and wit_improvements the backlog, guardrails, experiments and savings, over the HTTP API", async ({ S, request }) => {
  const ci = await api(S, request, "api/wit_ci?range=7d");
  assert.equal(ci.runs, RUNS.length);
  assert.deepEqual(ci.paths, [...PATHS].reverse().slice(0, 10), "newest critical path first");
  assert.deepEqual(ci.recentRuns.map((r: { id: string; criticalPath: unknown }) => [r.id, r.criticalPath]), [...PATHS].reverse().map((p) => [p.runId, p.segments]), "each recent run with its critical path");
  const imp = await api(S, request, "api/wit_improvements?range=7d");
  const [ciAnswer, impAnswer] = answersFor(S, [["wit_ci", { range: "7d" }], ["wit_improvements", { range: "7d" }]]) as [unknown, any];
  assert.deepEqual(ci, ciAnswer, "the API answers as the tool does");
  assert.deepEqual(imp, impAnswer);
  assert.deepEqual(Object.keys(imp).sort(), ["backlog", "experiments", "guardrails", "savings"]);
  assert.ok(Array.isArray(imp.backlog.ranked) && imp.backlog.ranked.length > 0, "a scored backlog");
  for (const i of imp.backlog.ranked) assert.equal(typeof i.score, "number", `${i.id} is scored`);
  assert.equal(typeof imp.guardrails.ok, "boolean");
  assert.ok(Array.isArray(imp.experiments));
  assert.deepEqual(Object.keys(imp.savings).sort(), ["developerHours", "tokens"]);
});
