// The dashboard's information architecture and disclosure model: five views, the Coach, Improvements
// and the Glossary, each read in four levels (headline, key numbers, "Why?", details). Pure functions
// only (data and the metric registry in, HTML or plain values out), so all of it is unit-tested.
import { hbars, histogram, ring, stackedBars } from "./charts.js";
import { bandOf, esc, fmtAgo, fmtClock, fmtMoney, fmtMoneyApprox, fmtMs, fmtNum, fmtPct, fmtTok, fmtUnit, pill } from "./format.js";
import { budgetCard, discoverExtra, lensNote, productLabel, targetsDriver, targetsLead, targetsShow, valueText } from "./lens.js";
import { cvFocusOf, cvKey, cvMutedCount, cvNoScan, cvViews, renderCodeView } from "./code/view.js";
import { mergeNotice } from "./code/notices.js";
import { removedNotice } from "./paradigms/removed.js";
import { cvName } from "./code/treemap.js";
import { COLOUR_DEFAULT, COLOURS, MAP_ONLY, PIC_DEFAULT, PICS } from "./code/pics.js";
import { hxCameraOf, hxZoomParam } from "./history/gestures.js";
import { hxRefOf, rangeIntents } from "./history/range.js";

/** The views, in nav order, each with the question it answers and the tools it reads. */
export const VIEWS = [
  { key: "overview", label: "Overview", question: "How are things going, and what needs me?", tools: ["wit_status", "wit_overview", "wit_health", "wit_improvements", "wit_prompts", "wit_actions"] },
  { key: "flow", label: "Flow", question: "How fast does work get from idea to production, and where does it wait?", tools: ["wit_dora", "wit_ci", "wit_quality"] },
  { key: "code", label: "Code", question: "How is the code put together, is it tested, and where is it tangled?", tools: ["wit_codebase", "wit_tests", "wit_quality", "wit_improvements", "wit_dora"] },
  { key: "cost", label: "Cost", question: "Where do tokens and money go, and what did Wit save?", tools: ["wit_tasks", "wit_quality", "wit_tokens", "wit_improvements", "wit_actions", "wit_budget", "wit_products"] },
  { key: "practices", label: "Practices", question: "Which working practices are on, and are they paying off?", tools: ["wit_practices", "wit_router"] },
  { key: "setup", label: "Setup", question: "Are my hooks, skills and agents helping?", tools: ["wit_overview", "wit_resources", "wit_tokens", "wit_model_fit", "wit_actions", "wit_products", "wit_what_changed"] },
  { key: "coach", label: "Coach", question: "How well am I prompting, and what's my next step up?", tools: ["wit_prompts", "wit_actions"] },
  { key: "discover", label: "Discover", question: "What should I try, keep, switch or drop, and is a trial working?", tools: ["wit_discover"] },
  { key: "improvements", label: "Improvements", question: "What should I change next, and did past changes work?", tools: ["wit_improvements", "wit_actions"] },
  { key: "glossary", label: "Glossary", question: "What does each number mean?", tools: ["wit_definitions"] },
];
const VIEW_KEYS = VIEWS.map((v) => v.key);
const PIC_KEYS = PICS.map((p) => p.key);
/** A page's key: a view, or `code:<pic>` for one of the Code tab's Views. */
export const pageKey = (view, pic) => (view === "code" ? `code:${PIC_KEYS.includes(pic) ? pic : PIC_DEFAULT}` : view);
/** The tools a page reads: a Code View's own, else its view's. */
export const pageTools = (view, pic) => (view === "code" ? PICS.find((p) => p.key === (PIC_KEYS.includes(pic) ? pic : PIC_DEFAULT)).tools : (VIEWS.find((v) => v.key === view)?.tools ?? []));
/** Every page a roll-up walks: each view, the Code tab once per View. */
export const VIEW_PAGES = VIEWS.flatMap((v) =>
  v.key === "code"
    ? PICS.map((p) => ({ key: `code:${p.key}`, view: "code", pic: p.key, label: `${v.label} › ${p.label}`, tools: p.tools }))
    : [{ key: v.key, view: v.key, pic: null, label: v.label, tools: v.tools }],
);
/** A page's name: the view's label, a Code View's as "Code › Tests". */
export const pageLabel = (view, pic) => (view === "code" ? VIEW_PAGES.find((p) => p.key === pageKey(view, pic)).label : (VIEWS.find((v) => v.key === view)?.label ?? view));
/**
 * Old tab names (bookmarks from before the five views, and the Quality tab before 2.12) and where
 * each landed; `notice` says the merge notice is owed.
 */
export const LEGACY_TABS = {
  status: { view: "overview" }, health: { view: "overview" }, delivery: { view: "flow" }, tokens: { view: "cost" }, ai: { view: "cost" }, resources: { view: "setup" }, process: { view: "setup" }, live: { view: "setup" },
  quality: { view: "code", pic: "tests", notice: true }, tests: { view: "code", pic: "tests", notice: true },
};
/** The old `lens=` values, read once into the View and colour they meant (the link is then rewritten). */
const LENS_MOVES = { map: { pic: "deps" }, treemap: { pic: "map", colour: "complexity" }, "treemap:churn": { pic: "map", colour: "churn" }, "treemap:coverage": { pic: "map", colour: "coverage" }, "treemap:size": { pic: "map", colour: "size" }, matrix: { pic: "matrix" } };
/** The metrics that live on Code › Tests (the registry's `pic: "tests"`), all of them Quality's once. */
const TESTS_METRICS = new Set(["tests.count", "tests.failingShare", "tests.flaky", "tests.slowest", "tests.duration", "tests.pyramidShape", "tests.ratio", "guardrails.ok", "coverage.lines", "coverage.branches", "coverage.changedCode", "code.patchCoverage", "code.pyramidShape"]);
/**
 * Where each metric Quality held lives now, by view (src/core/definitions.ts is the registry; a test
 * keeps the two equal), so an old link that names one lands on its home before the registry loads.
 */
export const METRIC_HOMES = Object.fromEntries([
  ...[...TESTS_METRICS, "code.hotspots", "code.complexity", "quality.hotspots"].map((id) => [id, "code"]),
  ...["ai.commitShare", "ai.rework", "reviewers.catchRate", "process.corrections", "process.interrupts", "process.denials", "process.toolErrorRate"].map((id) => [id, "cost"]),
]);
/** The Code View a metric lives on: "tests" for the testing metrics, else none (the Map, or not a Code metric). */
export const picOf = (id) => (TESTS_METRICS.has(id) ? "tests" : null);
/** History's tools: read lazily (the teaser, the History page and its strip), never by a view's own fetch, so not in any view's tools. */
export const LAZY_TOOLS = ["wit_evolution", "wit_evolution_page", "wit_evolution_frames"];
export const RANGES = ["1h", "today", "7d", "30d", "90d", "all"];
export const RANGE_LABEL = { "1h": "Last hour", today: "Today", "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", all: "Everything recorded" };
/** A range in days, for the tools that take `days` (Discover, Compare, products, budget). */
export const RANGE_DAYS = { "1h": 1, today: 1, "7d": 7, "30d": 30, "90d": 90, all: 365 };
export const DEFAULTS = { view: "overview", range: "7d", branch: null, session: null, project: null, product: null, compare: null, metric: null, details: false, paradigm: "classic", alt: null, focus: null, pic: null, colour: null, only: null, sel: null, zoom: null, d3: null, from: null, to: null, at: null, legacyFrom: null };
/** A product id from a link: lowercase letters and dashes only. */
const productOf = (v) => (/^[a-z][a-z-]{1,30}$/.test(v ?? "") ? v : null);
/** A paradigm id from a link, by shape only: the registry (paradigms/index.js paradigmOf) says which ones exist. */
const paradigmIdOf = (v) => (/^[a-z][a-z0-9-]{0,30}$/.test(v ?? "") ? v : DEFAULTS.paradigm);
/** A paradigm's own place from a link (Matrix: its depth and focus), by shape only: short, plain characters. */
const altOf = (v) => (/^[a-z0-9][\w.:,-]{0,59}$/i.test(v ?? "") ? v : null);

