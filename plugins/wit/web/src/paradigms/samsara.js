// Samsara: the dashboard as a wheel, in abstract geometry only. The hub holds the view's answer;
// the inner ring is its light and dark paths (each key number helping or hurting); the realms are
// Code › Delivery, Code, Cost, Practices, Practices › Tools and Coach (SAM_REALM_VIEWS and SAM_SPLITS),
// the current one turned to the top; the rim's twelve segments show how each key number moved over the range. Discover and
// Improvements are the next turn, a second wheel of two halves; the Glossary is the rim's legend.
// The picture is decorative (aria-hidden, out of the tab order): every number and every way round
// the wheel is also real text and real links beside it. Turning: the tabs (arrow keys), the turn
// links, a click on a realm, or dragging the wheel (realms turn the view, the rim turns the range).
// Every top-level name starts with "sam": the page bundles all paradigms into one scope.
import { esc } from "../format.js";
import { briefFor } from "../briefing.js";
import { numberInfo, pageKey, pendingTile, parseHash, RANGES, toHash, VIEWS } from "../nav.js";
import { PICS } from "../code/pics.js";
import { pathNum, polarToXY, ringSegment, segmentAngles, TAU } from "./geometry.js";
import { BAND_WORD, cvFrameCss, cvFramed, pctText, SEVERITY, tallyOf } from "./shared.js";
import { scOutside } from "../scene/stage.js";

/** The views that are realms themselves; each split realm of one of them is a realm too (samWheelOf). */
const SAM_REALM_VIEWS = ["code", "cost", "practices", "coach"];
const SAM_NEXT = ["improvements"];
/** A View's entry in its view's Views (its label and hint). */
const samPic = (view, pic) => PICS[view].find((p) => p.key === pic);
/** A split realm's place round the wheel, as pageKey writes a View: `view:pic`. */
const samPlaceOf = (x) => `${x.view}:${x.pic}`;
/**
 * The realms that stand for some of a view's Views rather than the whole view, one entry each: the view
 * and View its link opens (its place, `view:pic`), the Views that stand in it, its name, its question when
 * not its view's, and whether it stands just before its view round the wheel (else just after). Code ›
 * Delivery stands before Code, the realm Flow was (FLOW-14, UX-6); Practices' Tools realm holds Tools,
 * Products and Machine (what Setup held), after By practice, which stays the Practices realm (2.16 §6).
 * The wheel is built from this table (samWheelOf), so another such realm is one row.
 * @type {{ view: string, pic: string, pics: string[], label: string, question?: string, before?: boolean }[]}
 */
export const SAM_SPLITS = [
  { view: "code", pic: "delivery", pics: ["delivery"], label: samPic("code", "delivery").label, question: samPic("code", "delivery").hint, before: true },
  { view: "practices", pic: "tools", pics: ["tools", "products", "machine"], label: "Practices › Tools" },
];
const samSplitOf = (k) => SAM_SPLITS.find((x) => samPlaceOf(x) === k);
/**
 * The wheel a table of split realms makes: round it (`order`: every view in nav order, each split realm
 * just before or after its view), its realms in that order (the realm views and their split realms), and
 * the degrees each realm takes (`step`).
 * @param {{ view: string, pic: string, before?: boolean }[]} rows
 */
export function samWheelOf(rows) {
  const order = VIEWS.flatMap((v) => {
    const own = rows.filter((x) => x.view === v.key);
    return [...own.filter((x) => x.before).map(samPlaceOf), v.key, ...own.filter((x) => !x.before).map(samPlaceOf)];
  });
  const realms = order.filter((k) => SAM_REALM_VIEWS.includes(k.split(":")[0]));
  return { order, realms, step: 360 / realms.length };
}
/** Every place round the wheel, in order (samWheelOf's). */
export const samList = () => samWheelOf(SAM_SPLITS).order;
const { order: SAM_LIST, realms: SAM_REALMS, step: SAM_STEP } = samWheelOf(SAM_SPLITS);
/**
 * The realm a page stands in: a split realm when its View stands in one, else the view's own.
 * @param {string} view
 * @param {string | null} [pic]
 */
export const samRealmKey = (view, pic = null) => { const x = SAM_SPLITS.find((r) => r.view === view && r.pics.includes(pic ?? "")); return x ? samPlaceOf(x) : view; };
/** A realm's view and View, for its link. */
const samSplit = (k) => { const x = samSplitOf(k); return x ? [x.view, x.pic] : [k, null]; };
export const samHref = (k) => { const [v, pic] = samSplit(k); return `#${v}${pic ? `?pic=${pic}` : ""}`; };
const samGoAttrs = (k) => { const [v, pic] = samSplit(k); return `data-sam-go="${v}"${pic ? ` data-sam-pic="${pic}"` : ""}`; };
/** Each place's role on the wheel. */
const samRole = (k) => (k === "overview" ? "hub" : SAM_REALMS.includes(k) ? "realm" : SAM_NEXT.includes(k) ? "next" : "rim");
/** The tabs that start a group in the tab bar (the realms, the next turn, the rim's Glossary), each set off by a rule before it. */
const SAM_GROUP_TABS = ["realm", "next", "rim"].map((role) => VIEWS.find((v) => samRole(v.key) === role).key);
export const samLabel = (k) => samSplitOf(k)?.label ?? VIEWS.find((v) => v.key === k).label;
const samQuestion = (k) => samSplitOf(k)?.question ?? VIEWS.find((v) => v.key === samSplit(k)[0]).question;

const SAM_TALLY = { good: "helping", warn: "worth a look", bad: "hurting", unknown: "not judged" };
const SAM_GLYPH = { good: "✓", warn: "!", bad: "✕" };

/** What each page looked like when last read this visit, a Code View's under "code:<pic>": the wheel fills in as you go round it. */
const samSeen = new Map();
/** Forget the visit (tests start each from an empty wheel). */
export function samForget() {
  samSeen.clear();
}
/** Remembers a page's verdicts, newest last. */
function samRemember(view, pic, verdicts) {
  const k = pageKey(view, pic);
  samSeen.delete(k);
  samSeen.set(k, { verdicts });
}
/** The worst of a page's verdicts, as a severity. */
const samWorst = (seen) => Math.max(0, ...seen.verdicts.map((v) => SEVERITY[v]));
/**
 * What a realm looked like when last read: the view's, or on Code the View that needs a look most
 * (the one read last on a tie), so a failing test read on Tests still shows while Dependencies is open.
 */
