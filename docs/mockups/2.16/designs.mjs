// Overview in the other four designs (Samsara, Matrix, Bleach, Stormlight), on the busy seed. Each renders the same wit_briefing:
// the headline, the critical items, the top 5 with Details, Also flagged, All of it and the tab index; none re-ranks. Where each part
// sits in each design is plan §4's per-design table.
import { C, S, FONT, MONO, SR, theme, icon, btn, pill, tag, statusDot, BAND_WORD, link, code, chip, designBar, board, TABS, QUESTIONS } from "./lib.mjs";
import { BRIEF, KEEP, D, rankOf, flaggedOf, flagText, keepText, practiceSaveText, SEEN, worthLine, effortText } from "./data.mjs";
import { TOP, HEADLINE, numLink, drill, VALUE_SUB } from "./overview.mjs";

const top = BRIEF.slice(0, TOP), flagged = flaggedOf(BRIEF, top);
const MISSED_HREF = "#practices?pic=tools&item=practice-requirements&focus=missed";
/** An item's evidence page as view:pic (the key every design's tables now use). */
export const pageOf = (b) => { const h = (b.evidence ? b.evidence[1] : b.href).slice(1); const [view, q = ""] = h.split("?"); const pic = /pic=([a-z]+)/.exec(q)?.[1]; return pic ? `${view}:${pic}` : view; };
const valueOf = (b) => (b.tier === 1 ? `${b.impact[0]} · ${b.impact[1]}${b.inferred ? " (inferred)" : ""}` : b.ev ? `≈$${b.ev}/month expected${b.wait ? `, ${b.wait}` : ""}` : `${b.unpriced[0]}: ${b.unpriced[1]}`);
/** The rest of the value block, as briefCard draws it: worth if it works and how sure (or the odds), then effort and undo; for a
 * critical item, since when. */
const valueMore = (b) => (b.tier === 1 ? b.impact[2] : b.ev ? `${worthLine(b)} · <span style="${SR}">Effort and undo: </span>${effortText(b)}` : "");
const PAGE_NAME = { overview: "Overview › Right now", "code:map": "Code › Map", "code:delivery": "Code › Delivery", cost: "Cost", "practices:cards": "Practices › By practice", "practices:tools": "Practices › Tools", coach: "Coach", "improvements:next": "Improvements › Next", "improvements:trials": "Improvements › Trials", "improvements:catalogue": "Improvements › Catalogue" };
const sinceText = () => `Since you looked ${SEEN.at}: new ${SEEN.added.map((id) => `${numLink(id, `#card-${id}`)} ${BRIEF.find((b) => b.id === id).short}`).join(" · ")} · resolved: ${SEEN.resolved.join(", ")}`;
const detailsBtn = (it, open = false) => `<button type="button" aria-expanded="${open}" aria-controls="why-${it.id}" aria-describedby="bt-${it.id}" style="display: inline-flex; gap: 6px; align-items: center; min-height: 32px; padding: 0 12px; background: transparent; border: 1px solid ${C.muted}; border-radius: ${S.design === "Bleach" ? 0 : S.design === "Matrix" ? 2 : 8}px; color: ${C.ink}; font: 600 13.5px ${C.font}">${icon(open ? "chevU" : "chevD", 13)}Details</button>`;
const openLink = (it) => link(`${it.open}${icon("arrowR", 13)}`, it.href, "", ` aria-describedby="bt-${it.id}"`);
const allOfItBtn = (label) => `<button type="button" aria-expanded="false" aria-controls="all-of-it" style="align-self: flex-start; display: inline-flex; gap: 6px; align-items: center; min-height: 36px; padding: 0 14px; background: transparent; border: 1.5px solid ${C.ink}; border-radius: ${S.design === "Bleach" ? 0 : 8}px; color: ${C.ink}; font: 650 14px ${C.font}">${icon("chevD", 13)}${label}</button><div id="all-of-it" hidden></div>`;
const keepLine = () => `<p style="margin: 0; padding: 10px 14px; border: 1px dashed ${C.muted}; border-radius: ${S.design === "Bleach" ? 0 : 10}px; font: 13.5px/1.5 ${C.font}; color: ${C.ink2}"><b style="color: ${C.ink}">${keepText}</b>: ${KEEP.why} ${link("Next", KEEP.href, "font-size: 13.5px; display: inline")} · ${practiceSaveText} (${link("Practices › TDD", "#practices?pic=cards&item=tdd", "font-size: 13.5px; display: inline")}). Neither is a change, so neither is counted in the value a month.</p>`;
const flaggedList = (label) => `<section id="also-flagged" aria-labelledby="d-af" style="display: flex; flex-direction: column; gap: 6px"><h2 id="d-af" style="margin: 0; font: 650 16px ${C.display}">${label}</h2><ul role="list" style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px">${flagged.map((b) => `<li id="flag-${b.id}" style="display: flex; gap: 10px; align-items: baseline; font: 13.5px/1.5 ${C.font}; color: ${C.ink2}"><span style="position: relative; top: 2px">${statusDot(b.band, 12)}</span><span><h3 id="fl-${b.id}" style="display: inline; margin: 0; font: 650 14px ${C.font}; color: ${C.ink}"><span style="${SR}">${rankOf(b.id)}. </span>${b.title}</h3>: ${flagText(b)} · #${rankOf(b.id)} · ${link("Open", b.href, "font-size: 13.5px; display: inline", ` aria-describedby="fl-${b.id}"`)}</span></li>`).join("")}</ul></section>`;
/** The design's header: brand, Theme, the cost chip and Search, then the seven tabs drawn as the design draws them. */
function dHeader(tabFn, brand = "Wit") {
  return `<header style="background: ${C.bg}; border-bottom: 1px solid ${C.line}"><div style="max-width: 1280px; margin: 0 auto; padding: 10px 20px 0; display: flex; gap: 12px; align-items: center; flex-wrap: wrap"><span style="display: flex; gap: 8px; align-items: center; font: 750 19px ${C.display}"><span role="img" aria-label="Live connection" style="width: 8px; height: 8px; border-radius: 50%; background: ${C.ok}"></span>${brand}</span><span style="flex: 1"></span>${btn(`${icon(C.mode === "dark" ? "moon" : "sun", 13)}Theme: ${C.mode === "dark" ? "Dark" : "Light"}`)}${chip()}${btn(`${icon("search", 13)}Search or ask… <kbd style="font: 11px ${MONO}; color: ${C.muted}">⌘K</kbd>`, `color: ${C.muted}`, "", ' aria-haspopup="dialog" aria-keyshortcuts="Meta+K Control+K"')}</div>
<nav aria-label="Views" style="max-width: 1280px; margin: 0 auto; padding: 6px 20px 0"><div role="tablist" aria-label="Dashboard views" style="display: flex; gap: 4px; flex-wrap: wrap">${TABS.map((t, i) => tabFn(t, i, t === "Overview")).join("")}</div></nav></header>`;
}
const page = (design, header, inner) => `${designBar(design)}${header}<main id="main" style="max-width: 1280px; margin: 0 auto; padding: 24px 20px 64px; display: flex; flex-direction: column; gap: 22px">${inner}</main>`;
/** The tab index's lines, keyed by evidence page (view:pic), each with the briefing items whose evidence is there. */
const LINES = [
  ["code:map", "bad", "billing/webhooks.ts is the riskiest file to change (CRAP 48).", ["hotspot"]],
  ["code:delivery", "bad", "CI on main fails at c4e91a2; e2e is CI's slowest stage, and rising; change failure rate 11%.", ["cimain", "e2e", "cfr"]],
  ["cost", "warn", "≈$412.80 in 30 days, up ≈$63; model fit finds ≈$55 avoidable in 14 days.", ["costup"]],
  ["practices:cards", "warn", "6 practices on; 100% coverage's tools cost more than it saves.", [], [["the testing pyramid, off since 2 Dec: turning a practice on has no value estimate yet", "#practices?pic=cards&item=pyramid"], ["practice-requirements missed 3 tasks; a missed run has no value estimate yet", MISSED_HREF]]],
  ["practices:tools", "warn", "coverage-gate.sh holds each commit up to 41 s; Explore runs on Opus; changelog-writer is unused.", ["covgate", "explore", "drop"]],
  ["coach", "warn", "Prompt score 68; your weakest skill is success checks (52).", ["coach"]],
];
const NEXT_LINES = [["improvements:next", "warn", "6 changes; the 3 priced are worth ≈$465/month expected.", ["lsp"]], ["improvements:trials", "none", "1 trial, ast-grep MCP, day 4 of 14.", []]];
const anchor = (id) => (top.some((b) => b.id === id) ? `#card-${id}` : flagged.some((b) => b.id === id) ? `#flag-${id}` : BRIEF.find((b) => b.id === id).href);
const refs = (ids) => ids.map((id) => numLink(id, anchor(id))).join(" · ");
const reasons = (rs = []) => rs.map(([r, h]) => `<span style="display: block">not ranked: ${link(r, h, "font-size: inherit; display: inline")}</span>`).join("");

