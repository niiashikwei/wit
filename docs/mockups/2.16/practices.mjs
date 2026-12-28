// Practices: the Practices, Tools, Products and Machine Views (Classic dark and Hybrid), and Tools on a 360 px phone.
import { C, S, FONT, MONO, SR, theme, phoneTabs, icon, btn, seg, pill, tag, kindTag, statusDot, dotShape, BAND_WORD, card, h2, h3, p, eyebrowH, secH, link, code, sw, swPhone, homeStatus, scroller, g, keyNums, headline, vhead, viewRow, viewLinks, viewScroller, chartW, mergeNotice, classic, hybrid, board, TABS, chip, phoneChip } from "./lib.mjs";
import { BRIEF, CMDS, TOOL_WAIT, RATE, MCP_LAST, GAIN, GAINED, SPENT, rankOf } from "./data.mjs";

const VIEWS = ["By practice", "Tools", "Products", "Machine"];
const MISSED_HREF = "#practices?pic=tools&item=practice-requirements&focus=missed";
const ev = (id) => BRIEF.find((b) => b.id === id);
/** A tool chip. A warned chip has the warn mark as well as the amber border, so colour isn't the only cue. */
export const toolChip = (kind, name, where, stats, warn = false) => `<li style="list-style: none; display: inline-flex; gap: 8px; align-items: center; flex-wrap: wrap; padding: 6px 10px; border: 1px solid ${warn ? C.part : C.line}; border-radius: 8px; background: ${C.bg}; font: 13px ${C.font}">${warn ? statusDot("warn", 12) : ""}${kindTag(kind)}<b style="font: 600 13px ${MONO}">${name}</b>${where ? `<span style="color: ${C.muted}">${where}</span>` : ""}<span style="color: ${C.ink2}">${stats}</span></li>`;
/** A dollar figure from the hourly rate: ≈, the rate named, and a “how worked out” tip (open shows it). */
const howTip = (id, fig, text, open = false) => `<span style="position: relative; display: inline-flex; gap: 6px; align-items: center"><b style="font-weight: 650">${fig}</b><span style="color: ${C.muted}">at $100/h (default)</span><button type="button" aria-expanded="${open}" aria-controls="${id}" style="display: inline-flex; gap: 4px; align-items: center; min-height: 28px; padding: 0 6px; background: none; border: 0; color: ${C.focus}; font: 600 12.5px ${C.font}; text-decoration: underline; text-underline-offset: 3px">${icon("info", 12)}How worked out</button></span>${open ? `<span id="${id}" role="note" style="order: 2; flex-basis: 100%; box-sizing: border-box; max-width: 640px; padding: 8px 12px; background: ${C.bg}; color: ${C.ink}; border: 1px solid ${C.focus}; border-radius: 8px; font: 13px/1.5 ${C.font}">${text}</span>` : `<span id="${id}" hidden></span>`}`;
/** A practice card's own address: #practices?pic=cards&item=<id> scrolls to it and opens it. */
const cardHref = (id) => `#practices?pic=cards&item=${id}`;
function prCard({ id = "", label, tg, resp, on, gist, tools, note = "" }) {
  return `<article${id ? ` id="pr-${id}"` : ""} style="background: ${on ? C.surface : "transparent"}; border: 1px ${on ? "solid" : "dashed"} ${on ? C.line : C.muted}; border-radius: 14px; padding: 16px 18px; display: flex; flex-direction: column; gap: 12px">
<div style="display: flex; gap: 14px; align-items: flex-start; justify-content: space-between"><div style="min-width: 0"><h3 style="margin: 0"><button type="button" aria-expanded="false" style="display: inline-flex; gap: 8px; align-items: center; flex-wrap: wrap; background: none; border: 0; padding: 0; color: ${C.ink}; font: 650 17px ${C.font}">${icon("chevR", 14)}${label} ${tg}</button></h3>${p(resp, C.muted, 13.5, "margin-top: 3px; max-width: 72ch")}</div>
<div style="display: flex; gap: 10px; align-items: center"><span style="font: 13px ${C.font}; color: ${C.muted}">${on ? "on" : "off"}</span>${sw(on, label)}</div></div>
<div style="display: flex; flex-wrap: wrap; gap: 6px 18px; align-items: center; font: 13.5px ${C.font}">${gist}<button type="button" aria-expanded="false" style="display: inline-flex; gap: 4px; align-items: center; background: none; border: 0; padding: 0; color: ${C.ink2}; font: 600 13px ${C.font}">Show details${icon("chevD", 12)}</button></div>
<div style="display: flex; flex-direction: column; gap: 6px; border-top: 1px solid ${C.line}; padding-top: 10px"><div style="font: 600 11px ${MONO}; letter-spacing: .07em; text-transform: uppercase; color: ${C.muted}">Its own tools</div><ul style="margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px">${tools}</ul>${note}</div></article>`;
}
/** What a practice's own tools cost in waiting (Delivery › Waiting, on hooks), netted against what it saved. Warn when the net is negative. */
const toolCost = (hours, saved, why = "its agent runs inside the task, not as a hook") => {
  const usd = Math.round(hours * RATE), net = saved == null ? null : saved - usd;
  const neg = net != null && net < 0;
  return `<p style="margin: 0; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font: 13.5px ${C.font}; color: ${C.ink2}">${neg ? statusDot("warn", 12) : ""}<span style="color: ${C.muted}">Its tools cost:</span> ${hours ? `<b style="color: ${C.ink}">≈${hours} h waiting (≈$${usd})</b> in 30 days` : `<b style="color: ${C.ink}">no waiting</b> (${why})`}${net == null ? ` · <span style="color: ${C.muted}">no saving in dollars to net it against</span>` : ` · <b style="color: ${neg ? C.part : C.ink}">net ≈${net < 0 ? "−" : "+"}$${Math.abs(net)}</b>${neg ? ` <span style="color: ${C.muted}">(saved $${saved}, waited $${usd})</span>` : ""}`}</p>`;
};
export const prTag = (t, agent) => `<span style="font: 400 11.5px ${MONO}; padding: 2px 8px; border-radius: 99px; background: ${agent ? C.agentBg : C.codeBg}; color: ${agent ? C.agent : C.muted}; white-space: nowrap">${t}</span>`;
/** An off practice: one switch button whose name is the practice, 36 px tall, track bordered at 3:1 or more. */
const offPill = (t) => `<button type="button" role="switch" aria-checked="false" style="display: inline-flex; gap: 10px; align-items: center; min-height: 36px; padding: 0 6px 0 14px; background: transparent; border: 1px solid ${C.muted}; border-radius: 99px; color: ${C.ink2}; font: 500 13.5px ${C.font}">${t}<span aria-hidden="true" style="position: relative; width: 34px; height: 20px; box-sizing: border-box; border-radius: 99px; border: 1.5px solid ${C.muted}; background: ${C.codeBg}"><span style="position: absolute; top: 2.5px; left: 2.5px; width: 12px; height: 12px; border-radius: 50%; background: ${C.muted}"></span></span></button>`;

