// Hybrid: "verdict, then evidence" (docs/hybrid-design.md; rationale in docs/ux-research.md).
// Every view is a martini glass: an answer line whose verdict is capped by how many of its numbers
// can be judged, 3–4 key numbers each drawn on one shared worse-to-better bullet scale with a
// certainty mark, then "Why?" (level 3) and a table-and-method twin (level 4). Overview adds the
// Pulse, one radial composite twinned by the ranked list beside it. Every chart's text alternative
// and its table row come from the same row object (hybRow, hybDescribe), so they cannot diverge.
// Pure string functions: the shell owns events, so the dial and every control use its data-act verbs.
// One shared bundle scope: every top-level name here starts with "hyb".
import { esc, fmtUnit } from "../format.js";
import { byId, fmtMetric } from "../nav.js";
import { arcPath, clamp, pathNum, polarToXY, segmentAngles, TAU } from "./geometry.js";

/** A number's state: its band, or "none" when it has no value yet. Rank orders "most urgent first", no data last. */
const HYB_STATES = {
  bad: { word: "Bad", rank: 0 },
  warn: { word: "Needs a look", rank: 1 },
  unknown: { word: "Read in context", rank: 2 },
  good: { word: "Good", rank: 3 },
  none: { word: "No data yet", rank: 4 },
};
/** The view's verdict words: never stronger than its evidence (see hybVerdict). */
const HYB_VERDICT = { bad: "Needs attention", warn: "Worth a look", good: "On track" };

/** Shape-coded glyphs (16 px, colour is never the only cue): up, down, diamond, barred and dashed circles. */
const HYB_GLYPH = {
  good: '<path d="M7 2 12.5 11.5H1.5Z"/>',
  bad: '<path d="M1.5 2.5H12.5L7 12Z"/>',
  warn: '<path d="M7 1.5 12.5 7 7 12.5 1.5 7Z"/>',
  unknown: '<circle cx="7" cy="7" r="5" fill="none" stroke-width="1.6"/><path d="M3.5 7H10.5" fill="none" stroke-width="1.6"/>',
  none: '<circle cx="7" cy="7" r="5" fill="none" stroke-width="1.6" stroke-dasharray="2.2 1.8"/>',
};
const hybGlyph = (s) => `<svg class="hyb-g hyb-g-${s}" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true" focusable="false">${HYB_GLYPH[s]}</svg>`;

/** The certainty grade, as pips and a word: what kind of evidence a number rests on. */
const HYB_CERT = [
  { pips: 0, word: "No data yet" },
  { pips: 1, word: "Early" },
  { pips: 2, word: "Estimate" },
  { pips: 3, word: "Measured" },
];
const HYB_ESTIMATE = /≈|estimat|would|likely/i;
function hybCertainty(n, def) {
  if (/^Calibrating/.test(n.display)) return HYB_CERT[1];
  if (n.value == null) return HYB_CERT[0];
  return HYB_ESTIMATE.test(`${n.display} ${def?.short} ${def?.definition}`) ? HYB_CERT[2] : HYB_CERT[3];
}
const hybPips = (c) => `<span class="hyb-pips" aria-hidden="true">${[1, 2, 3].map((i) => `<i class="hyb-pip${i <= c.pips ? " on" : ""}"></i>`).join("")}</span>`;

/**
 * The shared bullet scale for a banded metric: its bands as equal regions from worse (left) to better
 * (right), so every bullet on the page reads the same way; the measure placed within its region, in
 * log steps when the thresholds sit a decade or more apart. The target is where "good" starts.
 */
export function hybBandScale(def) {
  const b = def.bands;
  const raw = "elite" in b ? [b.medium, b.high, b.elite] : [b.ok, b.good];
  const log = raw.every((t) => t > 0) && Math.max(...raw) / Math.min(...raw) >= 10;
  const sign = def.direction === "lower" ? -1 : 1;
  const g = (v) => sign * (log ? Math.log10(Math.max(v, 1e-9)) : v);
  const G = raw.map(g);
  const E = [2 * G[0] - G[1], ...G, 2 * G.at(-1) - G.at(-2)];
  const regions = E.length - 1;
  const pos = (v) => {
    const x = g(v);
    let i = 0;
    while (i < regions - 1 && x >= E[i + 1]) i++;
    return clamp((i + clamp((x - E[i]) / (E[i + 1] - E[i]), 0, 1)) / regions, 0, 1);
  };
  return { regions, target: 2 / regions, goodAt: raw[1], pos, states: ["bad", "warn", "good", "good"].slice(0, regions) };
}
/** A threshold in the unit the tile shows (deploy frequency's bands are per day, its tile per week). */
const hybFmt = (def, v) => (def.unit === "per week" ? fmtUnit(v * 7, "perWeek") : fmtMetric(def, v));
const hybPct = (p) => (Math.abs(p) > 3 ? "sharply" : `${Math.round(Math.abs(p) * 100)}%`);

