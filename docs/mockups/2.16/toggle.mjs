// Practices › By practice: the toggle panel (2.16 §8 slice 4, on 2.11.2's holdout). Switching a practice on or off first opens a
// non-modal panel under its switch: the practices it overlaps with (from data.mjs's one OVERLAPS table) and the trade-off of this change
// (measured where the holdout has figures, "not measured yet" where it doesn't), then Confirm and Cancel. Classic dark and Hybrid show
// switching 100% coverage off and Plan first on; the 360 px phone shows the first as a bottom sheet.
import { C, S, FONT, MONO, SR, theme, phoneTabs, icon, btn, pill, tag, statusDot, h2, p, secH, link, code, sw, swPhone, headline, vhead, viewRow, viewScroller, keyNums, classic, hybrid, board, phoneChip } from "./lib.mjs";
import { BRIEF, RATE, GAIN, TOOL_WAIT, GAINED, SPENT, rankOf, PRACTICE_NAMES as N, PRACTICES_ON, UNITS, NEED, HOLDOUT_EVERY, SESSIONS_30D, daysToVerdict, COV_OFF, OVERLAPS, overlapsFor } from "./data.mjs";
import { toolChip, prTag } from "./practices.mjs";

const VIEWS = ["By practice", "Tools", "Products", "Machine"];
const ev = (id) => BRIEF.find((b) => b.id === id);
const isOn = (k) => PRACTICES_ON.includes(k);
const UNIT_NAME = { sessions: "Your sessions", runs: "Subagent runs" };

/** The card's verdict pill names its unit (2.11.2): the first verdict reached, or Too early. */
function verdictPill(k, phone = false) {
  const u = UNITS[k], wrap = phone ? "white-space: normal; line-height: 1.35" : "";
  if (!u.first) return `${pill("unknown", `${icon("hourglass", 11, "currentColor", 1.8)}Too early · ${UNIT_NAME.sessions}`, wrap)}<span style="color: ${C.muted}">${u.sessions[1]} of ${NEED} ${u.judged ? "judged sessions" : "sessions"} without it</span>`;
  const warn = k === "coverage";
  const mark = warn ? statusDot("warn", 11) : icon("check", 11, "currentColor", 2);
  const [, wo, pr] = u[u.first];
  return `${pill(warn ? "warn" : "good", `${mark}${u.verdict} · ${UNIT_NAME[u.first]}`, wrap)}${u.first === "runs" ? `<span style="color: ${C.ink2}">from ${wo} subagent runs without it${pr ? ` <span style="color: ${C.muted}">(${pr} prompted, left out)</span>` : ""}</span>` : ""}`;
}
/** Both units on the card, each with its own verdict. */
function unitsLine(k, phone = false) {
  const u = UNITS[k], F = phone ? FONT : C.font;
  const part = (unit) => {
    const arr = u[unit];
    if (!arr) return `<span><b style="color: ${C.ink}; font-weight: 600">${UNIT_NAME[unit]}</b> <span style="color: ${C.muted}">not counted: SOLID keeps its judged sample</span></span>`;
    const [w, wo, pr] = arr, ok = wo >= NEED;
    return `<span style="display: inline-flex; gap: 5px; align-items: center; flex-wrap: wrap"><b style="color: ${C.ink}; font-weight: 600">${UNIT_NAME[unit]}${u.judged ? " (judged)" : ""}</b> ${w} with · ${wo} without${pr ? ` <span style="color: ${C.muted}">· ${pr} prompted, left out</span>` : ""} · ${ok ? `${icon("check", 11, C.ok, 2)}<span>Helping</span>` : `${icon("hourglass", 11, C.muted, 1.8)}<span style="color: ${C.muted}">too early (${wo} of ${NEED})</span>`}</span>`;
  };
  return `<p style="margin: 0; display: flex; flex-wrap: wrap; gap: 4px 18px; font: 13px/1.45 ${F}; color: ${C.ink2}">${part("sessions")}${part("runs")}</p>${u.claudeMd ? `<p style="margin: 0; font: 12.5px/1.45 ${F}; color: ${C.muted}">acme-api's CLAUDE.md also asks for tests first, so this measures Wit's rule on top of CLAUDE.md.</p>` : ""}`;
}

