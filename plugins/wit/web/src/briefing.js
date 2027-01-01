// Overview as one ranked briefing (OVER-1): wit_briefing's answer, read in full, rendered as is in
// Classic, Samsara and Matrix. The headline, what changed since you looked, Classic's Ask the
// briefing (answered from wit_briefing alone), the top 5 cards with their value block and Details,
// Also flagged, the Keep, All of it with its tab filter, the tab index with its #n links and what it
// can't rank, Right now collapsed, and the key numbers' subtitles. Pure functions, like nav.js: the
// briefing, the page's briefing state and its clock in, HTML or plain values out.
import { countOf, esc, fmtClock } from "./format.js";
import { actionButton, toHash } from "./nav.js";
import { renderStatus } from "./views.js";

/** Away for longer than this, the next look compares against the last one (since you looked). */
export const BRIEF_AWAY_MS = 30 * 60_000;
/** A move in expected value worth naming since you looked. */
const BRIEF_MOVE = 0.25;
/** A remembered title's length. */
const BRIEF_TITLE_MAX = 80;

// ---------------------------------------------------------------- one shape set for bands

const SD_WORD = { good: "Good", warn: "Needs a look", bad: "Needs attention", unknown: "Too early to judge", none: "No band" };
const SD_SHAPE = {
  good: '<circle cx="7" cy="7" r="6"/><path d="M4 7.2 6.1 9.3 10.1 4.9" fill="none" stroke="var(--sd-tick, #fff)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  warn: '<path d="M7 .9 13.1 7 7 13.1 .9 7Z"/>',
  bad: '<path d="M7 1.2 13.2 12.6H.8Z"/>',
  unknown: '<circle cx="7" cy="7" r="5.6" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  none: '<circle cx="7" cy="7" r="5.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="2.4 2"/>',
};
/**
 * A band's mark, the same in every design: good a ticked circle, warn a diamond, bad a triangle, no
 * band a dashed ring; its colour from the theme. Named in words (`label`, else the band's word), or
 * hidden from a screen reader when the word is beside it (`decorative`).
 */
export function statusDot(band, label = "", decorative = false) {
  const b = Object.hasOwn(SD_SHAPE, band ?? "") ? band : "none";
  const a = decorative ? 'aria-hidden="true"' : `role="img" aria-label="${esc(label || SD_WORD[b])}"`;
  return `<svg class="sd sd-${b}" ${a} viewBox="0 0 14 14" width="14" height="14" fill="currentColor" focusable="false">${SD_SHAPE[b]}</svg>`;
}

/** The same mark placed in an svg, centred on (x, y): a chart's point, its word in the chart's own label. */
export function statusMark(band, x, y) {
  const b = Object.hasOwn(SD_SHAPE, band) ? band : "none";
  return `<svg class="sd sd-${b}" x="${x - 7}" y="${y - 7}" width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">${SD_SHAPE[b]}</svg>`;
}

// ---------------------------------------------------------------- where an item is

const BRIEF_TAB = { overview: "Overview", code: "Code", cost: "Cost", practices: "Practices", coach: "Coach", improvements: "Improvements" };
const BRIEF_VIEW_NAME = { delivery: "Delivery", map: "Map", deps: "Dependencies", matrix: "Matrix", tests: "Tests", history: "History", tools: "Tools", cards: "By practice", next: "Next", trials: "Trials", guardrails: "Guardrails", catalogue: "Catalogue" };
/** Today's page for each of 2.16's Views not built yet (History; Practices › Tools and Code › Delivery are built). */
const BRIEF_TODAY = { "code:history": ["code", null] };

/** A briefing page as a link to the dashboard as it is today, with its metric and item. */
export function briefHref(page) {
  const [view, pic] = BRIEF_TODAY[`${page.view}:${page.pic}`] ?? [page.view, page.pic];
  return toHash({ view, pic, metric: page.metric, item: page.item });
}
/** A briefing page's name, as 2.16 names it: "Code › Delivery", or the tab alone. */
export const briefPageLabel = (page) => `${BRIEF_TAB[page.view] ?? page.view}${page.pic && BRIEF_VIEW_NAME[page.pic] ? ` › ${BRIEF_VIEW_NAME[page.pic]}` : ""}`;
/** The link to an item on Overview: its card, flag or All of it row (the page finds which). */
export const briefItemHref = (id) => toHash({ view: "overview", item: id });
/** Where an item is on Overview: its card, its Also flagged card, its All of it row, or nowhere. */
export function briefTarget(b, id) {
  const k = (b?.items ?? []).findIndex((x) => x.id === id);
  if (k >= 0 && k < b.top) return "card";
  if (b?.flagged.includes(id)) return "flag";
  return k >= 0 || b?.keep?.id === id ? "brief" : null;
}