// ================= Samsara: the wheel. The hub holds the answer; six realms keyed by view:pic; the next turn is a second wheel. =================
function samsara() {
  theme("samsara");
  const cx = 300, cy = 300, R0 = 118, R1 = 238, RR0 = 250, RR1 = 272;
  const pol = (r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const arc = (r0, r1, a0, a1) => { const [x0, y0] = pol(r1, a0), [x1, y1] = pol(r1, a1), [x2, y2] = pol(r0, a1), [x3, y3] = pol(r0, a0); return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r1} ${r1} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}A${r0} ${r0} 0 0 0 ${x3.toFixed(1)} ${y3.toFixed(1)}Z`; };
  // Code › Delivery holds the top critical item with a realm, so it is turned to the top.
  const order = [1, 2, 4, 5, 3, 0].map((i) => LINES[i]);
  const n = order.length, gap = 0.025;
  let s = `<svg viewBox="0 0 600 600" width="560" height="560" aria-hidden="true" focusable="false" style="flex: none">`;
  for (let k = 0; k < 12; k++) { const a0 = (k / 12) * Math.PI * 2 - Math.PI / 2 + 0.01, a1 = ((k + 1) / 12) * Math.PI * 2 - Math.PI / 2 - 0.01; s += `<path d="${arc(RR0, RR1, a0, a1)}" fill="${k % 3 === 0 ? C.s1 : C.realm}" stroke="${C.rim}" stroke-width="1"/>`; }
  order.forEach(([key, band, , ids], i) => {
    const a0 = (i / n) * Math.PI * 2 - Math.PI / 2 - Math.PI / n + gap, a1 = ((i + 1) / n) * Math.PI * 2 - Math.PI / 2 - Math.PI / n - gap, am = (a0 + a1) / 2;
    s += `<path d="${arc(R0, R1, a0, a1)}" fill="${i === 0 ? C.realmOn : C.realm}" stroke="${band === "bad" ? C.miss : C.spoke}" stroke-width="${band === "bad" ? 2.5 : 1.2}"/>`;
    const [lx, ly] = pol(206, am);
    s += `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-family="${C.display}" font-size="14" font-weight="700" fill="${C.ink}">${PAGE_NAME[key].split(" › ")[0]}</text>`;
    if (PAGE_NAME[key].includes("›")) s += `<text x="${lx.toFixed(1)}" y="${(ly + 16).toFixed(1)}" text-anchor="middle" font-family="${C.display}" font-size="13" font-style="italic" fill="${C.ink2}">${PAGE_NAME[key].split(" › ")[1]}</text>`;
    ids.forEach((id, j) => { const b = BRIEF.find((x) => x.id === id), [bx, by] = pol(152, am + (j - (ids.length - 1) / 2) * 0.2); s += `<circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="12" fill="${b.tier === 1 ? C.miss : C.surface}" stroke="${b.tier === 1 ? C.miss : C.rim}" stroke-width="1.5"/><text x="${bx.toFixed(1)}" y="${(by + 4.5).toFixed(1)}" text-anchor="middle" font-family="${FONT}" font-size="12.5" font-weight="700" fill="${b.tier === 1 ? C.surface : C.ink}" data-on="${b.tier === 1 ? C.miss : C.surface}">${rankOf(id)}</text>`; });
  });
  s += `<circle cx="${cx}" cy="${cy}" r="104" fill="${C.surface}" stroke="${C.accent}" stroke-width="2"/><circle cx="${cx}" cy="${cy - 52}" r="13" fill="${C.miss}"/><text x="${cx}" y="${cy - 47.5}" text-anchor="middle" font-family="${FONT}" font-size="12.5" font-weight="700" fill="${C.surface}" data-on="${C.miss}">1</text>`;
  s += `<text x="${cx}" y="${cy - 8}" text-anchor="middle" font-family="${C.display}" font-size="30" font-weight="700" fill="${C.miss}">2 critical</text><text x="${cx}" y="${cy + 22}" text-anchor="middle" font-family="${C.display}" font-size="20" fill="${C.ink}">${D.valueMonth} a month</text><text x="${cx}" y="${cy + 44}" text-anchor="middle" font-family="${C.display}" font-size="14" font-style="italic" fill="${C.ink2}">expected, 3 priced</text></svg>`;
  // The next turn: a second wheel of two halves, Improvements › Next and › Trials.
  const next = `<svg viewBox="0 0 200 200" width="180" height="180" aria-hidden="true" focusable="false"><path d="M100 14A86 86 0 0 1 100 186Z" fill="${C.realmOn}" stroke="${C.spoke}"/><path d="M100 186A86 86 0 0 1 100 14Z" fill="${C.realm}" stroke="${C.spoke}"/><circle cx="100" cy="100" r="34" fill="${C.surface}" stroke="${C.accent}"/><text x="100" y="105" text-anchor="middle" font-family="${C.display}" font-size="13" font-style="italic" fill="${C.ink2}">next turn</text><text x="148" y="70" text-anchor="middle" font-family="${C.display}" font-size="14" font-weight="700" fill="${C.ink}">Next</text><circle cx="148" cy="130" r="12" fill="${C.surface}" stroke="${C.rim}" stroke-width="1.5"/><text x="148" y="134.5" text-anchor="middle" font-family="${FONT}" font-size="12.5" font-weight="700" fill="${C.ink}">${rankOf("lsp")}</text><text x="40" y="105" text-anchor="middle" font-family="${C.display}" font-size="13" font-weight="700" fill="${C.ink}">Trials</text></svg>`;
  const item = (it, i, open = false) => `<li id="card-${it.id}" style="list-style: none; display: grid; grid-template-columns: 36px minmax(0, 1fr); gap: 4px 12px; padding: 12px 0; border-top: 1px solid ${C.line}">
<span aria-hidden="true" style="grid-row: span 5; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; font: 700 14px ${FONT}; background: ${it.tier === 1 ? C.miss : C.surface}; color: ${it.tier === 1 ? C.surface : C.ink}; border: 1.5px solid ${it.tier === 1 ? C.miss : C.rim}">${i + 1}</span>
<h3 id="bt-${it.id}" style="margin: 0; font: 650 18px/1.35 ${C.display}"><span style="${SR}">${i + 1}. ${it.tier === 1 ? "Critical: " : ""}</span>${it.tier === 1 ? `<span aria-hidden="true" style="font: 700 13px ${FONT}; letter-spacing: .06em; text-transform: uppercase; color: ${C.miss}; margin-right: 8px">Critical</span>` : ""}${it.title}</h3>
<p style="margin: 0; font: 15px/1.5 ${C.font}; color: ${C.ink2}"><b style="color: ${it.tier === 1 ? C.miss : C.ink}">${valueOf(it)}</b> · realm ${PAGE_NAME[pageOf(it)]}</p>
<p style="margin: 0; font: 13.5px/1.45 ${C.font}; color: ${C.ink2}">${valueMore(it)}</p>
<div style="display: flex; gap: 14px; align-items: center; flex-wrap: wrap">${openLink(it)}${detailsBtn(it, open)}</div>${open ? `<div style="grid-column: 2">${drill(it, i, BRIEF)}</div>` :`<div id="why-${it.id}" hidden></div>`}</li>`;
  const realmList = (rows, of, label) => rows.map(([key, band, line, ids, rs], i) => `<li style="display: grid; grid-template-columns: 16px 200px minmax(0, 1fr) auto; gap: 10px; align-items: baseline; padding: 9px 0; border-top: 1px solid ${C.line}; font: 14.5px/1.45 ${C.font}"><span style="position: relative; top: 2px">${statusDot(band, 13)}</span><span><span style="display: block; font: 12px ${MONO}; color: ${C.muted}">${label} ${i + 1} of ${of}</span><a href="#${key.replace(":", "?pic=")}" style="font: 650 15px ${C.display}; color: ${C.ink}">${PAGE_NAME[key]}</a></span><span style="color: ${C.ink2}">${line}</span><span style="text-align: right; font: 13px ${C.font}; color: ${C.muted}; max-width: 300px">${ids.length ? `In the briefing: ${refs(ids)}` : ""}${reasons(rs)}</span></li>`).join("");
  const inner = `<div style="display: grid; grid-template-columns: 560px minmax(0, 1fr); gap: 36px; align-items: start">
<div style="position: sticky; top: 16px; align-self: start; display: flex; flex-direction: column; gap: 10px; align-items: center">${s}<div style="display: flex; gap: 12px; align-items: center">${next}<p style="margin: 0; max-width: 260px; font: italic 14px/1.5 ${C.display}; color: ${C.ink2}">The picture is decorative: every realm and number is also in the text and the links beside it. Drag the wheel or use the realm links to turn it.</p></div></div>
<div style="display: flex; flex-direction: column; gap: 14px; min-width: 0">
<p style="margin: 0; font: 600 13px ${MONO}; letter-spacing: .08em; text-transform: uppercase; color: ${C.accent}">The hub · Overview</p>
<h1 style="margin: 0; font: 600 46px/1.05 ${C.display}">Overview</h1><p style="margin: 0; font: italic 19px/1.4 ${C.display}; color: ${C.ink2}">${QUESTIONS.Overview}</p>
<p aria-live="polite" style="margin: 0; font: 600 23px/1.4 ${C.display}">${HEADLINE()}</p>
<p style="margin: 0; font: 14px/1.5 ${C.font}; color: ${C.ink2}">${sinceText()}</p>
<p style="margin: 0; font: 14px ${C.font}; color: ${C.muted}">Value a month: ${D.valueMonth}, ${VALUE_SUB}</p>
<section aria-labelledby="sam-t" style="display: flex; flex-direction: column"><h2 id="sam-t" style="margin: 0 0 4px; font: 700 20px ${C.display}">The turns, most pressing first</h2><ol role="list" style="margin: 0; padding: 0">${top.map((it, i) => item(it, i, i === 2)).join("")}</ol></section>
${flaggedList("Also flagged, not priced")}
${allOfItBtn(`All of it: ${BRIEF.length} items, by realm`)}
${keepLine()}</div></div>
<section aria-labelledby="sam-r" style="display: flex; flex-direction: column"><h2 id="sam-r" style="margin: 0 0 4px; font: 700 20px ${C.display}">The six realms, a line each</h2><ul style="list-style: none; margin: 0; padding: 0">${realmList(order, 6, "Realm")}</ul>
<h2 style="margin: 18px 0 4px; font: 700 20px ${C.display}">The next turn</h2><ul style="list-style: none; margin: 0; padding: 0">${realmList(NEXT_LINES, 2, "Half")}</ul></section>`;
  const tabFn = (t, i, on) => `<a href="#${t.toLowerCase()}" role="tab" aria-selected="${on}" style="padding: 10px 14px; font: ${on ? 700 : 500} 15px ${C.display}; color: ${on ? C.accent : C.ink2}; text-decoration: none; border-bottom: 2.5px solid ${on ? C.accent : "transparent"}">${t}</a>`;
  board("Overview-samsara.dc.html", "Overview · the briefing in Samsara: the hub, six realms by view:pic, and the next turn", 0, "designs", page("Samsara", dHeader(tabFn), inner));
}

// ================= Matrix: the Mainframe, seven terminals; L1 reads each from the briefing; L2 traces briefing #1 =================
const countWord = (n) => ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"][n];
function matrix() {
  theme("matrix");
  const term = [
    ["Overview", 4, "bad", { ids: ["waiting", "cimain"], text: "2 critical, first" }],
    ["Code", 4, "bad", { ids: ["cimain", "e2e", "hotspot", "cfr"], text: "CI failing, e2e slowest, riskiest file, failure rate" }],
    ["Cost", 2, "warn", { ids: ["costup"], text: "spend rising" }],
    ["Practices", 2, "warn", { ids: ["covgate", "explore", "drop"], text: "slow gate, Explore on Opus, unused skill", notRanked: [{ text: "the pyramid", href: "#practices?pic=cards&item=pyramid" }, { text: "3 missed tasks", href: MISSED_HREF }] }],
    ["Coach", 2, "warn", { ids: ["coach"], text: "success checks" }],
    ["Improvements", 2, "warn", { ids: ["lsp"], text: `${D.changes} changes, ${D.valueMonth}/mo` }],
    ["Glossary", 0, "none", { ids: [], text: "156 figures" }],
  ];
  /** An L1 line from its parts: the #n links from item ids, the text, then each not-ranked reason as its own link. */
  const l1 = ({ ids, text, notRanked = [] }) => `${ids.map((id) => numLink(id, anchor(id))).join(" ")}${ids.length ? " " : ""}${text}${notRanked.length ? `; not ranked: ${notRanked.map((r) => link(r.text, r.href, "font-size: inherit; display: inline")).join(", ")}` : ""}`;
  const W = 640, H = 420, cx = 320, cy = 210;
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" aria-hidden="true" focusable="false" style="display: block; background: ${C.hud}">`;
  for (let y = 8; y < H; y += 6) s += `<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="${C.line}" stroke-width=".5" opacity=".35"/>`;
  s += `<rect x="${cx - 54}" y="${cy - 26}" width="108" height="52" rx="3" fill="${C.card}" stroke="${C.accent}" stroke-width="1.5"/><text x="${cx}" y="${cy - 4}" text-anchor="middle" font-family="${MONO}" font-size="13" font-weight="700" fill="${C.ink}">wit_briefing</text><text x="${cx}" y="${cy + 14}" text-anchor="middle" font-family="${MONO}" font-size="11.5" fill="${C.ink2}">11 items</text>`;
  term.forEach(([t, bars, band], i) => {
    const a = (i / term.length) * Math.PI * 2 - Math.PI / 2, x = cx + 250 * Math.cos(a), y = cy + 160 * Math.sin(a);
    s += `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${C.dim}" stroke-width="1.5" stroke-dasharray="3 4"/>`;
    s += `<rect x="${(x - 62).toFixed(1)}" y="${(y - 22).toFixed(1)}" width="124" height="44" rx="3" fill="${C.card}" stroke="${band === "bad" ? C.miss : band === "warn" ? C.part : C.line}" stroke-width="1.5"/><text x="${(x - 54).toFixed(1)}" y="${(y - 3).toFixed(1)}" font-family="${MONO}" font-size="12.5" font-weight="700" fill="${C.ink}">${t}</text>`;
    for (let k = 0; k < 4; k++) s += `<rect x="${(x - 54 + k * 9).toFixed(1)}" y="${(y + 14 - (k + 1) * 3).toFixed(1)}" width="6" height="${(k + 1) * 3}" fill="${k < bars ? (band === "bad" ? C.miss : C.part) : C.line}"/>`;
  });
  s += `</svg>`;
  const row = (it, i, open = false) => `<li id="card-${it.id}" style="list-style: none; display: grid; grid-template-columns: 46px 110px minmax(0, 1fr) 300px; gap: 4px 14px; align-items: baseline; padding: 11px 14px; border-top: 1px solid ${C.line}; ${it.tier === 1 ? `box-shadow: inset 3px 0 0 ${C.miss};` : ""}">
<span aria-hidden="true" style="font: 700 14px ${MONO}; color: ${it.tier === 1 ? C.miss : C.muted}">[${String(i + 1).padStart(2, "0")}]</span><span aria-hidden="true" style="font: 700 12px ${MONO}; letter-spacing: .06em; color: ${it.tier === 1 ? C.miss : C.ink2}">${it.tier === 1 ? "CRITICAL" : it.kind.toUpperCase()}</span>
<h3 id="bt-${it.id}" style="margin: 0; font: 650 14.5px/1.4 ${MONO}"><span style="${SR}">${i + 1}. ${it.tier === 1 ? "Critical: " : ""}</span>${it.title}</h3><span style="font: 13px/1.45 ${MONO}; color: ${it.tier === 1 ? C.miss : C.ink}; text-align: right">${valueOf(it)}</span>
<span></span><span></span><span style="grid-column: 3 / -1; font: 12.5px/1.45 ${MONO}; color: ${C.ink2}">${valueMore(it)}</span>
<span></span><span></span><div style="grid-column: 3 / -1; display: flex; gap: 14px; align-items: center; flex-wrap: wrap; font-size: 13px">${openLink(it)}${detailsBtn(it, open)}<span style="font: 12.5px ${MONO}; color: ${C.muted}">evidence: ${PAGE_NAME[pageOf(it)]}</span></div>${open ? `<div style="grid-column: 3 / -1">${drill(it, i, BRIEF)}</div>` :`<div id="why-${it.id}" hidden></div>`}</li>`;
  const inner = `<nav aria-label="Breadcrumb" style="font: 13px ${MONO}; color: ${C.muted}"><ol style="list-style: none; margin: 0; padding: 0; display: flex; gap: 8px"><li>Mainframe</li><li aria-hidden="true">›</li><li><span aria-current="location" style="padding: 3px 10px; background: ${C.hud}; color: ${C.hudInk}; border: 1px solid ${C.line}">Overview</span></li></ol></nav>
<div style="display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 20px; align-items: start">
<div style="border: 1px solid ${C.line}; border-radius: 4px; overflow: hidden"><div style="padding: 10px 12px; background: ${C.card}; border-bottom: 1px solid ${C.line}; border-top: 2px solid ${C.accent}; display: flex; flex-direction: column; gap: 4px"><p style="margin: 0; font: 600 11.5px ${MONO}; letter-spacing: .08em; text-transform: uppercase; color: ${C.muted}">Mainframe · acme-api</p><p style="margin: 0; font: 700 15px ${MONO}; color: ${C.ink}">${countWord(TABS.length)} views, ${countWord(TABS.length).toLowerCase()} terminals</p><p style="margin: 0; font: 12px/1.4 ${MONO}; color: ${C.ink2}">The more signal bars, the more a view needs a look.</p></div>${s}</div>
<div style="display: flex; flex-direction: column; gap: 12px; min-width: 0">
<h1 style="margin: 0; font: 700 34px/1.1 ${MONO}">Overview</h1><p style="margin: 0; font: 15px/1.45 ${MONO}; color: ${C.ink2}">${QUESTIONS.Overview}</p>
<p aria-live="polite" style="margin: 0; font: 650 17px/1.5 ${MONO}; color: ${C.ink}">${HEADLINE()}</p>
<p style="margin: 0; font: 13px/1.5 ${MONO}; color: ${C.ink2}">${sinceText()}</p>
<section aria-labelledby="mx-l1" style="border: 1px solid ${C.line}; border-radius: 3px; background: ${C.card}"><h2 id="mx-l1" style="margin: 0; padding: 8px 12px; font: 700 12.5px ${MONO}; letter-spacing: .08em; text-transform: uppercase; color: ${C.hudInk}; background: ${C.hud}; border-bottom: 1px solid ${C.line}">L1 · each terminal, read from the briefing</h2><ul style="list-style: none; margin: 0; padding: 4px 12px">${term.map(([t, bars, band, line]) => `<li style="display: grid; grid-template-columns: 16px 110px minmax(0, 1fr); gap: 8px; align-items: center; padding: 5px 0; font: 13px ${MONO}"><span>${statusDot(band, 12)}</span><a href="#${t.toLowerCase()}" style="color: ${C.ink}; font-weight: 700">${t}</a><span style="color: ${C.ink2}">${l1(line)}</span></li>`).join("")}</ul></section>
<section aria-labelledby="mx-l2" style="border: 1px solid ${C.miss}; border-radius: 3px; background: ${C.missBg}; padding: 10px 12px; display: flex; flex-direction: column; gap: 4px"><h2 id="mx-l2" style="margin: 0; font: 700 12.5px ${MONO}; letter-spacing: .08em; text-transform: uppercase; color: ${C.miss}">L2 · Trace: Next</h2><p style="margin: 0; font: 14px/1.5 ${MONO}; color: ${C.ink}">Briefing #1: ${BRIEF[0].title}. ${BRIEF[0].impact[0]}, ${BRIEF[0].impact[1]}. ${link(`${BRIEF[0].open}${icon("arrowR", 12)}`, BRIEF[0].href, "font: 600 14px " + MONO + "; display: inline-flex")}</p></section>
</div></div>
<section aria-labelledby="mx-b" style="border: 1px solid ${C.line}; border-radius: 3px; background: ${C.surface}"><h2 id="mx-b" style="margin: 0; padding: 10px 14px; font: 700 14px ${MONO}; color: ${C.ink}; display: flex; gap: 14px; flex-wrap: wrap"><span>&gt; wit_briefing --top 5</span><span style="font-weight: 400; color: ${C.ink2}">11 items · 2 critical · 3 priced at ${D.valueMonth}/month expected (${VALUE_SUB})</span></h2><ol role="list" style="margin: 0; padding: 0">${top.map((it, i) => row(it, i, i === 2)).join("")}</ol></section>
${flaggedList("&gt; also flagged, not priced")}
${allOfItBtn(`&gt; more: All of it (${BRIEF.length} items)`)}
${keepLine()}`;
  const tabFn = (t, i, on) => `<a href="#${t.toLowerCase()}" role="tab" aria-selected="${on}" style="display: inline-flex; gap: 7px; align-items: baseline; padding: 9px 12px 8px; font: 600 13px ${MONO}; letter-spacing: .04em; color: ${on ? C.hudInk : C.muted}; background: ${on ? C.newBg : "transparent"}; text-decoration: none; border-bottom: 2px solid ${on ? C.accent : "transparent"}"><span aria-hidden="true" style="font-size: 11px">${String(i + 1).padStart(2, "0")}</span>${t}</a>`;
  board("Overview-matrix.dc.html", "Overview · the briefing in Matrix: the Mainframe with seven terminals, L1 from the briefing, L2 tracing #1", 0, "designs", page("Matrix", dHeader(tabFn, "wit://acme-api"), inner));
}

