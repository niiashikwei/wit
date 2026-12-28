// Overview: the ranked briefing (Classic dark and light, Hybrid, honest states, phone) and the top bar's cost chip.
import { C, S, FONT, MONO, SERIF, CAPS, SR, theme, phoneTabs, icon, btn, seg, pill, tag, statusDot, BAND_WORD, h2, h3, p, eyebrow, link, code, scroller, keyNums, headline, vhead, mergeNotice, classic, hybrid, designBar, chip, phoneChip, skipLink, ul, ubtn, hybridIndex, hh, board, TABS, QUESTIONS, WO } from "./lib.mjs";
import { BRIEF, KEEP, INDEX, D, rankOf, pct, worthLine, sureText, oddsText, flagText, effortText, SOURCES, priced, flaggedOf, flagSplit, FLAGGED_ALL, keepText, practiceSaveText, STAGES, HEAD, atReport, SEEN } from "./data.mjs";

const ord = (n) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;
const critChip = () => `<span style="display: inline-flex; gap: 5px; align-items: center; font: 700 12px ${C.font}; padding: 2px 9px; border-radius: 999px; background: ${C.missBg}; color: ${C.miss}">${icon("alert", 12, "currentColor", 1.8)}Critical</span>`;
/** The words a screen reader hears first in a card's heading: its rank, and Critical for tier 1. */
const rankSR = (it, i) => `<span style="${SR}">${i + 1}. ${it.tier === 1 ? "Critical: " : ""}</span>`;
export const TOP = 5;
/** The headline: who needs you, and the biggest win with its assumption named. */
export const HEADLINE = (it = BRIEF[2]) => `2 need you now; the biggest win is “${it.title}” (≈$${it.ev}/month expected${it.wait ? `, ${it.wait}` : ""}).`;
/** “#2” visibly, “#2: CI on main fails” to a screen reader: the name starts with the visible label. */
export const numLink = (id, href, list = BRIEF, extra = "") => `<a href="${href}" style="color: ${C.focus}; font-weight: 650; ${extra}">#${rankOf(id, list)}<span style="${SR}">: ${list.find((b) => b.id === id).short}</span></a>`;
/** What changed since you last looked: new items link to their cards; plain text, not a live region. */
export function sinceLine({ calm = false, list = BRIEF, anchor = (id) => `#card-${id}`, compact = false } = {}) {
  if (calm) return `<p style="margin: -8px 0 0; font: 13.5px ${C.font}; color: ${C.muted}">Nothing new since you looked ${SEEN.at}.</p>`;
  const added = SEEN.added.map((id) => `${numLink(id, anchor(id), list)} ${list.find((b) => b.id === id).short}`).join(" · ");
  return `<p style="margin: ${compact ? 0 : "-8px 0 0"}; font: ${compact ? "13px/1.45" : "13.5px/1.5"} ${C.font}; color: ${C.ink2}"><span style="color: ${C.muted}">Since you looked ${SEEN.at}:</span> new ${added} · resolved: ${SEEN.resolved.join(", ")}</p>`;
}
/** Where a briefing item lives on the page: its card, its “Also flagged” card, or its All of it row (which opens All of it). */
export const anchorOf = (id, cards, flagged) => (cards.some((b) => b.id === id) ? `#card-${id}` : flagged.some((b) => b.id === id) ? `#flag-${id}` : `#brief-${id}`);