// ---------------------------------------------------------------- words

/**
 * How the briefing is laid out: Classic's words for its headings, and whether Improvements sits apart
 * in the tab index. Each other design declares its own look (paradigms/<design>.js `brief`).
 */
export const BRIEF_LOOK = { words: { cards: "The briefing", index: "Every tab, in a line", flagged: "Also flagged, not priced", all: "All of it" }, nextApart: false };
const briefWords = (ctx) => (ctx.look ?? BRIEF_LOOK).words;

/** Whole dollars, as the briefing counts them. */
export const briefUsd = (v) => `$${Math.round(v).toLocaleString("en-US")}`;
const briefRange = (v) => (v.low === v.high ? briefUsd(v.low) : `${briefUsd(v.low)}–${briefUsd(v.high)}`);
/** The assumption a time saving rests on, as the briefing sends it: ", if you wait on each run". */
export const briefAssume = (x) => (x.assumes ? `, ${x.assumes}` : "");
/** A priced item worth your time (minutes a week at your rate), not tokens. */
export const briefIsTime = (x) => x.paidIn === "time";
export const briefSure = (x) => (x.confidenceSource === "unknown" ? "odds unknown, counted as 50%" : `${Math.round(x.confidence * 100)}% sure`);
/** Worth if it works: a point, or a range labelled as unweighted (its expected value is the midpoint × how sure). */
export const briefWorth = (x) => `worth ${briefRange(x.valueUsdMonth)} if it works${x.valueUsdMonth.low === x.valueUsdMonth.high ? "" : " (unweighted)"} · ${briefSure(x)}`;
export const briefRateText = (r) => `${briefUsd(r.usdPerHour)}/h${r.isDefault ? ", the default" : ""}`;
export const briefPriced = (x) => x.tier === 2 && !x.unpriced && x.expectedUsdMonth != null;
/** The priced items the value a month counts, as the briefing does: all but a switch that is instead of another. */
export const briefCounted = (x) => briefPriced(x) && !x.alternativeTo;
/** Why a switch isn't in the total: the rank of the one that is; "" for any other item. */
export const briefInstead = (x, b) => (x.alternativeTo ? `Instead of #${briefItem(b, x.alternativeTo).rank}, so not in the total` : "");

/** The headline: who needs you now, and the biggest win with its assumption named. */
export function briefHeadline(b) {
  if (!b) return null;
  const n = b.totals.critical;
  const who = n ? `${n} ${n === 1 ? "needs" : "need"} you now` : "Nothing needs you now";
  const win = b.items.find(briefPriced);
  if (win) return `${who}; the biggest win is “${win.title}” (≈${briefUsd(win.expectedUsdMonth)}/month expected${briefAssume(win)}).`;
  return b.items.length ? `${who}; nothing else has a dollar value yet.` : `${who}, and nothing is ranked yet.`;
}

// ---------------------------------------------------------------- since you looked