// ---------- URL state ----------
/** The range and playhead a Code link names (ARCH-25): refs the server's grammar takes; at dropped with neither end. */
function hxTimeOf(q) {
  const [from, to] = [hxRefOf(q.get("from")), hxRefOf(q.get("to"))];
  return { from, to, at: from || to ? hxRefOf(q.get("at")) : null };
}
/** Page state from a URL hash: `#flow?range=30d&branch=main&metric=ci.criticalPath&details=1`. */
export function parseHash(hash) {
  const raw = String(hash ?? "").replace(/^#/, "");
  const [path, query = ""] = raw.split("?");
  const head = path.split("/")[0];
  const q = new URLSearchParams(query);
  const range = q.get("range");
  const metric = q.get("metric") || null;
  const legacy = VIEW_KEYS.includes(head) ? null : LEGACY_TABS[head] ?? null;
  // A legacy link that names a metric Quality held opens that metric's home (UI-34).
  const home = legacy?.notice && METRIC_HOMES[metric] ? { view: METRIC_HOMES[metric], pic: picOf(metric) } : legacy;
  const view = legacy ? home.view : VIEW_KEYS.includes(head) ? head : DEFAULTS.view;
  // The Code tab's View: the link's pic, else an old lens= read once by the migration table, else the old tab's, else where its metric lives.
  const lens = view === "code" ? LENS_MOVES[q.get("lens")] ?? null : null;
  const named = PIC_KEYS.includes(q.get("pic")) ? q.get("pic") : null;
  const colour = COLOURS.includes(q.get("colour")) ? q.get("colour") : lens?.colour ?? COLOUR_DEFAULT;
  return {
    view,
    range: RANGES.includes(range) ? range : DEFAULTS.range,
    branch: q.get("branch") || null,
    session: q.get("session") || null,
    project: q.get("project") || null,
    product: productOf(q.get("product")),
    compare: q.get("compare") || null,
    metric,
    details: q.get("details") === "1",
    paradigm: paradigmIdOf(q.get("paradigm")),
    alt: altOf(q.get("alt")),
    // The Code tab's level, View and colour (ARCH-10, UI-34): only on the Code tab.
    focus: view === "code" ? cvFocusOf(q.get("focus")) : null,
    pic: view === "code" ? named ?? lens?.pic ?? home?.pic ?? picOf(metric) ?? PIC_DEFAULT : null,
    colour: view === "code" ? colour : null,
    // The Map's legend filter (ARCH-22): one family it draws.
    // A list (only=a,b) keeps its first family the Map draws: 2.12 filters by one.
    only: view === "code" ? (q.get("only") ?? "").split(",").find((f) => MAP_ONLY.includes(f)) ?? null : null,
    // The Map's active item and camera (UX-23, ARCH-23): a focus, and scale_x_y (none at Fit).
    sel: view === "code" ? cvFocusOf(q.get("sel")) : null,
    zoom: view === "code" ? hxZoomParam(hxCameraOf(q.get("zoom"))) : null,
    // 2.5D (ARCH-24): its yaw, in 90° steps; none is 2D.
    d3: view === "code" && ["0", "90", "180", "270"].includes(q.get("d3")) ? q.get("d3") : null,
    // Now or History (ARCH-25): History exactly when from or to is named; the playhead (at) only beside one.
    ...hxTimeOf(view === "code" ? q : new URLSearchParams()),
    // Where an old link came from, when it owes the merge notice: the old tab, or "lens".
    legacyFrom: legacy?.notice ? head : lens ? "lens" : null,
  };
}

/** The hash for a page state, leaving out defaults so links stay short. */
export function toHash(s) {
  const q = new URLSearchParams();
  if (s.range && s.range !== DEFAULTS.range) q.set("range", s.range);
  for (const k of ["project", "product", "branch", "session", "metric", "compare"]) if (s[k]) q.set(k, s[k]);
  if (s.details) q.set("details", "1");
  if (s.paradigm && s.paradigm !== DEFAULTS.paradigm) q.set("paradigm", s.paradigm);
  if (s.alt) q.set("alt", s.alt);
  if (s.view === "code") {
    if (s.focus) q.set("focus", s.focus);
    const pic = s.pic ?? picOf(s.metric);
    if (pic && pic !== PIC_DEFAULT) q.set("pic", pic);
    if (s.colour && s.colour !== COLOUR_DEFAULT) q.set("colour", s.colour);
    if (s.only) q.set("only", s.only);
    for (const k of ["from", "to"]) if (s[k]) q.set(k, s[k]);
    if (s.at && (s.from || s.to)) q.set("at", s.at);
    if (s.sel) q.set("sel", s.sel);
    if (s.zoom) q.set("zoom", s.zoom);
    if (s.d3 != null) q.set("d3", s.d3);
  }
  const qs = q.toString();
  return `#${s.view ?? DEFAULTS.view}${qs ? `?${qs}` : ""}`;
}

/** The page-wide scope a link keeps when it doesn't name it: the project, the time range and the AI product. */
export const SCOPE = ["project", "range", "product"];

/**
 * Page state from a link, keeping the scope already chosen (UI-30): every design's view links are bare
 * (`#flow`), so a link that doesn't name the project, range or product keeps `prev`'s; one that names
 * them wins. Branch and session belong to the view they were picked in, so they aren't carried.
 */
export function withScope(hash, prev) {
  const s = parseHash(hash);
  const named = new URLSearchParams(String(hash ?? "").split("?")[1] ?? "");
  for (const k of SCOPE) if (!named.has(k) && prev[k]) s[k] = prev[k];
  return s;
}

/** The disclosure level a state is at: 2 key numbers (default), 3 a "Why?" open, 4 details shown. */
export const levelOf = (s) => (s.details ? 4 : s.metric ? 3 : 2);

/** The breadcrumb: view › metric › details, each but the last a link back up. */
export function crumbs(s, defs = []) {
  const view = VIEWS.find((v) => v.key === s.view) ?? VIEWS[0];
  const parts = [{ label: view.label, hash: toHash({ ...s, metric: null, details: false }) }];
  if (s.metric) parts.push({ label: byId(defs, s.metric)?.name ?? s.metric, hash: toHash({ ...s, details: false }) });
  if (s.details) parts.push({ label: "Details", hash: toHash(s) });
  return `<nav class="crumbs" aria-label="Breadcrumb"><ol>${parts
    .map((p, i) => (i === parts.length - 1 ? `<li><span aria-current="location">${esc(p.label)}</span></li>` : `<li><a href="${esc(p.hash)}">${esc(p.label)}</a></li>`))
    .join("")}</ol></nav>`;
}

/** Classic's view tabs: one link per view (the shell marks the selected one and wires arrow keys). */
export const renderTabs = (views) => views.map((v) => `<a href="#${v.key}" role="tab" id="tab-${v.key}" data-view="${v.key}" aria-controls="panel-${v.key}">${esc(v.label)}</a>`).join("");

// ---------- registry helpers ----------
export const byId = (defs, id) => (defs ?? []).find((d) => d.id === id) ?? null;

/** The trend of a series: the mean of its later half against its earlier half, ±5% counts as flat. */
export function trendOf(values, direction = "neutral") {
  const xs = (values ?? []).filter((v) => v != null && Number.isFinite(v));
  if (xs.length < 2) return null;
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const k = Math.floor(xs.length / 2);
  const prev = mean(xs.slice(0, k));
  const last = mean(xs.slice(k));
  const pct = prev === 0 ? (last === 0 ? 0 : 1) : (last - prev) / Math.abs(prev);
  const dir = Math.abs(pct) < 0.05 ? "flat" : pct > 0 ? "up" : "down";
  const status = dir === "flat" || direction === "neutral" ? "unknown" : (dir === "up") === (direction === "higher") ? "good" : "bad";
  return { dir, pct, status, arrow: dir === "up" ? "↑" : dir === "down" ? "↓" : "→" };
}

const fmtBy = { percent: (v) => fmtPct(v), ms: fmtMs, usd: fmtMoney, hours: (v) => (v == null ? "–" : `${fmtNum(v)} h`), minutes: (v) => (v == null ? "–" : `${fmtNum(v)} min`), score: (v) => (v == null ? "–" : String(Math.round(v))), status: (v) => (v == null ? "–" : v ? "Holding" : "Broken") };
/** A value in its registry unit. */
export const fmtMetric = (def, v) => (fmtBy[def?.unit] ?? fmtNum)(v);

// ---------- key numbers per view ----------
/** One-series bars for a driver chart: one colour (identity is the label), value beside each label. */
const bars = (rows, fmt = fmtNum) => (rows.length ? hbars(rows.map((r) => ({ ...r, sub: r.sub ? `${fmt(r.value)} · ${r.sub}` : fmt(r.value) })), { colorIndex: 0, fmt }) : "");

const sum = (xs) => xs.reduce((a, b) => a + (b ?? 0), 0);
const pyr = (d) => d.wit_tests?.pyramid ?? d.wit_health?.pyramid ?? null;
const kids = (d) => pyr(d)?.children ?? [];
/** Failures among the tests that ran (passed or failed): never-run and skipped tests say nothing yet, as in the scorecard. */
const failingShare = (p) => (p && p.passed + p.failed ? p.failed / (p.passed + p.failed) : null);
/** The Code view has an answer with a scan behind it. */
const cvScanned = (d) => !!d.wit_codebase && !cvNoScan(d.wit_codebase);
const CV_NO_SCAN = "No code scan yet: Wit reads the tracked source in the background. Open this view again in a moment.";

/**
 * Each view's 3–4 key numbers: registry id, value from the views' tool data, a series for the
 * trend arrow, an optional display override and the driver chart shown under "Why?".
 */
export const KEY_NUMBERS = {
  overview: [
    { id: "status.waiting", get: (d) => d.wit_status?.waiting.length, driver: (d) => listOf((d.wit_status?.waiting ?? []).map((w) => `${esc(w.label ?? w.kind)} <span class="meta">${esc(w.title ?? "")}</span>`), "Nothing waits on you.") },
    { id: "status.running", get: (d) => d.wit_status?.inFlight.length, driver: (d) => listOf((d.wit_status?.inFlight ?? []).map((r) => `${esc(r.label)} <span class="meta">${esc(r.kind)} · ${esc(fmtMs(r.p50))} usual</span>`), "Nothing is running.") },
    { id: "health.score", get: (d) => d.wit_health?.score, driver: (d) => (d.wit_health ? `<div class="why-ring">${ring(d.wit_health.score, { label: "SDLC health" })}${bars(d.wit_health.stages.map((s) => ({ label: s.label, value: s.status === "good" ? 1 : s.status === "warn" ? 0.5 : s.status === "bad" ? 0.05 : 0 })), (v) => (v >= 1 ? "good" : v >= 0.5 ? "needs a look" : v > 0 ? "bad" : "no data"))}</div>` : "") },
    { id: "targets.met", get: (d) => (d.wit_overview?.targets?.measured ? d.wit_overview.targets.met : null), show: (d) => targetsShow(d.wit_overview?.targets), driver: (d) => targetsDriver(d.wit_overview?.targets), empty: "No target has data yet. Targets come from <code>.claude/wit/goals.yml</code> (or the defaults) and fill in as Wit reads this project." },
  ],
  flow: [
    { id: "dora.deployFrequency", get: (d) => d.wit_dora?.frequency.perDay, show: (d) => (d.wit_dora?.deploys ? fmtUnit(d.wit_dora.frequency.perWeek, "perWeek") : "–"), series: (d) => d.wit_dora?.weeks.map((w) => w.deploys), driver: (d) => deployBars(d.wit_dora) },
    { id: "dora.leadTime", get: (d) => d.wit_dora?.leadTime.p50, series: (d) => d.wit_dora?.weeks.map((w) => w.leadP50), driver: (d) => (d.wit_dora?.leadHistogram ? histogram(d.wit_dora.leadHistogram, { label: "Lead time of each deploy" }) : "") },
    { id: "dora.changeFailureRate", get: (d) => d.wit_dora?.failureRate.rate, series: (d) => d.wit_dora?.weeks.map((w) => (w.deploys ? w.failed / w.deploys : null)), driver: (d) => deployBars(d.wit_dora) },
    { id: "ci.criticalPath", get: (d) => d.wit_ci?.medianPathMs, driver: (d) => (d.wit_ci?.bottlenecks?.length ? bars(d.wit_ci.bottlenecks.slice(0, 6).map((b) => ({ label: b.stage, value: b.shareOfCriticalPath, sub: `${b.minutesPerWeek} min/wk · ${b.trend}` })), fmtPct) : ""), empty: 'No CI jobs read yet. Turn on <code>"gh": true</code> in <code>.claude/wit.json</code> to read GitHub Actions runs with the <code>gh</code> CLI.' },
  ],
  cost: [
    { id: "cost.estimated", get: (d) => d.wit_tasks?.totals.cost, show: (d) => fmtMoneyApprox(d.wit_tasks?.totals.cost, d.wit_tasks?.totals.approx), series: (d) => d.wit_tasks?.days.map((x) => sum(Object.entries(x).filter(([k]) => k !== "day").map(([, v]) => v))), driver: (d) => bars((d.wit_tasks?.byCategory ?? []).map((c) => ({ label: c.category, value: c.cost, sub: `${fmtNum(c.tasks)} tasks` })), fmtMoney), empty: "No Claude Code replies in this range yet; tokens come from the session transcripts." },
    { id: "tokens.cacheHitRate", get: (d) => d.wit_tasks?.totals.cacheHit, driver: (d) => (d.wit_tasks ? bars([{ label: "Read from cache", value: d.wit_tasks.totals.tokensCached }, { label: "New input and output", value: d.wit_tasks.totals.tokensNew }], fmtNum) : "") },
    { id: "cost.perTask", get: (d) => d.wit_tasks?.totals.costPerTask, show: (d) => fmtMoneyApprox(d.wit_tasks?.totals.costPerTask, d.wit_tasks?.totals.approx), driver: (d) => bars((d.wit_tasks?.byModel ?? []).map((m) => ({ label: m.model, value: m.cost, sub: `${fmtNum(m.tokensNew)} new tokens` })), fmtMoney) },
    { id: "model.avoidable", get: (d) => d.wit_tasks?.totals.avoidable, driver: (d) => overList(d.wit_tasks?.overpowered ?? []), empty: "No overpowered prompts in this range: every prompt ran on a model suited to it." },
  ],
  setup: [
    { id: "hooks.runs", get: (d) => d.wit_overview?.kpis.hookRuns, series: (d) => d.wit_overview?.days.map((x) => x.hookMs), driver: (d) => setupDays(d), empty: "No hook runs recorded. Run <code>wit init</code> to time every hook." },
    { id: "hooks.p95", get: (d) => d.wit_overview?.kpis.hookP95, driver: (d) => setupDays(d) },
    { id: "hints.followed", get: (d) => (d.wit_overview?.kpis.hints ? d.wit_overview.kpis.hintsConverted / d.wit_overview.kpis.hints : null), driver: (d) => (d.wit_overview ? bars([{ label: "Hints given", value: d.wit_overview.kpis.hints }, { label: "Hints followed", value: d.wit_overview.kpis.hintsConverted }, { label: "Skill loads", value: d.wit_overview.kpis.skillLoads }], fmtNum) : "") },
    { id: "agents.runs", get: (d) => d.wit_overview?.kpis.agentRuns, series: (d) => d.wit_overview?.days.map((x) => x.agentMs), driver: (d) => bars((d.wit_tokens?.agents ?? []).map((a) => ({ label: a.type, value: a.runs })), fmtNum) },
  ],
  improvements: [
    { id: "improvements.score", get: (d) => d.wit_improvements?.backlog.ranked[0]?.score ?? null, driver: (d) => bars((d.wit_improvements?.backlog.ranked ?? []).slice(0, 6).map((i) => ({ label: i.title, value: i.score })), (v) => String(Math.round(v))), empty: "No improvements suggested yet." },
    { id: "improvements.minutesPerWeek", get: (d) => (d.wit_improvements ? sum(d.wit_improvements.backlog.ranked.map((i) => i.minutesPerWeek)) : null), driver: (d) => bars((d.wit_improvements?.backlog.ranked ?? []).filter((i) => i.minutesPerWeek).map((i) => ({ label: i.title, value: i.minutesPerWeek })), (v) => `${fmtNum(v)} min`) },
    { id: "guardrails.ok", get: (d) => d.wit_improvements?.guardrails.ok, driver: (d) => KEY_NUMBERS.code.tests[3].driver(d) },
    { id: "savings.developerHours", get: (d) => d.wit_improvements?.savings.developerHours?.perWeek ?? null, driver: (d) => { const s = d.wit_improvements?.savings; return s ? bars([{ label: "Tokens saved, 30 days", value: s.tokens?.last_30d ?? 0 }, { label: "Developer hours, all time", value: s.developerHours?.allTime ?? 0 }], fmtNum) : ""; }, empty: "Savings appear once an experiment in <code>.claude/wit.json</code> has a verdict." },
  ],
  coach: [
    { id: "coach.promptScore", get: (d) => d.wit_prompts?.score, show: (d) => (d.wit_prompts?.calibrating ? (d.wit_prompts.scored ? `Calibrating ${d.wit_prompts.scored}/${d.wit_prompts.needed}` : "–") : fmtMetric({ unit: "score" }, d.wit_prompts?.score)), series: (d) => d.wit_prompts?.days.map((x) => x.score), driver: (d) => bars((d.wit_prompts?.days ?? []).filter((x) => x.score != null).map((x) => ({ label: x.day.slice(5), value: x.score, sub: `${x.score} · ${x.prompts} prompt${x.prompts === 1 ? "" : "s"}` })), (v) => String(Math.round(v))), empty: "No prompts scored in the last 14 days yet." },
    { id: "coach.weakestSkill", get: (d) => d.wit_prompts?.weakest?.score, show: (d) => (d.wit_prompts?.weakest ? `${d.wit_prompts.weakest.label} · ${d.wit_prompts.weakest.score}` : "–"), driver: (d) => skillBars(d.wit_prompts?.skills ?? []) },
    { id: "coach.successCheckRate", get: (d) => d.wit_prompts?.successCheckRate, driver: (d) => (d.wit_prompts?.focus?.skill === "success" ? focusCard(d.wit_prompts) : `<p class="meta">${esc(GAP_SUCCESS)}</p>`) },
    { id: "model.fit", get: (d) => d.wit_prompts?.modelFit?.score, show: (d) => { const m = d.wit_prompts?.modelFit; return m?.calibrating ? (m.judged ? `Calibrating ${m.judged}/${m.needed}` : "–") : fmtMetric({ unit: "score" }, m?.score); }, driver: (d) => playbook(d.wit_prompts?.modelFit), empty: "No prompts with a model to judge yet." },
  ],
  practices: [
    { id: "practices.on", get: (d) => d.wit_practices?.on, show: (d) => (d.wit_practices ? `${d.wit_practices.on} of ${d.wit_practices.total}` : "–"), driver: (d) => listOf((d.wit_practices?.cards ?? []).filter((c) => c.on).map((c) => esc(c.label))) },
    { id: "practices.adherence", get: (d) => (d.wit_practices?.adherence == null ? null : d.wit_practices.adherence / 100), driver: (d) => bars((d.wit_practices?.cards ?? []).filter((c) => c.on && c.unit === "%" && c.with != null).map((c) => ({ label: c.label, value: c.with, sub: `${c.nWith} tasks with it` }))) },
    { id: "practices.gain", get: (d) => d.wit_practices?.gain.usd, driver: (d) => bars((d.wit_practices?.cards ?? []).filter((c) => c.gain).map((c) => ({ label: c.label, value: Math.round(((c.gain.usd[0] + c.gain.usd[1]) / 2) * 100) / 100, sub: "saved so far" }))), empty: "No practice has a proven difference yet; each needs 8 sessions and 10 tasks with it and as many without (1 session in 5 runs without it on purpose)." },
    { id: "router.wouldSave", get: (d) => d.wit_router?.would.b.week, driver: (d) => (d.wit_router ? `<p class="meta">Router + Sonnet over the last 7 days. Switch it and see every prompt in the Router card below.</p>` : "") },
  ],
  // The Code tab: its Map, Dependencies and Matrix share the structure's four; Tests keeps what the Quality tab led with.
  code: {
    map: [
      { id: "code.hotspots", get: (d) => cvKey(d.wit_codebase, "hotspots"), driver: (d) => cvScanned(d) ? bars(d.wit_codebase.modules.filter((m) => m.hotspots).map((m) => ({ label: cvName(m), value: m.hotspots })), fmtNum) : "", empty: CV_NO_SCAN },
      { id: "arch.cycles", get: (d) => cvKey(d.wit_codebase, "cycles"), show: (d) => cvMutedCount(d.wit_codebase, "cycles"), driver: (d) => cvScanned(d) ? listOf(d.wit_codebase.cycles.map((c) => `${esc(c.members.join(" → "))} <span class="meta">${esc(`${fmtNum(c.edges)} imports`)}</span>`), "No import cycles.") : "", empty: CV_NO_SCAN },
      { id: "arch.ruleBreaks", get: (d) => cvKey(d.wit_codebase, "ruleBreaks"), show: (d) => cvMutedCount(d.wit_codebase, "ruleBreaks"), driver: (d) => cvScanned(d) ? listOf(d.wit_codebase.ruleBreaks.map((b) => `<code>${esc(`${b.from}:${b.line}`)}</code> imports <code>${esc(b.spec)}</code> <span class="meta">${esc(b.rule)}</span>`), "No rule breaks. Rules come from architecture.rules in .claude/wit.json; with none set, nothing is checked.") : "", empty: CV_NO_SCAN },
      { id: "code.changeRisk", get: (d) => (cvScanned(d) ? d.wit_codebase.metrics?.changeRisk.share ?? null : null), driver: (d) => (cvScanned(d) && d.wit_codebase.metrics ? listOf(d.wit_codebase.metrics.changeRisk.worst.map((f) => `<code>${esc(`${f.path}:${f.line}`)}</code> ${esc(f.fn)} <span class="meta">${esc(`CRAP ${f.score}`)}</span>`), "No function is risky to change.") : ""), empty: CV_NO_SCAN },
    ],
    tests: [
      { id: "tests.failingShare", get: (d) => failingShare(pyr(d)), driver: (d) => bars(kids(d).map((c) => ({ label: c.label ?? c.key, value: c.failed, sub: `${fmtNum(c.tests)} tests` })), fmtNum), empty: "No test results yet. Have your test runner write JUnit XML (and lcov for coverage) where Wit can read it." },
      { id: "coverage.lines", get: (d) => pyr(d)?.coverage?.lines ?? null, driver: (d) => bars(kids(d).filter((c) => c.coverage).map((c) => ({ label: c.label ?? c.key, value: c.coverage.lines })), fmtPct), empty: "No coverage report found. Write lcov (e.g. coverage/lcov.info) from your test run." },
      { id: "tests.flaky", get: (d) => pyr(d)?.flaky ?? null, driver: (d) => listOf((d.wit_tests?.flaky ?? []).slice(0, 8).map((f) => `<code>${esc(f.name ?? f.test ?? f.id ?? "")}</code>`), "No flaky tests in recent runs.") },
      { id: "guardrails.ok", get: (d) => d.wit_improvements?.guardrails.ok, driver: (d) => listOf((d.wit_improvements?.guardrails.results ?? []).map((r) => `${pill(r.ok ? "good" : "bad", r.ok ? "holds" : "broken")} <code>${esc(r.rule)}</code> <span class="meta">${esc(r.detail)}</span>`), "No guardrail checked yet.") },
    ],
  },
  discover: [
    { id: "discover.recommendations", get: (d) => d.wit_discover?.recommendations.length, driver: (d) => bars(Object.entries(countBy(d.wit_discover?.recommendations ?? [], (r) => REC_WORD[r.kind])).map(([label, value]) => ({ label, value })), fmtNum), empty: "No recommendations yet: they come from this project's sessions and, after a scan, the registries." },
    { id: "discover.value", get: (d) => d.wit_discover?.recommendations[0]?.value.monthly ?? null, show: (d) => { const r = d.wit_discover?.recommendations[0]; return r?.value.monthly != null ? valueText(r).replace(/ a month.*$/, "/mo") : "–"; }, driver: (d) => bars((d.wit_discover?.recommendations ?? []).filter((r) => r.value.monthly != null).slice(0, 6).map((r) => ({ label: r.title, value: r.value.monthly, sub: `${valueText(r)} · ${r.evidence.grade} evidence` })), fmtMoney), empty: "No recommendation has a value yet: one needs a measured difference or a need with an estimate." },
    { id: "trials.open", get: (d) => (d.wit_discover ? d.wit_discover.trials.filter((t) => t.status !== "ended").length : null), driver: (d) => listOf((d.wit_discover?.trials ?? []).filter((t) => t.status !== "ended").map((t) => `${esc(t.name)} <span class="meta">${esc(t.status)} · ${t.sessions.before} sessions before, ${t.sessions.since} since</span>`), "No trial is running. Start one from a recommendation.") },
  ],
  glossary: [],
};
/** A page's key numbers: a Code View's (deps and matrix share the Map's), else its view's; none for an unknown one. */
export const keyNumbersFor = (view, pic) => (view === "code" ? KEY_NUMBERS.code[pic === "tests" ? "tests" : "map"] : Object.hasOwn(KEY_NUMBERS, view) ? KEY_NUMBERS[view] : []);
const REC_WORD = { remove: "Remove", keep: "Keep", reconsider: "Reconsider", switch: "Switch to", try: "Try" };
const countBy = (xs, f) => xs.reduce((m, x) => ((m[f(x)] = (m[f(x)] ?? 0) + 1), m), {});

const GAP_SUCCESS = "A success check is a test or command to run, the result you expect, or steps to reproduce: it lets Claude prove its work.";
export const LEVEL_STEP = { Learning: 1, Practising: 2, Proficient: 3, Mastered: 4 };
/** The six skills as contributor bars, each with its mastery level in words and as four steps. */
export function skillBars(skills) {
  if (!skills.length) return "";
  return `<ul class="skills">${skills
    .map((k) => `<li><div class="sk-top"><span class="sk-l">${esc(k.label)}</span><span class="lvl lvl-${LEVEL_STEP[k.level]}">${esc(k.samples ? k.level : "No prompts yet")}</span><span class="stamp">${k.score == null ? "–" : esc(k.score)}</span></div><div class="sk-bar" role="meter" aria-label="${esc(k.label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${k.score ?? 0}" aria-valuetext="${esc(k.score == null ? "no data" : `${k.score} of 100, ${k.level}`)}"><i style="width:${k.score ?? 0}%"></i></div></li>`)
    .join("")}</ul>`;
}
/** The week's one tip: the weakest skill, a before/after from your own history, a time you got it right. */
export function focusCard(c) {
  const f = c?.focus;
  if (!f) return "";
  const ex = f.example;
  return `<section class="focus" aria-labelledby="focus-h"><div class="eyebrow">This week's focus</div><h2 id="focus-h">${esc(f.label)}</h2><p>${esc(f.tip)}</p>
    ${ex ? `<figure class="rw-fig"><figcaption class="meta">From your prompts, with only the missing part added</figcaption><p class="rw">${esc(ex.before)}${ex.added ? `<ins>${esc(ex.added)}</ins>` : ""}</p>${ex.note ? `<p class="meta">${esc(ex.note)}</p>` : ""}</figure>` : ""}
    ${f.good ? `<p class="meta"><span aria-hidden="true">✓</span> You did it here: “${esc(f.good)}”</p>` : ""}</section>`;
}
/** The Coach's sentence for the Overview headline, once a week: null when shown already this week or not calibrated. */
export function coachLine(c, seenWeek) {
  if (!c || c.calibrating || !c.scored || c.recap?.weekOf === seenWeek) return null;
  const save = c.modelFit?.avoidablePerWeek ?? 0;
  return save >= 1 ? `${c.sentence} You'd save ~${fmtMoney(save)}/week by right-sizing models.` : c.sentence;
}

/** "Which model for what", from your own history: each kind of task, its model, and how often you matched it. */
export function playbook(m) {
  if (!m?.playbook?.length) return "";
  return `<div class="ltbl"><table><caption class="sr">Which model for which kind of task</caption><thead><tr><th scope="col">Kind of task</th><th scope="col">Model</th><th scope="col" class="num">Prompts</th><th scope="col" class="num">You matched it</th></tr></thead><tbody>${m.playbook
    .map((p) => `<tr><td>${esc(p.label)}</td><td>${esc(p.model)}${p.held ? ' <span class="meta">(kept: cheaper runs were corrected)</span>' : ""}</td><td class="num">${esc(p.prompts)}</td><td class="num">${fmtPct(p.matched)}</td></tr>`)
    .join("")}</tbody></table></div>`;
}
/** The most overpowered prompts, each with what it cost and would have. */
export const overList = (rows) =>
  rows.length ? listOf(rows.map((r) => `${esc(r.prompt.length > 90 ? `${r.prompt.slice(0, 89)}…` : r.prompt)} <span class="meta">${esc(r.model)} · ${esc(fmtMoney(r.cost))}, ~${esc(fmtMoney(r.saving))} avoidable</span>`), "") : "";
/** The newest milestone not yet shown; null on a first visit (old milestones aren't news) or when none is new. */
export function newMoment(moments, seenAt) {
  const m = (moments ?? [])[0];
  return m && seenAt && m.at > seenAt ? m : null;
}

function deployBars(dora) {
  if (!dora?.weeks?.length) return "";
  return stackedBars(dora.weeks.map((w) => ({ label: new Date(w.week).toISOString().slice(5, 10), values: { ok: w.deploys - w.failed, failed: w.failed } })), ["ok", "failed"], { keyLabel: (k) => (k === "ok" ? "Deploys" : "Needed a fix"), color: (k) => (k === "ok" ? "var(--s1)" : "var(--s2)"), label: "Deploys per week" });
}
function setupDays(d) {
  const days = d.wit_overview?.days ?? [];
  return days.length ? stackedBars(days.map((x) => ({ label: x.day.slice(5), values: { hookMs: x.hookMs, agentMs: x.agentMs } })), ["hookMs", "agentMs"], { keyLabel: (k) => (k === "hookMs" ? "Hooks" : "Agents"), fmt: fmtMs, label: "Time in hooks and agents per day" }) : "";
}
const listOf = (items, none) => (items.length ? `<ul class="plain">${items.map((i) => `<li>${i}</li>`).join("")}</ul>` : `<p class="meta">${esc(none)}</p>`);

/**
 * A page's key numbers (a view's, a Code View's by `pic`), worked out: value, display, band, trend and definition.
 * @param {string} view
 * @param {any} data
 * @param {any[]} defs
 * @param {string | null} [pic]
 */
export function keyNumbers(view, data, defs, pic = null) {
  return keyNumbersFor(view, pic).map((k) => {
    const def = byId(defs, k.id);
    const raw = k.get(data);
    const value = raw === undefined ? null : raw;
    const trend = k.series ? trendOf(k.series(data), def?.direction) : null;
    // A `show` of null leaves the number as the definition formats it.
    return { id: k.id, def, name: def?.name ?? k.id, value, display: k.show?.(data) ?? fmtMetric(def, value), status: bandOf(def, value), trend };
  });
}

const NOUN = { overview: "Things", flow: "Delivery", code: "The code", "code:tests": "Testing", cost: "Spend", practices: "Practices", setup: "Your setup", improvements: "The backlog", discover: "Discover" };
const STATUS_WORD = { good: "healthy", warn: "worth a look", bad: "needs attention" };
const pctWord = (p) => (Math.abs(p) > 3 ? "sharply" : `${Math.round(Math.abs(p) * 100)}%`);
/**
 * One plain sentence about a page, generated from its key numbers.
 * @param {string} view
 * @param {any[]} nums
 * @param {any} [data]
 * @param {string | null} [pic]
 */
export function headline(view, nums, data = {}, pic = null) {
  const noun = NOUN[pageKey(view, pic)] ?? NOUN[view];
  if (view === "coach" && data.wit_prompts) return data.wit_prompts.sentence;
  const known = nums.filter((n) => n.value != null);
  if (!known.length) return view === "code" ? CV_NO_SCAN : `No numbers here yet. ${view === "flow" ? "Deploys come from git tags or merges; CI needs gh turned on." : "They appear as Claude Code works in this project."}`;
  const worst = known.find((n) => n.status === "bad") ?? known.find((n) => n.status === "warn");
  const moved = known.filter((n) => n.trend && n.trend.dir !== "flat").sort((a, b) => Math.abs(b.trend.pct) - Math.abs(a.trend.pct))[0];
  // A number with no bands can't be "healthy" while it moves the wrong way (spend rising, say).
  const worsening = worst ? null : known.find((n) => n.status === "unknown" && n.trend?.status === "bad");
  const drift = (n) => `${n.name.toLowerCase()} is ${n.trend.dir === "up" ? "rising" : "falling"} (${n.display})`;
  let s;
  if (view === "overview") {
    const w = data.wit_status?.waiting.length ?? 0;
    const r = data.wit_status?.inFlight.length ?? 0;
    const lead = targetsLead(data.wit_overview?.targets);
    s = `${lead ? `${lead}; ` : ""}${w ? `${w} thing${w === 1 ? "" : "s"} wait${w === 1 ? "s" : ""} on you` : `${lead ? "n" : "N"}othing waits on you`}, ${r ? `${r} running now` : "nothing running"}`;
    s += worst ? `; ${worst.name.toLowerCase()} ${STATUS_WORD[worst.status]} (${worst.display}).` : worsening ? `; ${drift(worsening)}.` : ".";
  } else if (view === "practices" && data.wit_practices) {
    const p = data.wit_practices;
    s = `${p.on} of ${p.total} practices on${p.tooEarly ? `; ${p.tooEarly} still too early to judge` : ""}.`;
  } else if (view === "discover" && data.wit_discover) {
    const top = data.wit_discover.recommendations[0];
    const n = data.wit_discover.recommendations.length;
    s = top ? `${n} recommendation${n === 1 ? "" : "s"}; start with “${top.title}” (${top.evidence.grade} evidence${top.value.monthly == null ? "" : `, ${valueText(top).toLowerCase()}`}).` : "Nothing to recommend yet: scan the registries, or come back after more sessions.";
  } else if (view === "improvements" && data.wit_improvements?.backlog.ranked.length) {
    const r = data.wit_improvements.backlog.ranked;
    s = `${r.length} improvement${r.length === 1 ? "" : "s"} ranked; start with “${r[0].title}”${data.wit_improvements.guardrails.ok === false ? ", but a quality guardrail broke" : ""}.`;
  } else {
    s = worst ? `${noun}: ${worst.name.toLowerCase()} ${STATUS_WORD[worst.status]} at ${worst.display}` : worsening ? `${noun}: ${drift(worsening)}` : `${noun} ${view === "setup" ? "looks" : "is"} healthy`;
    if (moved && moved !== worsening) s += `; ${moved.name.toLowerCase()} ${moved.trend.dir === "up" ? "rose" : "fell"} ${pctWord(moved.trend.pct)} lately`;
    s += ".";
  }
  return s;
}

// ---------- rendering: levels 1–3 ----------
const NUM_TEXT = { good: "Good", warn: "Needs a look", bad: "Bad" };
const NUM_ICON = { good: "✓", warn: "!", bad: "✕", unknown: "" };

/** One key number as a button (opens "Why?") with its ⓘ popover trigger beside it. */
export function numberTile(n, open = false) {
  const t = n.trend;
  const trend = t ? `<span class="trend t-${t.status}" title="${esc(`Trend: ${t.dir} ${pctWord(t.pct)}`)}"><span aria-hidden="true">${t.arrow}</span><span class="sr">${esc(`trend ${t.dir} ${pctWord(t.pct)}`)}</span></span>` : "";
  return `<div class="num s-${n.status}${open ? " open" : ""}" data-metric="${esc(n.id)}" id="m-${esc(n.id.replace(/\./g, "-"))}">
    <button type="button" class="num-main" data-act="why" data-metric="${esc(n.id)}" aria-expanded="${open}" aria-controls="why-panel">
      <span class="num-label">${esc(n.name)}</span>
      <span class="num-val">${esc(n.display)}${trend}</span>
      <span class="num-band">${n.status === "unknown" ? "" : `<span aria-hidden="true">${NUM_ICON[n.status]}</span> `}${esc(n.value == null ? "No data yet" : n.status === "unknown" ? "" : NUM_TEXT[n.status])}</span>
    </button>
    <button type="button" class="info" data-act="info" data-metric="${esc(n.id)}" aria-haspopup="dialog" aria-label="${esc(`What is ${n.name}?`)}">ⓘ</button>
  </div>`;
}

/** The "what is this?" popover body for a metric. */
export function infoPopover(def) {
  if (!def) return "";
  return `<div class="pop" role="dialog" aria-modal="false" aria-labelledby="pop-t" id="pop">
    <h3 id="pop-t">${esc(def.name)}</h3><p>${esc(def.definition)}</p>
    <dl><dt>Formula</dt><dd><code>${esc(def.formula)}</code></dd><dt>Source</dt><dd>${esc(def.source)}</dd><dt>Better</dt><dd>${esc(def.direction === "neutral" ? "read in context" : def.direction)}</dd></dl>
    <a href="#glossary?metric=${esc(def.id)}" data-act="close-pop">Open in glossary</a>
  </div>`;
}

// ---------- Wit's own tokens, in the header of every view (BUD-10, BUD-11) ----------
/** A read older than this is not called live. */
export const STALE_MS = 30_000;
/**
 * The chip's state: a snapshot is a snapshot; nothing read yet is loading (unless reads fail: not
 * live); live only while the stream is up (or there is none to watch), the last read succeeded and
 * is at most STALE_MS old. Never a stale figure shown as live.
 */
export function overheadLive({ snapshot, stream, has, okAt, failedAt, now }) {
  if (snapshot) return has ? "snapshot" : "stale";
  if (!has) return failedAt != null ? "stale" : "loading";
  if (stream === false || (failedAt != null && failedAt >= okAt) || now - okAt > STALE_MS) return "stale";
  return "live";
}
const WO_WINDOWS = [["hour", "wo-h", "1h", "1 h", "the last hour"], ["day", "wo-d", "1d", "1 day", "the last day"], ["month", "wo-m", "30d", "30 days", "the last 30 days"]];
const woTok = (w) => (w ? fmtTok(w.tokens, w.estimated) : "–");
/**
 * A window's or part's dollars (BUD-12): ≈ when any of it is an estimate (hook injections priced at a
 * model's input price), "unpriced" when all it has has no price (never $0), and what is left unpriced
 * beside the rest ("+" in the chip, the count in full).
 */
export function woMoney(w, full = false) {
  if (!w) return "–";
  if (w.usd === 0 && w.unpriced) return "unpriced";
  const m = `${w.usdEst ? "≈" : ""}${fmtMoney(w.usd)}`;
  return w.unpriced ? (full ? `${m} + ${w.unpriced} unpriced` : `${m}+`) : m;
}
/** The same dollars in words for a screen reader. */
const woSay = (w) => {
  if (w.usd === 0 && w.unpriced) return "unpriced";
  const m = fmtMoney(w.usd);
  return `${w.usdEst ? "estimated " : ""}${m.startsWith("<") ? `under ${m.slice(1)}` : m}${w.unpriced ? " plus unpriced spend" : ""}`;
};
/**
 * The header chip's content: "Wit used 1h · 1d · 30d" (narrow screens keep the day), the same in
 * words for screen readers, and "not live" or a snapshot's time. Not a live region: it changes quietly.
 */
export function overheadChip(o, ui) {
  const windows = WO_WINDOWS.map(([k, cls, short]) => `<span class="wo-w ${cls}" aria-hidden="true"><span class="wo-k">${short}</span> ${esc(woTok(o?.[k]))}${o ? ` ${esc(`(${woMoney(o[k])})`)}` : ""}</span>`).join('<span class="wo-sep" aria-hidden="true">·</span>');
  const said = o ? WO_WINDOWS.map(([k, , , , words]) => `${o[k].estimated ? "about " : ""}${woTok(o[k]).replace("≈", "")} (${woSay(o[k])}) in ${words}`).join(", ") : "loading";
  const st = ui.state === "stale" ? "not live" : ui.state === "snapshot" && o ? `as of ${fmtClock(o.now)}` : "";
  return `<span class="wo-l" aria-hidden="true">Wit used</span>${windows}${st ? `<span class="wo-st">${esc(st)}</span>` : ""}<span class="sr">Wit's own tokens: ${esc(said)}${st ? `, ${esc(st)}` : ""}</span>`;
}
/** The chip's title: when it was last updated, or why it is not live. */
export function overheadTitle(o, ui) {
  if (ui.state === "snapshot") return `Wit's own tokens as of ${fmtClock(o.now)}, when this snapshot was taken.`;
  if (ui.state === "loading") return "Wit's own tokens: loading.";
  if (ui.state === "stale") return `Not live: the connection to Wit dropped or its last read failed. Last updated ${fmtAgo(ui.okAt, ui.now)}.`;
  return `Wit's own tokens, updated ${fmtAgo(ui.okAt, ui.now)}. Open for the breakdown.`;
}
/** The popover's body: the three windows by part (those with anything in 30 days), dollars, what is estimated, and when. */
export function overheadBody(o, ui) {
  if (!o) return `<p class="meta">${ui.state === "stale" ? "Not live: Wit couldn't be read." : "Loading…"}</p>`;
  const when = ui.state === "snapshot" ? `As of ${fmtClock(o.now)}, when this snapshot was taken.` : ui.state === "stale" ? `Not live: last updated ${fmtAgo(ui.okAt, ui.now)}.` : `Updated ${fmtAgo(ui.okAt, ui.now)}.`;
  const used = o.month.parts.map((p, i) => [p, i]).filter(([p]) => p.count);
  if (!used.length) return `<p class="meta">${esc(when)}</p><p>Nothing recorded yet: Wit's hooks, judges, benchmarks and tool results add to this as they run.</p>`;
  const cell = (w, i) => `<td>${esc(`${fmtTok(o[w].parts[i].tokens, o[w].parts[i].est)} (${woMoney(o[w].parts[i], true)})`)}</td>`;
  const rows = used.map(([p, i]) => `<tr><th scope="row">${esc(p.label)}</th>${["hour", "day", "month"].map((w) => cell(w, i)).join("")}</tr>`).join("");
  const total = `<tr><th scope="row">Total</th>${["hour", "day", "month"].map((w) => `<td>${esc(`${woTok(o[w])} (${woMoney(o[w], true)})`)}</td>`).join("")}</tr>`;
  const injected = used.some(([p]) => p.part === "inject");
  const note = [
    o.estimated ? "≈ marks an estimate: about 4 characters a token. Only benchmark runs that report their usage are measured." : "",
    injected && o.injectPrice ? `Dollars for injected context are estimated at ${o.injectPrice.label} input price (the model you used most in the last 30 days), as a hook isn't told the model.` : "",
    injected && !o.injectPrice ? "Injected context has no price (a hook isn't told the model and there is no usage to pick one from), so it is unpriced, never $0." : "",
  ].filter(Boolean).join(" ");
  const est = note ? `<p class="meta">${esc(note)}</p>` : "";
  return `<p class="meta">${esc(when)} Rolling windows ending now. Read counts this project's sessions; the rest, every project on this machine.</p>
    <table class="wo-t"><thead><tr><th scope="col">Part</th>${WO_WINDOWS.map(([, , , head]) => `<th scope="col">${head}</th>`).join("")}</tr></thead><tbody>${rows}${total}</tbody></table>
    ${est}<p class="meta">Counting since ${esc(new Date(o.since).toISOString().slice(0, 10))}.</p>`;
}
/** The popover the chip opens (a non-modal dialog, like the ⓘ one), with a link to the glossary entry. */
export function overheadPopover(o, ui) {
  return `<div class="pop wo-pop" role="dialog" aria-modal="false" aria-labelledby="wo-t" id="wo-pop"><h3 id="wo-t">Wit's own tokens</h3><div id="wo-body">${overheadBody(o, ui)}</div><a href="#glossary?metric=budget.witTokens" data-act="close-pop">What is this?</a></div>`;
}

/**
 * Level 3: the driver chart for one metric and chips for its related metrics.
 * @param {string} view
 * @param {string} id
 * @param {any} data
 * @param {any[]} defs
 * @param {any} [ui]
 * @param {string | null} [pic]
 */
export function whyPanel(view, id, data, defs, ui = {}, pic = null) {
  const k = keyNumbersFor(view, pic).find((x) => x.id === id);
  const def = byId(defs, id);
  if (!def) return "";
  const chart = k ? k.driver(data) || `<p class="meta">${k.empty ?? "Not enough data to show what drives this yet."}</p>` : `<p class="meta">${esc(def.definition)} Its chart and table are under “Show details”.</p>`;
  const chips = def.related
    .map((r) => byId(defs, r))
    .filter(Boolean)
    .map((r) => `<a class="chip" href="${esc(toHash({ view: r.view, metric: r.id }))}" data-act="related">${esc(r.name)} <span class="meta">${esc(pageLabel(r.view, picOf(r.id)))}</span></a>`)
    .join("");
  return `<section class="why" id="why-panel" aria-labelledby="why-t"><div class="why-head"><h2 id="why-t">Why? ${esc(def.name)}</h2><div class="why-btns"><button type="button" class="btn ghost" data-act="compare-open" aria-haspopup="dialog">Compare…</button><button type="button" class="btn ghost" data-act="close-why">Close</button></div></div>
    <p class="meta">${esc(def.short)}</p><div class="why-chart">${chart}</div>
    ${whyAction(actionFor(data.wit_actions, id), ui)}
    ${chips ? `<div class="related"><span class="meta">Related</span>${chips}</div>` : ""}</section>`;
}
/** The "fix this" under a "Why?": the matching action's one line and its button. */
const whyAction = (a, ui) => (a ? `<div class="why-act"><span><b>Fix this:</b> ${esc(a.what)} <span class="meta">${esc(a.impact.text)}</span></span>${actionButton(a, ui)}</div>` : "");

/** A product lens on a view with nothing from that product in the range: no figures to show, not zeros. */
const lensEmpty = (view, data, product) =>
  !!product && (view === "cost" ? data.wit_tasks?.totals.tasks === 0 : view === "setup" ? data.wit_overview?.kpis.sessions === 0 : false);
/** Cost under the lens of a product whose tokens Wit can't read: "tokens not recorded", never $0. */
const lensUnrecorded = (view, data, product) => !!product && view === "cost" && !!data.wit_products?.products.some((p) => p.family === product && p.tokens == null);

/**
 * The parts of a view's levels 1–3, worked out once: Classic's renderSummary lays them out, and the
 * paradigms' shared view model (paradigms/model.js) reads them, so both show the same things.
 */
export function summaryParts(view, data, defs, s = {}) {
  const pic = view === "code" ? s.pic ?? PIC_DEFAULT : null;
  const loading = view !== "glossary" && pageTools(view, pic).every((t) => data[t] === undefined);
  if (loading) return { loading };
  const none = lensEmpty(view, data, s.product);
  const unrecorded = !none && lensUnrecorded(view, data, s.product);
  const nums = keyNumbers(view, data, defs, pic).map((n) => (none || unrecorded ? { ...n, value: null, display: unrecorded ? "tokens not recorded" : "–", status: "unknown", trend: null } : n));
  const ui = { canApply: !!s.canApply };
  const extra = view === "overview"
    ? doNextCard(data.wit_actions, ui) + topImprovements(data.wit_improvements?.backlog.ranked ?? data.wit_health?.improvements ?? [])
    : view === "coach"
      ? focusCard(data.wit_prompts) + progressLines(data.wit_actions)
      : view === "cost"
        ? progressLines(data.wit_actions) + budgetCard(data.wit_budget, { canChange: ui.canApply })
        : view === "discover"
          ? discoverExtra(data.wit_discover, { ...s.discover, canChange: ui.canApply })
          : view === "code"
            ? pic === "tests" ? cvViews(codeCtx(s)) : renderCodeView(data.wit_codebase, { ...codeCtx(s), dora: data.wit_dora, defs })
            : "";
  return {
    loading,
    nums,
    // The merge notice (UX-24) and a removed design's notice (UX-29) where a lens note goes, above the headline, when the page owes them.
    lens: `${s.notice ? mergeNotice(s.notice === true ? {} : s.notice) : ""}${s.removed ? removedNotice(s.removed) : ""}${lensNote(view, s.product)}`,
    headline: none ? `No sessions for ${productLabel(s.product)} in this range.` : unrecorded ? `Tokens not recorded for ${productLabel(s.product)} in this range: Wit can't read its tokens, so it shows no cost.` : headline(view, nums, data, pic),
    why: s.metric && (nums.some((n) => n.id === s.metric) || byId(defs, s.metric)?.view === view) ? whyPanel(view, s.metric, data, defs, ui, pic) : "",
    extra,
    detailsToggle: view === "practices" ? "" : `<button type="button" class="btn more" data-act="details" aria-expanded="${!!s.details}" aria-controls="det-${esc(view)}">${s.details ? "Hide details" : "Show details"}</button>`,
  };
}

/**
 * What the Code tab's renderers get from the page state: its focus, View and colour, its clock, and
 * links that keep the page's scope (s.scope, the URL state) while they change the focus, or switch the
 * View or colour (href(focus, { pic, colour })).
 */
export function codeCtx(s) {
  const scope = s.scope ?? {};
  const pic = s.pic ?? PIC_DEFAULT;
  const colour = s.colour ?? COLOUR_DEFAULT;
  const only = s.only ?? null;
  const sel = s.sel ?? null;
  const zoom = s.zoom ?? null;
  const d3 = s.d3 ?? null;
  const [from, to, at] = [s.from ?? null, s.to ?? null, s.at ?? null];
  // A link to the same level keeps the Map's selection and camera unless it names its own; another level opens at Fit with none.
  const same = (focus, to, k, v) => (to[k] !== undefined ? to[k] : (focus || "") === (s.focus || "") ? v : null);
  return {
    focus: s.focus ?? "",
    pic,
    colour,
    only,
    sel,
    zoom,
    d3,
    from,
    to,
    at,
    // What the stage shows of time (the shell's: the teaser, the range's answers, the drafts and the sheet), none off the page.
    time: s.time ?? null,
    // In History the stage's status region is the one live region (UX-26): the Code view's progress lines keep quiet.
    live: !codeInHistory("code", { from, to }),
    now: s.now ?? s.discover?.now,
    // 2.5D stays on through a link to another level unless the link names it (ARCH-24).
    href: (focus, to = {}) => toHash({ ...scope, view: "code", focus: focus || null, pic: to.pic ?? pic, colour: to.colour ?? colour, only: to.only === undefined ? only : to.only, sel: same(focus, to, "sel", sel), zoom: same(focus, to, "zoom", zoom), d3: to.d3 === undefined ? d3 : to.d3, metric: null, details: false, alt: null }),
    // Now drops the range and the playhead (ARCH-25); a range link names both ends (and a playhead inside them, or none).
    nowHref: toHash({ ...scope, view: "code", from: null, to: null, at: null }),
    rangeHref: /** @type {(a: string | null, b: string | null, head?: string | null) => string} */ ((a, b, head = null) => toHash({ ...scope, view: "code", from: a, to: b, at: head })),
    tablesHref: toHash({ ...scope, view: "code", focus: s.focus || null, pic, colour, only, d3, metric: null, details: true, alt: null }),
    flowHref: toHash({ ...scope, view: "flow", focus: null, pic: null, colour: null, only: null, metric: null, details: false, alt: null }),
  };
}

/**
 * Whether a page is the Code tab in History (from or to named). There the stage's polite status region is the one
 * live region (UX-26): the headline, the teaser and every progress line render without aria-live, status or busy.
 */
export const codeInHistory = (view, s) => view === "code" && !!(s?.from || s?.to);

/** Levels 1–3 of a view as Classic lays them out: headline, key numbers, the open "Why?", extras and the details toggle. */
export function renderSummary(view, data, defs, s = {}) {
  const p = summaryParts(view, data, defs, s);
  const live = !codeInHistory(view, s);
  if (p.loading) return skeleton(live);
  return `${p.lens}<p class="headline"${live ? ' aria-live="polite"' : ""}>${esc(p.headline)}</p>${s.coachLine ? `<p class="coach-line"><a href="#coach">${esc(s.coachLine)}</a></p>` : ""}
  <div class="nums">${p.nums.map((n) => numberTile(n, n.id === s.metric)).join("")}</div>
  ${p.why}
  ${p.extra}
  ${p.detailsToggle}`;
}

function topImprovements(list) {
  if (!list.length) return "";
  return `<section class="top-imps" aria-labelledby="ti-h"><h2 id="ti-h">Top improvements</h2><ol>${list
    .slice(0, 3)
    .map((i) => `<li><b>${esc(i.title)}</b> <span class="meta">score ${esc(Math.round(i.score))}${i.minutesPerWeek ? ` · saves ~${esc(i.minutesPerWeek)} min/wk` : ""}</span></li>`)
    .join("")}</ol><a href="#improvements">See the whole backlog</a></section>`;
}

/** Placeholder blocks while a view's first numbers load: busy, unless the page keeps quiet (Code in History, UX-26). */
export const skeleton = (busy = true) =>
  `<div class="skel"${busy ? ' aria-busy="true"' : ""} aria-label="Loading"><span class="sk sk-line"></span><div class="nums">${'<span class="sk sk-num"></span>'.repeat(4)}</div></div>`;

/** An empty state that says how to get the data. */
export const emptyState = (title, how) => `<div class="empty" role="status"><b>${esc(title)}</b><p>${how}</p></div>`;

// ---------- Improvements (details) ----------
export function renderImprovements(d) {
  if (!d) return skeleton();
  const ranked = d.backlog.ranked;
  const rows = ranked
    .map((i, n) => `<tr><td class="num">${n + 1}</td><td><b>${esc(i.title)}</b><br><span class="meta">${esc(i.evidence)}</span><br><span class="meta">${esc(i.how)}</span></td><td>${esc(i.area)}</td><td class="num">${esc(Math.round(i.score))}</td><td class="num">${esc(fmtNum(i.minutesPerWeek))}</td><td class="num">${esc(fmtNum(i.effortHours))} h</td><td class="num">${esc(fmtPct(i.risk))}</td></tr>`)
    .join("");
  const held = d.backlog.held.map((h) => `<li><b>${esc(h.title)}</b> <span class="meta">${esc(h.problems.join("; "))}</span></li>`).join("");
  const exps = d.experiments
    .map((e) => `<tr><td>${esc(e.name)}</td><td>${pill(e.verdict.kind === "adopt" ? "good" : e.verdict.kind === "reject" ? "bad" : "unknown", e.verdict.kind)}</td><td>${esc(e.verdict.reasons.join("; "))}</td></tr>`)
    .join("");
  const g = d.guardrails;
  return `<section><h2>Ranked backlog</h2><p class="note">Score = minutes saved a week × confidence ÷ (effort × (1 + change risk)).</p>
    ${rows ? `<div class="ltbl"><table><caption class="sr">Improvements ranked by score</caption><thead><tr><th scope="col" class="num">#</th><th scope="col">Improvement</th><th scope="col">Area</th><th scope="col" class="num">Score</th><th scope="col" class="num">Min/wk</th><th scope="col" class="num">Effort</th><th scope="col" class="num">Risk</th></tr></thead><tbody>${rows}</tbody></table></div>` : emptyState("Nothing to improve right now", "Suggestions appear as Wit sees slow hooks, unused skills, costly agents or CI bottlenecks.")}
    ${held ? `<h3>Held back (too big for one small change)</h3><ul class="plain">${held}</ul>` : ""}</section>
  <section><h2>Guardrails</h2><p>${pill(g.ok ? "good" : "bad", g.ok ? "All holding" : "A guardrail broke")}</p>${listOf(g.results.map((r) => `${pill(r.ok ? "good" : "bad", r.ok ? "holds" : "broken")} <code>${esc(r.rule)}</code> <span class="meta">${esc(r.detail)}</span>`), "No guardrail checked yet.")}</section>
  <section><h2>Experiments</h2>${exps ? `<div class="ltbl"><table><thead><tr><th scope="col">Experiment</th><th scope="col">Verdict</th><th scope="col">What changed</th></tr></thead><tbody>${exps}</tbody></table></div>` : emptyState("No experiments yet", 'Add one under <code>"experiments"</code> in <code>.claude/wit.json</code> (a name and the commit or date of the change) to compare before and after.')}</section>`;
}

// ---------- Glossary ----------
/** Definitions matching a filter (name, id, short or definition), all when it is empty. */
export function filterDefs(defs, q) {
  const s = String(q ?? "").trim().toLowerCase();
  return s ? defs.filter((d) => `${d.id} ${d.name} ${d.short} ${d.definition}`.toLowerCase().includes(s)) : defs;
}

export function renderGlossary(defs, q = "", focus = null) {
  if (!defs) return skeleton();
  const list = filterDefs(defs, q);
  if (!list.length) return emptyState("No metric matches", "Try a shorter word, such as “cache” or “lead”.");
  return VIEWS.filter((v) => list.some((d) => d.view === v.key))
    .map((v) => `<section aria-labelledby="g-${v.key}"><h2 id="g-${v.key}">${esc(v.label)}</h2><dl class="gloss">${list
      .filter((d) => d.view === v.key)
      .map((d) => `<div class="g-item${d.id === focus ? " hl" : ""}" id="g-${esc(d.id.replace(/\./g, "-"))}"><dt>${esc(d.name)} <code class="meta">${esc(d.id)}</code></dt><dd><p>${esc(d.definition)}</p><p class="meta">Formula: <code>${esc(d.formula)}</code> · Source: ${esc(d.source)} · Better: ${esc(d.direction)}</p>${d.related.length ? `<p class="related">${d.related.map((r) => `<a class="chip" href="#glossary?metric=${esc(r)}">${esc(byId(defs, r)?.name ?? r)}</a>`).join("")}</p>` : ""}<a href="${esc(toHash({ view: d.view, metric: d.id }))}">Show in ${esc(pageLabel(d.view, picOf(d.id)))}</a></dd></div>`)
      .join("")}</dl></section>`)
    .join("");
}

// ---------- ⌘K palette ----------
/** Questions people ask, and where each one leads. */
export const INTENTS = [
  { label: "Why is CI slow?", terms: "why ci slow slower pipeline build bottleneck critical path github actions", target: { view: "flow", metric: "ci.criticalPath" } },
  { label: "What costs the most?", terms: "what costs most expensive cost spend money price dollars bill", target: { view: "cost", metric: "cost.estimated" } },
  { label: "Flaky tests", terms: "flaky flake unstable intermittent tests", target: { view: "code", pic: "tests", metric: "tests.flaky" } },
  { label: "What waits on me?", terms: "what waits waiting on me blocked needs me approve question", target: { view: "overview", metric: "status.waiting" } },
  { label: "How fast do we ship?", terms: "how fast ship deploy release speed lead time dora", target: { view: "flow", metric: "dora.leadTime" } },
  { label: "Is coverage dropping?", terms: "coverage dropping lines tested untested", target: { view: "code", pic: "tests", metric: "coverage.lines" } },
  { label: "Import cycles", terms: "cycles cycle circular imports import loop tangled dependency dependencies", target: { view: "code", pic: "map", metric: "arch.cycles" } },
  { label: "Dependencies: modules and their imports", terms: "code map architecture modules dependencies imports structure layers graph who imports", target: { view: "code", pic: "deps" } },
  { label: "Code hotspots", terms: "hotspots hotspot churn risky files change often complex code where to look", target: { view: "code", pic: "map", metric: "code.hotspots" } },
  { label: "Complexity: most complex functions", terms: "complexity cyclomatic cognitive complex functions nesting mccabe", target: { view: "code", pic: "map", metric: "code.complexity" } },
  { label: "Test pyramid and its layers", terms: "test pyramid layers unit integration end-to-end e2e shape inverted", target: { view: "code", pic: "tests", details: true, section: "code-analysis" } },
  { label: "Patch coverage", terms: "patch coverage changed lines diff covered where it matters", target: { view: "code", pic: "tests", details: true, section: "code-analysis" } },
  { label: "Which hooks are slow?", terms: "which hooks slow hook latency p95 wait", target: { view: "setup", metric: "hooks.p95" } },
  { label: "Cost per deploy", terms: "cost per deploy claude spend deploy", target: { view: "flow", metric: "dora.deployFrequency" } },
  { label: "What should I improve next?", terms: "what should improve next backlog fix todo recommendations", target: { view: "improvements" } },
  { label: "How's my prompting?", terms: "how is my prompting prompts prompt score coach writing", target: { view: "coach", metric: "coach.promptScore" } },
  { label: "Am I using the right model?", terms: "model fit right model opus sonnet haiku overpowered underpowered routing which model", target: { view: "coach", metric: "model.fit" } },
  { label: "Avoidable spend on models", terms: "avoidable spend right-sized model cost overpowered cheaper model", target: { view: "cost", metric: "model.avoidable" } },
  { label: "Prompt coach", terms: "prompt coach tips rewrite better prompts skills mastery", target: { view: "coach" } },
  { label: "Start fresh (delete prompt history)", terms: "start fresh reset delete forget clear prompt history scores", target: { view: "coach", details: true } },
  { label: "Is caching working?", terms: "cache caching hit rate prompt cache context", target: { view: "cost", metric: "tokens.cacheHitRate" } },
  { label: "Compare Claude Code vs Codex", terms: "compare claude codex versus vs product products against which better", target: { compare: "products:claude-code,codex" } },
  { label: "Compare with and without a tool", terms: "compare tool with without skill agent mcp server does it help using", target: { compare: "tool:" } },
  { label: "Before/after a change", terms: "before after compare change enabling enabled installed since trial", target: { compare: "at" } },
  { label: "What should I try, keep or drop?", terms: "discover recommendations recommend try remove drop switch keep tools market registry", target: { view: "discover" } },
  { label: "Scan the registries", terms: "scan registries registry market mcp npm github search new tools", target: { view: "discover" } },
  { label: "Benchmarks", terms: "bench benchmark benchmarks arms tasks run suite", target: { view: "discover", details: true } },
  { label: "Is a trial working?", terms: "trial trials trying keep revert verdict", target: { view: "discover", metric: "trials.open" } },
  { label: "Wit's own spend and budget", terms: "budget wit own spend self cost limit judge", target: { view: "cost", metric: "budget.spent" } },
  { label: "Targets: how close am I?", terms: "targets target goals goal met missed score", target: { view: "overview", metric: "targets.met" } },
  { label: "What changed, and when?", terms: "what changed timeline installed added removed updated toolset history", target: { view: "setup", details: true } },
  { label: "Which AI products are used here?", terms: "products product claude codex gemini aider copilot cursor windsurf vendors", target: { view: "setup", details: true } },
  { label: "Switch project", terms: "switch project open folder another repository repo picker", target: { switcher: true } },
];
/** In-page sections an intent can open at (their anchor id), by name. */
const SECTION_LABEL = { "code-analysis": "Code analysis" };
const SYNONYMS = { coach: "prompting prompts", ci: "pipeline build actions", cost: "money spend dollars price", tokens: "usage", tests: "test suite", coverage: "covered", dora: "delivery shipping", hooks: "hook", agents: "subagent", resources: "cpu memory disk machine", context: "window", savings: "saved" };

/** Everything ⌘K can find: views, metrics, items (hooks, skills, agents, sessions) and intents. */
export function searchIndex(defs = [], items = [], extra = []) {
  const hintOf = (t) => (t.compare ? "Opens the Compare drawer" : t.switcher ? "Opens the project switcher" : `${pageLabel(t.view, t.pic ?? picOf(t.metric))}${t.focus ? ` › ${t.focus}` : ""}${t.metric ? ` › ${byId(defs, t.metric)?.name ?? t.metric}` : ""}${t.section ? ` › ${SECTION_LABEL[t.section] ?? t.section}` : ""}`);
  const metricTarget = (d) => (d.view === "code" ? { view: d.view, pic: picOf(d.id) ?? PIC_DEFAULT, metric: d.id } : { view: d.view, metric: d.id });
  return [
    ...[...INTENTS, ...extra].map((i) => ({ kind: "intent", label: i.label, hint: hintOf(i.target), terms: i.terms, target: i.target })),
    ...VIEWS.map((v) => ({ kind: "view", label: v.label, hint: v.question, terms: `${v.key} ${v.question}`, target: { view: v.key } })),
    // Each Code View, under its own name and the old tabs' (the palette's aliases: "quality" and "tests" open Tests).
    ...PICS.map((p) => ({ kind: "view", label: pageLabel("code", p.key), hint: p.hint, terms: `code ${p.key} ${p.label} ${p.aliases}`, target: { view: "code", pic: p.key } })),
    ...defs.map((d) => ({ kind: "metric", label: d.name, hint: `${pageLabel(d.view, picOf(d.id))} · ${d.short}`, terms: `${d.id} ${d.short} ${d.group} ${SYNONYMS[d.id.split(".")[0]] ?? ""}`, target: metricTarget(d) })),
    ...items.map((i) => ({ kind: "item", label: i.name, hint: i.kind, terms: i.kind, target: { item: i } })),
  ];
}

const words = (s) => String(s).toLowerCase().split(/[^a-z0-9.]+/).filter(Boolean);
const subseq = (q, s) => { let i = 0; for (const c of s) if (c === q[i]) i++; return i === q.length; };
const KIND_RANK = { intent: 0, view: 1, metric: 2, item: 3 };
/**
 * Ranks index entries for a query: a word in the label beats one in the terms; prefixes beat
 * letters in order (fuzzy). Every query word must match something, except filler words.
 */
export function search(index, query, limit = 12) {
  const STOP = new Set(["the", "a", "is", "are", "do", "does", "my", "me", "of", "to", "in", "how", "what", "why", "which"]);
  const all = words(query);
  const qs = all.filter((w) => !STOP.has(w));
  const use = qs.length ? qs : all;
  if (!use.length) return index.filter((e) => e.kind === "view" || e.kind === "intent").slice(0, limit);
  const scored = [];
  for (const e of index) {
    const lw = words(e.label), tw = words(e.terms);
    let score = 0, ok = true;
    for (const q of use) {
      const best = Math.max(
        ...lw.map((w) => (w === q ? 6 : w.startsWith(q) ? 4 : q.length > 2 && subseq(q, w) ? 1.5 : 0)),
        ...tw.map((w) => (w === q ? 3 : w.startsWith(q) ? 2 : 0)),
        0,
      );
      if (!best) { ok = false; break; }
      score += best;
    }
    if (ok) scored.push({ e, score: score + (e.kind === "intent" && all.length > 1 ? 1 : 0) });
  }
  return scored.sort((a, b) => b.score - a.score || KIND_RANK[a.e.kind] - KIND_RANK[b.e.kind]).slice(0, limit).map((x) => x.e);
}

/**
 * ⌘K's code questions with a path in them (ARCH-10): the pattern, its label and the target it opens;
 * the import questions open Dependencies, hotspots and cycles the Map at their Why? (UI-34).
 */
const CODE_ASKS = [
  [/^(?:who|what)\s+(?:imports|uses|depends on)\s+(.+)$/i, (x) => `Who imports ${x}?`, (focus) => ({ view: "code", pic: "deps", focus })],
  [/^(?:(?:dependencies|deps|imports)\s+of|what does)\s+(.+?)(?:\s+(?:import|use|depend on))?$/i, (x) => `Dependencies of ${x}`, (focus) => ({ view: "code", pic: "deps", focus })],
  [/^hotspots?\s+in\s+(.+)$/i, (x) => `Hotspots in ${x}`, (focus) => ({ view: "code", pic: "map", focus, metric: "code.hotspots" })],
  [/^(?:import\s+)?cycles?\s+in\s+(.+)$/i, (x) => `Import cycles in ${x}`, (focus) => ({ view: "code", pic: "map", focus, metric: "arch.cycles" })],
];
/**
 * The code questions a typed text asks: "who imports X", "dependencies of X", "hotspots in X" and
 * "cycles in X" open X's level in the Code view (X a path, quotes and a trailing ? dropped); none otherwise.
 */
export function codeIntents(text) {
  const range = rangeIntents(text);
  if (range.length) return range;
  const q = String(text).trim().replace(/\?+$/, "").trim();
  for (const [re, label, target] of CODE_ASKS) {
    const m = q.match(re);
    const focus = m ? cvFocusOf(m[1].replace(/^[`'"]+|[`'"]+$/g, "")) : null;
    if (focus) {
      const t = target(focus);
      return [{ kind: "intent", label: label(focus), hint: `${pageLabel("code", t.pic)} › ${focus}`, terms: "", target: t }];
    }
  }
  return [];
}