/** The value column: an impact line for critical items, the expected value beside its labelled range, or why it isn't priced. */
export function valueBlock(it, align = "right") {
  const box = (...parts) => `<div style="text-align: ${align}; display: flex; flex-direction: column; align-items: ${align === "right" ? "flex-end" : "flex-start"}; gap: 2px">${parts.join("")}</div>`;
  if (it.tier === 1) return box(`<span style="font: 750 26px/1.1 ${C.display}; color: ${C.miss}; font-variant-numeric: tabular-nums">${it.impact[0]}</span>`, `<span style="font: 600 13.5px ${C.font}; color: ${C.ink}">${it.impact[1]}</span>`, `<span style="font: 12.5px ${C.font}; color: ${C.muted}">${it.impact[2]}</span>`, it.inferred ? `<span style="font: italic 12.5px ${C.font}; color: ${C.muted}">inferred, not measured</span>` : "");
  if (it.ev) return box(`<span style="font: 750 26px/1.1 ${C.display}; font-variant-numeric: tabular-nums">≈$${it.ev}</span>`, `<span style="font: 12.5px ${C.font}; color: ${C.muted}">a month, expected${it.time ? "" : " · tokens"}</span>`, it.wait ? `<span style="font: 600 12.5px ${C.font}; color: ${C.ink2}">your time, ${it.wait}</span>` : "", `<span style="font: 12.5px ${C.font}; color: ${C.ink2}">${worthLine(it)}</span>`, `<span style="font: 600 12.5px ${C.font}; color: ${C.ink2}"><span style="${SR}">Effort and undo: </span>${effortText(it)}</span>`);
  const third = it.band ? `<span style="display: inline-flex; gap: 5px; align-items: center; font: 12.5px ${C.font}; color: ${C.ink2}">${statusDot(it.band, 12)}${BAND_WORD[it.band]}</span>` : `<span style="font: 12.5px ${C.font}; color: ${C.ink2}">${sureText(it)}</span>`;
  return box(`<span style="font: 700 17px/1.2 ${C.display}">${it.unpriced[0]}</span>`, `<span style="font: 12.5px ${C.font}; color: ${C.muted}">${it.unpriced[1]}</span>`, third);
}
/** “How this was ranked”: the ranking arithmetic, one collapsed line inside a card's details. */
export function howRanked(it, i, list, open = false) {
  const row = (k, v) => `<div style="display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: 10px; font: 13.5px/1.5 ${C.font}"><dt style="color: ${C.muted}">${k}</dt><dd style="margin: 0; color: ${C.ink}">${v}</dd></div>`;
  const next = list.slice(i + 1).find((b) => b.ev);
  const crit = list.filter((b) => b.tier === 1).length;
  const short = it.tier === 1 ? `${ord(i + 1)}: ${it.rule.toLowerCase().replace(/^rule/, "critical rule")}` : it.ev ? `${ord(i + 1)}: ${crit ? `after the ${crit} critical items, ` : ""}the highest expected value left in tier 2` : `${ord(i + 1)}: not priced, so after every priced item, by band`;
  const rows = it.tier === 1 ? [row("Tier", `1, Critical: ${it.rule}`), row("Rank", `${ord(i + 1)}: critical items come first, in rule order, and are never summed`)]
    : it.ev ? [row("Basis", it.basis), row("Worked out", it.worked), row("Expected value", `${it.worth} × ${pct(it.conf)} (${it.confWhy}) = <b>≈$${it.ev} a month</b>`), row("Tier", `2: no critical rule applies (nothing waits on it, it isn't CI failing on main, no guardrail broken at ${atReport()}, no missed target from your goals file, no bad health stage)`), row("Rank", `${short}${next ? `; next is ≈$${next.ev} (${next.title})` : ""}`), row("Inputs", `${it.inputs} · rate ${link("$100/h, the default: set yours", "#practices?pic=cards&focus=rates", "font-size: 13.5px")}`)]
    : [row("Tier", "2: no critical rule applies"), row("Rank", `${short}: ${it.band ? BAND_WORD[it.band] : sureText(it)} (${it.unpriced[1]})`)];
  return `<details${open ? " open" : ""} style="border-top: 1px solid ${C.line}; padding-top: 6px"><summary style="display: flex; gap: 6px; align-items: center; min-height: 32px; font: 13.5px ${C.font}; color: ${C.ink2}; cursor: pointer">${icon(open ? "chevD" : "chevR", 12)}<b style="font-weight: 600">How this was ranked</b><span style="color: ${C.muted}">${short}</span></summary><dl style="margin: 6px 0 0; display: flex; flex-direction: column; gap: 5px">${rows.join("")}</dl></details>`;
}
/** A card's in-place details: Next's decision-card body (evidence, how to do it and undo it, its actions), then the ranking in one collapsed line. */
export function drill(it, i, list, { howOpen = false, rankOpen = false, phone = false } = {}) {
  const d = it.drill, hid = `bt-${it.id}`;
  const acts = d.acts.map((a) => a === "trial" ? btn(`${icon("play", 12, "currentColor", 1.6)}Start a 14-day trial`, `min-height: ${phone ? 44 : 36}px; padding: 0 16px`, "solid", ` aria-describedby="${hid}"`)
    : a === "apply" ? btn("Apply…", `min-height: ${phone ? 44 : 36}px; padding: 0 16px`, "solid", ` aria-describedby="${hid}"`)
    : link(`${it.open}${icon("arrowR", 13)}`, it.href, `min-height: ${phone ? 44 : 36}px`, ` aria-describedby="${hid}"`)).join("");
  const dismiss = it.tier === 1 ? "" : btn("Dismiss", `min-height: ${phone ? 44 : 36}px; background: transparent`, "", ` aria-describedby="${hid}"`);
  const what = d.acts[0] === "trial" ? "You make the change; Wit compares before and since (Trials) and says keep, revert or inconclusive." : d.acts[0] === "apply" ? "Wit makes the change when you confirm; its undo is one click." : "";
  return `<div id="why-${it.id}" style="grid-area: more; background: ${C.bg}; border: 1px solid ${C.line}; border-left: 4px solid ${it.tier === 1 ? C.miss : C.run}; border-radius: 10px; padding: 12px 16px; display: flex; flex-direction: column; gap: 10px">
<div style="display: flex; flex-direction: column; gap: 4px">${eyebrow("Evidence")}<ul style="margin: 0; padding-left: 18px; font: 13.5px/1.6 ${C.font}; color: ${C.ink2}">${d.bullets.map((b) => `<li>${b}</li>`).join("")}</ul>${it.evidence ? `<span style="font: 12.5px ${C.font}; color: ${C.muted}">From ${link(it.evidence[0], it.evidence[1], "font-size: 12.5px; display: inline")}</span>` : ""}</div>
<details${howOpen ? " open" : ""} style="border-top: 1px solid ${C.line}; padding-top: 6px"><summary style="display: inline-flex; gap: 6px; align-items: center; min-height: 32px; font: 600 13.5px ${C.font}; color: ${C.ink2}; cursor: pointer">${icon(howOpen ? "chevD" : "chevR", 12)}How to do it, and how to undo it</summary><p style="margin: 4px 0 0; font: 13.5px/1.55 ${C.font}; color: ${C.ink}">${d.how}</p>${d.undoHow ? `<p style="margin: 4px 0 0; font: 13.5px/1.55 ${C.font}; color: ${C.ink2}"><b style="font-weight: 600">Undo:</b> ${d.undoHow}</p>` : ""}</details>
<div style="display: flex; gap: 10px 14px; align-items: center; flex-wrap: wrap">${acts}${dismiss}${what ? `<span style="font: 13px ${C.font}; color: ${C.muted}">${what}</span>` : ""}</div>
${howRanked(it, i, list, rankOpen)}</div>`;
}
/** One briefing card. DOM order: title (with its rank and Critical, hidden), why, value, chips, actions (then the opened Why). */
export function briefCard(it, i, { expanded = false, list = BRIEF, howOpen = false, rankOpen = false } = {}) {
  const crit = it.tier === 1, hid = `bt-${it.id}`;
  return `<li id="card-${it.id}" style="list-style: none; display: grid; grid-template-columns: 40px minmax(0, 1fr) 240px; grid-template-areas: 'num chips value' 'num title value' 'num why value' 'num acts acts' 'num more more'; gap: 6px 18px; align-items: start; background: ${C.surface}; border: 1px solid ${C.line}; ${crit ? `border-left: 4px solid ${C.miss};` : ""} border-radius: 12px; padding: 16px 18px">
<span aria-hidden="true" style="grid-area: num; font: 750 26px/1 ${C.display}; color: ${crit ? C.miss : C.muted}">${i + 1}</span>
${h3(`${rankSR(it, i)}${it.title}`, "grid-area: title; font-size: 17px", hid)}
${p(it.why, C.ink2, 14, "grid-area: why")}
<div style="grid-area: value">${valueBlock(it)}</div>
<div style="grid-area: chips; display: flex; gap: 8px; align-items: center; flex-wrap: wrap">${crit ? `<span aria-hidden="true">${critChip()}</span>` : ""}${tag(it.kind, C.ink2)}<span style="font: 12.5px ${C.font}; color: ${C.muted}">from ${it.evidence ? it.evidence[0] : it.home}</span></div>
<div style="grid-area: acts; display: flex; gap: 18px; align-items: center; flex-wrap: wrap; margin-top: 2px">${it.apply ? btn("Apply…", "min-height: 32px", "solid", ` aria-describedby="${hid}"`) : ""}${link(`${it.open}${icon("arrowR", 13)}`, it.href, "", ` aria-describedby="${hid}"`)}${it.evidence ? link(`Evidence: ${it.evidence[0]}${icon("arrowR", 13)}`, it.evidence[1], "font-weight: 500", ` aria-describedby="${hid}"`) : ""}<span style="flex: 1"></span><button type="button" aria-expanded="${expanded}" aria-controls="why-${it.id}" aria-describedby="${hid}" style="display: inline-flex; gap: 6px; align-items: center; min-height: 32px; padding: 0 12px; background: ${expanded ? C.bg : "transparent"}; border: 1px solid ${C.muted}; border-radius: 8px; color: ${C.ink}; font: 600 13.5px ${C.font}">${icon(expanded ? "chevU" : "chevD", 13)}Details</button></div>
${expanded ? drill(it, i, list, { howOpen, rankOpen }) : `<div id="why-${it.id}" hidden></div>`}
</li>`;
}
/** “Also flagged, not priced”: compact cards for the worst banded items with no dollar value that aren't cards above. */
export function flaggedStrip(items, list = BRIEF) {
  if (!items.length) return "";
  return `<section id="also-flagged" aria-labelledby="af-h" style="display: flex; flex-direction: column; gap: 8px">
<div style="display: flex; gap: 10px 14px; align-items: baseline; flex-wrap: wrap">${h2("Also flagged, not priced", "font-size: 15.5px; font-weight: 650", "af-h")}<span style="font: 13px ${C.font}; color: ${C.muted}">The worst items with a band and no dollar value, one per page, that aren't cards above; ranked in All of it</span></div>
<ul role="list" style="list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(${items.length}, minmax(0, 1fr)); gap: 10px">${items.map((b) => `<li id="flag-${b.id}" style="display: flex; flex-direction: column; gap: 6px; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 10px; padding: 12px 14px">
<h3 id="fl-${b.id}" style="margin: 0; display: flex; gap: 8px; align-items: flex-start; font: 650 14.5px/1.35 ${C.font}"><span style="margin-top: 2px">${statusDot(b.band, 13)}</span><span><span style="${SR}">${rankOf(b.id, list)}. </span>${b.title}</span></h3>
<p style="margin: 0; font: 13px/1.45 ${C.font}; color: ${C.ink2}">${flagText(b, list)}</p>
<div style="display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; margin-top: auto"><span style="font: 12.5px ${C.font}; color: ${C.muted}">#${rankOf(b.id, list)} · ${BAND_WORD[b.band]} · from ${b.home}</span>${link(`Open${icon("arrowR", 12)}`, b.href, "font-size: 13px", ` aria-describedby="fl-${b.id}"`)}</div></li>`).join("")}</ul></section>`;
}
/** Already earning: Discover's Keep (tokens, graded B) and, on its own line, a practice's saving (your time). Never added, never in the value a month. */
const keepLine = () => `<div style="display: flex; flex-direction: column; gap: 6px; padding: 10px 16px; border: 1px dashed ${C.line}; border-radius: 10px; font: 13.5px/1.5 ${C.font}; color: ${C.ink2}">
<p style="margin: 0; display: flex; gap: 10px; align-items: center; flex-wrap: wrap">${tag("Keep", C.ok, C.okBg)}<span><b style="color: ${C.ink}">${keepText}</b>: ${KEEP.why} ${link(`Next${icon("arrowR", 12)}`, KEEP.href, "font-size: 13.5px; display: inline-flex")}</span></p>
<p style="margin: 0; display: flex; gap: 10px; align-items: center; flex-wrap: wrap">${tag("Practice", C.ink2)}<span><b style="color: ${C.ink}">${practiceSaveText}</b>, keeping the practice on. ${link(`Practices › TDD${icon("arrowR", 12)}`, "#practices?pic=cards&item=tdd", "font-size: 13.5px; display: inline-flex")}</span></p>
<p style="margin: 0; font: 12.5px ${C.font}; color: ${C.muted}">Neither is a change, so neither is counted in the value a month.</p></div>`;
export function allOfIt(open = false, list = BRIEF) {
  const crit = list.filter((b) => b.tier === 1).length, pr = list.filter((b) => b.ev).length, un = list.length - crit - pr;
  const src = SOURCES(list);
  const sum = list.filter((b) => b.ev).reduce((s, b) => s + b.ev, 0);
  const th = (t, r) => `<th scope="col" style="padding: 7px 10px; border-bottom: 1px solid ${C.line}; text-align: ${r ? "right" : "left"}; font: 600 11px ${MONO}; text-transform: uppercase; letter-spacing: .05em; color: ${C.muted}; white-space: nowrap">${t}</th>`;
  const td = (t, r, extra = "") => `<td style="padding: 8px 10px; border-bottom: 1px solid ${C.line}; text-align: ${r ? "right" : "left"}; vertical-align: top; ${extra}">${t}</td>`;
  const table = `<table style="border-collapse: collapse; width: 100%; min-width: 900px; font: 13.5px ${C.font}; font-variant-numeric: tabular-nums"><caption style="${SR}">Every briefing item, ranked</caption><thead><tr>${th("#")}${th("Item")}${th("Kind")}${th("Evidence in")}${th("Expected a month", 1)}${th("Worth if it works · sure")}</tr></thead><tbody>
${list.map((b, i) => `<tr id="brief-${b.id}" tabindex="-1">${td(i + 1, 0, `color: ${C.muted}`)}${td(`<a href="${b.href}" style="color: ${C.ink}; font-weight: 600">${b.title}</a>`)}${td(b.tier === 1 ? critChip() : `<span style="display: inline-flex; gap: 6px; align-items: center">${b.band ? statusDot(b.band, 12) : ""}${tag(b.kind, C.ink2)}</span>`)}${td(b.evidence ? b.evidence[0] : b.home, 0, `color: ${C.ink2}; white-space: nowrap`)}${td(b.tier === 1 ? `<span style="color: ${C.miss}; font-weight: 650">${b.impact[0]} ${b.impact[1]}</span>` : b.ev ? `<b>≈$${b.ev}</b>` : `<span style="color: ${C.muted}">${b.unpriced[0].toLowerCase()}</span>`, 1)}${td(b.tier === 1 ? `<span style="color: ${C.muted}">critical: ranks first</span>` : b.ev ? worthLine(b) : b.band ? `${BAND_WORD[b.band]} · ${b.unpriced[2]}` : `${sureText(b)} · ${b.unpriced[2]}`, 0, `color: ${C.ink2}`)}</tr>`).join("")}
<tr id="brief-${KEEP.id}">${td("", 0)}${td(`<a href="${KEEP.href}" style="color: ${C.ink2}">${KEEP.title}</a>`)}${td(tag("Keep", C.ok, C.okBg))}${td("Improvements › Next", 0, `color: ${C.ink2}; white-space: nowrap`)}${td(`<span style="color: ${C.muted}">already earning ≈$${KEEP.ev} in tokens</span>`, 1)}${td(`${KEEP.grade} · weaker evidence (before vs since) · not a change: not ranked or summed`, 0, `color: ${C.muted}`)}</tr>
</tbody></table>`;
  return `<details id="all-of-it"${open ? " open" : ""} style="background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 12px"><summary style="display: flex; gap: 12px; align-items: center; padding: 14px 18px; cursor: pointer; flex-wrap: wrap">${icon(open ? "chevD" : "chevR", 14, C.ink)}<span style="font: 650 16px ${C.display}">All of it</span><span style="font: 13.5px ${C.font}; color: ${C.muted}">${list.length} items ranked · evidence in ${src.map(([t, n]) => `${t} ${n}`).join(" · ")}</span><span style="flex: 1"></span><span style="display: inline-flex; gap: 8px; flex-wrap: wrap">${pill(crit ? "bad" : "good", `${crit} critical`)}${pill("unknown", `${pr} priced, ≈$${sum}`)}${pill("unknown", `${un} not priced`)}</span></summary>
<div style="padding: 0 18px 16px; display: flex; flex-direction: column; gap: 12px">${seg([`All ${list.length}`, ...src.map(([t, n]) => `${t} ${n}`)], "All", "Evidence in")}${scroller("All briefing items, ranked", table)}${p("Each title opens its tab. A link to a row here (from the tab index below) opens All of it and moves focus to that row.", C.muted, 12.5)}</div></details>`;
}
/** “Every tab, in a line”: a band mark (shape and colour), the tab, its headline, and the briefing items behind a warn or bad band. */
export function tabIndex(rows = INDEX, list = BRIEF, cards = list.slice(0, TOP), flagged = []) {
  return `<section aria-labelledby="ix-h" style="display: flex; flex-direction: column; gap: 12px">
<div style="display: flex; justify-content: space-between; align-items: baseline; gap: 12px; flex-wrap: wrap">${h2("Every tab, in a line", "font-size: 20px", "ix-h")}<span style="font: 13px ${C.font}; color: ${C.muted}">The mark is the tab's worst band · a band that needs you points into the briefing</span></div>
<ul style="list-style: none; margin: 0; padding: 0; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 12px; overflow: hidden">${rows.map(([t, s, line, refs, reasons], i) => {
    const ids = (refs || []).filter((id) => rankOf(id, list)).sort((a, b) => rankOf(a, list) - rankOf(b, list));
    const refLinks = ids.length ? `<span style="white-space: nowrap">In the briefing: ${ids.map((id) => numLink(id, anchorOf(id, cards, flagged), list)).join(" · ")}</span>` : "";
    const why = (reasons || []).map(([r, href]) => `<span>not ranked: ${link(r, href, "font: 12.5px " + C.font + "; display: inline")}</span>`).join("");
    const right = s === "warn" || s === "bad" ? `<span style="display: flex; flex-direction: column; align-items: flex-end; gap: 3px; font: 12.5px ${C.font}; color: ${C.muted}; text-align: right; max-width: 330px">${refLinks}${why}</span>` : "";
    return `<li style="display: grid; grid-template-columns: 16px 116px minmax(0, 1fr) auto; gap: 12px; align-items: center; padding: 11px 16px; ${i ? `border-top: 1px solid ${C.line};` : ""}">${statusDot(s)}<a href="#${t.toLowerCase()}" style="font: 650 14.5px ${C.font}; color: ${C.ink}; text-decoration: underline; text-decoration-color: ${C.line}; text-underline-offset: 4px">${t}</a><span style="font: 14px/1.45 ${C.font}; color: ${C.ink2}">${line}</span>${right}</li>`;
  }).join("")}</ul></section>`;
}
function briefingHead(note) {
  return `<div style="display: flex; justify-content: space-between; align-items: flex-end; gap: 12px 24px; flex-wrap: wrap">
<div style="display: flex; flex-direction: column; gap: 4px">${h2("The briefing", "", "br-h")}${p(note, C.muted, 14)}</div>
${link(`How the ranking works${icon("info", 13)}`, "#glossary?metric=briefing.valueUsdMonth", "font-weight: 500")}</div>`;
}
/** “Right now”: one line under the key numbers that opens to the status tables (renderStatus). Its waiting count shows only when card #1 isn't the waiting item. */
function rightNow(open = false, waitingIsCard1 = true) {
  const th = (t) => `<th scope="col" style="padding: 6px 10px; text-align: left; font: 600 11px ${MONO}; text-transform: uppercase; letter-spacing: .05em; color: ${C.muted}; border-bottom: 1px solid ${C.line}">${t}</th>`;
  const td = (t, extra = "") => `<td style="padding: 7px 10px; border-bottom: 1px solid ${C.line}; ${extra}">${t}</td>`;
  const tbl = (cap, heads, rows) => `<table style="border-collapse: collapse; width: 100%; font: 13.5px ${C.font}"><caption style="text-align: left; padding: 0 0 6px; font: 650 14px ${C.font}">${cap}</caption><thead><tr>${heads.map(th).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => td(c)).join("")}</tr>`).join("")}</tbody></table>`;
  const tables = `<div style="padding: 0 18px 16px; display: grid; grid-template-columns: repeat(auto-fit, minmax(330px, 1fr)); gap: 18px; align-items: start">
