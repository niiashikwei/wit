// Practices (2.16 §1, what Setup was): its four Views (By practice, Tools, Products, Machine), the
// tools that carry each practice and what their waiting costs at your rate, the practices that need a
// look, and the toggle panel that shows what a switch overlaps with before it changes anything.
// Pure: wit_practices' answer (and the router's) in, HTML out.
import { countOf, esc, fmtCount, fmtMoney, fmtNum } from "./format.js";
import { statusDot, statusMark } from "./briefing.js";
import { PICS, picFor } from "./code/pics.js";

/** A dollar figure worked out from a rate: approximate, signed with a real minus. */
export const approxUsd = (v) => (v == null || !Number.isFinite(v) ? "–" : `≈${v < 0 ? "−" : ""}${fmtMoney(Math.abs(v))}`);
/** A length of time in its plainest unit: 41 s, 6.2 s, 12 min, 2.6 h (as the server's plainTime). */
export function prTime(ms) {
  if (ms >= 3_600_000) return `${Math.round(ms / 360_000) / 10} h`;
  if (ms >= 60_000) return `${Math.round(ms / 60_000)} min`;
  const s = ms / 1000;
  return `${s < 10 ? Math.round(s * 10) / 10 : Math.round(s)} s`;
}
/** The range a saving covers, in words ("30 days"). */
const PR_WINDOW = { "1h": "the last hour", today: "today", "7d": "7 days", "30d": "30 days", "90d": "90 days", all: "everything recorded" };
export const prWindow = (p) => PR_WINDOW[p?.range] ?? "30 days";
/** The gain tile's name, over the page's range: "Gain in 7 days, net", "Gain today, net". */
export const gainName = (p) => (p?.range === "today" ? "Gain today, net" : p?.range === "all" ? "Gain over everything recorded, net" : `Gain in ${prWindow(p)}, net`);
const prNames = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** The net gain tile's line: both sides, gained (your time at the rate) and spent waiting on the practices' tools; the router's tokens apart. */
export function gainSub(p, router) {
  const n = p.tools.net;
  const waited = n.spentOn.length ? `spent ${approxUsd(n.spentUsd)} waiting on ${prNames(n.spentOn.slice(0, 2).map((t) => t.name))}` : "no waiting on their tools";
  const tokens = router?.real?.saved > 0 ? `; router's ${fmtMoney(router.real.saved)} of tokens apart` : "";
  return `gained ${approxUsd(n.gainedUsd)} (task time × ${fmtMoney(p.rate.usdPerHour)}/h), ${waited}${tokens}`;
}
/** Why the net is what it is: each on practice's time saved against its tools' waiting, its tokens named apart (never added). */
export function gainDriver(p) {
  if (!p?.tools) return "";
  const rows = p.cards.filter((c) => c.on && p.tools.cost[c.id] && (p.tools.cost[c.id].timeUsd || p.tools.cost[c.id].waitUsd || p.tools.cost[c.id].tokensUsd));
  // Nothing saved and nothing waited: the tile's own empty text says why.
  if (!rows.length) return "";
  const tokens = (k) => (k.tokensUsd ? ` (${fmtMoney(k.tokensUsd)} of tokens, apart)` : "");
  return `<ul class="plain pr-net">${rows.map((c) => { const k = p.tools.cost[c.id]; return `<li>${esc(c.label)}: saved ${esc(approxUsd(k.timeUsd))}, its tools waited ${esc(approxUsd(k.waitUsd))}${esc(tokens(k))}</li>`; }).join("")}</ul>`;
}

/**
 * A sentence as HTML with the first mention of each name a link: the rest escaped, and a name that isn't
 * in it (or overlaps one already linked) left out.
 */
export function linkNames(text, links) {
  const at = [];
  const clear = (i, n) => !at.some((a) => i < a.end && i + n > a.start);
  for (const l of links) {
    let i = text.indexOf(l.name);
    while (i >= 0 && !clear(i, l.name.length)) i = text.indexOf(l.name, i + 1);
    if (i >= 0) at.push({ start: i, end: i + l.name.length, l });
  }
  at.sort((a, b) => a.start - b.start);
  let out = "", from = 0;
  for (const a of at) { out += `${esc(text.slice(from, a.start))}<a href="${esc(a.l.href)}">${esc(a.l.name)}</a>`; from = a.end; }
  return out + esc(text.slice(from));
}
/** A link to a View with what it opens (an item, a session), when the page has no link of its own that keeps its scope. */
const prHref = (patch) => `#${patch.view}?${new URLSearchParams(Object.entries(patch).filter(([k, v]) => k !== "view" && v != null))}`;
/** The page's own link builder, else prHref. */
const linkOf = (s) => s.link ?? prHref;
/** A link to a practice's card (Go to the card). */
const cardHref = (s, id) => linkOf(s)({ view: "practices", pic: "cards", item: id });
/** The tools a headline may name, each linked to the card of the practice it carries (first, when several); a tool that carries none isn't linked. */
const toolLinks = (tools, s) => tools.filter((t) => t.practices?.length).map((t) => ({ name: t.name, href: cardHref(s, t.practices[0]) }));

/** Each Practices View's question, headline (and the tools it names, linked to their cards: read only when there is a headline, so with the tools) and what goes under its key numbers. A new View is one entry here. */
export const PRAC_VIEWS = {
  cards: { headline: (d) => cardsHeadline(d.wit_practices), links: (d, s) => toolLinks([...d.wit_practices.tools.net.spentOn.slice(0, 1), ...d.wit_practices.tools.tools.filter((t) => t.warn)], s), body: (d, s) => (d.wit_practices?.tools ? rateLine(d.wit_practices.rate, s) + needsLook(d.wit_practices, s) : "") },
  tools: { headline: (d) => toolsHeadline(d.wit_practices), links: (d, s) => toolLinks(d.wit_practices.tools.tools.filter((t) => t.warn), s), body: () => "" },
  products: { headline: (d) => productsHeadline(d.wit_products), body: () => "" },
  machine: { headline: (d) => machineHeadline(d.wit_resources), body: () => "" },
};
const pracView = (pic) => PRAC_VIEWS[picFor("practices", pic)];

