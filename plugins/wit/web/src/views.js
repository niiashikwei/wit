// One renderer per dashboard tab: data from Wit's tools in, HTML out. No DOM access here, so
// every view can be tested with plain data. Interactive bits carry data-action attributes that
// the page wires up: drill, crumb, group, sort, category, tab.
import { hbars, histogram, legend, lineChart, pyramid, ring, sparkline, stackedBars, treemap } from "./charts.js";
import { byId, fmtMetric, playbook, skillBars, toHash } from "./nav.js";
import {
  BAND_LABEL, bandStatus, covStatus, esc, fmtAgo, fmtBytes, fmtClock, fmtDate, fmtDay, fmtMoney,
  fmtMoneyApprox, fmtMs, fmtNum, fmtPct, fmtSpan, fmtUnit, fmtUntil, pill,
} from "./format.js";

/** Task categories in a fixed colour order; the last two share the muted "other" colour. */
export const CATEGORY_ORDER = ["feature", "bugfix", "test", "refactor", "docs", "ops", "review", "explore", "status", "approve", "chore", "interrupt"];
export const categoryColor = (c) => {
  const i = CATEGORY_ORDER.indexOf(c);
  return i >= 0 && i < 8 ? `var(--s${i + 1})` : "var(--muted)";
};
export const SCOPE_ORDER = ["claude", "mcp", "hook", "tools", "wit"];
export const SCOPE_LABEL = { claude: "Claude Code", mcp: "MCP servers", hook: "Hooks", tools: "Commands it ran", wit: "Wit", machine: "Whole machine" };
const scopeColor = (s) => (s === "machine" ? "var(--muted)" : `var(--s${SCOPE_ORDER.indexOf(s) + 1})`);

const tile = (label, value, sub = "", status = null, extra = "") =>
  `<div class="kpi${status ? ` ${status}` : ""}"><span>${esc(label)}</span><b>${esc(value)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}${extra}</div>`;
const section = (eyebrow, title, body, note = "") =>
  `<section><div class="eyebrow">${esc(eyebrow)}</div><h2>${esc(title)}</h2>${note ? `<p class="note">${note}</p>` : ""}${body}</section>`;
const empty = (text) => `<div class="notice"><p>${text}</p></div>`;

// ---------- Health ----------
export function renderHealth(d) {
  if (!d) return empty("Waiting for the first numbers…");
  const stages = d.stages
    .map(
      (s) => `<article class="stage s-${esc(s.status)}">
      <header><h3>${esc(s.label)}</h3>${pill(s.status)}</header>
      <p class="q">${esc(s.question)}</p>
      <ul>${s.metrics.map((m) => `<li><span>${esc(m.label)}</span><b>${esc(fmtUnit(m.value, m.unit))}</b><small>target ${esc(m.target)}</small></li>`).join("")}</ul>
      ${s.hint ? `<p class="hint">${esc(s.hint)}</p>` : ""}
    </article>`,
    )
    .join("");
  const dora = d.dora;
  const doraTile = (label, value, band, trend = []) =>
    `<button type="button" class="kpi kbtn ${bandStatus(band)}" data-action="tab" data-path="delivery"><span>${esc(label)}</span><b>${esc(value)}</b><small>${esc(band ? `DORA ${BAND_LABEL[band]}` : "no data yet")}</small>${sparkline(trend)}</button>`;
  const p = d.pyramid;
  const improvements = (d.improvements ?? [])
    .map((i) => `<li><b>${esc(i.title)}</b><span class="meta"> · ROI ${esc(i.roi)}</span><br><span class="meta">${esc(i.how)}</span></li>`)
    .join("");
  return `<div class="hero">${ring(d.score, { label: "SDLC health" })}<div><div class="eyebrow">SDLC health · ${d.measured} of ${d.stages.length} stages measured</div><h2>${d.score == null ? "Not enough data yet" : d.score >= 80 ? "Healthy" : d.score >= 50 ? "Some stages need a look" : "Several stages need attention"}</h2><p class="note">Each stage is as healthy as its worst measured number. Stages with no data say how to turn them on.</p></div></div>
  <div class="kpis">
    ${doraTile("Deploys", dora.deploys ? fmtUnit(dora.frequency.perWeek, "perWeek") : "–", dora.frequency.band, (dora.weeks ?? []).map((w) => w.deploys))}
    ${doraTile("Lead time", fmtMs(dora.leadTime.p50), dora.leadTime.band, (dora.weeks ?? []).map((w) => w.leadP50))}
    ${doraTile("Change failure rate", fmtPct(dora.failureRate.rate), dora.failureRate.band)}
    ${doraTile("Time to restore", fmtMs(dora.restore.p50), dora.restore.band)}
  </div>
  <div class="stages">${stages}</div>
  <div class="kpis">
    ${tile("Tasks", fmtNum(d.tokens.tasks), `${fmtNum(d.tokens.perTask)} new tokens each`)}
    ${tile("Estimated cost", fmtMoneyApprox(d.tokens.cost, d.tokens.approx), `${fmtMoneyApprox(d.tokens.costPerTask, d.tokens.approx)} a task`)}
    ${tile("Cache hit rate", fmtPct(d.tokens.cacheHit), "of input read from cache", d.tokens.cacheHit == null ? null : d.tokens.cacheHit >= 0.7 ? "good" : "warn")}
    ${tile("AI co-authored commits", fmtPct(d.ai.share), `${fmtNum(d.ai.commits)} commits`)}
    ${tile("Tests", fmtNum(p.tests), p.coverage ? `${fmtPct(p.coverage.lines)} lines covered` : "no coverage report", p.failed ? "bad" : null)}
  </div>
  ${improvements ? section("Ranked by return on effort", "Next improvements to your Claude Code setup", `<ol class="imps">${improvements}</ol>`) : ""}`;
}

// ---------- Delivery ----------
// The pipeline Claude runs on this machine (tests, checks, builds in the background), and what a
// deploy costs in Claude usage.
function renderPipeline(d) {
  const pl = d.pipeline;
  if (!pl) return "";
  const perDeploy = d.cost?.perDeploy ?? null;
  const rows = pl.steps
    .map((s) => `<tr><td><code>${esc(s.step)}</code>${s.label ? `<br><small class="meta">${esc(s.label)}</small>` : ""}</td><td class="num">${s.runs}</td><td class="num">${s.failed ? pill(s.failed / s.runs >= 0.2 ? "bad" : "warn", String(s.failed)) : "0"}</td><td class="num">${s.stopped}</td><td class="num">${esc(fmtMs(s.p50))}</td><td class="num">${esc(s.lostMs ? fmtMs(s.lostMs) : "–")}</td></tr>`)
    .join("");
  const tiles = `<div class="kpis">
    ${tile("Background runs", fmtNum(pl.runs), `${fmtMs(pl.ms)} of commands Claude ran on its own`)}
    ${tile("Runs failing", fmtPct(pl.failRate), `${pl.failed} failed · ${pl.stopped} stopped by hand`, pl.failRate == null ? null : pl.failRate <= 0.05 ? "good" : pl.failRate <= 0.15 ? "warn" : "bad")}
    ${tile("Time in failed runs", pl.lostMs ? fmtMs(pl.lostMs) : "–", "runs that had to be done again", pl.lostMs ? "warn" : null)}
    ${tile("Claude cost per deploy", perDeploy == null ? "–" : fmtMoney(perDeploy), `${fmtMoney(d.cost?.total ?? 0)} over ${d.deploys} deploys`)}
  </div>`;
  return section(
    "Tests, checks and builds Claude ran in the background",
    "Local pipeline",
    `${tiles}${rows ? `<div class="ltbl"><table><thead><tr><th>Step</th><th class="num">Runs</th><th class="num">Failed</th><th class="num">Stopped</th><th class="num">Usual time</th><th class="num">Time in failed runs</th></tr></thead><tbody>${rows}</tbody></table></div>` : empty("No background commands in this range. Steps appear when Claude runs tests, checks or builds with <code>run_in_background</code>.")}`,
    "Many projects' real pipeline runs here, before anything reaches CI. Steps are grouped by what the command does; the ones that fail most are listed first.",
  );
}

// Where CI time goes: the critical path of recent runs and the stages that take most of it.
export function renderCi(c) {
  if (!c) return "";
  if (!c.runs) return section("GitHub Actions jobs", "CI critical path", empty('No CI jobs read yet. With <code>"gh": true</code> in <code>.claude/wit.json</code>, each finished run\'s jobs are read once with the <code>gh</code> CLI.'));
  const bars = hbars(c.bottlenecks.slice(0, 8).map((b) => ({ label: b.stage, value: b.shareOfCriticalPath, sub: `${b.minutesPerWeek} min/wk · ${b.trend}`, color: b.trend === "rising" ? "var(--s8)" : "var(--s1)" })), { fmt: fmtPct });
  const paths = c.paths.slice(0, 5).map((p) => `<li><span class="meta">${esc(fmtDate(p.startedAt))} · ${esc(p.workflow)} · ${esc(fmtMs(p.totalMs))}</span><br>${p.segments.map((s) => `<span class="tag${s.stage === "queue" ? " t-warn" : ""}">${esc(s.job)} ${esc(fmtMs(s.ms))}</span>`).join(" › ")}</li>`).join("");
  return section("GitHub Actions jobs", "CI critical path", `<div class="kpis">${tile("Runs with jobs", fmtNum(c.runs))}${tile("Median critical path", fmtMs(c.medianPathMs))}</div><div class="grid2"><div>${bars}</div><ul class="plain">${paths}</ul></div>${ciHeat(c.heatmap)}`, "Stages ranked by their share of the time someone waited on CI; waits for a runner count as queue.");
}