function practicesInner() {
  const grp = (name, id, cards) => `<section aria-labelledby="${id}" style="display: flex; flex-direction: column; gap: 10px">${secH(name, id)}${cards}</section>`;
  // Your time: one line under the tiles; the input and Save in a disclosure. The default carries the warn mark; a set rate is neutral.
  const rates = (open) => `<details${open ? " open" : ""} style="font: 14px/1.5 ${C.font}; color: ${C.ink2}"><summary style="display: inline-flex; gap: 8px; align-items: center; min-height: 32px; cursor: pointer">${statusDot("warn", 12)}<span>Your time: <b style="color: ${C.ink}">$100/h</b> (default, not set)</span><span style="color: ${C.muted}">·</span><span style="color: ${C.focus}; font-weight: 600; text-decoration: underline; text-underline-offset: 3px">Change</span>${icon(open ? "chevD" : "chevR", 12, C.focus)}</summary>
<div style="margin-top: 8px; display: flex; flex-direction: column; gap: 8px; max-width: 760px; padding: 12px 14px; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 10px"><div style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap"><label style="display: inline-flex; gap: 10px; align-items: center; font: 600 14px ${C.font}; color: ${C.ink}">Developer hourly rate <span style="display: inline-flex; align-items: center; border: 1px solid ${C.muted}; border-radius: 8px; background: ${C.bg}; padding: 0 10px; min-height: 36px"><span style="color: ${C.muted}">$</span><input type="number" min="0" step="5" value="100" aria-describedby="rate-d" style="width: 64px; border: 0; background: transparent; color: ${C.ink}; font: 600 15px ${C.font}; padding: 0 4px"><span style="color: ${C.muted}; font-weight: 400">/ hour</span></span></label>${btn("Save", "min-height: 36px", "solid")}</div>
<p id="rate-d" style="margin: 0; font: 13px/1.5 ${C.font}; color: ${C.muted}">Turns minutes into dollars in Overview's briefing, Improvements › Next and the time saved below (≈ marks each). Saved on this machine, not in the repo (${code("~/.claude/wit/rates.json", 12)}); a project can set its own there. With none set, Wit uses $100/h and says so.</p></div></details>`;
  const all = `<div style="display: flex; justify-content: space-between; align-items: center; gap: 14px; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 12px; padding: 12px 18px"><div>${h2("All practices", "font-size: 17px")}${p("6 of 10 are on; 4 are off.", C.muted, 13.5)}</div>${btn("Turn the other 4 on", "min-height: 36px")}</div>`;
  const shared = `<p style="margin: 0; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; padding: 10px 14px; border: 1px solid ${C.line}; border-radius: 10px; background: ${C.surface}; font: 13.5px/1.5 ${C.font}; color: ${C.ink2}">${kindTag("hook")}<span style="flex: 1; min-width: 0"><b style="font-family: ${MONO}; color: ${C.ink}">practice-rules</b> carries all 5 rule-based practices below (TDD, 100% coverage, SOLID design, Requirements, Research first): 1,284 runs, p95 22 ms, 0 blocks. Each card lists only the tools of its own.</span></p>`;
  const cost = grp("Cost", "pg-cost", prCard({ id: "router", label: "Model router", tg: prTag("hook"), on: true, resp: "Sends each prompt to the cheapest model that can do it. Free rules go first, then Haiku classifies.",
    gist: `${g("Would have saved", "$18.40")} <span style="color: ${C.muted}">(7 days, tokens)</span>${g("Saved in 30 days", "$64.30")} <span style="color: ${C.muted}">(tokens)</span>${g("Reroute score", "82/100")}`,
    tools: toolChip("hook", "router", "Wit · UserPromptSubmit", "1,284 runs · p95 38 ms · 0 blocks · 71% of its hints followed") }));
  const testing = grp("Testing", "pg-test", [
    prCard({ id: "tdd", label: "TDD", tg: prTag("agent: practice-tests", 1), on: true, resp: "Write a failing test first, then the code. Measured from the order of edits and test runs in each task.",
      gist: `${pill("good", `${icon("check", 11, "currentColor", 2)}Helping`)}${g("With", "78%")} <span style="color: ${C.muted}">vs without</span> <b>41%</b><span>Saved in 30 days</span>${howTip("tip-tdd", `≈$${GAIN.tdd.usd}`, `Task time saved with it on: ${GAIN.tdd.lo}–${GAIN.tdd.hi} min in 30 days (the difference in task duration, Claude's wall time, over 16 tasks); midpoint ${(GAIN.tdd.lo + GAIN.tdd.hi) / 2} min × your rate, $100/h, the default = ≈$${GAIN.tdd.usd}. Task time saved × your rate assumes you wait on the task. Its tokens are apart: ${GAIN.tdd.tokens} saved.`, true)}`,
      tools: toolChip("agent", "practice-tests", "Wit", "38 runs · p95 2.2 min · model fits (Sonnet) · also carries 100% coverage"), note: toolCost(0, GAIN.tdd.usd) }),
    prCard({ id: "coverage", label: "100% coverage, every requirement and path", tg: prTag("agent: practice-tests", 1), on: true, resp: "Every change ships with tests covering all its requirements and all logical paths (lines and branches).",
      gist: `${pill("warn", `${statusDot("warn", 11)}Helping, but its tools cost more than it saves`)}${g("With", "64%")} <span style="color: ${C.muted}">vs without</span> <b>22%</b><span>Saved in 30 days</span>${howTip("tip-cov", `≈$${GAIN.coverage.usd}`, `Task time saved with it on: ${GAIN.coverage.lo}–${GAIN.coverage.hi} min in 30 days (the difference in task duration, Claude's wall time, over 16 tasks); midpoint ${(GAIN.coverage.lo + GAIN.coverage.hi) / 2} min × your rate, $100/h, the default = ≈$${GAIN.coverage.usd}. Task time saved × your rate assumes you wait on the task. Its tokens are apart: ${GAIN.coverage.tokens} saved.`)}`,
      tools: toolChip("hook", "coverage-gate.sh", "This project · PreToolUse · Bash(git commit*) · matched by name", `262 runs · <b style="color: ${C.part}">p95 41 s, over its 1 s budget</b> · 9 blocks · 2 worked around`, true),
      note: `${toolCost(TOOL_WAIT.coverage, GAIN.coverage.usd)}<p style="margin: 2px 0 0; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font: 13.5px ${C.font}; color: ${C.ink2}">${icon("alert", 14, C.part)}coverage-gate.sh holds each commit for up to 41 s, the slowest thing in your setup. ${link(`Improvements › Next: make it faster, ≈$${ev("covgate").ev}/month expected${icon("arrowR", 12)}`, ev("covgate").href)} <span style="color: ${C.muted}">(worth ${ev("covgate").worth} ${ev("covgate").target})</span></p>` }),
    prCard({ id: "pyramid", label: "Healthy testing pyramid", tg: prTag("agent: practice-tests", 1), on: false, resp: "Mostly unit tests, fewer integration tests, fewest end-to-end. Measured on the tests each task writes or changes.",
      gist: `${pill("unknown", "Off since 2 Dec")}${g("Unit-level tests written", "71%")} <span style="color: ${C.muted}">with it off</span>`,
      tools: `<li style="list-style: none; font: 13px ${C.font}; color: ${C.muted}">None of its own: practice-rules adds its rule and practice-tests checks it once it is on.</li>` }),
  ].join(""));
  const design = grp("Design", "pg-design", prCard({ id: "solid", label: "SOLID design", tg: prTag("agent: practice-design", 1), on: true, resp: "Single responsibility, open/closed, Liskov, interface segregation, dependency inversion. A blind judge scores a sample of tasks.",
    gist: `${pill("unknown", `${icon("hourglass", 11, "currentColor", 1.8)}Too early to judge`)}${g("Sessions", "5 of 8 with it · 1 of 8 without")}`,
    tools: toolChip("agent", "practice-design", "Wit", "31 runs · p95 1.7 min · model fits (Sonnet)") + toolChip("skill", "api-conventions", "This project", "47 loads · 9 of 14 skill hints followed") }));
  const req = grp("Requirements", "pg-req", prCard({ id: "requirements", label: "Requirements fully met", tg: prTag("agent: practice-requirements", 1), on: true, resp: "Every requirement captured, implemented and tested before a task is called done.",
    gist: `${pill("good", `${icon("check", 11, "currentColor", 2)}Helping`)}${g("With", "81%")} <span style="color: ${C.muted}">vs without</span> <b>63%</b>${g("Saved in 30 days", "not in dollars yet")}`,
    tools: toolChip("agent", "practice-requirements", "Wit", `29 runs · p95 1.5 min · model fits (Sonnet) · <b style="color: ${C.part}">missed 3 tasks</b>`, true),
    note: `<p style="margin: 2px 0 0; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font: 13.5px ${C.font}; color: ${C.ink2}">${icon("alert", 14, C.part)}practice-requirements didn't run on 3 tasks that should have had it. ${link(`See the 3 missed tasks${icon("arrowR", 12)}`, MISSED_HREF)}</p>` }));
  const proc = grp("Process", "pg-proc", prCard({ id: "research", label: "Research first", tg: prTag("rule and agents"), on: true, resp: "Read the code and the subject before planning. Measured by research calls before the first edit.",
    gist: `${pill("good", `${icon("check", 11, "currentColor", 2)}Helping`)}${g("With", "6.1 calls")} <span style="color: ${C.muted}">vs without</span> <b>3.4</b>`,
    tools: toolChip("hook", "session-start.sh", "This project · SessionStart", "88 runs · p95 6.2 s · 0 blocks") + toolChip("agent", "scout", "Wit", "64 runs · p95 48 s · model fits (Haiku)") + toolChip("agent", "Explore", "built-in", `51 runs · p95 1.1 min · <b style="color: ${C.part}">overpowered (Opus)</b>`, true),
    note: `${toolCost(TOOL_WAIT.research, null, "SessionStart hooks aren't counted as waits")}<p style="margin: 2px 0 0; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; font: 13.5px ${C.font}; color: ${C.ink2}">${icon("alert", 14, C.part)}Explore runs on Opus for searching and reading. ${link(`Improvements › Next: run it on Haiku, ≈$${ev("explore").ev}/month expected${icon("arrowR", 12)}`, ev("explore").href)}</p>` })
    + `<div role="group" aria-labelledby="pg-off" style="display: flex; flex-wrap: wrap; gap: 8px; align-items: center; border: 1px dashed ${C.muted}; border-radius: 12px; padding: 12px 16px; font: 13.5px ${C.font}; color: ${C.ink2}"><span id="pg-off" style="color: ${C.muted}">Off, switch on:</span>${["Plan first, then clarify", "Playable mockup before UI work", "Parallelise non-conflicting work"].map(offPill).join("")}</div>`);
  const hl = (t, id) => `<a href="${cardHref(id)}" style="color: inherit; text-decoration: underline; text-decoration-color: ${C.muted}; text-underline-offset: 4px">${t}</a>`;
  const look = [["100% coverage, every requirement and path", "its tools cost more than it saves: net ≈−$225 in 30 days (coverage-gate.sh waits ≈2.6 h)", "coverage"], ["Requirements fully met", "practice-requirements missed 3 tasks it should have run on", "requirements"], ["Research first", "Explore runs on Opus for searching and reading", "research"]];
  const needs = `<section aria-labelledby="pl-h" style="display: flex; flex-direction: column; gap: 8px">${h2(`Needs a look (${look.length})`, "font-size: 17px", "pl-h")}<ul role="list" style="list-style: none; margin: 0; padding: 0; background: ${C.surface}; border: 1px solid ${C.line}; border-left: 3px solid ${C.part}; border-radius: 12px">${look.map(([n, why, id], i) => `<li style="display: grid; grid-template-columns: 18px 300px minmax(0, 1fr) auto; gap: 12px; align-items: center; padding: 10px 16px; ${i ? `border-top: 1px solid ${C.line};` : ""}">${statusDot("warn", 13)}<h3 id="pl-${id}" style="margin: 0; font: 650 14.5px ${C.font}">${n}</h3><span style="font: 13.5px/1.45 ${C.font}; color: ${C.ink2}">${why}</span>${link(`Go to the card${icon("arrowR", 12)}`, cardHref(id), "font-size: 13px", ` aria-describedby="pl-${id}"`)}</li>`).join("")}</ul></section>`;
  return `${vhead("Practices", "By practice")}
${viewRow(VIEWS, "By practice", undefined, "Practices")}
${headline(`6 practices on, net ≈−$${SPENT - GAINED} of your time in 30 days: ${hl(`coverage-gate.sh's ${TOOL_WAIT.coverage} h of waiting`, "coverage")} outweighs what they save (make it faster: ≈$${ev("covgate").ev}/month, <a href="${ev("covgate").href}" style="color: inherit; text-underline-offset: 4px">#${rankOf("covgate")}<span style="${SR}">: ${ev("covgate").short}</span></a>); also ${hl("Explore runs on Opus", "research")} and ${hl("practice-requirements missed 3 tasks", "requirements")}.`)}
${keyNums([["Practices on", "6 of 10", "SOLID design too early to judge", C.line], ["Practice adherence", "74%", "Good", C.ok, "check"], ["Gain in 30 days, net", `≈−$${SPENT - GAINED}`, `gained ≈$${GAINED} (task time × $100/h), spent ≈$${SPENT} waiting on coverage-gate.sh; router's $64.30 of tokens apart`, C.part, "alert"], ["Would have saved", "$18.40", "router + Sonnet, last 7 days (tokens)", C.line]])}
${rates(S.design === "Hybrid")}
${needs}
${all}
${shared}
${cost}${testing}${design}${req}${proc}`;
}

// ---------- Tools ----------
/** The tools that need a look, above the scope tables: each with its reason and where to act. */
const NEEDS = () => [
  ["hook", "coverage-gate.sh", "This project", "p95 41 s, over its 1 s budget: it holds each commit while it runs the unit suite", `Improvements › Next: make it faster, ≈$${ev("covgate").ev}/month expected`, ev("covgate").href],
  ["agent", "Explore", "Home folder · built-in", "overpowered: 22 of its 24 runs in 14 days were on Opus, for searching and reading", `Improvements › Next: run it on Haiku, ≈$${ev("explore").ev}/month expected`, ev("explore").href],
  ["agent", "practice-requirements", "Wit", "missed 3 tasks: it should have run on them and didn't", "See the 3 missed tasks", MISSED_HREF],
];
function needsLook({ phone = false } = {}) {
  const F = phone ? FONT : C.font;
  return `<section aria-labelledby="nl-h" style="display: flex; flex-direction: column; gap: 8px">
<div style="display: flex; gap: 12px; align-items: baseline; flex-wrap: wrap">${h2("Needs a look (3)", `font-size: ${phone ? 16 : 18}px`, "nl-h")}<span style="font: 13px ${F}; color: ${C.muted}">The tools with a warning, whatever their scope; each is also in its table${phone ? "" : " below"}</span></div>
<ul role="list" style="list-style: none; margin: 0; padding: 0; background: ${C.surface}; border: 1px solid ${C.line}; border-left: 3px solid ${C.part}; border-radius: 12px">${NEEDS().map(([k, n, where, why, act, href], i) => `<li style="display: ${phone ? "flex; flex-direction: column" : "grid; grid-template-columns: 18px 64px 210px minmax(0, 1fr) auto"}; gap: ${phone ? "4px" : "6px 12px"}; align-items: ${phone ? "flex-start" : "center"}; padding: ${phone ? "10px 12px" : "11px 16px"}; ${i ? `border-top: 1px solid ${C.line};` : ""}">${phone ? `<span style="display: flex; gap: 8px; align-items: center">${statusDot("warn", 13)}${kindTag(k)}<h3 id="nl-${i}" style="margin: 0; font: 650 14.5px ${MONO}">${n}</h3></span>` : `${statusDot("warn", 13)}${kindTag(k)}<span><h3 id="nl-${i}" style="margin: 0; font: 650 14px ${MONO}">${n}</h3><span style="font: 12px ${F}; color: ${C.muted}">${where}</span></span>`}<span style="font: 13.5px/1.45 ${F}; color: ${C.ink2}">${why}</span>${link(`${phone ? act.replace("Improvements › ", "").replace("/month", "/mo") : act}${icon("arrowR", 12)}`, href, `font-size: 13px; ${phone ? "min-height: 44px;" : ""}`, ` aria-describedby="nl-${i}"`)}</li>`).join("")}</ul></section>`;
}
const TOOL_ROWS = () => {
  const dash = `<span style="color: ${C.muted}">–</span>`;
  const fit = (s, t, sub = "") => `${pill(s, t)}${sub ? `<div style="font: 12px ${C.font}; color: ${C.muted}; margin-top: 3px">${sub}</div>` : ""}`;
  const st = (s, t) => pill(s, t);
  const none = pill("unknown", "no practice");
  const cand = `${pill("warn", "candidate to remove")}<div style="margin-top: 4px">${link("Drop: not priced · Next", ev("drop").href, "font-size: 12.5px")}</div>`;
  return {
    Wit: [
      [true, "router", "hook", "UserPromptSubmit", st("good", "active"), "1,284", "38 ms", "0", "71%", "Model router", dash],
      [true, "practice-rules", "hook", "UserPromptSubmit", st("good", "active"), "1,284", "22 ms", "0", dash, "5 practices", dash],
      [true, "practice-tests", "agent", "", st("good", "active"), "38", "2.2 min", dash, dash, "TDD · 100% coverage", fit("good", "Fits", "Sonnet · heavy runs")],
      [true, "practice-design", "agent", "", st("good", "active"), "31", "1.7 min", dash, dash, "SOLID design", fit("good", "Fits", "Sonnet")],
      [true, "practice-requirements", "agent", "", st("warn", "missed 3"), "29", "1.5 min", dash, dash, "Requirements", fit("good", "Fits", "Sonnet")],
      [true, "scout", "agent", "", st("good", "active"), "64", "48 s", dash, dash, "Research first", fit("good", "Fits", "Haiku · mostly searches")],
      [true, "implementer", "agent", "", st("good", "active"), "22", "3.1 min", dash, dash, `Parallelise <span style="color: ${C.muted}">(off)</span>`, fit("good", "Fits", "Sonnet")],
    ],
    "This project": [
      [true, "coverage-gate.sh", "hook", "PreToolUse · Bash(git commit*)", st("good", "active"), "262", `<span style="display: inline-flex; gap: 5px; align-items: center">${statusDot("warn", 12)}<b style="color: ${C.part}">41 s</b></span><div style="font: 12px ${C.font}; color: ${C.muted}; white-space: normal">over its 1 s budget</div>`, "9 (2)", dash, `100% coverage<div style="font: 12px ${C.font}; color: ${C.muted}">matched by name</div>`, dash],
      [true, "session-start.sh", "hook", "SessionStart", st("good", "active"), "88", "6.2 s", "0", dash, "Research first", dash],
      [true, "api-conventions", "skill", "", st("good", "active"), "47 loads", dash, dash, "9 of 14", "SOLID design", dash],
      [true, "changelog-writer", "skill", "", st("unknown", "idle 30 days"), "0 loads", dash, dash, "0 of 2", cand, dash],
    ],
    "Home folder": [
      [true, "notify.sh", "hook", "Stop", st("good", "active"), "301", "120 ms", "0", dash, none, dash, true],
      [true, "Explore", "agent", "built-in", st("good", "active"), "51", "1.1 min", dash, dash, "Research first", fit("warn", "Overpowered", `ran on Opus, mostly searches · $44.30 avoidable in 14 days · ${link("Run on Haiku: Apply…", ev("explore").href, "font-size: 12px")}`), true],
    ],
  };
};
function toolTables() {
  const cols = `<colgroup><col style="width: 62px"><col style="width: 184px"><col style="width: 66px"><col style="width: 100px"><col style="width: 72px"><col style="width: 92px"><col style="width: 72px"><col style="width: 62px"><col><col style="width: 160px"></colgroup>`;
  const th = (t, num) => `<th scope="col" style="padding: 9px 10px; border-bottom: 1px solid ${C.line}; text-align: ${num ? "right" : "left"}; font: 600 11px ${MONO}; text-transform: uppercase; letter-spacing: .05em; color: ${C.muted}">${t}</th>`;
  const cell = (t, num, extra = "") => `<td style="padding: 9px 10px; border-bottom: 1px solid ${C.line}; text-align: ${num ? "right" : "left"}; vertical-align: top; font-variant-numeric: tabular-nums; ${num ? "white-space: nowrap;" : ""} ${extra}">${t}</td>`;
  const head = `<thead><tr>${th("On")}${th("Name")}${th("Kind")}${th("Status")}${th("Runs", 1)}${th("p95", 1)}${th("Blocks<br>(around)", 1)}${th("Skill hints", 1)}${th("Practice served")}${th("Agent model fit")}</tr></thead>`;
  const R = TOOL_ROWS();
  const subs = { Wit: "7 items, 7 on · Wit's own", "This project": "4 items, 4 on · .claude/settings.json and .claude/skills", "Home folder": "2 items · set in ~/.claude: shown here, changed there" };
  return Object.entries(R).map(([grp, rows], gi) => `<section aria-labelledby="tg-${gi}" style="display: flex; flex-direction: column; gap: 8px">
<div style="display: flex; gap: 12px; align-items: baseline; flex-wrap: wrap">${h2(grp, "font-size: 18px", `tg-${gi}`)}<span style="font: 13px ${C.font}; color: ${C.muted}">${subs[grp]}</span></div>
${scroller(`${grp}: hooks, skills and agents`, `<table style="border-collapse: collapse; width: 100%; min-width: 960px; table-layout: fixed; font: 13.5px ${C.font}"><caption style="${SR}">${grp}: each hook, skill and agent with its switch, status, runs and the practice it serves</caption>${cols}${head}<tbody>
${rows.map(([on, name, kind, where, status, runs, p95, blocks, hints, serves, mf, ro]) => `<tr>${cell(ro ? homeStatus(on) : sw(on, name))}${cell(`<b style="font: 600 13.5px ${MONO}; overflow-wrap: anywhere">${name}</b>${where ? `<div style="font: 12px ${C.font}; color: ${C.muted}; margin-top: 2px">${where}</div>` : ""}${ro ? `<div style="font: 12px ${C.font}; color: ${C.ink2}; margin-top: 2px">set in ~/.claude; change it there</div>` : ""}`)}${cell(kindTag(kind))}${cell(status)}${cell(runs, 1)}${cell(p95, 1)}${cell(blocks, 1)}${cell(hints, 1)}${cell(serves)}${cell(mf)}</tr>`).join("")}
</tbody></table>`, `background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 12px`)}</section>`).join("");
}
function rulesAndMcp() {
  const th = (t, num) => `<th scope="col" style="padding: 8px 10px; border-bottom: 1px solid ${C.line}; text-align: ${num ? "right" : "left"}; font: 600 11px ${MONO}; text-transform: uppercase; letter-spacing: .05em; color: ${C.muted}">${t}</th>`;
  const td = (t, num, extra = "") => `<td style="padding: 8px 10px; border-bottom: 1px solid ${C.line}; text-align: ${num ? "right" : "left"}; font-variant-numeric: tabular-nums; ${num ? "white-space: nowrap;" : ""} ${extra}">${t}</td>`;
  const rules = [["Lines covered below 100%", "coverage-gate.sh", "9 (2 around)", "0", "21:51 today"], ["Write a failing test before the code", "practice-rules · TDD", "0", "23", "21:55 today"], ["Read before you plan", "practice-rules · Research first", "0", "11", "20:40 today"]];
  const mcp = [["Read", "built-in", "4,812", "40 ms", pill("good", "active")], ["Grep", "built-in", "1,930", "120 ms", pill("good", "active")], ["Bash", "built-in", "1,402", "41 s", pill("good", "active")], ["Edit", "built-in", "1,118", "60 ms", pill("good", "active")], ["wit", "MCP · wit_* tools", "212", "180 ms", pill("good", "active")], ["playwright", "MCP", "64", "2.4 s", pill("good", "active")], ["context7", "MCP", "41", "900 ms", pill("good", `active · last ${MCP_LAST.context7[0]}`)]];
  return `<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(440px, 1fr)); gap: 16px">
${card(`${h2("Rules that blocked or warned", "font-size: 18px", "tr-h")}${p("Kind: Rules in the filter. A block stops the tool call; a warning is added to Claude's context.", C.muted, 13)}<table style="border-collapse: collapse; width: 100%; font: 13.5px ${C.font}"><caption style="${SR}">Rules that blocked or warned in the last 30 days</caption><thead><tr>${th("Rule")}${th("From")}${th("Blocked", 1)}${th("Warned", 1)}${th("Last")}</tr></thead><tbody>${rules.map((r) => `<tr>${td(`<b style="font-weight: 600">${r[0]}</b>`)}${td(r[1], 0, `color: ${C.ink2}`)}${td(r[2], 1)}${td(r[3], 1)}${td(r[4], 0, `color: ${C.ink2}; white-space: nowrap`)}</tr>`).join("")}</tbody></table>`, "", ' aria-labelledby="tr-h"')}
${card(`${h2("MCP and built-in tools", "font-size: 18px", "tm-h")}${p("Kind: MCP & built-in in the filter. Status is Wit's usage check: active, missed (should have run, didn't) or idle (not used in the range).", C.muted, 13)}<table style="border-collapse: collapse; width: 100%; font: 13.5px ${C.font}"><caption style="${SR}">MCP and built-in tools, last 30 days</caption><thead><tr>${th("Tool")}${th("Kind")}${th("Calls", 1)}${th("p95", 1)}${th("Status")}</tr></thead><tbody>${mcp.map((r) => `<tr>${td(`<b style="font: 600 13px ${MONO}">${r[0]}</b>`)}${td(r[1], 0, `color: ${C.ink2}`)}${td(r[2], 1)}${td(r[3], 1)}${td(r[4])}</tr>`).join("")}</tbody></table>`, "", ' aria-labelledby="tm-h"')}
</div>`;
}
function workAndUsage() {
  const bar = (() => {
    const parts = [["Work: reading, editing, testing", 29.3, C.s1], ["Agent hand-offs", 7.4, C.agent], ["Skill loads", 3.7, C.skill], ["Hook context", 0.8, C.hook]];
    const tot = 41.2;
    return `<div role="img" aria-label="Of 41.2M tokens in 30 days, work 29.3M (71%), orchestration 11.9M (29%): agent hand-offs 7.4M, skill loads 3.7M, hook context 0.8M" style="display: flex; height: 22px; border-radius: 6px; overflow: hidden; border: 1px solid ${C.line}">${parts.map(([, v, c], i) => `<span style="width: ${(v / tot) * 100}%; background: ${c}; ${i ? `border-left: 2px solid ${C.surface};` : ""}"></span>`).join("")}</div>
<ul style="list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px 16px; font: 13px ${C.font}; color: ${C.ink2}">${parts.map(([t, v, c]) => `<li style="display: inline-flex; gap: 6px; align-items: center"><i style="width: 10px; height: 10px; border-radius: 2px; background: ${c}"></i>${t} <b>${v}M</b></li>`).join("")}</ul>`;
  })();
  const scatter = (() => {
    // Each dot is the tool's own band (not its practice's), drawn in statusDot's shapes.
    const pts = [["router", 1284, 0.038, "good"], ["practice-rules", 1284, 0.022, "good"], ["coverage-gate.sh", 262, 41, "warn"], ["session-start.sh", 88, 6.2, "good"], ["notify.sh", 301, 0.12, "none"], ["practice-tests", 38, 132, "good"], ["practice-design", 31, 102, "unknown"], ["scout", 64, 48, "good"], ["implementer", 22, 186, "unknown"], ["Explore", 51, 66, "warn"]];
    const W = chartW(528, 454), H = 300, L = 48, B = 262, T = 96, R = 12;
    // The agents sit close together, so their labels sit in two columns above, with leader lines.
    const POS = { implementer: [62, 22], "practice-design": [62, 42], "practice-tests": [210, 22], Explore: [210, 42], scout: [210, 62] };
    const lx = (v) => L + ((Math.log10(v) - 1) / (Math.log10(3000) - 1)) * (W - L - R);
    const ly = (v) => B - ((Math.log10(v) + 2) / (Math.log10(300) + 2)) * (B - T);
    const col = { good: C.ok, warn: C.part, unknown: C.code, none: C.muted };
    const WORD = { good: "good", warn: "needs a look", unknown: "too early or read in context", none: "no band" };
    let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="display: block" role="img" aria-label="Each tool by runs in 30 days (across) and p95 time (up), marked by its own state: ${pts.map(([n, r, t, e]) => `${n} ${r} runs, p95 ${t < 1 ? `${Math.round(t * 1000)} ms` : t < 60 ? `${t} s` : `${(t / 60).toFixed(1)} min`}, ${WORD[e]}`).join("; ")}">`;
    for (const [v, t] of [[10, "10"], [100, "100"], [1000, "1,000"]]) s += `<line x1="${lx(v)}" x2="${lx(v)}" y1="${T}" y2="${B}" stroke="${C.line}"/><text x="${lx(v)}" y="${B + 16}" text-anchor="middle" fill="${C.muted}" font-size="11" font-family="${MONO}">${t}</text>`;
    for (const [v, t] of [[0.01, "10 ms"], [1, "1 s"], [60, "1 min"]]) s += `<line x1="${L}" x2="${W - R}" y1="${ly(v)}" y2="${ly(v)}" stroke="${C.line}"/><text x="${L - 6}" y="${ly(v) + 4}" text-anchor="end" fill="${C.muted}" font-size="11" font-family="${MONO}">${t}</text>`;
    s += `<text x="${W - R}" y="${B + 32}" text-anchor="end" fill="${C.muted}" font-size="11" font-family="${C.font}">runs in 30 days →</text>`;
    for (const [n, r, t, e] of pts) {
      const x = lx(r), y = ly(t), left = x > W - 130;
      if (POS[n]) { const [tx, ty] = POS[n]; s += `<line x1="${tx + 4}" y1="${ty + 4}" x2="${x}" y2="${y}" stroke="${C.muted}" stroke-width="1" opacity=".7"/><text x="${tx}" y="${ty}" fill="${C.ink2}" font-size="11.5" font-family="${MONO}">${n}</text>`; }
      s += `<circle cx="${x}" cy="${y}" r="7.5" fill="${C.surface}"/>${dotShape(e, x, y, 13)}${POS[n] ? "" : `<text x="${left ? x - 9 : x + 9}" y="${y + (n === "practice-rules" ? 14 : n === "router" ? -6 : 4)}" text-anchor="${left ? "end" : "start"}" fill="${C.ink2}" font-size="11.5" font-family="${MONO}">${n}</text>`}`;
    }
    return s + `</svg>`;
  })();
  return `<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(440px, 1fr)); gap: 16px">
${card(`${h2("Work vs orchestration", "font-size: 18px", "wo-h")}${p("Where 41.2M tokens went in 30 days: 71% on the work itself, 29% on running hooks, skills and agents around it.", C.muted, 13)}${bar}`, "", ' aria-labelledby="wo-h"')}
${card(`${h2("Usage, speed and effect", "font-size: 18px", "us-h")}${p("Every tool by how often it ran and how long it takes; each mark is the tool's own state, by shape as well as colour.", C.muted, 13)}${scatter}<div aria-hidden="true" style="display: flex; flex-wrap: wrap; gap: 6px 14px; font: 12.5px ${C.font}; color: ${C.muted}">${[["good", "Good"], ["warn", "Needs a look (slow, overpowered)"], ["unknown", "Too early to judge"], ["none", "No practice, no band"]].map(([b, t]) => `<span style="display: inline-flex; gap: 6px; align-items: center">${statusDot(b, 12)}${t}</span>`).join("")}</div>`, "", ' aria-labelledby="us-h"')}
</div>`;
}
/** The Timeline (from Setup), under the table it charts. One session; its last run is at 22:00, when it began to wait. */
function timeline() {
  const W = chartW(1100, 960), L = 150, R = 10, T = 26, RH = 14, G = 10;
  const x = (m) => L + (m / 60) * (W - L - R);
  const lanes = [["hook", "router", [[2, .2], [9, .2], [17, .2], [26, .2], [33, .2], [41, .2]]], ["hook", "practice-rules", [[2, .2], [9, .2], [17, .2], [26, .2], [33, .2], [41, .2]]], ["hook", "coverage-gate.sh", [[14, .65], [37, .6]]], ["hook", "session-start.sh", [[1, .1]]], ["skill", "api-conventions", [[10, 3]]], ["agent", "Explore", [[3, 2.5], [27, 1.8]]], ["agent", "practice-tests", [[15, 2.2], [38, 2.1]]], ["agent", "implementer", [[18, 9], [42, 4]]]];
  const col = { hook: C.hook, skill: C.skill, agent: C.agent };
  const yEnd = T + lanes.length * (RH + G);
  let y = T, s = `<defs><pattern id="tl-wait" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="${C.missBg}"/><line x1="0" y1="0" x2="0" y2="8" stroke="${C.miss}" stroke-width="2" opacity=".55"/></pattern></defs>`;
  s += `<rect x="${x(46)}" y="${T - 8}" width="${x(60) - x(46)}" height="${yEnd - T + 8}" fill="url(#tl-wait)"/><text x="${x(53)}" y="${yEnd + 16}" text-anchor="middle" fill="${C.miss}" font-size="12" font-weight="600" font-family="${C.font}">waiting on you since 22:00</text>`;
  for (const m of [0, 10, 20, 30, 40, 50, 60]) s += `<line x1="${x(m)}" x2="${x(m)}" y1="${T - 8}" y2="${yEnd}" stroke="${C.line}"/><text x="${m === 60 ? x(m) - 3 : x(m) + 3}" y="12" text-anchor="${m === 60 ? "end" : "start"}" fill="${C.muted}" font-size="11" font-family="${MONO}">${((t) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`)(21 * 60 + 14 + m)}</text>`;
  for (const [k, n, runs] of lanes) {
    s += `<text x="${L - 10}" y="${y + 11}" text-anchor="end" fill="${C.ink2}" font-size="12" font-family="${MONO}">${n}</text>`;
    for (const [a, d] of runs) s += `<rect x="${x(a)}" y="${y}" width="${Math.max(3, x(a + d) - x(a))}" height="${RH}" rx="2" fill="${col[k]}"${n === "coverage-gate.sh" ? ` stroke="${C.ink}" stroke-width="1"` : ""}/>`;
    y += RH + G;
  }
  const svg = `<svg viewBox="0 0 ${W} ${yEnd + 24}" width="${W}" height="${yEnd + 24}" style="display: block" role="img" aria-label="22 runs in session billing retries from 21:14 to 22:00, one lane per hook, skill and agent; nothing since 22:00, when it began waiting on you">${s}</svg>`;
  return card(`<div style="display: flex; gap: 10px 16px; align-items: baseline; flex-wrap: wrap">${h2("Timeline", "font-size: 18px", "tl-h")}<span style="font: 13px ${C.font}; color: ${C.muted}">The runs above, in the order they fired, one session at a time · moved here from Setup</span></div>