/** What can be drawn for a number: a bullet (banded), parts of a whole, progress (calibrating), a share, or nothing. */
function hybMarkOf(n, def) {
  const cal = /Calibrating (\d+)\/(\d+)/.exec(n.display);
  if (cal) return { kind: "progress", a: +cal[1], b: +cal[2] };
  if (n.value == null || typeof n.value !== "number") return null;
  const of = /^(\d+) of (\d+)$/.exec(n.display);
  if (of) return { kind: "parts", a: +of[1], b: +of[2] };
  if (def?.bands) return { kind: "bullet", scale: hybBandScale(def) };
  return def?.unit === "percent" ? { kind: "share", a: n.value, b: 1 } : null;
}

/** One key number worked out once: its state, certainty, mark and words. Marks, text and table all read it. */
export function hybRow(n, def) {
  const mark = hybMarkOf(n, def);
  const t = n.trend;
  return {
    n,
    def,
    state: n.value == null ? "none" : n.verdict,
    cert: hybCertainty(n, def),
    mark,
    good: mark?.kind === "bullet" ? `${def.direction === "lower" ? "at or below" : "at or above"} ${hybFmt(def, mark.scale.goodAt)}` : "",
    progress: mark?.kind === "progress" ? `${mark.a} of ${mark.b} so far` : "",
    trend: t ? (t.dir === "flat" ? "steady" : `${t.dir} ${hybPct(t.pct)}`) : "",
  };
}
/** The one sentence a row's chart speaks: the same values its table row holds. */
export function hybDescribe(r) {
  return `${[`${r.n.label}: ${r.n.display}`, HYB_STATES[r.state].word.toLowerCase(), r.good && `good ${r.good}`, r.progress, r.trend && `trend ${r.trend}`, r.cert.word.toLowerCase()].filter(Boolean).join("; ")}.`;
}

/** A row's mark as SVG (200 × 20): the bullet's bands, measure and target, segments, a share or progress. */
function hybMark(r) {
  const m = r.mark;
  if (!m) return "";
  const W = 200;
  let body;
  if (m.kind === "bullet") {
    const w = W / m.scale.regions;
    body = `${m.scale.states.map((s, i) => `<rect class="hyb-r-${s}" x="${pathNum(i * w)}" y="0" width="${pathNum(w)}" height="20"/>`).join("")}<rect class="hyb-mk" x="0" y="7" width="${pathNum(m.scale.pos(r.n.value) * W)}" height="6"/><line class="hyb-tk" x1="${pathNum(m.scale.target * W)}" y1="1" x2="${pathNum(m.scale.target * W)}" y2="19"/>`;
  } else if (m.kind === "parts" && m.b <= 24) {
    const w = W / m.b;
    body = Array.from({ length: m.b }, (_, i) => `<rect class="hyb-seg${i < m.a ? " on" : ""}" x="${pathNum(i * w + 1)}" y="4" width="${pathNum(w - 2)}" height="12" rx="2"/>`).join("");
  } else {
    const dashed = m.kind === "progress";
    body = `<rect class="${dashed ? "hyb-pg-track" : "hyb-r-track"}" x="${dashed ? 1 : 0}" y="${dashed ? 5 : 0}" width="${dashed ? W - 2 : W}" height="${dashed ? 10 : 20}" rx="${dashed ? 5 : 0}"/><rect class="hyb-mk" x="0" y="7" width="${pathNum(clamp(m.a / m.b, 0, 1) * W)}" height="6"/>`;
  }
  return `<svg class="hyb-mark" viewBox="0 0 200 20" preserveAspectRatio="none" role="img" aria-label="${esc(hybDescribe(r))}">${body}</svg>`;
}

/**
 * The view's verdict, capped by its evidence: half its numbers without data is "Too early to say";
 * none judged against a band is "Read in context"; "On track" needs two measured numbers judged good.
 */
export function hybVerdict(nums, defs) {
  const rows = nums.map((n) => hybRow(n, byId(defs, n.id)));
  const have = rows.filter((r) => r.state !== "none");
  const judged = have.filter((r) => r.state !== "unknown");
  const base = { have: have.length, total: rows.length, judged: judged.length, estimates: rows.filter((r) => r.cert.pips === 2).length };
  if (have.length * 2 < rows.length) return { ...base, state: "none", word: "Too early to say" };
  if (!judged.length) return { ...base, state: "unknown", word: "Read in context" };
  // A number with no band that moves the wrong way (spend rising) makes it worth a look, as the headline says.
  const state = ["bad", "warn"].find((s) => judged.some((r) => r.state === s)) ?? (have.some((r) => r.n.trend?.status === "bad") ? "warn" : "good");
  const firm = judged.filter((r) => r.cert.pips === 3).length >= 2;
  return { ...base, state, word: `${HYB_VERDICT[state]}${state === "good" && !firm ? " so far" : ""}` };
}