// ---------- the panel ----------
const stateChip = (x, F) => `<span style="display: inline-flex; gap: 5px; align-items: center; padding: 1px 8px; border: 1px solid ${C.line}; border-radius: 99px; font: 600 12px/1.6 ${F}; color: ${C.ink}">${N[x]} <span style="font-weight: 400; color: ${C.muted}">${isOn(x) ? "on" : "off"}</span></span>`;
const toolName = (t) => `<span style="display: inline-flex; align-items: center; padding: 1px 8px; border-radius: 5px; background: ${C.codeBg}; font: 600 12px/1.6 ${MONO}; color: ${C.ink}">${t}</span>`;
/** What switching practice k (dir "off" or "on") would change, if the next 30 days run like the last 30. [label, detail, figure, warn]. */
function tradeRows(k, dir) {
  if (k === "coverage" && dir === "off") return [
    ["Waiting", `coverage-gate.sh stops holding each commit (≈${TOOL_WAIT.coverage} h), if it is switched off too`, `≈+$${COV_OFF.waitUsd}`, false],
    ["Task time", `tasks take ${GAIN.coverage.lo}–${GAIN.coverage.hi} min longer in 30 days; midpoint ${(GAIN.coverage.lo + GAIN.coverage.hi) / 2} min × $${RATE}/h`, `≈−$${COV_OFF.lostUsd}`, true],
    ["Rework", "tasks corrected: 9% with it, 17% without; not priced", `${COV_OFF.rework[0]}% → ${COV_OFF.rework[1]}%`, true],
    ["Cost", "its tokens saved go; kept apart, never added to time", `${COV_OFF.tokens} more`, true],
    ["Net, your time", `at $${RATE}/h (default), before rework; ≈−$${COV_OFF.lostUsd} if coverage-gate.sh stays on`, `≈+$${COV_OFF.net}`, false],
  ];
  return [["Cost", "the plan's own turns, and research's tokens before it", null], ["Time", "each task stops once for your approval before its first edit", null], ["Rework", "tasks corrected, with it against without", null], ["Net, your time", `at $${RATE}/h (default)`, null]];
}
function tradeIntro(k, dir) {
  if (k === "coverage" && dir === "off") {
    const [w, wo] = UNITS.coverage.sessions, [, rwo, rpr] = UNITS.coverage.runs;
    return `Measured on your sessions: ${w} with it, ${wo} without. Subagent runs are too early (${rwo} of ${NEED} without; ${rpr} prompted, left out), so they are not measured yet.`;
  }
  return `<b style="color: ${C.ink}">Not measured yet.</b> Plan first hasn't been on in the last 30 days, so its holdout has nothing to compare. It is measured on your sessions only (it shapes how the main thread works with you, so subagent runs don't count). One session in ${HOLDOUT_EVERY} runs without it and a verdict needs ${NEED} without: about ${NEED * HOLDOUT_EVERY} sessions, about ${daysToVerdict()} days at your ${SESSIONS_30D} Claude Code sessions in 30 days.`;
}
/** The panel: non-modal under the switch on a desktop; a modal bottom sheet on a phone. Labelled by the practice's name; no aria-live. */
function panel(k, dir, { phone = false, align = "right", level = 4, caretAt = 26 } = {}) {
  const F = phone ? FONT : C.font, id = `tp-${k}`, hx = `h${phone ? 3 : level + 1}`;
  const subH = (t, hid) => `<${hx} id="${hid}" style="margin: 0; font: 600 ${phone ? 14 : 13}px ${F}; color: ${C.ink}">${t}</${hx}>`;
  const items = overlapsFor(k, dir).map((o, i) => {
    const others = o.with.filter((x) => x !== k);
    const who = `${others.map((x) => stateChip(x, F)).join("")}${o.tool ? toolName(o.tool) : ""}${o.against ? `<span style="font: 600 12px/1.6 ${F}; color: ${C.ink}">${o.against}</span>` : ""}`;
    const gate = o.id === "gate" && dir === "off" ? `<label style="display: flex; gap: 10px; align-items: center; ${phone ? "min-height: 44px;" : "min-height: 32px;"} margin-top: 4px; font: 600 13.5px ${F}; color: ${C.ink}"><input type="checkbox" checked style="width: ${phone ? 20 : 16}px; height: ${phone ? 20 : 16}px; margin: 0; flex: none; accent-color: ${C.ok}"><span>Also switch off coverage-gate.sh <span style="font-weight: 400; color: ${C.muted}">(this project's hook, in ${code(".claude/settings.json", 12)})</span></span></label>` : "";
    return `<li style="display: grid; grid-template-columns: ${phone ? "minmax(0, 1fr)" : "232px minmax(0, 1fr)"}; gap: 6px 16px; padding: 10px 0; ${i ? `border-top: 1px solid ${C.line};` : ""}"><div style="display: flex; flex-direction: column; gap: 6px; align-items: flex-start">${tag(o.kind, C.ink2, C.codeBg)}<div style="display: flex; flex-wrap: wrap; gap: 4px 6px; align-items: center">${who}</div></div>
<div style="display: flex; flex-direction: column; gap: 3px; min-width: 0">${p(o.how, C.ink, 13.5, `font-family: ${F}`)}${p(`<b style="color: ${C.ink}; font-weight: 600">Switching it ${dir}:</b> ${o[dir](k, PRACTICES_ON)}`, C.ink2, 13.5, `font-family: ${F}`)}${gate}</div></li>`;
  }).join("");
  const rows = tradeRows(k, dir).map(([l, d, fig, warn]) => `<div style="display: grid; grid-template-columns: ${phone ? "minmax(0, 1fr) auto" : "130px minmax(0, 1fr) auto"}; gap: 2px 14px; align-items: baseline; padding: 7px 0; border-top: 1px solid ${C.line}; font: 13.5px/1.45 ${F}">${phone ? `<dt style="grid-column: 1; grid-row: 1; font-weight: 600; color: ${C.ink}">${l}</dt><dd style="grid-column: 1 / -1; grid-row: 2; margin: 0; color: ${C.ink2}; font-size: 13px">${d}</dd>` : `<dt style="font-weight: 600; color: ${C.ink}">${l}</dt><dd style="margin: 0; color: ${C.ink2}">${d}</dd>`}<dd style="margin: 0; ${phone ? "grid-column: 2; grid-row: 1; " : ""}justify-self: end; display: inline-flex; gap: 6px; align-items: center; white-space: nowrap; font-variant-numeric: tabular-nums; ${fig == null ? `font-style: italic; color: ${C.muted}` : `font-weight: 700; color: ${warn ? C.part : C.ink}`}">${warn ? statusDot("warn", 12) : ""}${fig ?? "not measured yet"}</dd></div>`).join("");
  const after = k === "coverage" && dir === "off"
    ? `${p(`${statusDot("warn", 12)}<span>Practices' gain in 30 days, net: <b style="color: ${C.part}">≈−$${-COV_OFF.pageNow}</b> now, <b style="color: ${C.ink}">≈+$${COV_OFF.pageAfter}</b> with it off (TDD's ≈$${GAIN.tdd.usd} stays).</span>`, C.ink2, 13.5, `font-family: ${F}; display: flex; gap: 6px; align-items: baseline`)}
${p(`Or keep it and make coverage-gate.sh faster: ${link(`Improvements › Next, ≈$${ev("covgate").ev}/month expected (#${rankOf("covgate")})${icon("arrowR", 12)}`, ev("covgate").href, `font-size: 13.5px; font-family: ${F}; ${phone ? "min-height: 44px;" : ""}`)}`, C.ink2, 13.5, `font-family: ${F}`)}`
    : "";
  const h = phone ? 44 : 36;
  const buttons = `<div style="display: flex; ${phone ? "flex-direction: column; align-items: stretch" : "align-items: center"}; gap: 10px; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid ${C.line}">
${btn("Confirm", `min-height: ${h}px; padding: 0 18px; justify-content: center; font-family: ${F}`, "solid")}
${btn("Cancel", `min-height: ${h}px; padding: 0 18px; justify-content: center; font-family: ${F}; outline: 2px solid ${C.focus}; outline-offset: 2px`, "", ` id="${id}-cancel"`)}
<span style="font: 12.5px/1.4 ${F}; color: ${C.muted}">Focus starts on Cancel · Escape cancels · nothing changes until you confirm</span></div>`;
  const nameId = phone ? `ps-${k}-name` : `pn-${k}`;
  const head = phone
    ? `<div aria-hidden="true" style="align-self: center; width: 40px; height: 4px; border-radius: 2px; background: ${C.muted}"></div><div><h2 id="${nameId}" style="margin: 0; font: 650 17px/1.3 ${F}">${N[k]}</h2>${p(`Switch it ${dir}? First, what it overlaps with and what it would change.`, C.ink2, 13.5, `font-family: ${F}; margin-top: 2px`)}</div>`
    : `<h${level} id="${id}-h" style="margin: 0; font: 650 15px ${F}; color: ${C.ink}">Switch it ${dir}? First, what it overlaps with and what it would change.</h${level}>`;
  const caret = phone ? "" : `<span aria-hidden="true" style="position: absolute; top: -7px; ${align === "right" ? "right" : "left"}: ${caretAt}px; width: 12px; height: 12px; background: ${C.bg}; border-left: 1.5px solid ${C.focus}; border-top: 1.5px solid ${C.focus}; transform: rotate(45deg)"></span>`;
  return `<div role="dialog" id="${phone ? `ps-${k}` : id}" aria-modal="${phone}" aria-labelledby="${nameId}"${phone ? "" : ` aria-describedby="${id}-h"`} style="position: relative; box-sizing: border-box; ${phone ? "width: 100%; border-radius: 16px 16px 0 0; padding: 10px 14px 18px;" : `width: 780px; max-width: 100%; ${align === "right" ? "margin-left: auto;" : ""} border-radius: 12px; padding: 14px 18px 16px;`} background: ${C.bg}; color: ${C.ink}; border: 1.5px solid ${C.focus}; box-shadow: ${C.shadow}; display: flex; flex-direction: column; gap: 10px; font-family: ${F}">${caret}
${head}
<div style="display: flex; flex-direction: column; gap: 2px">${subH(`It overlaps with (${overlapsFor(k, dir).length})`, `${id}-ov`)}<ul aria-labelledby="${id}-ov" style="list-style: none; margin: 0; padding: 0">${items}</ul></div>
<div style="display: flex; flex-direction: column; gap: 6px; padding-top: 8px; border-top: 1px solid ${C.line}">${subH("The trade-off, if the next 30 days run like the last 30", `${id}-tr`)}${p(tradeIntro(k, dir), C.ink2, 13.5, `font-family: ${F}`)}<dl style="margin: 0">${rows}</dl>${after}</div>
${buttons}</div>`;
}