${tbl("Waiting on you (1, card #1)", ["Session", "Asks", "Since"], [[`<b>billing retries</b><div style="font: 12px ${C.font}; color: ${C.muted}">fix/billing-retries</div>`, code("npm run db:migrate"), `22:00 · <span style="color: ${C.miss}; font-weight: 650">14 min</span>`]])}
${tbl("Sessions working (3)", ["Session", "Doing", "For"], [["invoice export", "implementer · editing", "12 min"], ["webhook replay", "running tests", "22 min"], ["docs sweep", "reading", "4 min"]])}
${tbl("Finished lately (5, 1 failed)", ["Session", "Ended", "Result"], [["retry billing webhooks", "20:09", pill("bad", "tests failing")], ["rate-limit tests", "21:40", pill("good", "done")], ["stripe sdk bump", "20:55", pill("good", "done")], ["lint cleanup", "19:30", pill("good", "done")], ["csv export spike", "18:12", pill("good", "done")]])}
</div>`;
  return `<details id="rightnow"${open ? " open" : ""} style="background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 12px"><summary style="display: flex; gap: 12px; align-items: center; padding: 11px 18px; cursor: pointer; flex-wrap: wrap">${icon(open ? "chevD" : "chevR", 14, C.ink)}<span style="font: 650 15px ${C.display}">Right now</span><span style="font: 14px ${C.font}; color: ${C.ink2}">${waitingIsCard1 ? "" : `<b style="color: ${C.miss}">1 waiting</b> · `}3 running · 5 finished, 1 failed</span><span style="flex: 1"></span><span style="font: 12.5px ${C.font}; color: ${C.muted}">${open ? "Hide" : "Show"} the sessions · live</span></summary>${open ? tables : ""}</details>`;
}
const worstStage = () => STAGES.find(([, b]) => b === "bad");
/** The value a month adds both bases, split in its subtitle: your time (CI, only if you wait on each run, + coverage-gate.sh's hook
 * waits; odds unknown) and tokens (Explore on Haiku, 72% sure). */
const EV = (id) => BRIEF.find((b) => b.id === id).ev;
export const VALUE_SUB = `$${D.timeMonth} of your time ($${EV("e2e")} if you wait on CI + $${EV("covgate")} of hook waits; odds unknown) + $${D.tokensMonth} of tokens (72% sure)`;
if (EV("e2e") + EV("covgate") !== D.timeMonth) throw new Error("VALUE_SUB: your time is not the sum of its parts");
/** The Also flagged tile: the strip's items (one per page), by tab, and how many items in all have no dollar value. */
const NOT_PRICED = (list) => list.length - list.filter((b) => b.tier === 1).length - list.filter((b) => b.ev).length;
export const OVERVIEW_NUMS = () => [
  ["Critical", "2", "1 waiting · 1 failing on main", C.miss, "alert"],
  ["Also flagged", String(FLAGGED_ALL.length), `${flagSplit()} · of ${NOT_PRICED(BRIEF)} not priced`, C.part, "alert", "#also-flagged"],
  ["Value a month (expected)", D.valueMonth, VALUE_SUB, C.line],
  ["Health score", String(D.health), `Worst stage: ${worstStage()[0]}, CI failing on main → #2`, C.miss, "alert", "#card-cimain"],
];
const FOOT = () => `<p style="margin: 0; font: 13px/1.5 ${C.font}; color: ${C.muted}">From the briefing: one ranking every design shows. Critical items come first and are never hidden; then priced items by expected dollars a month (value × confidence; grades A 0.9 · B 0.7 · C 0.4 · D 0.2; a missing confidence is 0.5); then items with no dollar value, by band and then confidence, left out of every sum. Each source keeps its own window for dollars a month, whatever the page's range: Improvements' rules 7 days (CI's stages included), actions 14 days, the Catalogue 30 days. A range's expected value is its midpoint × confidence.</p>`;
function overviewBody({ light = false } = {}) {
  const top = BRIEF.slice(0, TOP), flagged = flaggedOf(BRIEF, top);
  return classic("Overview", `${mergeNotice()}
${vhead("Overview")}
${headline(HEADLINE())}
${sinceLine()}
${keyNums(OVERVIEW_NUMS())}
${rightNow(light, BRIEF[0].id === "waiting")}
<section aria-labelledby="br-h" style="display: flex; flex-direction: column; gap: 14px">
${briefingHead("Most important first: anything critical, then what each change is expected to be worth a month. Dollars use $100/h, the default; set your rate in Practices.")}
<ol role="list" style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px">${top.map((it, i) => briefCard(it, i, { expanded: i === 2, howOpen: light, rankOpen: light })).join("")}</ol>
${flaggedStrip(flagged)}
${keepLine()}
${allOfIt(light)}
</section>
${tabIndex(INDEX, BRIEF, top, flagged)}
${FOOT()}`, { gap: 26 });
}

export function overviewBoards() {
  theme("dark");
  board("Main.dc.html", "Overview · the ranked briefing · Classic dark", 0, "overview", overviewBody());
  theme("light");
  board("Overview-light.dc.html", "Overview · the ranked briefing · Classic light, Right now and All of it open", 0, "overview", overviewBody({ light: true }));
  hybridOverview();
  phoneOverview();
  calm();
  costChip();
}