/** The localStorage key for a project and range's last look. */
export const briefSeenKey = (project, range) => `wit-brief-seen:${project ?? ""}:${range}`;
/** The key a briefing's look is kept under: none while the briefing in memory is another range's (just after a range change). */
export const briefLookKey = (b, project, range) => (b && b.range === range ? briefSeenKey(project, range) : null);
/** What a look saw: each item's tier, expected value and title, at `at`. */
export function briefSeenRecord(b, at) {
  return { at, items: Object.fromEntries(b.items.map((x) => [x.id, [x.tier, x.expectedUsdMonth, x.title.slice(0, BRIEF_TITLE_MAX)]])) };
}
/** The record to save now: the first look, or a look after more than 30 minutes away; else none. */
export function briefSeenNext(seen, b, now) {
  if (!b) return null;
  return !seen || now - seen.at > BRIEF_AWAY_MS ? briefSeenRecord(b, now) : null;
}
/** What changed since a look: items new since, resolved since, and those that turned critical or moved 25% or more. */
export function briefSince(b, seen, now) {
  if (!b || !seen) return null;
  const was = seen.items;
  const added = b.items.filter((x) => !Object.hasOwn(was, x.id));
  const resolved = Object.entries(was).filter(([id]) => !b.items.some((x) => x.id === id)).map(([, v]) => v[2]);
  const changed = b.items.flatMap((x) => {
    const old = was[x.id];
    if (!old) return [];
    if (old[0] !== x.tier) return [{ item: x, why: x.tier === 1 ? "now critical" : "no longer critical" }];
    const [a, z] = [old[1], x.expectedUsdMonth];
    return a && z != null && Math.abs(z - a) / a >= BRIEF_MOVE ? [{ item: x, why: `≈${briefUsd(a)} → ≈${briefUsd(z)}` }] : [];
  });
  return { at: seen.at, now, added, resolved, changed };
}
/** When you looked, as a person says it: today 18:40, yesterday 18:40, else 19 Dec 08:03. */
export function briefWhen(at, now) {
  const day = (t) => new Date(t).toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (day(at) === day(now)) return `today ${fmtClock(at)}`;
  if (day(at) === day(yesterday.getTime())) return `yesterday ${fmtClock(at)}`;
  const d = new Date(at);
  return `${d.getDate()} ${d.toLocaleString("en-US", { month: "short" })} ${fmtClock(at)}`;
}
/** An item's #n link: the rank to see, the title to a screen reader. */
export const briefRef = (x) => `<a class="brief-ref" href="${esc(briefItemHref(x.id))}">#${x.rank}<span class="sr">: ${esc(x.title)}</span></a>`;
/** The since-you-looked line under the headline: plain text, not a live region. */
export function briefSinceLine(d) {
  if (!d) return "";
  const when = briefWhen(d.at, d.now);
  const parts = [
    ...d.added.map((x) => `new ${briefRef(x)} ${esc(x.title)}`),
    ...d.changed.map((c) => `${briefRef(c.item)} ${esc(c.why)}`),
    ...(d.resolved.length ? [`resolved: ${d.resolved.map((t) => `“${esc(t)}”`).join(", ")}`] : []),
  ];
  return `<p class="brief-since" id="brief-since">${parts.length ? `<span class="meta">Since you looked ${esc(when)}:</span> ${parts.join(" · ")}` : `Nothing new since you looked ${esc(when)}.`}</p>`;
}

// ---------------------------------------------------------------- a card

/** Why an unpriced item has no dollar figure, as the briefing sends it. */
export const briefNoPrice = (x) => x.noPriceWhy ?? "Not priced";
const briefEffort = (x) => (x.effort || x.undo ? `<p class="bv-eff"><span class="sr">Effort and undo: </span>${esc([x.effort, x.undo].filter(Boolean).join(" · "))}</p>` : "");
/** A card's value block: a critical item's impact, a priced one's expected value and worth, or why it isn't priced. */
export function briefValue(x, b) {
  if (x.tier === 1) {
    const inferred = / \(inferred, not measured\)/.test(x.impact ?? "");
    return `<div class="brief-value bv-crit"><p class="bv-main">${esc((x.impact ?? "").replace(" (inferred, not measured)", ""))}${inferred ? ' <span class="bv-inf">inferred, not measured</span>' : ""}</p></div>`;
  }
  if (briefPriced(x)) {
    const time = briefIsTime(x);
    const instead = briefInstead(x, b);
    return `<div class="brief-value"><p class="bv-main"><span class="bv-ev">≈${briefUsd(x.expectedUsdMonth)}</span> a month, expected · ${time ? `your time${esc(briefAssume(x))}` : "tokens"}</p><p class="bv-sub">${esc(briefWorth(x))}${time ? ` · at ${esc(briefRateText(b.rate))}` : ""}</p>${instead ? `<p class="bv-sub">${esc(instead)}</p>` : ""}${briefEffort(x)}</div>`;
  }
  const band = x.band ? `<p class="bv-sub">${statusDot(x.band, "", true)} ${esc(SD_WORD[x.band])}</p>` : "";
  const sure = x.confidence != null ? `<p class="bv-sub">${esc(briefSure(x))}</p>` : "";
  return `<div class="brief-value bv-none"><p class="bv-main">${esc(briefNoPrice(x))}</p>${band}${sure}${briefEffort(x)}</div>`;
}