/** The results with "Ask: <text>" first, when the design answers questions (its `ask`) and something is typed. */
export function withAsk(results, text, canAsk) {
  const q = String(text ?? "").trim();
  return canAsk && q ? [{ kind: "ask", label: `Ask: ${q}`, hint: "Answered from your data", terms: "", target: { ask: q } }, ...results] : results;
}

/** The palette's result list (a listbox; the active row is aria-selected). */
export function renderResults(results, active = 0) {
  if (!results.length) return `<p class="meta pal-none" role="status">No match. Try a view name, a metric, or a question like “why is CI slow”.</p>`;
  return `<ul role="listbox" id="pal-list" aria-label="Results">${results
    .map((r, i) => `<li role="option" id="pal-${i}" data-i="${i}" aria-selected="${i === active}"><span class="k k-${r.kind}">${esc(r.kind)}</span><b>${esc(r.label)}</b><span class="meta">${esc(r.hint)}</span></li>`)
    .join("")}</ul>`;
}

/** The scope bar's state as words, for the eyebrow and screen readers. */
export const scopeText = (s) => [RANGE_LABEL[s.range] ?? RANGE_LABEL["7d"], s.product ? productLabel(s.product) : null, s.branch ? `branch ${s.branch}` : "all branches", s.session ? `session ${String(s.session).slice(0, 8)}` : null].filter(Boolean).join(" · ");