function samSeenOf(k) {
  const mine = (key) => { const [v, pic] = key.split(":"); return samRealmKey(v, pic ?? null) === k; };
  const read = [...samSeen].filter(([key]) => mine(key)).map(([, v]) => v);
  return read.reduce((w, r) => (!w || samWorst(r) >= samWorst(w) ? r : w), undefined);
}

/** The key numbers' verdicts counted, in words, zeros left out: [[verdict, "2 helping"], …]. */
const samTally = (verdicts) => tallyOf(verdicts, SAM_TALLY);

// ---------- the picture ----------
const SAM_C = 320;
const SAM_R = { hub: 92, path0: 104, path1: 132, realm0: 146, realm1: 262, label: 232, bead: 180, rim0: 276, rim1: 300 };
const samXY = (r, a) => polarToXY(SAM_C, SAM_C, r, a);
const samText = (r, a, cls, text) => {
  const p = samXY(r, a);
  return `<text x="${pathNum(p.x)}" y="${pathNum(p.y)}" class="${cls}">${esc(text)}</text>`;
};

/** Small beads for a realm's key numbers (hollow ones when the realm is unread). */
function samMiniBeads(k, mid) {
  const seen = samSeenOf(k);
  const vs = seen ? seen.verdicts : ["none", "none", "none"];
  const step = 0.11;
  return vs.map((v, i) => {
    const p = samXY(SAM_R.bead, mid + (i - (vs.length - 1) / 2) * step);
    return `<circle cx="${pathNum(p.x)}" cy="${pathNum(p.y)}" r="6" class="sam-bead-mini s-${v}"/>`;
  }).join("");
}

/** The realm a briefing item's evidence is in: the realm its view and View stand in (a split's, SAM_SPLITS). */
const samRealmOf = (page) => samRealmKey(page.view, page.pic);
/** On Overview, the briefing's items as numbered beads on the realm their evidence is in, critical ones marked (in rank order). */
function samItemBeads(k, mid, items) {
  const mine = items.filter((x) => x.evidence && samRealmOf(x.evidence.page) === k);
  const step = 0.1;
  return mine.map((x, i) => {
    const p = samXY(SAM_R.bead, mid + (i - (mine.length - 1) / 2) * step);
    return `<g class="sam-ib${x.tier === 1 ? " crit" : ""}" data-item="${esc(x.id)}"><circle cx="${pathNum(p.x)}" cy="${pathNum(p.y)}" r="11"/><text x="${pathNum(p.x)}" y="${pathNum(p.y)}">${x.rank}</text></g>`;
  }).join("");
}

/** One realm (or half of the next turn): a sector linking to its view, its label and its beads (on Overview, the briefing's). */
function samSector(k, a0, a1, on, items = null) {
  const mid = (a0 + a1) / 2;
  return `<a href="${samHref(k)}" ${samGoAttrs(k)} tabindex="-1" class="sam-sector${on ? " on" : ""}"><title>${esc(`${samLabel(k)}: ${samQuestion(k)}`)}</title><path d="${ringSegment(SAM_C, SAM_C, SAM_R.realm0, SAM_R.realm1, a0, a1)}"/>${samText(SAM_R.label, mid, `sam-rl${on ? " on" : ""}`, samLabel(k))}${items ? samItemBeads(k, mid, items) : samMiniBeads(k, mid)}</a>`;
}

/** Spokes between the sectors. */
const samSpokes = (angles) =>
  angles.map((a) => {
    const p0 = samXY(SAM_R.realm0 - 6, a);
    const p1 = samXY(SAM_R.realm1 + 6, a);
    return `<line x1="${pathNum(p0.x)}" y1="${pathNum(p0.y)}" x2="${pathNum(p1.x)}" y2="${pathNum(p1.y)}" class="sam-spoke"/>`;
  }).join("");

/** The realms ring: the realms with `view` (a place, samRealmKey) turned to the top (Delivery at the top off the realms); on Overview, with the briefing's items as beads. */
function samRealmRing(view, items = null) {
  const cur = Math.max(0, SAM_REALMS.indexOf(view));
  const w = TAU / SAM_REALMS.length;
  const gap = 0.035;
  const sectors = SAM_REALMS.map((k, i) => {
    const mid = (i - cur) * w;
    return samSector(k, mid - w / 2 + gap / 2, mid + w / 2 - gap / 2, k === view, items);
  }).join("");
  return `<g class="sam-realm-ring">${sectors}${samSpokes(SAM_REALMS.map((_, i) => (i - cur) * w - w / 2))}</g>`;
}

/** The next turn: Improvements' four Views (Discover is its Next since 2.16) as quarters, the one shown at the top. */
function samNextRing(pic) {
  const gap = 0.035;
  const ps = PICS.improvements;
  const w = TAU / ps.length;
  const cur = Math.max(0, ps.findIndex((p) => p.key === pic));
  const sectors = ps.map((p, i) => {
    const mid = (i - cur) * w;
    const on = i === cur;
    return `<a href="${toHash({ view: "improvements", pic: p.key })}" data-sam-go="improvements" data-sam-pic="${p.key}" tabindex="-1" class="sam-sector${on ? " on" : ""}"><title>${esc(`${p.label}: ${p.hint}`)}</title><path d="${ringSegment(SAM_C, SAM_C, SAM_R.realm0, SAM_R.realm1, mid - w / 2 + gap / 2, mid + w / 2 - gap / 2)}"/>${samText(SAM_R.label, mid, `sam-rl${on ? " on" : ""}`, p.label)}</a>`;
  }).join("");
  return `<g class="sam-next-wheel">${sectors}${samSpokes(ps.map((_, i) => (i - cur) * w - w / 2))}</g>`;
}

/** The light and dark paths: one arc per key number, coloured by its verdict. */
function samPaths(nums) {
  return segmentAngles(nums.length, 0.06)
    .map((s, i) => `<path d="${ringSegment(SAM_C, SAM_C, SAM_R.path0, SAM_R.path1, s.a0, s.a1)}" class="sam-path s-${nums[i].verdict}"/>`)
    .join("");
}