const briefAction = (x, ctx) => (ctx.actions?.actions ?? []).find((a) => a.id === x.id) ?? null;
/** A card's Details: the evidence, how to do it and undo it, and how it was ranked (collapsed). */
function briefDetails(x, b, ctx, open) {
  const a = briefAction(x, ctx);
  const rate = briefPriced(x) ? `<dt>Rate</dt><dd>${esc(briefRateText(b.rate))}${briefIsTime(x) ? "" : " (your time only; this one is tokens)"}</dd>` : "";
  return `<div class="brief-why" id="why-${esc(x.id)}"${open ? "" : " hidden"}>
    <h4>Evidence</h4><p>${esc(x.why)}</p>${x.basis ? `<p class="meta">${esc(x.basis)}</p>` : ""}<p class="meta">From <a href="${esc(briefHref(x.evidence.page))}">${esc(briefPageLabel(x.evidence.page))}</a></p>
    <h4>How to do it, and how to undo it</h4><p>${esc(x.act.how)}</p>${x.undo ? `<p>Undo: ${esc(x.undo)}</p>` : ""}
    <details class="brief-ranked"><summary>How this was ranked</summary><dl><dt>Rank</dt><dd>${esc(x.rankWhy)}</dd>${x.basis ? `<dt>Basis</dt><dd>${esc(x.basis)}</dd>` : ""}${rate}</dl></details>
    ${a && a.status === "suggested" && ctx.canApply ? `<p><button type="button" class="btn ghost" data-act="action-dismiss" data-id="${esc(a.id)}" aria-describedby="bt-${esc(x.id)}">Dismiss…</button></p>` : ""}
  </div>`;
}
/** One card: its heading (rank and Critical first, for a screen reader), why, value, chips, then Open, Evidence, Apply… and Details. */
export function briefCard(x, k, b, ctx) {
  const crit = x.tier === 1;
  const hid = `bt-${x.id}`;
  const open = ctx.open.includes(x.id);
  const a = briefAction(x, ctx);
  const by = `aria-describedby="${esc(hid)}"`;
  return `<li class="brief-card brief-t${x.tier}" id="card-${esc(x.id)}" tabindex="-1">
    <span class="brief-n" aria-hidden="true">${k + 1}</span>
    <h3 id="${esc(hid)}"><span class="sr">${k + 1}. ${crit ? "Critical: " : ""}</span>${esc(x.title)}</h3>
    <p class="brief-say">${esc(x.why)}</p>
    ${briefValue(x, b)}
    <p class="brief-chips">${crit ? `<span class="brief-crit" aria-hidden="true">${statusDot("bad", "", true)} Critical</span>` : ""}${x.band && !crit ? statusDot(x.band, "", true) : ""}<span class="meta">from ${esc(briefPageLabel(x.evidence.page))}</span></p>
    <p class="brief-acts">${a && ctx.canApply ? actionButton(a, { canApply: true }).replace("<button ", `<button ${by} `) : a ? actionButton(a, {}) : ""}<a class="brief-open" href="${esc(briefHref(x.page))}" ${by}>Open ${esc(briefPageLabel(x.page))}</a><a class="brief-ev" href="${esc(briefHref(x.evidence.page))}" ${by}>Evidence: ${esc(briefPageLabel(x.evidence.page))}</a><button type="button" class="brief-more" data-act="brief-details" data-id="${esc(x.id)}" aria-expanded="${open}" aria-controls="why-${esc(x.id)}" ${by}>Details</button></p>
    ${briefDetails(x, b, ctx, open)}
  </li>`;
}

// ---------------------------------------------------------------- the rest of the page

export const briefItem = (b, id) => b.items.find((x) => x.id === id);
/** Also flagged: the unpriced items with a warn or bad band past the cards, each a compact card. */
export function briefFlagged(b, ctx) {
  const items = b.flagged.map((id) => briefItem(b, id)).filter(Boolean);
  if (!items.length) return "";
  return `<section class="brief-flagged" id="also-flagged" aria-labelledby="af-h"><h2 id="af-h">${esc(briefWords(ctx).flagged)}</h2><ul role="list">${items.map((x) => `<li id="flag-${esc(x.id)}" tabindex="-1">
    <h3 id="fl-${esc(x.id)}">${statusDot(x.band, "", true)} <span class="sr">${x.rank}. </span>${esc(x.title)}</h3>
    <p>${esc(x.why)}</p>
    <p class="meta">#${x.rank} · ${esc(SD_WORD[x.band])} · from ${esc(briefPageLabel(x.evidence.page))}</p>
    <a class="brief-open" href="${esc(briefHref(x.page))}" aria-describedby="fl-${esc(x.id)}">Open ${esc(briefPageLabel(x.page))}</a></li>`).join("")}</ul></section>`;
}