// ---------- project control and theme ----------
/**
 * The scope bar's one project control: it names the project in the link or saved earlier, else the
 * project the server itself reads (never whichever is listed first), and opens the switcher.
 */
/** A project's folder name, "" when none is known. */
export const projectName = (root) => String(root ?? "").replace(/\/+$/, "").split("/").pop();
export function projectButton(chosen, serverRoot) {
  const root = chosen || serverRoot || "";
  const name = projectName(root);
  return name ? { text: `Project: ${name} ▾`, title: root, aria: `Project: ${name}. Switch project` } : { text: "Project ▾", title: "", aria: "Switch project" };
}

export const THEMES = ["system", "light", "dark"];
const THEME_LABEL = { system: "System", light: "Light", dark: "Dark" };
/** A saved theme, or "system" when nothing (or something unknown) was saved. */
export const themeOf = (saved) => (THEMES.includes(saved) ? saved : "system");
/** The theme the toggle moves to next: system → light → dark → system. */
export const nextTheme = (t) => THEMES[(THEMES.indexOf(themeOf(t)) + 1) % THEMES.length];
/** The value for <html data-theme>: none for "system", so prefers-color-scheme decides. */
export const themeAttr = (t) => (themeOf(t) === "system" ? null : themeOf(t));
/** The toggle button's text and accessible name. */
export const themeLabel = (t) => ({ text: `Theme: ${THEME_LABEL[themeOf(t)]}`, aria: `Colour theme: ${THEME_LABEL[themeOf(t)]}. Activate to switch to ${THEME_LABEL[nextTheme(t)]}.` });