// ================= Hybrid: the briefing written out (margin index, Ask, ranked prose) =================
function hybridOverview() {
  theme("hybrid");
  const pips = (n, word) => `<span style="display: inline-flex; gap: 6px; align-items: center; font-style: normal; ${CAPS}"><span aria-hidden="true" style="display: inline-flex; gap: 3px">${[1, 2, 3].map((i) => `<i style="width: 6px; height: 6px; border-radius: 50%; border: 1.2px solid ${i <= n ? C.ink2 : C.muted}; background: ${i <= n ? C.ink2 : "transparent"}"></i>`).join("")}</span>${word}</span>`;
  const kick = (t, col = C.accent) => `<span style="font: 700 14px ${SERIF}; font-style: normal; ${CAPS}; color: ${col}; margin-right: 10px">${t}</span>`;
  // A figure that opens its item's basis: it controls the basis block and is described by the item's h3, 24 px tall (44 under pointer: coarse).
  const fig = (t, it, open = false) => `<button type="button" aria-expanded="${open}" aria-controls="hwhy-${it.id}" aria-describedby="hb-${it.id}" style="display: inline-flex; align-items: baseline; min-height: 24px; padding: 0 2px; margin: 0; border: 0; border-bottom: 1.5px dotted ${C.rule}; background: none; font: 600 1.04em/1.2 ${SERIF}; font-variant-numeric: lining-nums tabular-nums; color: ${C.ink}">${t}</button>`;
  const hbtn = `display: inline-flex; align-items: center; min-height: 24px; padding: 0 2px`;
  // Each item's lead is an h3 (its rank and Critical first, hidden), then its prose and its meta line.
  const item = (it, i, body, meta, expanded = "") => {
    const crit = it.tier === 1;
    return `<li id="card-${it.id}" style="position: relative; padding-left: 2.7rem; display: flex; flex-direction: column; gap: 6px">
<span aria-hidden="true" style="position: absolute; left: 0; top: -.05em; font: 400 2.1rem/1 ${SERIF}; font-variant-numeric: oldstyle-nums; color: ${crit ? C.accent : C.rule}">${i + 1}</span>
<h3 id="hb-${it.id}" style="margin: 0; display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: baseline; font: 600 20px/1.4 ${SERIF}; max-width: 60ch">${rankSR(it, i)}<span aria-hidden="true" style="display: inline-flex; gap: 5px; align-items: center; font: 700 15px ${SERIF}; ${CAPS}; color: ${crit ? C.accent : C.ink2}">${crit ? `${statusDot("bad", 12)}Critical` : it.kind}</span><span>${it.title}</span></h3>
<p style="margin: 0; font: 400 19px/1.62 ${SERIF}; max-width: 60ch">${body}</p>
<p style="margin: 0; display: flex; flex-wrap: wrap; gap: 4px 16px; align-items: center; max-width: 60ch; font: italic 15.5px/1.45 ${SERIF}; color: ${C.muted}">${meta}</p>${expanded || `<div id="hwhy-${it.id}" hidden></div>`}</li>`;
  };
  const meta = (it, cert, open = false) => `<span>from ${it.evidence ? it.evidence[0] : it.home}</span>${cert}${it.effort ? `<span>${effortText(it)}</span>` : ""}${ul(it.open, it.href, hbtn, ` aria-describedby="hb-${it.id}"`)}${it.evidence ? ul(`Evidence: ${it.evidence[0]}`, it.evidence[1], hbtn, ` aria-describedby="hb-${it.id}"`) : ""}<button type="button" aria-expanded="${open}" aria-controls="hwhy-${it.id}" aria-describedby="hb-${it.id}" style="${hbtn}; background: none; border: 0; font: italic 15.5px ${SERIF}; color: ${C.ink2}; text-decoration: underline dotted; text-decoration-color: ${C.rule}; text-underline-offset: 4px">${open ? "Hide details" : "Details"}</button>`;
  const B = BRIEF;
  // A card's details in Hybrid: the evidence, how to do it and undo it, its actions, then “How this was ranked” collapsed.
  const hdrill = (it, i) => `<div id="hwhy-${it.id}" style="border-left: 2px solid ${C.accent}; padding: 4px 0 4px 20px; margin-top: 6px; display: flex; flex-direction: column; gap: 10px; max-width: 60ch">
<p style="margin: 0; font: 17px/1.6 ${SERIF}">${kick("Evidence")}${it.drill.bullets.join(" ")}</p>
<details style="font: 16px/1.55 ${SERIF}"><summary style="${hbtn}; font: italic 16px ${SERIF}; color: ${C.ink2}; cursor: pointer; text-decoration: underline dotted; text-decoration-color: ${C.rule}; text-underline-offset: 4px">How to do it, and how to undo it</summary><p style="margin: 6px 0 0">${it.drill.how} Undo: ${it.drill.undoHow.toLowerCase()}</p></details>
<p style="margin: 0; display: flex; flex-wrap: wrap; gap: 8px 18px; align-items: center"><button type="button" aria-describedby="hb-${it.id}" style="min-height: 36px; padding: 0 16px; border: 0; border-radius: 2px; background: ${C.ink}; color: ${C.bg}; font: 700 15px ${SERIF}; ${CAPS}">Start a 14-day trial</button>${ubtn("Dismiss", "", ` aria-describedby="hb-${it.id}"`)}<span style="font: italic 14.5px ${SERIF}; color: ${C.muted}">You make the change; Wit compares before and since and says keep, revert or inconclusive.</span></p>
<details style="font: 15.5px/1.55 ${SERIF}; color: ${C.ink2}"><summary style="${hbtn}; font: italic 15.5px ${SERIF}; color: ${C.ink2}; cursor: pointer; text-decoration: underline dotted; text-decoration-color: ${C.rule}; text-underline-offset: 4px">How this was ranked: third, the highest expected value after the two critical items</summary><p style="margin: 6px 0 0">${it.worked.replace(/<\/?b>/g, "")}; × 50% (odds unknown, counted as 50%) = about $${it.ev} expected. Next is “${B[3].title}”, about $${B[3].ev}. Dollars at $100 an hour, the default (${ul("set yours", "#practices?pic=cards&focus=rates")}).</p></details></div>`;
  const priceProse = (it, open = false) => `Worth ${it.worth} a month if it works, ${it.confUnknown ? "but the odds are unknown, counted as 50%" : `${pct(it.conf)} sure`}, so about ${fig(`$${it.ev} expected`, it, open)}${it.time ? `, counted as your time${it.wait ? ` ${it.wait}` : ""}` : ", in tokens"}. ${it.why}`;
  const items = [
    item(B[0], 0, `A session waits on you: it asks to run <code style="font: 15px ${MONO}">npm run db:migrate</code>, and has been stopped for ${fig("14 min", B[0])}, since 22:00.`, meta(B[0], pips(3, "Measured"))),
    item(B[1], 1, `CI on main has failed since <code style="font: 15px ${MONO}">c4e91a2</code> “feat: retry billing webhooks”: its integration job fails (2 h, 3 commits waiting), so a release now would ship a failing build. ${fig("3 tests", B[1])} fail locally at c4e91a2.`, meta(B[1], pips(2, "Inferred"))),
    item(B[2], 2, priceProse(B[2], true), meta(B[2], pips(2, "Estimate"), true),
      hdrill(B[2], 2)),
    item(B[3], 3, priceProse(B[3]), meta(B[3], pips(2, "Estimate"))),
    item(B[4], 4, priceProse(B[4]), meta(B[4], pips(2, "Estimate"))),
  ].join("");
  const ring = (() => {
    const segs = BRIEF.map((b) => (b.tier === 1 ? "bad" : b.ev ? "warn" : "none"));
    const R = 70, cx = 90, cy = 90, n = segs.length, gap = 0.06;
    let s = `<svg viewBox="0 0 180 180" width="180" height="180" role="img" aria-label="The briefing's ${n} items: 2 critical (thick arcs with a tick), ${priced.length} priced at ${D.valueMonth} a month expected (solid), ${n - 2 - priced.length} not priced (dashed)">`;
    segs.forEach((st, i) => {
      const a0 = (i / n) * Math.PI * 2 - Math.PI / 2 + gap, a1 = ((i + 1) / n) * Math.PI * 2 - Math.PI / 2 - gap, am = (a0 + a1) / 2;
      const p0 = [cx + R * Math.cos(a0), cy + R * Math.sin(a0)], p1 = [cx + R * Math.cos(a1), cy + R * Math.sin(a1)];
      s += `<path d="M${p0[0].toFixed(1)} ${p0[1].toFixed(1)} A${R} ${R} 0 0 1 ${p1[0].toFixed(1)} ${p1[1].toFixed(1)}" fill="none" stroke-width="${st === "bad" ? 17 : 8}" stroke="${st === "bad" ? C.accent : st === "warn" ? C.ink2 : C.rule}"${st === "none" ? ' stroke-dasharray="3 3"' : ""}/>`;
      if (st === "bad") s += `<line x1="${(cx + (R + 10) * Math.cos(am)).toFixed(1)}" y1="${(cy + (R + 10) * Math.sin(am)).toFixed(1)}" x2="${(cx + (R + 17) * Math.cos(am)).toFixed(1)}" y2="${(cy + (R + 17) * Math.sin(am)).toFixed(1)}" stroke="${C.accent}" stroke-width="2.5"/>`;
    });
    return s + `<text x="90" y="86" text-anchor="middle" font-family="${SERIF}" font-size="30" font-weight="600" fill="${C.ink}">${D.valueMonth}</text><text x="90" y="108" text-anchor="middle" font-family="${SERIF}" font-size="13" font-style="italic" fill="${C.muted}">a month, expected</text></svg>`;
  })();
  const top = BRIEF.slice(0, TOP), flagged = flaggedOf(BRIEF, top);
  const others = INDEX.map(([t, s, line, refs, reasons]) => {
    const ids = refs.filter((id) => rankOf(id)).sort((a, b) => rankOf(a) - rankOf(b));
    const r = (s === "warn" || s === "bad") ? `${ids.length ? ` <span style="font-style: italic; color: ${C.muted}">In the briefing as ${ids.map((id) => ul(`#${rankOf(id)}<span style="${SR}">: ${B.find((b) => b.id === id).short}</span>`, anchorOf(id, top, flagged))).join(", ")}.</span>` : ""}${(reasons || []).map(([why, href]) => ` <span style="font-style: italic; color: ${C.muted}">Not ranked: ${ul(why, href)}.</span>`).join("")}` : "";
    return `<li style="display: flex; gap: 10px; align-items: baseline"><span style="position: relative; top: 1px">${statusDot(s, 12)}</span><span style="font: 17px/1.55 ${SERIF}">${ul(`<span style="font-weight: 700; ${CAPS}">${t}</span>`, `#${t.toLowerCase()}`)} ${line}${r}</span></li>`;
  }).join("");
  const flaggedProse = `<section id="also-flagged" aria-labelledby="hyb-af" style="display: flex; flex-direction: column; gap: 10px; margin-top: 22px; max-width: 62ch">${hh("Also flagged, not priced", "hyb-af")}<ul role="list" style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px">${flagged.map((b) => `<li id="flag-${b.id}" style="display: flex; gap: 10px; align-items: baseline"><span style="position: relative; top: 1px">${statusDot(b.band, 12)}</span><span style="font: 17px/1.55 ${SERIF}"><span style="${SR}">${rankOf(b.id)}. </span><b style="font-weight: 600">${b.title}</b>: ${flagText(b)}. <span style="font-style: italic; color: ${C.muted}">#${rankOf(b.id)}, ${BAND_WORD[b.band].toLowerCase()}, from ${b.home}.</span> ${ul("Open", b.href, hbtn)}</span></li>`).join("")}</ul></section>`;
  const src = SOURCES().map(([t, n]) => `${t} ${n}`).join(" · ");
  const n = BRIEF.length, np = priced.length, nu = n - 2 - np;
  const inner = `<header style="display: flex; flex-direction: column; gap: 14px; padding-bottom: 26px; border-bottom: 1px solid ${C.line}">
<nav aria-label="Breadcrumb" style="font: 700 14px ${SERIF}; ${CAPS}; color: ${C.accent}"><span aria-current="location">Overview</span></nav>
<h1 style="margin: 0; font: 600 60px/1.02 ${SERIF}; letter-spacing: -.025em">Overview</h1>
<p style="margin: 0; font: italic 400 23px/1.4 ${SERIF}; color: ${C.ink2}; max-width: 38ch">${QUESTIONS.Overview}</p>
<div role="group" aria-label="Scope" style="display: flex; flex-wrap: wrap; gap: 6px 18px; align-items: center; margin-top: 6px; padding-top: 12px; border-top: 1px solid ${C.line}; font: 15px ${SERIF}; color: ${C.muted}">
<label>Project <select style="border: 0; border-bottom: 1px solid ${C.rule}; background: transparent; font: 15px ${SERIF}; color: ${C.ink}"><option>acme-api</option></select></label>
<label>Branch <select style="border: 0; border-bottom: 1px solid ${C.rule}; background: transparent; font: 15px ${SERIF}; color: ${C.ink}"><option>All branches</option></select></label>
<span role="group" aria-label="Time range" style="display: inline-flex; flex-wrap: wrap; gap: 4px">${["1 h", "Today", "7 days", "30 days", "90 days", "All"].map((r) => `<button type="button" aria-pressed="${r === "30 days"}" style="display: inline-flex; align-items: center; min-height: 24px; padding: 0 6px; border: 0; background: none; font: ${r === "30 days" ? 700 : 500} 15px ${SERIF}; color: ${r === "30 days" ? C.ink : C.muted}; ${r === "30 days" ? `text-decoration: underline; text-decoration-color: ${C.accent}; text-decoration-thickness: 2px; text-underline-offset: 6px;` : ""}">${r}</button>`).join("")}</span>
${ubtn("Compare…")}${ubtn("Refresh")}<span style="font: italic 14px ${SERIF}">updated 12 s ago</span></div>
${mergeNotice()}
</header>
<p aria-live="polite" style="margin: 0; font: 400 30px/1.36 ${SERIF}; letter-spacing: -.006em; max-width: 34ch"><span aria-hidden="true"><span style="float: left; font: 700 70px/.82 ${SERIF}; color: ${C.accent}; margin: 8px 8px 0 0">2</span> need you now; the biggest win is “${B[2].title}” (about $${B[2].ev} a month, expected, if you wait on each run).</span><span style="${SR}">2 need you now; the biggest win is “${B[2].title}” (about $${B[2].ev} a month, expected, if you wait on each run).</span></p>
<p style="margin: -18px 0 0; font: italic 16.5px/1.5 ${SERIF}; color: ${C.ink2}">Since you looked ${SEEN.at}: new ${SEEN.added.map((id) => `${ul(`#${rankOf(id)}<span style="${SR}">: ${B.find((b) => b.id === id).short}</span>`, `#card-${id}`)} ${B.find((b) => b.id === id).short}`).join(", ")}; resolved, ${SEEN.resolved.join(", ")}.</p>
<p style="margin: 0; display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; padding-block: 10px; border-block: 1px solid ${C.line}; font: 15.5px ${SERIF}; color: ${C.muted}">${kick("Assessment")}<span style="display: inline-flex; gap: 6px; align-items: center; font: 700 16px ${SERIF}; ${CAPS}; color: ${C.accent}">${statusDot("bad", 12)}Needs you now</span><span>${n} items: 2 critical, ${np} priced at ${D.valueMonth} a month expected, ${nu} not priced · dollars at $100/h, the default</span></p>
<section aria-labelledby="hyb-ask-h" style="display: flex; flex-direction: column; gap: 12px">${hh("Ask the briefing", "hyb-ask-h")}
<form role="search" aria-label="Ask a question of your data" style="display: flex; gap: 14px; align-items: center; border-bottom: 2px solid ${C.ink}; padding-bottom: 6px"><label for="hyb-q" style="${SR}">Your question</label><input id="hyb-q" type="text" placeholder="Ask in plain words: why is cost up?" style="flex: 1; min-width: 0; min-height: 44px; border: 0; background: transparent; padding: 4px 2px; font: italic 400 22px/1.3 ${SERIF}; color: ${C.ink}"><button type="submit" style="flex: none; min-height: 44px; padding: 0 22px; border: 0; border-radius: 2px; background: ${C.ink}; color: ${C.bg}; font: 700 16px ${SERIF}; ${CAPS}">Ask</button></form>
<p style="margin: 0; font: italic 15px ${SERIF}; color: ${C.muted}">Answered from your data · nothing leaves this machine. ⌘K asks too.</p>
<p style="margin: 0; display: flex; flex-wrap: wrap; gap: 4px 16px; align-items: center">${kick("Try")}${["what needs me?", "what should I fix first?", "why is ci slow?", "explain cache hit rate"].map((t) => `<button type="button" style="${hbtn}; border: 0; background: none; font: italic 16px ${SERIF}; color: ${C.ink2}; text-decoration: underline dotted; text-decoration-color: ${C.rule}; text-underline-offset: 4px">${t}</button>`).join("")}</p>
<p style="margin: 0; font: italic 14.5px ${SERIF}; color: ${C.muted}">Answers appear here when you ask, newest first.</p></section>
<section aria-labelledby="hyb-n" style="display: block">${hh("What needs you, most pressing first", "hyb-n")}
<figure style="float: right; width: 200px; margin: 22px 0 14px 28px; display: flex; flex-direction: column; gap: 8px">${ring}<figcaption style="font: italic 14px/1.4 ${SERIF}; color: ${C.muted}">The briefing's ${n} items, by shape: the two thick arcs with a tick are critical, the ${np} solid arcs are priced, and the ${nu} dashed arcs have no dollar value.</figcaption></figure>
<ol role="list" style="list-style: none; margin: 22px 0 0; padding: 0; display: flex; flex-direction: column; gap: 24px">${items}</ol>
<div style="clear: both"></div>
${flaggedProse}
<p style="margin: 20px 0 0; font: 16px/1.6 ${SERIF}; color: ${C.ink2}; max-width: 62ch">${kick("Keep", C.ok)}${keepText}: ${KEEP.why} (${ul("Next", KEEP.href)}). Separately, ${practiceSaveText.replace("TDD", "the TDD practice")} (${ul("Practices › TDD", "#practices?pic=cards&item=tdd")}). Neither is a change, so neither is counted in the value a month.</p>
<button type="button" aria-expanded="false" aria-controls="all-of-it" style="display: inline-flex; align-items: center; min-height: 24px; margin-top: 16px; padding: 4px 0; border: 0; background: none; font: 700 16px ${SERIF}; color: ${C.accent}; text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 5px">Read all of it: ${n} items as a table, by where the evidence is (${src})</button>
<div id="all-of-it" hidden><table style="border-collapse: collapse; width: 100%; font: 15px ${SERIF}"><caption style="text-align: left; font: 700 15px ${SERIF}; ${CAPS}; color: ${C.muted}">All of it, ranked</caption><thead><tr><th scope="col" style="text-align: left">#</th><th scope="col" style="text-align: left">Item</th><th scope="col" style="text-align: left">Evidence in</th><th scope="col" style="text-align: right">Expected a month</th></tr></thead><tbody>${BRIEF.map((b, i) => `<tr id="brief-${b.id}" tabindex="-1"><td>${i + 1}</td><td>${ul(b.title, b.href)}</td><td>${b.evidence ? b.evidence[0] : b.home}</td><td style="text-align: right">${b.tier === 1 ? "critical" : b.ev ? `≈$${b.ev}` : b.unpriced[0].toLowerCase()}</td></tr>`).join("")}</tbody></table></div>
</section>
<section aria-labelledby="hyb-o" style="display: flex; flex-direction: column; gap: 16px; padding-top: 24px; border-top: 1px solid ${C.line}">${hh("The other tabs, a line each", "hyb-o")}<ul style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; max-width: 62ch">${others}</ul></section>
<aside aria-label="How this briefing is written" style="padding-top: 14px; border-top: 1px solid ${C.line}"><p style="margin: 0; font: italic 15px/1.5 ${SERIF}; color: ${C.muted}">Written from the briefing, the one ranking every design reads: anything critical first, then by expected dollars a month, then what has no dollar value, by band and confidence. Hybrid writes it out; it never re-ranks. Marks are the same shapes as every design's: a triangle needs attention, a diamond needs a look, a ticked circle is good. Certainty: ●●● measured, ●●○ an estimate or inferred, ●○○ early, ○○○ no data yet.</p></aside>`;
  const inBrief = [...top.map((b, i) => [`#${i + 1}`, b.short, b.tier === 1 ? "Critical" : b.ev ? `≈$${b.ev} a month` : b.unpriced[0], `#card-${b.id}`, b.tier === 1]), ...flagged.map((b) => [`#${rankOf(b.id)}`, b.short, `Also flagged · ${BAND_WORD[b.band].toLowerCase()}`, `#flag-${b.id}`, false])];
  const body = `${skipLink()}${designBar("Hybrid")}
<div style="display: grid; grid-template-columns: minmax(0, 1fr) 736px 256px minmax(0, 1fr); column-gap: 64px; align-items: start">
<header style="grid-column: 3; grid-row: 1; background: transparent">${hybridIndex("Overview", { brief: inBrief })}</header>
<main id="main" style="grid-column: 2; grid-row: 1; padding: 40px 0 96px; display: flex; flex-direction: column; gap: 34px">${inner}</main>
</div>`;
  board("Overview-hybrid.dc.html", "Overview · the briefing in Hybrid · light paper", 0, "overview", body);
}