const BRIEF_GRADE = { A: "strong evidence (a trial)", B: "weaker evidence (before vs since)", C: "thin evidence", D: "a hint" };
/** The Keep, apart: already earning, never ranked or counted. */
export function briefKeep(b) {
  const k = b.keep;
  if (!k) return "";
  const earns = k.expectedUsdMonth > 0 ? `Already earning ≈${briefUsd(k.expectedUsdMonth)} a month in tokens: ${esc(k.title)}` : `Already earning: ${esc(k.title)} (no saving in dollars measured yet)`;
  return `<p class="brief-keep"><span class="brief-keep-tag">Keep</span> ${earns} <span class="meta">${esc(k.grade)} · ${esc(BRIEF_GRADE[k.grade])}; not a change, so it isn't counted in the value a month.</span></p>`;
}

/** The tabs the items' evidence is on, with how many each, in the briefing's tab order. */
const briefCounts = (b) => b.tabs.map((t) => [t.tab, b.items.filter((x) => x.evidence.tab === t.tab).length]).filter(([, n]) => n);
/** All of it: every item a row, always in the DOM (a #n link lands on it), the Keep apart, filtered by the tab the evidence is on. */
export function briefAll(b, ctx) {
  const tab = ctx.tab ?? "";
  const btn = (t, label) => `<button type="button" class="brief-f" data-act="brief-tab" data-tab="${esc(t)}" aria-pressed="${t === tab}">${esc(label)}</button>`;
  const row = (x) => {
    const instead = briefInstead(x, b);
    const value = x.tier === 1 ? `<span class="brief-crit">critical: ranks first</span><div class="meta">${esc(x.impact ?? "")}</div>` : briefPriced(x) ? `≈${briefUsd(x.expectedUsdMonth)}<div class="meta">${esc(briefWorth(x))}</div>${instead ? `<div class="meta">${esc(instead)}</div>` : ""}` : `<span class="meta">${esc(briefNoPrice(x))}</span>`;
    return `<tr id="brief-${esc(x.id)}" tabindex="-1"${tab && x.evidence.tab !== tab ? " hidden" : ""}><td class="num">${x.rank}</td><td>${x.band ? statusDot(x.band, "", true) : ""} <a href="${esc(briefHref(x.page))}">${esc(x.title)}</a></td><td>${esc(x.kind)}</td><td>${esc(briefPageLabel(x.evidence.page))}</td><td>${value}</td></tr>`;
  };
  const keep = b.keep ? `<tr id="brief-${esc(b.keep.id)}" tabindex="-1"${tab ? " hidden" : ""}><td></td><td>${esc(b.keep.title)}</td><td>Keep</td><td>Improvements › Next</td><td><span class="meta">Keep: already earning, not ranked or summed</span></td></tr>` : "";
  return `<details class="brief-all" id="all-of-it" data-brief="all"${ctx.all ? " open" : ""}><summary><span class="brief-all-h">${esc(briefWords(ctx).all)}</span> <span class="meta">${countOf(b.items.length, "item")} ranked${b.keep ? " and the Keep" : ""}</span></summary>
    <div class="brief-filter" role="group" aria-label="Show the items whose evidence is in">${btn("", `All ${b.items.length}`)}${briefCounts(b).map(([t, n]) => btn(t, `${t} ${n}`)).join("")}</div>
    <div class="ltbl"><table><caption class="sr">Every briefing item, ranked</caption><thead><tr><th scope="col" class="num">#</th><th scope="col">Item</th><th scope="col">Kind</th><th scope="col">Evidence in</th><th scope="col">Expected a month · worth if it works</th></tr></thead><tbody>${b.items.map(row).join("")}${keep}</tbody></table></div>
  </details>`;
}

/**
 * A tab of the briefing as parts (OVER-1, 2.16 §6): its items in rank order, their #n links made from the tab's
 * item ids (never by matching "#n" in its line, which is text), and what it flags but can't rank, each a link
 * to where it is shown. Every design's tab index reads these.
 */
export function briefTabParts(b, t) {
  const items = t.ids.map((id) => briefItem(b, id)).filter(Boolean).sort((p, q) => p.rank - q.rank);
  const why = t.notRanked.map((r) => `<span class="brief-why-not">not ranked: <a href="${esc(briefHref(r.page))}">${esc(r.text)}</a></span>`).join("");
  return { items, refs: items.map(briefRef).join(" · "), why };
}