/** CI-5: critical-path minutes per stage and day (or week), hottest stage first; each cell says its minutes, its shade only repeats them. */
function ciHeat(h) {
  if (!h?.periods?.length) return "";
  const caption = h.granularity === "week" ? "Critical-path minutes per stage and week (starting Monday)" : "Critical-path minutes per stage and day";
  const top = Math.max(...h.minutes.flat(), 0);
  const shade = (m) => (top ? Math.round((m / top) * 100) / 100 : 0);
  const head = h.periods.map((p) => `<th scope="col">${esc(p.slice(5))}</th>`).join("");
  const rows = h.stages.map((stage, i) => `<tr><th scope="row">${esc(stage)}</th>${h.minutes[i].map((m) => `<td class="heat" style="--heat:${shade(m)}">${esc(String(m))}</td>`).join("")}</tr>`).join("");
  return `<div class="ltbl heatmap" tabindex="0" role="region" aria-label="${esc(caption)}"><table><caption class="sr">${esc(caption)}</caption><thead><tr><th scope="col">Stage</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

export function renderDelivery(d, jobs = null) {
  if (!d) return empty("Waiting for the first numbers…");
  const weeks = d.weeks.map((w) => ({ label: fmtDay(fmtDate(w.week)), values: { ok: w.deploys - w.failed, failed: w.failed } }));
  const ci = d.ci;
  const recent = d.recent
    .map(
      (r) => `<tr><td>${esc(fmtDate(r.at))}</td><td class="mono">${esc(r.sha ?? r.id)}</td><td>${esc(r.subject ?? "")}${r.ai ? ' <span class="tag t-ai">AI</span>' : ""}</td><td class="num">${esc(fmtMs(r.leadMs))}</td><td>${r.failed ? pill("bad", `${r.failed.cause}${r.failed.restoreMs != null ? ` · fixed in ${fmtMs(r.failed.restoreMs)}` : ""}`) : r.status === "pending" ? pill("unknown", "pending") : pill("good", "ok")}</td></tr>`,
    )
    .join("");
  const card = (label, value, band, sub) =>
    `<div class="kpi ${bandStatus(band)}"><span>${esc(label)}</span><b>${esc(value)}</b><small>${esc(band ? `${BAND_LABEL[band]} · ${sub}` : sub)}</small></div>`;
  return `<div class="kpis">
    ${card("Deployment frequency", d.deploys ? fmtUnit(d.frequency.perWeek, "perWeek") : "–", d.frequency.band, `${d.deploys} deploys`)}
    ${card("Lead time for changes", fmtMs(d.leadTime.p50), d.leadTime.band, `p90 ${fmtMs(d.leadTime.p90)}`)}
    ${card("Change failure rate", fmtPct(d.failureRate.rate), d.failureRate.band, `${d.failureRate.failed} failed`)}
    ${card("Time to restore", fmtMs(d.restore.p50), d.restore.band, `${d.restore.samples} restores`)}
  </div>
  <p class="note">Deploys come from <b>${esc(d.source === "gh" ? "GitHub" : "git")}</b> (rule <code>${esc(d.rule)}</code>${d.ruleDetected ? `, picked from this project's tags and branches: set <code>"deploy"</code> in <code>.claude/wit.json</code> to choose` : ""}, over ${esc(d.range)}). A deploy fails when a revert of its change, a hotfix or rollback, a failed status or an incident follows it. Bands follow the DORA State of DevOps thresholds.</p>
  ${section("Per week", "Deploys", `${legend([{ label: "succeeded", color: "var(--s1)" }, { label: "failed", color: "var(--s8)" }])}<div class="chart">${stackedBars(weeks, ["ok", "failed"], { label: "Deploys per week", color: (k) => (k === "ok" ? "var(--s1)" : "var(--s8)"), keyLabel: (k) => (k === "ok" ? "succeeded" : "failed") })}</div>`)}
  <div class="grid2">
    ${section("Distribution", "Lead time for changes", `<div class="chart">${histogram(d.leadHistogram, { label: "Lead time distribution" })}</div>`)}
    ${section("GitHub Actions", "CI", ci.runs ? `<div class="kpis">${tile("Runs passing", fmtPct(ci.passRate), `${ci.runs} runs`, ci.passRate >= 0.9 ? "good" : ci.passRate >= 0.75 ? "warn" : "bad")}${tile("Median run", fmtMs(ci.p50))}</div>${hbars(ci.workflows.slice(0, 6).map((w) => ({ label: w.workflow, value: w.runs ? w.failed / w.runs : 0, sub: `${w.failed}/${w.runs} failed · p50 ${fmtMs(w.p50)}`, color: "var(--s8)" })), { fmt: fmtPct })}` : empty('No CI runs read. Add <code>"gh": true</code> to <code>.claude/wit.json</code> to read GitHub Actions with the <code>gh</code> CLI.'))}
  </div>
  ${renderCi(jobs)}
  ${renderPipeline(d)}
  ${section("Newest first", "Recent deploys", d.recent.length ? `<div class="ltbl"><table><thead><tr><th>When</th><th>Change</th><th>What</th><th class="num">Lead time</th><th>Result</th></tr></thead><tbody>${recent}</tbody></table></div>` : empty("No deploys in this range."))}`;
}

// ---------- Tests ----------
const LAYER_NAME = { unit: "Unit", integration: "Integration", e2e: "End-to-end" };
const nodeStatus = (n) => (n.failed ? "bad" : covStatus(n.coverage?.lines ?? null));
const covText = (n) => (n.coverage ? `${fmtPct(n.coverage.lines)} lines${n.coverage.branches != null ? ` · ${fmtPct(n.coverage.branches)} branches` : ""}` : "–");

export function renderTests(d, state = {}) {
  if (!d) return empty("Waiting for the first numbers…");
  const grouping = d.grouping;
  const n = d.node;
  const top = d.pyramid;
  const crumbs = [`<button type="button" class="crumb" data-action="crumb" data-path="">${grouping === "feature" ? "All features" : "Pyramid"}</button>`]
    .concat(d.path.map((seg, i) => `<button type="button" class="crumb" data-action="crumb" data-path="${esc(d.path.slice(0, i + 1).join("|"))}">${esc(i === 0 && grouping === "layer" ? (LAYER_NAME[seg] ?? seg) : seg)}</button>`))
    .join('<span aria-hidden="true">›</span>');
  const level = d.levels[d.path.length];
  const kids = n.children ?? [];
  const pathOf = (k) => [...d.path, k].join("|");
  let body;
  if (!d.path.length && grouping === "layer")
    body = `<div class="pyr-wrap"><div class="chart">${pyramid(kids.map((c) => ({ key: c.key, tests: c.tests, coverage: c.coverage?.lines ?? null, status: nodeStatus(c) })))}</div>
      <div class="pyr-side">${kids.map((c) => `<button type="button" class="kpi kbtn ${nodeStatus(c)}" data-action="drill" data-path="${esc(c.key)}"><span>${esc(LAYER_NAME[c.key] ?? c.key)}</span><b>${fmtNum(c.tests)}</b><small>${esc(`${covText(c)}${c.coverageScope ? ` (${c.coverageScope})` : ""}`)}</small><small>${esc(`${c.passed} passed · ${c.failed} failed · ${c.notRun} not run`)}</small></button>`).join("")}</div></div>`;
  else if (level === "test")
    body = `<div class="ltbl"><table><thead><tr><th>Test</th><th>Line</th><th>Result</th><th class="num">Time</th><th>Tags</th></tr></thead><tbody>${kids.map((c) => `<tr><td>${esc(c.label)}${c.leaf.flaky ? ' <span class="tag t-warn">flaky</span>' : ""}</td><td class="mono">${c.leaf.line || "–"}</td><td>${c.leaf.status ? pill(c.leaf.status === "passed" ? "good" : c.leaf.status === "failed" ? "bad" : "unknown", c.leaf.status) : pill("unknown", "not run")}</td><td class="num">${esc(fmtMs(c.leaf.durationMs))}</td><td>${c.leaf.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join(" ")}</td></tr>`).join("")}</tbody></table></div>`;
  else
    body = `${kids.length > 1 ? `<div class="chart">${treemap(kids.filter((c) => c.tests).slice(0, 60).map((c) => ({ key: pathOf(c.key), label: c.label, value: c.tests, status: nodeStatus(c), sub: `${c.tests} tests · ${c.coverage ? fmtPct(c.coverage.lines) : "no cov."}`, tip: `${c.label}: ${c.tests} tests, ${covText(c)}` })), { label: `Tests by ${level}` })}</div>` : ""}
    <div class="ltbl"><table><thead><tr><th>${esc(level)}</th><th class="num">Tests</th><th class="num">Passed</th><th class="num">Failed</th><th class="num">Not run</th><th class="num">Flaky</th><th>Coverage</th><th class="num">Time</th></tr></thead><tbody>${kids.map((c) => `<tr data-action="drill" data-path="${esc(pathOf(c.key))}" tabindex="0"><td>${esc(c.label)}</td><td class="num">${c.tests}</td><td class="num">${c.passed}</td><td class="num">${c.failed}</td><td class="num">${c.notRun}</td><td class="num">${c.flaky}</td><td>${esc(covText(c))}</td><td class="num">${esc(fmtMs(c.durationMs))}</td></tr>`).join("")}</tbody></table></div>`;
  const hist = d.history;
  const cov = hist.coverage.map((c) => ({ at: c.at, v: c.lines ?? 0 }));
  const unit = top.children?.find((c) => c.key === "unit")?.tests ?? 0;
  const e2e = top.children?.find((c) => c.key === "e2e")?.tests ?? 0;
  // PYR-3: inverted when end-to-end tests outnumber unit tests; a description, never a grade.
  const shape = top.tests ? (e2e > unit ? "inverted" : "pyramid") : null;
  return `<div class="bar"><div class="seg" role="group" aria-label="Group tests by"><button type="button" data-action="group" data-path="layer" aria-pressed="${grouping === "layer"}">By layer</button><button type="button" data-action="group" data-path="feature" aria-pressed="${grouping === "feature"}">By feature</button></div><nav class="crumbs" aria-label="Where you are">${crumbs}</nav></div>
  <div class="kpis">
    ${tile("Tests here", fmtNum(n.tests), `${n.passed} passed · ${n.failed} failed · ${n.skipped} skipped`, n.failed ? "bad" : null)}
    ${tile("Coverage", n.coverage ? fmtPct(n.coverage.lines) : "–", n.coverage ? `${fmtNum(n.coverage.linesHit)}/${fmtNum(n.coverage.linesTotal)} lines${n.coverageScope ? ` · ${n.coverageScope}` : ""}` : "no coverage report", covStatus(n.coverage?.lines ?? null))}
    ${tile("Branch coverage", n.coverage?.branches != null ? fmtPct(n.coverage.branches) : "–", n.coverage?.branchesTotal ? `${fmtNum(n.coverage.branchesHit)}/${fmtNum(n.coverage.branchesTotal)} branches` : "")}
    ${tile("Flaky", fmtNum(n.flaky), "passed and failed in recent runs", n.flaky ? "warn" : null)}
    ${tile("Time", fmtMs(n.durationMs), "latest results")}
    ${shape ? tile("Shape", shape === "pyramid" ? "Pyramid" : "Inverted", `${fmtPct(unit / top.tests)} unit tests`) : ""}
  </div>
  ${d.scope ? `<p class="note tests-scope">Only <code>${esc(d.scope)}</code>: the tests in it or named after its files, and the coverage of its code.</p>` : ""}
  ${body}
  <div class="grid2">
    ${section("Coverage over time", "Line coverage", `<div class="chart">${lineChart([{ label: "line coverage", points: cov }], { fmt: (v) => fmtPct(v), max: 1, xLabel: fmtDate, empty: "No coverage reports read yet." })}</div>`)}
    ${section("Each recorded run", "Tests and failures", `<div class="chart">${lineChart([{ label: "tests", points: hist.runs.map((r) => ({ at: r.at, v: r.tests })) }, { label: "failed", points: hist.runs.map((r) => ({ at: r.at, v: r.failed })), color: "var(--s8)" }], { xLabel: fmtDate, empty: "No JUnit results read yet." })}</div>`)}
  </div>
  <div class="grid2">
    ${section("Slowest", "Slowest tests", d.slowest.length ? hbars(d.slowest.map((t) => ({ label: t.name, value: t.durationMs, sub: fmtMs(t.durationMs) }))) : empty("Needs JUnit results with times."))}
    ${section("Unstable", "Failing and flaky", d.failing.length + d.flaky.length ? `<ul class="plain">${[...d.failing.map((t) => `<li>${pill("bad", "failing")} ${esc(t.name)} <span class="meta">${esc(t.file)}</span></li>`), ...d.flaky.map((t) => `<li>${pill("warn", "flaky")} ${esc(t.name)} <span class="meta">${esc(t.file)}</span></li>`)].join("")}</ul>` : empty("None in the latest results."))}
  </div>
  ${section("Sources", "Reports read", d.reports.length ? `<ul class="plain">${d.reports.map((r) => `<li><code>${esc(r.path)}</code> <span class="meta">${esc(r.framework)} · ${r.versions} versions · ${esc(fmtAgo(r.at))}${r.layer ? ` · ${esc(r.layer)} layer` : ""}</span></li>`).join("")}</ul>` : "", 'Tests are found in the source and joined with JUnit XML results; coverage comes from lcov, Cobertura, JaCoCo, coverage.py JSON, Istanbul JSON or Go profiles your test runs write. Layers come from folder and file conventions, or <code>"layers"</code> in <code>.claude/wit.json</code>.')}`;
}

// ---------- Tokens & cost ----------
/** Tasks listed before the Show more button. */
export const TASK_PAGE = 25;

export function renderTokens(d, state = {}) {
  if (!d) return empty("Waiting for the first numbers…");
  const t = d.totals;
  const cats = CATEGORY_ORDER.filter((c) => d.byCategory.some((b) => b.category === c));
  const days = d.days.map((x) => ({ label: fmtDay(x.day), values: Object.fromEntries(cats.map((c) => [c, x[c] ?? 0])) }));
  const sortBtn = (k, label) => `<button type="button" data-action="sort" data-path="${k}" aria-pressed="${(state.sort ?? "tokens") === k}">${label}</button>`;
  const shown = state.show ?? TASK_PAGE;
  const more = d.list.length - shown;
  const rows = d.list
    .slice(0, shown)
    .map(
      (x) => `<tr><td>${esc(new Date(x.at).toLocaleString([], { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }))}</td><td><span class="tag" style="border-left:3px solid ${categoryColor(x.category)}">${esc(x.category)}</span></td><td class="prompt"><details><summary>${esc(x.prompt)}</summary><div class="meta">${esc(`${x.toolCalls} tool calls (${x.toolErrors} failed) · ${x.agents} agents · skills: ${x.skills.join(", ") || "none"} · ${Object.entries(x.models).map(([m, v]) => `${m} ${fmtNum(v)}`).join(", ")}`)}</div>${x.files.length ? `<div class="meta">Edited: ${x.files.map((f) => `<code>${esc(f)}</code>`).join(" ")}</div>` : ""}</details>${x.corrected ? ' <span class="tag t-warn">corrected next</span>' : ""}</td><td>${x.fit && x.fit.verdict !== "unknown" ? `<span title="${esc(x.fit.why)}">${pill(VERDICT_STATUS[x.fit.verdict], x.fit.verdictLabel)}</span>` : '<span class="meta">–</span>'}</td><td class="num">${fmtNum(x.tokensNew)}</td><td class="num">${fmtNum(x.tokensCached)}</td><td class="num">${x.priced === false ? "unpriced" : fmtMoney(x.cost)}</td><td class="num">${fmtMs(x.durationMs)}</td></tr>`,
    )
    .join("");
  return `<div class="kpis">
    ${tile("New tokens", fmtNum(t.tokensNew), `${fmtNum(t.tasks)} tasks`)}
    ${tile("Cached reads", fmtNum(t.tokensCached), `${fmtPct(t.cacheHit)} of input from cache`)}
    ${tile("Estimated cost", fmtMoneyApprox(t.cost, t.approx), "list prices, an estimate")}
    ${tile("Per task", fmtNum(t.perTask), `${fmtMoneyApprox(t.costPerTask, t.approx)} each`)}
    ${tile("Corrected tasks", fmtPct(t.tasks ? t.corrected / t.tasks : null), `${t.corrected} followed by a correction`, t.tasks ? (t.corrected / t.tasks <= 0.1 ? "good" : "warn") : null)}
  </div>
  ${section("New tokens per day, by task category", "Where the tokens go", cats.length ? `${legend(cats.map((c) => ({ label: c, color: categoryColor(c) })))}<div class="chart">${stackedBars(days, cats, { label: "New tokens per day by category", color: categoryColor })}</div>` : empty("No tasks in this range."))}
  <div class="grid2">
    ${section("Tokens and cost by task category", "By category", hbars(d.byCategory.map((c) => ({ label: c.category, value: c.tokensNew, sub: `${fmtNum(c.tokensNew)} · ${c.priced === false ? "unpriced" : fmtMoney(c.cost)} · ${c.tasks} tasks · ${fmtNum(c.tokensNew / c.tasks)} each`, color: categoryColor(c.category), action: "category", path: c.category }))))}
    ${section("Every reply in range · right-sized: with overpowered work on the suggested model", "By model", hbars(d.byModel.map((m, i) => ({ label: m.model, value: m.tokensNew, sub: `${fmtNum(m.tokensNew)} · ${m.priced === false ? "unpriced" : `${m.approx ? "≈" : ""}${fmtMoney(m.cost)}`}${m.rightSized != null && m.rightSized < m.cost - 0.005 ? ` · right-sized ${fmtMoney(m.rightSized)}` : ""}`, color: `var(--s${(i % 8) + 1})` }))))}
  </div>
  ${(d.byBranch ?? []).length ? section("Every reply records its git branch: feature work costed whole, across prompts, sessions and agents", "By branch", `<div class="ltbl"><table><thead><tr><th>Branch</th><th class="num">Cost</th><th class="num">New tokens</th><th class="num">Cached reads</th><th class="num">Replies</th><th class="num">Sessions</th><th>Last active</th></tr></thead><tbody>${d.byBranch.map((b) => `<tr><td class="mono">${b.branch ? esc(b.branch) : '<span class="meta">no branch</span>'}</td><td class="num">${fmtMoney(b.cost)}</td><td class="num">${fmtNum(b.tokensNew)}</td><td class="num">${fmtNum(b.tokensCached)}</td><td class="num">${fmtNum(b.replies)}</td><td class="num">${b.sessions}</td><td>${esc(fmtDate(b.lastAt))}</td></tr>`).join("")}</tbody></table></div>`) : ""}
  ${section(`${d.count} tasks${state.category ? ` in ${state.category}` : ""} · a task is one prompt and everything it set off`, "Tasks", `<div class="bar"><div class="seg" role="group" aria-label="Sort tasks by">${sortBtn("tokens", "Tokens")}${sortBtn("cost", "Cost")}${sortBtn("duration", "Time")}${sortBtn("recent", "Newest")}</div>${state.category ? `<div class="scope"><button type="button" data-action="category" data-path="">${esc(state.category)}</button></div>` : ""}</div>${d.list.length ? `<div class="ltbl"><table><thead><tr><th>When</th><th>Category</th><th>Prompt</th><th>Model fit</th><th class="num">New</th><th class="num">Cached</th><th class="num">Cost</th><th class="num">Time</th></tr></thead><tbody>${rows}</tbody></table></div>${more > 0 ? `<p><button type="button" class="btn" data-action="more-tasks">Show ${Math.min(more, TASK_PAGE)} more (${more} not shown)</button></p>` : ""}` : empty("No tasks.")}`)}`;
}

// ---------- AI effectiveness ----------
// How work flows between you, the main session and its agents.
function renderFlow(q) {
  const w = q.waiting;
  const o = q.orchestration;
  const rv = q.reviewers ?? [];
  if (!w || !o) return "";
  const tiles = `<div class="kpis">
    ${tile("Sessions waited on you", w.answered ? fmtMs(w.totalMs) : "–", `${w.blocking} questions, plans and go-aheads that stopped work`, w.slow >= 3 ? "warn" : null)}
    ${tile("Usual time to answer", fmtMs(w.p50), w.p90 == null ? "" : `slowest tenth over ${fmtMs(w.p90)}`, w.p90 == null ? null : w.p90 <= 15 * 60_000 ? "good" : "warn")}
    ${tile("Main session's share", fmtPct(o.mainShare), `${fmtMoney(o.main)} main · ${fmtMoney(o.agents)} agents`, o.mainShare == null || o.agents === 0 ? null : o.mainShare <= 0.6 ? "good" : "warn")}
    ${tile("Reviewers' catch rate", fmtPct(catchRate(rv)), `${rv.reduce((n, r) => n + r.changes, 0)} change requests in ${rv.reduce((n, r) => n + r.approved + r.changes, 0)} verdicts`)}
  </div>`;
  const sessions = o.sessions.length
    ? `<div class="ltbl"><table><thead><tr><th>Session</th><th class="num">Main</th><th class="num">Agents</th><th class="num">Main's share</th></tr></thead><tbody>${o.sessions.map((s) => `<tr><td>${esc(s.title ?? s.session.slice(0, 8))}</td><td class="num">${fmtMoney(s.main)}</td><td class="num">${fmtMoney(s.agents)}</td><td class="num">${fmtPct(s.mainShare)}</td></tr>`).join("")}</tbody></table></div>`
    : empty("No sessions started agents in this range.");
  const reviews = rv.length
    ? `<div class="ltbl"><table><thead><tr><th>Reviewer</th><th class="num">Runs</th><th class="num">Changes</th><th class="num">Catch rate</th><th class="num">Cost</th></tr></thead><tbody>${rv.map((r) => `<tr><td>${esc(r.name)}</td><td class="num">${r.runs}</td><td class="num">${r.changes}</td><td class="num">${r.catchRate == null ? pill("unknown", "no verdict") : fmtPct(r.catchRate)}</td><td class="num" title="${r.costPerCatch == null ? "" : `${fmtMoney(r.costPerCatch)} per change request`}">${fmtMoney(r.cost)}</td></tr>`).join("")}</tbody></table></div>`
    : empty("No review agents ran in this range.");
  return `${tiles}<div class="grid2">
    ${section("What the session you talk to costs next to its agents", "Main session and agents", sessions, "The main session plans, hands out work and reads results back; its context grows with every agent report. A high share means work agents could do on a cheaper model stays in the main thread.")}
    ${section("How often each reviewer finds something", "Reviewers", reviews, "Catch rate: change requests among verdicts; hover a cost for what each change request cost. A reviewer with no verdict line can't be counted; one that never asks for changes may not be worth its cost.")}
  </div>`;
}