/** A tile: Why? (the number) and ⓘ, the state in glyph and word, its mark, trend and certainty. */
function hybTile(view, r) {
  const { n } = r;
  const dash = n.id.replace(/\./g, "-");
  const t = n.trend;
  return `<li class="hyb-tile s-${r.state}${n.open ? " open" : ""}" data-metric="${esc(n.id)}" id="m-${esc(dash)}">
    <button type="button" class="hyb-num" id="hyb-why-${view}-${esc(dash)}" data-act="why" data-metric="${esc(n.id)}" aria-expanded="${n.open}" aria-controls="why-panel"><span class="hyb-lbl">${esc(n.label)}</span><span class="hyb-val">${esc(n.display)}</span><span class="hyb-state">${hybGlyph(r.state)}${esc(HYB_STATES[r.state].word)}</span></button>
    <button type="button" class="info" data-act="info" data-metric="${esc(n.id)}" aria-haspopup="dialog" aria-label="${esc(`What is ${n.label}?`)}">ⓘ</button>
    ${hybMark(r)}
    <p class="hyb-foot">${t ? `<span class="hyb-trend t-${t.status}"><span aria-hidden="true">${t.arrow}</span> ${esc(r.trend)}</span>` : r.progress ? `<span class="hyb-trend">${esc(r.progress)}</span>` : "<span></span>"}<span class="hyb-cert">${hybPips(r.cert)}${r.cert.word}</span></p>
  </li>`;
}

/**
 * The reading-level dial: 1 and 2 are always shown; a key number opens 3 (Why?) and the dial closes it; 4 toggles
 * details. Step 3 opens nothing itself, so each number keeps the one Why? control the smoke test counts.
 */
function hybDial(view, m, ctx) {
  const level = ctx.metric ? 3 : 2;
  const cur = (k) => (k === (m.details.open && m.details.toggle ? 4 : level) ? ' aria-current="step"' : "");
  const three = ctx.metric
    ? `<button type="button" class="hyb-step" id="hyb-dial3-${view}" data-act="close-why"${cur(3)}><b>3</b> Why?<span class="sr">: close ${esc(byId(ctx.defs, ctx.metric)?.name ?? ctx.metric)}</span></button>`
    : `<span class="hyb-step"><b>3</b> Why?<span class="sr">: choose a key number</span></span>`;
  const four = m.details.toggle
    ? `<button type="button" class="hyb-step" id="hyb-dial4-${view}" data-act="details" aria-expanded="${m.details.open}" aria-controls="det-${view}"${cur(4)}><b>4</b> Details</button>`
    : `<span class="hyb-step"><b>4</b> Details below</span>`;
  const on = m.details.open && m.details.toggle ? 4 : level;
  return `<div class="hyb-dial" role="group" aria-label="Reading level, ${on} of 4"><ol><li><span class="hyb-step"><b>1</b> Answer</span></li><li><span class="hyb-step"${cur(2)}><b>2</b> Numbers</span></li><li>${three}</li><li>${four}</li></ol></div>`;
}

/** A number on a 0–100 scale for the Pulse: parts of a whole, or a score or share where higher is better. */
function hybRing(r) {
  if (r.mark?.kind === "parts") return { r, frac: r.mark.a / r.mark.b, segs: r.mark.b, text: `${r.n.label} ${r.mark.a} of ${r.mark.b}` };
  const u = r.def.unit;
  if (r.state === "none" || r.def.direction === "lower" || (u !== "score" && u !== "percent")) return null;
  const max = u === "score" ? 100 : 1;
  const target = r.def.bands ? r.def.bands.good / max : null;
  return { r, frac: clamp(r.n.value / max, 0, 1), target, text: `${r.n.label} ${Math.round((r.n.value / max) * 100)} of 100${target == null ? "" : `, good from ${Math.round(target * 100)}`}` };
}
/** The Pulse: concentric rings, one per number on a bounded scale, a tick at its target; the ranked list is its twin. */
function hybPulse(view, rows) {
  const rings = rows.filter((r) => r.def).map(hybRing).filter(Boolean).slice(0, 3);
  if (!rings.length) return "";
  const body = rings.map((g, i) => {
    const rad = 84 - i * 24;
    const cls = `hyb-pf hyb-pf-${g.r.state}`;
    const arcs = g.segs
      ? segmentAngles(g.segs, 0.08).map((a, k) => `<path class="hyb-ps${k < Math.round(g.frac * g.segs) ? " on" : ""}" d="${arcPath(100, 100, rad, a.a0, a.a1)}"/>`).join("")
      : `<circle class="hyb-pt" cx="100" cy="100" r="${rad}"/>${g.frac ? `<path class="${cls}" d="${arcPath(100, 100, rad, 0, g.frac * TAU)}"/>` : ""}`;
    const tick = g.target == null ? "" : (() => { const [a, b] = [polarToXY(100, 100, rad - 10, g.target * TAU), polarToXY(100, 100, rad + 10, g.target * TAU)]; return `<line class="hyb-tk" x1="${pathNum(a.x)}" y1="${pathNum(a.y)}" x2="${pathNum(b.x)}" y2="${pathNum(b.y)}"/>`; })();
    return arcs + tick;
  }).join("");
  const lead = rings[0].r.n;
  const label = `Pulse: ${rings.length} of ${rows.length} key numbers on a 0 to 100 scale. ${rings.map((g) => g.text).join("; ")}.`;
  return `<figure class="hyb-pulse"><svg viewBox="0 0 200 200" role="img" aria-label="${esc(label)}" aria-describedby="hyb-rank-${view}">${body}<text class="hyb-pc" x="100" y="104" text-anchor="middle">${esc(lead.display)}</text><text class="hyb-pcl" x="100" y="122" text-anchor="middle">${esc(lead.label)}</text></svg><figcaption>The Pulse, at a glance. The ranked list beside it holds every number.</figcaption></figure>`;
}