/** The tab index: each tab's mark and line, the #n links behind a warn or bad band, and what it can't rank. Samsara's puts Improvements apart, as the next turn. */
export function briefIndex(b, ctx) {
  const row = (t) => {
    const mark = t.band ? statusDot(t.band) : t.ids.length ? statusDot("none") : statusDot("good", "Nothing to act on");
    const needs = t.band === "warn" || t.band === "bad";
    const parts = briefTabParts(b, t);
    const refs = needs && parts.items.length ? `<span class="brief-refs">In the briefing: ${parts.refs}</span>` : "";
    const why = needs ? parts.why : "";
    return `<li class="bi-${esc(t.band ?? "none")}">${mark}<a class="brief-tab" href="${esc(briefHref(t.page))}">${esc(t.tab)}</a><span class="brief-line">${esc(t.line)}</span>${refs}${why}</li>`;
  };
  const list = (tabs) => `<ul role="list">${tabs.map(row).join("")}</ul>`;
  const head = `<h2 id="ix-h">${esc(briefWords(ctx).index)}</h2>`;
  if (!ctx.look?.nextApart) return `<section class="brief-index" id="brief-index" aria-labelledby="ix-h">${head}${list(b.tabs)}</section>`;
  const next = (t) => t.page.view === "improvements";
  return `<section class="brief-index" id="brief-index" aria-labelledby="ix-h">${head}${list(b.tabs.filter((t) => !next(t)))}<h3 id="ix-next">The next turn</h3>${list(b.tabs.filter(next))}</section>`;
}

/** Right now, collapsed under the key numbers: one line (its waiting count only when card #1 isn't the waiting item), the status tables when open. */
export function briefRightNow(status, b, ctx) {
  const first = b?.items[0];
  const line = status
    ? [
        first?.rule === "waiting" || !status.waiting.length ? null : `${status.waiting.length} waiting`,
        `${status.inFlight.length} running`,
        status.recent ? `${status.recent.length} finished lately${status.recent.some((r) => r.status === "failed") ? `, ${status.recent.filter((r) => r.status === "failed").length} failed` : ""}` : null,
      ].filter(Boolean).join(" · ")
    : "Not read yet";
  return `<details class="brief-now" id="rightnow" data-brief="rightnow"${ctx.rightNow ? " open" : ""}><summary id="rightnow-sum"><span class="brief-now-h">Right now</span> <span class="meta">${esc(line)}</span></summary>${status?.sessions ? renderStatus(status, ctx.now) : '<p class="meta">Not read yet</p>'}</details>`;
}

// ---------------------------------------------------------------- the key numbers' subtitles