const catchRate = (rv) => {
  const verdicts = rv.reduce((n, r) => n + r.approved + r.changes, 0);
  return verdicts ? rv.reduce((n, r) => n + r.changes, 0) / verdicts : null;
};

const bandLabel = (b) => (b.max == null ? `over ${fmtNum(b.min)}` : `${fmtNum(b.min)}–${fmtNum(b.max)}`);

/** Where the main session's money and time go in ways a change of habit can cut. */
export function renderLevers(l) {
  if (!l || !l.context.replies) return "";
  const c = l.context;
  const ci = l.ci;
  const hot = l.hooks.filter((h) => h.hot);
  const tiles = `<div class="kpis">
    ${tile("Context over 200k", fmtMoney(c.overCap), `${fmtPct(c.overCapShare)} of the main sessions' bill · ${fmtPct(c.heavyShare)} of replies`, c.overCapShare <= 0.15 ? "good" : c.overCapShare <= 0.35 ? "warn" : "bad")}
    ${tile("Watching CI and PRs", fmtMoney(ci.cost), `${fmtNum(ci.calls)} checks from the main session · ${fmtMoney(ci.perCall)} each`, ci.cost <= 5 ? "good" : ci.cost <= 50 ? "warn" : "bad")}
    ${tile("Hooks on every call", fmtMs(hot.reduce((s, h) => s + h.lostMs, 0)), hot.length ? `added by ${hot.map((h) => h.name).join(", ")}` : "no slow hook runs on every call", hot.length ? "warn" : "good")}
  </div>`;
  const bands = hbars(c.bands.filter((b) => b.replies).map((b) => ({ label: `${bandLabel(b)} tokens`, value: b.cost, sub: `${fmtMoney(b.cost)} · ${fmtNum(b.replies)} replies` })), { fmt: fmtMoney, colorIndex: 0 });
  const kinds = ci.kinds.length ? `<h3 class="sub">Checks on CI and PRs, by kind</h3>${hbars(ci.kinds.map((k) => ({ label: k.kind, value: k.cost, sub: `${fmtMoney(k.cost)} · ${fmtNum(k.calls)} checks` })), { fmt: fmtMoney, colorIndex: 2 })}` : "";
  const hooks = l.hooks.length ? `<h3 class="sub">Hooks that run most, by time added</h3><div class="ltbl"><table><thead><tr><th>Hook</th><th>Event</th><th class="num">Runs</th><th class="num">p50</th><th class="num">Added in all</th></tr></thead><tbody>${l.hooks.map((h) => `<tr><td>${esc(h.name)}${h.hot ? " · every call" : ""}</td><td>${esc(h.event ?? "–")}</td><td class="num">${fmtNum(h.runs)}</td><td class="num">${fmtMs(h.p50)}</td><td class="num">${fmtMs(h.lostMs)}</td></tr>`).join("")}</tbody></table></div>` : "";
  return section(
    "What would cut the bill and the waiting",
    "Cost levers",
    `${tiles}<h3 class="sub">Main-session cost by context carried per reply</h3>${bands}${kinds}${hooks}`,
    "Every reply re-reads the whole conversation from cache, so a reply at 800k tokens costs four times one at 200k. “Context over 200k” is the cache reads above that line: what starting fresh or compacting sooner would have saved. A check on CI from the main session is one more such reply; a background watcher reports once. Hook time is what each run took over 100 ms, about what a fast hook takes.",
  );
}

export function renderAI(q, tasks) {
  if (!q) return empty("Waiting for the first numbers…");
  const r = q.rework;
  const e = q.efficiency;
  const p = q.process;
  const weeks = q.weeks.map((w) => ({ label: fmtDay(fmtDate(w.week)), values: { ai: w.aiCommits, other: w.commits - w.aiCommits } }));
  // undefined: the task report has not answered yet (its table waits); null: there is none.
  const cats = (tasks?.byCategory ?? []).filter((c) => c.tasks);
  return `<div class="kpis">
    ${tile("AI co-authored commits", fmtPct(q.ai.share), `${q.ai.commits} of ${q.commits} commits · ${fmtPct(q.ai.lineShare)} of lines`)}
    ${tile("AI lines redone in 14 days", fmtPct(r.ai.rate, 1), r.human.rate != null ? `others: ${fmtPct(r.human.rate, 1)}` : `${fmtNum(r.ai.reworked)} of ${fmtNum(r.ai.added)} lines`, r.ai.rate == null ? null : r.ai.rate <= 0.1 ? "good" : r.ai.rate <= 0.2 ? "warn" : "bad")}
    ${tile("Tokens per AI commit", fmtNum(e.tokensPerCommit), `${fmtMoney(e.costPerCommit)} each`)}
    ${tile("Tokens per AI line", fmtNum(e.tokensPerLine), "new tokens ÷ lines added")}
    ${tile("Cache hit rate", fmtPct(e.cacheHit), "higher is cheaper", e.cacheHit == null ? null : e.cacheHit >= 0.7 ? "good" : "warn")}
  </div>
  <div class="kpis">
    ${tile("Context per reply", e.contextPerReply == null ? "–" : fmtNum(e.contextPerReply), "tokens re-read on every reply", e.contextPerReply == null ? null : e.contextPerReply <= 150_000 ? "good" : e.contextPerReply <= 300_000 ? "warn" : "bad")}
    ${tile("Re-reading context", fmtMoney(e.cacheReadCost), e.cacheReadShare == null ? "no cost yet" : `${fmtPct(e.cacheReadShare)} of the bill`, e.cacheReadShare == null ? null : e.cacheReadShare <= 0.5 ? "good" : "warn")}
    ${tile("Compactions", fmtNum(p.compactions), `in ${p.sessions} sessions · they shrink the context`)}
    ${e.reported ? tile("Cost Claude Code reports", fmtMoney(e.reported.cost), `${e.reported.sessions} session${e.reported.sessions === 1 ? "" : "s"}, whole life · Wit estimates ${fmtMoney(e.reported.estimate)} for their main threads`) : ""}
    ${tile("API errors", fmtNum(p.apiErrors), "calls retried: the session stalled", p.apiErrors ? "warn" : null)}
    ${tile("Gone quiet", fmtNum(p.silentTurns), "turns Claude worked without a word", p.silentTurns ? "warn" : null)}
  </div>
  <div class="kpis">
    ${tile("Corrections", fmtPct(p.correctionRate), `${p.corrections ?? 0} prompts pushed back`, p.correctionRate == null ? null : p.correctionRate <= 0.1 ? "good" : "warn")}
    ${tile("Interrupts", fmtNum(p.interrupts), "you stopped Claude mid-task")}
    ${tile("Permission denials", fmtNum(p.denials), "tool calls you turned down")}
    ${tile("Hooks hold each prompt", p.hookWaitPerPrompt == null ? "–" : fmtMs(p.hookWaitPerPrompt), `${fmtMs(p.hookWaitMs)} waiting in all: before prompts, tool calls and turn ends`, p.hookWaitPerPrompt == null ? null : p.hookWaitPerPrompt <= 10_000 ? "good" : p.hookWaitPerPrompt <= 30_000 ? "warn" : "bad")}
    ${tile("Pull requests", fmtNum(p.prs), "opened or worked on in sessions")}
    ${tile("Tool calls failing", fmtPct(p.toolErrorRate, 1), `${fmtNum(p.toolCalls)} calls`, p.toolErrorRate == null ? null : p.toolErrorRate <= 0.05 ? "good" : "warn")}
  </div>
  ${renderFlow(q)}
  ${renderLevers(q.levers)}
  ${e.heavySessions.length ? section("Sessions carrying the most context", "Heavy sessions", `<div class="ltbl"><table><thead><tr><th>Session</th><th class="num">Replies</th><th class="num">Context per reply</th><th class="num">Re-reading cost</th><th class="num">All cost</th><th>Last active</th></tr></thead><tbody>${e.heavySessions.map((s) => `<tr><td class="mono">${esc(s.session.slice(0, 8))}</td><td class="num">${fmtNum(s.replies)}</td><td class="num">${fmtNum(s.contextPerReply)}</td><td class="num">${fmtMoney(s.cacheReadCost)}</td><td class="num">${fmtMoney(s.cost)}</td><td>${esc(fmtDate(s.lastAt))}</td></tr>`).join("")}</tbody></table></div>`, "Every reply re-reads the whole conversation, even from cache. Over 200k tokens a reply, handing separable work to a new session or compacting between features costs less and answers faster.") : ""}
  ${section("Commits per week", "How much Claude writes", `${legend([{ label: "Claude co-authored", color: "var(--s7)" }, { label: "other", color: "var(--s1)" }])}<div class="chart">${stackedBars(weeks, ["ai", "other"], { label: "Commits per week", color: (k) => (k === "ai" ? "var(--s7)" : "var(--s1)"), keyLabel: (k) => (k === "ai" ? "Claude co-authored" : "other") })}</div>`, "A commit counts as Claude's when it carries a <code>Co-Authored-By: Claude</code> trailer or Claude Code's footer. Redone lines: lines later commits removed from the same file within 14 days, at most the lines added (an estimate).")}
  ${section("Which kinds of work cost the most, and get corrected most", "By task category", tasks === undefined ? empty("Waiting for the first numbers…") : cats.length ? `<div class="ltbl"><table><thead><tr><th>Category</th><th class="num">Tasks</th><th class="num">Tokens each</th><th class="num">Cost each</th><th class="num">Time each</th><th class="num">Corrected</th><th class="num">Tool errors</th></tr></thead><tbody>${cats.map((c) => `<tr><td><span class="tag" style="border-left:3px solid ${categoryColor(c.category)}">${esc(c.category)}</span></td><td class="num">${c.tasks}</td><td class="num">${fmtNum(c.tokensNew / c.tasks)}</td><td class="num">${c.priced === false ? "unpriced" : fmtMoney(c.cost / c.tasks)}</td><td class="num">${fmtMs(c.durationMs / c.tasks)}</td><td class="num">${fmtPct(c.corrected / c.tasks)}</td><td class="num">${fmtPct(c.toolCalls ? c.toolErrors / c.toolCalls : null)}</td></tr>`).join("")}</tbody></table></div>` : empty("No tasks in this range."))}`;
}

// ---------- Status ----------
export const ASK_LABEL = { question: "Question", plan: "Plan to approve", ask: "Go-ahead", api: "Sign-in" };
export const KIND_LABEL = { command: "Command", agent: "Agent", monitor: "Monitor", ci: "CI", deploy: "Deploy" };
const STATE_PILL = { waiting: ["warn", "Waiting on you"], working: ["good", "Working"], idle: ["unknown", "Idle"] };
const who = (x) => esc(x.title ?? (x.session ? x.session.slice(0, 8) : "–"));

/** When a piece of work should finish, and how far along it is against the usual time. */
function finish(f, now) {
  if (f.eta == null) return { text: "no history yet", bar: "", status: null };
  const share = Math.min(1, (now - f.startedAt) / f.p90);
  const status = f.overdue ? "bad" : now > f.eta ? "warn" : "good";
  const text = f.overdue
    ? `overdue: usually done by ${fmtClock(f.startedAt + f.p90)}`
    : now > f.eta
      ? `running long: usually ${fmtMs(f.p50)}, done by ${fmtClock(f.startedAt + f.p90)} at the latest`
      : `about ${fmtClock(f.eta)} (${fmtUntil(f.eta, now)})`;
  const bar = `<span class="eta-bar" role="img" aria-label="${esc(`${Math.round(share * 100)}% of the usual time`)}"><i class="s-${status}" style="width:${(share * 100).toFixed(0)}%"></i></span>`;
  return { text, bar, status };
}

export function renderStatus(d, now = d?.now ?? Date.now()) {
  if (!d) return empty("Waiting for the first numbers…");
  const working = d.sessions.filter((s) => s.state === "working").length;
  const late = d.inFlight.filter((f) => f.overdue).length;
  return `<div class="kpis">
    ${tile("Waiting on you", fmtNum(d.waiting.length), d.waiting.length ? `oldest ${fmtAgo(Math.min(...d.waiting.map((w) => w.since)), now)}` : "nothing to answer", d.waiting.length ? "warn" : "good")}
    ${tile("Running now", fmtNum(d.inFlight.length), late ? `${late} running past the usual time` : "commands, agents, monitors and CI", late ? "bad" : null)}
    ${tile("Sessions working", fmtNum(working), `${d.sessions.length} active in the last day`)}
    ${tile("Finished lately", fmtNum(d.recent.length), `${d.recent.filter((r) => r.status !== "completed" && r.status !== "success").length} failed or stopped, last six hours`)}
  </div>
  ${section("Questions, plans and go-aheads with no answer yet", "Waiting on you", d.waiting.length
    ? `<ul class="asks">${d.waiting.map((w) => `<li>${pill(w.blocked ? "warn" : "unknown", ASK_LABEL[w.kind] ?? w.kind)} <b>${who(w)}</b> <span class="meta">${esc(fmtAgo(w.since, now))}${w.blocked ? " · the session is stopped until you answer" : ""}</span><p>${esc(w.text ?? "")}</p></li>`).join("")}</ul>`
    : empty("Nothing is waiting on you."))}
  ${section("Work running on its own, with when it should finish", "Running now", d.inFlight.length
    ? `<div class="ltbl"><table><thead><tr><th>What</th><th>Kind</th><th>Session</th><th>Started</th><th>Should finish</th></tr></thead><tbody>${d.inFlight.map((f) => {
        const e = finish(f, now);
        return `<tr><td>${esc(f.label ?? "–")}${f.detail ? `<div class="meta">${esc(f.detail)}</div>` : ""}</td><td><span class="tag">${esc(KIND_LABEL[f.kind] ?? f.kind)}</span></td><td>${f.session ? who(f) : '<span class="meta">GitHub</span>'}</td><td>${esc(fmtAgo(f.startedAt, now))}</td><td>${e.status ? pill(e.status, e.text) : `<span class="meta">${esc(e.text)}</span>`}${e.bar}${f.samples ? `<div class="meta">from ${f.samples} earlier runs</div>` : ""}</td></tr>`;
      }).join("")}</tbody></table></div>`
    : empty("Nothing is running in the background."), `Finish times are the usual time for the same kind of work: the median of earlier runs, and the 90th percentile as the point it counts as overdue.${d.unreported ? ` ${d.unreported} older background ${d.unreported === 1 ? "job" : "jobs"} started in the last day never reported back (the app may have been quit) and ${d.unreported === 1 ? "is" : "are"} not listed.` : ""}`)}
  ${section("Active in the last day", "Sessions", d.sessions.length
    ? `<div class="ltbl"><table><thead><tr><th>Session</th><th>State</th><th>Branch</th><th>Your last prompt</th><th class="num">Running</th><th>Last active</th></tr></thead><tbody>${d.sessions.map((s) => {
        const [st, label] = STATE_PILL[s.state];
        return `<tr><td>${who(s)}${s.worktree ? `<div class="meta">worktree ${esc(s.worktree)}</div>` : ""}</td><td>${pill(st, label)}</td><td class="mono">${esc(s.branch ?? "–")}</td><td>${esc(s.prompt ?? "–")}${s.promptAt ? `<div class="meta">${esc(fmtAgo(s.promptAt, now))}</div>` : ""}</td><td class="num">${s.running}</td><td>${esc(fmtAgo(s.lastAt, now))}</td></tr>`;
      }).join("")}</tbody></table></div>`
    : empty("No session was active in the last day."))}
  <div class="grid2">
    ${section("Last six hours", "Finished lately", d.recent.length
      ? `<ul class="plain">${d.recent.map((r) => `<li>${pill(r.status === "completed" || r.status === "success" ? "good" : "bad", r.status)} <span class="tag">${esc(KIND_LABEL[r.kind] ?? r.kind)}</span> ${esc(r.label ?? "–")} <span class="meta">${r.durationMs != null ? `${esc(fmtMs(r.durationMs))} · ` : ""}${esc(fmtAgo(r.at, now))}</span></li>`).join("")}</ul>`
      : empty("Nothing finished in the last six hours."))}
    ${section("From monitors", "Latest updates", d.updates.length
      ? `<ul class="plain">${d.updates.map((u) => `<li><b>${esc(u.event)}</b> <span class="meta">${esc(u.label ?? "monitor")} · ${esc(fmtAgo(u.at, now))}</span></li>`).join("")}</ul>`
      : empty("No monitor events lately."))}
  </div>`;
}

// ---------- Code › Tests: the changed code (what the Quality tab's details showed, UI-34) ----------
/**
 * Code › Tests' changed-code section: how well the changed code is covered and tested, and the
 * changed files least covered first. Tool calls failing is Cost › AI effectiveness's now, and the
 * churn hotspots the Map's (renderChurnHotspots).
 */
export function renderQuality(q) {
  if (!q) return empty("Waiting for the first numbers…");
  const t = q.tests;
  const c = q.changedCoverage;
  return `<div class="kpis">
    ${tile("Changed code covered", fmtPct(c.lines), `${c.measured} of ${c.files} changed files measured`, covStatus(c.lines))}
    ${tile("Test lines per code line", t.all.ratio == null ? "–" : t.all.ratio.toFixed(2), `${fmtNum(t.all.test)} test · ${fmtNum(t.all.src)} code lines added`, t.all.ratio == null ? null : t.all.ratio >= 0.5 ? "good" : t.all.ratio >= 0.25 ? "warn" : "bad")}
    ${tile("…in AI commits", t.ai.ratio == null ? "–" : t.ai.ratio.toFixed(2), `${fmtNum(t.ai.test)} test · ${fmtNum(t.ai.src)} code`)}
  </div>
  ${section("Changed in this range, least covered first", "Coverage of changed code", c.lowest.length ? hbars(c.lowest.map((l) => ({ label: l.path, value: l.lines, sub: `${fmtPct(l.lines)} of ${fmtNum(l.linesTotal)} lines`, color: l.lines >= 0.8 ? "var(--ok)" : l.lines >= 0.6 ? "var(--part)" : "var(--miss)" })), { fmt: fmtPct }) : empty("Needs a coverage report that includes the files that changed."))}`;
}

/** The Code tab's churn hotspots (quality.hotspots): the files changed most often, with their churn, under the structure Views' details. */
export function renderChurnHotspots(q) {
  if (!q) return empty("Waiting for the first numbers…");
  return section("Changed often, with the most churn", "Hotspots", q.hotspots.length ? `<div class="ltbl"><table><thead><tr><th>File</th><th class="num">Commits</th><th class="num">Churn</th><th class="num">Lines now</th><th class="num">By Claude</th></tr></thead><tbody>${q.hotspots.map((h) => `<tr><td class="mono">${esc(h.path)}</td><td class="num">${h.commits}</td><td class="num">${fmtNum(h.churn)}</td><td class="num">${fmtNum(h.lines)}</td><td class="num">${h.aiCommits}</td></tr>`).join("")}</tbody></table></div>` : empty("No commits in this range."));
}

// ---------- Quality: Code analysis (CODE-10..CODE-12) ----------
/** What a missing figure reads as: never 0. */
const CODE_NM = "not measured";
const codePct = (v) => (v == null || !Number.isFinite(v) ? CODE_NM : fmtPct(v));
const codeList = (v) => (Array.isArray(v) ? v : []);
const codePlural = (n, one, many) => (n === 1 ? one : many);
/** A tile's "Why?": a disclosure with the definition, its bands (provisional) and its glossary entry. Never a data-act="why" control. */
function codeWhy(id, defs) {
  const d = byId(defs, id);
  const name = d?.name ?? id;
  const bands = !d ? "" : d.direction === "neutral" ? " · Read in context: described, never graded." : d.bands ? ` · Provisional bands: good ${esc(fmtMetric(d, d.bands.good))}, needs a look ${esc(fmtMetric(d, d.bands.ok))} (${esc(d.direction)} is better).` : "";
  return `<details class="code-why"><summary>Why?<span class="sr"> ${esc(name)}</span></summary>${d ? `<p>${esc(d.definition)}</p><p class="meta">Formula: <code>${esc(d.formula)}</code>${bands}</p>` : ""}<a href="#glossary?metric=${esc(id)}">Open ${esc(name)} in the glossary</a></details>`;
}
const codeTile = (name, label, value, body, why) => `<div class="kpi code-tile" data-tile="${name}"><span>${esc(label)}</span><b>${esc(value)}</b>${body}${why}</div>`;
/** One bar of a layer: its share as a bar in a track (none when not measured) and the figure in words. */
const codeBar = (label, v) => {
  const w = v == null || !Number.isFinite(v) ? null : Math.round(Math.max(0, Math.min(1, v)) * 100);
  return `<div class="code-bar"><div class="code-bar-l">${esc(label)}</div><div class="code-bar-t" aria-hidden="true">${w == null ? "" : `<i style="width:${w}%"></i>`}</div><div class="code-bar-v">${esc(codePct(v))}</div></div>`;
};
const codeLayer = (l) => LAYER_NAME[l] ?? l;
const codeTable = (label, head, rows, none) =>
  rows.length ? `<div class="ltbl code-tbl" role="region" aria-label="${esc(label)}" tabindex="0"><table><thead><tr>${head}</tr></thead><tbody>${rows.join("")}</tbody></table></div>` : `<p class="meta">${esc(none)}</p>`;
const codeTh = (cols) => cols.map(([t, num]) => `<th scope="col"${num ? ' class="num"' : ""}>${esc(t)}</th>`).join("");

/** The four lead tiles: hotspots, complexity, the test pyramid and coverage where it matters. */
function codeTiles(c, defs) {
  const hot = codeList(c.hotspots);
  const top = hot[0];
  const hotBody = !hot.length
    ? "<small>no file both changes often and holds complex code</small>"
    : `<small>${codePlural(hot.length, "file", "files")} changing often with complex code; top: <code class="code-path">${esc(top.path)}</code></small>`;
  const x = c.complexity ?? {};
  const w = codeList(x.worst)[0];
  const cxBody = x.over10Share == null
    ? `<small>${esc(x.reason ?? CODE_NM)}</small>`
    : `<small>of ${esc(fmtNum(x.functions))} functions over ${esc(x.limit)}; median ${esc(fmtNum(x.p50))}, 90th percentile ${esc(fmtNum(x.p90))}</small>${w ? `<small>Most complex: <code>${esc(w.name)}</code> in <code class="code-path">${esc(`${w.path}:${w.line}`)}</code>, cyclomatic ${esc(w.cyclomatic)}</small>` : ""}`;
  const p = c.pyramid ?? {};
  const shape = p.shape === "inverted" ? "More end-to-end than unit tests: an inverted pyramid." : p.shape === "classic" ? "More unit tests than end-to-end: the classic pyramid's shape." : p.reason ?? CODE_NM;
  const conf = p.confidence;
  const sure = conf?.explicit == null ? "How sure the layers are: not measured." : `How sure the layers are: ${fmtPct(conf.explicit)} of ${fmtNum(conf.tests)} tests sorted by an explicit marker, config or import; ${codePct(conf.assumed)} assumed unit (no rule matched).`;
  const layers = codeList(p.layers).map((l) => `<div class="code-layer"><div class="code-layer-n">${esc(codeLayer(l.layer))}</div>${codeBar("tests", l.share)}${codeBar("run time", l.runtimeShare)}${codeBar("covered lines", l.coverageShare)}</div>`).join("");
  const pyBody = `<small>${esc(shape)}${p.shape ? " A description, not a grade: no shape is proven better." : ""}</small>${layers ? `<div class="code-layers">${layers}</div>` : ""}<small>${esc(sure)}</small>`;
  const pc = c.patchCoverage ?? {};
  const pcText = pc.value == null ? esc(pc.reason ?? CODE_NM) : `of ${esc(fmtNum(pc.measuredLines))} changed lines measured (${esc(fmtNum(pc.changedLines))} changed, in ${esc(fmtNum(pc.files))} files), estimated from per-file coverage`;
  const measured = hot.filter((h) => h.coverage != null && Number.isFinite(h.coverage));
  // Weighted by each file's code lines (the scan only keeps files with some).
  const onHot = !hot.length ? "no hotspots in this range" : !measured.length ? CODE_NM : `${fmtPct(measured.reduce((s, h) => s + h.coverage * h.nloc, 0) / measured.reduce((s, h) => s + h.nloc, 0))} of their lines covered (${measured.length} of ${hot.length} measured)`;
  return `<div class="kpis code-tiles">${[
    codeTile("hotspots", "Hotspots", c.filesScanned ? String(hot.length) : CODE_NM, hotBody, codeWhy("code.hotspots", defs)),
    codeTile("complexity", "Complexity", codePct(x.over10Share), cxBody, codeWhy("code.complexity", defs)),
    codeTile("pyramid", "Test pyramid", p.unitShare == null ? CODE_NM : `${fmtPct(p.unitShare)} unit`, pyBody, codeWhy("code.pyramidShape", defs)),
    codeTile("coverage", "Coverage where it matters", codePct(pc.value), `<small>${pcText}</small><small>${esc(`On hotspots: ${onHot}`)}</small>`, codeWhy("code.patchCoverage", defs)),
  ].join("")}</div><!--tiles-->`;
}

/** The tables below the tiles: hotspots, the most complex functions, the pyramid's layers. */
function codeTables(c) {
  const hot = codeTable("Hotspots", codeTh([["File"], ["Churn", 1], ["Max complexity", 1], ["Coverage", 1]]), codeList(c.hotspots).map((h) => `<tr><td class="mono">${esc(h.path)}</td><td class="num">${esc(fmtNum(h.churn))}</td><td class="num">${esc(fmtNum(h.maxCyclomatic))}</td><td class="num">${esc(codePct(h.coverage))}</td></tr>`), "No hotspots in this range.");
  const fns = codeTable("Most complex functions", codeTh([["Function"], ["Where"], ["Cyclomatic", 1], ["Cognitive (approx.)", 1], ["Nesting", 1]]), codeList(c.complexity?.worst).map((f) => `<tr><td><code>${esc(f.name)}</code></td><td class="mono">${esc(`${f.path}:${f.line}`)}</td><td class="num">${esc(fmtNum(f.cyclomatic))}</td><td class="num">${esc(fmtNum(f.cognitive))}</td><td class="num">${esc(fmtNum(f.nesting))}</td></tr>`), "No functions scanned yet.");
  const lay = codeTable("Test pyramid layers", codeTh([["Layer"], ["Tests", 1], ["Share of tests", 1], ["Share of run time", 1], ["Share of covered lines", 1]]), codeList(c.pyramid?.layers).map((l) => `<tr><th scope="row">${esc(codeLayer(l.layer))}</th><td class="num">${esc(fmtNum(l.tests))}</td><td class="num">${esc(codePct(l.share))}</td><td class="num">${esc(codePct(l.runtimeShare))}</td><td class="num">${esc(codePct(l.coverageShare))}</td></tr>`), "No tests sorted into layers yet.");
  return `<div class="code-sub"><h3>Hotspots</h3><p class="note">Files in the top tenth for relative churn that hold a function over the complexity limit, highest churn × complexity first.</p>${hot}</div>
  <div class="code-sub"><h3>Most complex functions</h3>${fns}</div>
  <div class="code-sub"><h3>Test pyramid layers</h3>${lay}</div>`;
}

/**
 * Quality's Code analysis section from wit_quality's `code` (src/analyze/codeAnalysis.ts): four lead
 * tiles, each with its definition behind "Why?", the tables, the notes and how fresh the scan is.
 * Pure; reads and never writes `code`. undefined is still loading, null a server that does not send it.
 * ctx: { defs, now, scope, live } (scope: the page's URL state, kept by the link to the Code view; live false on Code
 * in History, where the stage's status region is the one live region (UX-26), so the progress lines are plain text).
 */
export function renderCodeAnalysis(code, ctx = {}) {
  const open = '<section class="code-an" id="code-analysis" tabindex="-1" aria-labelledby="code-analysis-h">';
  const st = ctx.live === false ? "" : ' role="status"';
  if (code === undefined) return `${open}<h2 id="code-analysis-h">Code analysis</h2><p class="note"${st}${st && ' aria-busy="true"'}>Reading the code scan…</p></section>`;
  if (code === null) return `${open}<h2 id="code-analysis-h">Code analysis</h2><div class="notice"><p>This Wit server does not send code analysis yet: update Wit to see hotspots, complexity and the test pyramid here.</p></div></section>`;
  const now = ctx.now ?? Date.now();
  const fresh = code.scannedAt == null && !code.filesScanned;
  const when = fresh ? "" : ` Scanned ${fmtAgo(code.scannedAt, now)} · ${fmtNum(code.filesScanned)} files scanned${code.filesSkipped ? ` · ${fmtNum(code.filesSkipped)} skipped` : ""}.`;
  const pending = code.pending ? `<p class="note code-pending"${st}>Still scanning: ${esc(fmtNum(code.pending))} ${codePlural(code.pending, "file", "files")} pending. The figures fill in on the next refresh.</p>` : "";
  const notes = codeList(code.notes);
  return `${open}<div class="eyebrow">Where is the code risky, and are the tests where they need to be?</div>
  <h2 id="code-analysis-h">Code analysis <span class="tag code-approx">approximate</span></h2>
  <p class="note">Approximate: estimated from a token-based scan, not a parser.${esc(when)}</p>
  <p class="code-open"><a href="${esc(toHash({ ...ctx.scope, view: "code", pic: "map", metric: null, details: false, alt: null, focus: null }))}">Open the Map</a> <span class="meta">every module by size, its cycles and each file’s imports</span></p>
  ${pending}
  ${fresh ? `<div class="notice"${st}><p>Nothing scanned yet: open this view again in a moment.</p></div>` : codeTiles(code, ctx.defs ?? [])}
  ${notes.length ? `<ul class="plain code-notes">${notes.map((n) => `<li class="meta">${esc(n)}</li>`).join("")}</ul>` : ""}
  ${fresh ? "" : codeTables(code)}</section>`;
}

/** The Quality page's one line to the section: opens the details at the anchor, keeping the page's scope. */
export const codeAnalysisLink = (s) =>
  `<p class="code-link"><a href="${esc(toHash({ ...s, view: "code", pic: "tests", metric: null, details: true, alt: null }))}" data-act="code-jump" aria-describedby="code-link-d">Code analysis</a> <span class="meta" id="code-link-d">hotspots, complexity, the test pyramid and patch coverage, in the details</span></p>`;

// ---------- Resources ----------
export function renderResources(d) {
  if (!d) return empty("Waiting for the first numbers…");
  const m = d.machine;
  const now = d.now;
  const scopes = SCOPE_ORDER.filter((s) => d.memory[s]?.some((p) => p.v > 0));
  const lines = (key, fmt) => {
    const series = [...scopes, "machine"].map((s) => ({ label: SCOPE_LABEL[s], points: d[key][s] ?? [], color: scopeColor(s) }));
    return `${legend(series.map((s) => ({ label: s.label, color: s.color })))}<div class="chart">${lineChart(series, { fmt, label: key })}</div>`;
  };
  const latest = d.disk.latest;
  const diskRows = Object.entries(latest).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const cmd = d.commands;
  const cmdTile = (label, k) => tile(label, fmtMs(k.p50), `${k.runs} runs · ${k.failed} failed · p95 ${fmtMs(k.p95)} · ${fmtMs(k.totalMs)} in all`, k.runs && k.failed / k.runs > 0.5 ? "warn" : null);
  return `<p class="note">Sampled ${esc(fmtAgo(d.sampledAt))}. CPU is percent of one core (so it can pass 100% on several); the machine line is load across all ${m.cores ?? "?"} cores.</p>
  <div class="kpis">
    ${SCOPE_ORDER.map((s) => tile(SCOPE_LABEL[s], now[s] ? fmtBytes(now[s].rss) : "–", now[s] ? `${now[s].cpu.toFixed(1)}% CPU · ${now[s].procs} processes · peak ${fmtBytes(d.peak[s])}` : "not running")).join("")}
    ${tile("Machine", m.now ? `${Math.round(m.now.cpu)}% load` : "–", m.now && m.memTotal ? `${fmtBytes(m.now.rss)} of ${fmtBytes(m.memTotal)} memory` : "")}
    ${tile("Free disk", fmtBytes(m.diskFree), m.diskTotal ? `of ${fmtBytes(m.diskTotal)}` : "", m.diskFree != null && m.diskTotal ? (m.diskFree / m.diskTotal < 0.1 ? "bad" : m.diskFree / m.diskTotal < 0.2 ? "warn" : null) : null)}
  </div>
  ${section("Resident memory", "Memory", lines("memory", fmtBytes))}
  ${section("Percent of one core", "CPU", lines("cpu", (v) => `${Math.round(v)}%`))}
  <div class="grid2">
    ${section(`Measured ${fmtAgo(d.disk.at)}`, "Disk footprint", (diskRows.length ? hbars(diskRows.map(([k, v], i) => ({ label: k, value: v, sub: fmtBytes(v), color: `var(--s${(i % 8) + 1})` })), { fmt: fmtBytes }) : empty("Not measured yet.")) + (d.disk.unmeasured?.length ? `<p class="meta">Too large to size quickly, tried again daily: ${d.disk.unmeasured.map(esc).join(", ")}</p>` : ""))}
    ${section("Commands Claude ran", "Test and build runs", `<div class="kpis">${cmdTile("Test runs (median)", cmd.test)}${cmdTile("Builds (median)", cmd.build)}</div>${cmd.recent.length ? `<ul class="plain">${cmd.recent.slice(0, 12).map((r) => `<li>${pill(r.outcome === "error" ? "bad" : "good", r.kind)} <code>${esc(r.command)}</code> <span class="meta">${esc(fmtMs(r.durationMs))}${r.peakRss ? ` · peak ${esc(fmtBytes(r.peakRss))}` : ""} · ${esc(fmtAgo(r.at))}</span></li>`).join("")}</ul>` : ""}`)}
  </div>`;
}

// ---------- Setup: agent model fit ----------
/** Whether each agent type's model fits the work it actually does, over the last 14 days. */
export function renderAgentFit(m) {
  if (!m) return empty("Waiting for the first numbers…");
  const rows = m.agents.map((a) => `<tr><th scope="row">${esc(a.type)}</th><td>${esc(a.configured ?? "default")} <span class="meta">${esc(a.definedIn ?? "built-in")}</span></td><td>${esc(a.model)}</td><td class="num">${a.runs}</td><td class="num">${fmtPct(a.light)}</td><td>${pill(a.under >= 2 ? "bad" : a.fits ? "good" : "warn", a.under >= 2 ? "Underpowered" : a.fits ? "Fits" : "Overpowered")} <span class="meta">${esc(a.note)}</span></td><td class="num">${a.saving >= 0.005 ? fmtMoney(a.saving) : "–"}</td></tr>`).join("");
  return section("Agents' own replies over the last 14 days, judged like prompts", "Agent models", rows ? `<div class="ltbl"><table><caption class="sr">Whether each agent's model fits its work</caption><thead><tr><th scope="col">Agent</th><th scope="col">Configured</th><th scope="col">Ran on</th><th scope="col" class="num">Runs</th><th scope="col" class="num">Light runs</th><th scope="col">Fit</th><th scope="col" class="num">Avoidable</th></tr></thead><tbody>${rows}</tbody></table></div>` : empty("No agents ran in the last 14 days."), "An agent's <code>model:</code> is worth it when its runs are heavy; one that mostly searches or makes small edits costs less on Haiku (<code>scout</code>) or Sonnet (<code>implementer</code>).");
}