/** The Views nav (links, the current one `aria-current="page"`) and the View's own question. */
export function pracNav(pic, href) {
  const cur = picFor("practices", pic);
  const links = PICS.practices.map(({ key, label }) => `<a href="${esc(href(key))}" data-pic="${key}"${key === cur ? ' aria-current="page"' : ""}>${esc(label)}</a>`).join("");
  return `<nav class="cv-lens pr-views" aria-label="Practices views">${links}</nav><p class="meta imp-note">${esc(PICS.practices.find((p) => p.key === cur).hint)}</p>`;
}
export const practicesTop = (pic, s = {}) => pracNav(pic, s.href ?? ((key) => `#practices${key === "cards" ? "" : `?pic=${key}`}`));
export const practicesExtra = (pic, data, s = {}) => pracView(pic).body(data, s);
export const practicesHeadline = (pic, data) => pracView(pic).headline(data);
/** The View's headline as HTML, each tool it names that carries a practice linked to that practice's card; null while it has none. */
export function practicesHeadlineHtml(pic, data, s = {}) {
  const v = pracView(pic);
  const text = v.headline(data);
  return text == null ? null : linkNames(text, v.links?.(data, s) ?? []);
}

/** By practice's sentence: what the practices are worth, net, and what outweighs it (2.16 §1). */
function cardsHeadline(p) {
  if (!p?.tools) return null;
  const n = p.tools.net;
  const head = `${p.on} practice${p.on === 1 ? "" : "s"} on, net ${approxUsd(n.netUsd)} of your time in ${prWindow(p)}`;
  const top = n.spentOn[0];
  const why = n.netUsd < 0 && top ? `: ${top.name}'s ${prTime(top.waitMs)} of waiting outweighs what they save` : n.netUsd > 0 ? ": they save more than their tools' waiting costs" : "";
  const also = p.tools.tools.filter((t) => t.warn && t.warn.code !== "slow").slice(0, 2).map((t) => `${t.name} ${t.warn.code === "missed" ? t.warn.reason : `runs ${t.warn.reason}`}`);
  return `${head}${why}${also.length ? `; also ${prNames(also)}` : ""}.`;
}
function toolsHeadline(p) {
  if (!p?.tools) return null;
  const warned = p.tools.tools.filter((t) => t.warn);
  if (!warned.length) return `${countOf(p.tools.tools.length, "tool")}, none needs a look.`;
  return `${warned.length} tool${warned.length === 1 ? "" : "s"} need${warned.length === 1 ? "s" : ""} a look: ${prNames(warned.slice(0, 3).map((t) => `${t.name} (${t.warn.reason})`))}.`;
}
function productsHeadline(d) {
  if (!d) return null;
  const used = d.products.filter((x) => x.sessions > 0);
  if (!used.length) return "No AI product worked here in this range.";
  const top = [...used].sort((a, b) => b.sessions - a.sessions)[0];
  return `${used.length} AI product${used.length === 1 ? "" : "s"} worked here; ${top.label} the most, with ${fmtNum(top.sessions)} session${top.sessions === 1 ? "" : "s"}.`;
}
/** Machine's headline; an answer without its machine or commands part reads as nothing sampled yet, as the key numbers do (UI-12). */
function machineHeadline(r) {
  if (!r) return null;
  const m = r.machine ?? {};
  const test = r.commands?.test.p50 ?? null;
  const free = m.diskFree != null && m.diskTotal ? m.diskFree / m.diskTotal : null;
  const load = m.now ? `${Math.round(m.now.cpu)}% load` : "no load sampled yet";
  return `This machine is at ${load}${free == null ? "" : `, ${Math.round(free * 100)}% of its disk free`}; tests take ${test == null ? "–" : prTime(test)} at the median.`;
}

// ---------------------------------------------------------------- By practice

/** "Your time: $100/h (default) · Change": the input and Save inside the disclosure, written through wit_rate_set, on a page that can change things (a summary gets canApply, a details section canToggle). */
export function rateLine(rate, s = {}) {
  const mark = rate.isDefault ? statusDot("warn", "The default rate is in use") : "";
  const form = s.canToggle || s.canApply
    ? `<form class="pr-rate-f" data-rate-form><label>Developer hourly rate, US dollars <input type="number" min="1" step="1" name="usd" value="${esc(String(rate.usdPerHour))}" inputmode="decimal"></label> <button type="submit" class="btn">Save</button></form>`
    : `<p class="note">Open the dashboard with wit serve to change it.</p>`;
  return `<div class="pr-rate">${mark}<span>Your time: <b>${esc(fmtMoney(rate.usdPerHour))}/h</b>${rate.isDefault ? " (default)" : ""}</span> · <details class="pr-rate-d"><summary>Change</summary>${form}<p class="note">Saved on this machine, not in the repo (~/.claude/wit/rates.json); a project can set its own there.</p></details></div>`;
}

