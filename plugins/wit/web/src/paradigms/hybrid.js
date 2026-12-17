// Hybrid: Briefing + conversation. Not a dashboard: one editorial column, written in plain language
// from the view model and ranked by what needs the reader, with an Ask bar (and ⌘K) that answers
// plain questions from the data on this machine. Every sentence is made from view-model fields
// (headline, each key number's label, value, band, trend and definition, the actions); a fact the
// data does not hold is never stated. A number's html and its text twin come from the same parts
// (hybParts), so they cannot diverge. The verdict is capped by its evidence (hybVerdict): a view with
// half its figures missing is "Too early to say", never good. Pure string functions, except mount,
// which wires the Ask bar, the narrow-screen contents disclosure and the polite announcement of a
// new answer while Hybrid is shown. One shared bundle scope: every top-level name starts with "hyb".
import { esc, fmtDate, fmtMoney, fmtMs, fmtNum, fmtPct, fmtUnit } from "../format.js";
import { honestCost } from "../lens.js";
import { actionFor, byId, fmtMetric, KEY_NUMBERS, toHash, VIEWS } from "../nav.js";
import { ASK_LABEL } from "../views.js";
import { arcPath, clamp, pathNum, polarToXY, segmentAngles, TAU } from "./geometry.js";
import { viewModel } from "./model.js";
import { BAND_WORD, certaintyOf, cvFrameCss, cvFramed, pctText, tallyOf } from "./shared.js";

// ---------- one key number, worked out once ----------

/** A number's state: its band, or "none" when it has no value yet. Rank orders "most pressing first", no data last. */
const HYB_STATES = {
  bad: { word: BAND_WORD.bad, rank: 0 },
  warn: { word: BAND_WORD.warn, rank: 1 },
  unknown: { word: "Read in context", rank: 2 },
  good: { word: BAND_WORD.good, rank: 3 },
  none: { word: "No data yet", rank: 4 },
};
/** The view's verdict words: never stronger than its evidence (see hybVerdict). */
const HYB_VERDICT = { bad: "Needs attention", warn: "Worth a look", good: "On track" };

/** Shape-coded glyphs (colour is never the only cue): down and up triangles, a diamond, barred and dashed circles. */
const HYB_GLYPH = {
  good: '<path d="M7 2 12.5 11.5H1.5Z"/>',
  bad: '<path d="M1.5 2.5H12.5L7 12Z"/>',
  warn: '<path d="M7 1.5 12.5 7 7 12.5 1.5 7Z"/>',
  unknown: '<circle cx="7" cy="7" r="5" fill="none" stroke-width="1.6"/><path d="M3.5 7H10.5" fill="none" stroke-width="1.6"/>',
  none: '<circle cx="7" cy="7" r="5" fill="none" stroke-width="1.6" stroke-dasharray="2.2 1.8"/>',
};
const hybGlyph = (s) => `<svg class="hyb-g" viewBox="0 0 14 14" width="12" height="12" aria-hidden="true" focusable="false">${HYB_GLYPH[s]}</svg>`;

/** The certainty grade, as pips and a word: what kind of evidence a number rests on. */
const HYB_CERT = [
  { pips: 0, word: "No data yet" },
  { pips: 1, word: "Early" },
  { pips: 2, word: "Estimate" },
  { pips: 3, word: "Measured" },
];
const hybCertainty = (n, def) => HYB_CERT[certaintyOf(n, def)];
const hybPips = (c) => `<span class="hyb-pips" aria-hidden="true">${[1, 2, 3].map((i) => `<i class="hyb-pip${i <= c.pips ? " on" : ""}"></i>`).join("")}</span>`;

/** Where "good" starts for a banded metric, in the unit the figure shows (deploy frequency's bands are per day, its figure per week). */
function hybGoodAt(def) {
  const b = def.bands;
  const at = "elite" in b ? b.high : b.good;
  return def.unit === "per week" ? fmtUnit(at * 7, "perWeek") : fmtMetric(def, at);
}

/** One key number worked out once: its state, certainty, calibration progress, target and trend words. Prose, marks and table all read it. */
export function hybRow(n, def) {
  const cal = /Calibrating (\d+)\/(\d+)/.exec(n.display);
  const t = n.trend;
  return {
    n,
    def,
    state: n.value == null ? "none" : n.verdict,
    cert: hybCertainty(n, def),
    progress: cal ? `${cal[1]} of ${cal[2]} so far` : "",
    good: def?.bands && typeof n.value === "number" ? `${def.direction === "lower" ? "at or below" : "at or above"} ${hybGoodAt(def)}` : "",
    trend: t ? (t.dir === "flat" ? "steady" : `${t.dir} ${pctText(t.pct)}`) : "",
  };
}

/** How much a row needs the reader: its band's rank, with an unjudged number moving the wrong way just after "worth a look". */
const hybNeed = (r) => (r.state === "unknown" && r.n.trend?.status === "bad" ? 1.5 : HYB_STATES[r.state].rank);
/** Rows, most pressing first (a stable sort: ties keep the view's order). */
export const hybRank = (rows) => [...rows].sort((a, b) => hybNeed(a) - hybNeed(b));

/**
 * The view's verdict, capped by its evidence: half its numbers without data is "Too early to say";
 * none judged against a band is "Read in context"; "On track" needs two measured numbers judged good.
 */
