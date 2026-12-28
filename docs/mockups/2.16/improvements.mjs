// Improvements: Next (one ranked list, a row opened), Trials, Guardrails and Catalogue (Classic dark and Hybrid), and Next on a 360 px phone.
import { C, S, FONT, MONO, SR, theme, phoneTabs, icon, btn, seg, pill, tag, statusDot, BAND_WORD, card, h2, h3, p, eyebrow, link, code, scroller, keyNums, headline, vhead, viewRow, viewLinks, classic, hybrid, board, TABS, chip, phoneChip, viewScroller } from "./lib.mjs";
import { BRIEF, KEEP, D, pct, rankOf, worthLine, sureText, oddsText, keepText, practiceSaveText, COVERAGE, HEAD, GUARDS, atReport, REPORT_SHA } from "./data.mjs";
import { VALUE_SUB } from "./overview.mjs";

const VIEWS = ["Next", "Trials", "Guardrails", "Catalogue"];
const ITEMS = BRIEF.filter((b) => b.tab === "Improvements");
const KIND = () => ({ Fix: [C.runBg, C.run], Try: [C.skillBg, C.skill], Switch: [C.hookBg, C.hook], Keep: [C.okBg, C.ok], Drop: [C.partBg, C.part], Action: [C.agentBg, C.agent] });
const kindChip = (k) => `<span style="display: inline-block; min-width: 54px; text-align: center; font: 700 11.5px ${MONO}; text-transform: uppercase; letter-spacing: .06em; padding: 3px 8px; border-radius: 6px; background: ${KIND()[k][0]}; color: ${KIND()[k][1]}">${k}</span>`;
// Each View's own key numbers.
const NUMS = () => [["Minutes a week to win back", `${D.minutesWeek} min`, `74 CI (if you wait on each run) + 36 waiting on coverage-gate.sh · ≈${Math.round((74 + 36) * 0.5)} expected`, C.line], ["Value a month", D.valueMonth, VALUE_SUB, C.line], ["Trials running", "1", "ast-grep MCP, day 4 of 14", C.line, "", "#improvements?pic=trials"], ["Guardrails", "Holding", `${GUARDS.length} of ${GUARDS.length} at ${atReport()}`, C.ok, "check", "#improvements?pic=guardrails"]];
const TRIAL_NUMS = () => [["Running", "1", "ast-grep MCP, day 4 of 14", C.run, "play"], ["Finished", "kept 1 · reverted 1", "context7 MCP kept · prettier hook reverted", C.line], ["Sessions since", "3 of 5", "needed on each side before a verdict (MIN_SESSIONS)", C.line]];
// Guardrails are checked once: the latest test report against the one before, and HEAD's own diff (wit_briefing passes it, memoised
// per sha). No result is kept per commit. Held back shows only when backlog().held is non-empty; today's rules never fill it, so the
// third tile is the last trial's verdict instead.
const GUARD_NUMS = () => [["Holding", `${GUARDS.length} of ${GUARDS.length}`, `at ${atReport()}`, C.ok, "check"], ["Last trial's verdict", "Kept", "context7 MCP, 10 Dec · docs lookups 4 calls → 1", C.line, "", "#improvements?pic=trials"], ["Lines covered", COVERAGE.lines, "the latest report, held from the one before", C.line]];
const expected = (it) => (it.ev ? `≈$${it.ev}` : `<span style="font: 600 13.5px ${C.font}; color: ${C.ink2}">${it.unpriced[0]}</span>`);
const worthCell = (it) => (it.ev ? it.worth : `<span style="color: ${C.muted}">${it.unpriced[1]}</span>`);
const sureCell = (it) => (it.confUnknown ? `<span style="font: 650 13.5px ${C.font}">odds unknown</span><span style="display: block; font: 12px ${C.font}; color: ${C.muted}">counted as ${pct(it.conf)}</span>` : `<span style="font: 650 14px ${C.font}">${pct(it.conf)}</span>${it.grade ? `<span style="display: block; font: 12px ${C.font}; color: ${C.muted}">${it.grade} · ${it.gradeWord}</span>` : ""}`);