// ---------- Actions: findings you can act on ----------
const STATUS_PILL = { suggested: ["unknown", "Suggested"], applied: ["warn", "Applied"], measuring: ["warn", "Measuring"], worked: ["good", "Worked"], didnt: ["bad", "Didn't help"], measured: ["unknown", "Measured"], dismissed: ["unknown", "Dismissed"] };
/** An action's status as a chip, in words (colour is never the only cue). */
export const statusChip = (s) => pill(...(STATUS_PILL[s] ?? STATUS_PILL.suggested));
const DO_LABEL = { apply: "Apply…", copy: "Copy", practise: "Practise in the Coach" };

/**
 * An action's button: Apply opens the diff dialog (on Wit's own page; elsewhere it names the CLI
 * command), Copy copies the snippet, Practise opens the Coach. Undo for an applied one.
 */
export function actionButton(a, ui = {}) {
  if (!a) return "";
  if (a.status === "applied" || a.status === "measuring" || a.status === "worked" || a.status === "didnt" || a.status === "measured")
    return a.do === "apply" ? (ui.canApply ? `<button type="button" class="btn ghost" data-act="action-undo" data-id="${esc(a.id)}">Undo</button>` : `<code>wit undo ${esc(a.id)}</code>`) : "";
  if (a.do === "apply")
    return ui.canApply ? `<button type="button" class="btn" data-act="action-apply" data-id="${esc(a.id)}">${DO_LABEL.apply}</button>` : `<span class="meta">Run <code>wit apply ${esc(a.id)}</code> in the project</span>`;
  if (a.do === "copy") return `<button type="button" class="btn" data-act="action-copy" data-id="${esc(a.id)}">${DO_LABEL.copy}</button>`;
  return `<a class="btn" href="#coach">${DO_LABEL.practise}</a>`;
}