// ================= Bleach: a manga page. Critical items are the big panels, cut by the red slash; the rest read in order. =================
function bleach() {
  theme("bleach");
  const corner = `<svg aria-hidden="true" width="26" height="26" viewBox="0 0 26 26" style="position: absolute; top: -2.5px; right: -2.5px"><path d="M0 0H26V26Z" fill="${C.bg}"/><path d="M0 0 26 26" stroke="${C.ink}" stroke-width="2.5"/></svg>`;
  const panel = (it, i, span, open = false) => `<li id="card-${it.id}" style="list-style: none; grid-column: span ${span}; position: relative; display: flex; flex-direction: column; gap: 8px; padding: 16px 18px 14px; background: ${C.surface}; border: 2.5px solid ${it.tier === 1 ? C.red : C.ink}; box-shadow: 6px 6px 0 ${C.ink}">${corner}${it.tier === 1 ? `<span aria-hidden="true" style="position: absolute; left: 70px; right: 30%; top: -9px; height: 7px; background: ${C.red}; transform: rotate(-2deg)"></span>` : ""}
<div aria-hidden="true" style="display: flex; gap: 10px; align-items: center"><span style="display: grid; place-items: center; width: 40px; height: 40px; background: ${it.tier === 1 ? C.red : C.ink}; color: ${it.tier === 1 ? C.onRed : C.surface}; font: 800 20px ${C.display}; clip-path: polygon(50% 0, 62% 30%, 100% 22%, 74% 52%, 96% 84%, 58% 72%, 50% 100%, 40% 72%, 4% 86%, 26% 52%, 0 20%, 38% 30%)">${i + 1}</span><span style="font: 800 13px ${FONT}; letter-spacing: .1em; text-transform: uppercase; color: ${it.tier === 1 ? C.miss : C.ink2}">${it.tier === 1 ? "Critical" : it.kind}</span></div>
<h3 id="bt-${it.id}" style="margin: 0; font: 700 ${it.tier === 1 ? 22 : 18}px/1.3 ${C.display}"><span style="${SR}">${i + 1}. ${it.tier === 1 ? "Critical: " : ""}</span>${it.title}</h3>
<p style="margin: 0; font: 700 15px/1.4 ${FONT}; color: ${it.tier === 1 ? C.miss : C.ink}">${valueOf(it)}</p>
<p style="margin: 0; font: 13.5px/1.45 ${FONT}; color: ${C.ink2}">${valueMore(it)}</p>
${it.tier === 1 ? `<p style="margin: 0; font: 14px/1.5 ${FONT}; color: ${C.ink2}">${it.why}</p>` : ""}
<div style="margin-top: auto; display: flex; gap: 12px; align-items: center; flex-wrap: wrap; font-size: 13.5px">${openLink(it)}${detailsBtn(it, open)}</div>${open ? drill(it, i, BRIEF) : `<div id="why-${it.id}" hidden></div>`}</li>`;
  const inner = `<div style="display: flex; gap: 18px; align-items: flex-end; justify-content: space-between; flex-wrap: wrap">
<div style="display: flex; flex-direction: column; gap: 4px"><p style="margin: 0; font: 800 13px ${FONT}; letter-spacing: .14em; text-transform: uppercase; color: ${C.muted}">Chapter 1</p><h1 style="margin: 0; font: 800 50px/1 ${C.display}">Overview</h1><p style="margin: 0; font: italic 18px ${C.display}; color: ${C.ink2}">${QUESTIONS.Overview}</p></div>
<div style="max-width: 560px; padding: 12px 16px; background: ${C.surface}; border: 2.5px solid ${C.ink}"><p aria-live="polite" style="margin: 0; font: 700 18px/1.45 ${C.display}">${HEADLINE()}</p></div></div>
<p style="margin: 0; font: 14px/1.5 ${FONT}; color: ${C.ink2}">${sinceText()}</p>
<section aria-labelledby="bl-p" style="position: relative"><h2 id="bl-p" style="${SR}">The briefing, most pressing first</h2>
<ol role="list" style="margin: 0; padding: 0; display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 18px">${panel(top[0], 0, 6)}${panel(top[1], 1, 6)}${panel(top[2], 2, 12, true)}${panel(top[3], 3, 6)}${panel(top[4], 4, 6)}</ol></section>
<p style="margin: 0; font: 13.5px ${FONT}; color: ${C.muted}">Value a month: ${D.valueMonth}, ${VALUE_SUB}. Red marks only the critical panels, always beside the word Critical.</p>
${flaggedList("Also flagged, not priced")}
${allOfItBtn(`Read every panel: All of it (${BRIEF.length})`)}
${keepLine()}
<section aria-labelledby="bl-c" style="display: flex; flex-direction: column; gap: 6px"><h2 id="bl-c" style="margin: 0; font: 800 22px ${C.display}">The chapters, a line for each page</h2><ol style="list-style: none; margin: 0; padding: 0; border-top: 2.5px solid ${C.ink}">${[...LINES, ...NEXT_LINES].map(([key, band, line, ids, rs]) => `<li style="display: grid; grid-template-columns: 40px 16px 220px minmax(0, 1fr) auto; gap: 10px; align-items: baseline; padding: 9px 0; border-bottom: 1px solid ${C.line}; font: 14px/1.45 ${FONT}"><span aria-hidden="true" style="font: 800 18px ${C.display}">${TABS.findIndex((t) => t.toLowerCase() === key.split(":")[0]) + 1}</span><span style="position: relative; top: 2px">${statusDot(band, 13)}</span><a href="#${key.replace(":", "?pic=")}" style="font: 700 15px ${C.display}; color: ${C.ink}">${PAGE_NAME[key]}</a><span style="color: ${C.ink2}">${line}</span><span style="text-align: right; font: 13px ${FONT}; color: ${C.muted}; max-width: 300px">${ids.length ? `In the briefing: ${refs(ids)}` : ""}${reasons(rs)}</span></li>`).join("")}</ol></section>`;
  const tabFn = (t, i, on) => `<a href="#${t.toLowerCase()}" role="tab" aria-selected="${on}" style="display: inline-flex; gap: 8px; align-items: baseline; padding: 8px 14px; font: 700 14px ${C.display}; color: ${on ? C.surface : C.ink}; background: ${on ? C.ink : "transparent"}; text-decoration: none; border: 2px solid ${C.ink}"><span aria-hidden="true" style="font: 800 12px ${FONT}">${i + 1}</span>${t}</a>`;
  board("Overview-bleach.dc.html", "Overview · the briefing in Bleach: critical panels cut by the red slash, the rest in reading order", 0, "designs", page("Bleach", dHeader(tabFn), inner));
}