// ---------- the cards ----------
function tCard({ k, tg, resp, gist = "", tools, panelHtml = "" }) {
  const on = isOn(k), open = !!panelHtml;
  return `<article id="pr-${k}" style="background: ${on ? C.surface : "transparent"}; border: 1px ${on ? "solid" : "dashed"} ${on ? C.line : C.muted}; border-radius: 14px; padding: 16px 18px; display: flex; flex-direction: column; gap: 12px">
<div style="display: flex; gap: 14px; align-items: flex-start; justify-content: space-between"><div style="min-width: 0"><h3 style="margin: 0"><button type="button" aria-expanded="false" style="display: inline-flex; gap: 8px; align-items: center; flex-wrap: wrap; background: none; border: 0; padding: 0; color: ${C.ink}; font: 650 17px ${C.font}">${icon("chevR", 14)}<span id="pn-${k}">${N[k]}</span> ${tg}</button></h3>${p(resp, C.muted, 13.5, "margin-top: 3px; max-width: 72ch")}</div>
<div style="display: flex; gap: 10px; align-items: center"><span style="font: 13px ${C.font}; color: ${open ? C.ink : C.muted}">${on ? "on" : "off"}${open ? ` <span style="color: ${C.muted}">· until you confirm</span>` : ""}</span>${sw(on, N[k], false, ` aria-expanded="${open}" aria-controls="tp-${k}"`)}</div></div>
${panelHtml}
<div style="display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: center; font: 13.5px ${C.font}">${UNITS[k] ? verdictPill(k) : ""}${gist}</div>
${UNITS[k] ? unitsLine(k) : ""}
<div style="display: flex; flex-direction: column; gap: 6px; border-top: 1px solid ${C.line}; padding-top: 10px"><div style="font: 600 11px ${MONO}; letter-spacing: .07em; text-transform: uppercase; color: ${C.muted}">Its own tools</div><ul style="margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px">${tools}</ul></div></article>`;
}
/** An off practice in Process's row: one switch whose name is the practice; aria-expanded/aria-controls name its panel. */
const offPill = (k, open = false) => `<button type="button" role="switch" aria-checked="false" aria-expanded="${open}" aria-controls="tp-${k}" style="display: inline-flex; gap: 10px; align-items: center; min-height: 36px; padding: 0 6px 0 14px; background: transparent; border: ${open ? `1.5px solid ${C.focus}` : `1px solid ${C.muted}`}; border-radius: 99px; color: ${C.ink2}; font: 500 13.5px ${C.font}"><span id="pn-${k}">${N[k]}</span><span aria-hidden="true" style="position: relative; width: 34px; height: 20px; box-sizing: border-box; border-radius: 99px; border: 1.5px solid ${C.muted}; background: ${C.codeBg}"><span style="position: absolute; top: 2.5px; left: 2.5px; width: 12px; height: 12px; border-radius: 50%; background: ${C.muted}"></span></span></button>`;