/**
 * The rim's twelve segments: each key number owns an equal run of them, in the same order as the
 * paths. A rising number brightens clockwise, a falling one fades, a flat one holds; a number with
 * no trend leaves its run empty. The colour is the trend's verdict.
 */
function samRimSegments(nums) {
  const n = nums.length;
  return segmentAngles(12, 0.03).map((s, j) => {
    const i = Math.floor((j * n) / 12);
    const t = nums[i]?.trend;
    const own = Array.from({ length: 12 }, (_, x) => x).filter((x) => Math.floor((x * n) / 12) === i);
    const at = own.indexOf(j);
    const ramp = (at + 1) / own.length;
    const o = !t ? 0 : t.dir === "up" ? 0.3 + 0.7 * ramp : t.dir === "down" ? 1 - 0.7 * (ramp - 1 / own.length) : 0.6;
    return `<path d="${ringSegment(SAM_C, SAM_C, SAM_R.rim0, SAM_R.rim1, s.a0, s.a1)}" class="sam-seg ${t ? `t-${t.status}` : "none"}" style="--sam-o:${pathNum(o)}"/>`;
  }).join("");
}

/** The whole wheel for a view's model. */
function samWheel(view, m) {
  const verdicts = m.keyNumbers.map((n) => n.verdict);
  // The hub on Overview says how many are critical, as the briefing ranks them (OVER-1).
  const crit = m.briefing?.totals.critical;
  const tally = crit == null ? samTally(verdicts).map(([, t]) => t).join(" · ") : `${crit || "none"} critical`;
  const ring = samRole(view) === "next" ? samNextRing(m.pic) : samRealmRing(view, m.briefing?.items ?? null);
  const hubOn = view === "overview" ? " on" : "";
  return `<figure class="sam-wheel" aria-hidden="true" data-sam-wheel="${view}"><svg viewBox="0 0 640 640" focusable="false">
<g class="sam-rot"><g class="sam-rim"><circle cx="${SAM_C}" cy="${SAM_C}" r="${SAM_R.rim1 + 8}" class="sam-rim-bg"/>${samRimSegments(m.keyNumbers)}</g>${ring}<g class="sam-paths">${samPaths(m.keyNumbers)}</g></g>
<a href="#overview" data-sam-go="overview" tabindex="-1" class="sam-hub-a"><title>Overview: the hub</title><circle cx="${SAM_C}" cy="${SAM_C}" r="${SAM_R.hub}" class="sam-hub${hubOn}"/><circle cx="${SAM_C}" cy="${SAM_C}" r="${SAM_R.hub - 7}" class="sam-hub-ring"/>${samText(-4, 0, "sam-hub-l", samLabel(view))}${samText(-28, 0, "sam-hub-t", tally)}</a>
</svg><figcaption>Click a realm to visit it. Drag the wheel to turn it; drag the rim to change the time range.</figcaption></figure>`;
}

/** The outline shown while a view's first numbers load. */
const samGhost = () =>
  `<figure class="sam-wheel sam-ghost" aria-hidden="true"><svg viewBox="0 0 640 640" focusable="false">${[SAM_R.rim1, SAM_R.realm1, SAM_R.realm0, SAM_R.path0, SAM_R.hub].map((r) => `<circle cx="${SAM_C}" cy="${SAM_C}" r="${r}"/>`).join("")}</svg></figure>`;

// ---------- the words beside it ----------
function samEyebrow(view) {
  const role = samRole(view);
  if (role === "hub") return `The hub · ${SAM_REALMS.filter((k) => samSeenOf(k)).length} of ${SAM_REALMS.length} realms read`;
  if (role === "realm") return `Realm ${SAM_REALMS.indexOf(view) + 1} of ${SAM_REALMS.length} · ${samLabel(view)}`;
  return `${role === "next" ? "The next turn" : "The rim"} · ${samLabel(view)}`;
}

/** What moved over the range, in words: the rim's text. */
function samMoved(nums) {
  const moved = nums.filter((n) => n.trend && n.trend.dir !== "flat");
  const words = moved.map((n, i) => `${i ? n.label.toLowerCase() : n.label} ${n.trend.dir === "up" ? "rose" : "fell"} ${pctText(n.trend.pct)}`);
  return `<p class="sam-moved"><b>What changed</b> ${esc(words.length ? `${words.join("; ")}.` : "No key number moved by 5% or more over the range.")}</p>`;
}

/** One key number as a bead: opens "Why?", with its ⓘ beside it. */
function samBead(n, i) {
  // A number still waiting for its answer (Overview's briefing tiles, PERF-6): its label and a placeholder, no Why? yet.
  if (n.pending) return pendingTile(n.id, n.label, { cls: "sam-bead", attrs: ` style="--sam-i:${i}"`, lead: '<span class="sam-dot" aria-hidden="true"></span>' });
  const t = n.trend;
  const trend = t ? `<span class="trend t-${t.status}" title="${esc(`Trend: ${t.dir} ${pctText(t.pct)}`)}"><span aria-hidden="true">${t.arrow}</span><span class="sr">${esc(`trend ${t.dir} ${pctText(t.pct)}`)}</span></span>` : "";
  const band = n.value == null ? "No data yet" : SAM_GLYPH[n.verdict] ? `<span aria-hidden="true">${SAM_GLYPH[n.verdict]}</span> ${BAND_WORD[n.verdict]}` : "";
  return `<div class="num sam-bead s-${n.verdict}${n.open ? " open" : ""}" data-metric="${esc(n.id)}" id="m-${esc(n.id.replace(/\./g, "-"))}" style="--sam-i:${i}">
    <button type="button" class="num-main" data-act="why" data-metric="${esc(n.id)}" aria-expanded="${n.open}" aria-controls="why-panel"><span class="sam-dot" aria-hidden="true"></span><span class="num-label">${esc(n.label)}</span><span class="num-val">${esc(n.display)}${trend}</span><span class="num-band">${band}</span><span class="sam-why">Why?</span></button>
    ${numberInfo(n.id, n.label)}
  </div>`;
}

/** Back one place and on one, round the whole wheel (a split realm is a place of its own). */
function samTurn(view) {
  const i = SAM_LIST.indexOf(view);
  const prev = SAM_LIST[(i + SAM_LIST.length - 1) % SAM_LIST.length];
  const next = SAM_LIST[(i + 1) % SAM_LIST.length];
  return `<nav class="sam-turn" aria-label="Turn the wheel"><a href="${samHref(prev)}" ${samGoAttrs(prev)} rel="prev"><span aria-hidden="true">←</span> ${esc(samLabel(prev))}</a><a href="${samHref(next)}" ${samGoAttrs(next)} rel="next">${esc(samLabel(next))} <span aria-hidden="true">→</span></a></nav>`;
}