// ================= Overview on a phone (390 px) =================
function phoneOverview() {
  theme("dark");
  const pcard = (it, i) => {
    const crit = it.tier === 1, hid = `pb-${it.id}`;
    const val = crit ? `<b style="color: ${C.miss}">${it.impact[0]} ${it.impact[1]}</b> · ${it.impact[2]}${it.inferred ? " · inferred" : ""}` : it.ev ? `<b style="font: 750 17px ${FONT}; color: ${C.ink}">≈$${it.ev}</b>/mo expected${it.wait ? `, <b style="color: ${C.ink2}">${it.wait}</b>` : ""} · ${worthLine(it)}<span style="display: block; color: ${C.ink2}; font-weight: 600"><span style="${SR}">Effort and undo: </span>${effortText(it)}</span>` : `${it.unpriced[0]} · ${it.unpriced[1]}`;
    return `<li id="card-${it.id}" style="list-style: none; background: ${C.surface}; border: 1px solid ${C.line}; ${crit ? `border-left: 4px solid ${C.miss};` : ""} border-radius: 12px; padding: 12px 14px; display: flex; flex-direction: column; gap: 6px">
<h3 id="${hid}" style="order: 2; margin: 0; font: 650 15.5px/1.3 ${FONT}">${rankSR(it, i)}${it.title}</h3>
${p(it.why, C.ink2, 13.5, "order: 3")}
<p style="order: 4; margin: 0; font: 12.5px/1.45 ${FONT}; color: ${C.muted}">${val}</p>
<div aria-hidden="true" style="order: 1; display: flex; gap: 6px; align-items: center; flex-wrap: wrap"><b style="font: 750 17px ${FONT}; color: ${crit ? C.miss : C.muted}; margin-right: 2px">${i + 1}</b>${crit ? critChip() : ""}${tag(it.kind, C.ink2)}<span style="font: 12px ${FONT}; color: ${C.muted}">from ${it.evidence ? it.evidence[0] : it.home}</span></div>
<div style="order: 5; display: flex; gap: 4px 12px; flex-wrap: wrap; align-items: center">${it.apply ? btn("Apply…", "min-height: 44px", "solid", ` aria-describedby="${hid}"`) : ""}${link(`${it.open.replace("Open in ", "Open ").replace("Improvements › ", "")}${icon("arrowR", 13)}`, it.href, "min-height: 44px; font-size: 14px", ` aria-describedby="${hid}"`)}${it.evidence ? link(`Evidence${icon("arrowR", 13)}`, it.evidence[1], "min-height: 44px; font-size: 14px; font-weight: 500", ` aria-describedby="${hid}" aria-label="Evidence: ${it.evidence[0]}"`) : ""}<span style="flex: 1"></span><button type="button" aria-expanded="false" aria-controls="why-${it.id}" aria-describedby="${hid}" style="min-height: 44px; display: inline-flex; gap: 5px; align-items: center; padding: 0 12px; background: none; border: 1px solid ${C.muted}; border-radius: 8px; color: ${C.ink}; font: 600 13.5px ${FONT}">${icon("chevD", 13)}Details</button></div><div id="why-${it.id}" hidden></div></li>`;
  };
  const kn = OVERVIEW_NUMS().map(([l, v, note, tone, ic, href]) => {
    const st = `text-align: left; text-decoration: none; background: ${C.surface}; color: ${C.ink}; border: 1px solid ${C.line}; border-left: 3px solid ${tone}; border-radius: 10px; padding: 8px 10px; display: flex; flex-direction: column; gap: 1px; min-width: 0`;
    const inner = `<span style="font: 12px ${FONT}; color: ${C.muted}">${l.replace(" (expected)", "")}</span><span style="font: 750 20px/1.15 ${FONT}">${v}</span><span style="display: inline-flex; gap: 4px; align-items: center; font: 11.5px/1.3 ${FONT}; color: ${tone === C.line ? C.muted : tone}">${ic ? icon(ic, 11, "currentColor", 2) : ""}${note.replace(" of your time", " time").replace(" of tokens", " tokens").replace("Worst stage: ", "").replace(", CI failing on main", "")}</span>`;
    return href ? `<a href="${href}" style="${st}">${inner}</a>` : `<button type="button" style="${st}">${inner}</button>`;
  }).join("");
  const top = BRIEF.slice(0, TOP), flagged = flaggedOf(BRIEF, top);
  const pflag = `<section id="also-flagged" aria-labelledby="pf-h" style="display: flex; flex-direction: column; gap: 6px">${h2("Also flagged, not priced", "font-size: 15px; font-weight: 650", "pf-h")}<ul role="list" style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px">${flagged.map((b) => `<li id="flag-${b.id}" style="display: flex; gap: 10px; align-items: center; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 10px; padding: 8px 12px">${statusDot(b.band, 13)}<span style="flex: 1; min-width: 0; font: 13.5px/1.35 ${FONT}"><h3 id="pfl-${b.id}" style="margin: 0; font: 650 13.5px/1.35 ${FONT}"><span style="${SR}">${rankOf(b.id)}. </span>${b.title}</h3><span style="display: block; font-size: 12.5px; color: ${C.muted}">#${rankOf(b.id)} · ${b.home}</span></span>${link(`Open${icon("arrowR", 12)}`, b.href, "min-height: 44px; font-size: 13.5px", ` aria-describedby="pfl-${b.id}"`)}</li>`).join("")}</ul></section>`;
  const body = `<header style="border-bottom: 1px solid ${C.line}">
<div style="padding: 8px 12px; display: flex; gap: 8px; align-items: center"><span style="display: flex; align-items: center; gap: 6px; font: 750 16px ${FONT}"><span role="img" aria-label="Live connection" style="width: 8px; height: 8px; border-radius: 50%; background: ${C.ok}"></span>Wit</span><span style="flex: 1"></span>${phoneChip()}<button type="button" aria-label="Search or ask" style="width: 44px; height: 44px; flex: none; display: grid; place-items: center; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 8px; color: ${C.ink}">${icon("search", 15)}</button></div>
${phoneTabs("Overview")}</header>
<main style="padding: 14px 14px 28px; display: flex; flex-direction: column; gap: 14px">
${mergeNotice({ compact: true })}
<div style="display: flex; justify-content: space-between; align-items: baseline"><h1 style="margin: 0; font: 750 28px/1.1 ${FONT}">Overview</h1><span style="font: 12px ${MONO}; color: ${C.muted}">30 days · acme-api</span></div>
<p style="margin: 0; font: 600 17px/1.4 ${FONT}">${HEADLINE()}</p>
<p style="margin: 0; font: 13px/1.45 ${FONT}; color: ${C.ink2}"><span style="color: ${C.muted}">Since you looked ${SEEN.at}:</span> new ${SEEN.added.map((id) => `${numLink(id, `#card-${id}`)} ${BRIEF.find((b) => b.id === id).short}`).join(", ")} · resolved: ${SEEN.resolved.join(", ")}</p>
<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px">${kn}</div>
<a href="#overview?focus=status" style="display: flex; gap: 8px; align-items: center; min-height: 44px; padding: 0 12px; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 10px; color: ${C.ink}; text-decoration: none; font: 13.5px ${FONT}"><b style="white-space: nowrap">Right now</b><span style="color: ${C.ink2}">3 running · 5 done, 1 failed</span><span style="flex: 1"></span>${icon("chevR", 13, C.muted)}</a>
<div style="display: flex; justify-content: space-between; align-items: baseline">${h2("The briefing", "font-size: 19px")}<span style="font: 12px ${FONT}; color: ${C.muted}">at $100/h, the default</span></div>
<ol role="list" style="margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px">${top.map(pcard).join("")}</ol>
${pflag}
<p style="margin: 0; padding: 10px 12px; border: 1px dashed ${C.muted}; border-radius: 10px; font: 13px/1.45 ${FONT}; color: ${C.ink2}">${tag("Keep", C.ok, C.okBg)} <b style="color: ${C.ink}">≈$${KEEP.ev}/month in tokens</b>: keep the context7 MCP (B) · ${practiceSaveText} (${link("Practices › TDD", "#practices?pic=cards&item=tdd", "font-size: 13px; display: inline")}). Neither is a change, so neither is counted in the value a month.</p>
${link(`All ${BRIEF.length} items, by where the evidence is${icon("arrowR", 13)}`, "#overview?all=1", "min-height: 44px; font-size: 14px")}
<section aria-labelledby="pix-h" style="display: flex; flex-direction: column; gap: 6px">${h2("Every tab, in a line", "font-size: 15px; font-weight: 650", "pix-h")}<ul role="list" style="list-style: none; margin: 0; padding: 0; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 10px">${INDEX.map(([t, st, , refs, reasons], i) => {
    const ids = refs.filter((id) => rankOf(id)).sort((a, b) => rankOf(a) - rankOf(b));
    return `<li style="display: flex; flex-wrap: wrap; gap: 0 10px; align-items: center; min-height: 44px; padding: 0 12px; ${i ? `border-top: 1px solid ${C.line};` : ""}">${statusDot(st, 13)}<a href="#${t.toLowerCase()}" style="flex: 1; display: flex; align-items: center; min-height: 44px; font: 650 14px ${FONT}; color: ${C.ink}">${t}</a><span style="display: flex; gap: 8px; font: 13.5px ${FONT}">${ids.map((id) => numLink(id, ((h) => (h.startsWith("#brief-") ? `#overview?all=1&item=${id}` : h))(anchorOf(id, top, flagged)), BRIEF, "display: inline-grid; place-items: center; width: 44px; height: 44px; box-sizing: border-box")).join("")}</span>${(reasons || []).map(([r, h]) => `<span style="flex-basis: 100%; padding: 0 0 8px 23px; font: 12.5px/1.4 ${FONT}; color: ${C.muted}">not ranked: ${link(r, h, "font: 12.5px/1.4 " + FONT + "; display: inline")}</span>`).join("")}</li>`;
  }).join("")}</ul></section>
</main>`;
  board("Phone-overview.dc.html", "Overview · the briefing on a phone (390 px)", 390, "overview", body);
}