// ---------- Coach ----------
export const INTENT_LABEL = { explore: "explore", question: "question", fix: "fix", feature: "feature", refactor: "refactor", review: "review", ops: "ops", opinion: "opinion", reply: "reply (not scored)" };
const SIZE_LABEL = { light: "Light", typical: "Typical", heavy: "Heavy", "very-heavy": "Very heavy" };
const BAND_CLASS = { Sharp: "good", Solid: "good", Developing: "warn", "Needs work": "bad" };
/** A prompt's score as a dot with its number and band in words (colour is never the only cue). */
export const scoreDot = (score, band) =>
  score == null ? `<span class="sdot s-none" title="Not scored">–</span>` : `<span class="sdot s-${BAND_CLASS[band]}" title="${esc(band)}">${esc(score)}<span class="sr"> of 100, ${esc(band)}</span></span>`;

const VERDICT_STATUS = { right: "good", over: "warn", under: "bad", unknown: "unknown" };
const MODEL_CLASS = { 1: "haiku", 2: "sonnet", 3: "opus", 4: "fable" };
/** The model a prompt ran on as a small lettered dot (the letter and its title carry it, not the colour). */
export const modelDot = (m) =>
  m ? `<span class="mdot m-${MODEL_CLASS[m.tier] ?? "other"}" title="${esc(`${m.label}${m.verdict === "over" ? ", overpowered" : m.verdict === "under" ? ", underpowered" : ""}`)}">${esc(m.label[0])}<span class="sr"> ${esc(m.label)}</span></span>` : "";