<div style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap"><label style="display: inline-flex; gap: 8px; align-items: center; font: 13px ${C.font}; color: ${C.muted}">Session <select style="min-height: 32px; font: 13px ${C.font}; padding: 0 8px; border: 1px solid ${C.muted}; border-radius: 8px; background: ${C.bg}; color: ${C.ink}"><option>billing retries · fix/billing-retries · 22 runs · last 22:00 · waiting</option></select></label><span style="font: 13px ${C.font}; color: ${C.ink2}">Sessions from the page's range (30 days); this one's last hour</span><span style="flex: 1"></span><div style="display: flex; gap: 14px; font: 12.5px ${C.font}; color: ${C.muted}">${[[C.hook, "Hook"], [C.skill, "Skill"], [C.agent, "Agent"]].map(([c, t]) => `<span style="display: inline-flex; gap: 6px; align-items: center"><i style="width: 10px; height: 10px; border-radius: 2px; background: ${c}"></i>${t}</span>`).join("")}</div></div>
${scroller("Timeline of the session's runs", svg)}${p("Hover or tab to a bar for what it did; click for its runs. Outlined bars are coverage-gate.sh holding a commit; the hatched span is the session waiting on you (Overview's critical #1).", C.muted, 12.5)}`, "", ' aria-labelledby="tl-h"');
}
function toolsInner() {
  return `${mergeNotice({ legacy: "setup" })}