/**
 * The wheel as a list, for narrow screens where the wheel is hidden (the CSS shows it only there):
 * every view as a link by its place, the current one marked, with what was last read of it.
 */
function samRealmList(view) {
  const item = (k) => {
    const role = samRole(k);
    const seen = samSeenOf(k);
    const tally = role === "rim" ? "" : `<span class="sam-tally">${esc(seen ? samTally(seen.verdicts).map(([, t]) => t).join(" · ") : "Not read yet this visit")}</span>`;
    return `<li class="sam-r sam-${role}"${role === "realm" ? ` style="--sam-i:${SAM_REALMS.indexOf(k)}"` : ""}><a href="${samHref(k)}" ${samGoAttrs(k)}${k === view ? ' aria-current="page"' : ""}><span class="sam-glyph" aria-hidden="true"></span>${esc(samLabel(k))}</a>${tally}</li>`;
  };
  return `<nav class="sam-realms" aria-label="Around the wheel"><ul class="sam-list">${SAM_LIST.map(item).join("")}</ul></nav>`;
}

/** A view's summary: the wheel and its answer, the beads, Classic's Why?, extras and details, the narrow screens' list. */
function samPresent(view, m, ctx) {
  if (m.loading) return `<div class="sam-loading"${m.headlineLive ? ' role="status" aria-busy="true"' : ""}>${samGhost()}<p class="meta">Turning the wheel…</p></div>`;
  samRemember(view, m.pic, m.keyNumbers.map((n) => n.verdict));
  // The wheel and its words go by the page's place: Code › Delivery is a realm of its own.
  const k = samRealmKey(view, m.pic);
  const tally = samTally(m.keyNumbers.map((n) => n.verdict));
  const balance = tally.length ? `<p class="sam-balance">${tally.map(([k, t]) => `<span class="sam-k k-${k}">${esc(t)}</span>`).join("")}</p>` : "";
  const coach = m.coachLine ? `<p class="coach-line"><a href="#coach">${esc(m.coachLine)}</a></p>` : "";
  const details = m.details.toggle ? `<button type="button" class="btn more" data-act="details" aria-expanded="${!!ctx.details}" aria-controls="det-${esc(view)}">${ctx.details ? "Hide details" : "Show details"}</button>` : "";
  // On Overview the briefing's turns sit beside the wheel, which stays in view (sticky) while they scroll.
  const turns = m.briefingParts ? `<div class="sam-turns">${briefFor(m.briefingParts, SAM_BRIEF)}</div>` : "";
  return `<div class="sam-stage${turns ? " sam-briefing" : ""}">${samWheel(k, m)}<div class="sam-answer"><p class="sam-eyebrow">${esc(samEyebrow(k))}</p>${m.lens}<p class="headline"${m.headlineLive ? ' aria-live="polite"' : ""}>${m.headlineHtml}</p>${m.alert}${balance}${samMoved(m.keyNumbers)}${coach}${samTurn(k)}${turns}</div></div>
<div class="sam-beads">${m.keyNumbers.map(samBead).join("")}</div>
${m.why.html}
${turns ? "" : cvFramed("samsara", m)}
${details}
${samRealmList(k)}`;
}

// ---------- turning ----------
/**
 * The hash for turning to `view` (and, on the next turn, one of Improvements' Views): the scope and design kept, the Why? and details left behind.
 * @param {string} hash
 * @param {string} view
 * @param {string | null | undefined} [pic]
 */
export const samGoHash = (hash, view, pic = null) => {
  const cur = parseHash(hash);
  // Off a split realm to its view's realm is the view's own (Delivery to the Map, Tools to By practice), not the View kept.
  return toHash({ ...cur, view, ...(pic ? { pic } : samSplitOf(samRealmKey(cur.view, cur.pic)) ? { pic: null } : {}), metric: null, details: false });
};

/** Which way the wheel turns from one view (or realm, as Practices' Tools) to another, the short way round; null for no turn. */
export function samTurnDir(from, to) {
  const n = SAM_LIST.length;
  const [a, b] = [SAM_LIST.indexOf(from), SAM_LIST.indexOf(to)];
  if (a < 0 || b < 0 || a === b) return null;
  return (b - a + n) % n <= n / 2 ? "fwd" : "back";
}

/**
 * Whole steps for a drag of `delta` radians (clockwise positive). The realms: a clockwise drag
 * brings the realm on the left to the top, one step back per realm's share of a turn. The rim: clockwise
 * is a longer range, one step per twelfth.
 */
export function samDragSteps(delta, ring) {
  return (ring === "rim" ? Math.round(delta / (TAU / 12)) : -Math.round(delta / (TAU / SAM_REALMS.length))) || 0;
}

/** The range `steps` along from `range` (an unknown one reads as 7 days), held at the ends. */
export function samRangeStep(range, steps) {
  const i = RANGES.includes(range) ? RANGES.indexOf(range) : RANGES.indexOf("7d");
  return RANGES[Math.min(RANGES.length - 1, Math.max(0, i + steps))];
}

/** Where a view puts the wheel: which ring it shows and how far round that ring its layout stands, in degrees. */
export function samRingAt(view) {
  if (samRole(view) === "next") return { ring: "next", deg: SAM_NEXT.indexOf(view) * 180 };
  return { ring: "realms", deg: Math.max(0, SAM_REALMS.indexOf(view)) * SAM_STEP };
}

/**
 * The angle (degrees, clockwise) a new view's wheel starts at so that it picks up where the old one
 * stood, then turns to rest at 0: how far round the ring the new view's realm was, the short way.
 * Onto the other ring (the next turn) it is one realm's step either way; no turn is 0.
 */
export function samTurnFrom(from, to) {
  const dir = samTurnDir(from, to);
  if (!dir) return 0;
  const [a, b] = [samRingAt(from), samRingAt(to)];
  if (a.ring !== b.ring) return dir === "fwd" ? SAM_STEP : -SAM_STEP;
  return ((((b.deg - a.deg) % 360) + 540) % 360) - 180;
}