/** A prompt card's model row: the model (with effort and fast mode), how demanding the task was, the verdict, why, and what to try. */
export function modelRow(f) {
  if (!f || f.verdict === "unknown") return "";
  const chip = `${f.modelLabel}${f.effort ? ` · ${f.effort} effort` : ""}${f.fast ? " · fast" : ""}`;
  return `<div class="mfit"><h4>Model</h4><p><span class="tag">${esc(chip)}</span> <span class="tag">${esc(f.demandLabel)} task</span> ${pill(VERDICT_STATUS[f.verdict], f.verdictLabel)}</p><p>${esc(f.why)}</p>${f.effortNote ? `<p class="meta">${esc(f.effortNote)}</p>` : ""}${f.tip ? `<p class="meta"><b>Next time:</b> ${esc(f.tip)}</p>` : ""}</div>`;
}

/** Why a prompt's turn cost what it did: replies re-reading the conversation, the split, subagents, the largest tool outputs. */
export function whyCostRow(w) {
  if (!w) return "";
  const parts = [
    `${fmtNum(w.replies)} repl${w.replies === 1 ? "y" : "ies"}${w.rereadPerReply != null ? `, each re-reading about ${fmtNum(w.rereadPerReply)} tokens of conversation` : ""}`,
    `${fmtNum(w.cacheRead)} tokens read from cache · ${fmtNum(w.fresh)} new input · ${fmtNum(w.output)} output`,
    ...w.subagents.map((a) => `Subagent ${a.type}: ${fmtNum(a.tokens)} tokens`),
    ...w.largestOutputs.map((o) => `${o.name} returned about ${fmtNum(Math.round(o.chars / 4))} tokens`),
  ];
  return `<div class="why-cost"><h4>Why it cost ${w.cost == null ? "what it did" : esc(fmtMoney(w.cost))}</h4><ul class="plain">${parts.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`;
}