/** The quantile dotplot for a number with an interval: 20 dots, each one in twenty of the likely values. */
const HYB_Z20 = [-1.96, -1.44, -1.15, -0.935, -0.755, -0.598, -0.454, -0.319, -0.189, -0.063, 0.063, 0.189, 0.319, 0.454, 0.598, 0.755, 0.935, 1.15, 1.44, 1.96];
function hybDots(r) {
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
  const words = `Probably between ${fmt(iv.lo)} and ${fmt(iv.hi)} (about ${pct}).`;
  return `<figure class="hyb-dots"><figcaption>${esc(words)} The range describes the average, not any one session.</figcaption><svg viewBox="0 0 200 ${h}" role="img" aria-label="${esc(`Quantile dotplot: 20 dots, each one in twenty of the likely values; about ${pct} of them lie between ${fmt(iv.lo)} and ${fmt(iv.hi)}.`)}">${dots.map((d) => `<circle class="hyb-dot" cx="${pathNum(10 + (d.k + 0.5) * 18)}" cy="${h - 12 - d.s * 12}" r="5"/>`).join("")}<line class="hyb-axis" x1="4" y1="${h - 4}" x2="196" y2="${h - 4}"/></svg></figure>`;
}

/** Level 4: the key numbers as a table (the marks' twin, from the same rows) and how each is worked out. */
function hybTwin(view, m, rows) {
  const id = `hyb-tw-${view}`;
  const tr = rows.map((r) => `<tr><th scope="row">${esc(r.n.label)}</th><td>${esc(r.n.display)}</td><td>${HYB_STATES[r.state].word}</td><td>${esc(r.good || "–")}</td><td>${esc(r.trend || "–")}</td><td>${r.cert.word}</td></tr>`).join("");
  const method = rows.filter((r) => r.def).map((r) => `<dt>${esc(r.n.label)}</dt><dd>${esc(r.def.definition)}<span>Formula: <code>${esc(r.def.formula)}</code></span><span>Source: ${esc(r.def.source)}</span></dd>`).join("");
  return `<section class="hyb-twin" aria-labelledby="${id}"><h2 id="${id}">Table and method</h2><div class="hyb-tbl" role="region" aria-labelledby="${id}" tabindex="0"><table><caption>${esc(m.label)}: the key numbers above, as a table</caption><thead><tr><th scope="col">Measure</th><th scope="col">Value</th><th scope="col">State</th><th scope="col">Good when</th><th scope="col">Trend</th><th scope="col">Certainty</th></tr></thead><tbody>${tr}</tbody></table></div>${method ? `<dl class="hyb-method">${method}</dl>` : ""}</section>`;
}

/** Loading: static blocks the size of the finished page (no shimmer, no layout shift). */
const hybSkeleton = () => `<div class="hyb-skel" aria-busy="true"><span class="hyb-sk hyb-sk-a"></span><span class="hyb-sk hyb-sk-b"></span><div class="hyb-sk-row"><span class="hyb-sk"></span><span class="hyb-sk"></span><span class="hyb-sk"></span><span class="hyb-sk"></span></div><p class="meta">Reading your history…</p></div>`;

/** A view, answer first: levels 1 and 2, the open Why?, the view's extras, then level 4's twin. */
function hybPresent(view, m, ctx) {
  if (m.loading) return hybSkeleton();
  const rows = m.keyNumbers.map((n) => hybRow(n, byId(ctx.defs, n.id)));
  const ranked = [...rows].sort((a, b) => HYB_STATES[a.state].rank - HYB_STATES[b.state].rank);
  const v = hybVerdict(m.keyNumbers, ctx.defs);
  const evidence = [`${v.judged} of ${v.total} judged against a band`, v.estimates && `${v.estimates} estimate${v.estimates === 1 ? "" : "s"}`, v.total - v.have && `${v.total - v.have} without data`].filter(Boolean).join(" · ");
  const early = v.state === "none" ? `<svg class="hyb-progress" viewBox="0 0 200 10" role="img" aria-label="${v.have} of ${v.total} key numbers have data so far"><rect class="hyb-pg-track" x="1" y="1" width="198" height="8" rx="4"/><rect class="hyb-mk" x="0" y="2" width="${pathNum((v.have / v.total) * 200)}" height="6" rx="3"/></svg>` : "";
  const overview = view === "overview";
  const pulse = overview ? hybPulse(view, ranked) : "";
  const list = (overview ? ranked : rows).map((r) => hybTile(view, r)).join("");
  const tag = overview ? "ol" : "ul";
  const open = rows.find((r) => r.n.open && r.n.interval);
  return `${hybDial(view, m, ctx)}
  <section class="hyb-l1" aria-labelledby="hyb-a-${view}"><h2 class="sr" id="hyb-a-${view}">Answer</h2>${m.lens}
    <p class="headline hyb-answer" aria-live="polite">${esc(m.headline)}</p>
    <p class="hyb-verdict"><span class="hyb-chip hyb-c-${v.state}">${hybGlyph(v.state)}${v.word}</span><span class="hyb-evidence">Evidence: ${evidence}</span></p>${early}
    ${m.coachLine ? `<p class="coach-line"><a href="#coach">${esc(m.coachLine)}</a></p>` : ""}
  </section>
  <section class="hyb-l2${pulse ? " hyb-with-pulse" : ""}" aria-labelledby="hyb-n-${view}"><h2 class="hyb-lh" id="hyb-n-${view}">${overview ? "Key numbers, most urgent first" : "Key numbers"}</h2>
    <div class="hyb-l2-body">${pulse}<${tag} class="hyb-tiles${overview ? " hyb-rank" : ""}"${overview ? ` id="hyb-rank-${view}"` : ""} aria-labelledby="hyb-n-${view}">${list}</${tag}></div>
  </section>
  ${m.why.html || open ? `<div class="hyb-l3">${open ? hybDots(open) : ""}${m.why.html}</div>` : ""}
  ${m.extraHtml ? `<div class="hyb-extra">${m.extraHtml}</div>` : ""}
  ${m.details.open ? hybTwin(view, m, rows) : ""}
  ${m.details.toggle ? `<button type="button" class="btn more hyb-more" id="hyb-more-${view}" data-act="details" aria-expanded="${m.details.open}" aria-controls="det-${view}">${m.details.open ? "Hide details" : "Show details"}</button>` : ""}`;
}