${vhead("Practices", "Tools")}
${viewRow(VIEWS, "Tools", undefined, "Practices")}
${headline("3 tools need a look: coverage-gate.sh holds each commit up to 41 s, Explore runs on Opus, practice-requirements missed 3 tasks; 1 skill is a candidate to remove.")}
${keyNums([["Hook p95 time", "31 s", "all 3,219 hook runs, 30 days", C.line], ["Blocks", "9", "all from coverage-gate.sh", C.line], ["Skill hints followed", "56%", "9 of 16 skill hints", C.line], ["Agent runs", "235", "6 agents, 30 days", C.line]])}
<div style="display: flex; gap: 12px 18px; align-items: center; flex-wrap: wrap">${seg(["All 23", "Hooks 5", "Skills 2", "Agents 6", "Rules 3", "MCP & built-in 7"], "All", "Kind")}${seg(["Any status", "Active", "Missed 1", "Idle 1"], "Any status", "Status")}<label style="display: inline-flex; gap: 8px; align-items: center; min-height: 32px; font: 13.5px ${C.font}; color: ${C.ink2}"><input type="checkbox" style="width: 16px; height: 16px; accent-color: ${C.ok}">Only candidates to remove (1)</label></div>
${needsLook()}
${toolTables()}
${p(`Practice served: Wit's own hooks and agents know theirs; a hook or skill of your own serves the practice its name matches (coverage-gate.sh → 100% coverage), else “no practice”. “Candidate to remove” appears only when the Catalogue's scan recommends removing it. Status is Wit's usage check: active, missed or idle. A switch writes the file it lives in.`, C.muted, 13)}
${timeline()}
${rulesAndMcp()}
${workAndUsage()}`;
}

// ---------- Products and Machine ----------
function productsInner() {
  const th = (t, num) => `<th scope="col" style="padding: 9px 12px; border-bottom: 1px solid ${C.line}; text-align: ${num ? "right" : "left"}; font: 600 11px ${MONO}; text-transform: uppercase; letter-spacing: .05em; color: ${C.muted}">${t}</th>`;
  const td = (t, num, extra = "") => `<td style="padding: 10px 12px; border-bottom: 1px solid ${C.line}; text-align: ${num ? "right" : "left"}; font-variant-numeric: tabular-nums; vertical-align: top; ${extra}">${t}</td>`;
  const prods = [["Claude Code", "1,284", "212", "≈$398.20", "Opus 41% · Sonnet 52% · Haiku 7%", 94], ["Codex CLI", "64", "18", "≈$11.40", "its default model", 5], ["Cursor", "22", "9", "≈$3.20", "auto", 2]];
  const share = (v) => `<span style="display: inline-flex; gap: 8px; align-items: center"><span style="width: 90px; height: 8px; background: ${C.bg}; border: 1px solid ${C.line}; border-radius: 4px; overflow: hidden"><span style="display: block; width: ${v}%; height: 100%; background: ${C.s1}"></span></span>${v}%</span>`;
  const rank = [["Claude Code", "87%", "14%", "$1.88", "198 tasks", ""], ["Codex CLI", "79%", "22%", "$0.63", "14 tasks", ""], ["Cursor", "–", "–", "–", "6 tasks", "too few tasks to rank (needs 10)"]];
  const changes = [["18 Dec", "Claude Code updated", "corrections 16% → 13% in the 4 days since; too early to call"], ["12 Dec", "Default model changed (Sonnet)", "cost per task $2.10 → $1.88; tasks done first try unchanged"], ["10 Dec", "Codex CLI updated", "too few tasks since to compare"]];
  return `${vhead("Practices", "Products")}