/** Up to three habits to try, each a before→after from your own prompts and, when clear, what it was worth. */
export function suggestionList(list) {
  if (!list?.length) return "";
  return `<ol class="plain">${list.map((f) => `<li><b>${esc(f.label)}</b>: ${esc(f.tip)}${f.example ? `<p class="rw">${esc(f.example.before)}${f.example.added ? `<ins>${esc(f.example.added)}</ins>` : ""}</p>` : ""}${f.worth ? `<p class="meta">Your prompts that did this cost ${esc(fmtMoney(f.worth.did))} a turn against ${esc(fmtMoney(f.worth.didnt))} (${esc(fmtNum(f.worth.prompts))} prompts).</p>` : ""}</li>`).join("")}</ol>`;
}

/** The prompts' cost header: how many, the median and the top tenth, from priced turns only. */
export function promptCostLine(c) {
  if (!c?.prompts) return "";
  if (!c.priced) return `<p class="meta">${esc(fmtNum(c.prompts))} prompt${c.prompts === 1 ? "" : "s"} in this range; none on a priced model, so no dollar figures.</p>`;
  return `<p class="meta">${esc(fmtNum(c.prompts))} prompt${c.prompts === 1 ? "" : "s"} in this range · median ${esc(fmtMoney(c.median))} · top 10% from ${esc(fmtMoney(c.top10))}${c.priced < c.prompts ? ` · ${esc(fmtNum(c.prompts - c.priced))} unpriced left out` : ""}</p>`;
}

/** The Cost size bands beside the cost header (COACH-13, COACH-15): each band's bound and how many prompts fell in it. */
export function costSizeLine(c, counts = []) {
  if (!c?.prompts || !c.sizes) return "";
  const n = new Map(counts.map((x) => [x.id, x.count]));
  const last = c.sizes[c.sizes.length - 2];
  const band = (s) => `${esc(s.label)} (${s.cost == null ? `from ${esc(fmtMoney(last.cost))}` : `under ${esc(fmtMoney(s.cost))}`}) ${esc(fmtNum(n.get(s.id) ?? 0))}`;
  return `<p class="meta cost-sizes">Cost size: ${c.sizes.map(band).join(" · ")}</p>`;
}

/** One prompt in full: strength, gap, the minimal rewrite, the judge, and "this tip is wrong". */
export function coachCard(p, ui = {}) {
  if (!p) return "";
  const j = p.judged;
  const judge = ui.judging
    ? `<p class="meta" role="status">Asking Claude…</p>`
    : j
      ? `<div class="judged"><h4>Claude's version <span class="meta">(${esc(j.score)} of 100, Haiku)</span></h4><p class="rw">${esc(j.rewrite)}</p>${j.gap ? `<p class="meta">${esc(j.gap)}</p>` : ""}</div>`
      : `<button type="button" class="btn" data-act="coach-judge" data-session="${esc(p.session)}" data-at="${esc(p.at)}">Show a better version (Claude, about ${esc(fmtNum(p.judgeTokens))} tokens)</button>`;
  return `<article class="ccard" aria-labelledby="cc-h" tabindex="-1" id="coach-card">
    <header><h3 id="cc-h">${scoreDot(p.score, p.band)} ${esc(INTENT_LABEL[p.intent])} prompt <span class="meta">${esc(fmtDate(p.at))}</span></h3><button type="button" class="btn ghost" data-act="coach-close">Close</button></header>
    <p class="rw-src">${esc(p.text)}</p>
    ${p.strength ? `<p class="good-note"><span aria-hidden="true">✓</span> <b>Went well:</b> ${esc(p.strength)}</p>` : ""}
    ${p.gap ? `<p class="gap-note"><span aria-hidden="true">△</span> <b>${esc(p.gapLabel)}:</b> ${esc(p.dismissed ? "Thanks, noted: this kind of tip counts less from now on." : p.gapText)}</p>` : p.score == null ? `<p class="meta">Replies such as “yes” or “go ahead” aren't scored.</p>` : `<p class="good-note"><span aria-hidden="true">✓</span> Nothing to add: every skill that applies scored well.</p>`}
    ${p.rewrite && !p.dismissed ? `<figure class="rw-fig"><figcaption class="meta">Your prompt with only the missing part added</figcaption><p class="rw">${esc(p.rewrite.before)}${p.rewrite.added ? `<ins>${esc(p.rewrite.added)}</ins>` : ""}</p>${p.rewrite.note ? `<p class="meta">${esc(p.rewrite.note)}</p>` : ""}</figure>` : ""}
    ${p.verify && !j ? `<p class="meta">A high score from rules: ask Claude below to check it.</p>` : ""}
    ${p.score == null ? "" : `<div class="cc-acts">${judge}${p.gap && !p.dismissed ? `<button type="button" class="btn ghost" data-act="coach-wrong" data-session="${esc(p.session)}" data-at="${esc(p.at)}" data-skill="${esc(p.gap)}">This tip is wrong</button>` : ""}</div>`}
    ${whyCostRow(p.why)}${modelRow(p.fit)}${p.fit && p.fit.verdict !== "unknown" ? `<button type="button" class="btn ghost" data-act="coach-fitwrong" data-session="${esc(p.session)}" data-at="${esc(p.at)}">This verdict is wrong</button>` : ""}
    ${ui.error ? `<p class="err" role="alert">${esc(ui.error)}</p>` : ""}
    <details><summary class="meta">Skill by skill</summary><ul class="plain">${p.skills.map((k) => `<li>${esc(k.label)}: <b>${esc(k.score)}</b> <span class="meta">${esc(k.hits.join(", ") || "nothing detected")}</span></li>`).join("")}</ul></details>
  </article>`;
}

/** The Coach's details: skills, the prompt timeline with the open card, the weekly recap, and starting fresh. */
export function renderCoach(d, ui = {}) {
  if (!d) return empty("Waiting for the first numbers…");
  const sel = ui.selected ?? d.selected;
  const list = d.prompts.length
    ? `<ol class="ptl" aria-label="Your prompts, newest first">${d.prompts
        .map((p) => {
          const on = sel && sel.session === p.session && sel.at === p.at;
          return `<li><button type="button" class="ptl-row${on ? " on" : ""}" data-act="coach-open" data-session="${esc(p.session)}" data-at="${esc(p.at)}" aria-expanded="${!!on}"${on ? ' aria-controls="coach-card"' : ""}>${scoreDot(p.score, p.band)}${modelDot(p.model)}<span class="ptl-t">${esc(p.excerpt)}</span><span class="meta">${esc(INTENT_LABEL[p.intent])} · ${SIZE_LABEL[p.size] ? `${SIZE_LABEL[p.size]} · ` : ""}${esc(fmtAgo(p.at, ui.now))}</span></button>${on ? coachCard(sel, ui) : ""}</li>`;
        })
        .join("")}</ol>`
    : empty("No prompts yet. Your next prompt in this project shows up here within a second or two.");
  const r = d.recap;
  const recap = `<ul class="plain recap"><li><b>Biggest gain:</b> ${r.gain ? `${esc(r.gain.label)} (+${esc(r.gain.delta)})` : "none this week yet"}</li><li><b>Personal best:</b> ${r.best == null ? "after calibration" : esc(r.best)}</li><li><b>Next week's focus:</b> ${esc(r.focus ?? "keep going")}</li></ul>`;
  const fresh = ui.canReset
    ? `<button type="button" class="btn danger" data-act="coach-reset">Start fresh…</button>`
    : `<p class="meta">To start fresh, run <code>wit prompts reset</code> in the project.</p>`;
  return `${section("Over the last 20 prompts each applies to", "Skills", skillBars(d.skills), "Levels: Learning, Practising, Proficient, Mastered. Rules score only the skills that fit what a prompt was for: a question is never asked for a test to run.")}
  ${d.suggestions?.length ? section("From your own prompts", "Suggestions", suggestionList(d.suggestions)) : ""}
  ${section(`Week of ${d.recap.weekOf}`, "Weekly recap", recap)}
  ${d.modelFit?.playbook?.length ? section("From your own prompts in the last 14 days", "Which model for what", playbook(d.modelFit), "Questions rarely need more than Haiku; fixes in a file or two suit Sonnet; cross-file work and hard problems are where Opus pays. A cheaper model is never suggested for a kind of task where your cheaper runs were corrected.") : ""}
  ${section("Newest first · open one for its coaching", "Your prompts", promptCostLine(d.cost) + costSizeLine(d.cost, d.costSizes) + list)}
  ${section("Your data, your call", "Start fresh", `<p class="note">Deletes this project's prompt scores and the stored text of every prompt so far. Prompts from before the reset won't come back, even when Wit rebuilds its store. Nothing else (tokens, tasks, costs) changes.${d.resetAt ? ` Last started fresh ${esc(fmtDate(d.resetAt))}.` : ""}</p>${fresh}`)}`;
}