/** Rail icons, one per view (16 px line drawings, decorative: the label is the name). */
const HYB_ICONS = {
  overview: '<rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/>',
  flow: '<path d="M2 8h9M8 4.5 11.5 8 8 11.5M14 3v10"/>',
  quality: '<path d="M8 1.8 13 3.6v4c0 3-2.2 5.2-5 6.6-2.8-1.4-5-3.6-5-6.6v-4Z"/><path d="m5.6 8 1.7 1.7 3.3-3.3"/>',
  cost: '<circle cx="8" cy="8" r="6"/><path d="M10 5.8C9.5 5.2 8.8 5 8 5c-1.2 0-2 .6-2 1.5S6.8 7.8 8 8s2 .7 2 1.6S9.2 11 8 11c-.9 0-1.6-.3-2.1-.9M8 3.8V5M8 11v1.2"/>',
  practices: '<path d="m2.5 4.5 1.2 1.2L6 3.4M2.5 10.5l1.2 1.2L6 9.4M8.5 4.5h5M8.5 10.5h5"/>',
  setup: '<path d="M2.5 4h11M2.5 8h11M2.5 12h11"/><circle cx="6" cy="4" r="1.6"/><circle cx="10.5" cy="8" r="1.6"/><circle cx="5" cy="12" r="1.6"/>',
  coach: '<path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2Z"/>',
  discover: '<circle cx="8" cy="8" r="6"/><path d="m10.5 5.5-1.6 3.4-3.4 1.6 1.6-3.4Z"/>',
  improvements: '<path d="M2 11.5 6 7.5l2.5 2.5L14 4.5M10.5 4.5H14V8"/>',
  glossary: '<path d="M3 2.5h7.5a2 2 0 0 1 2 2v9H5a2 2 0 0 1-2-2Z"/><path d="M3 11.5a2 2 0 0 1 2-2h7.5"/>',
};
const hybNav = (views) =>
  views.map((v) => `<a href="#${v.key}" role="tab" id="tab-${v.key}" data-view="${v.key}" aria-controls="panel-${v.key}"><svg class="hyb-ico" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${HYB_ICONS[v.key]}</svg><span>${esc(v.label)}</span></a>`).join("");

/** Tokens: docs/hybrid-design.md section 7, each pair's contrast checked in test/paradigm-hybrid.test.ts. */
const HYB_TOKENS = {
  light: {
    "--bg": "#ffffff", "--surface": "#f4f6f9", "--ink": "#14181f", "--ink-2": "#2e3540", "--muted": "#4a5260", "--line": "#d9dee6",
    "--hyb-line-strong": "#7b8494", "--new": "#0a58c7", "--hyb-accent": "#0a58c7", "--hyb-on-accent": "#ffffff",
    "--ok": "#0b6e4f", "--ok-bg": "#e3f3ec", "--part": "#8a5a00", "--part-bg": "#fbf1dc", "--miss": "#b3261e", "--miss-bg": "#fbe9e7",
    "--hyb-nodiff": "#4a5260", "--code-bg": "#e9edf2", "--run": "#0a58c7", "--run-bg": "#e6effc",
  },
  dark: {
    "--bg": "#0e1217", "--surface": "#171c24", "--ink": "#e8ebf0", "--ink-2": "#c9d0da", "--muted": "#a9b1be", "--line": "#2a313c",
    "--hyb-line-strong": "#7e8898", "--new": "#9cc5ff", "--hyb-accent": "#7db2ff", "--hyb-on-accent": "#0e1217",
    "--ok": "#4cc38a", "--ok-bg": "#12281e", "--part": "#e5b04a", "--part-bg": "#2e2410", "--miss": "#ff8a80", "--miss-bg": "#3a1d1b",
    "--hyb-nodiff": "#a9b1be", "--code-bg": "#222934", "--run": "#7db2ff", "--run-bg": "#16243a",
  },
};

