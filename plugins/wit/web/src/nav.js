// The dashboard's information architecture and disclosure model: four views, the Coach, Improvements
// and the Glossary, each read in four levels (headline, key numbers, "Why?", details). Pure functions
// only (data and the metric registry in, HTML or plain values out), so all of it is unit-tested.
import { hbars, histogram, ring, stackedBars } from "./charts.js";
import { bandOf, countOf, esc, fmtAgo, fmtClock, fmtCount, fmtMoney, fmtMoneyApprox, fmtMs, fmtNum, fmtPct, fmtTok, fmtUnit, nounOf, pill, fmtBytes } from "./format.js";
import { budgetCard, discoverExtra, lensNote, productLabel, targetsDriver, targetsLead, targetsShow, valueText } from "./lens.js";
import { cvFocusOf, cvKey, cvMutedCount, cvNoScan, cvViews, renderCodeView } from "./code/view.js";
import { catalogueHeadline, catalogueTop, guardAt, guardHeadline, improvementsExtra, nextHeadline, nextRows, trialsHeadline, impDecided, improvementsTop, trialDay, trialSessions, improvementsHeadline } from "./improvements.js";
import { approxUsd, gainDriver, gainSub, practicesExtra, practicesHeadline, practicesTop, gainName, practicesHeadlineHtml } from "./practices.js";
import { mergeNotice } from "./code/notices.js";
import { deliveryAlert, deliveryHeadline, deploySub, deploySubWarn, renderDelivery } from "./code/delivery.js";
import { removedNotice } from "./paradigms/removed.js";
import { briefAskBlock, briefBody, briefClearList, briefCounted, briefCriticalSub, briefFlaggedCount, briefFlaggedSub, briefHeadline, briefHealthHref, briefHealthSub, briefSince, briefSinceLine, briefValueSub } from "./briefing.js";
import { cvName } from "./code/treemap.js";
import { COLOUR_DEFAULT, COLOURS, MAP_ONLY, PIC_DEFAULT, PICS, picFor, picsOf, MAP_FAMILIES } from "./code/pics.js";
import { METRIC_PICS } from "./code/metric-pics.js";
import { hxCameraOf, hxZoomParam } from "./history/gestures.js";
import { hxRefOf, rangeIntents } from "./history/range.js";

/**
 * The views, in nav order, each with the question it answers and the tools it reads, in the order the page asks for
 * them: Overview's quick answers (Right now's status, the health score) go before wit_briefing, whose computation
 * would otherwise hold its first content (PERF-6).
 */
export const VIEWS = [
  { key: "overview", label: "Overview", question: "How are things going, and what needs me?", tools: ["wit_status", "wit_health", "wit_briefing", "wit_overview", "wit_improvements", "wit_prompts", "wit_actions"] },
  { key: "code", label: "Code", question: "How is the code put together, is it tested, and where is it tangled?", tools: ["wit_codebase", "wit_tests", "wit_quality", "wit_improvements", "wit_dora", "wit_ci"] },
  { key: "cost", label: "Cost", question: "Where do tokens and money go, and what did Wit save?", tools: ["wit_tasks", "wit_quality", "wit_tokens", "wit_improvements", "wit_actions", "wit_budget", "wit_products"] },
  { key: "practices", label: "Practices", question: "Are my practices and tools helping?", tools: ["wit_practices", "wit_router", "wit_overview", "wit_tokens", "wit_model_fit", "wit_products", "wit_what_changed", "wit_resources", "wit_discover"] },
  { key: "coach", label: "Coach", question: "How well am I prompting, and what's my next step up?", tools: ["wit_prompts", "wit_actions"] },
  { key: "improvements", label: "Improvements", question: "What should I change next, and what is it worth?", tools: ["wit_briefing", "wit_improvements", "wit_actions", "wit_discover", "wit_tests"] },
  { key: "glossary", label: "Glossary", question: "What does each number mean?", tools: ["wit_definitions"] },
];
const VIEW_KEYS = VIEWS.map((v) => v.key);
/** A page's key: a view, or `code:<pic>` for one of the Code tab's Views. */
export const pageKey = (view, pic) => (picsOf(view) ? `${view}:${picFor(view, pic)}` : view);
/** The tools a page reads: a Code View's own, else its view's. */
export const pageTools = (view, pic) => (picsOf(view) ? picsOf(view).find((p) => p.key === picFor(view, pic)).tools : (VIEWS.find((v) => v.key === view)?.tools ?? []));
/** Every page a roll-up walks: each view, the Code tab once per View. */
export const VIEW_PAGES = VIEWS.flatMap((v) =>
  picsOf(v.key)
    ? picsOf(v.key).map((p) => ({ key: `${v.key}:${p.key}`, view: v.key, pic: p.key, label: `${v.label} › ${p.label}`, tools: p.tools }))
    : [{ key: v.key, view: v.key, pic: null, label: v.label, tools: v.tools }],
);
/** A page's name: the view's label, a Code View's as "Code › Tests". */
export const pageLabel = (view, pic) => (picsOf(view) ? VIEW_PAGES.find((p) => p.key === pageKey(view, pic)).label : (VIEWS.find((v) => v.key === view)?.label ?? view));
/** A page's h1 (UI-34): the view, and on a view with Views the View after it, muted: "Code › Delivery". */
export const pageHeading = (view, pic) => {
  const label = VIEWS.find((v) => v.key === view)?.label ?? view;
  const p = picsOf(view)?.find((x) => x.key === picFor(view, pic));
  return p ? `${esc(label)} <span class="tt-view">› ${esc(p.label)}</span>` : esc(label);
};
/** A page's window title (before the project and Wit): the View first, "Delivery · Code". */
export const pageTitle = (view, pic) => {
  const label = VIEWS.find((v) => v.key === view)?.label ?? view;
  const p = picsOf(view)?.find((x) => x.key === picFor(view, pic));
  return p ? `${p.label} · ${label}` : label;
};
/** Which side of a sideways scroller has more to see (its edge fade, UI-34): "left", "right", "both" or "none". */
export function edgeMore(left, width, client) {
  const l = left > 1;
  const r = left + client < width - 1;
  return l && r ? "both" : l ? "left" : r ? "right" : "none";
}
/**
 * Old tab names (bookmarks from before the five views, the Quality tab before 2.12, Setup before 2.16)
 * and where each landed; `notice` says the merge notice is owed (2.16's Setup links get their own variant).
 */