// ---------- Router ----------
// The opt-in model router: what it would have saved on every past prompt, what it really saved, how its
// reroutes scored, what it is learning, and what to do next. A section of the Cost view.
export const ROUTER_PAGE = 25;
const ROUTE_LABEL = { main: "Main model", haiku: "Haiku", sonnet: "Sonnet", opus: "Opus" };
const SOURCE_LABEL = { override: "your override", template: "system message", followup: "short follow-up", llm: "Haiku", rules: "regex rules", "same-model": "same-model filter" };
const GRADE_STATUS = { good: "good", mixed: "warn", poor: "bad" };
const when = (t) => new Date(t).toLocaleString([], { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const routeName = (r) => ROUTE_LABEL[r] ?? r;

/** The Monday of the week a "YYYY-MM-DD" day falls in. */
export function weekStart(day) {
  const d = new Date(`${day}T00:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return fmtDate(d.getTime());
}

/** Daily figures grouped by day or by week: [{key, label, spend, saved}] for the chosen scenario. */
export function routerBuckets(days, scenario, period) {
  const by = new Map();
  for (const x of days) {
    const key = period === "week" ? weekStart(x.day) : x.day;
    const b = by.get(key) ?? { key, label: period === "week" ? `wk ${fmtDay(key)}` : fmtDay(key), spend: 0, saved: 0 };
    b.spend += x.spend;
    b.saved += x[scenario];
    by.set(key, b);
  }
  return [...by.values()];
}

export function renderRouter(d, state = {}) {
  if (!d) return empty("Waiting for the first numbers…");
  const sc = state.scenario === "a" ? "a" : "b";
  const period = state.period === "week" ? "week" : "day";
  const would = d.would[sc];
  const q = d.quality;
  const seg = (action, current, items) =>
    `<div class="seg" role="group" aria-label="${esc(items.label)}">${items.list.map(([k, label]) => `<button type="button" data-action="${action}" data-path="${k}" aria-pressed="${current === k}">${esc(label)}</button>`).join("")}</div>`;
  const power = `<div class="pwr"><span class="meta">${
    state.canToggle
      ? "Off by default. Turning it on adds its hook to your Claude Code settings (backed up first); while on, each prompt may be sent to Haiku to pick a model."
      : "Open the dashboard with wit serve to switch it, or run wit router on or wit router off."
  }</span></div>`;
  const tiles = `<div class="kpis">
    ${tile("Would have saved", fmtMoney(Math.max(0, would.all)), `${fmtPct(d.spend ? Math.max(0, would.all) / d.spend : null)} of ${fmtMoney(d.spend)} across ${fmtNum(d.prompts)} prompts`)}
    ${tile("Last 7 days", fmtMoney(Math.max(0, would.week)), "what it would have saved this week")}
    ${tile("Really saved", fmtMoney(Math.max(0, d.real.saved)), `${d.real.rerouted} reroutes the router made`)}
    ${tile("Reroute score", q.avg == null ? "–" : `${q.avg}/100`, `${q.good} good · ${q.mixed} mixed · ${q.poor} poor`, q.avg == null ? null : q.avg >= 80 ? "good" : q.avg >= 50 ? "warn" : "bad")}
  </div>`;
  const buckets = routerBuckets(d.days, sc, period);
  const chart = buckets.length
    ? `<div class="chart">${stackedBars(buckets.map((b) => ({ label: b.label, values: { saved: Math.max(0, b.saved) } })), ["saved"], { label: `Would have saved per ${period}`, fmt: fmtMoney, keyLabel: () => "would have saved" })}</div>`
    : empty("No prompts yet.");
  const mix = Object.entries(d.mix).map(([r, n]) => `${fmtNum(n)} ${routeName(r)}`).join(" · ");
  const how = `<details><summary class="meta">How this is estimated</summary><p class="note">Every past prompt is run through today's free rules and priced on the route they pick. A delegated prompt keeps its first two main turns on the main model and prices the rest of its main thread at the target model; agents that really ran keep their cost. "Router + Sonnet" also prices anything stronger than Sonnet as Sonnet. It assumes every hint is followed, and Haiku's classifier is not replayed (the regex rules stand in), so treat it as an estimate. Replayed routes: ${esc(mix)}. List prices, not your bill.</p></details>`;
  const lever = (l) => `<li><b>${esc(l.title)}</b> <span class="meta">${l.value == null ? esc(l.unit) : `${fmtMoney(l.value)} ${esc(l.unit)}`} · about ${esc(String(l.minutes))} min</span><br><span class="meta">${esc(l.why)}</span></li>`;
  const doing = (l) => `<li>${pill(l.status === "active" ? "good" : "warn", l.status)} <b>${esc(l.title)}</b><br><span class="meta">${esc(l.why)}</span></li>`;
  const lists = `<div class="grid2">
    ${section("Ranked by value per minute", "What to do next", `<ol class="plain">${d.levers.map(lever).join("")}</ol>`)}
    ${section("Ranked by impact", "What it is doing to improve itself", `<ul class="plain">${d.doing.map(doing).join("")}</ul>${d.tuning.notes.length ? `<p class="note">${esc(d.tuning.notes.join(" "))}</p>` : ""}`)}
  </div>`;
  const record = d.record.length
    ? `<div class="ltbl"><table><thead><tr><th>When</th><th>Prompt</th><th>Sent to</th><th>Would have gone</th><th>By</th><th class="num">Score</th><th>Why</th></tr></thead><tbody>${d.record.map((r) => `<tr><td>${esc(when(r.at))}</td><td class="prompt">${esc(r.text)}</td><td>${esc(routeName(r.routedTo))}</td><td>${esc(routeName(r.wouldHave))}</td><td>${esc(SOURCE_LABEL[r.source] ?? r.source)}</td><td class="num">${pill(GRADE_STATUS[r.grade], `${r.score} ${r.grade}`)}</td><td class="meta">${esc(r.notes.join("; "))}</td></tr>`).join("")}</tbody></table></div>`
    : empty("No prompt has been rerouted yet. Turn the router on and its decisions will be scored here.");
  const key = sc === "a" ? "saveA" : "saveB";
  const est = sc === "a" ? "estA" : "estB";
  const filter = state.route ?? "";
  const list = d.rows
    .filter((r) => (!filter || r.route === filter) && (!state.only || r[key] >= 0.01))
    .sort((a, b) => b[key] - a[key] || b.at - a.at);
  const shown = state.show ?? ROUTER_PAGE;
  const more = list.length - shown;
  const rows = list.slice(0, shown).map((r) => `<tr><td>${esc(when(r.at))}</td><td class="prompt">${esc(r.text)}</td><td>${esc(r.model ?? "–")}</td><td class="num">${esc(fmtMoney(r.actual))}</td><td>${esc(routeName(r.route))} <span class="meta">${esc(SOURCE_LABEL[r.source])}</span></td><td class="num">${esc(fmtMoney(r[est]))}</td><td class="num">${esc(fmtMoney(Math.max(0, r[key])))}</td></tr>`).join("");
  const filters = `<div class="bar">${seg("router-route", filter, { label: "Replayed route", list: [["", "All"], ...Object.entries(ROUTE_LABEL)] })}<button type="button" class="chip" data-action="router-only" aria-pressed="${!!state.only}">Only where it would have saved $0.01 or more</button></div>`;
  const every = `${filters}${list.length ? `<div class="ltbl"><table><thead><tr><th>When</th><th>Prompt</th><th>Model</th><th class="num">Cost</th><th>Today's router</th><th class="num">Would have cost</th><th class="num">Would have saved</th></tr></thead><tbody>${rows}</tbody></table></div>${more > 0 ? `<button type="button" class="chip" data-action="router-more">Show ${Math.min(more, ROUTER_PAGE)} more (${more} left)</button>` : ""}` : empty("No prompt matches.")}`;
  return `${power}${tiles}
  ${section("Router only: the session stays on its model · Router + Sonnet: it runs on Sonnet", "What it would have saved", `<div class="bar">${seg("router-scenario", sc, { label: "Estimate for", list: [["a", "Router only"], ["b", "Router + Sonnet"]] })}${seg("router-period", period, { label: "Group by", list: [["day", "Day"], ["week", "Week"]] })}</div>${chart}${how}`)}
  ${lists}
  ${section("Newest first · each scored by what happened next", "Where the router sent your prompts", record)}
  ${section(`${list.length} prompts · biggest saving first`, "Every prompt, and what it would have cost", every)}`;
}

// ---------- Practices (PRAC-8, PRAC-10, PRAC-19) ----------
export const PRACTICE_GROUPS = ["Cost", "Testing", "Design", "Requirements", "Process"];
const PRACTICE_FMT = {
  "%": (v) => `${Math.round(v)}%`,
  $: fmtMoney,
  min: (v) => `${Math.round(v)} min`,
  n: (v) => v.toFixed(1),
  score: (v) => String(Math.round(v)),
};
/** A practice value in its unit; null is a dash. */
export const fmtPractice = (v, unit) => (v == null ? "–" : (PRACTICE_FMT[unit] ?? PRACTICE_FMT.n)(v));
export const rangeUsd = ([lo, hi]) => fmtSpan(lo, hi, fmtMoney);
export const rangeTime = ([lo, hi]) => {
  const [unit, scale, digits] = hi >= 60 ? ["h", 60, 1] : ["min", 1, 0];
  const f = (m) => (m / scale).toFixed(digits);
  const [a, b] = [f(lo), f(hi)];
  return `about ${a === b ? a : `${a}–${b}`} ${unit}`;
};
const VERDICT = { helping: ["good", "Helping"], hurting: ["bad", "Hurting"], none: ["warn", "No clear difference"] };

/** A count and its noun, plural unless one: "1 session", "3 sessions". */
const count = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** What a too-early holdout is short of, first the sessions without it (the scarce arm), or null when nothing is short by count. */
function practiceShort(c) {
  const short = [
    [c.sWithout, c.neededSessions, "sessions without"],
    [c.nWithout, c.needed, "tasks without"],
    [c.sWith, c.neededSessions, "sessions with"],
    [c.nWith, c.needed, "tasks with"],
  ].filter(([have, need]) => have < need);
  return short.length ? short : null;
}

/** The unit a verdict was reached on, named on the pill of a card measured on both (PRAC-37). */
const UNIT_NAME = { sessions: "your sessions", runs: "subagent runs" };

/**
 * The card's verdict pill: the holdout's (the first verdict reached, naming its unit when the card
 * has subagent runs too), the before/after's when only it has one, or Off (PRAC-19, PRAC-37).
 */
function practiceVerdict(c) {
  if (c.state === "off") return pill("unknown", "Off");
  if (c.state === "before-after") return pill(...[VERDICT[c.history.verdict][0], `${VERDICT[c.history.verdict][1]} since you switched it on`]);
  if (c.runs && c.verdictBy) {
    const [cls, word] = VERDICT[c.verdictBy === "runs" ? c.runs.verdict : c.verdict];
    return pill(cls, `${word} · ${UNIT_NAME[c.verdictBy]}`);
  }
  if (c.verdict === "early") {
    const short = practiceShort(c);
    return pill("unknown", short ? `Too early (${short[0][0]} of ${short[0][1]} ${short[0][2]})` : "Too early");
  }
  return pill(...VERDICT[c.verdict]);
}

/** A verdict in words, for a unit's line: "Helping", "Too early". */
const verdictWord = (v) => (v === "early" ? "Too early" : VERDICT[v][1]);

/**
 * The arms behind the card: one line for a card measured on sessions, two for a card measured on
 * sessions and subagent runs ("Your sessions: …", "Subagent runs: …", each with its verdict, the tasks
 * left out because they delegated a run on the other arm, and the runs left out because their prompt
 * already asked for it), or a note that it is sessions only (PRAC-34, PRAC-37).
 */
function practiceArms(c) {
  const sessions = `${count(c.nWith, "task")} in ${count(c.sWith, "session")} with · ${count(c.nWithout, "task")} in ${count(c.sWithout, "session")} without${c.on ? "" : " · paused: last measured numbers"}`;
  if (c.runs) {
    const r = c.runs;
    const left = r.prompted ? ` ${r.prompted} left out of without: their delegation prompt already asked for it.` : "";
    const mixed = c.mixed ? `. ${count(c.mixed, "task")} left out of your sessions: each delegated a subagent run on the other arm, so its work was done both with the rule and without it.` : "";
    return `<p class="note pr-arms">Your sessions: ${sessions} · ${verdictWord(c.verdict)}${mixed}</p><p class="note pr-runs">Subagent runs: ${r.nWith} with · ${r.nWithout} without · ${verdictWord(r.verdict)}.${left}</p>`;
  }
  const only = c.sessionOnly ? `<p class="note pr-runs">Measured on your sessions only: this practice is about how the main thread works with its subagents, so a subagent run is not a unit.</p>` : "";
  return `<p class="note pr-arms">${sessions}</p>${only}`;
}

/** When the project's CLAUDE.md already asks for the practice: what the holdout then measures (PRAC-36). */
const practiceOverlap = (c) =>
  c.claudeMd ? `<p class="note pr-claudemd">Your CLAUDE.md asks for this too, and it reaches every session and most subagents whichever arm they are in: the holdout measures Wit's rule on top of CLAUDE.md.</p>` : "";

/** Why the card says what it says: what a too-early holdout needs, or what the verdict was judged on (PRAC-19). */
function practiceWhy(c) {
  if (c.state === "off") return `<p class="note pr-why">Off. Switch it on to start measuring: 1 session in ${c.holdoutEvery} will run without it on purpose, to compare against.</p>`;
  const arms = `${practiceArms(c)}${practiceOverlap(c)}`;
  if (c.verdict !== "early") return `${arms}<p class="note pr-why">Judged session by session: ${count(c.sWith, "session")} with it, ${c.sWithout} without.</p>`;
  const needs = (practiceShort(c) ?? []).map(([have, need, what]) => `Needs ${need} ${what.replace(/ (with|without)$/, " $1 it")}; you have ${have}.`);
  if (c.verdictBy === "runs") {
    const still = needs.length ? `: ${needs[0][0].toLowerCase()}${needs[0].slice(1)}` : ".";
    return `${arms}<p class="note pr-why">${esc(`Judged run by run: ${count(c.runs.nWith, "subagent run")} with it, ${c.runs.nWithout} without. Your sessions are still too early${still}`)}</p>`;
  }
  const why = [...needs, `1 session in ${c.holdoutEvery} runs without it on purpose.`, `A typical effect (20 points) needs about ${c.typicalSessions} sessions without it.`];
  return `${arms}<p class="note pr-why">${esc(why.join(" "))}</p>`;
}

/** The history before/after: its result, labelled as weaker evidence, with the period confounder (PRAC-18, PRAC-19). */
function practiceHistory(c) {
  const h = c.history;
  if (!h) return "";
  const v = h.verdict === "early" ? pill("unknown", "Too early since you switched it on") : pill(...[VERDICT[h.verdict][0], `${VERDICT[h.verdict][1]} since you switched it on`]);
  const side = (label, val, n, s) => `${label}: <b>${esc(fmtPractice(val, c.unit))}</b> (${count(n, "task")}, ${count(s, "session")})`;
  const agree = h.verdict === "early" || c.verdict === "early" ? "" : h.disagrees ? ` It disagrees with the holdout: the holdout's verdict (${esc(VERDICT[c.verdict][1])}) stands.` : " It agrees with the holdout.";
  return `<div class="pr-history"><div class="eyebrow">Since you switched it on (${esc(fmtDate(h.at))}) · weaker evidence than the holdout</div><p class="note">${v} ${side("Before", h.before, h.nBefore, h.sBefore)} · ${side("since", h.since, h.nSince, h.sSince)}.${agree}</p><p class="note">${esc(h.confounders.join(" "))}</p></div>`;
}

/** The reviewer agent's PRACTICE-VERDICT findings on this practice (PRAC-3), for practices that have a reviewer. */
function practiceReviewer(c) {
  if (!c.agent || c.agent === "hook") return "";
  const found = c.reviewer ? `${c.reviewer.pass} of ${c.reviewer.verdicts} verdicts passed` : "no PRACTICE-VERDICT yet";
  return `<p class="note pr-reviewer">Reviewer (${esc(c.agent)}): ${esc(found)}</p>`;
}

/** SOLID's free layer from git over the last 30 days (PRAC-15): signals, not a verdict; none without commits. */
function practiceProxies(c) {
  const p = c.proxies;
  if (!p) return "";
  if (!p.commits) return `<p class="note pr-proxies">No commits in the last 30 days, so no git signals yet.</p>`;
  const pct = fmtPct;
  // With commits there is always a median.
  const files = String(Math.round(p.filesPerCommit * 10) / 10);
  const parts = [
    `${files} source file${p.filesPerCommit === 1 ? "" : "s"} per commit (median)`,
    `${pct(p.newFileShare)} of added lines in new files`,
    `${pct(p.largeFileGrowth)} into files already 400+ lines`,
    `Not redone within 30 days: AI ${pct(p.survivalAi)}, others ${pct(p.survivalOther)}`,
  ];
  return `<div class="pr-proxies"><div class="eyebrow">From git, last 30 days (${esc(count(p.commits, "commit"))})</div><p class="note">${esc(parts.join(" · "))}</p></div>`;
}

/** What the unit means where it isn't obvious: parallel's % is a share of time, and lower is better. */
const practiceUnit = (c) =>
  c.id === "parallel" ? `<p class="note pr-unit">% is the agents' wall time as a share of their summed time: 100% one after another, 50% two side by side. Lower is more parallel.</p>` : "";

function practiceBars(c) {
  if (c.with == null && c.without == null) return `<p class="note">No measurements yet.</p>`;
  const mx = Math.max(c.with ?? 0, c.without ?? 0, 0.001);
  const row = (label, v, cls) =>
    `<div class="pr-bar"><span>${label}</span><div class="pr-track"><div class="pr-fill ${cls}" style="width:${v == null ? 0 : Math.max(3, (v / mx) * 100)}%"></div></div><b>${esc(fmtPractice(v, c.unit))}</b></div>`;
  return `<div class="pr-bars">${row("With", c.with, "pr-with")}${row("Without", c.without, "pr-without")}</div>`;
}

function practiceSoFar(c, state) {
  if (c.gain) {
    const g = c.gain;
    return `<div class="pr-sofar"><div><span>Saved</span><b>${esc(rangeUsd(g.usd))}</b></div><div><span>Time</span><b>${esc(rangeTime(g.minutes))}</b></div>${
      g.avoided ? `<div><span>${esc(g.avoided.label)}</span><b>${esc(String(g.avoided.n))}</b></div>` : ""
    }</div>`;
  }
  if (c.needsScore) {
    return `<div class="pr-sofar"><div class="pr-wait">Not scored yet. SOLID needs a blind judge to read a sample of your tasks. Scoring sends diffs to Claude and spends tokens.</div>
      <div class="pr-wait">${state.canToggle ? `<button type="button" class="btn" data-act="practice-score"${state.scoring ? " disabled" : ""}>${state.scoring ? "Scoring…" : "Score SOLID now"}</button>` : "Open the dashboard with wit serve to score it."}</div></div>`;
  }
  return `<div class="pr-sofar"><div class="pr-wait">Not enough data to claim a gain yet: no savings are claimed until the holdout has a verdict.</div></div>`;
}

function practiceShared(c) {
  const cell = (label, [w, wo], f) => {
    const cls = w == null || wo == null || w === wo ? "" : w < wo ? "good" : "bad";
    return `<div><span>${label}</span><i class="${cls}">${esc(f(w))}</i> <em>vs ${esc(f(wo))}</em></div>`;
  };
  const s = c.shared;
  return `<div class="pr-shared">${cell("Corrected after", s.corrected, (v) => fmtPractice(v, "%"))}${cell("Rework", s.rework, (v) => fmtPractice(v, "%"))}${cell("Cost / task", s.cost, (v) => fmtPractice(v, "$"))}${cell("Duration", s.minutes, (v) => fmtPractice(v, "min"))}</div>`;
}

function practiceTrend(c) {
  const weeks = c.weeks;
  const vals = weeks.flatMap((w) => [w.with, w.without]).filter((v) => v != null);
  if (!vals.length) return `<p class="note">The weekly trend appears once there are numbers to compare.</p>`;
  const top = Math.max(...vals, 1) * 1.1;
  const W = 520, H = 130, L = 40;
  const x = (i) => (weeks.length > 1 ? L + (i * (W - L - 10)) / (weeks.length - 1) : L);
  const y = (v) => H - (v / top) * (H - 14) - 4;
  const line = (k, color) => {
    const pts = weeks.map((w, i) => [i, w[k], w.week]).filter((p) => p[1] != null);
    return `${pts.length > 1 ? `<polyline fill="none" stroke="${color}" stroke-width="2.2" points="${pts.map((p) => `${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(" ")}"/>` : ""}${pts
      .map((p) => `<circle cx="${x(p[0]).toFixed(1)}" cy="${y(p[1]).toFixed(1)}" r="4" fill="${color}"><title>week of ${esc(p[2])} · ${k}: ${esc(fmtPractice(p[1], c.unit))}</title></circle>`)
      .join("")}`;
  };
  return `<svg viewBox="0 0 ${W} 150" role="img" aria-label="${esc(c.label)}: ${esc(c.measure)}, with versus without, by week"><line x1="${L}" x2="${W - 4}" y1="${H}" y2="${H}" stroke="var(--line)"/><text x="${L - 6}" y="${(y(top / 1.1) + 4).toFixed(1)}" text-anchor="end">${esc(fmtPractice(top / 1.1, c.unit))}</text><text x="${L - 6}" y="${H + 3}" text-anchor="end">0</text>${line("without", "var(--muted)")}${line("with", "var(--ok)")}<text x="${L}" y="146">week of ${esc(weeks[0].week)}</text><text x="${W - 6}" y="146" text-anchor="end">latest</text></svg>
  <div class="pr-legend"><span><i class="pr-with"></i>With</span><span><i class="pr-without"></i>Without (random holdout)</span></div>`;
}

function practiceDetails(c) {
  const rows = c.tasks.length
    ? `<div class="ltbl"><table><thead><tr><th>When</th><th>Task</th><th>Arm</th><th class="num">Value</th></tr></thead><tbody>${c.tasks
        .map((t) => `<tr><td>${esc(fmtDate(t.at))} ${esc(fmtClock(t.at))}</td><td class="prompt">${esc(t.prompt)}</td><td>${esc(t.arm)}</td><td class="num">${esc(fmtPractice(t.value, c.unit))}</td></tr>`)
        .join("")}</tbody></table></div>`
    : `<p class="note">No tasks measured yet.</p>`;
  const rule = c.rule ? `<p class="note">Rule: ${esc(c.rule)}</p>` : "";
  return `<details><summary class="meta">Details: the tasks behind these numbers</summary>${rule}${rows}</details>`;
}

/** The one-line gist a collapsed card shows: its verdict, the with/without numbers and what it has saved. */
function practiceGist(c, state) {
  if (c.id === "router") {
    const r = state.routerData;
    if (!r) return `<span class="meta">Waiting for the first numbers…</span>`;
    const saved = Math.max(0, r.would[state.routerScenario === "a" ? "a" : "b"].all);
    return `<span class="pr-g"><span>Would have saved</span> <b>${esc(fmtMoney(saved))}</b></span><span class="pr-g"><span>Really saved</span> <b>${esc(fmtMoney(Math.max(0, r.real.saved)))}</b></span><span class="pr-g"><span>Reroute score</span> <b>${r.quality.avg == null ? "–" : `${r.quality.avg}/100`}</b></span>`;
  }
  if (c.needsScore) return `<span class="pr-g"><span>Not scored yet</span></span>`;
  if (c.state === "before-after")
    return `${practiceVerdict(c)}<span class="pr-g"><span>Before</span> <b>${esc(fmtPractice(c.history.before, c.unit))}</b> <span>vs since</span> <b>${esc(fmtPractice(c.history.since, c.unit))}</b></span><span class="pr-g"><span>weaker evidence</span></span>`;
  const sofar = c.gain ? `<span class="pr-g"><span>Saved so far</span> <b>${esc(rangeUsd(c.gain.usd))}</b></span>` : `<span class="pr-g"><span>${count(c.sWith, "session")} with · ${c.sWithout} without</span></span>`;
  return `${practiceVerdict(c)}<span class="pr-g"><span>With</span> <b>${esc(fmtPractice(c.with, c.unit))}</b> <span>vs without</span> <b>${esc(fmtPractice(c.without, c.unit))}</b></span>${sofar}`;
}

function practiceCard(c, state) {
  const open = (state.open ?? []).includes(c.id);
  const tag = c.agent === "hook" ? `<span class="pr-tag">hook</span>` : c.agent ? `<span class="pr-tag ag">agent: ${esc(c.agent)}</span>` : `<span class="pr-tag">rule only</span>`;
  const bodyId = `pr-body-${esc(c.id)}`;
  const expander = (cls, label) => `<button type="button" class="${cls}" data-act="practice-open" data-id="${esc(c.id)}" aria-expanded="${open}" aria-controls="${bodyId}">${label}</button>`;
  const switchOf = (act) => `<button type="button" class="pr-sw" role="switch" aria-checked="${c.on}" aria-label="${esc(c.label)}" data-act="${act}" data-id="${esc(c.id)}" data-on="${!c.on}"${state.canToggle ? "" : " disabled"}></button>`;
  const head = (sw) =>
    `<div class="pr-head"><div><h3>${expander("pr-exp", `<span class="pr-chev" aria-hidden="true">${open ? "▾" : "▸"}</span>${esc(c.label)} ${tag}`)}</h3><p class="meta">${esc(c.responsibility)}</p></div>${sw}</div>`;
  const gist = open ? "" : `<div class="pr-gist">${practiceGist(c, state)}${expander("pr-more", "Show details ▾")}</div>`;
  const cls = `pr-card${c.on ? "" : " off"}${open ? " open" : ""}`;
  const wrap = (inner) => `<div class="pr-detail" id="${bodyId}"${open ? "" : " hidden"}>${inner}</div>`;
  if (c.id === "router") {
    const replay = `<p class="note">No holdout: the router handles every prompt while it is on, so this card shows what each prompt would have cost under today's rules (a replay), not a with/without contrast.</p>`;
    return `<article class="${cls}" data-id="router">${head(switchOf("router-toggle"))}${gist}${wrap(`${replay}<div class="pr-router">${state.routerHtml ?? ""}</div>`)}</article>`;
  }
  const sw = switchOf("practice-toggle");
  const trend = c.needsScore ? `<p class="note">The trend appears after the first scoring run.</p>` : practiceTrend(c);
  const contrast = c.needsScore
    ? `<p class="note">No score yet.</p>${practiceSoFar(c, state)}${practiceProxies(c)}${practiceReviewer(c)}`
    : `${practiceBars(c)}${practiceUnit(c)}<div class="note">${practiceVerdict(c)}</div>${practiceWhy(c)}${practiceHistory(c)}${practiceProxies(c)}${practiceReviewer(c)}${practiceSoFar(c, state)}${practiceShared(c)}`;
  const mid = `<div class="pr-contrast"><div class="eyebrow">${esc(c.measure)}</div>${contrast}</div>`;
  return `<article class="${cls}" data-id="${esc(c.id)}">${head(sw)}${gist}${wrap(`<div class="pr-body">${mid}<div class="pr-trend"><div class="eyebrow">Weekly: with vs without</div>${trend}</div></div>${practiceDetails(c)}${expander("pr-less", "Hide details ▴")}`)}</article>`;
}

/** One switch for every practice: on when all are, off when none, half when some (PRAC-14). */
function practicesAll(d, state) {
  const n = d.cards.filter((c) => c.on).length;
  const total = d.cards.length;
  const checked = n === total ? "true" : n === 0 ? "false" : "mixed";
  const line = n === total ? `All ${total} are on. Switch off to pause every practice.` : n === 0 ? `All ${total} are off. Switch on to turn every practice on.` : `${n} of ${total} are on. Switch on to turn the rest on.`;
  return `<div class="pr-all"><div><h3>All practices</h3><p class="meta">${esc(line)}</p></div><button type="button" class="pr-sw" role="switch" aria-checked="${checked}" aria-label="All practices" data-act="practice-all" data-on="${n < total}"${state.canToggle ? "" : " disabled"}></button></div>`;
}

/** One hook, skill or agent with its switch: the state as a word, the file, what off does (PRAC-23). */
function itemRow(i, g, state) {
  const where = [i.event, i.matcher].filter(Boolean).join(" · ");
  const label = { hook: "hook", skill: "skill", agent: "agent" }[i.kind];
  const also = i.also.length ? `<span class="it-also">Also in ${esc(i.also.map((k) => GROUP_NAME[k]).join(", "))}${i.used ? "" : `. Not used: the one in ${esc(GROUP_NAME[i.also[0]])} wins`}.</span>` : "";
  const notes = [i.locked ? `<span class="it-lock">${esc(i.locked)}</span>` : "", i.capture ? `<span class="it-warn">Off stops Wit collecting what it records for this project.</span>` : "", g.readOnly ? "" : `<span class="it-off">${esc(i.off)}</span>`, also].filter(Boolean).join(" ");
  const disabled = g.readOnly ? ` disabled aria-describedby="it-ro-${esc(g.key)}"` : !state.canToggle || i.locked ? " disabled" : "";
  return `<li class="it-row"><div class="it-main"><span class="it-name">${esc(i.name)}</span>${where ? ` <span class="it-ev">${esc(where)}</span>` : ""} <span class="it-file">${esc(i.file)}</span>${i.command && g.key !== "wit" ? `<code class="it-cmd">${esc(i.command)}</code>` : ""}<p class="it-notes">${notes}</p></div><span class="it-word">${i.on ? "on" : "off"}</span><button type="button" class="pr-sw" role="switch" aria-checked="${i.on}" aria-label="${esc(`${g.label} ${label} ${i.name}`)}" data-act="item-toggle" data-id="${esc(i.id)}" data-on="${!i.on}" data-expect="${esc(i.expect)}"${disabled}></button></li>`;
}
const GROUP_NAME = { wit: "Wit", project: "This project", home: "Home directory" };

/** The hook, skill and agent switches: Wit's, this project's and the home folder's (read-only), each by kind (PRAC-23). */
export function renderItems(d, state = {}) {
  if (!d) return "";
  const ro = (g) => (g.readOnly ? `<p class="note it-ro" id="it-ro-${esc(g.key)}">Set in your home folder: shown, not changed here.</p>` : "");
  const groups = d.groups
    .map((g) => {
      const kinds = g.kinds
        .map((k) => `<div class="it-kind"><h5>${esc(k.label)} <span class="meta">(${k.items.length})</span></h5>${k.items.length ? `<ul class="it-list">${k.items.map((i) => itemRow(i, g, state)).join("")}</ul>` : `<p class="meta">None.</p>`}</div>`)
        .join("");
      return `<section class="it-group" data-group="${esc(g.key)}" aria-labelledby="it-g-${esc(g.key)}"><h4 id="it-g-${esc(g.key)}">${esc(g.label)} <span class="meta">${g.on} of ${g.total} on</span></h4><p class="note">${esc(g.note)}</p>${ro(g)}${kinds}</section>`;
    })
    .join("");
  const cant = state.canToggle ? "" : `<p class="note">Open the dashboard with wit serve to switch these on or off.</p>`;
  return `<section class="it-wrap" aria-labelledby="it-head"><h3 id="it-head">Hooks, skills and agents</h3><p class="meta"><span data-metric="practices.itemsOn">${d.on} of ${d.total} on</span></p><p class="note">${esc(d.note)}</p>${cant}${groups}</section>`;
}

/** The Practices view: four key numbers and one card per practice, grouped (PRAC-10). */
export function renderPractices(d, state = {}) {
  if (!d) return empty("Waiting for the first numbers…");
  const note = state.canToggle ? "" : `<p class="note">Open the dashboard with wit serve to switch practices on or off.</p>`;
  const groups = PRACTICE_GROUPS.map((g) => ({ g, cards: d.cards.filter((c) => c.group === g) }))
    .filter((x) => x.cards.length)
    .map((x) => `<section class="pr-group"><div class="eyebrow">${esc(x.g)}</div>${x.cards.map((c) => practiceCard(c, state)).join("")}</section>`)
    .join("");
  return `${d.cards.length ? practicesAll(d, state) : ""}${note}${groups}${renderItems(d.items, state)}`;
}