const HYB = ':root[data-paradigm="hybrid"]';
const HYB_MIX = (pct) => `color-mix(in srgb,var(--ink) ${pct}%,var(--surface))`;
/** The stylesheet. Every selector is scoped; motion lives only under prefers-reduced-motion: no-preference. */
const HYB_CSS = `
${HYB} body{font-size:16px}
${HYB} .wrap{gap:32px;padding-block:28px 72px}
${HYB} :focus-visible{outline:3px solid var(--new);outline-offset:2px}
${HYB} .btn, ${HYB} .seg, ${HYB} .scopebar select, ${HYB} .proj select{border-color:var(--hyb-line-strong)}
${HYB} .seg button[aria-pressed="true"], ${HYB} .seg button[aria-checked="true"]{background:var(--hyb-accent);color:var(--hyb-on-accent)}
${HYB} .vhead{gap:6px}
${HYB} .seg button{white-space:nowrap}
${HYB} .crumbs ol{font-size:12px}
${HYB} #tab-title{font-size:clamp(1.5rem,1.15rem + 1vw,1.75rem);font-weight:700;letter-spacing:-.01em}
${HYB} .lede{color:var(--muted);font-size:1rem}
${HYB} .scopebar{margin-top:10px;padding:10px 12px;background:var(--surface);border:1px solid var(--line);border-radius:12px;gap:8px 12px}
${HYB} .views a{display:flex;gap:8px;align-items:center}
${HYB} .views a[aria-selected="true"]{border-bottom-color:var(--new)}
${HYB} .hyb-ico{flex:none}
${HYB} .summary{gap:0}
${HYB} .hyb{display:flex;flex-direction:column;gap:22px}
${HYB} .hyb-dial ol{display:flex;flex-wrap:wrap;align-items:center;gap:6px;list-style:none;margin:0;padding:0}
${HYB} .hyb-dial li{display:flex;align-items:center;gap:6px}
${HYB} .hyb-dial li+li::before{content:"";width:14px;height:1px;background:var(--hyb-line-strong)}
${HYB} .hyb-step{display:inline-flex;align-items:center;gap:6px;min-height:32px;padding:3px 12px 3px 4px;border-radius:999px;border:1px solid var(--line);background:transparent;color:var(--muted);font:600 13px var(--body)}
${HYB} .hyb-step b{display:inline-grid;place-items:center;width:22px;height:22px;border-radius:50%;background:var(--surface);color:var(--ink);font:700 11.5px var(--mono)}
${HYB} button.hyb-step{cursor:pointer;color:var(--ink);border-color:var(--hyb-line-strong)}
${HYB} button.hyb-step:not([aria-current]):hover{background:var(--surface)}
${HYB} .hyb-step[aria-current="step"]{background:var(--ink);border-color:var(--ink);color:var(--bg)}
${HYB} .hyb-step[aria-current="step"] b{background:var(--bg);color:var(--ink)}
${HYB} .hyb-l1{display:flex;flex-direction:column;gap:12px}
${HYB} .hyb-answer{font:650 clamp(1.375rem,1rem + 1.15vw,1.875rem)/1.25 var(--display);letter-spacing:-.015em;max-width:44ch;text-wrap:balance}
${HYB} .hyb-verdict{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;max-width:none}
${HYB} .hyb-chip{display:inline-flex;gap:7px;align-items:center;padding:4px 12px 4px 10px;border-radius:999px;border:1px solid currentColor;font:650 14px var(--body)}
${HYB} .hyb-c-good{color:var(--ok);background:var(--ok-bg)}
${HYB} .hyb-c-warn{color:var(--part);background:var(--part-bg)}
${HYB} .hyb-c-bad{color:var(--miss);background:var(--miss-bg)}
${HYB} .hyb-c-unknown{color:var(--hyb-nodiff);background:var(--surface)}
${HYB} .hyb-c-none{color:var(--part);background:var(--part-bg);border-style:dashed}
${HYB} .hyb-evidence{font-size:13.5px;color:var(--muted)}
${HYB} .hyb-g{flex:none;fill:currentColor;stroke:currentColor}
${HYB} .hyb-progress{display:block;width:min(320px,100%);height:10px}
${HYB} .hyb-lh{font:600 12px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin-bottom:10px}
${HYB} .hyb-l2-body{display:block}
${HYB} .hyb-with-pulse .hyb-l2-body{display:grid;grid-template-columns:220px minmax(0,1fr);gap:24px;align-items:start}
${HYB} .hyb-tiles{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:12px}
${HYB} .hyb-rank{grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr))}
${HYB} .hyb-tile{position:relative;display:flex;flex-direction:column;gap:10px;min-width:0;padding:14px 16px 12px;background:var(--surface);border:1px solid var(--line);border-radius:12px}
${HYB} .hyb-tile.s-bad{box-shadow:inset 0 3px 0 var(--miss)}
${HYB} .hyb-tile.s-warn{box-shadow:inset 0 3px 0 var(--part)}
${HYB} .hyb-tile.open{border-color:var(--new);box-shadow:0 0 0 1px var(--new)}
${HYB} .hyb-num{all:unset;box-sizing:border-box;display:flex;flex-direction:column;gap:4px;padding-right:30px;cursor:pointer;min-width:0}
${HYB} .hyb-num::after{content:"";position:absolute;inset:0;border-radius:12px}
${HYB} .hyb-num:hover::after{background:color-mix(in srgb,var(--ink) 4%,transparent)}
${HYB} .hyb-num:focus-visible{outline:none}
${HYB} .hyb-num:focus-visible::after{outline:3px solid var(--new);outline-offset:2px}
${HYB} .hyb-tile .info{z-index:1;top:10px;right:10px}
${HYB} .hyb-lbl{font:600 13.5px var(--body);color:var(--muted)}
${HYB} .hyb-val{font:700 clamp(1.625rem,1.3rem + 1vw,2.125rem)/1.1 var(--display);letter-spacing:-.02em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
${HYB} .hyb-state{display:inline-flex;gap:6px;align-items:center;font:600 13px var(--body);color:var(--hyb-nodiff)}
${HYB} .s-good .hyb-state{color:var(--ok)}
${HYB} .s-warn .hyb-state{color:var(--part)}
${HYB} .s-bad .hyb-state{color:var(--miss)}
${HYB} .s-none .hyb-state{color:var(--muted)}
${HYB} .hyb-mark{display:block;width:100%;height:20px}
${HYB} .hyb-r-bad{fill:${HYB_MIX(32)}}
${HYB} .hyb-r-warn{fill:${HYB_MIX(18)}}
${HYB} .hyb-r-good{fill:${HYB_MIX(8)}}
${HYB} .hyb-r-track{fill:${HYB_MIX(12)}}
${HYB} .hyb-mk{fill:var(--ink)}
${HYB} .hyb-tk{stroke:var(--ink);stroke-width:2.5}
${HYB} .hyb-seg{fill:none;stroke:var(--hyb-line-strong);stroke-width:1.2}
${HYB} .hyb-seg.on{fill:var(--ink);stroke:var(--ink)}
${HYB} .hyb-pg-track{fill:none;stroke:var(--part);stroke-width:1.5;stroke-dasharray:4 3}
${HYB} .hyb-foot{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 10px;font-size:12.5px;color:var(--muted);max-width:none}
${HYB} .hyb-trend.t-good{color:var(--ok)}
${HYB} .hyb-trend.t-bad{color:var(--miss)}
${HYB} .hyb-cert{display:inline-flex;gap:6px;align-items:center}
${HYB} .hyb-pips{display:inline-flex;gap:3px}
${HYB} .hyb-pip{width:7px;height:7px;border-radius:50%;border:1.5px solid var(--hyb-line-strong)}
${HYB} .hyb-pip.on{background:var(--ink);border-color:var(--ink)}
${HYB} .hyb-pulse{margin:0;display:flex;flex-direction:column;gap:8px}
${HYB} .hyb-pulse svg{width:100%;max-width:220px;height:auto}
${HYB} .hyb-pulse figcaption{font-size:12.5px;color:var(--muted)}
${HYB} .hyb-pt{fill:none;stroke:${HYB_MIX(10)};stroke-width:14}
${HYB} .hyb-pf{fill:none;stroke-width:14;stroke:var(--hyb-nodiff)}
${HYB} .hyb-pf-good{stroke:var(--ok)}
${HYB} .hyb-pf-warn{stroke:var(--part)}
${HYB} .hyb-pf-bad{stroke:var(--miss)}
${HYB} .hyb-ps{fill:none;stroke-width:14;stroke:${HYB_MIX(10)}}
${HYB} .hyb-ps.on{stroke:var(--hyb-accent)}
${HYB} .hyb-pulse .hyb-tk{stroke-width:3}
${HYB} .hyb-pc{font:700 24px var(--display);fill:var(--ink);font-variant-numeric:tabular-nums}
${HYB} .hyb-pcl{font:600 11px var(--body);fill:var(--muted)}
${HYB} .hyb-l3 .why{border-color:var(--hyb-line-strong)}
${HYB} .hyb-dots{margin:0 0 14px;display:flex;flex-direction:column;gap:8px;max-width:420px}
${HYB} .hyb-dots figcaption{font-size:14px}
${HYB} .hyb-dot{fill:var(--hyb-accent)}
${HYB} .hyb-axis{stroke:var(--hyb-line-strong)}
${HYB} .hyb-extra{display:flex;flex-direction:column;gap:16px}
${HYB} .hyb-extra h2, ${HYB} .why h2{font-size:1.25rem}
${HYB} #main a:not(.btn):not(.chip){color:var(--hyb-accent);text-underline-offset:3px}
${HYB} .why-btns{display:flex;gap:8px}
${HYB} .hyb-extra .do-next, ${HYB} .hyb-extra .acts{margin:0}
${HYB} .hyb-twin{display:flex;flex-direction:column;gap:14px;padding-top:18px;border-top:1px solid var(--line)}
${HYB} .hyb-twin h2{font-size:19px}
${HYB} .hyb-tbl{overflow-x:auto;max-width:100%;border:1px solid var(--line);border-radius:10px;background:var(--surface)}
${HYB} .hyb-tbl caption{text-align:left;padding:10px 12px 0;font-size:13px;color:var(--muted)}
${HYB} .hyb-tbl table{min-width:620px}
${HYB} .hyb-tbl tbody th{font:600 14px var(--body);text-transform:none;letter-spacing:0;color:var(--ink)}
${HYB} .hyb-tbl td, ${HYB} .hyb-tbl th[scope="row"]{font-variant-numeric:tabular-nums}
${HYB} .hyb-method{display:grid;grid-template-columns:minmax(0,14rem) minmax(0,1fr);gap:10px 18px;margin:0;font-size:14px}
${HYB} .hyb-method dt{font-weight:600}
${HYB} .hyb-method dd{margin:0;display:flex;flex-direction:column;gap:2px;color:var(--ink-2)}
${HYB} .hyb-method dd span{color:var(--muted);font-size:13px}
${HYB} .hyb-more{align-self:flex-start}
${HYB} .hyb-skel{display:flex;flex-direction:column;gap:16px}
${HYB} .hyb-sk{display:block;border-radius:10px;background:${HYB_MIX(8)}}
${HYB} .hyb-sk-a{height:34px;width:min(640px,92%)}
${HYB} .hyb-sk-b{height:24px;width:min(300px,60%)}
${HYB} .hyb-sk-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));gap:12px}
${HYB} .hyb-sk-row .hyb-sk{height:124px}
${HYB} .details{border-top:1px solid var(--line)}
${HYB} .panel, ${HYB} .why, ${HYB} .budget, ${HYB} .focus, ${HYB} .dcard, ${HYB} .act, ${HYB} .top-imps, ${HYB} .pr-card, ${HYB} .g-item{border-radius:12px}
@media (min-width:1100px){
${HYB} .top{position:fixed;inset:0 auto 0 0;width:224px;border-bottom:0;border-right:1px solid var(--line);background:var(--surface);overflow-y:auto}
${HYB} .top-in{flex-direction:column;align-items:stretch;height:100%;max-width:none;padding:22px 14px 18px;gap:14px}
${HYB} .brand{padding:0 10px 8px;font-size:19px}
${HYB} .top nav{flex:none}
${HYB} .views{flex-direction:column;gap:2px;overflow:visible}
${HYB} .views a{padding:9px 12px;border-bottom:0;border-radius:8px;font-size:14.5px;white-space:normal}
${HYB} .views a[aria-selected="true"]{background:var(--bg);color:var(--ink);box-shadow:inset 3px 0 0 var(--new)}
${HYB} .theme{margin-top:auto}
${HYB} .cmdk{justify-content:space-between}
${HYB} .cmdk span{display:inline}
${HYB} .wrap{margin-left:224px;max-width:none;padding-inline:max(40px,calc((100vw - 224px - 1120px) / 2))}
${HYB} .hyb-l3{display:block}
}
@media (max-width:760px){
${HYB} .hyb-with-pulse .hyb-l2-body{grid-template-columns:minmax(0,1fr)}
${HYB} .hyb-pulse{display:none}
${HYB} .hyb-method{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:520px){
${HYB} .wrap{gap:24px;padding-block:18px 56px}
${HYB} .hyb-tiles, ${HYB} .hyb-rank{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
${HYB} .hyb-tile{padding:12px 12px 10px;gap:8px}
${HYB} .hyb-num{padding-right:22px}
${HYB} .hyb-tile .info{top:4px;right:4px}
${HYB} .hyb-val{font-size:1.375rem}
${HYB} .hyb-dial ol{gap:4px}
${HYB} .hyb-step{gap:4px;padding:2px 8px 2px 3px;font-size:12.5px}
${HYB} .hyb-dial li+li::before{display:none}
${HYB} .scopebar .seg{flex-wrap:wrap}
${HYB} .views .hyb-ico{display:none}
}
@media (max-width:340px){
${HYB} .hyb-tiles, ${HYB} .hyb-rank{grid-template-columns:minmax(0,1fr)}
}
@media (prefers-reduced-motion:no-preference){
${HYB} .hyb-num::after, ${HYB} button.hyb-step, ${HYB} .views a{transition:background-color .12s ease-out,color .12s ease-out,box-shadow .12s ease-out}
}
@media (forced-colors:active){
${HYB} .hyb-mk, ${HYB} .hyb-seg.on, ${HYB} .hyb-dot{fill:CanvasText}
${HYB} .hyb-tk, ${HYB} .hyb-pf, ${HYB} .hyb-ps.on{stroke:CanvasText}
${HYB} .hyb-chip, ${HYB} .hyb-tile{border:2px solid CanvasText}
}
`;

export const hybridParadigm = {
  id: "hybrid",
  label: "Hybrid",
  blurb: "Verdict, then evidence: an answer capped by its evidence, a level dial, shared bullet scales and table twins.",
  tokens: HYB_TOKENS,
  css: HYB_CSS,
  frame: (view, html, ctx) => `<div class="hyb" data-hyb-level="${ctx.details ? 4 : ctx.metric ? 3 : 2}">${html}</div>`,
  nav: hybNav,
  present: hybPresent,
};