function toggleInner() {
  // Groups are plain sections (not landmarks): "Design" would repeat the design bar's region name.
  const grp = (name, id, inner) => `<section style="display: flex; flex-direction: column; gap: 10px">${secH(name, id)}${inner}</section>`;
  const g = (k, v) => `<span><span style="color: ${C.muted}">${k}</span> <b style="font-weight: 650">${v}</b></span>`;
  const testing = grp("Testing", "tg-test", [
    tCard({ k: "tdd", tg: prTag("agent: practice-tests", 1), resp: "Write a failing test first, then the code. Measured from the order of edits and test runs in each task.",
      gist: `${g("With", "78%")} <span style="color: ${C.muted}">vs without</span> <b>41%</b>${g("Saved in 30 days", `≈$${GAIN.tdd.usd}`)} <span style="color: ${C.muted}">at $100/h (default)</span>`,
      tools: toolChip("agent", "practice-tests", "Wit", "38 runs · p95 2.2 min · model fits (Sonnet) · also carries 100% coverage") }),
    tCard({ k: "coverage", tg: prTag("agent: practice-tests", 1), resp: "Every change ships with tests covering all its requirements and all logical paths (lines and branches).",
      gist: `${g("With", "64%")} <span style="color: ${C.muted}">vs without</span> <b>22%</b>${g("Saved in 30 days", `≈$${GAIN.coverage.usd}`)}<span style="display: inline-flex; gap: 6px; align-items: center">${statusDot("warn", 12)}<span style="color: ${C.muted}">net</span> <b style="color: ${C.part}">≈−$${COV_OFF.net}</b></span>`,
      tools: toolChip("hook", "coverage-gate.sh", "This project · PreToolUse · Bash(git commit*) · matched by name", `262 runs · <b style="color: ${C.part}">p95 41 s, over its 1 s budget</b> · 9 blocks`, true),
      panelHtml: panel("coverage", "off") }),
    tCard({ k: "pyramid", tg: prTag("agent: practice-tests", 1), resp: "Mostly unit tests, fewer integration tests, fewest end-to-end. Measured on the tests each task writes or changes.",
      gist: `${pill("unknown", "Off since 2 Dec")}${g("Unit-level tests written", "71%")} <span style="color: ${C.muted}">with it off</span>`,
      tools: `<li style="list-style: none; font: 13px ${C.font}; color: ${C.muted}">None of its own: practice-rules adds its rule and practice-tests checks it once it is on.</li>` }),
  ].join(""));
  const req = grp("Requirements", "tg-req", tCard({ k: "requirements", tg: prTag("agent: practice-requirements", 1), resp: "Every requirement captured, implemented and tested before a task is called done.",
    gist: `${g("With", "81%")} <span style="color: ${C.muted}">vs without</span> <b>63%</b>${g("Saved in 30 days", "not in dollars yet")}`,
    tools: toolChip("agent", "practice-requirements", "Wit", `29 runs · p95 1.5 min · model fits (Sonnet) · <b style="color: ${C.part}">missed 3 tasks</b>`, true) }));
  const design = grp("Design", "tg-design", tCard({ k: "solid", tg: prTag("agent: practice-design", 1), resp: "Single responsibility, open/closed, Liskov, interface segregation, dependency inversion. A blind judge scores a sample of tasks.",
    tools: toolChip("agent", "practice-design", "Wit", "31 runs · p95 1.7 min · model fits (Sonnet)") + toolChip("skill", "api-conventions", "This project", "47 loads · 9 of 14 skill hints followed") }));
  const proc = grp("Process", "tg-proc", `<div style="display: flex; flex-direction: column; gap: 12px; border: 1px dashed ${C.muted}; border-radius: 12px; padding: 12px 16px; font: 13.5px ${C.font}; color: ${C.ink2}"><div role="group" aria-labelledby="tg-off" style="display: flex; flex-wrap: wrap; gap: 8px; align-items: center"><span id="tg-off" style="color: ${C.muted}">Off, switch on:</span>${offPill("plan", true)}${offPill("mockup")}${offPill("parallel")}</div>${panel("plan", "on", { align: "left", level: 3, caretAt: 190 })}</div>${p("Research first's card (on) is above these, as on the By practice board.", C.muted, 13)}`);
  // After Confirm: an illustration (not live). The page's one live region is the status line above the cards.
  const after = `<figure style="margin: 0; display: flex; flex-direction: column; gap: 8px"><figcaption style="font: 600 12px ${MONO}; letter-spacing: .08em; text-transform: uppercase; color: ${C.muted}">After Confirm (switching 100% coverage off)</figcaption>
<div style="display: flex; flex-direction: column; gap: 10px; padding: 14px 18px; border: 1px solid ${C.line}; border-radius: 12px; background: ${C.surface}">
<div style="display: flex; gap: 10px; align-items: center; padding: 9px 12px; border-radius: 8px; background: ${C.okBg}; color: ${C.ink}; font: 600 14px/1.45 ${C.font}">${icon("check", 14, C.ok, 2)}<span>100% coverage is off, and coverage-gate.sh with it. practice-tests keeps running for TDD. Switch it back on from its card.</span></div>
<div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 12px; border: 1px dashed ${C.muted}; border-radius: 10px"><span style="font: 650 15px ${C.font}">${N.coverage}</span><span style="display: inline-flex; gap: 10px; align-items: center; font: 13px ${C.font}; color: ${C.muted}">off <span aria-hidden="true" style="position: relative; display: inline-block; width: 46px; height: 26px; box-sizing: border-box; border-radius: 99px; border: 1.5px solid ${C.muted}; background: ${C.codeBg}"><span style="position: absolute; top: 2.5px; left: 2.5px; width: 18px; height: 18px; border-radius: 50%; background: ${C.muted}"></span></span></span></div>
${p("The panel closes and focus returns to the switch (aria-checked false, aria-expanded false). The line above is the page's status line (role status, above the cards): the only live region on the page, so the change is announced once. Cancel or Escape closes the panel the same way and changes nothing.", C.muted, 13)}</div></figure>`;
  const how = `<section aria-labelledby="tg-how" style="display: flex; flex-direction: column; gap: 8px">${secH("How the panel behaves", "tg-how")}<ul style="margin: 0; padding-left: 18px; font: 14px/1.6 ${C.font}; color: ${C.ink2}">
<li>It opens under the switch before the change takes effect: a non-modal panel (role dialog, aria-modal false) labelled by the practice's name. The switch has aria-expanded and aria-controls and keeps its state (aria-checked) until you confirm.</li>
<li>It names the practices it overlaps with and how, from the one ${code("OVERLAPS", 13)} table below, and states this change's trade-off from the holdout: measured figures where it has them (cost, time, rework, net at your rate), “not measured yet” where it doesn't.</li>
<li>It ends with Confirm (the primary action) and Cancel, which takes focus; Escape cancels. On a phone (under 640 px) it is a bottom sheet (the 360 px board).</li>
<li>Each card's verdict pill names its unit, Your sessions or Subagent runs (2.11.2): Requirements fully met is judged from 9 subagent runs without it; SOLID design is still too early.</li></ul></section>`;
  const table = (() => {
    const th = (t, w = "") => `<th scope="col" style="padding: 9px 10px; border-bottom: 1px solid ${C.line}; text-align: left; font: 600 11px ${MONO}; text-transform: uppercase; letter-spacing: .05em; color: ${C.muted}; ${w}">${t}</th>`;
    const td = (t, extra = "") => `<td style="padding: 9px 10px; border-bottom: 1px solid ${C.line}; vertical-align: top; ${extra}">${t}</td>`;
    const shown = (o) => (o.lead ? `switching ${N[o.lead]}, or switching another of them on` : "switching any of them");
    return `<section aria-labelledby="tg-ov" style="display: flex; flex-direction: column; gap: 8px"><div style="display: flex; gap: 12px; align-items: baseline; flex-wrap: wrap">${secH(`Where practices overlap: the OVERLAPS table (${OVERLAPS.length})`, "tg-ov")}</div>${p("The panel reads only this table, so every switch tells the same story. A row is shown when you switch one of its practices.", C.muted, 13)}
<div role="region" aria-label="The OVERLAPS table, scrolls sideways" tabindex="0" style="overflow-x: auto; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 12px"><table style="border-collapse: collapse; width: 100%; min-width: 900px; font: 13.5px/1.5 ${C.font}"><caption style="${SR}">Where practices overlap, and when the panel shows each row</caption><thead><tr>${th("Kind", "width: 170px")}${th("Practices", "width: 290px")}${th("How they overlap")}${th("Shown when", "width: 150px")}</tr></thead><tbody>
${OVERLAPS.map((o) => `<tr>${td(tag(o.kind, C.ink2, C.codeBg))}${td(`<div style="display: flex; flex-wrap: wrap; gap: 4px">${o.with.map((x) => stateChip(x, C.font)).join("")}${o.tool ? toolName(o.tool) : ""}${o.against ? `<span style="font: 600 12px/1.6 ${C.font}">${o.against}</span>` : ""}</div>`)}${td(o.how, `color: ${C.ink}`)}${td(shown(o), `color: ${C.ink2}`)}</tr>`).join("")}</tbody></table></div></section>`;
  })();
  return `${vhead("Practices", "By practice")}
${viewRow(VIEWS, "By practice", undefined, "Practices")}
${headline(`6 practices on, net ≈−$${SPENT - GAINED} of your time in 30 days: coverage-gate.sh's ${TOOL_WAIT.coverage} h of waiting outweighs what they save.`, false)}
${keyNums([["Practices on", "6 of 10", "SOLID design too early to judge", C.line], ["Practice adherence", "74%", "Good", C.ok, "check"], ["Gain in 30 days, net", `≈−$${SPENT - GAINED}`, `${statusDot("warn", 12)}<span>gained ≈$${GAINED}, spent ≈$${SPENT} waiting on coverage-gate.sh</span>`, C.part], ["Would have saved", "$18.40", "router + Sonnet, last 7 days (tokens)", C.line]])}
<p id="pr-status" role="status" style="margin: 0"></p>
${testing}${req}${design}${proc}
${after}
${how}
${table}`;
}

// ---------- the 360 px phone: the panel as a bottom sheet ----------
function phoneToggle() {
  theme("dark");
  const k = "coverage";
  const cardP = `<article style="background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 8px">
<div style="display: flex; gap: 10px; align-items: flex-start"><div style="flex: 1; min-width: 0"><h3 style="margin: 0; font: 650 15px/1.3 ${FONT}">${N[k]}</h3><span style="font: 12.5px ${FONT}; color: ${C.muted}">on · until you confirm</span></div>${swPhone(true, N[k], ` aria-expanded="true" aria-controls="ps-${k}"`)}</div>
<div style="display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; font: 13px ${FONT}">${verdictPill(k, true)}</div></article>`;
  const body = `<div style="position: relative; background: ${C.bg}">
<div inert>
<header style="border-bottom: 1px solid ${C.line}">
<div style="padding: 8px 10px; display: flex; gap: 8px; align-items: center"><span style="display: flex; align-items: center; gap: 6px; font: 750 16px ${FONT}"><span role="img" aria-label="Live connection" style="width: 8px; height: 8px; border-radius: 50%; background: ${C.ok}"></span>Wit</span><span style="flex: 1"></span>${phoneChip()}<button type="button" aria-label="Search or ask" style="width: 44px; height: 44px; flex: none; display: grid; place-items: center; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 8px; color: ${C.ink}">${icon("search", 15)}</button></div>
${phoneTabs("Practices", { pad: "12px 9px 10px", inset: 6 })}</header>
<main style="padding: 14px 12px 18px; display: flex; flex-direction: column; gap: 12px">
<nav aria-label="Breadcrumb" style="font: 13px ${FONT}; color: ${C.muted}"><a href="#practices" style="color: ${C.muted}">Practices</a> › <span aria-current="location" style="color: ${C.ink}">By practice</span></nav>
<h1 style="margin: 0; font: 750 26px/1.1 ${FONT}">Practices › By practice</h1>
${viewScroller("Practices", VIEWS, "By practice")}
<h2 style="margin: 4px 0 0; font: 600 12.5px ${MONO}; letter-spacing: .08em; text-transform: uppercase; color: ${C.muted}">Testing</h2>
${cardP}
</main></div>
<div aria-hidden="true" style="position: absolute; inset: 0; background: rgba(0,0,0,.55)"></div>
<div style="position: relative; z-index: 5; padding: 0 0 0">${panel(k, "off", { phone: true })}</div></div>`;
  board("Phone-toggle.dc.html", "Practices › By practice · switching 100% coverage off: the panel as a bottom sheet on a phone (360 px) · Classic dark", 360, "toggle", body);
}

export function toggleBoards() {
  theme("dark");
  board("Practices-toggle.dc.html", "Practices › By practice · switching a practice off (100% coverage) and on (Plan first): overlaps, trade-off, Confirm or Cancel · Classic dark", 0, "toggle", classic("Practices", toggleInner()));
  theme("hybrid");
  board("Practices-toggle-hybrid.dc.html", "Practices › By practice · the toggle panel, off and on · Hybrid", 0, "toggle", hybrid("Practices", toggleInner()));
  phoneToggle();
}