${viewRow(VIEWS, "Products", undefined, "Practices")}
${headline("3 AI products on acme-api: Claude Code took 94% of the prompts and ≈$398.20 of the ≈$412.80.")}
${keyNums([["Products used", "3", "Claude Code, Codex CLI, Cursor", C.line], ["Their cost", "≈$412.80", "30 days, the same as Cost's estimate", C.line], ["Uses", "1,370", "prompts: 1,284 + 64 + 22", C.line]])}
${card(`${h2("Products", "font-size: 18px", "pp-h")}${scroller("AI products used on acme-api", `<table style="border-collapse: collapse; width: 100%; min-width: 760px; font: 13.5px ${C.font}"><caption style="${SR}">AI products used on acme-api in the last 30 days</caption><thead><tr>${th("Product")}${th("Prompts", 1)}${th("Sessions", 1)}${th("Cost", 1)}${th("Models")}${th("Share of prompts")}</tr></thead><tbody>${prods.map((r) => `<tr>${td(`<b>${r[0]}</b>`)}${td(r[1], 1)}${td(r[2], 1)}${td(r[3], 1)}${td(r[4], 0, `color: ${C.ink2}`)}${td(share(r[5]))}</tr>`).join("")}<tr>${td("<b>All</b>")}${td("<b>1,370</b>", 1)}${td("<b>239</b>", 1)}${td("<b>≈$412.80</b>", 1)}${td("")}${td("")}</tr></tbody></table>`)}`, "", ' aria-labelledby="pp-h"')}
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(440px, 1fr)); gap: 16px">
${card(`${h2("Which did better here", "font-size: 18px", "pr-h")}${p("Tasks on acme-api in the last 30 days, each product on its own tasks.", C.muted, 13)}<table style="border-collapse: collapse; width: 100%; font: 13.5px ${C.font}"><caption style="${SR}">Products ranked on this project</caption><thead><tr>${th("Product")}${th("Done first try", 1)}${th("Corrected", 1)}${th("Cost a task", 1)}${th("Tasks", 1)}</tr></thead><tbody>${rank.map((r) => `<tr>${td(`<b>${r[0]}</b>${r[5] ? `<div style="font: 12px ${C.font}; color: ${C.muted}">${r[5]}</div>` : ""}`)}${td(r[1], 1)}${td(r[2], 1)}${td(r[3], 1)}${td(r[4], 1, `color: ${C.ink2}`)}</tr>`).join("")}</tbody></table>${link(`Compare two of them over time: Improvements › Trials${icon("arrowR", 12)}`, "#improvements?pic=trials&compare=products")}`, "", ' aria-labelledby="pr-h"')}
${card(`${h2("What changed", "font-size: 18px", "pc-h")}<ol style="margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column">${changes.map(([d, t, e], i) => `<li style="display: grid; grid-template-columns: 70px minmax(0, 1fr); gap: 12px; padding: 10px 0; ${i ? `border-top: 1px solid ${C.line};` : ""} font: 13.5px/1.5 ${C.font}"><span style="font: 12.5px ${MONO}; color: ${C.muted}">${d}</span><span><b>${t}</b><br><span style="color: ${C.ink2}">${e}</span></span></li>`).join("")}</ol>`, "", ' aria-labelledby="pc-h"')}
</div>`;
}
function machineInner() {
  const th = (t, num) => `<th scope="col" style="padding: 8px 12px; border-bottom: 1px solid ${C.line}; text-align: ${num ? "right" : "left"}; font: 600 11px ${MONO}; text-transform: uppercase; letter-spacing: .05em; color: ${C.muted}">${t}</th>`;
  const td = (t, num, extra = "") => `<td style="padding: 9px 12px; border-bottom: 1px solid ${C.line}; text-align: ${num ? "right" : "left"}; font-variant-numeric: tabular-nums; ${extra}">${t}</td>`;
  const spark = (() => {
    const v = [31, 34, 29, 42, 55, 61, 48, 39, 36, 41, 44, 38, 35, 40, 38];
    const W = chartW(528, 454), H = 90, x = (i) => 8 + (i / (v.length - 1)) * (W - 16), y = (n) => H - 10 - (n / 100) * (H - 20);
    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="display: block" role="img" aria-label="CPU over the last 5 minutes, sampled every 20 s: between 29% and 61%, now 38%"><line x1="8" x2="${W - 8}" y1="${y(50)}" y2="${y(50)}" stroke="${C.line}" stroke-dasharray="3 3"/><text x="8" y="${y(50) - 22}" fill="${C.muted}" font-size="11" font-family="${MONO}">50% (dashed)</text><polyline fill="none" stroke="${C.s1}" stroke-width="2" points="${v.map((n, i) => `${x(i).toFixed(1)},${y(n).toFixed(1)}`).join(" ")}"/><circle cx="${x(v.length - 1)}" cy="${y(38)}" r="3.5" fill="${C.s1}"/></svg>`;
  })();
  // Sampled by Wit's scopes, not by named process.
  const procs = [["Tools (test runners, builds)", "22%", "1.9 GB"], ["MCP servers", "6%", "1.2 GB"], ["Claude Code", "9%", "0.8 GB"], ["Wit", "1%", "0.2 GB"], ["Hooks", "0.4%", "0.1 GB"]];
  return `${vhead("Practices", "Machine")}
${viewRow(VIEWS, "Machine", undefined, "Practices")}
${headline(`This machine has room: CPU 38%, memory 11.2 of 16 GB, 84 GB free; a test command takes 2.4 min (p50).`, false)}
${keyNums([["CPU", "38%", "refreshes every 5 s while open", C.line, "refresh"], ["Memory", "11.2 GB", "of 16 GB (70%)", C.line], ["Free disk", "84 GB", "of 500 GB", C.ok, "check"], ["Test time", "2.4 min", `p50 of test commands, ${CMDS[0][3]} runs`, C.line]])}
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(440px, 1fr)); gap: 16px">
${card(`<div style="display: flex; justify-content: space-between; gap: 10px; align-items: baseline">${h2("Live", "font-size: 18px", "ml-h")}<span style="display: inline-flex; gap: 10px; align-items: center"><span style="font: 12.5px ${MONO}; color: ${C.muted}">updated 3 s ago · every 5 s</span>${btn(`${icon("clock", 12)}Pause live updates`, "min-height: 32px", "", ' aria-pressed="false"')}</span></div>${spark}<table style="border-collapse: collapse; width: 100%; font: 13.5px ${C.font}"><caption style="text-align: left; padding: 6px 0; font: 600 13px ${C.font}">Using the most right now, by scope</caption><thead><tr>${th("Scope")}${th("CPU", 1)}${th("Memory", 1)}</tr></thead><tbody>${procs.map((r) => `<tr>${td(r[0])}${td(r[1], 1)}${td(r[2], 1)}</tr>`).join("")}</tbody></table>`, "", ' aria-labelledby="ml-h"')}
${card(`${h2("Commands", "font-size: 18px", "mc-h")}${p("How long this project's test and build commands take here: the Bash calls Claude ran in the foreground in 30 days, each sorted into test or build.", C.muted, 13)}<table style="border-collapse: collapse; width: 100%; font: 13.5px ${C.font}"><caption style="${SR}">Command times on this machine</caption><thead><tr>${th("Commands")}${th("p50", 1)}${th("p95", 1)}${th("Runs", 1)}${th("Failed", 1)}</tr></thead><tbody>${CMDS.map((r) => `<tr>${td(`<b style="font-weight: 600">${r[0]}</b>`)}${td(r[1], 1)}${td(r[2], 1)}${td(r[3], 1)}${td(r[4], 1)}</tr>`).join("")}<tr>${td("<b>All</b>")}${td("")}${td("")}${td(`<b>${CMDS.reduce((a, r) => a + r[3], 0)}</b>`, 1)}${td(`<b>${CMDS.reduce((a, r) => a + r[4], 0)}</b>`, 1)}</tr></tbody></table>${p("Code › Delivery's Local pipeline counts a different set, the commands Claude ran in the background, so the two totals differ. CI's own times are in Code › Delivery.", C.muted, 12.5)}`, "", ' aria-labelledby="mc-h"')}
</div>`;
}