// ================= honest states: nothing critical, no rate set, a source not measured yet =================
function calm() {
  theme("dark");
  const list = BRIEF.filter((b) => b.tier === 2);
  const cards = list.slice(0, TOP), flagged = flaggedOf(list, cards);
  const nums = [
    ["Critical", "0", "none of the 5 critical rules applies", C.ok, "check"],
    ["Also flagged", String(FLAGGED_ALL.length), `1 below, 2 in the cards · of ${NOT_PRICED(list)} not priced`, C.part, "alert", "#also-flagged"],
    ["Value a month (expected)", D.valueMonth, VALUE_SUB, C.line],
    ["Health score", String(D.healthCalm), "Needs a look: Code, Deploy, AI efficiency", C.part, "alert", "#code?pic=map&metric=health.score"],
  ];
  const notMeasured = (title, why, how, act, label = "Not measured yet") => `<li style="list-style: none; display: grid; grid-template-columns: 40px minmax(0, 1fr) auto; gap: 6px 18px; align-items: start; border: 1.5px dashed ${C.line}; border-radius: 12px; padding: 16px 18px">
<span aria-hidden="true" style="grid-row: span 3; color: ${C.muted}">${icon("hourglass", 24, C.muted, 1.4)}</span>
<div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap">${pill("unknown", label)}${h3(title, "font-size: 16px")}</div>
<div style="grid-row: span 3; grid-column: 3">${act}</div>
${p(why, C.ink2, 14)}${p(how, C.muted, 13.5)}</li>`;
  const rows = [
    ["Code", "warn", "No failing tests and CI on main passes; e2e is the slowest CI stage; billing/webhooks.ts is the riskiest file to change (CRAP 48); change failure rate 11%.", ["e2e", "hotspot", "cfr"]],
    INDEX[1], INDEX[2], INDEX[3], INDEX[4], INDEX[5],
  ];
  const body = classic("Overview", `${vhead("Overview")}
${headline(`Nothing needs you now; the biggest win is “${BRIEF[2].title}” (≈$${BRIEF[2].ev}/month expected at the default $100/h, ${BRIEF[2].wait}).`)}
${sinceLine({ calm: true })}
${keyNums(nums).replace('<button type="button" aria-expanded="false"', '<button type="button" aria-expanded="true" aria-controls="crit-why"')}
<div id="crit-why" style="margin-top: -12px; max-width: 280px; box-sizing: border-box; padding: 10px 12px; background: ${C.surface}; border: 1px solid ${C.focus}; border-radius: 10px; font: 13px/1.5 ${FONT}; color: ${C.ink2}"><b style="color: ${C.ink}">The 5 critical rules, checked 12 s ago</b><ul style="margin: 4px 0 0; padding-left: 18px"><li>no session waits on you</li><li>CI on main passed its latest run</li><li>the guardrails hold at ${atReport()}</li><li>no target from your goals file is missed (you have none; defaults rank in tier 2)</li><li>no health stage is bad</li></ul></div>
<p style="margin: 0; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font: 13.5px ${FONT}; color: ${C.ink2}">${icon("dollar", 14, C.part)}No hourly rate set: minutes are turned into dollars at $100/h, the default. ${link("Set your rate in Practices", "#practices?pic=cards&focus=rates")}</p>
<section aria-labelledby="br-h" style="display: flex; flex-direction: column; gap: 14px">
${briefingHead("Most important first. Nothing is critical right now, so the briefing opens with what each change is expected to be worth, and fills all five cards.")}
<ol role="list" style="margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px">${cards.map((it, i) => briefCard(it, i, { list })).join("")}</ol>
${flaggedStrip(flagged, list)}
${allOfIt(false, list)}
<div style="display: flex; flex-direction: column; gap: 8px; margin-top: 6px">${h3("Not set, or not measured yet", "font-size: 16px")}${p("Wit says what it can't see rather than leaving it out silently.", C.muted, 13.5)}</div>
<ol role="list" style="margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px">
${notMeasured("Targets are Wit's defaults", "No goals file for acme-api, so the targets are Wit's 10 defaults. A missed default target ranks in tier 2 by its band, never as critical; none is missed now.", `Only targets you write in ${code(".claude/wit/goals.yml")} can be critical; ${code("wit targets init")} writes the defaults there for you to edit.`, btn("How targets work"), "Not set: defaults")}
${notMeasured("History's top finding", "Code › History hasn't finished reading this release's changes, so its top finding isn't in the briefing yet.", "It reads in the background at low priority: 40% so far.", btn("Open Code › History"))}
</ol>
<figure style="margin: 8px 0 0; display: flex; flex-direction: column; gap: 8px"><figcaption style="font: 600 12px ${MONO}; letter-spacing: .08em; text-transform: uppercase; color: ${C.muted}">The same card on a new project, before Wit has measured anything</figcaption>
<div style="display: grid; grid-template-columns: 40px minmax(0, 1fr) auto; gap: 6px 18px; align-items: start; border: 1.5px dashed ${C.line}; border-radius: 12px; padding: 16px 18px; max-width: 860px">
<span aria-hidden="true">${icon("hourglass", 24, C.muted, 1.4)}</span>
<div style="display: flex; flex-direction: column; gap: 4px">${h3("Nothing measured yet", "font-size: 16px")}${p("The briefing ranks from hook runs, tests, CI and sessions; none are recorded for this project yet, so there is nothing to rank and no value to show.", C.ink2, 14)}${p(`Run ${code("wit init")} to time every hook, then see what is recorded in Practices › Tools.`, C.muted, 13.5)}</div>
${btn(`Open Practices › Tools${icon("arrowR", 13)}`)}</div></figure>
</section>
${tabIndex(rows, list, cards, flagged)}`, { gap: 26 });
  board("Overview-calm.dc.html", "Overview · nothing critical · no rate set · default targets · not measured yet · Classic dark", 0, "states", body);
}