/** The opened row: Discover's decision card, with one “Sure” and one “Effort · undo”. */
function decisionCard(it) {
  const fact = (k, v, sub = "") => `<div style="border: 1px solid ${C.line}; border-radius: 8px; padding: 8px 12px; background: ${C.surface}; min-width: 0"><dt style="font: 12px ${C.font}; color: ${C.muted}">${k}</dt><dd style="margin: 0; font: 650 15px ${C.font}">${v}</dd>${sub ? `<dd style="margin: 0; font: 12px ${C.font}; color: ${C.muted}">${sub}</dd>` : ""}</div>`;
  return `<div id="nx-card-${it.id}" style="grid-column: 1 / -1; margin: 4px 0 4px 48px; background: ${C.surface}; border: 1px solid ${C.line}; border-left: 4px solid ${C.skill}; border-radius: 12px; padding: 16px 20px; display: flex; flex-direction: column; gap: 12px">
<p style="margin: 0; font: 12.5px ${C.font}; color: ${C.muted}">typescript-language-server · MCP server · its evidence is in ${link("Improvements › Catalogue", it.evidence[1], "font-size: 12.5px")}</p>
${p("Claude read 1,140 files this month to find where a function or type is defined. A language server answers “go to definition” and “find references” directly, without reading whole files.", C.ink2, 14.5)}
<dl style="margin: 0; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px">${fact("Expected a month", "not priced", "ranks after priced rows, by grade")}${fact("Worth if it works", "value unknown", "until trialled: a trial measures it")}${fact("Sure", "40%", "C · widely used, not tried here")}${fact("Effort · undo", "a minute", "one MCP entry · remove it to undo")}</dl>
<div style="display: flex; flex-direction: column; gap: 6px; border-top: 1px solid ${C.line}; padding-top: 10px">${eyebrow("Evidence")}
<ul style="margin: 0; padding-left: 18px; font: 13.5px/1.6 ${C.font}; color: ${C.ink2}"><li><b>Need it meets:</b> “A language server”: TypeScript read without one (312 .ts files); 1,140 of this month's 4,812 reads were looking for a definition.</li><li><b>Grade C, widely used:</b> 41k weekly downloads and in use on 3 TypeScript projects on this machine; a 14-day trial here would raise it to B and give it a value.</li></ul></div>
<details style="border-top: 1px solid ${C.line}; padding-top: 8px"><summary style="display: inline-flex; gap: 6px; align-items: center; min-height: 32px; font: 600 13.5px ${C.font}; color: ${C.ink2}; cursor: pointer">${icon("chevR", 12)}How to do it, and how to undo it</summary></details>
<div style="display: flex; gap: 10px; align-items: center; flex-wrap: wrap">${btn(`${icon("play", 12, "currentColor", 1.6)}Start a 14-day trial`, "min-height: 36px; padding: 0 16px", "solid")}${btn("Dismiss", "min-height: 36px; background: transparent")}<span style="font: 13px ${C.font}; color: ${C.muted}">You install it; Wit compares your sessions before and since (Trials) and says keep, revert or inconclusive.</span></div></div>`;
}
/** The ranked list: an ordered list of items, each an h3, a dl of its four figures, and a disclosure button. */
function nextList() {
  const cols = "30px 70px minmax(0, 1fr) 104px 100px 112px 150px 34px";
  const head = `<div aria-hidden="true" style="display: grid; grid-template-columns: ${cols}; gap: 12px; align-items: end; padding: 0 16px 8px; font: 600 11px ${MONO}; text-transform: uppercase; letter-spacing: .05em; color: ${C.muted}"><span>#</span><span>Kind</span><span>Change</span><span style="text-align: right">Expected a month</span><span style="text-align: right">Worth if it works</span><span>Sure</span><span>Effort · undo</span><span></span></div>`;
  const row = (it, i, open = false) => `<li style="display: grid; grid-template-columns: ${cols}; gap: 12px; align-items: center; padding: 13px 16px; ${i ? `border-top: 1px solid ${C.line};` : ""} ${open ? `background: ${C.bg};` : ""}">
<span aria-hidden="true" style="font: 750 18px ${C.font}; color: ${C.muted}">${rankOf(it.id)}</span><span>${kindChip(it.kind)}</span>
<div style="min-width: 0; display: flex; flex-direction: column; gap: 2px"><h3 id="nx-${it.id}" style="margin: 0; font: 650 15px/1.35 ${C.font}"><span style="${SR}">${rankOf(it.id)}. </span>${it.title}</h3><span style="font: 12.5px ${C.font}; color: ${C.muted}">evidence: ${link(it.evidence[0], it.evidence[1], "font: 500 12.5px " + C.font)}${it.id === "drop" ? " · also the unused-skills rule, shown once" : ""}${it.target ? ` · worth ${it.worth} ${it.target}` : ""}${it.apply ? ` · ${btn("Apply…", "min-height: 28px; font-size: 12.5px; margin-left: 4px", "", ` aria-describedby="nx-${it.id}"`)}` : ""}</span></div>
<dl style="grid-column: 4 / 8; display: grid; grid-template-columns: subgrid; align-items: center; margin: 0">
<div style="text-align: right"><dt style="${SR}">Expected a month</dt><dd style="margin: 0; font: 750 18px ${C.font}; font-variant-numeric: tabular-nums">${expected(it)}</dd></div>
<div style="text-align: right"><dt style="${SR}">Worth if it works</dt><dd style="margin: 0; font: 13px ${C.font}; color: ${C.ink2}; font-variant-numeric: tabular-nums">${worthCell(it)}</dd></div>
<div><dt style="${SR}">Sure</dt><dd style="margin: 0">${sureCell(it)}</dd></div>
<div><dt style="${SR}">Effort · undo</dt><dd style="margin: 0; font: 13px/1.4 ${C.font}; color: ${C.ink2}">${it.effort} · ${it.undo}</dd></div></dl>
<button type="button" aria-expanded="${open}" aria-controls="nx-card-${it.id}" aria-label="Details: ${it.title}" style="width: 34px; height: 34px; display: grid; place-items: center; background: none; border: 1px solid ${C.muted}; border-radius: 6px; color: ${C.ink}">${icon(open ? "chevU" : "chevD", 13)}</button>
${open ? decisionCard(it) : `<div id="nx-card-${it.id}" hidden></div>`}</li>`;
  const list = `<div style="min-width: 940px"><h2 id="nx-all" style="${SR}">Every next step, ranked</h2>${head}<ol role="list" aria-labelledby="nx-all" style="list-style: none; margin: 0; padding: 0; border-top: 1px solid ${C.line}">${ITEMS.map((it, i) => row(it, i, it.id === "lsp")).join("")}</ol></div>`;
  const keep = `<section aria-labelledby="nx-keep" style="display: flex; flex-direction: column; gap: 8px"><h2 id="nx-keep" style="margin: 0; font: 650 16px ${C.display}">Already earning <span style="font: 400 13.5px ${C.font}; color: ${C.muted}">not changes, so not counted in the value a month</span></h2>
<ul role="list" style="list-style: none; margin: 0; padding: 12px 16px; border: 1px dashed ${C.muted}; border-radius: 12px; display: flex; flex-direction: column; gap: 10px"><li id="keep-context7" style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap">${kindChip("Keep")}<h3 style="margin: 0; font: 650 15px ${C.font}">${KEEP.title}</h3><span style="font: 13.5px ${C.font}; color: ${C.ink2}"><b style="color: ${C.ink}">≈$${KEEP.ev}/month in tokens</b> · ${KEEP.grade}, ${KEEP.gradeWord} · worth ${KEEP.worth} × 70%</span><span style="flex-basis: 100%; font: 12.5px ${C.font}; color: ${C.muted}">${KEEP.why} Discover keeps a tool that arrived in the range; a practice is not a Discover tool.</span></li>
<li style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap; padding-top: 10px; border-top: 1px solid ${C.line}">${tag("Practice", C.ink2)}<h3 style="margin: 0; font: 650 15px ${C.font}">TDD</h3><span style="font: 13.5px ${C.font}; color: ${C.ink2}"><b style="color: ${C.ink}">${practiceSaveText}</b>, your time at $100/h · ${link(`Practices › TDD${icon("arrowR", 12)}`, "#practices?pic=cards&item=tdd", "font-size: 13.5px; display: inline-flex")}</span><span style="flex-basis: 100%; font: 12.5px ${C.font}; color: ${C.muted}">Neither is a change, so neither is counted in the value a month.</span></li></ul></section>`;
  return `${scroller("Every next step, ranked", list, `background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 12px; padding-top: 12px`)}${keep}`;
}
const CRIT = BRIEF.filter((b) => b.tier === 1);
/** The briefing's critical items, pinned above Next's list: they come first, and they aren't changes. */
const critGo = (b, phone) => link(`${b.id === "waiting" ? "Open" : "Code › Delivery"}${icon("arrowR", 12)}`, b.id === "waiting" ? "#overview?focus=status" : b.href, `font-size: inherit; display: inline-flex; align-items: center; vertical-align: middle; ${phone ? "min-height: 44px;" : ""}`, b.id === "waiting" ? ' aria-label="Open the waiting session"' : ' aria-label="CI on main in Code › Delivery"');
const critLine = (phone = false) => phone
  ? `<section aria-labelledby="crit-h" style="padding: 8px 12px; background: ${C.missBg}; border: 1px solid ${C.line}; border-left: 4px solid ${C.miss}; border-radius: 10px; font: 13.5px/1.45 ${C.font}; color: ${C.ink}"><h2 id="crit-h" style="margin: 0; display: flex; gap: 8px; align-items: center; font: 700 14px ${C.font}">${icon("alert", 15, C.miss)}${CRIT.length} critical first, not changes</h2><ul style="list-style: none; margin: 0; padding: 0">${CRIT.map((b) => `<li style="display: flex; justify-content: space-between; align-items: center; gap: 10px; border-top: 1px solid ${C.line}"><span>${b.short}</span>${critGo(b, true)}</li>`).join("")}</ul></section>`
  : `<p style="margin: 0; padding: 10px 16px; background: ${C.missBg}; border: 1px solid ${C.line}; border-left: 4px solid ${C.miss}; border-radius: 10px; font: 14px/1.5 ${C.font}; color: ${C.ink}"><span style="display: inline-block; vertical-align: -2px; margin-right: 8px">${icon("alert", 15, C.miss)}</span><b>${CRIT.length} critical first, not changes:</b> ${CRIT.map((b) => `<span style="white-space: nowrap">${b.short}</span> (${critGo(b, false)})`).join(" · ")}</p>`;