/** Needs a look (n): one row per practice with a warned tool or a net loss, its reason and a link to its card. */
export function needsLook(p, s = {}) {
  const n = p.tools.needs;
  if (!n.length) return "";
  return `<section class="pr-needs" aria-labelledby="pr-needs-h"><h2 id="pr-needs-h">Needs a look (${n.length})</h2><ul class="plain">${n
    .map((x) => `<li>${statusDot("warn", "", true)}<b>${esc(x.label)}</b> <span class="meta">${esc(x.reasons.join("; "))}</span> <a href="${esc(cardHref(s, x.id))}">Go to the card →</a></li>`)
    .join("")}</ul></section>`;
}

/** The carriers several practices share, named once above the cards. */
export function sharedLine(p) {
  const sh = p.tools?.shared ?? [];
  if (!sh.length) return "";
  const label = (id) => p.cards.find((c) => c.id === id)?.label ?? id;
  return `<p class="note pr-carriers">Shared by several practices: ${sh.map((t) => `<b>${esc(t.name)}</b> (${esc(prNames(t.practices.map(label)))})`).join("; ")}. Each card lists only the tools that carry it alone.</p>`;
}

/** A tool as a chip: its name, numbers and, when warned, the warn mark, its reason and its next step. */
function toolChip(t, s) {
  const nums = [t.runs ? fmtCount(t.runs, "run") : "no runs", t.p95 != null ? `p95 ${prTime(t.p95)}` : null, t.blocks ? fmtCount(t.blocks, "block") : null, t.overrides ? `${fmtNum(t.overrides)} worked around` : null, t.matched === "name" ? "matched by name" : null].filter(Boolean).join(" · ");
  const next = t.warn ? prNext(t, s) : "";
  return `<li class="pr-tool${t.warn ? " warn" : ""}">${t.warn ? statusDot("warn", "", true) : ""}<b>${esc(t.name)}</b> <span class="meta">${esc(nums)}</span>${t.warn ? ` <span class="pr-why">${esc(t.warn.reason)}</span>` : ""}${next}</li>`;
}
/** A warned tool's next step: its improvement in Improvements › Next, else the missed tasks. */
function prNext(t, s = {}) {
  const href = linkOf(s);
  if (t.warn.code === "missed" && t.misses.length) {
    const n = t.misses.length;
    return `<details class="pr-missed"><summary>See the ${n} missed task${n === 1 ? "" : "s"} →</summary><ul class="plain">${t.misses.map((m) => `<li><a href="${esc(href({ view: "practices", pic: "tools", session: m.session }))}">${esc(m.session ?? "a session")}</a> <span class="meta">${esc(new Date(m.ts).toISOString().slice(0, 16).replace("T", " "))}</span></li>`).join("")}</ul></details>`;
  }
  return t.warn.item ? ` <a class="pr-next" href="${esc(href({ view: "improvements", pic: "next", item: t.warn.item }))}">Improvements › Next →</a>` : "";
}

/** Under a card's head: its own tools, and what they cost against what it saved, with how that was worked out. */
export function cardTools(c, p, s = {}) {
  if (!p?.tools || c.id === "router") return "";
  const own = p.tools.own[c.id] ?? [];
  const k = p.tools.cost[c.id];
  const row = own.length ? `<ul class="plain pr-tools">${own.map((t) => toolChip(t, s)).join("")}</ul>` : `<span class="meta">none of its own${p.tools.shared.some((t) => t.practices.includes(c.id)) ? " (only the shared carriers above)" : ""}</span>`;
  const win = prWindow(p);
  const wait = k.why === "no-hooks" ? "no hooks of its own, so no waiting" : k.why === "no-wait" ? "no waiting (SessionStart hooks aren't counted as waits)" : `≈${prTime(k.waitMs)} waiting (${approxUsd(k.waitUsd)}) in ${win}`;
  const net = k.netUsd == null ? " · no saving in dollars to net it against" : ` · net ${approxUsd(k.netUsd)}`;
  const loss = k.netUsd != null && k.netUsd < 0;
  const how = k.minutes
    ? `<details class="pr-how"><summary>How worked out</summary><p class="note">Task time saved with it on: ${fmtNum(Math.round(k.minutes[0]))}–${fmtNum(Math.round(k.minutes[1]))} min in ${esc(win)} (the difference in task duration, Claude's wall time, over ${fmtCount(c.nWith, "task")}); midpoint ${fmtNum(Math.round((k.minutes[0] + k.minutes[1]) / 2))} min × your rate = ${esc(approxUsd(k.timeUsd))}. Task time saved × your rate assumes you wait on the task. Its tokens are apart: ${esc(fmtMoney(k.tokensUsd))} saved.</p></details>`
    : "";
  return `<div class="pr-own"><div class="eyebrow">Its own tools</div>${row}<p class="pr-cost${loss ? " warn" : ""}">${loss ? statusDot("warn", "", true) : ""}Its tools cost: ${esc(wait)}${esc(net)}${loss ? ` <span class="pr-why">Helping, but its tools cost more than it saves</span>` : ""}</p>${how}</div>`;
}

/** "Turn the other n on": only the practices that are off; each card keeps its own switch. */
export function turnOthersOn(p, s = {}) {
  const off = p.cards.filter((c) => !c.on).length;
  if (!off) return `<div class="pr-all"><p class="meta">All ${p.cards.length} practices are on.</p></div>`;
  return `<div class="pr-all"><div><h2>All practices</h2><p class="meta">${p.cards.length - off} of ${p.cards.length} are on.</p></div><button type="button" class="btn" data-act="practice-all" data-on="true"${s.canToggle ? "" : " disabled"}>Turn the other ${off} on</button></div>`;
}

// ---------------------------------------------------------------- the toggle panel