// ================= the top bar: four windows and the popover that names each figure's start =================
// Focus: on open, focus moves to the popover's heading (tabindex -1); Escape and Close return it to the chip. On a desktop it is a
// non-modal popover (aria-modal false). Below 640 px it is a modal sheet: aria-modal true, the page behind it inert, focus trapped
// between its heading and Close, By part stacked one window at a time.
// It leads with the answer (since start, the one place it is stated), then one table by part and window; Why “+” is a collapsed line.
function costPopover({ sheet = false, lead = null } = {}) {
  const w = WO, F = C.font;
  const th = (t, extra = "") => `<th scope="col" style="padding: 6px 8px; border-bottom: 1px solid ${C.line}; text-align: right; font: 600 11px ${MONO}; text-transform: uppercase; letter-spacing: .05em; color: ${C.muted}; ${extra}">${t}</th>`;
  const td = (t, extra = "") => `<td style="padding: 6px 8px; border-bottom: 1px solid ${C.line}; text-align: right; white-space: nowrap; ${extra}">${t}</td>`;
  const rh = (t, extra = "") => `<th scope="row" style="padding: 6px 8px; border-bottom: 1px solid ${C.line}; text-align: left; font: 500 13px ${F}; color: ${C.ink}; ${extra}">${t}</th>`;
  const dag = `<sup style="color: ${C.muted}">†</sup>`;
  // Every part Wit spends on (budget.ts PARTS); a part with none shows 0, so the parts add up to the project's total. Reads are counted
  // from Claude Code's usage where a Wit result is alone in its turn, and split by characters (≈) where results share one.
  const parts = [
    ["Read: what Wit's tools returned to Claude (counted + ≈)", ["≈40k (≈$0.04)", "≈700k (≈$0.61)", "≈8.1M (≈$7.35)", "≈21M (≈$19.69)"]],
    [`Context hooks injected${dag} (≈)`, ["≈1.2k (≈$0.01)", "≈26k (≈$0.08)", "≈96k (≈$0.29)", "≈96k (≈$0.29)"]],
    [`Coach judge${dag}`, ["0", "2.0k ($0.01)", "29k ($0.44)", "29k ($0.44)"]],
    [`SOLID judge${dag}`, ["0", "0", "12k ($0.18)", "12k ($0.18)"]],
    [`Benchmarks${dag}: Wit judging the 19 Dec round`, ["0", "0", "98k ($0.63)", "98k ($0.63)"]],
    [`Scans${dag}`, ["0", "0", "0", "0"]],
  ];
  const heads = ["1 h", "1 day", "30 days", "Since start"];
  // Where each window counts from, and the untagged spend kept apart from it: two rows under Total, not a second table.
  const from = ["21:14 today", "22:14 on 21 Dec", `22 Nov 2026; tagged parts${dag} from 18 Dec`, `9 Sep 2026, acme-api's first session; tagged parts${dag} from 18 Dec`];
  const apart = ["none", "none", `${w.untaggedMonth}, 22 Nov – 18 Dec<div style="font-weight: 400; color: ${C.ink2}; white-space: normal">to ${w.month[2]} if all of it was acme-api's</div>`, `${w.untaggedSince}, 9 Sep – 18 Dec<div style="font-weight: 400; color: ${C.ink2}; white-space: normal">to ${w.since[2]} if all of it was acme-api's</div>`];
  const totals = [`${w.hour[0]} (${w.hour[1]})`, `${w.day[0]} (${w.day[1]})`, `${w.month[0]} (${w.month[1]}+)`, `${w.since[0]} · <span style="font-weight: 400; color: ${C.ink2}">the figure above</span>`];
  const byPart = sheet
    ? `<section aria-labelledby="wo-bp" style="display: flex; flex-direction: column; gap: 6px"><h3 id="wo-bp" style="margin: 0; font: 600 13px ${F}">By part, one window at a time</h3><div role="radiogroup" aria-labelledby="wo-bp" style="display: flex; gap: 6px; flex-wrap: wrap">${heads.map((h, i) => `<button type="button" role="radio" aria-checked="${i === 3}" tabindex="${i === 3 ? 0 : -1}" style="min-height: 44px; padding: 0 12px; border-radius: 8px; border: 1px solid ${i === 3 ? C.ink : C.line}; background: ${i === 3 ? C.ink : C.surface}; color: ${i === 3 ? C.bg : C.ink}; font: 600 13px ${F}">${h}</button>`).join("")}</div>
<dl style="margin: 0; display: flex; flex-direction: column">${parts.map(([n, v]) => `<div style="display: flex; justify-content: space-between; gap: 12px; padding: 7px 0; border-bottom: 1px solid ${C.line}; font: 13px/1.4 ${F}"><dt style="color: ${C.ink}">${n}</dt><dd style="margin: 0; white-space: nowrap; font-variant-numeric: tabular-nums">${v[3]}</dd></div>`).join("")}<div style="display: flex; justify-content: space-between; gap: 12px; padding: 7px 0; border-bottom: 1px solid ${C.line}; font: 700 13px ${F}"><dt>Total for acme-api</dt><dd style="margin: 0">${w.since[0]} · <span style="font-weight: 400; color: ${C.ink2}">the figure above</span></dd></div><div style="display: grid; gap: 2px; padding: 7px 0; border-bottom: 1px solid ${C.line}; font: 13px/1.4 ${F}"><dt style="color: ${C.muted}">Counts from</dt><dd style="margin: 0; color: ${C.ink2}">${from[3]}</dd></div><div style="display: grid; gap: 2px; padding: 7px 0; font: 13px/1.4 ${F}"><dt style="color: ${C.muted}">Machine-wide, apart</dt><dd style="margin: 0; font-weight: 600">${apart[3]}</dd></div></dl></section>`
    : `<div role="region" aria-label="By part, scrolls sideways" tabindex="0" style="overflow-x: auto"><table style="border-collapse: collapse; width: 100%; font: 13px ${F}; font-variant-numeric: tabular-nums"><caption style="text-align: left; padding-bottom: 4px; font: 600 13px ${F}">By part, tokens and dollars, and where each window starts</caption><thead><tr>${th("Part", "text-align: left")}${heads.map((h) => th(h)).join("")}</tr></thead><tbody>
${parts.map(([n, v]) => `<tr>${rh(n)}${v.map((x) => td(x)).join("")}</tr>`).join("")}
<tr>${rh("Total for acme-api", "font-weight: 700")}${totals.map((x) => td(x, "font-weight: 700")).join("")}</tr>
<tr>${rh("Counts from", `color: ${C.muted}`)}${from.map((x) => td(x, `white-space: normal; text-align: right; color: ${C.ink2}; font-size: 12.5px`)).join("")}</tr>
<tr>${rh("Machine-wide, apart", `color: ${C.muted}`)}${apart.map((x) => td(x === "none" ? `<span style="color: ${C.muted}">none</span>` : x, "white-space: normal; font-weight: 600")).join("")}</tr></tbody></table></div>`;
  const disc = (label, body) => `<details style="border-top: 1px solid ${C.line}; padding-top: 4px"><summary style="display: inline-flex; gap: 6px; align-items: center; min-height: ${sheet ? 44 : 32}px; font: 600 13.5px ${F}; color: ${C.ink2}; cursor: pointer">${label} ${icon("chevR", 12)}</summary><div style="padding: 4px 0 6px">${p(body, C.ink2, 13)}</div></details>`;
  const L = lead ?? { big: `Since 9 Sep (acme-api's first session): ${w.since[1]}`, sub: `${w.counted} counted from Claude Code's usage + ${w.estimated} estimated · ${w.since[0]} tokens · up to ${w.since[2]} if all ${w.untaggedSince} of older untagged spend was acme-api's` };
  return `<div role="dialog" id="wo-pop" aria-modal="${sheet}" aria-labelledby="wo-t" aria-describedby="wo-lead" style="width: ${sheet ? "calc(100vw - 16px)" : "760px"}; max-width: calc(100vw - 16px); box-sizing: border-box; background: ${C.surface}; color: ${C.ink}; border: 1px solid ${C.line}; border-radius: ${sheet ? "14px 14px 0 0" : "12px"}; padding: 16px ${sheet ? 14 : 18}px; box-shadow: ${C.shadow}; display: flex; flex-direction: column; gap: 12px; font-family: ${F}">
<div style="display: flex; justify-content: space-between; align-items: center; gap: 10px"><h2 id="wo-t" tabindex="-1" style="margin: 0; font: 650 17px ${F}; outline: 2px solid ${C.focus}; outline-offset: 3px; border-radius: 3px">What Wit has cost acme-api</h2><button type="button" aria-label="Close" style="width: ${sheet ? 44 : 32}px; height: ${sheet ? 44 : 32}px; flex: none; display: grid; place-items: center; background: none; border: 1px solid ${C.line}; border-radius: 8px; color: ${C.ink}">${icon("x", 13)}</button></div>
<div id="wo-lead" style="display: flex; flex-direction: column; gap: 3px"><p style="margin: 0; font: 750 ${sheet ? "19px/1.3" : "22px/1.25"} ${F}; font-variant-numeric: tabular-nums">${L.big}</p><p style="margin: 0; font: 13px/1.45 ${F}; color: ${C.ink2}">${L.sub}</p></div>
${byPart}
${disc("Why “+”?", `Before ${w.taggedFrom}, Wit didn't record which project its judges, benchmarks, scans and injected context were for. That ${w.untaggedSince} (${w.untaggedMonth} of it in the last 30 days, none in the last hour or day) is shown apart and never added to acme-api's figures, so 30 days and since start may be higher: at most ${w.month[2]} and ${w.since[2]} if all of it was acme-api's.`)}
${p(`Reads: a Wit result alone in its turn is counted from Claude Code's usage (its cache write, then its cache reads until the context is compacted); results that share a turn are split by their characters, ≈. Since start that is $14.62 counted and ≈$5.07 split. ${dag} Tagged by project from 18 Dec 2026. Injected context is counted at about 4 characters a token, at Sonnet's input price (the model you used most in 30 days). Updated 12 s ago. Escape or Close returns you to the chip.`, C.muted, 12.5)}
${link("What is this?", "#glossary?metric=budget.witTokens")}
</div>`;
}
function costChip() {
  theme("light");
  const fig = (cap, inner, w = 520) => `<figure style="margin: 0; display: flex; flex-direction: column; gap: 8px; width: ${w}px; max-width: 100%"><figcaption style="font: 600 12px ${MONO}; letter-spacing: .08em; text-transform: uppercase; color: ${C.muted}">${cap}</figcaption>${inner}</figure>`;
  const leadBox = (big, sub, extra = "") => `<div style="border: 1px solid ${C.line}; border-radius: 12px; background: ${C.surface}; padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; ${extra}"><p style="margin: 0; font: 750 18px/1.3 ${FONT}; font-variant-numeric: tabular-nums">${big}</p><p style="margin: 0; font: 13px/1.5 ${FONT}; color: ${C.ink2}">${sub}</p></div>`;
  const narrow = fig("At 640 px and narrower, or pointer: coarse", `<div style="width: 390px; box-sizing: border-box; border: 1px solid ${C.line}; border-radius: 12px; background: ${C.bg}; padding: 10px 12px; display: flex; gap: 8px; align-items: center"><span style="display: flex; align-items: center; gap: 6px; font: 750 15px ${FONT}"><span style="width: 8px; height: 8px; border-radius: 50%; background: ${C.ok}"></span>Wit</span><span style="flex: 1"></span>${phoneChip({ id: "wo-chip-n" })}<button type="button" aria-label="Search or ask" style="width: 44px; height: 44px; display: grid; place-items: center; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 8px; color: ${C.ink}">${icon("search", 15)}</button></div>
<p style="margin: 0; font: 12.5px/1.5 ${FONT}; color: ${C.muted}; max-width: 390px">Two lines, 44 px tall, 12.5 px text, “Wit cost” visible, and the start date named (“since 9 Sep”). Its name starts “Wit cost:” and says every window, + as “or more”. It opens the popover as a modal sheet (the 360 px board).</p>`, 400);
  // How reads are counted (plan §5, decided): from Claude Code's usage where a result is alone in its turn; split by characters where results share one.
  const cases = [["A result alone in its turn", "counted: the turn's input growth is that result (its cache write), then its cache reads in every later turn until the context is compacted."], ["Results that share a turn", "the turn's growth is split between them by their characters, ≈."], ["After a compaction", "a result's cache reads stop; a summary that carries it on is Claude Code's, not Wit's."]];
  const exact = fig("How reads are counted", `${leadBox(`${WO.since[1]} since 9 Sep: ${WO.counted} counted + ${WO.estimated} estimated`, `${cases.map(([k, v]) => `<b style="color: ${C.ink}">${k}:</b> ${v}`).join("<br>")}`)}`);
  // Upgrading after Claude Code's 30-day transcript cleanup: since start can only count from the oldest transcript kept.
  const oldest = fig("Upgrading: transcripts kept only from 24 Nov", `<div style="display: flex; gap: 8px; align-items: center"><span style="font: 13px ${FONT}; color: ${C.muted}">Chip:</span><span style="display: inline-flex; gap: 7px; align-items: baseline; padding: 6px 11px; border: 1px solid ${C.line}; border-radius: 8px; background: ${C.surface}; font: 500 13px ${FONT}"><span style="color: ${C.muted}">Wit cost</span> … <span style="font: 600 11px ${MONO}; color: ${C.muted}">since 24 Nov</span> ≈$8.63+</span></div>
${leadBox("Since 24 Nov (the oldest transcript kept): ≈$8.63", "acme-api began earlier, but Claude Code had already deleted its older transcripts, so Wit can't count them. From today Wit keeps its own daily totals, so nothing more is lost when transcripts are cleaned up.")}`);
  const changed = (F) => `<ul style="margin: 0; padding-left: 18px; font: 14px/1.6 ${F}; color: ${C.ink2}"><li>The chip shows dollars only: <b>Wit cost 1h ${WO.hour[1]} · 1d ${WO.day[1]} · 30d ${WO.month[1]}+ · since start (9 Sep) ${WO.since[1]}+</b>. Tokens are in the popover's table.</li><li>The popover leads with the answer, the one place it is stated: <b>since 9 Sep (acme-api's first session), ${WO.since[1]}</b>, ${WO.counted} of it counted from Claude Code's usage.</li><li>One table: each part by window, then where each window counts from and the untagged spend kept apart. Why “+” is one line, opened on request.</li><li>On open, focus moves to the popover's heading; Escape and Close return it to the chip. On a phone it is a modal sheet.</li></ul>`;
  const body = classic("Overview", `${vhead("Overview")}