/** Critical's subtitle: its items by rule, in the rules' order, each by the label the briefing sends. */
export function briefCriticalSub(b) {
  const crit = b.items.filter((x) => x.tier === 1);
  if (!crit.length) return `none of the ${b.rules.length} critical rules applies`;
  return b.rules.map((r) => [r.label, crit.filter((x) => x.rule === r.id).length]).filter(([, n]) => n).map(([label, n]) => `${n} ${label}`).join(" · ");
}
/** The banded items with no dollar value that are already cards (in the top count). */
const briefFlagCards = (b) => b.items.slice(0, b.top).filter((x) => x.tier === 2 && x.unpriced && x.band);
/** Also flagged's count: the strip below the cards, and the banded unpriced items already a card. */
export const briefFlaggedCount = (b) => b.flagged.length + briefFlagCards(b).length;
/** Also flagged's subtitle: by tab when all are below the cards, else how many below and how many in the cards; and how many in all have no dollar value. */
export function briefFlaggedSub(b) {
  const inCards = briefFlagCards(b).length;
  if (inCards) return `${b.flagged.length} below, ${inCards} in the cards · of ${b.totals.unpriced} not priced`;
  const by = b.tabs.map((t) => [t.tab, b.flagged.filter((id) => briefItem(b, id)?.evidence.tab === t.tab).length]).filter(([, n]) => n);
  return `${by.length ? by.map(([t, n]) => `${t} ${n}`).join(" · ") : "none below the cards"} · of ${b.totals.unpriced} not priced`;
}
/** Critical's Why? with nothing critical: the five checks, each as it found nothing. */
export const briefClearList = (b) => `<p>The ${countOf(b.rules.length, "critical rule")}, checked:</p><ul class="brief-clear">${b.rules.map((r) => `<li>${esc(r.clear)}</li>`).join("")}</ul>`;
/** The value a month's subtitle: your time and tokens, each with what it assumes and how sure. */
export function briefValueSub(b) {
  const { timeUsd, tokenUsd } = b.totals;
  if (!timeUsd && !tokenUsd) return "nothing priced yet";
  const priced = b.items.filter(briefCounted);
  const sure = (xs) => (xs.some((x) => x.confidenceSource === "unknown") ? "odds unknown" : `${Math.round(Math.min(...xs.map((x) => x.confidence)) * 100)}% sure`);
  const time = priced.filter(briefIsTime);
  const waits = time.filter((x) => briefAssume(x)).reduce((s, x) => s + x.expectedUsdMonth, 0);
  const t = timeUsd ? `${briefUsd(timeUsd)} of your time (${waits ? `${briefUsd(waits)} if you wait on CI; ` : ""}${sure(time)})` : "";
  const k = tokenUsd ? `${briefUsd(tokenUsd)} of tokens (${sure(priced.filter((x) => !briefIsTime(x)))})` : "";
  return [t, k].filter(Boolean).join(" + ");
}
const briefWorst = (health) => health?.stages.find((s) => s.status === "bad") ?? health?.stages.find((s) => s.status === "warn") ?? null;
/** The briefing's word on a stage (its page, and the item behind it with why), as the briefing sends it. */
const briefStage = (stage, b) => b?.stages.find((s) => s.key === stage.key) ?? null;
/** The briefing item behind a stage, with why: the one the briefing names. */
function briefStageItem(stage, b) {
  const st = briefStage(stage, b);
  const item = st?.item ? briefItem(b, st.item) : null;
  return item ? { item, why: st.why } : null;
}
/** The health score's subtitle: the worst stage, with the briefing item that makes it bad when there is one. */
export function briefHealthSub(health, b) {
  if (!health) return null;
  const worst = briefWorst(health);
  if (!worst) return "Every stage good";
  const by = briefStageItem(worst, b);
  return `Worst stage: ${worst.label}${by ? `${by.why ? `, ${by.why}` : ""} → #${by.item.rank}` : ""}`;
}
/** The health subtitle's link: that item on Overview, else the worst stage's page; none when every stage is good or the stage has no page. */
export function briefHealthHref(health, b) {
  const worst = briefWorst(health);
  if (!worst) return null;
  const by = briefStageItem(worst, b);
  if (by) return briefItemHref(by.item.id);
  const st = briefStage(worst, b);
  return st ? briefHref(st.page) : null;
}

// ---------------------------------------------------------------- Classic's Ask the briefing (the answers: briefing-ask.js)