/** Next numbers its rows by briefing rank (3, 4, 5, 9, 10, 11); the ranks it skips are critical (above) or flagged, not changes. */
const FLAGGED_RANKS = BRIEF.map((b, i) => [b, i + 1]).filter(([b]) => b.tier === 2 && b.tab !== "Improvements").map(([, r]) => r);
const flaggedNote = (phone = false) => `<p style="margin: 0; font: ${phone ? 13 : 13.5}px/1.45 ${C.font}; color: ${C.ink2}">Rows carry their rank in Overview's briefing. #${FLAGGED_RANKS[0]}–#${FLAGGED_RANKS[FLAGGED_RANKS.length - 1]} are flagged, not changes (${link("Overview", "#overview?focus=also-flagged", `font-size: ${phone ? 13 : 13.5}px; display: inline${phone ? "-flex; min-height: 44px" : ""}`)}).</p>`;
const NEXT_HEAD = `After the ${CRIT.length} critical items, start with “${BRIEF[2].title}” (≈$${BRIEF[2].ev}/month expected, ${BRIEF[2].wait}); ${D.changes} changes, the ${D.priced} priced worth ${D.valueMonth}/month expected.`;
function nextInner() {
  return `${vhead("Improvements", "Next")}
${viewRow(VIEWS, "Next", undefined, "Improvements")}
${headline(NEXT_HEAD)}
${keyNums(NUMS())}
${critLine()}
${flaggedNote()}
<div style="display: flex; gap: 10px 16px; align-items: center; flex-wrap: wrap">${seg([`All ${D.changes}`, "Fix 2", "Action 2", "Try 1", "Switch 0", "Drop 1"], "All", "Kind")}<span style="flex: 1"></span><span style="display: inline-flex; gap: 8px; align-items: center; font: 13.5px ${C.font}; color: ${C.ink2}">${icon("dollar", 14, C.part)}Minutes are turned into dollars at $100/h, the default. ${link("Set your rate in Practices", "#practices?pic=cards&focus=rates")}</span></div>
${nextList()}
${p("Ranked by the briefing's impact: anything critical first (2 critical, shown above), then priced rows by expected dollars a month (worth × sure; an action's dollars a week × 4.33), then rows with no dollar value by grade or confidence (A 0.9 · B 0.7 · C 0.4 · D 0.2; a missing confidence counts as 50% and says “odds unknown”). A range's expected value is its midpoint × confidence. CI minutes count as your time only if you wait on each run, and the row's basis says so. Unpriced rows are never summed; an improvement that is also a Catalogue removal is one row, the Drop. Dollars a month come from each source's own window, whatever the page's range: Improvements' rules 7 days (CI's stages included), actions 14 days, the Catalogue 30 days. Each source keeps its own score for its own order: the backlog's score here, the Catalogue's grade then value in “Catalogue's value”.", C.muted, 13)}`;
}