// ---------- Tools on a 360 px phone: each item a card, its switch top-right ----------
function phoneTools() {
  theme("dark");
  const R = TOOL_ROWS();
  const items = [...R.Wit.slice(0, 3), ...R["This project"], R["Home folder"][0]];
  const dl = (k, v) => `<div style="min-width: 0"><dt style="font: 11.5px ${FONT}; color: ${C.muted}">${k}</dt><dd style="margin: 0; font: 600 14px ${FONT}; font-variant-numeric: tabular-nums">${v}</dd></div>`;
  const pc = ([on, name, kind, where, status, runs, p95, blocks, , serves, , ro]) => `<li style="list-style: none; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 8px">
<div style="display: flex; gap: 10px; align-items: flex-start"><div style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px"><h3 style="margin: 0; font: 650 15px ${MONO}; overflow-wrap: anywhere">${name}</h3><div style="display: flex; gap: 6px; flex-wrap: wrap; align-items: center">${kindTag(kind)}${status}</div>${where ? `<span style="font: 12px ${FONT}; color: ${C.muted}">${where}</span>` : ""}${ro ? homeStatus(on, true) : ""}</div>${ro ? "" : swPhone(on, name)}</div>
<dl style="margin: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px">${dl("Runs", runs)}${dl("p95", p95)}${dl("Blocks", blocks)}</dl>
<div style="font: 13px ${FONT}; color: ${C.ink2}"><span style="color: ${C.muted}">Serves:</span> ${serves}</div></li>`;
  // A group shows its first items; “Show all n” opens the rest in place.
  const grp = (name, id, list, n) => `<section aria-labelledby="${id}-h" style="display: flex; flex-direction: column; gap: 8px"><h2 id="${id}-h" style="margin: 6px 0 0; font: 650 16px ${FONT}">${name} <span style="font: 400 13px ${FONT}; color: ${C.muted}">${list.length < n ? `${list.length} of ${n} shown` : `${n}`}</span></h2>
<ul id="${id}" style="margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px">${list.map(pc).join("")}</ul>${list.length < n ? `<button type="button" aria-expanded="false" aria-controls="${id}" style="align-self: flex-start; min-height: 44px; display: inline-flex; gap: 6px; align-items: center; padding: 0 14px; background: ${C.surface}; border: 1px solid ${C.muted}; border-radius: 8px; color: ${C.ink}; font: 600 14px ${FONT}">${icon("chevD", 13)}Show all ${n}</button>` : ""}</section>`;
  const body = `<header style="border-bottom: 1px solid ${C.line}">
<div style="padding: 8px 10px; display: flex; gap: 8px; align-items: center"><span style="display: flex; align-items: center; gap: 6px; font: 750 16px ${FONT}"><span role="img" aria-label="Live connection" style="width: 8px; height: 8px; border-radius: 50%; background: ${C.ok}"></span>Wit</span><span style="flex: 1"></span>${phoneChip()}<button type="button" aria-label="Search or ask" style="width: 44px; height: 44px; flex: none; display: grid; place-items: center; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 8px; color: ${C.ink}">${icon("search", 15)}</button></div>
${phoneTabs("Practices", { pad: "12px 9px 10px", inset: 6 })}</header>
<main style="padding: 14px 12px 28px; display: flex; flex-direction: column; gap: 12px">
<nav aria-label="Breadcrumb" style="font: 13px ${FONT}; color: ${C.muted}"><a href="#practices" style="color: ${C.muted}">Practices</a> › <span aria-current="location" style="color: ${C.ink}">Tools</span></nav>
<h1 style="margin: 0; font: 750 26px/1.1 ${FONT}">Practices › Tools</h1>
${viewScroller("Practices", VIEWS, "Tools")}
<p style="margin: 0; font: 600 16px/1.4 ${FONT}">3 tools need a look; 1 skill is a candidate to remove.</p>
<div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px">${[["Hook p95", "31 s", "3,219 runs"], ["Blocks", "9", "coverage-gate.sh"], ["Skill hints", "56%", "9 of 16"], ["Agent runs", "235", "6 agents"]].map(([l, v, n]) => `<button type="button" style="text-align: left; background: ${C.surface}; color: ${C.ink}; border: 1px solid ${C.line}; border-radius: 10px; padding: 8px 10px; display: flex; flex-direction: column; gap: 1px"><span style="font: 12px ${FONT}; color: ${C.muted}">${l}</span><span style="font: 750 20px ${FONT}">${v}</span><span style="font: 11.5px ${FONT}; color: ${C.muted}">${n}</span></button>`).join("")}</div>
<div style="display: flex; flex-direction: column; gap: 8px">${["Kind|All 23|Hooks 5|Skills 2|Agents 6|Rules 3|MCP & built-in 7", "Status|Any|Active|Missed 1|Idle 1"].map((r) => { const [l, ...o] = r.split("|"); return `<label style="display: flex; gap: 8px; align-items: center; font: 13.5px ${FONT}; color: ${C.ink2}"><span style="width: 44px">${l}</span><select style="flex: 1; min-height: 44px; font: 14px ${FONT}; padding: 0 8px; border: 1px solid ${C.muted}; border-radius: 8px; background: ${C.surface}; color: ${C.ink}">${o.map((x) => `<option>${x}</option>`).join("")}</select></label>`; }).join("")}
<label style="display: flex; gap: 10px; align-items: center; width: 100%; min-height: 44px; box-sizing: border-box; font: 13.5px ${FONT}; color: ${C.ink2}"><input type="checkbox" style="width: 20px; height: 20px; margin: 0; accent-color: ${C.ok}">Only candidates to remove (1)</label></div>
${needsLook({ phone: true })}
${grp("Wit", "pt-wit", items.slice(0, 3), 7)}
${grp("This project", "pt-proj", items.slice(3, 7), 4)}
${grp("Home folder", "pt-home", items.slice(7), 2)}
</main>`;
  board("Phone-tools.dc.html", "Practices › Tools on a phone (360 px)", 360, "practices", body);
}

export function practicesBoards() {
  for (const [file, title, inner, row] of [["Practices", "Practices › By practice · each card with its own tools, Needs a look and the rate line", practicesInner, "practices"], ["Practices-tools", "Practices › Tools · every hook, skill, agent, rule and MCP tool (opened from an old #setup link)", toolsInner, "practices"], ["Practices-products", "Practices › Products · the AI products used here", productsInner, "practices2"], ["Practices-machine", "Practices › Machine · this machine, live", machineInner, "practices2"]]) {
    theme("dark");
    board(`${file}.dc.html`, `${title} · Classic dark`, 0, row, classic("Practices", inner()));
    theme("hybrid");
    board(`${file}-hybrid.dc.html`, `${title} · Hybrid`, 0, row, hybrid("Practices", inner()));
    if (file === "Practices-tools") phoneTools();
  }
}