/** How long a turn of the wheel takes, in ms; the answer beside it rises a little faster. */
export const SAM_TURN_MS = 900;
const SAM_RISE_MS = 700;

/**
 * The page's wiring while Samsara is the design (its `mount`): turning links keep the scope,
 * dragging the wheel turns it, and a turn plays from script on one clock. The shell re-renders a
 * view's summary (new nodes) each time its data arrives and every ten seconds on Overview, so the
 * turn is kept here, not in the DOM: each new wheel of the turned-to view is animated from the
 * turn's start angle with its clock set to the time already gone, so a re-render mid-turn carries
 * on where it was and one after the turn plays nothing. A drag let go turns on from where it was
 * let go. Returns the dispose that removes every listener, the observer and any turn.
 */
export function samMount(doc, win) {
  /** The place on screen: a view, or the split realm its View stands in (Code › Delivery; Practices' Tools for Tools, Products and Machine). */
  const placeOf = (hash) => {
    const h = parseHash(hash);
    return samRealmKey(h.view, h.pic);
  };
  let last = placeOf(win.location.hash);
  let drag = null;
  let swallow = false;
  let turn = null;
  let held = null;
  const still = () => win.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clearDrag = (w) => {
    w.style.removeProperty("--sam-drag");
    w.classList.remove("sam-dragging", "sam-dragging-rim");
  };
  const paintDrag = () => {
    drag.w.style.setProperty("--sam-drag", `${Math.round((drag.delta * 180) / Math.PI)}deg`);
    drag.w.classList.add(drag.ring === "rim" ? "sam-dragging-rim" : "sam-dragging");
  };
  /** Lets go of a wheel held where a drag left it; returns the angle it was held at. */
  const release = () => {
    if (!held) return 0;
    const h = held;
    held = null;
    clearDrag(h.w);
    return h.deg;
  };
  /** Plays the turn on a wheel of its view, on the turn's clock, once per node. */
  const spin = (w) => {
    if (w.dataset.samWheel !== turn.view || turn.done.has(w)) return;
    turn.done.add(w);
    const now = win.performance.now();
    turn.t0 ??= now;
    const t = now - turn.t0;
    if (t >= SAM_TURN_MS) return;
    const play = (el, frames, duration, easing) => {
      el.animate(frames, { duration, easing }).currentTime = t;
    };
    if (turn.from) play(w.querySelector(turn.part), [{ transform: `rotate(${turn.from}deg)` }, { transform: "rotate(0deg)" }], SAM_TURN_MS, SAM_EASE);
    if (turn.rise) for (const el of w.closest(".sam").querySelectorAll(".sam-answer, .sam-beads")) play(el, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], SAM_RISE_MS, "ease-out");
  };
  /** After any change to the page: a drag whose wheel was re-rendered carries on on the new one; the turn plays on new wheels. */
  const scan = () => {
    if (drag && !drag.w.isConnected) {
      const w = doc.querySelector(`[data-sam-wheel="${drag.view}"]`);
      if (w) {
        drag.w = w;
        if (drag.moved) paintDrag();
      }
    }
    if (turn) for (const w of doc.querySelectorAll("[data-sam-wheel]")) spin(w);
  };
  /** Starts a turn of `part` (the whole wheel or the rim) on `view`'s wheel from `from` degrees; under reduced motion, none. */
  const turnTo = (view, part, from, rise) => {
    turn = still() ? null : { view, part, from: Math.round(from * 10) / 10, rise, t0: null, done: new WeakSet() };
    scan();
  };
  const onHash = () => {
    const v = placeOf(win.location.hash);
    const from = samTurnFrom(last, v) + release();
    const moved = v !== last;
    last = v;
    if (moved) turnTo(v, ".sam-rot", from, true);
  };
  const onClick = (e) => {
    if (swallow) {
      swallow = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const a = e.target.closest?.("a[data-sam-go]");
    if (!a) return;
    e.preventDefault();
    win.location.hash = samGoHash(win.location.hash, a.dataset.samGo, a.dataset.samPic);
  };
  const angle = (d, e) => Math.atan2(e.clientX - d.cx, d.cy - e.clientY);
  const onDown = (e) => {
    const w = e.target.closest?.("[data-sam-wheel]");
    if (!w) return;
    // A press mid-turn stops the turn there, so the drag and the turn never fight over the wheel.
    if (turn) {
      turn = null;
      for (const a of w.getAnimations({ subtree: true })) a.cancel();
    }
    const r = w.querySelector("svg").getBoundingClientRect();
    const d = { w, view: w.dataset.samWheel, cx: r.left + r.width / 2, cy: r.top + r.height / 2, x: e.clientX, y: e.clientY, moved: false, delta: 0 };
    d.a0 = angle(d, e);
    d.ring = Math.hypot(e.clientX - d.cx, e.clientY - d.cy) > (r.width / 2) * 0.84 ? "rim" : "realm";
    drag = d;
  };
  const onMove = (e) => {
    if (!drag) return;
    drag.moved ||= Math.hypot(e.clientX - drag.x, e.clientY - drag.y) >= 6;
    if (!drag.moved) return;
    const raw = angle(drag, e) - drag.a0;
    drag.delta = Math.atan2(Math.sin(raw), Math.cos(raw));
    paintDrag();
  };
  const end = (commit) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (!d.moved) return clearDrag(d.w);
    const deg = (d.delta * 180) / Math.PI;
    const steps = commit ? samDragSteps(d.delta, d.ring) : 0;
    if (steps && d.ring === "realm") {
      // Held where it was let go until the new view is shown; the new wheel turns on from there.
      held = { w: d.w, deg };
      const cur = Math.max(0, SAM_REALMS.indexOf(placeOf(win.location.hash)));
      const n = SAM_REALMS.length;
      win.location.hash = samGoHash(win.location.hash, ...samSplit(SAM_REALMS[(((cur + steps) % n) + n) % n]));
    } else {
      // The rim (or a drag that turned nothing) eases back from where it was let go.
      clearDrag(d.w);
      turnTo(d.view, d.ring === "rim" ? ".sam-rim" : ".sam-rot", deg, false);
      if (steps) doc.querySelector(`#ranges [data-r="${samRangeStep(doc.querySelector("#ranges [aria-pressed=true]")?.dataset.r, steps)}"]`).click();
    }
    // Only then swallow the click the browser sends after the drag (never the range button's own).
    swallow = true;
    win.setTimeout(() => { swallow = false; }, 0);
  };
  const onUp = () => end(true);
  const onCancel = () => end(false);
  const docListeners = [["click", onClick, true], ["pointerdown", onDown, false], ["pointermove", onMove, false], ["pointerup", onUp, false], ["pointercancel", onCancel, false]];
  // Re-renders are seen by an observer where there is one; without it the turn still plays on the wheel already shown.
  const observer = win.MutationObserver ? new win.MutationObserver((recs) => scOutside(recs) && scan()) : null;
  observer?.observe(doc.documentElement, { childList: true, subtree: true });
  win.addEventListener("hashchange", onHash);
  for (const [k, f, capture] of docListeners) doc.addEventListener(k, f, capture);
  return () => {
    win.removeEventListener("hashchange", onHash);
    for (const [k, f, capture] of docListeners) doc.removeEventListener(k, f, capture);
    observer?.disconnect();
    turn = null;
    release();
    drag = null;
  };
}