// ================= Stormlight: a dusk plain. The top 5 are spren, typed by their evidence page (view:pic); tier 1 is painspren. =================
/** SL_KIND_BY_VIEW keyed by view:pic (plan §6). */
export const SL_KIND = { overview: "glory", "code:delivery": "wind", "code:map": "concentration", cost: "flame", "practices:cards": "logic", "practices:tools": "creation", coach: "cryptic", "improvements:next": "anticipation", "improvements:trials": "anticipation", "improvements:catalogue": "anticipation" };
function stormlight() {
  theme("stormlight");
  const kindOf = (b) => (b.tier === 1 ? "pain" : SL_KIND[pageOf(b)]);
  const W = 720, H = 440;
  const spot = [[150, 250], [300, 300], [440, 210], [560, 300], [620, 170]];
  const shape = (k, x, y) => k === "pain" ? `<path d="M${x} ${y - 26}l7 16 15-8-6 16 16 4-15 8 8 15-16-5-4 16-6-15-14 9 4-16-16-3 14-8-9-14 16 4z" fill="${C.missBg}" stroke="${C.s8}" stroke-width="2.2"/>`
    : k === "wind" ? `<path d="M${x - 30} ${y + 6}c14-22 30 14 46-6s14-18 18-10" fill="none" stroke="${C.accent}" stroke-width="3" stroke-linecap="round"/><path d="M${x - 24} ${y + 16}c12-12 24 8 38-4" fill="none" stroke="${C.accent}" stroke-width="2" stroke-linecap="round" opacity=".7"/>`
    : `<g fill="none" stroke="${C.gem}" stroke-width="2"><rect x="${x - 14}" y="${y - 14}" width="12" height="12" transform="rotate(20 ${x - 8} ${y - 8})"/><rect x="${x + 2}" y="${y - 6}" width="10" height="10" transform="rotate(-15 ${x + 7} ${y - 1})"/><rect x="${x - 6}" y="${y + 6}" width="9" height="9"/></g>`;
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" aria-hidden="true" focusable="false" style="display: block"><defs><linearGradient id="sl-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1e2c49"/><stop offset=".62" stop-color="${C.plain}"/><stop offset="1" stop-color="${C.bg}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#sl-sky)"/>`;
  s += `<path d="M0 330 C120 300 220 322 340 306 S560 290 720 312 V440 H0Z" fill="${C.plain}" stroke="${C.line}"/>`;
  for (let i = 0; i < 26; i++) s += `<circle cx="${(i * 97) % W}" cy="${(i * 53) % 150 + 10}" r="${i % 3 ? 1 : 1.6}" fill="${C.ink2}" opacity=".55"/>`;
  top.forEach((b, i) => { const [x, y] = spot[i], k = kindOf(b); s += `<circle cx="${x}" cy="${y}" r="34" fill="${k === "pain" ? C.s8 : C.accent}" opacity=".14"/>${shape(k, x, y)}<text x="${x}" y="${y + 52}" text-anchor="middle" font-family="${FONT}" font-size="13" font-weight="700" fill="${C.ink}">${i + 1} · ${b.short}</text>`; });
  s += `</svg>`;
  const KIND_WORD = { pain: "painspren: critical", wind: "windspren: Code › Delivery", creation: "creationspren: Practices › Tools" };
  const legend = [...new Set(top.map(kindOf))].map((k) => `<span style="display: inline-flex; gap: 6px; align-items: center"><svg aria-hidden="true" width="26" height="26" viewBox="0 0 60 60">${shape(k, 30, 32)}</svg>${KIND_WORD[k]}</span>`).join("");
  const oath = (it, i, open = false) => `<li id="card-${it.id}" style="list-style: none; display: flex; flex-direction: column; gap: 5px; padding: 12px 14px; background: ${C.surface}; border: 1px solid ${it.tier === 1 ? C.s8 : C.line}; border-radius: 10px">
<div aria-hidden="true" style="display: flex; gap: 8px; align-items: center; font: 600 12.5px ${FONT}; color: ${it.tier === 1 ? C.miss : C.ink2}"><b style="font: 750 16px ${FONT}; color: ${it.tier === 1 ? C.miss : C.accent}">${i + 1}</b>${it.tier === 1 ? "Critical · painspren" : `${it.kind} · ${kindOf(it)}spren`}</div>
<h3 id="bt-${it.id}" style="margin: 0; font: 650 16.5px/1.35 ${C.display}"><span style="${SR}">${i + 1}. ${it.tier === 1 ? "Critical: " : ""}</span>${it.title}</h3>
<p style="margin: 0; font: 13.5px/1.45 ${FONT}; color: ${it.tier === 1 ? C.miss : C.ink2}"><b>${valueOf(it)}</b> · evidence ${PAGE_NAME[pageOf(it)]}</p>
<p style="margin: 0; font: 13px/1.45 ${FONT}; color: ${C.ink2}">${valueMore(it)}</p>
<div style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap; font-size: 13.5px">${openLink(it)}${detailsBtn(it, open)}</div>${open ? drill(it, i, BRIEF) :`<div id="why-${it.id}" hidden></div>`}</li>`;
  const inner = `<div style="display: flex; flex-direction: column; gap: 6px"><h1 style="margin: 0; font: 600 44px/1.05 ${C.display}">Overview</h1><p style="margin: 0; font: italic 18px ${C.display}; color: ${C.ink2}">${QUESTIONS.Overview}</p></div>
<p aria-live="polite" style="margin: 0; font: 600 21px/1.4 ${C.display}; max-width: 70ch">${HEADLINE()}</p>
<p style="margin: -8px 0 0; font: 14px/1.5 ${FONT}; color: ${C.ink2}">${sinceText()}</p>
<div style="display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 20px; align-items: start">
<figure style="position: sticky; top: 16px; align-self: start; margin: 0; display: flex; flex-direction: column; gap: 8px"><div style="border: 1px solid ${C.line}; border-radius: 12px; overflow: hidden">${s}</div><figcaption style="display: flex; gap: 8px 18px; flex-wrap: wrap; align-items: center; font: 13px ${FONT}; color: ${C.ink2}">${legend}</figcaption><p style="margin: 0; font: 13px/1.5 ${FONT}; color: ${C.muted}">The five spren are the briefing's top 5, typed by where their evidence is; the critical two are painspren. The scene is decorative: every spren is an oath in the list.</p></figure>
<section aria-labelledby="sl-o" style="display: flex; flex-direction: column; gap: 8px"><h2 id="sl-o" style="margin: 0; font: 650 19px ${C.display}">Oaths, most pressing first <span style="font: 400 13.5px ${FONT}; color: ${C.muted}">value a month ${D.valueMonth}</span></h2><ol role="list" style="margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px">${top.map((it, i) => oath(it, i, i === 2)).join("")}</ol></section></div>
${flaggedList("Also on the plain: flagged, not priced")}
${allOfItBtn(`All of it: ${BRIEF.length} items`)}
${keepLine()}
<section aria-labelledby="sl-s" style="display: flex; flex-direction: column; gap: 6px"><h2 id="sl-s" style="margin: 0; font: 650 19px ${C.display}">The stones, a line for each page</h2><ul style="list-style: none; margin: 0; padding: 0; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 12px">${[...LINES, ...NEXT_LINES].map(([key, band, line, ids, rs], i) => `<li style="display: grid; grid-template-columns: 16px 210px minmax(0, 1fr) auto; gap: 10px; align-items: baseline; padding: 9px 14px; ${i ? `border-top: 1px solid ${C.line};` : ""} font: 14px/1.45 ${FONT}"><span style="position: relative; top: 2px">${statusDot(band, 13)}</span><a href="#${key.replace(":", "?pic=")}" style="font: 650 14.5px ${FONT}; color: ${C.ink}">${PAGE_NAME[key]}</a><span style="color: ${C.ink2}">${line}</span><span style="text-align: right; font: 13px ${FONT}; color: ${C.muted}; max-width: 300px">${ids.length ? `In the briefing: ${refs(ids)}` : ""}${reasons(rs)}</span></li>`).join("")}</ul></section>`;
  const tabFn = (t, i, on) => `<a href="#${t.toLowerCase()}" role="tab" aria-selected="${on}" style="padding: 10px 14px; font: 600 14.5px ${FONT}; color: ${on ? C.ink : C.muted}; text-decoration: none; border-bottom: 2.5px solid ${on ? C.accent : "transparent"}">${t}</a>`;
  board("Overview-stormlight.dc.html", "Overview · the briefing in Stormlight: the top 5 as spren by evidence page, tier 1 as painspren", 0, "designs", page("Stormlight", dHeader(tabFn), inner));
}

export function designBoards() {
  samsara();
  matrix();
  bleach();
  stormlight();
}