/** One action: what to do, what it's worth, the principle (with its glossary entry), why, and the button. */
export function actionCard(a, ui = {}) {
  const snippet = a.snippet && a.do !== "apply" ? `<pre class="snip">${esc(a.snippet)}</pre>` : "";
  return `<li class="act" data-id="${esc(a.id)}"><div class="act-top"><b>${esc(a.what)}</b> ${statusChip(a.status)} <span class="meta">${esc(a.impact.text)} · ${esc(Math.round(a.confidence * 100))}% sure</span></div>
    <p class="meta">${esc(a.principle)} <a href="#glossary?metric=${esc(a.glossary)}">What's this?</a></p>
    <p>${esc(a.why)}</p>${a.result ? `<p class="meta">${esc(a.result.text)}</p>` : ""}${snippet}
    <div class="act-btns">${actionButton(a, ui)}${a.status === "suggested" && ui.canApply ? `<button type="button" class="btn ghost" data-act="action-dismiss" data-id="${esc(a.id)}">Dismiss…</button>` : ""}</div></li>`;
}

/** The Overview's "Do this next": the top 1–3 open actions, ranked by impact × confidence ÷ effort. */
export function doNextCard(d, ui = {}) {
  const byId = new Map((d?.actions ?? []).map((a) => [a.id, a]));
  const next = (d?.next ?? []).map((id) => byId.get(id)).filter(Boolean);
  if (!next.length) return "";
  return `<section class="do-next" aria-labelledby="dn-h"><h2 id="dn-h">Do this next</h2><ol class="acts">${next.map((a) => actionCard(a, ui)).join("")}</ol><a href="#improvements?details=1">Every action and how past ones worked</a></section>`;
}