// ---------- tabs ----------
/** The view tabs, each with a glyph of its place: a dot for the hub, its share of the turn for a realm, rings for the rest. */
function samNav(views) {
  return views
    .map((v) => {
      const role = samRole(v.key);
      const i = SAM_REALMS.indexOf(v.key);
      return `<a href="#${v.key}" role="tab" id="tab-${v.key}" data-view="${v.key}" class="sam-tab sam-${role}"${role === "realm" ? ` style="--sam-i:${i}"` : ""} aria-controls="panel-${v.key}"><span class="sam-glyph" aria-hidden="true"></span>${esc(v.label)}</a>`;
    })
    .join("");
}

// ---------- look ----------
const SAM_P = ':root[data-paradigm="samsara"]';
/** The turn's ease, in and out (samsara.spec judges a turn's steps by how fast it can move). */
export const SAM_EASE = "cubic-bezier(.65,0,.35,1)";
const SAM_CSS = `
${SAM_P} body{background:radial-gradient(1100px 520px at 50% -8%,var(--sam-glow),transparent 70%) no-repeat,var(--bg)}
${SAM_P} .top{background:var(--bg)}
${SAM_P} .views{gap:2px;align-items:center;padding-block:6px}
${SAM_P} .views a.sam-tab{display:inline-flex;align-items:center;gap:5px;padding:6px 8px;border:0;border-radius:999px;color:var(--muted);font:600 13px var(--body)}
${SAM_P} .views a.sam-tab:hover{color:var(--ink);background:var(--sam-wash)}
${SAM_P} .views a.sam-tab[aria-selected="true"]{color:var(--ink);background:var(--surface);box-shadow:inset 0 0 0 1.5px var(--sam-accent)}
${SAM_P} .views a.sam-tab:focus-visible{outline:2px solid var(--new);outline-offset:1px}
${SAM_GROUP_TABS.map((k) => `${SAM_P} #tab-${k}`).join(",")}{margin-left:9px;position:relative;overflow:visible}
${SAM_GROUP_TABS.map((k) => `${SAM_P} #tab-${k}::before`).join(",")}{content:"";position:absolute;left:-6px;top:25%;bottom:25%;width:1px;background:var(--line)}
${SAM_P} .sam-glyph{flex:none;display:inline-block;width:11px;height:11px;border-radius:50%}
${SAM_P} .sam-hub .sam-glyph{background:radial-gradient(circle,var(--sam-accent) 0 2.5px,transparent 3px);box-shadow:inset 0 0 0 1.5px var(--sam-accent)}
${SAM_P} .sam-realm .sam-glyph{background:conic-gradient(from calc(var(--sam-i) * ${SAM_STEP}deg - ${SAM_STEP / 2}deg),var(--sam-accent) 0 ${SAM_STEP}deg,var(--sam-faint) ${SAM_STEP}deg 360deg)}
${SAM_P} .sam-next .sam-glyph{box-shadow:inset 0 0 0 1.5px var(--sam-accent),inset 0 0 0 3.5px transparent;background:radial-gradient(circle,transparent 0 2px,var(--sam-accent) 2.5px 3.5px,transparent 4px)}
${SAM_P} .sam-rim .sam-glyph{border:1.5px dashed var(--muted)}
${SAM_P} .wrap{gap:44px;max-width:1320px}
${SAM_P} .top-in{max-width:1320px}
${SAM_P} h1{font-weight:600;letter-spacing:-.01em}
${SAM_P} .lede{font-family:var(--display);font-style:italic;color:var(--ink-2)}
${SAM_P} .btn,${SAM_P} .scopebar select{border-radius:999px}
${SAM_P} .seg{border-radius:14px}
${SAM_P} .seg button[aria-pressed="true"],${SAM_P} .seg button[role="radio"][aria-checked="true"]{background:var(--sam-accent);color:var(--surface)}
${SAM_P} .sam{display:flex;flex-direction:column;gap:30px}
${SAM_P} .sam-stage{display:grid;grid-template-columns:minmax(0,520px) minmax(0,1fr);gap:clamp(24px,4.5vw,64px);align-items:center}
${SAM_P} .sam-wheel{margin:0;width:100%;max-width:520px;justify-self:center;display:flex;flex-direction:column;align-items:center;gap:10px;user-select:none;-webkit-user-select:none}
${SAM_P} .sam-wheel svg{width:100%;height:auto;display:block;overflow:visible;touch-action:none;cursor:grab}
${SAM_P} .sam-wheel figcaption{font-size:12.5px;color:var(--muted);text-align:center;max-width:40ch}
${SAM_P} .sam-dragging svg,${SAM_P} .sam-dragging-rim svg{cursor:grabbing}
${SAM_P} .sam-rim-bg{fill:none;stroke:var(--sam-line);stroke-width:1}
${SAM_P} .sam-seg{fill:var(--sam-rim);fill-opacity:var(--sam-o)}
${SAM_P} .sam-seg.t-good{fill:var(--sam-help)}
${SAM_P} .sam-seg.t-bad{fill:var(--sam-hurt)}
${SAM_P} .sam-seg.none{fill:none;stroke:var(--sam-faint);stroke-width:1;stroke-dasharray:2 4}
${SAM_P} .sam-sector{cursor:pointer}
${SAM_P} .sam-sector path{fill:var(--sam-realm);stroke:var(--sam-line);stroke-width:1;transition:fill .25s}
${SAM_P} .sam-sector:hover path{fill:var(--sam-realm-hover)}
${SAM_P} .sam-sector.on path{fill:var(--sam-realm-on);stroke:var(--sam-accent);stroke-width:1.5}
${SAM_P} .sam-rl{font:650 13px var(--body);letter-spacing:.16em;text-transform:uppercase;fill:var(--ink-2);text-anchor:middle;dominant-baseline:middle}
${SAM_P} .sam-rl.on{fill:var(--ink)}
${SAM_P} .sam-spoke{stroke:var(--sam-spoke);stroke-width:1.2}
${SAM_P} .sam-bead-mini{stroke:var(--surface);stroke-width:2}
${SAM_P} .sam-bead-mini.s-good,${SAM_P} .sam-path.s-good{fill:var(--sam-help)}
${SAM_P} .sam-bead-mini.s-warn,${SAM_P} .sam-path.s-warn{fill:var(--sam-warn)}
${SAM_P} .sam-bead-mini.s-bad,${SAM_P} .sam-path.s-bad{fill:var(--sam-hurt)}
${SAM_P} .sam-bead-mini.s-unknown,${SAM_P} .sam-path.s-unknown{fill:var(--sam-faint)}
${SAM_P} .sam-bead-mini.s-none{fill:none;stroke:var(--sam-faint);stroke-width:1.5;stroke-dasharray:2 2.4}
${SAM_P} .sam-path{stroke:var(--bg);stroke-width:2}
${SAM_P} .sam-hub{fill:var(--ink)}
${SAM_P} .sam-hub.on{fill:var(--sam-accent)}
${SAM_P} .sam-hub-ring{fill:none;stroke:var(--bg);stroke-opacity:.35;stroke-width:1}
${SAM_P} .sam-hub-a{cursor:pointer}
${SAM_P} .sam-hub-l{font:600 25px var(--display);fill:var(--bg);text-anchor:middle;dominant-baseline:middle}
${SAM_P} .sam-hub-t{font:500 11.5px var(--body);fill:var(--bg);fill-opacity:.82;text-anchor:middle;dominant-baseline:middle}
${SAM_P} .sam-rot,${SAM_P} .sam-rim{transform-origin:320px 320px;transform-box:view-box}
${SAM_P} .sam-dragging .sam-rot,${SAM_P} .sam-dragging-rim .sam-rim{transform:rotate(var(--sam-drag,0deg))}
${SAM_P} .sam-ghost circle{fill:none;stroke:var(--sam-line);stroke-width:1.5}
${SAM_P} .sam-ghost svg{animation:sam-breathe 2.4s ease-in-out infinite alternate;max-width:320px}
${SAM_P} .sam-loading{display:flex;flex-direction:column;align-items:center;gap:12px;padding-block:24px}
@keyframes sam-breathe{from{opacity:.45}to{opacity:1}}
${SAM_P} .sam-answer{display:flex;flex-direction:column;gap:14px;min-width:0}
${SAM_P} .sam-briefing{align-items:start}
${SAM_P} .sam-ib circle{fill:var(--surface);stroke:var(--sam-help);stroke-width:2}
${SAM_P} .sam-ib text{font:700 12px var(--body);fill:var(--ink);text-anchor:middle;dominant-baseline:central}
${SAM_P} .sam-ib.crit circle{fill:var(--miss);stroke:var(--miss)}
${SAM_P} .sam-ib.crit text{fill:var(--surface)}
${SAM_P} .sam-briefing .sam-wheel{position:sticky;top:16px;align-self:start}
${SAM_P} .sam-turns{display:flex;flex-direction:column;gap:18px;min-width:0}
${SAM_P} .sam-eyebrow{margin:0;font:700 12px/1.3 var(--body);letter-spacing:.16em;text-transform:uppercase;color:var(--sam-accent)}
${SAM_P} .sam .headline{margin:0;font:500 clamp(21px,2.5vw,29px)/1.32 var(--display);max-width:34ch;color:var(--ink);text-wrap:pretty}
${SAM_P} .sam-balance{margin:0;display:flex;flex-wrap:wrap;gap:8px}
${SAM_P} .sam-k{display:inline-flex;align-items:center;gap:7px;font:600 13px var(--body);padding:4px 12px 4px 9px;border-radius:999px;background:var(--surface);border:1px solid var(--line);color:var(--ink-2)}
${SAM_P} .sam-k::before{content:"";width:9px;height:9px;border-radius:50%;background:var(--sam-faint)}
${SAM_P} .sam-k.k-good::before{background:var(--sam-help)}
${SAM_P} .sam-k.k-warn::before{background:var(--sam-warn)}
${SAM_P} .sam-k.k-bad::before{background:var(--sam-hurt)}
${SAM_P} .sam-moved{margin:0;color:var(--ink-2);font-size:14.5px;max-width:58ch}
${SAM_P} .sam-moved b{display:block;font:700 11.5px/1.6 var(--body);letter-spacing:.16em;text-transform:uppercase;color:var(--muted)}
${SAM_P} .sam .coach-line{margin:0}
${SAM_P} .sam-turn{display:flex;gap:10px;flex-wrap:wrap;margin-top:4px}
${SAM_P} .sam-turn a{display:inline-flex;gap:8px;align-items:center;font:600 13.5px var(--body);color:var(--ink);text-decoration:none;padding:8px 15px;border-radius:999px;border:1px solid var(--line);background:var(--surface)}
${SAM_P} .sam-turn a:hover{border-color:var(--sam-accent)}
${SAM_P} .sam-beads{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,215px),1fr));gap:14px}
${SAM_P} .sam .num{background:var(--surface);border:1px solid var(--line);border-radius:22px;box-shadow:0 1px 0 var(--sam-line)}
${SAM_P} .sam .num.s-good,${SAM_P} .sam .num.s-warn,${SAM_P} .sam .num.s-bad{border-left:1px solid var(--line)}
${SAM_P} .sam .num.open{border-color:var(--sam-accent);box-shadow:0 0 0 1.5px var(--sam-accent)}
${SAM_P} .sam .num-main{padding:18px 46px 16px 20px;border-radius:22px;gap:6px}
${SAM_P} .sam .num-main:hover{background:var(--sam-wash)}
${SAM_P} .sam-dot{width:14px;height:14px;border-radius:50%;background:var(--sam-faint);box-shadow:0 0 0 4px var(--sam-wash);margin-bottom:4px}
${SAM_P} .sam .s-good .sam-dot{background:var(--sam-help)}
${SAM_P} .sam .s-warn .sam-dot{background:var(--sam-warn)}
${SAM_P} .sam .s-bad .sam-dot{background:var(--sam-hurt)}
${SAM_P} .sam .num-val{font:600 30px/1.1 var(--display)}
${SAM_P} .sam-why{font:650 12px var(--body);color:var(--sam-accent);letter-spacing:.06em;margin-top:4px}
${SAM_P} .sam .info{top:12px;right:12px}
${SAM_P} .sam .why,${SAM_P} .sam .do-next,${SAM_P} .sam .top-imps,${SAM_P} .details .panel{border-radius:20px}
${SAM_P} .sam .btn.more{align-self:flex-start}
${SAM_P} .sam-realms{display:none}
${SAM_P} .sam-list{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
${SAM_P} .sam-r{position:relative;display:flex;flex-direction:column;gap:2px;padding:9px 12px;border-radius:14px;border:1px solid var(--line);background:var(--surface)}
${SAM_P} .sam-r:has(a[aria-current]){border-color:var(--sam-accent);box-shadow:inset 0 0 0 1px var(--sam-accent);background:var(--sam-wash)}
${SAM_P} .sam-r a{display:inline-flex;align-items:center;gap:8px;font:650 14px var(--body);color:var(--ink);text-decoration:none;align-self:flex-start}
${SAM_P} .sam-r a::after{content:"";position:absolute;inset:0;border-radius:14px}
${SAM_P} .sam-tally{font-size:12px;color:var(--ink-2)}
${SAM_P} .num-val,${SAM_P} .sam-tally,${SAM_P} .sam-k{font-variant-numeric:tabular-nums}
@media (max-width:860px){${SAM_P} .sam-stage{grid-template-columns:1fr}${SAM_P} .sam-wheel{max-width:440px}}
@media (max-width:560px){${SAM_P} .sam-wheel{display:none}${SAM_P} .sam-realms{display:block}${SAM_P} .sam .headline{font-size:21px}${SAM_P} .sam .num-val{font-size:26px}${SAM_P} .sam-beads{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}${SAM_P} .sam .num-main{padding:14px 34px 12px 14px}${SAM_P} .sam .info{top:6px;right:6px}}
@media (prefers-reduced-motion: reduce){${SAM_P} *,${SAM_P} *::before,${SAM_P} *::after{animation:none!important;transition:none!important}}
`;

/** The briefing in Samsara's words: the turns, the hub and its realms, and Improvements apart as the next turn. */
export const SAM_BRIEF = { words: { cards: "The turns, most pressing first", index: "The hub and the realms, a line each", flagged: "Also flagged, not priced", all: "All of it, by realm" }, nextApart: true };

export const samsaraParadigm = {
  id: "samsara",
  label: "Samsara",
  blurb: "A wheel: the answer at the hub, each view a realm, time as the rim.",
  tokens: {
    light: {
      "--bg": "#f6f0e6", "--surface": "#fffbf4", "--ink": "#2a1f17", "--ink-2": "#4a3a2c", "--muted": "#6b5848", "--line": "#e2d5c0",
      "--new": "#b3461b", "--ok": "#3d6929", "--ok-bg": "#e9efd8", "--part": "#875000", "--part-bg": "#f8ebd0", "--miss": "#a3311a", "--miss-bg": "#f9e3da",
      "--shadow": "0 12px 32px rgba(74,52,30,.16)",
      "--display": '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif',
      "--sam-accent": "#94540f", "--sam-help": "#d39a2b", "--sam-hurt": "#4b2a52", "--sam-warn": "#b86e2c", "--sam-faint": "#d8c8af",
      "--sam-realm": "#f1e7d6", "--sam-realm-hover": "#ecdcc1", "--sam-realm-on": "#f6dba4", "--sam-line": "#dccbb1", "--sam-spoke": "#bba88b",
      "--sam-rim": "#8c6a3c", "--sam-wash": "#f5ead8", "--sam-glow": "#fbe6bf",
    },
    dark: {
      "--bg": "#16120f", "--surface": "#211b16", "--ink": "#f3e9da", "--ink-2": "#dccdb7", "--muted": "#b4a38c", "--line": "#3b3027",
      "--new": "#f2945a", "--ok": "#9ccb82", "--ok-bg": "#1f2a18", "--part": "#eab75b", "--part-bg": "#33270f", "--miss": "#f4957f", "--miss-bg": "#3a1c12",
      "--shadow": "0 12px 32px rgba(0,0,0,.5)",
      "--display": '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif',
      "--sam-accent": "#f0b45e", "--sam-help": "#f2bd55", "--sam-hurt": "#774a93", "--sam-warn": "#d98f4a", "--sam-faint": "#4c3f33",
      "--sam-realm": "#241d17", "--sam-realm-hover": "#2e251d", "--sam-realm-on": "#4a3619", "--sam-line": "#3f3329", "--sam-spoke": "#5d4c3b",
      "--sam-rim": "#e3a64b", "--sam-wash": "#2a2119", "--sam-glow": "#2b2013",
    },
  },
  // The Code view: the shared renderers in a realm's colours, the cycle in the dark path's.
  css: `${SAM_CSS}\n${cvFrameCss("samsara", { node: "var(--sam-realm)", nodeInk: "var(--ink)", edge: "var(--sam-spoke)", cycle: "var(--sam-hurt)", heat: ["var(--sam-wash)", "var(--sam-glow)", "var(--part-bg)", "color-mix(in srgb,var(--part-bg),var(--miss-bg))", "var(--miss-bg)"], none: "var(--sam-faint)" }, [["", "border-top:1px solid var(--sam-line);padding-top:18px"], [".cv-node rect", "stroke:var(--sam-rim)"]])}`,
  frame: (view, html) => `<div class="sam" data-sam-view="${esc(view)}">${html}</div>`,
  nav: (views) => samNav(views),
  present: (view, model, ctx) => samPresent(view, model, ctx),
  mount: samMount,
  brief: SAM_BRIEF,
};