export function hybVerdict(nums, defs) {
  const rows = nums.map((n) => hybRow(n, byId(defs, n.id)));
  const have = rows.filter((r) => r.state !== "none");
  const judged = have.filter((r) => r.state !== "unknown");
  const base = { have: have.length, total: rows.length, judged: judged.length, estimates: rows.filter((r) => r.cert.pips === 2).length, states: rows.map((r) => r.state) };
  if (have.length * 2 < rows.length) return { ...base, state: "none", word: "Too early to say" };
  if (!judged.length) return { ...base, state: "unknown", word: "Read in context" };
  // A number with no band that moves the wrong way (spend rising) makes it worth a look, as the headline says.
  const state = ["bad", "warn"].find((s) => judged.some((r) => r.state === s)) ?? (have.some((r) => r.n.trend?.status === "bad") ? "warn" : "good");
  const firm = judged.filter((r) => r.cert.pips === 3).length >= 2;
  return { ...base, state, word: `${HYB_VERDICT[state]}${state === "good" && !firm ? " so far" : ""}` };
}
/** The verdict's evidence in words: how many figures, each band counted, how many judged, estimates. */
export function hybEvidence(v) {
  const tally = tallyOf(v.states, { bad: "bad", warn: (k) => (k === 1 ? "needs a look" : "need a look"), good: "good", unknown: "read in context", none: "without data" }).map(([, w]) => w);
  return [`${v.total} figure${v.total === 1 ? "" : "s"}${tally.length ? `: ${tally.join(", ")}` : ""}`, `${v.judged} judged against a band`, v.estimates && `${v.estimates} estimate${v.estimates === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
}

// ---------- the sentences ----------

/** The words a figure shows: its progress while calibrating, "no data yet", else its display (a lone word such as "Holding" in lower case, mid-sentence). */
export function hybFigText(r) {
  if (r.progress) return r.progress;
  if (r.state === "none") return "no data yet";
  return /^[A-Z][a-z]+$/.test(r.n.display) ? r.n.display.toLowerCase() : r.n.display;
}
const HYB_SAY = { bad: ", which is bad", warn: `, which ${BAND_WORD.warn.toLowerCase()}`, good: ", which is good", unknown: "" };
const HYB_MOVED = { up: "rose", down: "fell" };
const HYB_WAY = { bad: ", the wrong way", good: ", the right way", unknown: "" };

/**
 * A key number's sentence as parts: strings, and one { fig } where the figure goes. Only what the
 * row holds is said: its value and band, where good starts (banded numbers), its trend (when it has
 * one) and that it is an estimate (when its definition says so). No data says only that.
 */
export function hybParts(r) {
  const L = r.n.label;
  if (r.progress) return [`${L}: still calibrating, `, { fig: hybFigText(r) }, "."];
  if (r.state === "none") return [`${L}: `, { fig: hybFigText(r) }, "."];
  const out = [`${L}: `, { fig: hybFigText(r) }, `${HYB_SAY[r.state]}${r.good ? `; good is ${r.good}` : ""}.`];
  const t = r.n.trend;
  if (t) out.push(t.dir === "flat" ? " It has held steady lately." : ` It ${HYB_MOVED[t.dir]} ${pctText(t.pct)} lately${HYB_WAY[t.status]}.`);
  if (r.cert.pips === 2) out.push(" This is an estimate.");
  return out;
}
/** The sentence as html (the figure drawn by `fig`) and as plain text, from the same parts. */
export function hybSentence(r, fig) {
  const parts = hybParts(r);
  return {
    html: parts.map((p) => (typeof p === "string" ? esc(p) : fig(r, p.fig))).join(""),
    text: parts.map((p) => (typeof p === "string" ? p : p.fig)).join(""),
  };
}

/** A trend as a slope: the earlier half's level to the later half's (the two means the trend compares), drawn small beside its sentence. */
export function hybSlope(t) {
  if (!t) return "";
  const rise = t.dir === "flat" ? 0 : clamp(t.pct, -1, 1) * 5;
  const y2 = pathNum(8 - rise);
  return `<svg class="hyb-slope t-${t.status}" viewBox="0 0 34 16" width="34" height="16" aria-hidden="true" focusable="false"><line x1="4" y1="8" x2="30" y2="${y2}"/><circle cx="4" cy="8" r="2"/><circle class="hyb-slope-end" cx="30" cy="${y2}" r="2.6"/></svg>`;
}

const hybDash = (id) => id.replace(/\./g, "-");
/** The briefing's figure: the number opens its "Why?", ⓘ its definition. */
const hybBriefFig = (view) => (r, text) => {
  const n = r.n;
  return `<span class="hyb-fig"><button type="button" class="hyb-num" id="hyb-why-${view}-${esc(hybDash(n.id))}" data-act="why" data-metric="${esc(n.id)}" aria-expanded="${n.open}" aria-controls="why-panel">${esc(text)}<span class="sr"> (why?)</span></button><button type="button" class="info" data-act="info" data-metric="${esc(n.id)}" aria-haspopup="dialog" aria-label="${esc(`What is ${n.label}?`)}">ⓘ</button></span>`;
};

/** One numbered paragraph of the briefing: its state in glyph and word, the sentence, a slope, the definition and certainty; the open "Why?" under it. */
function hybItem(view, r, open) {
  const n = r.n;
  const s = hybSentence(r, hybBriefFig(view));
  return `<li class="hyb-item s-${r.state}${n.open ? " open" : ""}" data-metric="${esc(n.id)}" id="m-${esc(hybDash(n.id))}">
    <p class="hyb-say"><span class="hyb-mark-w">${hybGlyph(r.state)}${HYB_STATES[r.state].word}</span> ${s.html}${hybSlope(n.trend)}</p>
    <p class="hyb-meta">${n.why ? `<span class="hyb-gloss">${esc(n.why)}</span>` : ""}<span class="hyb-cert">${hybPips(r.cert)}${r.cert.word}</span></p>${open}
  </li>`;
}

// ---------- figures: the Pulse, the dotplot, the table twin ----------

/** A number on a 0–100 scale for the Pulse: parts of a whole, or a score or share where higher is better. */
function hybRing(r) {
  const of = /^(\d+) of (\d+)$/.exec(r.n.display);
  if (of && +of[2] > 0) return { r, frac: +of[1] / +of[2], segs: +of[2], text: `${r.n.label} ${of[1]} of ${of[2]}` };
  const u = r.def.unit;
  if (r.state === "none" || typeof r.n.value !== "number" || r.def.direction === "lower" || (u !== "score" && u !== "percent")) return null;
  const max = u === "score" ? 100 : 1;
  const target = r.def.bands ? r.def.bands.good / max : null;
  return { r, frac: clamp(r.n.value / max, 0, 1), target, text: `${r.n.label} ${Math.round((r.n.value / max) * 100)} of 100${target == null ? "" : `, good from ${Math.round(target * 100)}`}` };
}
/** The Pulse: concentric rings, one per number on a bounded scale, a tick at its target; the numbered list is its twin. */
export function hybPulse(view, rows) {
  const rings = rows.filter((r) => r.def).map(hybRing).filter(Boolean).slice(0, 3);
  if (!rings.length) return "";
  const body = rings.map((g, i) => {
    const rad = 84 - i * 24;
    const arcs = g.segs
      ? segmentAngles(Math.min(g.segs, 24), 0.08).map((a, k) => `<path class="hyb-ps${k < Math.round(g.frac * Math.min(g.segs, 24)) ? " on" : ""}" d="${arcPath(100, 100, rad, a.a0, a.a1)}"/>`).join("")
      : `<circle class="hyb-pt" cx="100" cy="100" r="${rad}"/>${g.frac ? `<path class="hyb-pf hyb-pf-${g.r.state}" d="${arcPath(100, 100, rad, 0, g.frac * TAU)}"/>` : ""}`;
    const tick = g.target == null ? "" : (() => { const [a, b] = [polarToXY(100, 100, rad - 9, g.target * TAU), polarToXY(100, 100, rad + 9, g.target * TAU)]; return `<line class="hyb-tk" x1="${pathNum(a.x)}" y1="${pathNum(a.y)}" x2="${pathNum(b.x)}" y2="${pathNum(b.y)}"/>`; })();
    return arcs + tick;
  }).join("");
  const label = `Pulse: ${rings.length} of ${rows.length} figures on a 0 to 100 scale. ${rings.map((g) => g.text).join("; ")}.`;
  return `<figure class="hyb-pulse"><svg viewBox="0 0 200 200" role="img" aria-label="${esc(label)}" aria-describedby="hyb-rank-${view}">${body}</svg><figcaption>The Pulse: ${esc(rings.map((g) => g.r.n.label).join(", "))}, outermost first. The numbered list holds every figure.</figcaption></figure>`;
}

/** The quantile dotplot for a number with an interval: 20 dots, each one in twenty of the likely values. */
const HYB_Z20 = [-1.96, -1.44, -1.15, -0.935, -0.755, -0.598, -0.454, -0.319, -0.189, -0.063, 0.063, 0.189, 0.319, 0.454, 0.598, 0.755, 0.935, 1.15, 1.44, 1.96];
export function hybDots(r) {
  const iv = r.n.interval;
  const fmt = (v) => fmtMetric(r.def, v);
  const q = iv.quantiles ?? HYB_Z20.map((z) => (iv.lo + iv.hi) / 2 + (z * (iv.hi - iv.lo)) / 2.5631);
  const lo = Math.min(...q);
  const span = Math.max(Math.max(...q) - lo, 1e-9);
  const stack = Array(10).fill(0);
  const dots = q.map((v) => {
    const k = Math.min(9, Math.floor(((v - lo) / span) * 10));
    return { k, s: stack[k]++ };
  });
  const h = Math.max(...stack) * 12 + 24;
  const pct = `${Math.round((iv.level ?? 0.8) * 100)}%`;
  return `<figure class="hyb-dots"><figcaption>${esc(`Probably between ${fmt(iv.lo)} and ${fmt(iv.hi)} (about ${pct}).`)} The range describes the average, not any one session.</figcaption><svg viewBox="0 0 200 ${h}" role="img" aria-label="${esc(`Quantile dotplot: 20 dots, each one in twenty of the likely values; about ${pct} of them lie between ${fmt(iv.lo)} and ${fmt(iv.hi)}.`)}">${dots.map((d) => `<circle class="hyb-dot" cx="${pathNum(10 + (d.k + 0.5) * 18)}" cy="${h - 12 - d.s * 12}" r="5"/>`).join("")}<line class="hyb-axis" x1="4" y1="${h - 4}" x2="196" y2="${h - 4}"/></svg></figure>`;
}

/** The details level: the figures as a table (the prose's twin, from the same rows) and how each is worked out. */
function hybTwin(view, m, rows) {
  const id = `hyb-tw-${view}`;
  const tr = rows.map((r) => `<tr><th scope="row">${esc(r.n.label)}</th><td>${esc(r.n.display)}</td><td>${HYB_STATES[r.state].word}</td><td>${esc(r.good || "–")}</td><td>${esc(r.trend || "–")}</td><td>${r.cert.word}</td></tr>`).join("");
  const method = rows.filter((r) => r.def).map((r) => `<dt>${esc(r.n.label)}</dt><dd>${esc(r.def.definition)}<span>Formula: <code>${esc(r.def.formula)}</code></span><span>Source: ${esc(r.def.source)}</span></dd>`).join("");
  return `<section class="hyb-twin" aria-labelledby="${id}"><h2 class="hyb-h" id="${id}">Table and method</h2><div class="hyb-tbl" role="region" aria-labelledby="${id}" tabindex="0"><table><caption>${esc(m.label)}: the figures above, as a table</caption><thead><tr><th scope="col">Measure</th><th scope="col">Value</th><th scope="col">State</th><th scope="col">Good when</th><th scope="col">Trend</th><th scope="col">Certainty</th></tr></thead><tbody>${tr}</tbody></table></div>${method ? `<dl class="hyb-method">${method}</dl>` : ""}</section>`;
}

// ---------- the briefing ----------

/** Loading: hairlines the size of the finished page (no shimmer, no layout shift). */
const hybSkeleton = () => `<div class="hyb-skel" aria-busy="true"><span class="hyb-sk hyb-sk-a"></span><span class="hyb-sk hyb-sk-b"></span><span class="hyb-sk"></span><span class="hyb-sk"></span><p class="hyb-sk-note">Reading your history…</p></div>`;

/** What Wit suggests for this view, in words (Overview's own card carries its buttons, so it is not repeated there). */
function hybTodo(view, m) {
  if (view === "overview" || !m.actions.length) return "";
  const list = m.actions.slice(0, 2).map((a) => `${esc(a.what)} <span class="hyb-muted">(${esc(a.impact)})</span>`).join("; ");
  return `<p class="hyb-todo"><span class="hyb-kick">Suggested</span> ${list}.</p>`;
}

/**
 * A view as a briefing: the headline as its lede, the verdict and its evidence, then every figure as
 * a numbered sentence, most pressing first, with the open "Why?" under its sentence; then what Wit
 * suggests, the view's own extras, the table-and-method twin and the details control.
 */
function hybPresent(view, m, ctx) {
  if (m.loading) return hybSkeleton();
  const rows = m.keyNumbers.map((n) => hybRow(n, byId(ctx.defs, n.id)));
  const ranked = hybRank(rows);
  const v = hybVerdict(m.keyNumbers, ctx.defs);
  const openRow = rows.find((r) => r.n.open);
  const whyHere = (r) => (r === openRow ? `<div class="hyb-l3">${r.n.interval ? hybDots(r) : ""}${m.why.html}</div>` : "");
  const early = v.state === "none" ? `<svg class="hyb-progress" viewBox="0 0 200 6" role="img" aria-label="${v.have} of ${v.total} figures have data so far"><rect class="hyb-pg-track" x="0" y="2.5" width="200" height="1"/><rect class="hyb-pg" x="0" y="1" width="${pathNum((v.have / v.total) * 200)}" height="4"/></svg>` : "";
  const overview = view === "overview";
  return `${m.lens}<p class="headline hyb-lede" aria-live="polite">${esc(m.headline)}</p>
  <p class="hyb-verdict"><span class="hyb-kick">Assessment</span><span class="hyb-chip hyb-c-${v.state}">${hybGlyph(v.state)}${v.word}</span><span class="hyb-evidence">${hybEvidence(v)}</span></p>${early}
  ${m.coachLine ? `<p class="coach-line"><a href="#coach">${esc(m.coachLine)}</a></p>` : ""}
  <section class="hyb-l2" aria-labelledby="hyb-n-${view}"><h2 class="hyb-h" id="hyb-n-${view}">${overview ? "What needs you, most pressing first" : "The figures, most pressing first"}</h2>
    ${overview ? hybPulse(view, ranked) : ""}<ol class="hyb-rank" id="hyb-rank-${view}">${ranked.map((r) => hybItem(view, r, whyHere(r))).join("")}</ol>
  </section>
  ${m.why.html && !openRow ? `<div class="hyb-l3">${m.why.html}</div>` : ""}
  ${hybTodo(view, m)}
  ${m.extraHtml ? `<div class="hyb-extra">${cvFramed("hybrid", m)}</div>` : ""}
  ${m.details.open ? hybTwin(view, m, rows) : ""}
  ${m.details.toggle ? `<button type="button" class="hyb-more" id="hyb-more-${view}" data-act="details" aria-expanded="${m.details.open}" aria-controls="det-${view}">${m.details.open ? "Hide the details" : "Read the details: tables, charts and method"}</button>` : ""}
  <aside class="hyb-how" aria-label="How this briefing is written"><p>Written from Wit's figures for this view, most pressing first; a figure with no data says only that. Certainty: ●●● measured, ●●○ an estimate, ●○○ early, ○○○ no data yet.</p></aside>`;
}

// ---------- the margin index ----------

/** The view tabs as a quiet margin index: each view's name and the question it answers (its description). */
const hybNav = (views) =>
  views.map((v) => `<a href="#${v.key}" role="tab" id="tab-${v.key}" data-view="${v.key}" aria-controls="panel-${v.key}" aria-describedby="tab-q-${v.key}"><span class="hyb-ix-n">${esc(v.label)}</span><span class="hyb-ix-q" id="tab-q-${v.key}" aria-hidden="true">${esc(v.question)}</span></a>`).join("");

// ---------- Ask: matching a plain question to the data ----------

const HYB_STOP = new Set("a an the is are was were be been being am i im me my mine we our us you your it its this that these those there here of to in on at for and or but with by from as about into than then so do does did done can could should would will may might must has have had what whats which who how when where please tell give let lets just really very much many any some all get got lately recently now today week month so far rate number count better worse holding going doing look looking".split(" "));
const HYB_UP = new Set("up rise rises rising rose high higher increase increased increasing grew growing more expensive slow slower longer spike spiking climbing".split(" "));
const HYB_DOWN = new Set("down fall falls falling fell low lower decrease decreased decreasing drop dropped dropping less cheaper fast faster shorter shrinking".split(" "));
/** A word's stem for matching: plurals and -ing/-ed endings off (only past four letters). */
const hybStem = (w) => (w.length > 4 ? w.replace(/ies$/, "y").replace(/(ing|ed|es|s)$/, "") : w);
const hybStems = (s) => new Set(String(s).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(hybStem));

/** A question as plain lower-case words: accents, apostrophes and punctuation dropped. */
export function hybNorm(text) {
  return String(text ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/** Extra words for the key numbers, so plain questions find them ("spend" is the estimated cost). */
const HYB_SYN = {
  "cost.estimated": "cost spend spent spending money bill dollars price",
  "cost.perTask": "per task each task",
  "tokens.cacheHitRate": "cache caching cached",
  "model.avoidable": "avoidable overpowered waste wasted rightsizing oversized",
  "dora.deployFrequency": "deploys deployment release releases shipping",
  "dora.leadTime": "lead",
  "dora.changeFailureRate": "failure broke rollback revert hotfix",
  "ci.criticalPath": "ci pipeline build builds",
  "tests.failingShare": "failing failed",
  "coverage.lines": "coverage covered",
  "tests.flaky": "flaky flake flakes",
  "guardrails.ok": "guardrails",
  "hooks.p95": "latency p95",
  "hints.followed": "hints",
  "agents.runs": "agents subagents",
  "status.waiting": "waiting blocked",
  "health.score": "health healthy",
  "targets.met": "targets goals",
  "coach.promptScore": "prompting prompts",
  "router.wouldSave": "router",
  "discover.recommendations": "recommendations",
  "trials.open": "trials",
  "savings.developerHours": "savings saved",
};
/** The words that name each view's topic. */
const HYB_VIEW_WORDS = {
  overview: "overview overall things home",
  flow: "flow delivery deploy deploys deployment release ship shipping dora ci pipeline",
  quality: "quality test tests testing coverage flaky bug bugs guardrail guardrails",
  cost: "cost costs spend spending spent money token tokens budget price bill",
  practices: "practice practices tdd habit habits router",
  setup: "setup hook hooks skill skills agent agents subagent subagents tool tools config",
  coach: "coach coaching prompting prompt prompts",
  discover: "discover recommendation recommendations trial trials",
  improvements: "improvement improvements backlog experiment experiments saving savings",
  glossary: "glossary definition definitions term terms",
};
/** Hybrid's own terms, explained when asked: what the briefing's marks mean. */
export const HYB_TERMS = {
  verdict: { words: "verdict verdicts assessment", name: "Assessment", text: "The view's one-line judgement, never stronger than its evidence: On track needs two measured figures judged good; half the figures without data is Too early to say; figures with no band are Read in context." },
  certainty: { words: "certainty pips pip dots", name: "Certainty", text: "What a figure rests on: ●●● measured from your history, ●●○ an estimate, ●○○ early (still calibrating), ○○○ no data yet." },
  band: { words: "band bands threshold thresholds", name: "Band", text: "The good, needs-a-look and bad ranges a figure's definition gives it. A figure without one is read in context, never called good or bad." },
  trend: { words: "trend trends slope slopes", name: "Trend", text: "How a figure moved: the mean of the later half of its series against the earlier half. Within 5% either way counts as steady." },
  pulse: { words: "pulse radial rings", name: "The Pulse", text: "Overview's figure: up to three of its numbers on a 0 to 100 scale, a tick at each target. The numbered list beside it holds every figure." },
  briefing: { words: "briefing brief", name: "The briefing", text: "This page: sentences written from Wit's figures for the view, most pressing first. A figure with no data says only that." },
  ask: { words: "ask asking question questions answer answers", name: "Ask", text: "Questions are matched to Wit's figures, views and definitions on this machine; nothing leaves it. A question that matches nothing is said to be unanswerable, never guessed at." },
};
const HYB_PRODUCTS = { claude: "claude-code", codex: "codex", gemini: "gemini-cli", aider: "aider", copilot: "copilot", cursor: "cursor", windsurf: "windsurf" };
const HYB_KEY_IDS = new Set(Object.values(KEY_NUMBERS).flat().map((k) => k.id));

const hybTopic = (words) => words.filter((w) => !HYB_STOP.has(w) && !HYB_UP.has(w) && !HYB_DOWN.has(w)).map(hybStem);
/** The metric a question names best: shared words with its name, id and synonyms; synonyms and key numbers win ties. */
function hybMetricOf(stems, defs) {
  let best = null;
  for (const d of defs) {
    const own = hybStems(`${d.name} ${d.id}`);
    const syn = hybStems(HYB_SYN[d.id] ?? "");
    const hits = stems.filter((s) => own.has(s) || syn.has(s)).length;
    if (!hits) continue;
    const score = hits + (stems.some((s) => syn.has(s)) ? 0.5 : 0) + (HYB_KEY_IDS.has(d.id) ? 0.25 : 0);
    if (!best || score > best.score) best = { id: d.id, score, hits };
  }
  return best;
}
const hybBestOf = (table, stems) => {
  let best = null;
  for (const [k, words] of Object.entries(table)) {
    const set = hybStems(words);
    const hits = stems.filter((s) => set.has(s)).length;
    if (hits && (!best || hits > best.hits)) best = { k, hits };
  }
  return best?.k ?? null;
};
const hybViewOf = (stems) => hybBestOf(HYB_VIEW_WORDS, stems);
const hybTermOf = (stems) => hybBestOf(Object.fromEntries(Object.entries(HYB_TERMS).map(([k, t]) => [k, t.words])), stems);
/** The direction a question asks about: "up" (rising, higher, slower, dearer), "down", or null. */
const hybDir = (words) => (words.some((w) => HYB_UP.has(w)) ? "up" : words.some((w) => HYB_DOWN.has(w)) ? "down" : null);

/** Edit distance between two words (insertions, deletions, substitutions). */
export function hybDistance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
/** The nearest things to a question nothing matched: metrics, then views, with a word one typo away (two in a long word). */
function hybNear(stems, defs) {
  const typed = stems.filter((s) => s.length >= 5);
  if (!typed.length) return [];
  const close = (words) => [...hybStems(words)].some((w) => typed.some((s) => hybDistance(s, w) <= (s.length >= 7 ? 2 : 1)));
  const metrics = defs.filter((d) => HYB_KEY_IDS.has(d.id) && close(`${d.name} ${HYB_SYN[d.id] ?? ""}`)).slice(0, 3).map((d) => ({ view: d.view, metric: d.id }));
  const views = Object.entries(HYB_VIEW_WORDS).filter(([k, w]) => close(w) && !metrics.some((m) => m.view === k)).slice(0, 2).map(([k]) => ({ view: k }));
  return [...metrics, ...views];
}

/**
 * What a question asks, by plain rules over its words (no model, nothing leaves the machine):
 * show, compare, explain, why, changed, fix, needs, a metric, a view, or none (with the nearest
 * metrics and views). Null for an empty question.
 */
export function hybIntent(text, defs = []) {
  const q = hybNorm(text);
  if (!q) return null;
  const words = q.split(" ");
  const stems = hybTopic(words);
  const metric = hybMetricOf(stems, defs);
  const view = hybViewOf(stems);
  if (/^(show|open|go to|goto|take me to|jump to|bring up)\b/.test(q) && (view || metric)) return { kind: "show", view: view ?? byId(defs, metric.id).view };
  if (/\b(compare|comparison|vs|versus)\b/.test(q)) return { kind: "compare", products: [...new Set(words.map((w) => HYB_PRODUCTS[w]).filter(Boolean))] };
  const term = hybTermOf(stems);
  if (/^(explain|define|definition of|meaning of|what does .+ mean|what do .+ mean)\b/.test(q)) {
    if (term) return { kind: "explain", term };
    if (metric) return { kind: "explain", metric: metric.id };
    if (view) return { kind: "explain", view };
    return { kind: "none", near: hybNear(stems, defs) };
  }
  if (/^(why|how come)\b|\bwhats? (is )?(driving|behind|causing)\b/.test(q)) return { kind: "why", metric: metric?.id ?? null, view, dir: hybDir(words) };
  if (/\b(what (has )?changed|whats changed|whats new|what is new|anything new|changes)\b/.test(q)) return { kind: "changed" };
  if (/\b(fix|next step|next steps|whats next|what next|should i|to do|todo|improve|recommend|prioriti[sz]e|priority|start with|where to start)\b/.test(q)) return { kind: "fix" };
  if (/\b(needs? (me|my|attention|you)|attention|urgent|wrong|waiting on me|brief me|summary|summari[sz]e|how are things|status|what matters)\b/.test(q)) return { kind: "needs" };
  if (/^(what is|whats|what are)\b/.test(q) && term) return { kind: "explain", term };
  if (metric && (metric.hits >= 2 || !view)) return { kind: "metric", metric: metric.id };
  if (view) return { kind: "view", view };
  return { kind: "none", near: hybNear(stems, defs) };
}

// ---------- Ask: answering from the data ----------

const hybViewLabel = (k) => VIEWS.find((v) => v.key === k).label;
/** Whether the page has read every tool a view needs (Ask answers only from what it has read). */
const hybLoaded = (view, data) => VIEWS.find((v) => v.key === view).tools.every((t) => data[t] !== undefined);
/** A view's model from the data Ask was given, or null when the page has not read that view yet. */
const hybModelFor = (view, ctx) => (hybLoaded(view, ctx.data) ? viewModel(view, ctx.data, { defs: ctx.defs, product: ctx.product, canApply: ctx.canApply, discover: ctx.discover }) : null);
const hybRowsOf = (m, defs) => m.keyNumbers.map((n) => hybRow(n, byId(defs, n.id)));

/** A link that opens a view (at a metric's "Why?") and keeps the page's scope; mount turns the click into page.go. */
const hybGo = (view, metric, text, cls = "hyb-alink", extra = "") => `<a class="${cls}" href="${esc(toHash({ view, metric }))}" data-hyb-view="${view}"${metric ? ` data-hyb-metric="${esc(metric)}"` : ""}${extra}>${text}</a>`;
/** An answer's figure: the number opens its view at its "Why?", ⓘ its definition. */
const hybAnswerFig = (view) => (r, text) => `${hybGo(view, r.n.id, `${esc(text)}<span class="sr"> (why? opens ${esc(hybViewLabel(view))})</span>`, "hyb-afig")}<button type="button" class="info" data-act="info" data-metric="${esc(r.n.id)}" aria-haspopup="dialog" aria-label="${esc(`What is ${r.n.label}?`)}">ⓘ</button>`;
const hybSay = (view, r) => hybSentence(r, hybAnswerFig(view)).html;
/** An answer: its lede (the sentence a screen reader hears), the rest, and the evidence it rests on. */
const hybA = (lede, rest, evidence) => ({ answer: `<p class="hyb-a-lede">${lede}</p>${rest}`, evidence });
const hybList = (items) => (items.length ? `<ul class="hyb-a-list">${items.map((i) => `<li>${i}</li>`).join("")}</ul>` : "");

/** The plain "not read yet" answer: Ask never answers from data the page does not have. */
const hybNotRead = (view) => hybA(`I haven't read ${esc(hybViewLabel(view))} in this session yet, so I can't answer that from it.`, `<p>Open ${hybGo(view, null, esc(hybViewLabel(view)))} and ask again: the answer will come from its figures.</p>`, [{ view }]);

/** A view in a paragraph: its headline, its assessment, and each figure's sentence, most pressing first. */
function hybViewAnswer(view, ctx) {
  if (view === "glossary") return hybA(`The Glossary defines all ${ctx.defs.length} figures Wit shows.`, `<p>Ask “explain” and a figure's name for one of them, or open ${hybGo("glossary", null, "the Glossary")}.</p>`, [{ view }]);
  const m = hybModelFor(view, ctx);
  if (!m) return hybNotRead(view);
  const v = hybVerdict(m.keyNumbers, ctx.defs);
  return hybA(esc(m.headline), `<p><span class="hyb-kick">Assessment</span>${esc(v.word)}: ${esc(hybEvidence(v))}.</p>${hybList(hybRank(hybRowsOf(m, ctx.defs)).map((r) => hybSay(view, r)))}`, [{ view }]);
}

/** One metric's row from its view's model, or why there is none: not a key number, or not read yet. */
function hybMetricRow(id, ctx) {
  const def = byId(ctx.defs, id);
  const m = hybModelFor(def.view, ctx);
  if (!m) return { def, unread: true };
  const n = m.keyNumbers.find((k) => k.id === id);
  return { def, row: n ? hybRow(n, def) : null };
}

/** The rows behind a figure, where the data breaks it down: by model and kind of task, CI stages, test groups, weeks. */
const hybCostBy = (d) => {
  const t = d.wit_tasks;
  const total = t.totals.cost;
  const models = [...(t.byModel ?? [])].sort((a, b) => b.cost - a.cost).slice(0, 3).map((x) => `${esc(x.model)}: ${fmtMoney(x.cost)}${total ? ` (${fmtPct(x.cost / total)})` : ""}`);
  const kinds = [...(t.byCategory ?? [])].sort((a, b) => b.cost - a.cost).slice(0, 3).map((c) => `${esc(c.category)} tasks: ${fmtMoney(c.cost)} over ${fmtNum(c.tasks)} task${c.tasks === 1 ? "" : "s"}`);
  return [...models.map((x) => `By model, ${x}`), ...kinds, ...(t.totals.avoidable ? [`${fmtMoney(t.totals.avoidable)} of it Wit counts as avoidable on a cheaper model (an estimate)`] : [])];
};
const hybWeeks = (d, f) => d.wit_dora.weeks.map((w) => `Week of ${fmtDate(w.week)}: ${f(w)}`);
export const HYB_DRIVERS = {
  "cost.estimated": hybCostBy,
  "cost.perTask": hybCostBy,
  "model.avoidable": (d) => (d.wit_tasks.overpowered ?? []).slice(0, 3).map((o) => `“${esc(o.prompt.length > 70 ? `${o.prompt.slice(0, 69)}…` : o.prompt)}” on ${esc(o.model)}: ${fmtMoney(o.cost)}, about ${fmtMoney(o.saving)} avoidable`),
  "ci.criticalPath": (d) => (d.wit_ci.bottlenecks ?? []).slice(0, 3).map((b) => `${esc(b.stage)}: ${fmtPct(b.shareOfCriticalPath)} of the critical path, ${fmtNum(b.minutesPerWeek)} min a week, ${esc(b.trend)}`),
  "tests.failingShare": (d) => (d.wit_tests.pyramid?.children ?? []).filter((c) => c.failed).map((c) => `${esc(c.label ?? c.key)}: ${fmtNum(c.failed)} failing of ${fmtNum(c.tests)}`),
  "dora.deployFrequency": (d) => hybWeeks(d, (w) => `${fmtNum(w.deploys)} deploy${w.deploys === 1 ? "" : "s"}`),
  "dora.changeFailureRate": (d) => hybWeeks(d, (w) => `${fmtNum(w.failed)} of ${fmtNum(w.deploys)} deploys needed a fix`),
  "dora.leadTime": (d) => hybWeeks(d, (w) => (w.leadP50 == null ? "no deploys" : `median lead time ${fmtMs(w.leadP50)}`)),
};

/** A figure's answer: its sentence, its definition; for "why", whether it moved the way asked, its breakdown, related figures and the suggested fix. */
function hybFigureAnswer(id, ctx, why, dir) {
  const { def, row, unread } = hybMetricRow(id, ctx);
  if (unread) return hybNotRead(def.view);
  if (!row) return hybExplain(def, ctx);
  const view = def.view;
  const parts = [`<p>${esc(def.short)}</p>`];
  if (why) {
    const t = row.n.trend;
    if (dir && (!t || t.dir !== dir)) parts.push(`<p>By Wit's measure it is not ${dir}: ${t ? (t.dir === "flat" ? "it has held steady" : `it ${HYB_MOVED[t.dir]} ${esc(pctText(t.pct))}`) : "it has no trend in this range"}.</p>`);
    const drivers = HYB_DRIVERS[id] ? HYB_DRIVERS[id](ctx.data) : [];
    parts.push(drivers.length ? `<p>What the data breaks it into:</p>${hybList(drivers)}` : "<p>Wit has no breakdown of it beyond its chart.</p>");
    const related = def.related.map((r) => byId(ctx.defs, r)).filter((r) => r && HYB_KEY_IDS.has(r.id)).map((r) => hybMetricRow(r.id, ctx)).filter((x) => x.row && x.row.state !== "none");
    if (related.length) parts.push(`<p>Related: ${related.map((x) => hybSay(x.def.view, x.row)).join(" ")}</p>`);
    const fix = actionFor(ctx.data.wit_actions, id);
    if (fix) parts.push(`<p><span class="hyb-kick">Suggested</span>${esc(fix.what)} (${esc(fix.impact.text)}).</p>`);
  }
  parts.push(`<p>Its chart is under ${hybGo(view, id, `Why? on ${esc(hybViewLabel(view))}`)}.</p>`);
  return hybA(hybSay(view, row), parts.join(""), [{ view, metric: id }]);
}

/** A definition: Wit's registry entry, and the figure's value when the page has it. */
function hybExplain(def, ctx) {
  const better = def.direction === "neutral" ? "read in context" : `${def.direction} is better`;
  const r = HYB_KEY_IDS.has(def.id) ? hybMetricRow(def.id, ctx) : {};
  const now = r.row && r.row.state !== "none" ? `<p>Now: ${hybSay(def.view, r.row)}</p>` : "";
  return hybA(`<b>${esc(def.name)}</b>: ${esc(def.definition)}`, `<p>Formula: <code>${esc(def.formula)}</code>. Source: ${esc(def.source)}. ${esc(better[0].toUpperCase() + better.slice(1))}.</p>${now}`, [{ view: "glossary", metric: def.id }, ...(HYB_KEY_IDS.has(def.id) ? [{ view: def.view, metric: def.id }] : [])]);
}

const HYB_NEEDS_SHOWN = 6;
/** What needs the reader, across every view the page has read: what waits on them, then each figure that is bad or needs a look. */
function hybNeeds(ctx) {
  const read = VIEWS.filter((v) => v.key !== "glossary" && hybLoaded(v.key, ctx.data));
  const flagged = read.flatMap((v) => hybRowsOf(viewModel(v.key, ctx.data, { defs: ctx.defs, product: ctx.product }), ctx.defs).filter((r) => hybNeed(r) < 2).map((r) => ({ view: v.key, r })))
    .filter((x, i, all) => all.findIndex((y) => y.r.n.id === x.r.n.id) === i);
  flagged.sort((a, b) => hybNeed(a.r) - hybNeed(b.r));
  const waiting = ctx.data.wit_status?.waiting ?? [];
  const unread = VIEWS.filter((v) => v.key !== "glossary" && !read.includes(v)).map((v) => v.label);
  const lede = [waiting.length ? `${waiting.length} thing${waiting.length === 1 ? "" : "s"} wait${waiting.length === 1 ? "s" : ""} on you` : "", flagged.length ? `${flagged.length} figure${flagged.length === 1 ? "" : "s"} ${flagged.length === 1 ? "needs" : "need"} you${flagged.length > HYB_NEEDS_SHOWN ? ` (the ${HYB_NEEDS_SHOWN} most pressing below)` : ""}` : ""].filter(Boolean).join(", and ");
  const wait = waiting.map((w) => `${esc(ASK_LABEL[w.kind] ?? w.kind)}: ${esc(w.label ?? "waiting for you")}${w.title ? ` (in ${esc(w.title)})` : ""}`);
  const rest = `${hybList([...wait, ...flagged.slice(0, HYB_NEEDS_SHOWN).map((x) => `${esc(hybViewLabel(x.view))}: ${hybSay(x.view, x.r)}`)])}${unread.length ? `<p class="hyb-muted">Not read yet in this session, so not counted: ${esc(unread.join(", "))}.</p>` : ""}`;
  const evidence = [...(waiting.length ? [{ view: "overview", metric: "status.waiting" }] : []), ...flagged.slice(0, HYB_NEEDS_SHOWN).map((x) => ({ view: x.view, metric: x.r.n.id }))];
  return hybA(lede ? `${lede}.` : "Nothing Wit has read needs you: nothing waits on you, and no figure is bad or needs a look.", rest, evidence);
}

/** What to fix first: Wit's suggested actions, its next ones first, then by score; and the backlog's top improvement. */
function hybFix(ctx) {
  const d = ctx.data.wit_actions;
  if (d === undefined) return hybNotRead("improvements");
  const open = d.actions.filter((a) => a.status === "suggested");
  const next = d.next.map((id) => open.find((a) => a.id === id)).filter(Boolean);
  const list = [...new Set([...next, ...[...open].sort((a, b) => b.score - a.score)])].slice(0, 3);
  const top = ctx.data.wit_improvements?.backlog.ranked[0];
  const backlog = top ? `<p>The improvement backlog's first item is “${esc(top.title)}” (score ${Math.round(top.score)}${top.minutesPerWeek ? `, about ${fmtNum(top.minutesPerWeek)} min a week` : ""}).</p>` : "";
  const evidence = [{ view: "improvements" }, ...list.flatMap((a) => a.metrics.slice(0, 1).map((id) => byId(ctx.defs, id)).filter(Boolean).map((def) => ({ view: def.view, metric: def.id })))];
  if (!list.length) return hybA(top ? `No suggested action is open; the backlog's first item is “${esc(top.title)}”.` : "Wit has no suggested change right now.", top ? "" : "<p>Suggestions appear as Wit sees slow hooks, unused skills, costly agents or CI bottlenecks.</p>", evidence);
  const a = list[0];
  return hybA(`Start with “${esc(a.what)}”: it ${esc(a.impact.text)}, ${Math.round(a.confidence * 100)}% sure.`, `<p>${esc(a.why)}</p>${list.length > 1 ? `<p>Then:</p>${hybList(list.slice(1).map((x) => `${esc(x.what)} (${esc(x.impact.text)})`))}` : ""}${backlog}`, evidence);
}

const HYB_CHANGE = { added: "Added", updated: "Updated", removed: "Removed", "first-use": "First used", tuned: "Tuned", "practice-on": "Practice on" };
/** What changed: the toolset's newest changes (Setup's), and the figures that moved most among the views read. */
function hybChanged(ctx) {
  const ev = ctx.data.wit_what_changed;
  const moved = VIEWS.filter((v) => v.key !== "glossary" && hybLoaded(v.key, ctx.data))
    .flatMap((v) => hybRowsOf(viewModel(v.key, ctx.data, { defs: ctx.defs, product: ctx.product }), ctx.defs).filter((r) => r.n.trend && r.n.trend.dir !== "flat").map((r) => ({ view: v.key, r })))
    .sort((a, b) => Math.abs(b.r.n.trend.pct) - Math.abs(a.r.n.trend.pct))
    .slice(0, 4);
  if (!ev && !moved.length) return hybNotRead("setup");
  const events = ev ? ev.events.slice(0, 5).map((e) => `${esc(HYB_CHANGE[e.kind] ?? e.kind)} ${esc(e.label)} <span class="hyb-muted">${esc(fmtDate(e.at))}</span>`) : [];
  const lede = ev ? (ev.total ? `${ev.total} change${ev.total === 1 ? "" : "s"} to the toolset are recorded; the newest first.` : "No change to the toolset is recorded yet.") : "I haven't read the toolset's history (Setup) yet; these figures moved most.";
  const figs = moved.length ? `<p>Figures that moved most:</p>${hybList(moved.map((x) => `${esc(hybViewLabel(x.view))}: ${hybSay(x.view, x.r)}`))}` : "";
  return hybA(lede, `${hybList(events)}${figs}`, [...(ev ? [{ view: "setup" }] : []), ...moved.map((x) => ({ view: x.view, metric: x.r.n.id }))]);
}

/** Products side by side from Wit's per-product activity: only what it recorded, an unrecorded one says so. */
function hybCompare(families, ctx) {
  const d = ctx.data.wit_products;
  if (d === undefined) return hybNotRead("setup");
  const all = d?.products ?? [];
  if (!all.length) return hybA("Wit has no AI product activity recorded in this range, so there is nothing to compare.", "", [{ view: "setup" }]);
  const pick = families.length ? families : all.filter((p) => p.sessions > 0).map((p) => p.family);
  const lines = pick.map((f) => {
    const p = all.find((x) => x.family === f);
    if (!p || !p.sessions) return `${esc(p?.label ?? f)}: no sessions in this range.`;
    return `${esc(p.label)}: ${fmtNum(p.sessions)} session${p.sessions === 1 ? "" : "s"}, ${fmtNum(p.prompts)} prompt${p.prompts === 1 ? "" : "s"}, ${p.tokens == null ? "tokens not recorded" : `${fmtNum(p.tokens)} tokens`}, ${esc(honestCost(p))}.`;
  });
  return hybA(lines.length > 1 ? "Side by side, from what Wit recorded in this range:" : "From what Wit recorded in this range:", `${hybList(lines)}<p class="hyb-muted">Counts only, not a verdict: compare them properly from the scope bar's Compare.</p>`, [{ view: "setup" }, { view: "cost" }]);
}

/** A question nothing matched: said plainly, with the nearest figures and views, never a guess. */
function hybUnanswerable(text, near, ctx) {
  const links = near.map((e) => hybGo(e.view, e.metric ?? null, esc(e.metric ? `${byId(ctx.defs, e.metric).name} (${hybViewLabel(e.view)})` : hybViewLabel(e.view))));
  return hybA(`I can't answer “${esc(text)}” from your data.`, `<p>Wit answers only from the figures it measures here, so it won't guess.${links.length ? ` Nearest: ${links.join(", ")}.` : ""}</p><p class="hyb-muted">Try: what needs me? · why is cost up? · what should I fix first? · what changed? · is quality holding? · compare claude and codex · explain cache hit rate · show me flow.</p>`, near);
}

/** Ask: a plain question answered from the data the page has read, or null for an empty one. */
export function hybAsk(text, ctx) {
  const c = { ...ctx, defs: ctx.defs ?? [], data: ctx.data ?? {} };
  const i = hybIntent(text, c.defs);
  if (!i) return null;
  if (i.kind === "show") return hybA(`Opening ${esc(hybViewLabel(i.view))}: ${esc(VIEWS.find((v) => v.key === i.view).question)}`, `<p>${hybGo(i.view, null, `Open ${esc(hybViewLabel(i.view))}`, "hyb-alink hyb-open", " data-hyb-auto")}</p>`, [{ view: i.view }]);
  if (i.kind === "compare") return hybCompare(i.products, c);
  if (i.kind === "explain" && i.term) return hybA(`<b>${esc(HYB_TERMS[i.term].name)}</b>: ${esc(HYB_TERMS[i.term].text)}`, "", []);
  if (i.kind === "explain" && i.metric) return hybExplain(byId(c.defs, i.metric), c);
  if (i.kind === "explain") return hybA(`<b>${esc(hybViewLabel(i.view))}</b> answers “${esc(VIEWS.find((v) => v.key === i.view).question)}”`, `<p>${hybGo(i.view, null, `Open ${esc(hybViewLabel(i.view))}`)}</p>`, [{ view: i.view }]);
  if (i.kind === "why" && i.metric) return hybFigureAnswer(i.metric, c, true, i.dir);
  if (i.kind === "why" && i.view) return hybViewAnswer(i.view, c);
  if (i.kind === "metric") return hybFigureAnswer(i.metric, c, false, null);
  if (i.kind === "view") return hybViewAnswer(i.view, c);
  if (i.kind === "changed") return hybChanged(c);
  if (i.kind === "fix") return hybFix(c);
  if (i.kind === "needs") return hybNeeds(c);
  return hybUnanswerable(String(text).trim(), i.near ?? [], c);
}

// ---------- the Ask slot: the bar and the answers, newest first ----------

/** How many answers show in full; older ones fold under a disclosure. */
export const HYB_SHOWN = 3;
/** Questions to try, by view: one that fits the view, then the general ones. */
const HYB_TRY = { flow: "why is ci slow?", quality: "is quality holding?", cost: "why is cost up?", practices: "explain practices on", setup: "compare claude and codex", coach: "explain prompt score", discover: "what should I fix first?", improvements: "what changed?" };

const hybEvidenceLinks = (a, defs) => (a.evidence.length ? ` · Evidence: ${a.evidence.map((e) => hybGo(e.view, e.metric ?? null, esc(`${hybViewLabel(e.view)}${e.metric ? ` › ${byId(defs, e.metric)?.name ?? e.metric}` : ""}`))).join(", ")}` : "");
function hybAnswerItem(a, i, defs) {
  return `<li class="hyb-a${i === 0 ? " hyb-a-top" : ""}" data-hyb-at="${esc(a.at)}"><article class="hyb-a-art" aria-labelledby="hyb-aq-${i}"><h3 class="hyb-aq" id="hyb-aq-${i}"><span class="hyb-kick">You asked</span>“${esc(a.q)}”</h3><div class="hyb-ab">${a.answer}</div><p class="hyb-src">Answered from your data · nothing leaves this machine${hybEvidenceLinks(a, defs)}</p></article></li>`;
}
/** The answers, newest first: the newest few in full (the first as a lede), the rest folded. */
export function hybAnswers(answers, defs = []) {
  if (!answers.length) return "";
  const shown = answers.slice(0, HYB_SHOWN).map((a, i) => hybAnswerItem(a, i, defs)).join("");
  const older = answers.slice(HYB_SHOWN);
  return `<ol class="hyb-answers" aria-label="Answers, newest first">${shown}</ol>${older.length ? `<details class="hyb-older"><summary>${older.length} earlier answer${older.length === 1 ? "" : "s"}</summary><ol class="hyb-answers">${older.map((a, i) => hybAnswerItem(a, i + HYB_SHOWN, defs)).join("")}</ol></details>` : ""}`;
}

/** The #ask slot: the Ask bar (the page's one primary action), questions to try, and the answers. */
function hybAskSlot(ctx) {
  const tries = [...new Set(["what needs me?", HYB_TRY[ctx.view] ?? "why is cost up?", "what should I fix first?", "explain cache hit rate"])];
  return `<section class="hyb-ask" aria-labelledby="hyb-ask-h"><h2 class="hyb-h" id="hyb-ask-h">Ask the briefing</h2>
  <form class="hyb-askf" role="search" aria-label="Ask a question of your data" data-hyb-ask><label class="sr" for="hyb-q">Your question</label><input id="hyb-q" name="q" type="text" autocomplete="off" spellcheck="false" maxlength="200" placeholder="Ask in plain words: why is cost up?" aria-describedby="hyb-ask-note"><button type="submit" class="hyb-go">Ask</button></form>
  <p class="hyb-ask-note" id="hyb-ask-note">Answered from your data · nothing leaves this machine. ⌘K asks too.</p>
  <p class="hyb-try"><span class="hyb-kick">Try</span>${tries.map((t) => `<button type="button" class="hyb-tq" data-hyb-q="${esc(t)}">${esc(t)}</button>`).join("")}</p>
  ${hybAnswers(ctx.answers ?? [], ctx.defs ?? [])}</section>`;
}

// ---------- mount: the page wiring while Hybrid is shown ----------

/** The newest answer in the slot: when it was asked, its lede (what is announced) and the view it opens, if any. */
function hybNewest(slot) {
  const li = slot.querySelector("[data-hyb-at]");
  if (!li) return null;
  const auto = li.querySelector("[data-hyb-auto]");
  return { at: li.getAttribute("data-hyb-at"), say: li.querySelector(".hyb-a-lede").textContent, view: auto ? auto.getAttribute("data-hyb-view") : null };
}

/**
 * Wires the page for Hybrid: the Ask bar and the questions to try ask through page.ask; answer and
 * evidence links open their view through page.go (keeping the scope); a new answer is announced
 * politely (and "show me" opens its view); below 1100 px a Contents button folds the index.
 * Returns the dispose that undoes all of it. A page without the dashboard's header and #ask slot gets nothing.
 */
function hybMount(doc, win, page) {
  const top = doc.querySelector(".top");
  const slot = top && doc.getElementById("ask");
  if (!slot) return () => {};
  const fold = doc.createElement("button");
  fold.type = "button";
  fold.id = "hyb-fold";
  fold.className = "hyb-fold-btn";
  fold.textContent = "Contents";
  fold.setAttribute("aria-controls", "tabbar");
  fold.setAttribute("aria-expanded", "false");
  top.classList.add("hyb-fold");
  top.querySelector(".brand").after(fold);
  const live = doc.createElement("p");
  live.className = "sr";
  live.id = "hyb-live";
  live.setAttribute("role", "status");
  live.setAttribute("aria-live", "polite");
  slot.after(live);
  const setFold = (open) => { top.classList.toggle("hyb-open", open); fold.setAttribute("aria-expanded", String(open)); };
  let seen = null;
  const check = () => {
    const n = hybNewest(slot);
    const at = n ? n.at : null;
    if (at === seen) return;
    seen = at;
    if (!n) return;
    live.textContent = `Answer: ${n.say}`;
    if (n.view) page.go({ view: n.view, metric: null, details: false });
  };
  const obs = new win.MutationObserver(check);
  obs.observe(slot, { childList: true, subtree: true });
  const onSubmit = (e) => {
    const f = e.target.closest("form[data-hyb-ask]");
    if (!f) return;
    e.preventDefault();
    const input = f.querySelector("input");
    const q = input.value.trim();
    if (!q) return input.focus();
    input.value = "";
    page.ask(q);
  };
  const onClick = (e) => {
    const t = e.target;
    const q = t.closest("[data-hyb-q]");
    if (q) return page.ask(q.getAttribute("data-hyb-q"));
    const a = t.closest("a[data-hyb-view]");
    if (a) {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      return page.go({ view: a.getAttribute("data-hyb-view"), metric: a.getAttribute("data-hyb-metric"), details: false });
    }
    if (t.closest("#hyb-fold")) return setFold(!top.classList.contains("hyb-open"));
    if (t.closest("#tabbar a")) setFold(false);
  };
  doc.addEventListener("submit", onSubmit);
  doc.addEventListener("click", onClick);
  return () => {
    doc.removeEventListener("submit", onSubmit);
    doc.removeEventListener("click", onClick);
    obs.disconnect();
    fold.remove();
    live.remove();
    top.classList.remove("hyb-fold", "hyb-open");
  };
}

// ---------- tokens and stylesheet ----------

/** Warm paper and ink-black paper, one accent (vermilion); every pair's contrast is computed in test/paradigm-hybrid.test.ts. */
const HYB_SERIF = '"Iowan Old Style","Charter","Sitka Text","Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif';
const HYB_TOKENS = {
  light: {
    "--bg": "#f7f2e8", "--surface": "#fcf9f2", "--ink": "#1f1b16", "--ink-2": "#3d362d", "--muted": "#5e5549", "--line": "#ddd3c1",
    "--hyb-rule": "#8a7f6e", "--hyb-accent": "#a3301d", "--new": "#a3301d", "--new-bg": "#f6e0d6",
    "--ok": "#2e6232", "--ok-bg": "#e4ead6", "--part": "#7a5200", "--part-bg": "#f3e6c6", "--miss": "#a3301d", "--miss-bg": "#f6e0d6",
    "--code-bg": "#efe8da", "--run": "#2b4f86", "--run-bg": "#e3e8f0",
    "--display": HYB_SERIF, "--body": HYB_SERIF,
  },
  dark: {
    "--bg": "#131210", "--surface": "#1b1916", "--ink": "#ede6d8", "--ink-2": "#d5cdbd", "--muted": "#aaa090", "--line": "#36312a",
    "--hyb-rule": "#80776a", "--hyb-accent": "#f08a6c", "--new": "#f08a6c", "--new-bg": "#35201a",
    "--ok": "#9cc98e", "--ok-bg": "#1f2a1b", "--part": "#e3b75e", "--part-bg": "#2e2614", "--miss": "#f08a6c", "--miss-bg": "#35201a",
    "--code-bg": "#26231f", "--run": "#9db9e8", "--run-bg": "#1c2433",
    "--display": HYB_SERIF, "--body": HYB_SERIF,
  },
};

const H = ':root[data-paradigm="hybrid"]';
const HYB_CAPS = "font-variant-caps:all-small-caps;letter-spacing:.09em";
/** The stylesheet. Every selector is scoped; motion lives only under prefers-reduced-motion: no-preference. */
const HYB_CSS = `
${H} body{font-size:18px;line-height:1.6;font-kerning:normal;text-rendering:optimizeLegibility;-webkit-font-smoothing:antialiased}
${H} ::selection{background:var(--new-bg)}
${H} :focus-visible{outline:2px solid var(--hyb-accent);outline-offset:3px}
${H} .wrap{gap:34px;padding-block:40px 96px}
${H} #main a:not(.btn):not(.chip){color:inherit;text-decoration:underline;text-decoration-color:var(--hyb-rule);text-decoration-thickness:1px;text-underline-offset:4px}
${H} #main a:not(.btn):not(.chip):hover{text-decoration-color:var(--hyb-accent)}
${H} .top{background:var(--bg);border-bottom:0}
${H} .top-in{gap:10px 18px}
${H} .theme{margin-left:0}
${H} .brand{font:700 30px/1 var(--display);letter-spacing:-.02em;gap:10px}
${H} .top .btn, ${H} #main .btn, ${H} .hyb-fold-btn{background:none;border:0;border-radius:0;padding:4px 0;min-height:24px;font:500 15px var(--body);color:var(--ink-2);text-decoration:underline;text-decoration-color:var(--hyb-rule);text-underline-offset:4px;cursor:pointer;box-shadow:none}
${H} #main .btn.solid, ${H} #main .btn.primary{color:var(--hyb-accent);font-weight:700}
${H} #main .btn.danger{color:var(--hyb-accent)}
${H} .cmdk kbd{font:12px var(--mono);border:1px solid var(--hyb-rule);border-radius:3px;padding:0 4px;text-decoration:none}
${H} .views a{display:grid;gap:1px;padding:8px 0 8px 14px;border:0;border-left:1px solid var(--line);white-space:normal;color:var(--muted);text-decoration:none}
${H} .views a:hover .hyb-ix-n{color:var(--hyb-accent)}
${H} .views a[aria-selected="true"]{border-left:3px solid var(--hyb-accent);padding-left:12px}
${H} .views a[aria-selected="true"] .hyb-ix-n{color:var(--hyb-accent)}
${H} .hyb-ix-n{font:700 15px/1.25 var(--body);${HYB_CAPS};color:var(--ink)}
${H} .hyb-ix-q{font:italic 400 14px/1.35 var(--body);color:var(--muted)}
${H} .views a:focus-visible{outline-offset:2px}
${H} .vhead{gap:14px;padding-bottom:26px;border-bottom:1px solid var(--line)}
${H} .crumbs ol{font:700 14px var(--body);${HYB_CAPS};color:var(--hyb-accent)}
${H} .crumbs a{color:var(--hyb-accent)}
${H} .crumbs [aria-current]{color:var(--ink)}
${H} #tab-title{font:600 clamp(2.5rem,1.6rem + 2.8vw,3.75rem)/1.02 var(--display);letter-spacing:-.025em}
${H} .lede{font:italic 400 clamp(1.15rem,1rem + .5vw,1.45rem)/1.4 var(--display);color:var(--ink-2);max-width:38ch}
${H} .scopebar{margin-top:6px;padding-top:12px;border-top:1px solid var(--line);gap:6px 18px;font:15px var(--body);color:var(--muted)}
${H} .scopebar .proj{font:15px var(--body);color:var(--muted)}
${H} .scopebar select, ${H} .proj select{border:0;border-bottom:1px solid var(--hyb-rule);border-radius:0;background:transparent;padding:2px 0;font:15px var(--body);color:var(--ink)}
${H} .seg{border:0;background:none;border-radius:0;gap:4px;overflow:visible}
${H} .seg button, ${H} .bar .seg button{padding:2px 5px;min-height:24px;font:500 15px var(--body);color:var(--muted);background:none}
${H} .seg button[aria-pressed="true"], ${H} .seg button[aria-checked="true"]{background:none;color:var(--ink);font-weight:700;text-decoration:underline;text-decoration-color:var(--hyb-accent);text-decoration-thickness:2px;text-underline-offset:6px}
${H} .scope button{background:none;border:1px solid var(--hyb-rule);font:14px var(--body)}
${H} .stamp{font:italic 14px var(--body);color:var(--muted)}
${H} .summary{gap:0}
${H} .hyb-brief{display:flex;flex-direction:column;gap:26px}
${H} .hyb-kick{font:700 14px var(--body);font-style:normal;${HYB_CAPS};color:var(--hyb-accent);margin-right:10px}
${H} .hyb-muted{color:var(--muted)}
${H} .hyb-h{display:flex;align-items:center;gap:14px;font:700 14px var(--body);${HYB_CAPS};color:var(--muted)}
${H} .hyb-h::after{content:"";flex:1;border-top:1px solid var(--line)}
${H} .hyb-lede{font:400 clamp(1.5rem,1.2rem + .9vw,1.9rem)/1.36 var(--display);letter-spacing:-.006em;max-width:34ch;text-wrap:pretty}
${H} .hyb-lede::first-letter{initial-letter:2;-webkit-initial-letter:2;color:var(--hyb-accent);font-weight:700;margin-right:.1em}
${H} .lens-note{border-left:2px solid var(--hyb-rule);font-style:italic}
${H} .hyb-verdict{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline;max-width:none;padding-block:10px;border-block:1px solid var(--line);font:15.5px var(--body);color:var(--muted)}
${H} .hyb-chip{display:inline-flex;gap:6px;align-items:center;font:700 16px var(--body);${HYB_CAPS};color:var(--ink)}
${H} .hyb-c-bad{color:var(--hyb-accent)}
${H} .hyb-g{flex:none;fill:currentColor;stroke:currentColor}
${H} .hyb-progress{display:block;width:min(260px,100%);height:6px}
${H} .hyb-pg-track{fill:var(--hyb-rule)}
${H} .hyb-pg{fill:var(--ink)}
${H} .coach-line a{font:italic 17px var(--body);color:var(--ink-2)}
${H} .hyb-l2{display:block}
${H} .hyb-l2>.hyb-h{margin-bottom:22px}
${H} .hyb-l2::after{content:"";display:block;clear:both}
${H} .hyb-rank{list-style:none;margin:0;padding:0;counter-reset:hyb;display:flex;flex-direction:column;gap:24px}
${H} .hyb-item{counter-increment:hyb;position:relative;padding-left:2.7rem;display:flex;flex-direction:column;gap:6px}
${H} .hyb-item::before{content:counter(hyb);position:absolute;left:0;top:-.05em;font:400 2.1rem/1 var(--display);font-variant-numeric:oldstyle-nums;color:var(--hyb-rule)}
${H} .hyb-item.s-bad::before{color:var(--hyb-accent)}
${H} .hyb-say{font:400 19.5px/1.62 var(--body);max-width:60ch;text-wrap:pretty}
${H} .hyb-mark-w{display:inline-flex;gap:5px;align-items:center;margin-right:6px;font:700 15px var(--body);${HYB_CAPS};color:var(--muted)}
${H} .s-bad .hyb-mark-w{color:var(--hyb-accent)}
${H} .s-warn .hyb-mark-w{color:var(--ink)}
${H} .hyb-fig{white-space:nowrap}
${H} .hyb-num{display:inline-flex;align-items:center;min-height:24px;padding:0 2px;margin:0;border:0;border-bottom:1.5px dotted var(--hyb-rule);border-radius:0;background:none;font:600 1.04em/1.2 var(--display);font-variant-numeric:lining-nums tabular-nums;color:var(--ink);cursor:pointer;vertical-align:baseline}
${H} .hyb-num:hover{border-bottom-color:var(--hyb-accent);border-bottom-style:solid}
${H} .hyb-num[aria-expanded="true"]{color:var(--hyb-accent);border-bottom:2px solid var(--hyb-accent)}
${H} .hyb-fig .info, ${H} .hyb-ab .info{position:static;display:inline-grid;place-items:center;width:24px;height:24px;margin:0 -7px 0 1px;padding:0;border:0;border-radius:50%;background:none;font:14px/1 var(--body);color:var(--muted);vertical-align:2px;cursor:pointer}
${H} .hyb-fig .info:hover, ${H} .hyb-ab .info:hover{color:var(--hyb-accent)}
${H} .hyb-slope{display:inline-block;margin-left:8px;vertical-align:-2px;overflow:visible}
${H} .hyb-slope line{stroke:var(--ink-2);stroke-width:1.5}
${H} .hyb-slope circle{fill:var(--ink-2)}
${H} .hyb-slope.t-bad .hyb-slope-end{fill:var(--hyb-accent)}
${H} .hyb-meta{display:flex;flex-wrap:wrap;gap:2px 16px;max-width:60ch;font:italic 15.5px/1.45 var(--body);color:var(--muted)}
${H} .hyb-cert{display:inline-flex;gap:6px;align-items:center;font-style:normal;${HYB_CAPS}}
${H} .hyb-pips{display:inline-flex;gap:3px}
${H} .hyb-pip{width:6px;height:6px;border-radius:50%;border:1.2px solid var(--muted)}
${H} .hyb-pip.on{background:var(--ink-2);border-color:var(--ink-2)}
${H} .hyb-pulse{float:right;width:12.5rem;margin:0 0 14px 28px;display:flex;flex-direction:column;gap:8px}
${H} .hyb-pulse svg{width:100%;height:auto}
${H} .hyb-pulse figcaption{font:italic 14px/1.4 var(--body);color:var(--muted)}
${H} .hyb-pt, ${H} .hyb-ps{fill:none;stroke:var(--line);stroke-width:10}
${H} .hyb-pf, ${H} .hyb-ps.on{fill:none;stroke-width:10;stroke:var(--ink-2)}
${H} .hyb-pf-bad{stroke:var(--hyb-accent)}
${H} .hyb-tk{stroke:var(--ink);stroke-width:2.5}
${H} .hyb-l3 .why, ${H} .hyb-l3{gap:14px}
${H} .why{background:transparent;border:0;border-left:2px solid var(--hyb-accent);border-radius:0;padding:4px 0 4px 20px;margin-top:10px}
${H} .why h2{font:600 1.2rem/1.3 var(--display)}
${H} .chip{background:transparent;border-color:var(--hyb-rule);font:14px var(--body)}
${H} .hyb-dots{margin:10px 0;display:flex;flex-direction:column;gap:8px;max-width:420px}
${H} .hyb-dots figcaption{font:italic 15px var(--body)}
${H} .hyb-dot{fill:var(--ink-2)}
${H} .hyb-axis{stroke:var(--hyb-rule)}
${H} .hyb-todo{font:17px/1.55 var(--body)}
${H} .hyb-extra{display:flex;flex-direction:column;gap:26px;padding-top:24px;border-top:1px solid var(--line)}
${H} .hyb-extra h2, ${H} .details h2{font:600 1.3rem/1.25 var(--display)}
${H} .panel, ${H} .budget, ${H} .focus, ${H} .dcard, ${H} .act, ${H} .top-imps, ${H} .pr-card, ${H} .do-next, ${H} .g-item, ${H} .empty{background:transparent;border:0;border-top:1px solid var(--line);border-radius:0;box-shadow:none;padding:16px 0 0}
${H} .details{border-top:3px double var(--ink);padding-top:30px}
${H} .grid2{grid-template-columns:minmax(0,1fr)}
${H} .ltbl, ${H} .tbl{border:0;border-radius:0;background:transparent}
${H} th{font:700 13.5px var(--body);${HYB_CAPS};color:var(--muted)}
${H} .hyb-twin{display:flex;flex-direction:column;gap:16px}
${H} .hyb-tbl{overflow-x:auto;max-width:100%}
${H} .hyb-tbl table{min-width:560px;font-size:15.5px}
${H} .hyb-tbl caption{text-align:left;padding:0 0 8px;font:italic 15px var(--body);color:var(--muted)}
${H} .hyb-tbl tbody th{font:600 15.5px var(--body);font-variant-caps:normal;letter-spacing:0;color:var(--ink)}
${H} .hyb-tbl td{font-variant-numeric:lining-nums tabular-nums}
${H} .hyb-method{display:grid;grid-template-columns:minmax(0,12rem) minmax(0,1fr);gap:10px 20px;margin:0;font-size:16px}
${H} .hyb-method dt{font-weight:700}
${H} .hyb-method dd{margin:0;display:flex;flex-direction:column;gap:2px;color:var(--ink-2)}
${H} .hyb-method dd span{color:var(--muted);font-size:14.5px}
${H} .hyb-more{align-self:flex-start;text-align:left;min-height:24px;padding:4px 0;border:0;background:none;font:700 16px var(--body);color:var(--hyb-accent);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:5px;cursor:pointer}
${H} .hyb-how{gap:0;padding-top:14px;border-top:1px solid var(--line)}
${H} .hyb-how p{font:italic 15px/1.5 var(--body);color:var(--muted)}
${H} .hyb-skel{display:flex;flex-direction:column;gap:18px}
${H} .hyb-sk{display:block;height:1px;background:var(--line)}
${H} .hyb-sk-a{height:28px;width:min(620px,92%);background:var(--code-bg)}
${H} .hyb-sk-b{height:18px;width:min(380px,70%);background:var(--code-bg)}
${H} .hyb-sk-note{font:italic 16px var(--body);color:var(--muted)}
${H} .hyb-ask{gap:12px}
${H} .hyb-askf{display:flex;gap:14px;align-items:center;border-bottom:2px solid var(--ink);padding-bottom:6px}
${H} #hyb-q{flex:1;min-width:0;min-height:44px;border:0;background:transparent;padding:4px 2px;font:italic 400 clamp(1.2rem,1rem + .7vw,1.5rem)/1.3 var(--display);color:var(--ink)}
${H} #hyb-q:focus-visible{outline:none}
${H} .hyb-askf:focus-within{border-bottom-color:var(--hyb-accent);box-shadow:0 2px 0 var(--hyb-accent)}
${H} #hyb-q::placeholder{color:var(--muted);opacity:1}
${H} .hyb-go{flex:none;min-height:44px;padding:0 22px;border:0;border-radius:2px;background:var(--ink);color:var(--bg);font:700 16px var(--body);${HYB_CAPS};cursor:pointer}
${H} .hyb-go:hover{background:var(--hyb-accent);color:var(--surface)}
${H} .hyb-ask-note{font:italic 15px var(--body);color:var(--muted)}
${H} .hyb-try{display:flex;flex-wrap:wrap;gap:2px 16px;align-items:baseline;max-width:none}
${H} .hyb-tq{min-height:24px;padding:0;border:0;background:none;font:italic 16px var(--body);color:var(--ink-2);text-decoration:underline dotted;text-decoration-color:var(--hyb-rule);text-underline-offset:4px;cursor:pointer}
${H} .hyb-tq:hover{color:var(--hyb-accent)}
${H} .hyb-answers{list-style:none;margin:10px 0 0;padding:0;display:flex;flex-direction:column;gap:28px}
${H} .hyb-a{padding-top:16px;border-top:1px solid var(--line)}
${H} .hyb-a-top{border-top:3px double var(--ink)}
${H} .hyb-a-art{display:flex;flex-direction:column;gap:10px}
${H} .hyb-aq{font:italic 400 1.1rem/1.4 var(--display);color:var(--ink-2)}
${H} .hyb-ab{display:flex;flex-direction:column;gap:10px;font:18px/1.6 var(--body)}
${H} .hyb-ab p{max-width:62ch}
${H} .hyb-a-top .hyb-a-lede{font:400 1.4rem/1.45 var(--display)}
${H} .hyb-a-top .hyb-a-lede::first-letter{initial-letter:2;-webkit-initial-letter:2;color:var(--hyb-accent);font-weight:700;margin-right:.08em}
${H} .hyb-a-list{margin:0;padding-left:1.2em;display:flex;flex-direction:column;gap:6px;max-width:62ch}
${H} .hyb-a-list li::marker{color:var(--hyb-rule)}
${H} .hyb-afig{font-weight:600;font-variant-numeric:lining-nums}
${H} .hyb-src{font:14.5px var(--body);color:var(--muted);max-width:none}
${H} .hyb-older summary{cursor:pointer;font:italic 16px var(--body);color:var(--ink-2);min-height:24px}
${H} .hyb-fold-btn{display:none}
@media (min-width:1100px){
${H} body{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,46rem) minmax(13rem,16rem) minmax(0,1fr);column-gap:clamp(2rem,4.5vw,5rem);align-items:start}
${H} body>*{grid-column:1/-1}
${H} body>.top{grid-column:3;grid-row:2;position:sticky;top:0;align-self:start;max-height:100vh;overflow-y:auto;background:transparent}
${H} body>.wrap{grid-column:2;grid-row:2;max-width:none;margin:0;padding-inline:0}
${H} .top-in{flex-direction:column;align-items:stretch;gap:16px;max-width:none;padding:44px 0 32px}
${H} .brand{padding-bottom:14px;border-bottom:3px double var(--ink)}
${H} .top nav{flex:none}
${H} .top nav::before{content:"In this briefing";display:block;margin-bottom:8px;font:700 14px var(--body);${HYB_CAPS};color:var(--muted)}
${H} .views{flex-direction:column;gap:0;overflow:visible}
${H} .theme, ${H} .cmdk, ${H} .wo{align-self:flex-start}
${H} .brand{order:-2}
${H} .wo{order:-1;flex-wrap:wrap;white-space:normal;row-gap:2px}
${H} .wo .wo-w{white-space:nowrap}
${H} .top nav{order:0}
}
@media (max-width:1099.98px){
${H} .top{position:static}
${H} .top-in{flex-wrap:wrap;padding-block:16px 12px;border-bottom:3px double var(--ink)}
${H} .hyb-fold-btn{display:inline-flex;align-items:center;margin-left:auto}
${H} .top nav{order:9;flex-basis:100%}
${H} .views{flex-direction:column;gap:0;overflow:visible;padding-top:6px}
${H} .top.hyb-fold:not(.hyb-open) nav{display:none}
}
@media (max-width:760px){
${H} .hyb-pulse{display:none}
${H} .hyb-method{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:520px){
${H} body{font-size:17px}
${H} .wrap{gap:26px;padding-block:24px 64px}
${H} .brand{font-size:26px}
${H} .cmdk span{display:none}
${H} .hyb-item{padding-left:2rem}
${H} .hyb-item::before{font-size:1.7rem}
${H} .hyb-say{font-size:18px}
${H} .hyb-go{padding:0 16px}
${H} .scopebar .seg{flex-wrap:wrap}
}
@media (prefers-reduced-motion:no-preference){
${H} .hyb-num, ${H} .hyb-tq, ${H} .hyb-go, ${H} .views a, ${H} .hyb-ix-n, ${H} #main a{transition:color .15s ease-out,border-color .15s ease-out,background-color .15s ease-out,text-decoration-color .15s ease-out}
}
@media (forced-colors:active){
${H} .hyb-pf, ${H} .hyb-ps.on, ${H} .hyb-tk, ${H} .hyb-slope line{stroke:CanvasText}
${H} .hyb-dot, ${H} .hyb-pg, ${H} .hyb-slope circle{fill:CanvasText}
${H} .hyb-num{border-bottom:2px solid CanvasText}
}
`;

export const hybridParadigm = {
  id: "hybrid",
  label: "Hybrid",
  // Pinned in the Classic snapshot (the design bar): re-pin it with "Briefing and conversation: a written briefing, most pressing first, and questions answered from your data."
  blurb: "Briefing and conversation: a written briefing, most pressing first, and questions answered from your data.",
  tokens: HYB_TOKENS,
  // The Code view: the shared renderers as a figure in the briefing, ruled like its tables, the accent for a cycle.
  css: `${HYB_CSS}\n${cvFrameCss("hybrid", { node: "var(--surface)", nodeInk: "var(--ink)", edge: "var(--hyb-rule)", cycle: "var(--hyb-accent)", heat: ["var(--bg)", "var(--ok-bg)", "var(--part-bg)", "color-mix(in srgb,var(--part-bg),var(--miss-bg))", "var(--miss-bg)"], none: "var(--code-bg)" }, [["", "font-family:var(--body)"], [".cv-fig", "border-top:1px solid var(--hyb-rule);padding-top:12px"]])}`,
  frame: (view, html) => `<article class="hyb-brief" aria-labelledby="tab-title">${html}</article>`,
  nav: hybNav,
  present: hybPresent,
  ask: hybAsk,
  askSlot: hybAskSlot,
  mount: hybMount,
};