/** Questions to try, as the Try chips offer them. */
export const BRIEF_TRY = ["what needs me?", "what should I fix first?", "why is ci slow?", "explain cache hit rate"];
/** Classic's Ask the briefing, under the headline and the since-you-looked line: the Ask box, the Try chips, and the answers, newest first (none pre-filled; a list, not a live region). */
export function briefAskBlock(answers = []) {
  const list = answers.length
    ? `<ol class="brief-answers" aria-label="Answers, newest first">${answers.map((a) => `<li><article class="brief-a"><h3 class="brief-aq"><span class="meta">You asked</span> “${esc(a.q)}”</h3><div class="brief-ab">${a.answer}</div><p class="brief-src meta">Answered from the briefing · nothing leaves this machine</p></article></li>`).join("")}</ol>`
    : '<p class="brief-ask-empty meta">Answers appear here when you ask, newest first.</p>';
  return `<section class="brief-ask" id="brief-ask" aria-labelledby="ask-h"><h2 id="ask-h">Ask the briefing</h2>
    <p class="brief-ask-note meta" id="brief-ask-note">Answered from the briefing (wit_briefing) · nothing leaves this machine.</p>
    <form class="brief-askf" role="search" aria-label="Ask the briefing a question" data-brief-ask><label class="sr" for="brief-q">Your question</label><input id="brief-q" name="q" type="text" autocomplete="off" spellcheck="false" maxlength="200" placeholder="Ask in plain words: what needs me?" aria-describedby="brief-ask-note"><button type="submit" class="btn">Ask</button></form>
    <p class="brief-try"><span class="meta">Try</span> ${BRIEF_TRY.map((q) => `<button type="button" class="brief-tq" data-act="brief-try" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</p>
    ${list}</section>`;
}

/**
 * The briefing's body under Overview's key numbers, in a design's words: Right now, the cards, Also
 * flagged, the Keep, All of it, the tab index and the footer. ctx: design, open (card ids with Details
 * open), tab (All of it's filter), all and rightNow (open), canApply, actions and status (wit_actions,
 * wit_status), now.
 */
export function renderBriefing(b, ctx) {
  const w = briefWords(ctx);
  const top = b.items.slice(0, b.top);
  const rate = b.rate.isDefault ? `<p class="brief-rate">No hourly rate set: dollars of your time use ${esc(briefRateText(b.rate))}. <a href="#practices">Set your rate in Practices</a>.</p>` : "";
  return `${briefRightNow(ctx.status, b, ctx)}
  <section class="brief" id="briefing" aria-labelledby="br-h"><h2 id="br-h">${esc(w.cards)}</h2>
    <p class="meta">Most important first: anything critical, then what each change is expected to be worth a month. <a href="#glossary?metric=briefing.valueUsdMonth">How the ranking works</a></p>${rate}
    <ol class="brief-cards" role="list">${top.map((x, k) => briefCard(x, k, b, ctx)).join("")}</ol>
    ${briefFlagged(b, ctx)}${briefKeep(b)}${briefAll(b, ctx)}
  </section>
  ${briefIndex(b, ctx)}
  <p class="brief-foot meta">From the briefing: one ranking every design shows. Critical items come first and are never hidden; then priced items by expected dollars a month (value × how sure; grades A 0.9 · B 0.7 · C 0.4 · D 0.2; unknown odds count as 0.5); then what can't be priced, by band.</p>`;
}

/** Overview's briefing in a design's own look, from the view model's parts (paradigms/model.js briefingParts). */
export const briefFor = (parts, look) => `${parts.since}${briefBody(parts.data, { ...parts.state, look })}`;

/** Nothing measured yet: what is missing, and where it comes from. */
const BRIEF_EMPTY = `<div class="empty brief-empty" role="status"><b>Nothing measured yet</b><p>The briefing ranks what Wit has read: sessions, git, test reports and CI. It fills in as Claude Code works in this project; <a href="#practices?pic=tools">Practices › Tools</a> shows what Wit reads.</p></div>`;

/**
 * The briefing's place before wit_briefing answers (PERF-6): Right now from what is read, then the cards, Also flagged
 * and the tab index under their own headings in the design's words, as placeholders hidden from a screen reader. Never
 * busy and no live region, so the page counts as shown at once and the cards fill in where they will be; no id the real
 * parts carry (a #n link or a test waiting for a card finds none here).
 */
export function briefPending(ctx) {
  const w = briefWords(ctx);
  const rows = (n) => '<li class="sk sk-row"></li>'.repeat(n);
  return `${briefRightNow(ctx.status, undefined, ctx)}
  <section class="brief-wait" aria-labelledby="br-wait-h"><h2 id="br-wait-h">${esc(w.cards)}</h2><p class="meta">Reading the briefing…</p>
    <ol class="brief-sk" aria-hidden="true">${'<li class="sk sk-card"></li>'.repeat(5)}</ol>
    <h2 id="fl-wait-h">${esc(w.flagged)}</h2><ul class="brief-sk" aria-hidden="true">${rows(1)}</ul>
  </section>
  <section class="brief-wait" aria-labelledby="ix-wait-h"><h2 id="ix-wait-h">${esc(w.index)}</h2><ul class="brief-sk" aria-hidden="true">${rows(6)}</ul></section>`;
}

/** Overview's body from the page state: the briefing once read, its placeholders before, and the empty state when nothing is ranked or flagged. */
export function briefBody(data, s = {}) {
  const b = data.wit_briefing;
  const ctx = { look: s.look ?? BRIEF_LOOK, open: s.brief?.open ?? [], tab: s.brief?.tab ?? null, all: !!s.brief?.all, rightNow: !!s.brief?.rightNow, canApply: !!s.canApply, actions: data.wit_actions, status: data.wit_status, now: s.now ?? Date.now() };
  if (b === undefined) return briefPending(ctx);
  if (!b.items.length && !b.totals.critical) return `${briefRightNow(ctx.status, b, ctx)}${BRIEF_EMPTY}${briefIndex(b, ctx)}`;
  return renderBriefing(b, ctx);
}