export const LEGACY_TABS = {
  status: { view: "overview" }, health: { view: "overview" }, tokens: { view: "cost" }, ai: { view: "cost" },
  // 2.16: Setup is Practices › Tools (its Timeline and Running now with it), Resources is Practices › Machine.
  setup: { view: "practices", pic: "tools", notice: true }, process: { view: "practices", pic: "tools", notice: true }, live: { view: "practices", pic: "tools", notice: true }, resources: { view: "practices", pic: "machine", notice: true },
  quality: { view: "code", pic: "tests", notice: true }, tests: { view: "code", pic: "tests", notice: true },
  // 2.16: Flow (and the Delivery tab before it) is Code › Delivery, with a notice of its own (FLOW-14).
  flow: { view: "code", pic: "delivery", notice: "flow" }, delivery: { view: "code", pic: "delivery", notice: "flow" },
  // 2.16: Discover is Improvements › Next, with a notice of its own.
  discover: { view: "improvements", pic: "next", notice: true },
};
/** Whether a link names an old tab (#discover, #quality…): the page rewrites it as the page it opened. */
export const legacyLink = (hash) => Object.hasOwn(LEGACY_TABS, String(hash ?? "").replace(/^#/, "").split(/[?/]/)[0]);
/** The old `lens=` values, read once into the View and colour they meant (the link is then rewritten). */
const LENS_MOVES = { map: { pic: "deps" }, treemap: { pic: "map", colour: "complexity" }, "treemap:churn": { pic: "map", colour: "churn" }, "treemap:coverage": { pic: "map", colour: "coverage" }, "treemap:size": { pic: "map", colour: "size" }, matrix: { pic: "matrix" } };
/** The metrics that live on Code › Tests (the registry's `pic: "tests"`, generated into METRIC_PICS), all of them Quality's once. */
const TESTS_METRICS = Object.keys(METRIC_PICS.code).filter((id) => METRIC_PICS.code[id] === "tests");
/**
 * Where each metric Quality held lives now, by view (src/core/definitions.ts is the registry; a test
 * keeps the two equal), so an old link that names one lands on its home before the registry loads.
 */
export const METRIC_HOMES = Object.fromEntries([
  ...[...TESTS_METRICS, "code.hotspots", "code.complexity", "quality.hotspots"].map((id) => [id, "code"]),
  ...["ai.commitShare", "ai.rework", "reviewers.catchRate", "process.corrections", "process.interrupts", "process.denials", "process.toolErrorRate"].map((id) => [id, "cost"]),
]);
/** History's tools: read lazily (the teaser, the History page and its strip), never by a view's own fetch, so not in any view's tools. */
export const LAZY_TOOLS = ["wit_evolution", "wit_evolution_page", "wit_evolution_frames"];
/** The Improvements View a metric of Improvements is shown on: Trials for trials, comparisons and what experiments saved, Catalogue for Discover's own, else Next. */
const impPicOf = (id) => (/^(trials|compare|savings)\./.test(id) ? "trials" : /^discover\./.test(id) ? "catalogue" : "next");
/**
 * The View of `view` (Code by default) a metric lives on: Code's and Practices' as the registry's `pic` says
 * (METRIC_PICS, generated by the build), else none (the Map, By practice, or not that view's metric);
 * Improvements' by its id. A link that names a metric opens this View (toHash, parseHash).
 */
export const picOf = (id, view = "code") => (view === "improvements" ? (id ? impPicOf(id) : null) : Object.hasOwn(METRIC_PICS[view] ?? {}, id ?? "") ? METRIC_PICS[view][id] : null);
/** A metric's page: its view and, on a view with Views, the one it is shown on (Practices': the registry's `pic`, else By practice). */
export const homeOf = (d) => (d.view === "code" ? { view: "code", pic: picOf(d.id) ?? PIC_DEFAULT.code } : d.view === "improvements" ? { view: "improvements", pic: impPicOf(d.id) } : d.view === "practices" ? { view: "practices", pic: d.pic ?? PIC_DEFAULT.practices } : { view: d.view });
export const RANGES = ["1h", "today", "7d", "30d", "90d", "all"];
export const RANGE_LABEL = { "1h": "Last hour", today: "Today", "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", all: "Everything recorded" };
/** A range in days, for the tools that take `days` (Discover, Compare, products, budget). */
export const RANGE_DAYS = { "1h": 1, today: 1, "7d": 7, "30d": 30, "90d": 90, all: 365 };
export const DEFAULTS = { view: "overview", range: "7d", branch: null, session: null, project: null, product: null, compare: null, metric: null, details: false, paradigm: "classic", alt: null, focus: null, pic: null, colour: null, only: null, sel: null, zoom: null, d3: null, layers: null, from: null, to: null, at: null, legacyFrom: null, item: null };
/** A product id from a link: lowercase letters and dashes only. */
const productOf = (v) => (/^[a-z][a-z-]{1,30}$/.test(v ?? "") ? v : null);
/** A paradigm id from a link, by shape only: the registry (paradigms/index.js paradigmOf) says which ones exist. */
const paradigmIdOf = (v) => (/^[a-z][a-z0-9-]{0,30}$/.test(v ?? "") ? v : DEFAULTS.paradigm);
/** A paradigm's own place from a link (Matrix: its depth and focus), by shape only: short, plain characters. */
/** A briefing item's id from a link (#overview?item=...), by shape only: at most 200 characters, no control characters. */
const itemOf = (v) => (v && v.length <= 200 && !/[\u0000-\u001f\u007f]/.test(v) ? v : null);
const altOf = (v) => (/^[a-z0-9][\w.:,-]{0,59}$/i.test(v ?? "") ? v : null);

// ---------- URL state ----------
/** The range and playhead a Code link names (ARCH-25): refs the server's grammar takes; at dropped with neither end. */
function hxTimeOf(q) {
  const [from, to] = [hxRefOf(q.get("from")), hxRefOf(q.get("to"))];
  return { from, to, at: from || to ? hxRefOf(q.get("at")) : null };
}
/** What a table holds under a key from a link, else null: never a built-in object member (constructor, __proto__). */
const own = (table, key) => (Object.hasOwn(table, key ?? "") ? table[key] : null);
/** Page state from a URL hash: `#code?pic=delivery&range=30d&metric=ci.criticalPath&details=1`. */
export function parseHash(hash) {
  const raw = String(hash ?? "").replace(/^#/, "");
  const [path, query = ""] = raw.split("?");
  const head = path.split("/")[0];
  const q = new URLSearchParams(query);
  const range = q.get("range");
  const metric = q.get("metric") || null;
  const legacy = VIEW_KEYS.includes(head) ? null : own(LEGACY_TABS, head);
  // A legacy link that names a metric Quality held opens that metric's home (UI-34).
  const metricHome = legacy?.notice ? own(METRIC_HOMES, metric) : null;
  const home = metricHome ? { view: metricHome, pic: picOf(metric) } : legacy;
  const view = legacy ? home.view : VIEW_KEYS.includes(head) ? head : DEFAULTS.view;
  // The Code tab's View: the link's pic, else an old lens= read once by the migration table, else the old tab's, else where its metric lives.
  const lens = view === "code" ? own(LENS_MOVES, q.get("lens")) : null;
  const named = picsOf(view)?.some((p) => p.key === q.get("pic")) ? q.get("pic") : null;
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
    // Elsewhere with Views: the link's pic, else the View its metric lives on (an old tab's link too), else the old tab's, else the default.
    pic: view === "code" ? named ?? lens?.pic ?? home?.pic ?? picOf(metric) ?? PIC_DEFAULT.code : picsOf(view) ? named ?? picOf(metric, view) ?? home?.pic ?? PIC_DEFAULT[view] : null,
    colour: view === "code" ? colour : null,
    // The Map's legend filter (ARCH-22): one family it draws.
    // A list (only=a,b) keeps its first family the Map draws: 2.12 filters by one.
    only: view === "code" ? (q.get("only") ?? "").split(",").find((f) => MAP_ONLY.includes(f)) ?? null : null,
    // The Map's active item and camera (UX-23, ARCH-23): a focus, and scale_x_y (none at Fit).
    sel: view === "code" ? cvFocusOf(q.get("sel")) : null,
    zoom: view === "code" ? hxZoomParam(hxCameraOf(q.get("zoom"))) : null,
    // 2.5D (ARCH-24): its yaw, in 90° steps; none is 2D.
    d3: view === "code" && ["0", "90", "180", "270"].includes(q.get("d3")) ? q.get("d3") : null,
    // Dependencies' Layers (ARCH-39): by role, or (none) by import.
    layers: view === "code" && q.get("layers") === "role" ? "role" : null,
    // Now or History (ARCH-25): History exactly when from or to is named; the playhead (at) only beside one.
    ...hxTimeOf(view === "code" ? q : new URLSearchParams()),
    // Where an old link came from, when it owes the merge notice: the old tab, or "lens".
    legacyFrom: legacy?.notice ? head : lens ? "lens" : null,
    // A briefing item the link points at: Overview scrolls to its card, flag or All of it row.
    item: itemOf(q.get("item")),
  };
}

/** The hash for a page state, leaving out defaults so links stay short. */
export function toHash(s) {
  const q = new URLSearchParams();
  if (s.range && s.range !== DEFAULTS.range) q.set("range", s.range);
  for (const k of ["project", "product", "branch", "session", "metric", "item", "compare"]) if (s[k]) q.set(k, s[k]);
  if (s.details) q.set("details", "1");
  if (s.paradigm && s.paradigm !== DEFAULTS.paradigm) q.set("paradigm", s.paradigm);
  if (s.alt) q.set("alt", s.alt);
  if (s.view === "code") {
    if (s.focus) q.set("focus", s.focus);
    const pic = picFor("code", s.pic ?? picOf(s.metric));
    if (pic !== PIC_DEFAULT.code) q.set("pic", pic);
    if (s.colour && s.colour !== COLOUR_DEFAULT) q.set("colour", s.colour);
    if (s.only) q.set("only", s.only);
    for (const k of ["from", "to"]) if (s[k]) q.set(k, s[k]);
    if (s.at && (s.from || s.to)) q.set("at", s.at);
    if (s.sel) q.set("sel", s.sel);
    if (s.zoom) q.set("zoom", s.zoom);
    if (s.d3 != null) q.set("d3", s.d3);
    if (s.layers) q.set("layers", s.layers);
  } else if (picsOf(s.view)) {
    const pic = picFor(s.view, s.pic ?? picOf(s.metric, s.view));
    if (pic !== PIC_DEFAULT[s.view]) q.set("pic", pic);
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

const fmtBy = { percent: (v) => fmtPct(v), bytes: (v) => (v == null ? "–" : fmtBytes(v)), ms: fmtMs, usd: fmtMoney, hours: (v) => (v == null ? "–" : `${fmtNum(v)} h`), minutes: (v) => (v == null ? "–" : `${fmtNum(v)} min`), score: (v) => (v == null ? "–" : String(Math.round(v))), status: (v) => (v == null ? "–" : v ? "Holding" : "Broken") };
/** A value in its registry unit. */
export const fmtMetric = (def, v) => (fmtBy[def?.unit] ?? fmtNum)(v);

// ---------- key numbers per view ----------
/** One-series bars for a driver chart: one colour (identity is the label), value beside each label. */
const bars = (rows, fmt = fmtNum) => (rows.length ? hbars(rows.map((r) => ({ ...r, sub: r.sub ? `${fmt(r.value)} · ${r.sub}` : fmt(r.value) })), { colorIndex: 0, fmt }) : "");

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
// The scorecard's pyramid stands in only until wit_tests is first asked (the key absent). The shell sets the key to
// undefined, never deletes it, when it drops another focus's answer (UI-34): then the numbers wait.
const pyr = (d) => ("wit_tests" in d ? d.wit_tests : d.wit_health)?.pyramid ?? null;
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
/** Coverage of lines, on Code › Tests and Improvements › Guardrails. */
const COVERAGE_LINES = { id: "coverage.lines", get: (d) => pyr(d)?.coverage?.lines ?? null, driver: (d) => bars(kids(d).filter((c) => c.coverage).map((c) => ({ label: c.label ?? c.key, value: c.coverage.lines })), fmtPct), empty: "No coverage report found. Write lcov (e.g. coverage/lcov.info) from your test run." };
/** Improvements' key numbers that more than one View shows. */
const TRIALS_OPEN = { id: "trials.open", get: (d) => (d.wit_discover ? d.wit_discover.trials.filter((t) => t.status !== "ended").length : null), driver: (d) => listOf((d.wit_discover?.trials ?? []).filter((t) => t.status !== "ended").map((t) => `${esc(t.name)} <span class="meta">${esc(t.status)} · ${countOf(t.sessions.before, "session")} before, ${t.sessions.since} since</span>`), "No trial is running. Start one from a recommendation.") };
/** Holding: the briefing's guardrails at the latest report, its Why? each rule by name. */
const GUARD_OK = { id: "guardrails.ok", get: (d) => d.wit_briefing?.guardrails?.ok ?? d.wit_improvements?.guardrails.ok, show: (d) => { const g = d.wit_briefing?.guardrails; return g ? (g.ok ? "Holding" : "Broken") : fmtMetric({ unit: "status" }, d.wit_improvements?.guardrails.ok); }, sub: (d) => { const g = d.wit_briefing?.guardrails; return g ? `${g.results.filter((r) => r.ok).length} of ${g.results.length} at ${guardAt(g)}` : ""; }, driver: (d) => guardRules(d.wit_briefing?.guardrails) };
/** Each guardrail by name with what it found, from the briefing. */
const guardRules = (g) => (g ? listOf(g.results.map((r) => `${pill(r.ok ? "good" : "bad", r.ok ? "Holds" : "Broken")} <b>${esc(r.name)}</b> <span class="meta">${esc(r.detail)}</span>`)) : "");
/** The trial still open (running, ready or waiting), and the ended ones newest first. */
const openTrial = (d) => (d.wit_discover?.trials ?? []).find((t) => t.status !== "ended") ?? null;
const endedTrials = (d) => (d.wit_discover?.trials ?? []).filter((t) => t.status === "ended").sort((a, b) => b.endedAt - a.endedAt);
const UTC_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A day as "29 Nov" (UTC). */
const dayMonth = (t) => { const x = new Date(t); return `${x.getUTCDate()} ${UTC_MONTHS[x.getUTCMonth()]}`; };
const endedList = (d) => listOf(endedTrials(d).map((t) => `${esc(t.name)} <span class="meta">${esc(`${t.decision === "keep" ? "kept" : "reverted"}, ${dayMonth(t.endedAt)}${t.verdict ? ` · ${t.verdict.headline}` : ""}`)}</span>`), "No trial has finished yet.");
/** The last trial's verdict, beside the guardrails: kept or reverted, when, and its headline; it links to Trials. */
const LAST_VERDICT = {
  id: "trials.lastVerdict", name: "Last trial's verdict", get: (d) => endedTrials(d)[0]?.decision ?? null,
  show: (d) => { const t = endedTrials(d)[0]; return t ? (t.decision === "keep" ? "Kept" : "Reverted") : "None yet"; },
  sub: (d) => { const t = endedTrials(d)[0]; return t ? `${t.name}, ${dayMonth(t.endedAt)}${t.verdict ? ` · ${t.verdict.headline}` : ""}` : "no trial has finished"; },
  subHref: () => toHash({ view: "improvements", pic: "trials" }), driver: endedList,
};
/** Next's priced changes that save minutes a week, and their subtitle: each one's minutes, and the server's expected total. */
const nextMinutes = (b) => (b ? nextRows(b).filter((x) => x.minutesPerWeek) : []);
function minutesSub(b) {
  const xs = nextMinutes(b);
  if (!xs.length) return "nothing to win back yet";
  return `${xs.map((x) => x.minutesPerWeek).join(" + ")} · ≈${b.totals.expectedMinutesPerWeek} expected`;
}
/** Catalogue's Needs subtitle: the needs found and how many are in trial. */
const needsSub = (needs) => (needs.length ? `${needs.length} need${needs.length === 1 ? "" : "s"} found · ${needs.filter((n) => n.trial != null).length} in trial` : "no gaps found");
/** Overview's value a month, which Improvements › Next shows too. */
const BRIEF_VALUE = { id: "briefing.valueUsdMonth", get: (d) => d.wit_briefing?.totals.expectedUsdMonth, show: (d) => (d.wit_briefing ? `≈$${Math.round(d.wit_briefing.totals.expectedUsdMonth).toLocaleString("en-US")}` : "–"), sub: (d) => (d.wit_briefing ? briefValueSub(d.wit_briefing) : null), driver: (d) => briefDrivers(d.wit_briefing, (x) => briefCounted(x), "Nothing is priced yet.") };
/** A briefing key number's drivers: its items, each linked to where it is on Overview. */
const briefDrivers = (b, keep, none) => (b ? listOf(b.items.filter(keep).map((x) => `<a href="${esc(toHash({ view: "overview", item: x.id }))}">#${x.rank}</a> ${esc(x.title)}`), none) : "");
/** @type {Record<string, any>} Each view's key numbers (Code's and Improvements' by View). */
export const KEY_NUMBERS = {
  // The briefing's three tiles wait for wit_briefing (`waits`): placeholders until it answers, the health score at once.
  overview: [
    { id: "briefing.critical", waits: "wit_briefing", get: (d) => d.wit_briefing?.totals.critical, sub: (d) => (d.wit_briefing ? briefCriticalSub(d.wit_briefing) : null), driver: (d) => (d.wit_briefing && !d.wit_briefing.totals.critical ? briefClearList(d.wit_briefing) : briefDrivers(d.wit_briefing, (x) => x.tier === 1, "")) },
    { id: "briefing.flagged", waits: "wit_briefing", get: (d) => (d.wit_briefing ? briefFlaggedCount(d.wit_briefing) : undefined), sub: (d) => (d.wit_briefing ? briefFlaggedSub(d.wit_briefing) : null), subHref: (d) => (d.wit_briefing?.flagged.length ? toHash({ view: "overview", item: d.wit_briefing.flagged[0] }) : null), driver: (d) => briefDrivers(d.wit_briefing, (x) => d.wit_briefing.flagged.includes(x.id), "Nothing is flagged below the cards.") },
    { ...BRIEF_VALUE, waits: "wit_briefing" },
    { id: "health.score", get: (d) => d.wit_health?.score, sub: (d) => briefHealthSub(d.wit_health, d.wit_briefing), subHref: (d) => briefHealthHref(d.wit_health, d.wit_briefing), driver: (d) => (d.wit_health ? `<div class="why-ring">${ring(d.wit_health.score, { label: "SDLC health" })}${bars(d.wit_health.stages.map((s) => ({ label: s.label, value: s.status === "good" ? 1 : s.status === "warn" ? 0.5 : s.status === "bad" ? 0.05 : 0 })), (v) => (v >= 1 ? "good" : v >= 0.5 ? "needs a look" : v > 0 ? "bad" : "no data"))}</div>` : "") },
  ],
  cost: [
    { id: "cost.estimated", get: (d) => d.wit_tasks?.totals.cost, show: (d) => fmtMoneyApprox(d.wit_tasks?.totals.cost, d.wit_tasks?.totals.approx), series: (d) => d.wit_tasks?.days.map((x) => sum(Object.entries(x).filter(([k]) => k !== "day").map(([, v]) => v))), driver: (d) => bars((d.wit_tasks?.byCategory ?? []).map((c) => ({ label: c.category, value: c.cost, sub: fmtCount(c.tasks, "task") })), fmtMoney), empty: "No Claude Code replies in this range yet; tokens come from the session transcripts." },
    { id: "tokens.cacheHitRate", get: (d) => d.wit_tasks?.totals.cacheHit, driver: (d) => (d.wit_tasks ? bars([{ label: "Read from cache", value: d.wit_tasks.totals.tokensCached }, { label: "New input and output", value: d.wit_tasks.totals.tokensNew }], fmtNum) : "") },
    { id: "cost.perTask", get: (d) => d.wit_tasks?.totals.costPerTask, show: (d) => fmtMoneyApprox(d.wit_tasks?.totals.costPerTask, d.wit_tasks?.totals.approx), driver: (d) => bars((d.wit_tasks?.byModel ?? []).map((m) => ({ label: m.model, value: m.cost, sub: fmtCount(m.tokensNew, "new token") })), fmtMoney) },
    { id: "model.avoidable", get: (d) => d.wit_tasks?.totals.avoidable, driver: (d) => overList(d.wit_tasks?.overpowered ?? []), empty: "No overpowered prompts in this range: every prompt ran on a model suited to it." },
  ],
  // Improvements' four Views (2.16): Next's minutes and value are the briefing's changes', the Catalogue's value its top priced change (never a Keep).
  improvements: {
    next: [
      { id: "improvements.minutesPerWeek", name: "Minutes a week to win back", get: (d) => d.wit_briefing?.totals.minutesPerWeek ?? null, sub: (d) => minutesSub(d.wit_briefing), driver: (d) => bars(nextMinutes(d.wit_briefing).map((x) => ({ label: x.title, value: x.minutesPerWeek, sub: x.assumes ?? "" })), (v) => `${fmtNum(v)} min`), empty: "No change here saves minutes yet." },
      BRIEF_VALUE,
      TRIALS_OPEN,
      GUARD_OK,
    ],
    // Running (its day), Finished (kept and reverted) and the running trial's sessions since, each with the trial's own rules, then developer hours saved.
    trials: [
      { ...TRIALS_OPEN, sub: (d) => { const t = openTrial(d); return t ? [t.name, trialDay(t)].filter(Boolean).join(", ") : "none running"; } },
      { id: "trials.finished", get: (d) => (d.wit_discover ? endedTrials(d).length : null), show: (d) => (d.wit_discover ? impDecided(endedTrials(d)) : "–"), sub: (d) => { const e = endedTrials(d); return e.length ? [...e].reverse().map((t) => `${t.name} ${t.decision === "keep" ? "kept" : "reverted"}`).join(" · ") : "none finished yet"; }, driver: endedList },
      { id: "trials.sessionsSince", get: (d) => openTrial(d)?.sessions.since ?? null, show: (d) => { const t = openTrial(d); return t ? trialSessions(t) : "–"; }, sub: (d) => (openTrial(d) ? "needed on each side before a verdict" : "no trial running"), driver: TRIALS_OPEN.driver },
      // What adopted experiments saved (SAVE-3) keeps its tile here.
      { id: "savings.developerHours", get: (d) => d.wit_improvements?.savings.developerHours?.perWeek ?? null, driver: (d) => { const s = d.wit_improvements?.savings; return s ? bars([{ label: "Tokens saved, 30 days", value: s.tokens?.last_30d ?? 0 }, { label: "Developer hours, all time", value: s.developerHours?.allTime ?? 0 }], fmtNum) : ""; }, empty: "Savings appear once an experiment in <code>.claude/wit.json</code> has a verdict." },
    ],
    // Holding, the last trial's verdict, then the rules' own figures at the latest report.
    guardrails: [
      GUARD_OK,
      LAST_VERDICT,
      COVERAGE_LINES,
      { id: "tests.count", get: (d) => pyr(d)?.tests ?? null, driver: (d) => bars(kids(d).map((c) => ({ label: c.label ?? c.key, value: c.tests ?? 0 })), fmtNum), empty: "No test results yet." },
    ],
    catalogue: [
    { id: "discover.value", name: "Catalogue's value", get: (d) => catalogueTop(d.wit_discover)?.value.monthly ?? null, show: (d) => { const r = catalogueTop(d.wit_discover); return r ? valueText(r).replace(/ a month.*$/, "/mo") : "Not priced"; }, sub: (d) => catalogueTop(d.wit_discover)?.title ?? "none of its changes has a value yet", driver: (d) => bars((d.wit_discover?.recommendations ?? []).filter((r) => r.value.monthly != null).slice(0, 6).map((r) => ({ label: r.title, value: r.value.monthly, sub: `${valueText(r)} · ${r.evidence.grade} evidence` })), fmtMoney), empty: "No recommendation has a value yet: one needs a measured difference or a need with an estimate." },
    // Discover finds only needs that are gaps, so none is counted met; one is in trial while a trial of one of its candidates is open.
    { id: "discover.needs", get: (d) => d.wit_discover?.needs.length, sub: (d) => (d.wit_discover ? needsSub(d.wit_discover.needs) : null), driver: (d) => listOf((d.wit_discover?.needs ?? []).map((n) => `${esc(n.label)} <span class="meta">${esc(`${n.evidence} · ${n.candidates} listing${n.candidates === 1 ? "" : "s"} fit${n.trial != null ? " · in trial" : ""}`)}</span>`), "No gaps found.") },
    { id: "discover.lastScan", get: (d) => { const at = d.wit_discover?.catalog.fetchedAt; return at ? (Date.now() - at) / 3_600_000 : null; }, show: (d) => { const at = d.wit_discover?.catalog.fetchedAt; return at ? fmtAgo(at) : "Never"; }, sub: (d) => { const c = d.wit_discover?.catalog; return c?.fetchedAt ? fmtCount(c.listings, "candidate") : "scan the registries"; }, driver: (d) => { const c = d.wit_discover?.catalog; return c?.fetchedAt ? `<p>${esc(`Scanned ${fmtAgo(c.fetchedAt)}: ${fmtCount(c.listings, "candidate")}${c.stale ? ", now stale" : ""}.`)}</p>` : ""; }, empty: "The registries haven't been scanned yet: Scan the registries… reads them." },
    { id: "discover.recommendations", get: (d) => d.wit_discover?.recommendations.length, driver: (d) => bars(Object.entries(countBy(d.wit_discover?.recommendations ?? [], (r) => REC_WORD[r.kind])).map(([label, value]) => ({ label, value })), fmtNum), empty: "No recommendations yet: they come from this project's sessions and, after a scan, the registries." },
    ],
  },
  coach: [
    { id: "coach.promptScore", get: (d) => d.wit_prompts?.score, show: (d) => (d.wit_prompts?.calibrating ? (d.wit_prompts.scored ? `Calibrating ${d.wit_prompts.scored}/${d.wit_prompts.needed}` : "–") : fmtMetric({ unit: "score" }, d.wit_prompts?.score)), series: (d) => d.wit_prompts?.days.map((x) => x.score), driver: (d) => bars((d.wit_prompts?.days ?? []).filter((x) => x.score != null).map((x) => ({ label: x.day.slice(5), value: x.score, sub: `${x.score} · ${x.prompts} prompt${x.prompts === 1 ? "" : "s"}` })), (v) => String(Math.round(v))), empty: "No prompts scored in the last 14 days yet." },
    { id: "coach.weakestSkill", get: (d) => d.wit_prompts?.weakest?.score, show: (d) => (d.wit_prompts?.weakest ? `${d.wit_prompts.weakest.label} · ${d.wit_prompts.weakest.score}` : "–"), driver: (d) => skillBars(d.wit_prompts?.skills ?? []) },
    { id: "coach.successCheckRate", get: (d) => d.wit_prompts?.successCheckRate, driver: (d) => (d.wit_prompts?.focus?.skill === "success" ? focusCard(d.wit_prompts) : `<p class="meta">${esc(GAP_SUCCESS)}</p>`) },
    { id: "model.fit", get: (d) => d.wit_prompts?.modelFit?.score, show: (d) => { const m = d.wit_prompts?.modelFit; return m?.calibrating ? (m.judged ? `Calibrating ${m.judged}/${m.needed}` : "–") : fmtMetric({ unit: "score" }, m?.score); }, driver: (d) => playbook(d.wit_prompts?.modelFit), empty: "No prompts with a model to judge yet." },
  ],
  // Practices' four Views (2.16, what Setup was): By practice's gain is net of its tools' waiting, Tools reads what Setup did, Machine the machine.
  practices: {
    cards: [
      { id: "practices.on", get: (d) => d.wit_practices?.on, show: (d) => (d.wit_practices ? `${d.wit_practices.on} of ${d.wit_practices.total}` : "–"), driver: (d) => listOf((d.wit_practices?.cards ?? []).filter((c) => c.on).map((c) => esc(c.label))) },
      { id: "practices.adherence", get: (d) => (d.wit_practices?.adherence == null ? null : d.wit_practices.adherence / 100), driver: (d) => bars((d.wit_practices?.cards ?? []).filter((c) => c.on && c.unit === "%" && c.with != null).map((c) => ({ label: c.label, value: c.with, sub: `${countOf(c.nWith, "task")} with it` }))) },
      { id: "practices.gain", name: (d) => gainName(d.wit_practices), get: (d) => d.wit_practices?.tools?.net.netUsd ?? null, show: (d) => (d.wit_practices?.tools ? approxUsd(d.wit_practices.tools.net.netUsd) : "–"), sub: (d) => (d.wit_practices?.tools ? gainSub(d.wit_practices, d.wit_router) : null), driver: (d) => gainDriver(d.wit_practices), empty: "No practice has a proven difference yet; each needs 8 sessions and 10 tasks with it and as many without (1 session in 5 runs without it on purpose)." },
      { id: "router.wouldSave", get: (d) => d.wit_router?.would.b.week, driver: (d) => (d.wit_router ? `<p class="meta">Router + Sonnet over the last 7 days. Switch it and see every prompt in the Router card below.</p>` : "") },
    ],
    tools: [
      { id: "hooks.p95", get: (d) => d.wit_overview?.kpis.hookP95, driver: (d) => setupDays(d) },
      { id: "hooks.blocks", get: (d) => d.wit_overview?.kpis.blocks, sub: (d) => (d.wit_overview ? `${fmtNum(d.wit_overview.kpis.workedAround)} worked around` : null), driver: (d) => setupDays(d) },
      { id: "hints.followed", name: "Skill hints", get: (d) => (d.wit_overview?.kpis.hints ? d.wit_overview.kpis.hintsConverted / d.wit_overview.kpis.hints : null), driver: (d) => (d.wit_overview ? bars([{ label: "Hints given", value: d.wit_overview.kpis.hints }, { label: "Hints followed", value: d.wit_overview.kpis.hintsConverted }, { label: "Skill loads", value: d.wit_overview.kpis.skillLoads }], fmtNum) : "") },
      { id: "agents.runs", get: (d) => d.wit_overview?.kpis.agentRuns, series: (d) => d.wit_overview?.days.map((x) => x.agentMs), driver: (d) => bars((d.wit_tokens?.agents ?? []).map((a) => ({ label: a.type, value: a.runs })), fmtNum) },
    ],
    products: [
      { id: "products.used", get: (d) => (d.wit_products ? d.wit_products.products.filter((p) => p.sessions > 0).length : null), driver: (d) => bars((d.wit_products?.products ?? []).map((p) => ({ label: p.label, value: p.sessions, sub: "sessions" })), fmtNum) },
      { id: "products.cost", get: (d) => (d.wit_products ? d.wit_products.products.reduce((s, p) => s + (p.cost ?? 0), 0) : null), driver: (d) => bars((d.wit_products?.products ?? []).filter((p) => p.cost != null).map((p) => ({ label: p.label, value: p.cost })), fmtMoney) },
      { id: "products.uses", get: (d) => (d.wit_products ? (d.wit_products.ranking ?? []).reduce((s, u) => s + u.uses, 0) : null), driver: (d) => bars((d.wit_products?.ranking ?? []).slice(0, 8).map((u) => ({ label: u.name, value: u.uses })), fmtNum) },
    ],
    machine: [
      { id: "resources.cpu", get: (d) => (d.wit_resources?.now ? Object.values(d.wit_resources.now).reduce((t, n) => t + (n?.cpu ?? 0), 0) / 100 : null), driver: (d) => scopeBars(d.wit_resources, "cpu", (v) => `${Math.round(v)}%`) },
      { id: "resources.memory", get: (d) => (d.wit_resources?.now ? Object.values(d.wit_resources.now).reduce((s, n) => s + (n?.rss ?? 0), 0) : null), driver: (d) => scopeBars(d.wit_resources, "rss", fmtBytes) },
      { id: "resources.freeDisk", get: (d) => { const m = d.wit_resources?.machine; return m?.diskFree != null && m.diskTotal ? m.diskFree / m.diskTotal : null; }, driver: (d) => bars(Object.entries(d.wit_resources?.disk?.latest ?? {}).filter(([, v]) => v > 0).map(([label, value]) => ({ label, value })), fmtBytes) },
      { id: "commands.testTime", get: (d) => d.wit_resources?.commands?.test.p50 ?? null, sub: (d) => (d.wit_resources?.commands ? `${fmtCount(d.wit_resources.commands.test.runs, "run")}, ${fmtNum(d.wit_resources.commands.test.failed)} failed` : null), driver: (d) => (d.wit_resources?.commands ? bars([{ label: "Test commands", value: d.wit_resources.commands.test.p50 ?? 0 }, { label: "Build commands", value: d.wit_resources.commands.build.p50 ?? 0 }], fmtMs) : "") },
    ],
  },
  // The Code tab: its Map, Dependencies and Matrix share the structure's four; Tests keeps what the Quality tab led with; Delivery Flow's.
  code: {
    map: [
      { id: "code.hotspots", get: (d) => cvKey(d.wit_codebase, "hotspots"), driver: (d) => cvScanned(d) ? bars(d.wit_codebase.modules.filter((m) => m.hotspots).map((m) => ({ label: cvName(m), value: m.hotspots })), fmtNum) : "", empty: CV_NO_SCAN },
      { id: "arch.cycles", get: (d) => cvKey(d.wit_codebase, "cycles"), show: (d) => cvMutedCount(d.wit_codebase, "cycles"), driver: (d) => cvScanned(d) ? listOf(d.wit_codebase.cycles.map((c) => `${esc(c.members.join(" → "))} <span class="meta">${esc(fmtCount(c.edges, "import"))}</span>`), "No import cycles.") : "", empty: CV_NO_SCAN },
      { id: "arch.ruleBreaks", get: (d) => cvKey(d.wit_codebase, "ruleBreaks"), show: (d) => cvMutedCount(d.wit_codebase, "ruleBreaks"), driver: (d) => cvScanned(d) ? listOf(d.wit_codebase.ruleBreaks.map((b) => `<code>${esc(`${b.from}:${b.line}`)}</code> imports <code>${esc(b.spec)}</code> <span class="meta">${esc(b.rule)}</span>`), "No rule breaks. Rules come from architecture.rules in .claude/wit.json; with none set, nothing is checked.") : "", empty: CV_NO_SCAN },
      { id: "code.changeRisk", get: (d) => (cvScanned(d) ? d.wit_codebase.metrics?.changeRisk.share ?? null : null), driver: (d) => (cvScanned(d) && d.wit_codebase.metrics ? listOf(d.wit_codebase.metrics.changeRisk.worst.map((f) => `<code>${esc(`${f.path}:${f.line}`)}</code> ${esc(f.fn)} <span class="meta">${esc(`CRAP ${f.score}`)}</span>`), "No function is risky to change.") : ""), empty: CV_NO_SCAN },
    ],
    tests: [
      { id: "tests.failingShare", get: (d) => failingShare(pyr(d)), driver: (d) => bars(kids(d).map((c) => ({ label: c.label ?? c.key, value: c.failed, sub: fmtCount(c.tests, "test") })), fmtNum), empty: "No test results yet. Have your test runner write JUnit XML (and lcov for coverage) where Wit can read it." },
      COVERAGE_LINES,
      { id: "tests.flaky", get: (d) => pyr(d)?.flaky ?? null, driver: (d) => listOf((d.wit_tests?.flaky ?? []).slice(0, 8).map((f) => `<code>${esc(f.name ?? f.test ?? f.id ?? "")}</code>`), "No flaky tests in recent runs.") },
      { id: "guardrails.ok", get: (d) => d.wit_improvements?.guardrails.ok, driver: (d) => listOf((d.wit_improvements?.guardrails.results ?? []).map((r) => `${pill(r.ok ? "good" : "bad", r.ok ? "holds" : "broken")} <code>${esc(r.rule)}</code> <span class="meta">${esc(r.detail)}</span>`), "No guardrail checked yet.") },
    ],
    // Delivery (FLOW-14): Flow's four, deploy frequency with its cost per deploy, last deploy and CI on main.
    delivery: [
      { id: "dora.deployFrequency", get: (d) => d.wit_dora?.frequency.perDay, sub: (d) => deploySub(d.wit_dora), subWarn: (d) => deploySubWarn(d.wit_dora), show: (d) => (d.wit_dora?.deploys ? fmtUnit(d.wit_dora.frequency.perWeek, "perWeek") : "–"), series: (d) => d.wit_dora?.weeks.map((w) => w.deploys), driver: (d) => deployBars(d.wit_dora) },
      { id: "dora.leadTime", get: (d) => d.wit_dora?.leadTime.p50, series: (d) => d.wit_dora?.weeks.map((w) => w.leadP50), driver: (d) => (d.wit_dora?.leadHistogram ? histogram(d.wit_dora.leadHistogram, { label: "Lead time of each deploy" }) : "") },
      { id: "dora.changeFailureRate", get: (d) => d.wit_dora?.failureRate.rate, series: (d) => d.wit_dora?.weeks.map((w) => (w.deploys ? w.failed / w.deploys : null)), driver: (d) => deployBars(d.wit_dora) },
      { id: "ci.criticalPath", get: (d) => d.wit_ci?.medianPathMs, driver: (d) => (d.wit_ci?.bottlenecks?.length ? bars(d.wit_ci.bottlenecks.slice(0, 6).map((b) => ({ label: b.stage, value: b.shareOfCriticalPath, sub: `${b.minutesPerWeek} min/wk · ${b.trend}` })), fmtPct) : ""), empty: 'No CI jobs read yet. Turn on <code>"gh": true</code> in <code>.claude/wit.json</code> to read GitHub Actions runs with the <code>gh</code> CLI.' },
    ],
  },
  glossary: [],
};
/** A page's key numbers: a Code View's (deps and matrix share the Map's), else its view's; none for an unknown one. */
export const keyNumbersFor = (view, pic) => (view === "code" ? KEY_NUMBERS.code[Object.hasOwn(KEY_NUMBERS.code, pic ?? "") ? pic : "map"] : view === "improvements" || view === "practices" ? KEY_NUMBERS[view][picFor(view, pic)] : Object.hasOwn(KEY_NUMBERS, view) ? KEY_NUMBERS[view] : []);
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
/** Machine's figures by Wit's sampling scope (claude, mcp, hook, tools, wit), as they were last sampled. */
const scopeBars = (r, key, fmt) => (r?.now ? bars(Object.entries(r.now).filter(([, n]) => n).map(([label, n]) => ({ label, value: n[key] })), fmt) : "");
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
    return { id: k.id, def, name: (typeof k.name === "function" ? k.name(data) : k.name) ?? def?.name ?? k.id, value, display: k.show?.(data) ?? fmtMetric(def, value), status: bandOf(def, value), trend, ...(k.sub ? { sub: k.sub(data), subHref: k.subHref?.(data) ?? null } : {}), ...(k.subWarn ? { subWarn: k.subWarn(data) } : {}), ...(k.waits && data[k.waits] === undefined ? { pending: true } : {}) };
  });
}

const NOUN = { overview: "Things", "code:delivery": "Delivery", code: "The code", "code:tests": "Testing", cost: "Spend", practices: "Practices", "practices:tools": "Your tools", "practices:products": "Your AI products", "practices:machine": "This machine", improvements: "The backlog" };
const STATUS_WORD = { good: "healthy", warn: "worth a look", bad: "needs attention" };
const pctWord = (p) => (Math.abs(p) > 3 ? "sharply" : `${Math.round(Math.abs(p) * 100)}%`);
/**
 * One plain sentence about a page, generated from its key numbers.
 * @param {string} view
 * @param {any[]} nums
 * @param {any} [data]
 * @param {string | null} [pic]
 * @param {number} [now] the clock (Delivery's CI-on-main time)
 */
export function headline(view, nums, data = {}, pic = null, now = undefined) {
  const noun = NOUN[pageKey(view, pic)] ?? NOUN[view];
  if (view === "coach" && data.wit_prompts) return data.wit_prompts.sentence;
  // Improvements and Practices: each View's own sentence, from what it reads.
  if (view === "improvements" || view === "practices") {
    const own = view === "improvements" ? improvementsHeadline(pic, data) : practicesHeadline(pic, data);
    if (own != null) return own;
  }
  // A Code View's own lead (Delivery's CI on main while it fails, FLOW-14) and its own empty sentence.
  const own = view === "code" ? codePage(pic) : {};
  const lead = own.lead?.(data, nums, now);
  if (lead) return lead;
  const known = nums.filter((n) => n.value != null);
  if (!known.length) return own.empty ?? (view === "code" ? CV_NO_SCAN : "No numbers here yet. They appear as Claude Code works in this project.");
  const worst = known.find((n) => n.status === "bad") ?? known.find((n) => n.status === "warn");
  const moved = known.filter((n) => n.trend && n.trend.dir !== "flat").sort((a, b) => Math.abs(b.trend.pct) - Math.abs(a.trend.pct))[0];
  // A number with no bands can't be "healthy" while it moves the wrong way (spend rising, say).
  const worsening = worst ? null : known.find((n) => n.status === "unknown" && n.trend?.status === "bad");
  const drift = (n) => `${n.name.toLowerCase()} is ${n.trend.dir === "up" ? "rising" : "falling"} (${n.display})`;
  let s;
  if (view === "overview" && data.wit_briefing) return briefHeadline(data.wit_briefing);
  if (view === "overview") {
    const w = data.wit_status?.waiting.length ?? 0;
    const r = data.wit_status?.inFlight.length ?? 0;
    const lead = targetsLead(data.wit_overview?.targets);
    s = `${lead ? `${lead}; ` : ""}${w ? `${w} thing${w === 1 ? "" : "s"} wait${w === 1 ? "s" : ""} on you` : `${lead ? "n" : "N"}othing waits on you`}, ${r ? `${r} running now` : "nothing running"}`;
    s += worst ? `; ${worst.name.toLowerCase()} ${STATUS_WORD[worst.status]} (${worst.display}).` : worsening ? `; ${drift(worsening)}.` : ".";
  } else if (view === "practices" && pageKey(view, pic) === "practices:cards" && data.wit_practices) {
    const p = data.wit_practices;
    s = `${p.on} of ${p.total} practices on${p.tooEarly ? `; ${p.tooEarly} still too early to judge` : ""}.`;
  } else if (view === "improvements" && data.wit_improvements?.backlog.ranked.length) {
    // Next before the briefing has come: the backlog's own sentence.
    const r = data.wit_improvements.backlog.ranked;
    s = `${r.length} improvement${r.length === 1 ? "" : "s"} ranked; start with “${r[0].title}”${data.wit_improvements.guardrails.ok === false ? ", but a quality guardrail broke" : ""}.`;
  } else {
    s = worst ? `${noun}: ${worst.name.toLowerCase()} ${STATUS_WORD[worst.status]} at ${worst.display}` : worsening ? `${noun}: ${drift(worsening)}` : `${noun} ${pageKey(view, pic) === "practices:tools" ? "look" : "is"} healthy`;
    if (moved && moved !== worsening) s += `; ${moved.name.toLowerCase()} ${moved.trend.dir === "up" ? "rose" : "fell"} ${pctWord(moved.trend.pct)} lately`;
    s += ".";
  }
  return s;
}

// ---------- rendering: levels 1–3 ----------
const NUM_TEXT = { good: "Good", warn: "Needs a look", bad: "Bad" };
const NUM_ICON = { good: "✓", warn: "!", bad: "✕", unknown: "" };

/** A key number's ⓘ popover trigger, beside its value. */
export const numberInfo = (id, name) => `<button type="button" class="info" data-act="info" data-metric="${esc(id)}" aria-haspopup="dialog" aria-label="${esc(`What is ${name}?`)}">ⓘ</button>`;
/** A waiting key number's value (PERF-6): a placeholder hidden from a screen reader, "Not read yet" in words; never busy, never live. */
const numberWait = '<span class="sk sk-val" aria-hidden="true"></span><span class="sr">Not read yet</span>';
/**
 * A key number still waiting for its answer (PERF-6), in any design: its label, a placeholder value and its ⓘ, no Why?
 * yet. `cls` adds the design's classes, `attrs` its attributes and `lead` what goes before the label.
 */
export const pendingTile = (id, name, { cls = "", attrs = "", lead = "" } = {}) => `<div class="num${cls ? ` ${cls}` : ""} s-unknown pending" data-metric="${esc(id)}" id="m-${esc(id.replace(/\./g, "-"))}"${attrs}><div class="num-main">${lead}<span class="num-label">${esc(name)}</span>${numberWait}</div>${numberInfo(id, name)}</div>`;

/** One key number as a button (opens "Why?") with its ⓘ popover trigger beside it; a number still waiting for its answer has no Why? yet. */
export function numberTile(n, open = false) {
  if (n.pending) return pendingTile(n.id, n.name);
  const t = n.trend;
  const trend = t ? `<span class="trend t-${t.status}" title="${esc(`Trend: ${t.dir} ${pctWord(t.pct)}`)}"><span aria-hidden="true">${t.arrow}</span><span class="sr">${esc(`trend ${t.dir} ${pctWord(t.pct)}`)}</span></span>` : "";
  return `<div class="num s-${n.status}${open ? " open" : ""}" data-metric="${esc(n.id)}" id="m-${esc(n.id.replace(/\./g, "-"))}">
    <button type="button" class="num-main" data-act="why" data-metric="${esc(n.id)}" aria-expanded="${open}" aria-controls="why-panel">
      <span class="num-label">${esc(n.name)}</span>
      <span class="num-val">${esc(n.display)}${trend}</span>
      <span class="num-band">${n.status === "unknown" ? "" : `<span aria-hidden="true">${NUM_ICON[n.status]}</span> `}${esc(n.value == null ? "No data yet" : n.status === "unknown" ? "" : NUM_TEXT[n.status])}</span>
    </button>
    ${n.sub ? (n.subHref ? `<a class="num-sub" id="m-${esc(n.id.replace(/\./g, "-"))}-sub" href="${esc(n.subHref)}">${esc(n.sub)}</a>` : `<p class="num-sub">${esc(n.sub)}${n.subWarn ? ` · <span class="sub-warn"><span aria-hidden="true">!</span> ${esc(n.subWarn)}</span>` : ""}</p>`) : ""}${numberInfo(n.id, n.name)}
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
/** The chip's and popover's four windows (BUD-13): key, class, the chip's label, the table's heading and the words for a screen reader. */
const WO_WINDOWS = [["hour", "wo-h", "1h", "1 h", "in the last hour"], ["day", "wo-d", "1d", "1 day", "in the last day"], ["month", "wo-m", "30d", "30 days", "in the last 30 days"], ["start", "wo-s", "", "Since start", ""]];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A day as "9 Sep", or "9 Sep 2026" with the year, in the viewer's time zone. */
export const woDate = (t, year = false) => {
  const d = new Date(t);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year ? ` ${d.getFullYear()}` : ""}`;
};
/** "+" (or more) where untagged spend is kept apart from a window (BUD-16): it may be higher. */
const woPlus = (w) => (w?.untagged?.count ? "+" : "");
/** The project's name, as the popover says it. */
const woName = (o) => o.name ?? "this project";
/**
 * A window's or part's dollars (BUD-12): ≈ when any of it is an estimate, "unpriced" when all it has
 * has no price (never $0), and what is left unpriced beside the rest ("+" in short, the count in full).
 */
export function woMoney(w, full = false) {
  if (!w) return "–";
  if (w.usd === 0 && w.unpriced) return "unpriced";
  const m = `${w.usdEst ? "≈" : ""}${fmtMoney(w.usd)}`;
  return w.unpriced ? (full ? `${m} + ${w.unpriced} unpriced` : `${m}+`) : m;
}
/** "≈" where the server says a window's total includes an estimate (BUD-13). */
const woApprox = (w) => (w.approx ? "≈" : "");
/** A window's total in the chip: dollars only, ≈ where it holds an estimate, + where untagged spend is apart. */
const woTotal = (w) => (w ? `${w.usd === 0 && w.unpriced ? "unpriced" : `${woApprox(w)}${fmtMoney(w.usd)}`}${woPlus(w)}` : "–");
/** The same in words: "about $8.89 or more", or "$8.89" when it is all counted. */
const woSay = (w) => {
  const m = fmtMoney(w.usd);
  const said = w.usd === 0 && w.unpriced ? "unpriced" : m.startsWith("<") ? `under ${m.slice(1)}` : w.approx ? `about ${m}` : m;
  return `${said}${woPlus(w) ? " or more" : ""}`;
};
/** Since start's label: "since start (9 Sep)", or "since 24 Nov" when that is only the oldest transcript kept; short on a phone. */
const woStartLabel = (o, short = false) => (o.first?.partial || short ? `since ${woDate(o.start.from)}` : `since start (${woDate(o.start.from)})`);
/**
 * The header chip (BUD-13): "Wit cost 1h ≈$0.05 · 1d ≈$0.70 · 30d ≈$8.89+ · since start (9 Sep) ≈$21.23+",
 * dollars only (tokens are in the popover); on a phone two lines, the day's figure and since start.
 * The visible shorthand is hidden from screen readers, which hear the sentence instead, starting with
 * the visible "Wit cost" so voice control finds it, with tokens and + as "or more". Not a live region.
 */
export function overheadChip(o, ui) {
  const win = ([k, cls, short]) => {
    const label = k === "start" ? (o ? `<span class="wo-long">${esc(woStartLabel(o))}</span><span class="wo-short">${esc(woStartLabel(o, true))}</span>` : "since start") : short;
    return `<span class="wo-w ${cls}" aria-hidden="true"><span class="wo-k">${label}</span> ${esc(woTotal(o?.[k]))}</span>`;
  };
  const windows = WO_WINDOWS.map(win).join('<span class="wo-sep" aria-hidden="true">·</span>');
  const tok = (w) => `about ${fmtTok(w.tokens, false)}`;
  const start = o ? (o.first?.partial ? `since ${woDate(o.start.from)}, the oldest transcript kept` : `since ${woName(o)}'s start on ${woDate(o.start.from)}`) : "";
  const said = o
    ? `${WO_WINDOWS.slice(0, 3).map(([k, , , , words], i) => `${tok(o[k])}${i === 0 ? " tokens" : ""} (${woSay(o[k])}) ${words}`).join(", ")}, and ${tok(o.start)} (${woSay(o.start)}) ${start}`
    : "loading";
  const st = ui.state === "stale" ? "not live" : ui.state === "snapshot" && o ? `as of ${fmtClock(o.now)}` : "";
  return `<span class="wo-l" aria-hidden="true">Wit cost</span><span class="wo-sep wo-sep-l" aria-hidden="true">·</span>${windows}${st ? `<span class="wo-st">${esc(st)}</span>` : ""}<span class="sr">Wit cost: ${esc(said)}${st ? `, ${esc(st)}` : ""}</span>`;
}
/** The chip's title: when it was last updated, or why it is not live. */
export function overheadTitle(o, ui) {
  if (ui.state === "snapshot") return `What Wit has cost, as of ${fmtClock(o.now)}, when this snapshot was taken.`;
  if (ui.state === "loading") return "What Wit has cost: loading.";
  if (ui.state === "stale") return `Not live: the connection to Wit dropped or its last read failed. Last updated ${fmtAgo(ui.okAt, ui.now)}.`;
  return `What Wit has cost ${woName(o)}, updated ${fmtAgo(ui.okAt, ui.now)}. Open for each window by part. ≈: partly estimated. +: or more.`;
}
/** A part's cell: its tokens and dollars, ≈ where they are estimated, or 0 when it spent nothing. */
const woCell = (x) => (!x.tokens && !x.usd && !x.unpriced ? "0" : `${fmtTok(x.tokens, x.approx)} (${woMoney({ ...x, usdEst: x.approx || x.usdEst }, true)})`);
/** Where a window counts from (BUD-14): its start, and from when its tagged parts are tagged. */
function woFrom(o, k) {
  const w = o[k];
  const sameDay = woDate(w.from, true) === woDate(o.now, true);
  const at = k === "hour" ? `${fmtClock(w.from)}${sameDay ? " today" : ` on ${woDate(w.from)}`}` : k === "day" ? `${fmtClock(w.from)} on ${woDate(w.from)}` : woDate(w.from, true);
  const what = k !== "start" ? "" : o.first?.partial ? ", the oldest transcript kept" : `, ${woName(o)}'s first session`;
  return `${at}${what}${w.untagged.count && o.taggedFrom != null ? `; tagged parts † from ${woDate(o.taggedFrom)}` : ""}`;
}
/** A window's untagged spend, kept apart (BUD-16): none, or how much, when, and the figure if all of it was this project's. */
function woApart(o, k) {
  const w = o[k], u = w.untagged;
  if (!u.count) return `<span class="meta">none</span>`;
  return `${esc(`${woMoney(u, true)}, ${woDate(w.from)} – ${woDate(o.taggedFrom ?? o.now)}`)}<span class="wo-if">${esc(`to ≈${fmtMoney(w.ifAll)} if all of it was ${woName(o)}'s`)}</span>`;
}
/** The popover's first lines (BUD-14), the one place the since-start figure is stated. */
function woLead(o) {
  const s = o.start, u = s.untagged, name = woName(o);
  const big = `Since ${woDate(s.from)} (${o.first?.partial ? "the oldest transcript kept" : `${name}'s first session`}): ${woApprox(s)}${fmtMoney(s.usd)}`;
  const sub = [
    `${fmtMoney(s.counted)} counted from Claude Code's usage + ≈${fmtMoney(s.estUsd)} estimated`,
    `${fmtTok(s.tokens, s.estimated)} ${nounOf(s.tokens, "token")}`,
    u.count ? `up to ≈${fmtMoney(s.ifAll)} if all ${fmtMoney(u.usd)} of older untagged spend was ${name}'s` : "",
    s.unpriced ? `${s.unpriced} with no price for their model, counted in tokens only` : "",
  ].filter(Boolean).join(" · ");
  const partial = o.first?.partial ? `<p class="wo-sub">${esc(`${name} began earlier, but Claude Code had already deleted its older transcripts, so Wit can't count them. Wit now keeps its own daily totals, so nothing more is lost when transcripts are cleaned up.`)}</p>` : "";
  return `<div id="wo-lead"><p class="wo-big">${esc(big)}</p><p class="wo-sub">${esc(sub)}</p>${partial}</div>`;
}
/** A part's row heading (BUD-14): its words, † when it is tagged by project (once Wit tags), how its latest line is named (a benchmark's round), and its mark. */
function woPartLabel(o, p) {
  const latest = p.latest && o.start.parts.find((x) => x.part === p.part)?.last;
  const named = latest ? p.latest.replace("{date}", woDate(latest)) : "";
  return `${esc(p.label)}${p.tagged && o.taggedFrom != null ? "<sup>†</sup>" : ""}${esc(named)}${esc(p.mark)}`;
}
/** A window's total: its tokens and dollars, ≈ where the server says they are estimated. */
const woTotalCell = (o, k) => (k === "start" ? `${esc(fmtTok(o.start.tokens, o.start.estimated))} · <span class="meta">the figure above</span>` : esc(`${fmtTok(o[k].tokens, o[k].estimated)} (${woTotal(o[k])})`));
/** The one By part table (BUD-14): a column per window, a row per part the server sends (in its order), the total, where each counts from and the untagged spend apart. */
function woTable(o) {
  const rows = o.month.parts.map((p) => `<tr><th scope="row">${woPartLabel(o, p)}</th>${WO_WINDOWS.map(([k]) => `<td>${esc(woCell(o[k].parts.find((x) => x.part === p.part)))}</td>`).join("")}</tr>`).join("");
  const total = WO_WINDOWS.map(([k]) => `<td>${woTotalCell(o, k)}</td>`).join("");
  return `<div class="wo-scroll" role="region" aria-label="By part, scrolls sideways" tabindex="0"><table class="wo-t"><caption>By part, tokens and dollars, and where each window starts</caption>
    <thead><tr><th scope="col">Part</th>${WO_WINDOWS.map(([, , , head]) => `<th scope="col">${head}</th>`).join("")}</tr></thead><tbody>${rows}
    <tr class="wo-total"><th scope="row">${esc(`Total for ${woName(o)}`)}</th>${total}</tr>
    <tr class="wo-from"><th scope="row">Counts from</th>${WO_WINDOWS.map(([k]) => `<td>${esc(woFrom(o, k))}</td>`).join("")}</tr>
    <tr class="wo-apart"><th scope="row">Machine-wide, apart</th>${WO_WINDOWS.map(([k]) => `<td>${woApart(o, k)}</td>`).join("")}</tr></tbody></table></div>`;
}
/** On a phone, By part one window at a time (BUD-14), chosen by a radio group; the same rows as the table. */
function woSheet(o, win) {
  const k = WO_WINDOWS.some(([w]) => w === win) ? win : "start";
  const radios = WO_WINDOWS.map(([w, , , head]) => `<button type="button" role="radio" class="wo-radio" data-wo-win="${w}" aria-checked="${w === k}" tabindex="${w === k ? 0 : -1}">${head}</button>`).join("");
  const row = (dt, dd, cls = "") => `<div${cls ? ` class="${cls}"` : ""}><dt>${dt}</dt><dd>${dd}</dd></div>`;
  const parts = o[k].parts.map((p) => row(woPartLabel(o, p), esc(woCell(p)))).join("");
  return `<section class="wo-bp" aria-labelledby="wo-bp"><h3 id="wo-bp">By part, one window at a time</h3><div role="radiogroup" aria-labelledby="wo-bp" class="wo-radios">${radios}</div>
    <dl class="wo-dl">${parts}${row(esc(`Total for ${woName(o)}`), woTotalCell(o, k), "wo-total")}${row("Counts from", esc(woFrom(o, k)))}${row("Machine-wide, apart", woApart(o, k))}</dl></section>`;
}
/** Why “+”? (BUD-16): the untagged spend kept apart, in each window that has some, and what it could add. */
function woWhy(o) {
  const ws = WO_WINDOWS.filter(([k]) => o[k].untagged.count);
  if (!ws.length) return "";
  const where = (k, words) => (k === "start" ? "since start" : words);
  const list = ws.map(([k, , , , words]) => `${fmtMoney(o[k].untagged.usd)} ${where(k, words)}`).join(", ");
  const most = ws.map(([k, , , , words]) => `≈${fmtMoney(o[k].ifAll)} ${where(k, words)}`).join(", ");
  const since = o.taggedFrom != null ? `Before ${woDate(o.taggedFrom, true)}` : "Until now";
  return `<details class="wo-why"><summary>Why “+”?</summary><p>${esc(`${since}, Wit didn't record which project its judges, benchmarks, scans and injected context were for. That spend (${list}) is shown apart and never added to ${woName(o)}'s figures, so those windows may be higher: at most ${most} if all of it was ${woName(o)}'s.`)}</p></details>`;
}
/**
 * The popover's body (BUD-14): the since-start answer first, then By part (the table, or on a phone
 * one window at a time), Why “+”? collapsed, and how reads are counted, what is estimated and when.
 */
export function overheadBody(o, ui, opts = {}) {
  if (!o) return `<p class="meta">${ui.state === "stale" ? "Not live: Wit couldn't be read." : "Loading…"}</p>`;
  const when = ui.state === "snapshot" ? `As of ${fmtClock(o.now)}, when this snapshot was taken.` : ui.state === "stale" ? `Not live: last updated ${fmtAgo(ui.okAt, ui.now)}.` : `Updated ${fmtAgo(ui.okAt, ui.now)}.`;
  const nothing = !o.start.tokens && !o.start.usd && !o.start.unpriced && !o.start.untagged.count;
  if (nothing) return `${woLead(o)}<p>Nothing recorded yet: Wit's hooks, judges, benchmarks and tool results add to this as they run.</p><p class="meta">${esc(when)}</p>`;
  const reads = o.start.parts.find((p) => p.part === "reads");
  const injected = o.start.parts.some((p) => p.part === "inject" && p.count);
  const note = [
    reads.count || reads.tokens ? `Reads: a Wit result alone in its turn is counted from Claude Code's usage (its cache write, then its cache reads until the context is compacted); results that share a turn are split by their characters, ≈. Since start that is ${fmtMoney(reads.usd - reads.estUsd)} counted and ≈${fmtMoney(reads.estUsd)} split.` : "",
    o.taggedFrom != null ? `† Tagged by project from ${woDate(o.taggedFrom, true)}.` : "",
    injected && o.injectPrice ? `Injected context is counted at about 4 characters a token, at ${o.injectPrice.label} input price (the model you used most in the last 30 days), as a hook isn't told the model.` : "",
    injected && !o.injectPrice ? "Injected context has no price (a hook isn't told the model and there is no usage to pick one from), so it is unpriced, never $0." : "",
    when,
    opts.sheet ? "Escape or Close returns you to the chip." : "",
  ].filter(Boolean).join(" ");
  return `${woLead(o)}${opts.sheet ? woSheet(o, opts.win) : woTable(o)}${woWhy(o)}<p class="meta">${esc(note)}</p>`;
}
/**
 * The popover the chip opens (BUD-14): titled for the project, focus to its heading on open; a
 * non-modal dialog on a desktop, a modal sheet on a phone (`sheet`, the page behind it inert).
 */
export function overheadPopover(o, ui, opts = {}) {
  const sheet = opts.sheet === true;
  return `<div class="pop wo-pop${sheet ? " wo-sheet" : ""}" role="dialog" aria-modal="${sheet}" aria-labelledby="wo-t" aria-describedby="wo-lead" id="wo-pop"><div class="wo-head"><h2 id="wo-t" tabindex="-1">${esc(o ? `What Wit has cost ${woName(o)}` : "What Wit has cost")}</h2><button type="button" class="btn wo-x" data-act="close-pop" aria-label="Close">✕</button></div><div id="wo-body">${overheadBody(o, ui, opts)}</div><a href="#glossary?metric=budget.witTokens" data-act="close-pop">What is this?</a></div>`;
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
    .map((r) => `<a class="chip" href="${esc(toHash({ ...homeOf(r), metric: r.id }))}" data-act="related">${esc(r.name)} <span class="meta">${esc(pageLabel(homeOf(r).view, homeOf(r).pic))}</span></a>`)
    .join("");
  return `<section class="why" id="why-panel" aria-labelledby="why-t"><div class="why-head"><h2 id="why-t">Why? ${esc(def.name)}</h2><div class="why-btns"><button type="button" class="btn ghost" data-act="compare-open" aria-haspopup="dialog">Compare…</button><button type="button" class="btn ghost" data-act="close-why">Close</button></div></div>
    <p class="meta">${esc(def.short)}</p><div class="why-chart">${chart}</div>
    ${whyAction(actionFor(data.wit_actions, id), ui)}
    ${chips ? `<div class="related"><span class="meta">Related</span>${chips}</div>` : ""}</section>`;
}
/** The "fix this" under a "Why?": the matching action's one line and its button. */
const whyAction = (a, ui) => (a ? `<div class="why-act"><span><b>Fix this:</b> ${esc(a.what)} <span class="meta">${esc(a.impact.text)}</span></span>${actionButton(a, ui)}</div>` : "");

/** A product lens on a view with nothing from that product in the range: no figures to show, not zeros. */
const lensEmpty = (view, data, product, pic) =>
  !!product && (view === "cost" ? data.wit_tasks?.totals.tasks === 0 : view === "practices" && pic === "tools" ? data.wit_overview?.kpis.sessions === 0 : false);
/** Cost under the lens of a product whose tokens Wit can't read: "tokens not recorded", never $0. */
const lensUnrecorded = (view, data, product) => !!product && view === "cost" && !!data.wit_products?.products.some((p) => p.family === product && p.tokens == null);

/**
 * The parts of a view's levels 1–3, worked out once: Classic's renderSummary lays them out, and the
 * paradigms' shared view model (paradigms/model.js) reads them, so both show the same things.
 */
export function summaryParts(view, data, defs, s = {}) {
  const pic = view === "code" ? s.pic ?? PIC_DEFAULT.code : picsOf(view) ? picFor(view, s.pic) : null;
  const loading = view !== "glossary" && pageTools(view, pic).every((t) => data[t] === undefined);
  if (loading) return { loading };
  const none = lensEmpty(view, data, s.product, pic);
  const unrecorded = !none && lensUnrecorded(view, data, s.product);
  const nums = keyNumbers(view, data, defs, pic).map((n) => (none || unrecorded ? { ...n, value: null, display: unrecorded ? "tokens not recorded" : "–", status: "unknown", trend: null } : n));
  const ui = { canApply: !!s.canApply };
  const extra = view === "overview"
    ? briefBody(data, s)
    : view === "coach"
      ? focusCard(data.wit_prompts) + progressLines(data.wit_actions)
      : view === "cost"
        ? progressLines(data.wit_actions) + budgetCard(data.wit_budget, { canChange: ui.canApply })
        : view === "improvements"
          ? improvementsExtra(pic, data, s)
          : view === "practices"
            ? practicesExtra(pic, data, pracScope(s))
          : view === "code"
            ? codePage(pic).extra(data, s, defs)
            : "";
  const said = none ? `No sessions for ${productLabel(s.product)} in this range.` : unrecorded ? `Tokens not recorded for ${productLabel(s.product)} in this range: Wit can't read its tokens, so it shows no cost.` : headline(view, nums, data, pic, s.now);
  // Practices' headline names tools: each that carries a practice links to its card (Go to the card).
  const linked = !none && !unrecorded && view === "practices" ? practicesHeadlineHtml(pic, data, pracScope(s)) : null;
  return {
    loading,
    nums,
    // The merge notice (UX-24) and a removed design's notice (UX-29) where a lens note goes, above the headline, when the page owes them.
    // Improvements' Views nav and question (and on Guardrails the red CI line) go above the headline too.
    lens: `${s.notice ? mergeNotice({ ...(s.notice === true ? {} : s.notice), pic, view }) : ""}${s.removed ? removedNotice(s.removed) : ""}${lensNote(view, s.product)}${view === "improvements" ? improvementsTop(pic, data, impScope(s)) : view === "practices" ? practicesTop(pic, pracScope(s)) : ""}`,
    // CI on main's alert (FLOW-14): under the headline, above the key numbers.
    alert: view === "code" ? codePage(pic).alert?.(data, s) ?? "" : "",
    headline: said,
    /** The headline as HTML: escaped, with Practices' tool names linked to their cards. */
    headlineHtml: linked ?? esc(said),
    why: s.metric && (nums.some((n) => n.id === s.metric) || byId(defs, s.metric)?.view === view) ? whyPanel(view, s.metric, data, defs, ui, pic) : "",
    extra,
    // What changed since you looked (Overview), under the headline.
    since: view === "overview" && s.brief?.seen ? briefSinceLine(briefSince(data.wit_briefing, s.brief.seen, s.now ?? Date.now())) : "",
    // Classic's Ask the briefing (Hybrid's, moved in 2.16), under the since-you-looked line, once the briefing is read.
    ask: view === "overview" && data.wit_briefing ? briefAskBlock(s.brief?.answers ?? []) : "",
    detailsToggle: view === "practices" ? "" : `<button type="button" class="btn more" data-act="details" aria-expanded="${!!s.details}" aria-controls="det-${esc(view)}">${s.details ? "Hide details" : "Show details"}</button>`,
  };
}

/** Practices' Views links keep the page's scope while they change the View; its in-page links (a card, a missed task, an improvement) too. */
const pracScope = (s) => ({ ...s, href: (key) => toHash({ ...(s.scope ?? {}), view: "practices", pic: key, metric: null, details: false, alt: null, item: null }), link: (patch) => toHash({ ...(s.scope ?? {}), metric: null, details: false, alt: null, item: null, session: null, ...patch }) });
/**
 * Each Code View's own page parts, by pic, so a new View is one record: what goes below its key numbers
 * (`extra`) and, where it has them, its alert under the headline, the sentence it leads with (`lead`,
 * null to say it the usual way) and its sentence with no numbers (`empty`). Dependencies and Matrix are
 * the Map's. Its key numbers are KEY_NUMBERS.code[pic], else the Map's.
 */
const CODE_PAGES = {
  map: { extra: (data, s, defs) => renderCodeView(data.wit_codebase, { ...codeCtx(s), dora: data.wit_dora, defs }) },
  tests: { extra: (data, s) => cvViews(codeCtx(s)) },
  delivery: {
    extra: (data, s, defs) => renderDelivery(data, cvViews(codeCtx(s)), { ...codeCtx(s), defs, scope: s.scope }),
    alert: (data, s) => deliveryAlert(data.wit_dora, { now: s.now }),
    lead: deliveryHeadline,
    empty: "No numbers here yet. Deploys come from git tags or merges; CI needs gh turned on.",
  },
};
/** A Code View's page parts (the Map's for Dependencies, Matrix or an unknown pic). */
const codePage = (pic) => CODE_PAGES[picFor("code", pic)] ?? CODE_PAGES.map;

/** Improvements' Views links keep the page's scope while they change the View. */
const impScope = (s) => ({ ...s, href: (key) => toHash({ ...(s.scope ?? {}), view: "improvements", pic: key, metric: null, details: false, alt: null }) });

/**
 * What the Code tab's renderers get from the page state: its focus, View and colour, its clock, what the
 * browser can draw (caps: { webgl2, forced }, ARCH-43), and links that keep the page's scope (s.scope, the URL state) while they change the focus, or switch the
 * View or colour (href(focus, { pic, colour })).
 */
export function codeCtx(s) {
  const scope = s.scope ?? {};
  const pic = s.pic ?? PIC_DEFAULT.code;
  const colour = s.colour ?? COLOUR_DEFAULT;
  const only = s.only ?? null;
  const sel = s.sel ?? null;
  const zoom = s.zoom ?? null;
  const d3 = s.d3 ?? null;
  const layers = s.layers ?? null;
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
    layers,
    from,
    to,
    at,
    // What the stage shows of time (the shell's: the teaser, the range's answers, the drafts and the sheet), none off the page.
    time: s.time ?? null,
    // In History the stage's status region is the one live region (UX-26): the Code view's progress lines keep quiet.
    live: !codeInHistory("code", { from, to }),
    now: s.now ?? s.discover?.now,
    caps: s.caps ?? {},
    // 2.5D stays on through a link to another level unless the link names it (ARCH-24).
    href: (focus, to = {}) => toHash({ ...scope, view: "code", focus: focus || null, pic: to.pic ?? pic, colour: to.colour ?? colour, only: to.only === undefined ? only : to.only, sel: same(focus, to, "sel", sel), zoom: same(focus, to, "zoom", zoom), d3: to.d3 === undefined ? d3 : to.d3, layers: to.layers === undefined ? layers : to.layers, metric: null, details: false, alt: null }),
    // Now drops the range and the playhead (ARCH-25); a range link names both ends (and a playhead inside them, or none).
    nowHref: toHash({ ...scope, view: "code", from: null, to: null, at: null }),
    rangeHref: /** @type {(a: string | null, b: string | null, head?: string | null) => string} */ ((a, b, head = null) => toHash({ ...scope, view: "code", from: a, to: b, at: head })),
    tablesHref: toHash({ ...scope, view: "code", focus: s.focus || null, pic, colour, only, d3, metric: null, details: true, alt: null }),
    deliveryHref: toHash({ ...scope, view: "code", focus: null, pic: "delivery", colour: null, only: null, sel: null, zoom: null, d3: null, metric: null, details: false, alt: null }),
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
  return `${p.lens}<p class="headline"${live ? ' aria-live="polite"' : ""}>${p.headlineHtml}</p>${p.alert}${p.since}${p.ask}${s.coachLine ? `<p class="coach-line"><a href="#coach">${esc(s.coachLine)}</a></p>` : ""}
  <div class="nums">${p.nums.map((n) => numberTile(n, n.id === s.metric)).join("")}</div>
  ${p.why}
  ${p.extra}
  ${p.detailsToggle}`;
}

/** Placeholder blocks while a view's first numbers load: busy, unless the page keeps quiet (Code in History, UX-26). */
export const skeleton = (busy = true) =>
  `<div class="skel"${busy ? ' aria-busy="true"' : ""}><span class="sr">Loading</span><span class="sk sk-line"></span><div class="nums">${'<span class="sk sk-num"></span>'.repeat(4)}</div></div>`;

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
      .map((d) => `<div class="g-item${d.id === focus ? " hl" : ""}" id="g-${esc(d.id.replace(/\./g, "-"))}"><dt>${esc(d.name)} <code class="meta">${esc(d.id)}</code></dt><dd><p>${esc(d.definition)}</p><p class="meta">Formula: <code>${esc(d.formula)}</code> · Source: ${esc(d.source)} · Better: ${esc(d.direction)}</p>${d.related.length ? `<p class="related">${d.related.map((r) => `<a class="chip" href="#glossary?metric=${esc(r)}">${esc(byId(defs, r)?.name ?? r)}</a>`).join("")}</p>` : ""}<a href="${esc(toHash({ ...homeOf(d), metric: d.id }))}">Show in ${esc(pageLabel(homeOf(d).view, homeOf(d).pic))}</a></dd></div>`)
      .join("")}</dl></section>`)
    .join("");
}

// ---------- ⌘K palette ----------
/** Questions people ask, and where each one leads. */
export const INTENTS = [
  { label: "Why is CI slow?", terms: "why ci slow slower pipeline build bottleneck critical path github actions", target: { view: "code", pic: "delivery", metric: "ci.criticalPath" } },
  { label: "What costs the most?", terms: "what costs most expensive cost spend money price dollars bill", target: { view: "cost", metric: "cost.estimated" } },
  { label: "Flaky tests", terms: "flaky flake unstable intermittent tests", target: { view: "code", pic: "tests", metric: "tests.flaky" } },
  { label: "What waits on me?", terms: "what waits waiting on me blocked needs me approve question", target: { view: "overview", metric: "status.waiting" } },
  { label: "How fast do we ship?", terms: "how fast ship deploy release speed lead time dora", target: { view: "code", pic: "delivery", metric: "dora.leadTime" } },
  { label: "Is coverage dropping?", terms: "coverage dropping lines tested untested", target: { view: "code", pic: "tests", metric: "coverage.lines" } },
  { label: "Import cycles", terms: "cycles cycle circular imports import loop tangled dependency dependencies", target: { view: "code", pic: "map", metric: "arch.cycles" } },
  { label: "Dependencies: modules and their imports", terms: "code map architecture modules dependencies imports structure layers graph who imports", target: { view: "code", pic: "deps" } },
  { label: "Code hotspots", terms: "hotspots hotspot churn risky files change often complex code where to look", target: { view: "code", pic: "map", metric: "code.hotspots" } },
  { label: "Complexity: most complex functions", terms: "complexity cyclomatic cognitive complex functions nesting mccabe", target: { view: "code", pic: "map", metric: "code.complexity" } },
  { label: "Test pyramid and its layers", terms: "test pyramid layers unit integration end-to-end e2e shape inverted", target: { view: "code", pic: "tests", details: true, section: "code-analysis" } },
  { label: "Patch coverage", terms: "patch coverage changed lines diff covered where it matters", target: { view: "code", pic: "tests", details: true, section: "code-analysis" } },
  { label: "Which hooks are slow?", terms: "which hooks slow hook latency p95 wait", target: { view: "practices", pic: "tools", metric: "hooks.p95" } },
  { label: "Cost per deploy", terms: "cost per deploy claude spend deploy", target: { view: "code", pic: "delivery", metric: "dora.deployFrequency" } },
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
  { label: "What should I try, keep or drop?", terms: "discover recommendations recommend try remove drop switch keep tools market registry", target: { view: "improvements", pic: "next" } },
  { label: "Scan the registries", terms: "scan registries registry market mcp npm github search new tools", target: { view: "improvements", pic: "catalogue" } },
  { label: "Benchmarks", terms: "bench benchmark benchmarks arms tasks run suite", target: { view: "improvements", pic: "catalogue" } },
  { label: "Is a trial working?", terms: "trial trials trying keep revert verdict", target: { view: "improvements", pic: "trials", metric: "trials.open" } },
  { label: "Wit's own spend and budget", terms: "budget wit own spend self cost limit judge", target: { view: "cost", metric: "budget.spent" } },
  { label: "Targets: how close am I?", terms: "targets target goals goal met missed score", target: { view: "overview", metric: "targets.met" } },
  { label: "What changed, and when?", terms: "what changed timeline installed added removed updated toolset history", target: { view: "practices", pic: "products" } },
  { label: "Which AI products are used here?", terms: "products product claude codex gemini aider copilot cursor windsurf vendors", target: { view: "practices", pic: "products" } },
  { label: "Switch project", terms: "switch project open folder another repository repo picker", target: { switcher: true } },
];
/** In-page sections an intent can open at (their anchor id), by name. */
const SECTION_LABEL = { "code-analysis": "Code analysis" };
const SYNONYMS = { coach: "prompting prompts", ci: "pipeline build actions", cost: "money spend dollars price", tokens: "usage", tests: "test suite", coverage: "covered", dora: "delivery shipping", hooks: "hook", agents: "subagent", resources: "cpu memory disk machine", context: "window", savings: "saved" };

/** Everything ⌘K can find: views, metrics, items (hooks, skills, agents, sessions) and intents. */
export function searchIndex(defs = [], items = [], extra = []) {
  const hintOf = (t) => (t.compare ? "Opens the Compare drawer" : t.switcher ? "Opens the project switcher" : `${pageLabel(t.view, t.pic ?? picOf(t.metric))}${t.focus ? ` › ${t.focus}` : ""}${t.metric ? ` › ${byId(defs, t.metric)?.name ?? t.metric}` : ""}${t.section ? ` › ${SECTION_LABEL[t.section] ?? t.section}` : ""}`);
  const metricTarget = (d) => ({ ...homeOf(d), metric: d.id });
  return [
    ...[...INTENTS, ...extra].map((i) => ({ kind: "intent", label: i.label, hint: hintOf(i.target), terms: i.terms, target: i.target })),
    ...VIEWS.map((v) => ({ kind: "view", label: v.label, hint: v.question, terms: `${v.key} ${v.question}`, target: { view: v.key } })),
    // Each View of a view with Views, under its own name and the old tabs' (the palette's aliases: "quality" and "tests" open Tests, "discover" Next).
    ...Object.entries(PICS).flatMap(([view, ps]) => ps.map((p) => ({ kind: "view", label: pageLabel(view, p.key), hint: p.hint, terms: `${view} ${p.key} ${p.label} ${p.aliases}`, target: { view, pic: p.key } }))),
    ...defs.map((d) => ({ kind: "metric", label: d.name, hint: `${pageLabel(homeOf(d).view, homeOf(d).pic)} · ${d.short}`, terms: `${d.id} ${d.short} ${d.group} ${SYNONYMS[d.id.split(".")[0]] ?? ""}`, target: metricTarget(d) })),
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
  // ARCH-39: an endpoint by its method and path, the method upper-cased as the Map keys it.
  [/^which\s+tables\s+does\s+(?:the\s+)?(?:endpoint\s+)?([a-z]+\s+\/\S*)\s+reach$/i, (x) => `Tables ${x.slice(4)} reaches`, (focus) => ({ view: "code", pic: "deps", focus }), (x) => `api:${x.replace(/^[a-z]+/i, (m) => m.toUpperCase()).replace(/\s+/, " ")}`],
  [/^(?:who|what)\s+(?:imports|uses|depends on)\s+(.+)$/i, (x) => `Who imports ${x}?`, (focus) => ({ view: "code", pic: "deps", focus })],
  [/^(?:(?:dependencies|deps|imports)\s+of|what does)\s+(.+?)(?:\s+(?:import|use|depend on))?$/i, (x) => `Dependencies of ${x}`, (focus) => ({ view: "code", pic: "deps", focus })],
  [/^hotspots?\s+in\s+(.+)$/i, (x) => `Hotspots in ${x}`, (focus) => ({ view: "code", pic: "map", focus, metric: "code.hotspots" })],
  [/^(?:import\s+)?cycles?\s+in\s+(.+)$/i, (x) => `Import cycles in ${x}`, (focus) => ({ view: "code", pic: "map", focus, metric: "arch.cycles" })],
];
/**
 * The code questions a typed text asks: "who imports X", "dependencies of X", "hotspots in X" and
 * "cycles in X" open X's level in the Code view (X a path, quotes and a trailing ? dropped), and "which tables does
 * <METHOD> <path> reach" (ARCH-39) Dependencies at that endpoint's key; none otherwise.
 */
export function codeIntents(text) {
  const range = rangeIntents(text);
  if (range.length) return range;
  const q = String(text).trim().replace(/\?+$/, "").trim();
  for (const [re, label, target, key = (x) => x] of CODE_ASKS) {
    const m = q.match(re);
    const focus = m ? cvFocusOf(key(m[1].replace(/^[`'"]+|[`'"]+$/g, ""))) : null;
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