/** Practice names as the panel says them. */
const prLabel = (p, id) => p.cards.find((c) => c.id === id)?.label ?? id;
/** The practices whose cards name `agent` as their reviewer, when more than one does (else none share it). */
const sharing = (p, agent) => { const ids = p.cards.filter((c) => c.agent === agent).map((c) => c.id); return ids.length > 1 ? ids : []; };
/** The reviewer agents the cards name, in their order (the router's "hook" isn't one). */
const reviewersOf = (p) => [...new Set(p.cards.map((c) => c.agent).filter((a) => a && a !== "hook"))];
const NUMBER_WORDS = ["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
/** "both", "all three": every one of n. */
const allOf = (n) => (n === 2 ? "both" : `all ${NUMBER_WORDS[n] ?? n}`);
/** The shared reviewer's entry: which practices share it and how many come from the cards (each card's `agent`). */
const sharedReviewer = (agent) => ({
  id: "reviewer", agent, with: (p) => sharing(p, agent), kind: "Share a reviewer",
  how: (p) => `${prNames(sharing(p, agent).map((x) => prLabel(p, x)))} share one reviewer, ${agent}.`,
  off: (id, on, p) => { const all = sharing(p, agent); const rest = all.filter((x) => x !== id && on.includes(x)); return rest.length ? `${agent} keeps running for ${prNames(rest.map((x) => prLabel(p, x)))}; it stops only when ${allOf(all.length)} are off.` : `${agent} stops: ${allOf(all.length)} would be off.`; },
  on: (id, on, p) => { const all = sharing(p, agent); const rest = all.filter((x) => x !== id && on.includes(x)); return rest.length ? `${agent} already runs for ${prNames(rest.map((x) => prLabel(p, x)))}; it checks this too, in the same run.` : `${agent} starts running: ${all.length === 2 ? "neither is" : `none of the ${NUMBER_WORDS[all.length] ?? all.length} is`} on now.`; },
});
/**
 * The one table the toggle panel reads: where practices overlap (2.16 §1). Shown when you switch a
 * practice its `with` names (a list, or what the report's cards say: `overlapWith`); an entry with a
 * `lead` only when switching the lead, or switching another on. `how(p)` says the overlap; `off`/`on`
 * say what that switch does to the others, given the practices on and the report.
 */
export const OVERLAPS = [
  sharedReviewer("practice-tests"),
  { id: "per-req", with: ["requirements", "coverage"], kind: "Ask for the same thing",
    how: () => "Both ask for a test for every requirement; Requirements adds its own reviewer, practice-requirements.",
    off: (id) => (id === "coverage" ? "Requirements fully met still asks for a test for every requirement, and practice-requirements checks it. What goes is the gate on every line and branch." : "100% coverage still asks for a test for every requirement; what goes is practice-requirements' check that each one is captured and implemented."),
    on: (id) => (id === "coverage" ? "Requirements fully met already asks for a test per requirement; this adds every line and branch." : "100% coverage already asks for a test per requirement; this adds practice-requirements' check that each is captured and implemented.") },
  { id: "approval", with: ["plan", "mockup"], kind: "Both stop for approval",
    how: () => "Plan first and Mockup both stop for your approval, so UI work asks once, with the mockup.",
    off: (id) => `Work stops for approval only where ${id === "plan" ? "Mockup" : "Plan first"} asks.`,
    on: (id, on) => (id === "plan" ? (on.includes("mockup") ? "Mockup is on, so UI work asks once, with the mockup; other work asks for the plan." : "Mockup is off, so each task stops once, for the plan.") : "Plan first's stop and the mockup's become one for UI work: it asks once, with the mockup.") },
  { id: "autonomy", with: ["plan"], kind: "Pulls against", against: "Long autonomous goals and delegated builders",
    how: () => "Plan first stops to ask; a long autonomous goal or a delegated builder can't. Subagents are told “the main thread approved the plan”.",
    off: () => "Long goals and delegated builders run without a stop for the plan.",
    on: () => "A long goal you leave running waits on you at its first plan. Delegated builders don't stop: they're told “the main thread approved the plan” and record each decision in their report." },
  { id: "order", with: ["research", "plan"], kind: "Run in order",
    how: () => "Research first, then Plan first: the plan is written from what research read. Research costs tokens up front.",
    off: (id) => (id === "research" ? "Plans are written from what the main thread already knows; research's tokens up front go." : "Research still runs first; nothing waits for a plan after it."),
    on: (id, on) => (id === "plan" ? (on.includes("research") ? "Research first is on, so each task researches, then plans, then asks you: research's tokens are spent before you see the plan." : "Research first is off, so the plan is written from what the main thread already knows.") : "Research runs before the plan, and its tokens are spent before you see it.") },
  { id: "judgement", with: (p) => ["router", ...p.cards.filter((c) => c.agent && c.agent !== "hook").map((c) => c.id)], lead: "router", kind: "May weaken",
    how: (p) => `The model router may send work to a cheaper model, which may weaken the reviewers' judgement (${reviewersOf(p).join(", ")}).`,
    off: () => "The reviewers keep the model you chose; what the router saved in tokens goes.",
    on: (id) => (id === "router" ? "The router may move the reviewers' work to a cheaper model and weaken their judgement." : "The model router is on: it may weaken this reviewer's judgement.") },
];
/** The practices an entry ties: its list, or what the report's cards say. */
export const overlapWith = (o, p) => (typeof o.with === "function" ? o.with(p) : o.with);
/** The entries the panel shows when practice `id` is switched (dir "off" or "on"), given the report. */
export const overlapsFor = (id, dir, p) => OVERLAPS.filter((o) => overlapWith(o, p).includes(id) && (!o.lead || o.lead === id || dir === "on"));

/** The trade-off rows, measured where the holdout has them and "not measured yet" where it doesn't. */
function tradeRows(c, k) {
  const nm = "not measured yet";
  const mins = k?.minutes ? `${fmtNum(Math.round(k.minutes[0]))}–${fmtNum(Math.round(k.minutes[1]))} min saved with it on` : nm;
  const rew = c.shared?.rework?.[0] != null && c.shared.rework[1] != null ? `${c.shared.rework[0]}% of tasks redone with it, ${c.shared.rework[1]}% without` : nm;
  return [
    ["Waiting", k ? (k.why ? "none from its own tools" : `≈${prTime(k.waitMs)} on its own tools (${approxUsd(k.waitUsd)})`) : nm],
    ["Task time", mins],
    ["Rework", rew],
    ["Cost", k?.tokensUsd ? `${fmtMoney(k.tokensUsd)} of tokens saved with it on` : nm],
    ["Net", k?.netUsd != null ? approxUsd(k.netUsd) : nm],
  ];
}

/**
 * The toggle panel (2.16, PRAC-38): before a switch changes anything, what it overlaps with and the
 * trade-off if the next window runs like the last; Confirm changes it, Cancel (or Escape) doesn't. A
 * project hook that carries the practice alone is offered too ("Also switch off coverage-gate").
 * Beside the card on a desktop (aria-modal false), a modal sheet on a phone (`s.modal`).
 */
export function togglePanel(c, p, s = {}) {
  const dir = c.on ? "off" : "on";
  const on = p.cards.filter((x) => x.on).map((x) => x.id);
  const ov = overlapsFor(c.id, dir, p);
  const k = p.tools?.cost?.[c.id] ?? null;
  const hooks = dir === "off" ? (p.tools?.own?.[c.id] ?? []).filter((t) => t.kind === "hook" && t.group === "project" && t.on) : [];
  const id = `pr-panel-${esc(c.id)}`;
  const overlaps = ov.length
    ? `<h4>It overlaps with (${ov.length})</h4><ul class="plain pr-ov">${ov.map((o) => `<li><b>${esc(o.kind)}</b>${o.against ? ` <span class="meta">${esc(o.against)}</span>` : ""}<p class="note">${esc(o.how(p))}</p><p>${esc(o[dir](c.id, on, p))}</p></li>`).join("")}</ul>`
    : `<h4>It overlaps with (0)</h4><p class="note">No other practice does the same work.</p>`;
  const rows = tradeRows(c, k).map(([dt, dd]) => `<dt>${esc(dt)}</dt><dd>${esc(dd)}</dd>`).join("");
  const also = hooks.map((t) => `<label class="pr-also"><input type="checkbox" data-also="${esc(t.id)}" data-expect="${esc(t.expect ?? "")}"> Also switch off ${esc(t.name)} <span class="meta">(this project's hook; its waiting stops only then)</span></label>`).join("");
  return `<div class="pr-panel${s.modal ? " sheet" : ""}" id="${id}" role="dialog" aria-modal="${!!s.modal}" aria-labelledby="${id}-h"><h3 id="${id}-h">Switch ${esc(c.label)} ${dir}?</h3>${overlaps}<h4>The trade-off, if the next ${esc(prWindow(p))} run like the last ${esc(prWindow(p))}</h4><dl class="pr-trade">${rows}</dl>${also}<div class="pr-panel-b"><button type="button" class="btn" data-act="practice-cancel" data-id="${esc(c.id)}">Cancel</button><button type="button" class="btn primary" data-act="practice-confirm" data-id="${esc(c.id)}" data-on="${dir === "on"}">Switch ${dir}</button></div></div>`;
}

// ---------------------------------------------------------------- Tools

const PR_STATUS = [["any", "Any status"], ["active", "Active"], ["missed", "Missed"], ["idle", "Idle"]];
const PR_SCOPES = [["wit", "Wit"], ["project", "This project"], ["home", "Home folder"]];
/** A scope's name on its switches, as the list under the tables names it (PRAC-23). */
const PR_SCOPE_NAME = { wit: "Wit", project: "This project", home: "Home directory" };
/** How many a scope group shows on a phone before "Show all n". */
export const PR_FIRST = 3;
/** How long an idle tool has gone unused: the page's range, in words ("idle 30 days"). */
const PR_IDLE = { "1h": "in the last hour", today: "today", "7d": "7 days", "30d": "30 days", "90d": "90 days", all: "over everything recorded" };

/** A tool's status as words: "active", "missed 3", "idle 30 days". */
const prStatus = (t, p) => (t.status === "missed" ? `missed ${t.misses.length || ""}`.trim() : t.status === "idle" ? `idle ${PR_IDLE[p.range] ?? PR_IDLE["30d"]}` : t.status);
/** A tool's switch with its state as a word (PRAC-23); a home folder item says where to change it instead, never a switch. */
function prSwitch(t, s) {
  if (t.readOnly) return `<span class="pr-ro">${statusDot(t.on ? "good" : "none", "", true)}${t.on ? "On" : "Off"} · set in ~/.claude; change it there</span>`;
  const off = !s.canToggle || t.locked ? " disabled" : "";
  return `<span class="pr-swc"><button type="button" class="pr-sw" role="switch" aria-checked="${t.on}" aria-label="${esc(`${PR_SCOPE_NAME[t.group]} ${t.kind} ${t.name}`)}" data-act="item-toggle" data-id="${esc(t.id)}" data-on="${!t.on}" data-expect="${esc(t.expect ?? "")}"${off}></button><span class="pr-on" aria-hidden="true">${t.on ? "On" : "Off"}</span></span>`;
}
/** A tool's name as a button that opens its runs (the item drawer), as Setup's coverage rows did. */
const prOpen = (t) => `<button type="button" class="link" data-act="pr-open" data-kind="${esc(t.kind)}" data-name="${esc(t.name)}">${esc(t.name)}</button>`;
const prServes = (t, p) => (t.practices.length ? `${t.practices.map((id) => prLabel(p, id)).join(", ")}${t.matched === "name" ? " (matched by name)" : ""}` : "");
/** The tools Discover recommends removing (`remove:<id>`, each naming what it takes out), by kind and name, to that recommendation. */
const prCandidates = (d) => new Map((d?.recommendations ?? []).filter((r) => r.kind === "remove").flatMap((r) => (r.tools ?? []).map((t) => [`${t.kind}:${t.name}`, r.id])));
const prKey = (t) => `${t.kind}:${t.name.replace(/^wit:/, "")}`;
/** "candidate to remove", linking to its row in Improvements › Next. */
const prCand = (id, s) => `<span class="pr-cand">${statusDot("warn", "", true)}candidate to remove <a href="${esc(linkOf(s)({ view: "improvements", pic: "next", item: id }))}">Improvements › Next →</a></span>`;
/** The practice a tool serves, or that it is a candidate to remove, or "no practice". */
const prServed = (t, p, cand, s) => { const served = prServes(t, p); const c = cand.get(prKey(t)); return c ? `${esc(served)}${served ? " " : ""}${prCand(c, s)}` : esc(served || "no practice"); };
/** A rule's last block or warning, as a time. */
const prWhen = (ts) => (ts == null ? "–" : new Date(ts).toISOString().slice(0, 16).replace("T", " "));

/** Tools' Needs a look: every warned tool, whatever its scope, with its reason and next step. */
function toolNeeds(warned, s) {
  if (!warned.length) return "";
  return `<section class="pr-needs" aria-labelledby="pr-tneeds-h"><h2 id="pr-tneeds-h">Needs a look (${warned.length})</h2><ul class="plain pr-tools">${warned.map((t) => toolChip(t, s)).join("")}</ul></section>`;
}

/** The filters as a seg of buttons: each with its count, when it has one. */
const prSeg = (name, f, opts, cur, count) =>
  `<div class="seg" role="group" aria-label="${esc(name)}">${opts.map(([k, l]) => `<button type="button" data-act="pr-filter" data-f="${f}" data-v="${k}" aria-pressed="${k === cur}">${esc(l)}${count(k) == null ? "" : ` ${count(k)}`}</button>`).join("")}</div>`;
/** The same filter as a select, for a phone. */
const prSelect = (name, f, opts, cur, count) =>
  `<label class="pr-sel">${esc(name)} <select data-act="pr-filter-sel" data-f="${f}">${opts.map(([k, l]) => `<option value="${k}"${k === cur ? " selected" : ""}>${esc(l)}${count(k) == null ? "" : ` ${count(k)}`}</option>`).join("")}</select></label>`;

/** The filters: by kind (each counted, All every kind), by status (Missed and Idle counted), and Only candidates to remove (n). */
function toolFilters(p, f, candN) {
  const kinds = [["all", "All"], ...PR_KINDS.map((k) => [k.key, k.label])];
  // A kind with a table of its own is counted from its rows, as All counts it; the others from the report's counts.
  const kc = (k) => (k === "all" ? p.tools.tools.length + PR_KINDS.reduce((n, x) => n + (x.list?.(p).length ?? 0), 0) : (PR_KINDS.find((x) => x.key === k).list?.(p).length ?? p.tools.counts.kind[k] ?? 0));
  const sc = (k) => (k === "any" || k === "active" ? null : (p.tools.counts.status[k] ?? 0));
  return `<div class="pr-filters">${prSeg("Kind", "kind", kinds, f.kind, kc)}${prSeg("Status", "status", PR_STATUS, f.status, sc)}${prSelect("Kind", "kind", kinds, f.kind, kc)}${prSelect("Status", "status", PR_STATUS, f.status, sc)}<label class="pr-only"><input type="checkbox" data-act="pr-only"${f.cand ? " checked" : ""}> Only candidates to remove (${candN})</label></div>`;
}

/** One scope's hooks, skills and agents: a table, each row with its switch, and on a phone a card list of its first few with "Show all n". */
function scopeSection(g, label, rows, ctx) {
  const { p, s, cand, filtered } = ctx;
  const all = (s.all ?? []).includes(g);
  const listId = `pr-cards-${g}`;
  const table = rows.length
    ? `<div class="ltbl pr-table"><table><caption class="sr">${esc(label)}: its hooks, skills and agents</caption><thead><tr><th scope="col">On</th><th scope="col">Name</th><th scope="col">Kind</th><th scope="col">Wit's usage check</th><th scope="col" class="num">Runs</th><th scope="col" class="num">p95</th><th scope="col" class="num">Blocks (around)</th><th scope="col">Skill hints</th><th scope="col">Practice served</th><th scope="col">Agent model fit</th></tr></thead><tbody>${rows
        .map((t) => `<tr${t.warn ? ' class="warn"' : ""}><td>${prSwitch(t, s)}</td><th scope="row">${t.warn ? statusDot("warn", t.warn.reason) : ""}${prOpen(t)}${t.builtIn ? ' <span class="meta">built in</span>' : ""}</th><td>${esc(t.kind)}</td><td>${esc(prStatus(t, p))}</td><td class="num">${fmtNum(t.runs)}</td><td class="num">${t.p95 == null ? "–" : esc(prTime(t.p95))}</td><td class="num">${t.kind === "hook" ? `${fmtNum(t.blocks)} (${fmtNum(t.overrides)})` : "–"}</td><td>${t.hints ? `${fmtNum(t.hints.followed)} of ${fmtNum(t.hints.given)} followed` : "–"}</td><td>${prServed(t, p, cand, s)}</td><td>${t.kind === "agent" ? (t.warn?.code === "overpowered" ? esc(t.warn.reason) : "fits") : "–"}</td></tr>`)
        .join("")}</tbody></table></div>`
    : `<p class="meta">None${filtered ? " with these filters" : ""}.</p>`;
  const cards = rows.length
    ? `<ul class="plain pr-cards" id="${listId}">${rows.map((t, i) => { const c = cand.get(prKey(t)); return `<li class="pr-tcard${t.warn ? " warn" : ""}"${i >= PR_FIRST && !all ? " hidden" : ""}><div><b>${prOpen(t)}</b> <span class="meta">${esc(`${t.kind} · ${prStatus(t, p)} · ${fmtCount(t.runs, "run")}`)}</span>${t.warn ? `<p class="pr-why">${statusDot("warn", "", true)}${esc(t.warn.reason)}</p>` : ""}${c ? `<p>${prCand(c, s)}</p>` : ""}</div>${prSwitch(t, s)}</li>`; }).join("")}</ul>${rows.length > PR_FIRST ? `<button type="button" class="btn ghost pr-showall" data-act="pr-show-all" data-g="${g}" aria-expanded="${all}" aria-controls="${listId}">${all ? "Show fewer" : `Show all ${rows.length}`}</button>` : ""}`
    : "";
  return `<section class="pr-scope" data-group="${g}" aria-labelledby="pr-scope-${g}"><h2 id="pr-scope-${g}">${esc(label)} <span class="meta">${rows.length}</span></h2>${g === "home" ? `<p class="note">Set in your home folder (~/.claude): shown here, changed there.</p>` : ""}${table}${cards}</section>`;
}

const PR_NONE = `<p class="meta">None with these filters.</p>`;
/** The rules that blocked or warned, in their own table. */
function rulesSection(rules, p) {
  return `<section class="pr-rules" aria-labelledby="pr-rules-h"><h2 id="pr-rules-h">Rules that blocked or warned <span class="meta">${rules.length}</span></h2><p class="note">A block stops the tool call; a warning is added to Claude's context.</p>${rules.length ? `<div class="ltbl"><table><caption class="sr">Rules that blocked or warned in ${esc(prWindow(p))}</caption><thead><tr><th scope="col">Rule</th><th scope="col" class="num">Blocked (around)</th><th scope="col" class="num">Warned</th><th scope="col">Last</th></tr></thead><tbody>${rules.map((r) => `<tr><th scope="row">${esc(r.name)}</th><td class="num">${fmtNum(r.blocks)} (${fmtNum(r.around)})</td><td class="num">${fmtNum(r.warns)}</td><td>${esc(prWhen(r.lastAt))}</td></tr>`).join("")}</tbody></table></div>` : PR_NONE}</section>`;
}
/** The MCP servers and built-in tools that ran, in their own table. */
function mcpSection(mcp, p) {
  return `<section class="pr-mcp" aria-labelledby="pr-mcp-h"><h2 id="pr-mcp-h">MCP and built-in tools <span class="meta">${mcp.length}</span></h2><p class="note">Status is Wit's usage check: a tool that ran in ${esc(prWindow(p))} is active.</p>${mcp.length ? `<div class="ltbl"><table><caption class="sr">MCP and built-in tools in ${esc(prWindow(p))}</caption><thead><tr><th scope="col">Tool</th><th scope="col">Kind</th><th scope="col" class="num">Calls</th><th scope="col" class="num">p95</th><th scope="col">Status</th></tr></thead><tbody>${mcp.map((t) => `<tr><th scope="row">${esc(t.label)}</th><td>${esc(t.kind)}</td><td class="num">${fmtNum(t.runs)}</td><td class="num">${t.p95 == null ? "–" : esc(prMs(t.p95))}</td><td>${esc(t.status)}</td></tr>`).join("")}</tbody></table></div>` : PR_NONE}</section>`;
}

/**
 * Tools' kinds (PRAC-39), the one table the filters and sections read: each kind's key and label, and
 * where its rows go: the scope tables (hooks, skills and agents), or a table of its own (`list` reads
 * its rows from the report, `section` draws them). A new kind is one entry here.
 */
export const PR_KINDS = [
  { key: "hook", label: "Hooks" },
  { key: "skill", label: "Skills" },
  { key: "agent", label: "Agents" },
  { key: "rule", label: "Rules", list: (p) => p.tools.rules ?? [], section: rulesSection },
  { key: "tool", label: "MCP & built-in", list: (p) => p.tools.mcp ?? [], section: mcpSection },
];

/**
 * Practices › Tools: Needs a look (every warned tool, whatever its scope), the filters by kind and by
 * status (and Only candidates to remove), then hooks, skills and agents in three tables by scope, each
 * row and phone card with its switch ("Show all n" on a phone), the kinds with tables of their own (the
 * rules, the MCP and built-in tools), and Usage, speed and effect. The list under them (renderItems)
 * says where each comes from and what off does; the Timeline and the run-by-run tables are the page's
 * own panels.
 */
export function renderPracticeTools(p, s = {}) {
  if (!p) return `<div class="notice"><p>Waiting for the first numbers…</p></div>`;
  if (!p.tools) return "";
  const f = { kind: s.filter?.kind ?? "all", status: s.filter?.status ?? "any", cand: !!s.filter?.cand };
  const cand = prCandidates(s.discover);
  const shown = p.tools.tools.filter((t) => (f.kind === "all" || t.kind === f.kind) && (f.status === "any" || t.status === f.status) && (!f.cand || cand.has(prKey(t))));
  const kind = PR_KINDS.find((k) => k.key === f.kind);
  const ctx = { p, s, cand, filtered: f.kind !== "all" || f.status !== "any" || f.cand };
  const scopes = kind?.section ? "" : PR_SCOPES.map(([g, label]) => scopeSection(g, label, shown.filter((t) => t.group === g), ctx)).join("");
  // A kind with a table of its own is active in the range or not read at all: shown for All (when it has any) or itself, at Any or Active.
  const live = (f.status === "any" || f.status === "active") && !f.cand;
  const own = PR_KINDS.filter((k) => k.section && live && (k === kind || (f.kind === "all" && k.list(p).length))).map((k) => k.section(k.list(p), p)).join("");
  return `${toolNeeds(p.tools.tools.filter((t) => t.warn), s)}${toolFilters(p, f, p.tools.tools.filter((t) => cand.has(prKey(t))).length)}${scopes}${own}${usageChart(p)}`;
}
/** A short time with milliseconds where they matter: 40 ms, 2.4 s, 2 min. */
const prMs = (ms) => (ms < 1000 ? `${Math.round(ms)} ms` : prTime(ms));

// ---------------------------------------------------------------- Usage, speed and effect

/** A tool's own state on the chart: needs a look when warned, no band when it serves no practice, good when active, else too early to judge. */
const usageBand = (t) => (t.warn ? "warn" : !t.practices.length ? "none" : t.status === "active" ? "good" : "unknown");
const USAGE_WORD = { good: "good", warn: "needs a look", unknown: "too early to judge", none: "no practice" };
const USAGE_LEGEND = [["good", "Good"], ["warn", "Needs a look (slow, missed, overpowered)"], ["unknown", "Too early to judge"], ["none", "No practice, no band"]];

/**
 * Usage, speed and effect (2.16 §1): every tool with runs and a p95 by runs (across) and p95 (up), both on
 * log scales; each mark is the tool's own state in statusDot's shapes, its label set apart in a column
 * with a leader line, and each point's state in the svg's label. Drawn at a fixed pixel size inside a
 * scroller, so its text is never under 11 px.
 */
export function usageChart(p) {
  const pts = (p?.tools?.tools ?? []).filter((t) => t.runs > 0 && t.p95 != null);
  if (!pts.length) return "";
  const W = 560, H = Math.max(240, pts.length * 16 + 60), L = 52, R = 160, T = 16, B = H - 34;
  const lg = (v) => Math.log10(Math.max(v, 1));
  const r1 = Math.max(1, lg(Math.max(...pts.map((t) => t.runs))));
  const [p0, p1] = [Math.min(...pts.map((t) => lg(t.p95))), Math.max(...pts.map((t) => lg(t.p95)))];
  const x = (runs) => L + (lg(runs) / r1) * (W - L - R);
  const y = (ms) => (p1 === p0 ? (T + B) / 2 : B - ((lg(ms) - p0) / (p1 - p0)) * (B - T));
  // Labels in a column at the right, in the points' order up the chart, at least 16 px apart.
  const order = pts.map((t) => ({ t, px: x(t.runs), py: y(t.p95) })).sort((a, b) => a.py - b.py);
  let last = -Infinity;
  for (const o of order) { o.ly = Math.max(o.py, last + 16); last = o.ly; }
  const over = Math.max(0, last - B);
  for (const o of order) o.ly -= over;
  const lx = W - R + 18;
  const word = (t) => `${t.name} ${fmtCount(t.runs, "run")}, p95 ${prMs(t.p95)}, ${USAGE_WORD[usageBand(t)]}`;
  const label = `Each tool by runs in ${prWindow(p)} (across) and p95 time (up), marked by its own state: ${pts.map(word).join("; ")}`;
  const marks = order.map((o) => `<line class="pr-lead" x1="${o.px.toFixed(1)}" y1="${o.py.toFixed(1)}" x2="${lx - 4}" y2="${o.ly.toFixed(1)}"/><g class="pr-pt"><circle cx="${o.px.toFixed(1)}" cy="${o.py.toFixed(1)}" r="8" class="pr-halo"/>${statusMark(usageBand(o.t), Math.round(o.px), Math.round(o.py))}</g><text x="${lx}" y="${(o.ly + 4).toFixed(1)}" font-size="11.5">${esc(o.t.name)}</text>`).join("");
  const axes = `<line class="pr-axis" x1="${L}" y1="${B}" x2="${W - R}" y2="${B}"/><line class="pr-axis" x1="${L}" y1="${T}" x2="${L}" y2="${B}"/><text x="${W - R}" y="${B + 26}" text-anchor="end" font-size="11">runs in ${esc(prWindow(p))} →</text><text x="${L - 6}" y="${T + 4}" text-anchor="end" font-size="11">${esc(prMs(10 ** p1))}</text><text x="${L - 6}" y="${B}" text-anchor="end" font-size="11">${esc(prMs(10 ** p0))}</text><text x="${L}" y="${B + 14}" font-size="11">1</text><text x="${W - R}" y="${B + 14}" text-anchor="end" font-size="11">${fmtNum(Math.round(10 ** r1))}</text>`;
  const legend = `<div class="pr-legend" aria-hidden="true">${USAGE_LEGEND.map(([b, t]) => `<span>${statusDot(b, "", true)}${esc(t)}</span>`).join("")}</div>`;
  return `<section class="pr-usage" id="pr-usage" aria-labelledby="pr-usage-h"><h2 id="pr-usage-h">Usage, speed and effect</h2><p class="note">Every timed tool by how often it ran and how long it takes; each mark is the tool's own state, by shape as well as colour.</p><div class="pr-chart"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(label)}">${axes}${marks}</svg></div>${legend}</section>`;
}