${headline(HEADLINE())}
${keyNums(OVERVIEW_NUMS().map((r) => r.slice(0, 5)))}
<div style="display: flex; gap: 40px; flex-wrap: wrap; align-items: flex-start; margin-top: SPACERpx">${narrow}
<div style="flex: 1; min-width: 320px; display: flex; flex-direction: column; gap: 6px">${eyebrow("What changed in the chip")}${changed(FONT)}</div></div>
<div style="display: flex; gap: 40px; flex-wrap: wrap; align-items: flex-start">${exact}${oldest}</div>`, { open: true, pop: costPopover() });
  board("Cost-chip.dc.html", "Top bar · what Wit has cost, since the project began · Classic light", 0, "states", body.replace("SPACER", COST_GAP.classic));
  theme("hybrid");
  const hbody = hybrid("Overview", `${vhead("Overview")}
<p style="margin: 0; font: 400 28px/1.36 ${SERIF}; max-width: 34ch">2 need you now; the biggest win is “${BRIEF[2].title}” (about $${BRIEF[2].ev} a month, expected, if you wait on each run).</p>
<div style="height: ${COST_GAP.hybrid}px"></div>
<section aria-labelledby="hc-h" style="display: flex; flex-direction: column; gap: 10px; max-width: 62ch">${hh("What changed in the margin's cost lines", "hc-h")}${changed(SERIF)}</section>`, { open: true, pop: costPopover() });
  board("Cost-chip-hybrid.dc.html", "Top bar · what Wit has cost, since the project began · Hybrid", 0, "states", hbody);
  // The phone: the chip opens a modal sheet. The page behind it is inert; focus is trapped between the heading and Close.
  theme("light");
  const pbody = `<div style="position: relative; background: ${C.bg}; padding-bottom: 8px"><header inert style="border-bottom: 1px solid ${C.line}">
<div style="padding: 8px 10px; display: flex; gap: 8px; align-items: center"><span style="display: flex; align-items: center; gap: 6px; font: 750 16px ${FONT}"><span role="img" aria-label="Live connection" style="width: 8px; height: 8px; border-radius: 50%; background: ${C.ok}"></span>Wit</span><span style="flex: 1"></span>${phoneChip({ open: true })}<button type="button" aria-label="Search or ask" style="width: 44px; height: 44px; flex: none; display: grid; place-items: center; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 8px; color: ${C.ink}">${icon("search", 15)}</button></div>
${phoneTabs("Overview")}</header>
<div aria-hidden="true" style="position: absolute; inset: 0; background: rgba(24,33,43,.35)"></div>
<div style="position: relative; z-index: 5; margin: 14px 8px 0">${costPopover({ sheet: true })}</div></div>`;
  board("Cost-chip-phone.dc.html", "Top bar · the cost popover as a modal sheet on a phone (360 px) · Classic light", 360, "states", pbody);
}
/** The space under the popover on the Cost-chip boards (the popover is drawn open over the page). */
const COST_GAP = { classic: 400, hybrid: 640 };