// ---------- Trials (and compare.*), Guardrails, Catalogue ----------
const th = (t, num) => `<th scope="col" style="padding: 8px 12px; border-bottom: 1px solid ${C.line}; text-align: ${num ? "right" : "left"}; font: 600 11px ${MONO}; text-transform: uppercase; letter-spacing: .05em; color: ${C.muted}">${t}</th>`;
const td = (t, num, extra = "") => `<td style="padding: 9px 12px; border-bottom: 1px solid ${C.line}; text-align: ${num ? "right" : "left"}; font-variant-numeric: tabular-nums; vertical-align: top; ${extra}">${t}</td>`;
function trialsInner() {
  const cmp = [["Files read a task", "38", "27", "−29%", "−58% to +4%", "unknown"], ["Tokens a task", "182k", "168k", "−8%", "−31% to +19%", "unknown"], ["Corrected", "14%", "11%", "−3 pts", "−17 to +11 pts", "unknown"]];
  return `${vhead("Improvements", "Trials")}
${viewRow(VIEWS, "Trials", undefined, "Improvements")}
${headline("1 trial running: ast-grep MCP, day 4 of 14, with 3 of the 5 sessions a verdict needs; so far it reads fewer files, but no change is clear yet.")}
${keyNums(TRIAL_NUMS())}
${card(`<div style="display: flex; gap: 10px; align-items: center; flex-wrap: wrap">${kindChip("Try")}${h2("ast-grep MCP", "font-size: 19px", "tr-run")}${pill("run", "Running · day 4 of 14")}<span style="font: 12.5px ${C.font}; color: ${C.muted}">started 18 Dec from Improvements › Next</span></div>
${p("Before: the 30 sessions before 18 Dec. Since: the 3 sessions since. The rows are the trial's comparison so far, which Wit shows while it runs; each change has a 90% interval, and a verdict needs 5 sessions on each side and an interval that clears zero.", C.muted, 13)}
${scroller("Before and since, ast-grep MCP", `<table style="border-collapse: collapse; width: 100%; min-width: 700px; font: 13.5px ${C.font}"><caption style="${SR}">ast-grep MCP: before and since</caption><thead><tr>${th("Measure")}${th("Before", 1)}${th("Since", 1)}${th("Change", 1)}${th("90% interval", 1)}${th("Reads as")}</tr></thead><tbody>${cmp.map((r) => `<tr>${td(`<b style="font-weight: 600">${r[0]}</b>`)}${td(r[1], 1)}${td(r[2], 1)}${td(r[3], 1)}${td(r[4], 1, `color: ${C.ink2}`)}${td(pill(r[5], r[5] === "good" ? "better" : "not yet clear"))}</tr>`).join("")}</tbody></table>`)}
<p style="margin: 0; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; font: 14px ${C.font}"><b>Verdict so far:</b> none yet: 2 more sessions since, then Wit compares. ${btn("Keep it now")}${btn("Revert")}${btn("Stop the trial", "background: transparent")}</p>`, "", ' aria-labelledby="tr-run"')}
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(440px, 1fr)); gap: 16px">
${card(`${h2("Finished trials", "font-size: 18px", "tr-done")}<ul style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column">${[["context7 MCP", "Kept, 10 Dec", "good", "docs lookups answered in 1 call instead of 4; trialled from 26 Nov"], ["prettier pre-commit hook", "Reverted, 2 Nov", "bad", "+4 s a commit, no fewer lint fixes"]].map(([n, v, s, e], i) => `<li style="display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; padding: 10px 0; ${i ? `border-top: 1px solid ${C.line};` : ""}"><b style="font: 600 14px ${C.font}">${n}</b>${pill(s, v)}<span style="grid-column: 1 / -1; font: 13px ${C.font}; color: ${C.ink2}">${e}</span></li>`).join("")}</ul>`, "", ' aria-labelledby="tr-done"')}
${card(`${h2("Compare anything", "font-size: 18px", "tr-cmp")}${p(`Two AI products, a tool with and without, or the sessions before and after a change, per prompt and per commit. Each comparison gives a change, its 90% interval and a verdict, as the trial above does.`, C.ink2, 13.5)}<div style="display: flex; gap: 10px; flex-wrap: wrap">${btn("Compare two products…")}${btn("With and without a tool…")}${btn("Before and after…")}</div>`, "", ' aria-labelledby="tr-cmp"')}
</div>`;
}
/** The red line Next pins, for the one critical item guardrails don't check: CI on main. */
const ciPinned = () => `<p style="margin: 0; padding: 10px 16px; background: ${C.missBg}; border: 1px solid ${C.line}; border-left: 4px solid ${C.miss}; border-radius: 10px; font: 14px/1.5 ${C.font}; color: ${C.ink}"><span style="display: inline-block; vertical-align: -2px; margin-right: 8px">${icon("alert", 15, C.miss)}</span><b>CI on main fails since ${code("c4e91a2", 13)}</b> (${critGo(BRIEF.find((b) => b.id === "cimain"), false)}): critical #${rankOf("cimain")} in Overview's briefing; 3 tests fail locally at c4e91a2, which no guardrail checks.</p>`;
function guardrailsInner() {
  // The real results (guardrails.ts): coverage.lines, coverage.branches, tests.count, and one tests.not-weakened for HEAD's diff.
  const tip = (id, i) => `<span style="position: relative; display: inline-flex"><button type="button" aria-describedby="gt-${i}" aria-label="About this rule" style="display: inline-grid; place-items: center; width: 24px; height: 24px; padding: 0; background: none; border: 0; color: ${C.muted}">${icon("info", 13)}</button><span role="tooltip" id="gt-${i}" style="${SR}">Rule id ${id}, as guardrails.ts and the Glossary name it</span></span>`;
  return `${vhead("Improvements", "Guardrails")}
${viewRow(VIEWS, "Guardrails", undefined, "Improvements")}
${headline(`Coverage and test count hold at ${REPORT_SHA}; CI on main is failing, which guardrails don't check.`)}
${ciPinned()}
${keyNums(GUARD_NUMS())}
${card(`<div style="display: flex; gap: 10px 16px; align-items: baseline; flex-wrap: wrap">${h2("Guardrails", "font-size: 18px", "gr-h")}<span style="font: 13px ${C.font}; color: ${C.muted}">Checked once, at ${code(REPORT_SHA, 12.5)}, the latest test report's commit${REPORT_SHA === HEAD ? " (HEAD)" : ""}: that report against the one before, and HEAD's own diff</span></div><ul role="list" style="list-style: none; margin: 0; padding: 0">${GUARDS.map(([n, id, d], i) => `<li style="display: grid; grid-template-columns: 18px minmax(0, 1fr) auto; gap: 12px; align-items: center; padding: 11px 0; ${i ? `border-top: 1px solid ${C.line};` : ""}">${statusDot("good")}<span><b style="font: 600 14.5px ${C.font}">${n}</b>${tip(id, i)}<br><span style="font: 13px ${C.font}; color: ${C.ink2}">${d}</span></span>${pill("good", `holds at ${REPORT_SHA}`)}</li>`).join("")}</ul>${p("A guardrail broken at the latest report is critical in Overview's briefing (rule 3 of 5). Wit keeps no result per commit, so it can't say which earlier change broke one. “Tests not weakened” is one check of HEAD's diff: no skip or only added, and no assertion removed.", C.muted, 13)}`, "", ' aria-labelledby="gr-h"')}
${p("Held back appears here only when the small-batch rule keeps an improvement out of Next (more than 200 changed lines, or no hypothesis or target metric). None is held back now.", C.muted, 13)}`;
}
function catalogueInner() {
  const needs = [["A language server", "unmet", "bad", "TypeScript read without one (312 .ts files)", "Try typescript-language-server: in Next"], ["Structural search", "in trial", "run", "ast-grep MCP, day 4 of 14", "Trials"], ["Docs lookup", "met", "good", "context7 MCP, kept 10 Dec", "Keep: in Next"], ["Browser testing", "met", "good", "playwright MCP, 64 calls", ""], ["Changelog", "met, unused", "warn", "changelog-writer: 0 loads in 30 days", "Drop: in Next"]];
  return `${vhead("Improvements", "Catalogue")}
${viewRow(VIEWS, "Catalogue", undefined, "Improvements")}
${headline("5 needs, 1 unmet: a language server; trying typescript-language-server would meet it, and the trial would give it a value.")}
${keyNums([["Catalogue's value", "Not priced", "its 2 changes, a Try and a Drop, have no dollar value yet", C.line], ["Needs", "5", "1 unmet, 1 in trial", C.part, "alert"], ["Last scan", "2 h ago", "214 candidates, 3 new", C.line], ["Benchmarks", "19 Dec", "last round, 12 tasks an arm", C.line]])}
${card(`${h2("What this project needs", "font-size: 18px", "ct-needs")}${scroller("Needs and how they are met", `<table style="border-collapse: collapse; width: 100%; min-width: 760px; font: 13.5px ${C.font}"><caption style="${SR}">Needs and how they are met</caption><thead><tr>${th("Need")}${th("Status")}${th("How")}${th("Next step")}</tr></thead><tbody>${needs.map((r) => `<tr>${td(`<b style="font-weight: 600">${r[0]}</b>`)}${td(pill(r[2], r[1]))}${td(r[3], 0, `color: ${C.ink2}`)}${td(r[4] ? link(r[4], r[4].startsWith("Trials") ? "#improvements?pic=trials" : r[4].startsWith("Keep") ? KEEP.href : "#improvements?pic=next", "font-size: 13px") : `<span style="color: ${C.muted}">–</span>`)}</tr>`).join("")}</tbody></table>`)}`, "", ' aria-labelledby="ct-needs"')}
<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(440px, 1fr)); gap: 16px">
${card(`${h2("Scan", "font-size: 18px", "ct-scan")}${p("Wit scans the MCP registry, npm and this machine's other projects for tools that meet a need. Last scan 2 h ago: 214 candidates read, 3 new since last week, none better than what you have.", C.ink2, 13.5)}<div style="display: flex; gap: 10px; align-items: center">${btn(`${icon("refresh", 13)}Scan now`)}<span style="font: 12.5px ${C.font}; color: ${C.muted}">reads only; spends no tokens</span></div>`, "", ' aria-labelledby="ct-scan"')}
${card(`${h2("Benchmarks", "font-size: 18px", "ct-bench")}${p("Last round 19 Dec: arm A (Wit's hooks on) against arm B (off), 12 tasks each.", C.muted, 13)}<table style="border-collapse: collapse; width: 100%; font: 13.5px ${C.font}"><caption style="${SR}">Benchmark round of 19 Dec</caption><thead><tr>${th("Measure")}${th("A: on", 1)}${th("B: off", 1)}</tr></thead><tbody><tr>${td("Tasks passed")}${td("11 of 12", 1)}${td("10 of 12", 1)}</tr><tr>${td("Tokens a task")}${td("168k", 1)}${td("191k", 1)}</tr><tr>${td("Round cost")}<td colspan="2" style="padding: 9px 12px; border-bottom: 1px solid ${C.line}; text-align: right">$0.63 (98k tokens): Wit judging both arms</td></tr></tbody></table>${p("The round cost is Wit's own judging, counted in the top bar's Benchmarks part; the tasks' own tokens (12 × 168k and 12 × 191k) are in Cost.", C.muted, 12.5)}`, "", ' aria-labelledby="ct-bench"')}
</div>`;
}

// ---------- Next on a 360 px phone: each row a card ----------
function phoneNext() {
  theme("dark");
  const pc = (it, i) => `<li style="list-style: none; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 6px">
<div style="display: flex; gap: 8px; align-items: center"><b aria-hidden="true" style="font: 750 16px ${FONT}; color: ${C.muted}">${rankOf(it.id)}</b>${kindChip(it.kind)}</div>
<h3 id="pn-${it.id}" style="margin: 0; font: 650 15px/1.35 ${FONT}"><span style="${SR}">${rankOf(it.id)}. </span>${it.title}</h3>
<p style="margin: 0; font: 13.5px/1.45 ${FONT}; color: ${C.ink2}">${it.ev ? `<b style="font: 750 16px ${FONT}; color: ${C.ink}">≈$${it.ev} a month</b>${it.wait ? `, ${it.wait}` : ""} · ${oddsText(it)} · ${it.effort}` : `<b style="color: ${C.ink}">${it.unpriced[0]}</b> ${it.unpriced[1]} · ${pct(it.conf)} sure · ${it.effort}`}</p>
${it.ev ? `<p style="margin: 0; font: 12.5px ${FONT}; color: ${C.muted}">worth ${it.worth} if it works, unweighted</p>` : ""}
<div style="display: flex; gap: 10px; align-items: center; flex-wrap: wrap">${it.apply ? btn("Apply…", "min-height: 44px; padding: 0 16px", "solid", ` aria-describedby="pn-${it.id}"`) : ""}<button type="button" aria-expanded="false" aria-controls="pn-card-${it.id}" aria-describedby="pn-${it.id}" style="min-height: 44px; display: inline-flex; gap: 6px; align-items: center; padding: 0 2px; background: none; border: 0; color: ${C.focus}; font: 600 14px ${FONT}">${icon("chevD", 13)}Details</button></div><div id="pn-card-${it.id}" hidden></div></li>`;
  const body = `<header style="border-bottom: 1px solid ${C.line}">
<div style="padding: 8px 10px; display: flex; gap: 8px; align-items: center"><span style="display: flex; align-items: center; gap: 6px; font: 750 16px ${FONT}"><span role="img" aria-label="Live connection" style="width: 8px; height: 8px; border-radius: 50%; background: ${C.ok}"></span>Wit</span><span style="flex: 1"></span>${phoneChip()}<button type="button" aria-label="Search or ask" style="width: 44px; height: 44px; flex: none; display: grid; place-items: center; background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 8px; color: ${C.ink}">${icon("search", 15)}</button></div>
${phoneTabs("Improvements", { scroll: 145, fadeLeft: true, pad: "12px 9px 10px", inset: 6 })}</header>
<main style="padding: 14px 12px 28px; display: flex; flex-direction: column; gap: 12px">
<nav aria-label="Breadcrumb" style="font: 13px ${FONT}; color: ${C.muted}"><a href="#improvements" style="color: ${C.muted}">Improvements</a> › <span aria-current="location" style="color: ${C.ink}">Next</span></nav>
<h1 style="margin: 0; font: 750 26px/1.1 ${FONT}">Improvements › Next</h1>
${viewScroller("Improvements", VIEWS, "Next")}
<p style="margin: 0; font: 600 16px/1.4 ${FONT}">After the ${CRIT.length} critical items, start with “${BRIEF[2].title}” (≈$${BRIEF[2].ev}/month expected, ${BRIEF[2].wait}).</p>
${critLine(true)}
${flaggedNote(true)}
<p style="margin: 0; font: 13px ${FONT}; color: ${C.muted}">Dollars at $100/h, the default · ${link("set yours", "#practices?pic=cards&focus=rates", "font-size: 13px")}</p>
<label style="display: flex; gap: 8px; align-items: center; font: 13.5px ${FONT}; color: ${C.ink2}"><span style="width: 44px">Kind</span><select style="flex: 1; min-height: 44px; font: 14px ${FONT}; padding: 0 8px; border: 1px solid ${C.muted}; border-radius: 8px; background: ${C.surface}; color: ${C.ink}">${[`All ${D.changes}`, "Fix 2", "Action 2", "Try 1", "Switch 0", "Drop 1"].map((x) => `<option>${x}</option>`).join("")}</select></label>
<h2 id="pn-all" style="${SR}">Every next step, ranked</h2>
<ol role="list" aria-labelledby="pn-all" style="margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px">${ITEMS.map(pc).join("")}</ol>
<p style="margin: 0; padding: 10px 12px; border: 1px dashed ${C.muted}; border-radius: 10px; font: 13.5px/1.45 ${FONT}; color: ${C.ink2}">${kindChip("Keep")} <b style="color: ${C.ink}">≈$${KEEP.ev}/month in tokens</b>: keep the context7 MCP (B, before vs since). ${practiceSaveText} (${link("Practices › TDD", "#practices?pic=cards&item=tdd", "font-size: 13.5px; display: inline")}). Neither is a change, so neither is counted in the value a month.</p>
</main>`;
  board("Phone-improvements.dc.html", "Improvements › Next on a phone (360 px)", 360, "improvements", body);
}

export function improvementsBoards() {
  for (const [file, title, inner, row] of [["Improvements", "Improvements › Next · one ranked list, the Try row opened", nextInner, "improvements"], ["Improvements-trials", "Improvements › Trials · running trials and compare", trialsInner, "improvements"], ["Improvements-guardrails", "Improvements › Guardrails · and what is held back", guardrailsInner, "improvements2"], ["Improvements-catalogue", "Improvements › Catalogue · needs, Discover's scan and benchmarks", catalogueInner, "improvements2"]]) {
    theme("dark");
    board(`${file}.dc.html`, `${title} · Classic dark`, 0, row, classic("Improvements", inner()));
    theme("hybrid");
    board(`${file}-hybrid.dc.html`, `${title} · Hybrid`, 0, row, hybrid("Improvements", inner()));
    if (file === "Improvements") phoneNext();
  }
}