/** The action that fixes a key number, if any: the open one with the highest score (statuses after). */
export const actionFor = (d, metric) => (d?.actions ?? []).find((a) => a.metrics.includes(metric) && a.status !== "dismissed") ?? null;

/** "Since you…" lines for applied actions with a measured result. */
export function progressLines(d) {
  const done = (d?.actions ?? []).filter((a) => a.result);
  return done.length ? `<ul class="plain progress">${done.map((a) => `<li>${statusChip(a.status)} <b>${esc(a.what)}</b> <span class="meta">${esc(a.result.text)}</span></li>`).join("")}</ul>` : "";
}

/** Every action with its status, for the Improvements view. */
export function renderActions(d, ui = {}) {
  const list = d?.actions ?? [];
  if (!list.length) return emptyState("No actions yet", "Actions appear as Wit sees something worth changing: a model too strong for its work, prompts missing context or a success check.");
  return `<section><h2>Actions</h2><p class="note">Ranked by impact × confidence ÷ effort. Applied ones are measured over the next ${10} relevant prompts.</p><ol class="acts">${list.map((a) => actionCard(a, ui)).join("")}</ol></section>`;
}

/** The Apply dialog's body: the file, the exact diff (added and removed lines marked in words too), and the principle. */
export function applyDialog(a) {
  if (!a?.change) return "";
  const lines = a.change.diff.split("\n").map((l) => {
    const t = l[0];
    const cls = t === "+" ? "add" : t === "-" ? "del" : "ctx";
    const sr = t === "+" ? "Added: " : t === "-" ? "Removed: " : "";
    return `<span class="dl ${cls}">${sr ? `<span class="sr">${sr}</span>` : ""}${esc(l)}</span>`;
  });
  return `<h2 id="apply-h">${esc(a.what)}</h2><p id="apply-d" class="meta">${esc(a.change.before == null ? "Creates" : "Changes")} <code>${esc(a.change.file)}</code> (${esc(a.change.scope)}). Wit backs it up first; Undo restores it exactly.</p>
    <pre class="diff" tabindex="0" aria-label="The change">${lines.join("\n")}</pre><p class="meta">${esc(a.principle)}</p>`;
}
