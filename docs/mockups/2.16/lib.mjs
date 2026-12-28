// Shared tokens, icons and chrome for the 2.16 mockups (Classic and Hybrid), and the board registry.
// C holds the current theme's colours; S.design says which design's chrome to draw. Every board is
// written through board(), which also records it for shoot.mjs and canvas.mjs (boards.json).
import { existsSync, readFileSync, writeFileSync } from "node:fs";

export const OUT = process.argv[2];
const HEIGHTS = existsSync(`${OUT}/../heights.json`) ? JSON.parse(readFileSync(`${OUT}/../heights.json`, "utf8")) : {};

export const FONT = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
export const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
export const SERIF = "'Iowan Old Style', 'Charter', 'Sitka Text', 'Palatino Linotype', Palatino, Georgia, serif";
const THEMES = {
  dark: {
    bg: "#12171d", surface: "#1a2129", ink: "#e7ecef", ink2: "#c9d2da", muted: "#9aa6b2", line: "#2c3640",
    hook: "#f0a24a", hookBg: "#33261a", skill: "#4fd1c0", skillBg: "#16302d", agent: "#b394f5", agentBg: "#2a2140",
    code: "#a9b6c6", codeBg: "#232c36", new: "#ff8a5c", newBg: "#3a2219",
    ok: "#7fcf83", okBg: "#1d3320", part: "#f2c165", partBg: "#3a2f17", miss: "#ff8b80", missBg: "#3d1f1c",
    run: "#7fb0ff", runBg: "#1b2a40", focus: "#7cc4ff", focusHover: "#a9d8ff", s1: "#338ced", s8: "#eb6263",
    shadow: "0 18px 50px rgba(0,0,0,.55)", font: FONT, display: FONT, mode: "dark",
  },
  light: {
    bg: "#f5f6f4", surface: "#ffffff", ink: "#18212b", ink2: "#2b3642", muted: "#5b6672", line: "#d9dedf",
    hook: "#8f5208", hookBg: "#fbf0e1", skill: "#0f766e", skillBg: "#e3f4f1", agent: "#6d3fc0", agentBg: "#efe8fb",
    code: "#475569", codeBg: "#eceff3", new: "#d9480f", newBg: "#fff1ea",
    ok: "#246b28", okBg: "#e6f3e6", part: "#8a5300", partBg: "#fdf1d8", miss: "#b42318", missBg: "#fde7e4",
    run: "#1659b0", runBg: "#e4effc", focus: "#1659b0", focusHover: "#0f3f7d", s1: "#257de0", s8: "#ec4647",
    shadow: "0 18px 50px rgba(24,33,43,.22)", font: FONT, display: FONT, mode: "light",
  },
  hybrid: {
    bg: "#f7f2e8", surface: "#fcf9f2", ink: "#1f1b16", ink2: "#3d362d", muted: "#5e5549", line: "#ddd3c1",
    rule: "#8a7f6e", accent: "#a3301d", hook: "#7a5200", hookBg: "#f3e6c6", skill: "#2e6232", skillBg: "#e4ead6", agent: "#2b4f86", agentBg: "#e3e8f0",
    code: "#5e5549", codeBg: "#efe8da", new: "#a3301d", newBg: "#f6e0d6",
    ok: "#2e6232", okBg: "#e4ead6", part: "#7a5200", partBg: "#f3e6c6", miss: "#a3301d", missBg: "#f6e0d6",
    run: "#2b4f86", runBg: "#e3e8f0", focus: "#1f1b16", focusHover: "#a3301d", s1: "#3d362d", s8: "#a3301d",
    shadow: "0 14px 40px rgba(31,27,22,.18)", font: SERIF, display: SERIF, mode: "light",
  },
  samsara: {
    bg: "#f6f0e6", surface: "#fffbf4", ink: "#2a1f17", ink2: "#4a3a2c", muted: "#6b5848", line: "#e2d5c0", rule: "#bba88b", accent: "#94540f",
    hook: "#875000", hookBg: "#f8ebd0", skill: "#3d6929", skillBg: "#e9efd8", agent: "#4b2a52", agentBg: "#efe4f1", code: "#6b5848", codeBg: "#f1e7d6", new: "#b3461b", newBg: "#f9e3da",
    ok: "#3d6929", okBg: "#e9efd8", part: "#875000", partBg: "#f8ebd0", miss: "#a3311a", missBg: "#f9e3da", run: "#4b2a52", runBg: "#efe4f1",
    focus: "#94540f", focusHover: "#6e3d08", s1: "#d39a2b", s8: "#a3311a", realm: "#f1e7d6", realmOn: "#f6dba4", spoke: "#bba88b", rim: "#8c6a3c",
    shadow: "0 12px 32px rgba(74,52,30,.16)", font: SERIF, display: SERIF, mode: "light",
  },
  matrix: {
    bg: "#020803", surface: "#06110a", ink: "#c8f7d4", ink2: "#9fe6b2", muted: "#73c48d", line: "#1c3b26", rule: "#1e6b38", accent: "#5cff94",
    hook: "#ffc861", hookBg: "#2b2209", skill: "#6ee79a", skillBg: "#0d2a17", agent: "#b9d3ff", agentBg: "#0b1a33", code: "#9fe6b2", codeBg: "#071a0e", new: "#5cff94", newBg: "#0c2a17",
    ok: "#6ee79a", okBg: "#0d2a17", part: "#ffc861", partBg: "#2b2209", miss: "#ff8279", missBg: "#33110f", run: "#5cff94", runBg: "#0c2a17",
    focus: "#5cff94", focusHover: "#e8ffee", s1: "#1fbf5a", s8: "#ff6b63", hud: "#000000", hudInk: "#9ff5b9", card: "#030a05", dim: "#1e6b38",
    shadow: "0 0 0 1px rgba(92,255,148,.06),0 18px 40px rgba(0,0,0,.65)", font: MONO, display: MONO, mode: "dark",
  },
  bleach: {
    bg: "#f4eee0", surface: "#fffaf0", ink: "#15110e", ink2: "#2d261f", muted: "#5b5145", line: "#a89c84", rule: "#15110e", accent: "#d23a1f",
    hook: "#2d261f", hookBg: "#e9e0cb", skill: "#2d261f", skillBg: "#e9e0cb", agent: "#2d261f", agentBg: "#e9e0cb", code: "#2d261f", codeBg: "#e9e0cb", new: "#15110e", newBg: "#e9e0cb",
    ok: "#2d261f", okBg: "#e9e0cb", part: "#2d261f", partBg: "#e9e0cb", miss: "#a81f0d", missBg: "#f5d6cc", run: "#2d261f", runBg: "#e9e0cb",
    focus: "#15110e", focusHover: "#a81f0d", s1: "#2d261f", s8: "#d23a1f", red: "#d23a1f", onRed: "#fffaf0",
    shadow: "6px 6px 0 #15110e", font: FONT, display: "'Hiragino Mincho ProN', 'Yu Mincho', 'Iowan Old Style', Palatino, Georgia, serif", mode: "light",
  },
  stormlight: {
    bg: "#0a1020", surface: "#16223a", ink: "#edf2fc", ink2: "#cdd9f0", muted: "#a3b3d1", line: "#3b4e74", rule: "#3b4e74", accent: "#8fd3ff",
    hook: "#f2b14c", hookBg: "#1e2c49", skill: "#8fd3ff", skillBg: "#1e2c49", agent: "#cdd9f0", agentBg: "#1e2c49", code: "#cdd9f0", codeBg: "#1e2c49", new: "#8fd3ff", newBg: "#1e2c49",
    ok: "#cdd9f0", okBg: "#1e2c49", part: "#f2b14c", partBg: "#1e2c49", miss: "#ff9a85", missBg: "#2a1a24", run: "#8fd3ff", runBg: "#1e2c49",
    focus: "#8fd3ff", focusHover: "#c9ecff", s1: "#8fd3ff", s8: "#ff6e59", plain: "#0f182b", surface2: "#1e2c49", gem: "#f2b14c", onLight: "#08101e",
    shadow: "0 18px 40px -28px #8fd3ff", font: FONT, display: "ui-serif, 'Iowan Old Style', Palatino, Georgia, serif", mode: "dark",
  },
};
export const C = {};
export const S = { design: "Classic" };
const DESIGN_OF = { hybrid: "Hybrid", samsara: "Samsara", matrix: "Matrix", bleach: "Bleach", stormlight: "Stormlight" };
export const theme = (k) => { for (const key of Object.keys(C)) delete C[key]; Object.assign(C, THEMES[k]); S.design = DESIGN_OF[k] ?? "Classic"; };
theme("dark");
export const CAPS = "font-variant-caps: all-small-caps; letter-spacing: .09em";
export const SR = "position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap";

// ---------- inline stroke icons (no emoji) ----------
const IC = {
  chevR: '<path d="M5.2 3 9.2 7l-4 4"/>', chevD: '<path d="M3 5.2 7 9.2l4-4"/>', chevU: '<path d="M3 8.8 7 4.8l4 4"/>',
  arrowR: '<path d="M2.5 7h9M8 3.5 11.5 7 8 10.5"/>', check: '<path d="M2.6 7.4 5.6 10.4 11.4 3.8"/>',
  alert: '<path d="M7 1.8 12.7 11.9H1.3Z"/><path d="M7 5.5v3.1"/><path d="M7 10.1v.1"/>',
  clock: '<circle cx="7" cy="7" r="5.3"/><path d="M7 4v3.2l2.1 1.3"/>', info: '<circle cx="7" cy="7" r="5.3"/><path d="M7 6.4v3.5"/><path d="M7 4.3v.1"/>',
  search: '<circle cx="6" cy="6" r="4.1"/><path d="M9.1 9.1 12.3 12.3"/>', x: '<path d="M3.6 3.6l6.8 6.8M10.4 3.6l-6.8 6.8"/>',
  moon: '<path d="M11.6 8.7A5.1 5.1 0 0 1 5.3 2.4a5.1 5.1 0 1 0 6.3 6.3z"/>',
  sun: '<circle cx="7" cy="7" r="2.6"/><path d="M7 1.2v1.4M7 11.4v1.4M1.2 7h1.4M11.4 7h1.4M2.9 2.9l1 1M10.1 10.1l1 1M2.9 11.1l1-1M10.1 3.9l1-1"/>',
  dollar: '<path d="M7 1.5v11"/><path d="M9.8 4.2C9.4 3.3 8.4 2.8 7 2.8 5.3 2.8 4.3 3.6 4.3 4.8c0 2.9 5.6 1.5 5.6 4.4 0 1.2-1.1 2-2.9 2-1.5 0-2.6-.6-3-1.6"/>',
  play: '<path d="M4 2.5v9l7.5-4.5z"/>', bolt: '<path d="M7.8 1.5 3 8h3.6l-.8 4.5L10.8 6H7.2z"/>',
  hourglass: '<path d="M3.5 1.8h7M3.5 12.2h7M4.3 1.8c0 3.2 5.4 3.2 5.4 5.2s-5.4 2-5.4 5.2M9.7 1.8c0 3.2-5.4 3.2-5.4 5.2"/>',
  flag: '<path d="M3 12.5V1.8"/><path d="M3 2.2h7.5L9 4.6l1.5 2.4H3"/>', refresh: '<path d="M11.8 6.2A4.9 4.9 0 0 0 3 4.4"/><path d="M2.6 1.8v2.8h2.8"/><path d="M2.2 7.8A4.9 4.9 0 0 0 11 9.6"/><path d="M11.4 12.2V9.4H8.6"/>',
};
export const icon = (k, size = 14, color = "currentColor", sw = 1.6, extra = "") => `<svg width="${size}" height="${size}" viewBox="0 0 14 14" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex: none; ${extra}">${IC[k]}</svg>`;

// ---------- small parts ----------
export const btn = (label, extra = "", kind = "", attrs = "") => {
  const solid = kind === "solid";
  return `<button type="button"${attrs} style="display: inline-flex; gap: 6px; align-items: center; min-height: 32px; padding: 0 12px; background: ${solid ? C.ink : C.surface}; color: ${solid ? C.bg : C.ink}; border: 1px solid ${solid ? C.ink : C.line}; border-radius: 8px; font: 600 13px ${C.font}; white-space: nowrap; ${extra}">${label}</button>`;
};
const isOn = (t, on) => (Array.isArray(on) ? on.includes(t) : t === on || t.startsWith(`${on} `));
export const seg = (items, on, aria = "View") => `<div role="group" aria-label="${aria}" style="display: inline-flex; flex-wrap: wrap; align-self: flex-start; border: 1px solid ${C.line}; border-radius: 8px; overflow: hidden; background: ${C.surface}">${items.map((t, i) => `<button type="button" aria-pressed="${isOn(t, on)}" style="min-height: 34px; padding: 0 14px; border: none; ${i ? `border-left: 1px solid ${C.line};` : ""} background: ${isOn(t, on) ? C.ink : "transparent"}; color: ${isOn(t, on) ? C.bg : C.muted}; font: 600 13.5px ${C.font}; white-space: nowrap">${t}</button>`).join("")}</div>`;
const PILL = () => ({ good: [C.okBg, C.ok], warn: [C.partBg, C.part], bad: [C.missBg, C.miss], unknown: [C.codeBg, C.code], none: [C.codeBg, C.code], run: [C.runBg, C.run] });
export const pill = (s, t, extra = "") => `<span style="display: inline-flex; gap: 4px; align-items: center; font: 600 12px ${C.font}; padding: 2px 8px; border-radius: 999px; white-space: nowrap; background: ${PILL()[s][0]}; color: ${PILL()[s][1]}; ${extra}">${t}</span>`;
export const tag = (t, fg = C.muted, bg = C.codeBg) => `<span style="font: 600 11px ${MONO}; padding: 2px 7px; border-radius: 5px; background: ${bg}; color: ${fg}; white-space: nowrap; text-transform: uppercase; letter-spacing: .04em">${t}</span>`;
export const kindTag = (k) => (k === "hook" ? tag("hook", C.hook, C.hookBg) : k === "skill" ? tag("skill", C.skill, C.skillBg) : k === "agent" ? tag("agent", C.agent, C.agentBg) : k === "rule" ? tag("rule", C.run, C.runBg) : tag(k, C.code, C.codeBg));
/** A band mark: a shape as well as a colour (check, diamond, triangle, dashed ring), with its word as the name. */
export const BAND_WORD = { good: "Good", warn: "Needs a look", bad: "Needs attention", none: "No band", unknown: "Read in context" };
export const statusDot = (s, size = 14) => {
  const col = { good: C.ok, warn: C.part, bad: C.miss, none: C.muted, unknown: C.code }[s];
  const shape = {
    good: `<circle cx="7" cy="7" r="6" fill="${col}"/><path d="M4 7.2 6.1 9.3 10.1 4.9" fill="none" stroke="${C.surface}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>`,
    warn: `<path d="M7 .9 13.1 7 7 13.1 .9 7Z" fill="${col}"/>`,
    bad: `<path d="M7 1.2 13.2 12.6H.8Z" fill="${col}"/>`,
    none: `<circle cx="7" cy="7" r="5.6" fill="none" stroke="${col}" stroke-width="1.6" stroke-dasharray="2.4 2"/>`,
    unknown: `<circle cx="7" cy="7" r="5.6" fill="none" stroke="${col}" stroke-width="1.8"/>`,
  }[s];
  return `<svg role="img" aria-label="${BAND_WORD[s]}" width="${size}" height="${size}" viewBox="0 0 14 14" style="flex: none">${shape}</svg>`;
};
export const card = (inner, extra = "", attrs = "") => `<section${attrs} style="background: ${C.surface}; border: 1px solid ${C.line}; border-radius: 12px; padding: 16px 18px; display: flex; flex-direction: column; gap: 10px; min-width: 0; ${extra}">${inner}</section>`;
export const h2 = (t, extra = "", id = "") => `<h2${id ? ` id="${id}"` : ""} style="margin: 0; font: 750 22px/1.2 ${C.display}; letter-spacing: -.01em; ${extra}">${t}</h2>`;
export const h3 = (t, extra = "", id = "") => `<h3${id ? ` id="${id}"` : ""} style="margin: 0; font: 650 16px/1.3 ${C.display}; ${extra}">${t}</h3>`;
export const p = (t, col = C.muted, size = 13.5, extra = "", attrs = "") => `<p${attrs} style="margin: 0; font: ${size}px/1.5 ${C.font}; color: ${col}; ${extra}">${t}</p>`;
export const eyebrow = (t) => `<div style="font: 600 12px ${MONO}; letter-spacing: .08em; text-transform: uppercase; color: ${C.muted}">${t}</div>`;
/** A section label that is a real heading (h2), styled small. */
export const eyebrowH = (t, id = "", level = 2) => `<h${level}${id ? ` id="${id}"` : ""} style="margin: 0; font: 600 12.5px ${MONO}; letter-spacing: .08em; text-transform: uppercase; color: ${C.muted}">${t}</h${level}>`;
export const link = (t, href = "#", extra = "", attrs = "") => `<a href="${href}"${attrs} style="color: ${C.focus}; font: 600 13.5px ${C.font}; text-decoration: underline; text-underline-offset: 3px; display: inline-flex; gap: 4px; align-items: center; ${extra}">${t}</a>`;
export const code = (t, size = 12.5) => `<code style="font: ${size}px ${MONO}">${t}</code>`;
/** A switch. The off track has a muted border (at least 3:1 against the surface in every theme). On a phone (pointer: coarse or under
 * 640 px) the button is a 52 × 44 hit area with the 46 × 26 track drawn inside it. */
export const swPhone = (on, label, attrs = "") => `<button type="button" role="switch" aria-checked="${on}" aria-label="${label}"${attrs} style="position: relative; width: 52px; height: 44px; flex: none; padding: 0; margin: -9px -3px; display: grid; place-items: center; background: transparent; border: 0"><span aria-hidden="true" style="position: relative; display: block; width: 46px; height: 26px; box-sizing: border-box; border-radius: 99px; border: 1.5px solid ${on ? C.ok : C.muted}; background: ${on ? C.ok : C.codeBg}"><span style="position: absolute; top: 2.5px; left: ${on ? 21 : 2.5}px; width: 18px; height: 18px; border-radius: 50%; background: ${on ? C.surface : C.muted}"></span></span></button>`;
/** An item set in ~/.claude: a status, not a control (Wit shows it and doesn't change it). */
export const homeStatus = (on, compact = false) => `<span style="display: inline-flex; gap: 5px; align-items: ${compact ? "center" : "flex-start"}; font: 600 12.5px/1.35 ${C.font}; color: ${C.ink}">${on ? icon("check", 13, C.ok, 2) : ""}<span>${on ? "On" : "Off"}${compact ? ` <span style="font-weight: 400; color: ${C.ink2}">· set in ~/.claude; change it there</span>` : ""}</span></span>`;
export const sw = (on, label, disabled = false, attrs = "") => `<button type="button" role="switch" aria-checked="${on}" aria-label="${label}"${disabled ? " disabled" : ""}${attrs} style="position: relative; width: 46px; height: 26px; flex: none; padding: 0; border-radius: 99px; border: 1.5px solid ${on ? C.ok : C.muted}; background: ${on ? C.ok : C.codeBg}; ${disabled ? "opacity: .6;" : ""}"><span aria-hidden="true" style="position: absolute; top: 2.5px; left: ${on ? 22.5 : 2.5}px; width: 18px; height: 18px; border-radius: 50%; background: ${on ? C.surface : C.muted}"></span></button>`;
/** A horizontal scroller: focusable, a named region. */
export const scroller = (label, inner, extra = "") => `<div role="region" aria-label="${label}" tabindex="0" style="overflow-x: auto; ${extra}">${inner}</div>`;
export const g = (k, v) => `<span><span style="color: ${C.muted}">${k}</span> <b style="font-weight: 650">${v}</b></span>`;

// ---------- the data the chrome needs ----------
export const TABS = ["Overview", "Code", "Cost", "Practices", "Coach", "Improvements", "Glossary"];
export const QUESTIONS = {
  Overview: "What matters most right now, and what is it worth?", Code: "How is the code put together, tested and delivered?", Cost: "Where do tokens and money go, and what did Wit save?",
  Practices: "Are my practices and tools helping?", Coach: "How well am I prompting, and what's my next step up?", Improvements: "What should I change next, and what is it worth?", Glossary: "What does each number mean?",
};
// What Wit has cost the project: each window, and since the project began (first seen 9 Sep 2026). Reads are counted from Claude
// Code's usage where a Wit result is alone in its turn (its cache write, then its cache reads until compaction); results that share a
// turn are split by characters (≈). So every total has an estimated part and carries ≈.
// 30d and since start may be higher (+, "or more"): spend from before 18 Dec that wasn't tagged with a project is shown
// apart, in every window. The chip shows dollars only; tokens are in the popover's tables.
export const WO = {
  hour: ["≈41k", "≈$0.05"], day: ["≈730k", "≈$0.70"], month: ["≈8.3M", "≈$8.89", "≈$10.99"], since: ["≈21M", "≈$21.23", "≈$28.03"],
  sinceLabel: "since start (9 Sep)", firstSeen: "9 Sep 2026", taggedFrom: "18 Dec 2026", untaggedMonth: "$2.10", untaggedSince: "$6.80",
  // Since start, split by how it was counted: $15.87 from Claude Code's usage (lone results, the judges and bench) + ≈$5.36 estimated.
  counted: "$15.87", estimated: "≈$5.36",
};
export const CHIP_TIP = "Open for what Wit has cost acme-api, by window and by part. ≈: reads are estimated. +: or more.";
const plus = (k) => (k === "month" || k === "since" ? "+" : "");
/** The chip's screen-reader sentence (nav.js overheadChip's .sr pattern): tokens and dollars for each window, + said as "or more". */
export const CHIP_SR = "Wit cost: about 41k tokens (about $0.05) in the last hour, about 730k (about $0.70) in the last day, about 8.3M (about $8.89 or more) in the last 30 days, and about 21M (about $21.23 or more) since acme-api's start on 9 Sep";

/** The design bar: above the header, the same dark strip in every design. */
export function designBar(on = "Classic") {
  const P = [["Classic", "Headline, key numbers, Why? and details"], ["Samsara", "A wheel: the answer at the hub"], ["Matrix", "Follow the code down"], ["Bleach", "Ink on white, a manga page"], ["Stormlight", "A living scene on a dusk plain"], ["Hybrid", "A written briefing, and questions"]];
  return `<section aria-labelledby="dbar-l" style="background: #0c1117; border-bottom: 1px solid #2b3542; color: #f3f6f8; font: 400 13px/1.3 ${FONT}">
<div style="max-width: 1180px; margin: 0 auto; padding: 8px 16px; display: flex; gap: 14px; align-items: center">
<p id="dbar-l" style="margin: 0; font: 700 11px ${MONO}; letter-spacing: .14em; text-transform: uppercase; color: #aab5c0">Design</p>
<div role="radiogroup" aria-labelledby="dbar-l" style="flex: 1; display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px">${P.map(([n, b]) => `<button type="button" role="radio" aria-checked="${n === on}" style="text-align: left; min-height: 40px; padding: 5px 10px; border-radius: 10px; border: 1px solid ${n === on ? "#ffc15e" : "#2b3542"}; background: ${n === on ? "#222c38" : "#161d26"}; color: #f3f6f8; font: 400 12px/1.25 ${FONT}; box-shadow: ${n === on ? "inset 0 -3px 0 #ffc15e" : "none"}"><b style="display: block; font: 700 13px ${FONT}">${n}</b><span style="color: #aab5c0">${b}</span></button>`).join("")}</div></div></section>`;
}

/** The cost chip: dollars only, “Wit cost 1h ≈$0.05 · 1d ≈$0.70 · 30d ≈$8.89+ · since start (9 Sep) ≈$21.23+”. The visible shorthand
 * is aria-hidden; a screen reader hears CHIP_SR, which starts with the visible “Wit cost” (tokens too, and + as “or more”).
 * On a phone (under 640 px or pointer: coarse): two lines, “Wit cost · 1d ≈$0.70” over “since 9 Sep ≈$21.23+” (the start date named, as
 * the desktop's “since start (9 Sep)”), 12.5 px, 44 px tall. */
export function phoneChip({ open = false, id = "wo-chip", label = "since 9 Sep", since = WO.since[1] } = {}) {
  return `<button type="button" id="${id}" aria-haspopup="dialog" aria-expanded="${open}"${open ? ' aria-controls="wo-pop"' : ""} style="display: inline-flex; flex-direction: column; justify-content: center; align-items: flex-start; gap: 0; padding: 3px 9px; min-height: 44px; box-sizing: border-box; background: ${C.surface}; color: ${C.ink}; border: 1px solid ${open ? C.focus : C.line}; ${open ? `box-shadow: 0 0 0 2px ${C.focus};` : ""} border-radius: 8px; font: 500 12.5px/1.3 ${FONT}; font-variant-numeric: tabular-nums; white-space: nowrap"><span aria-hidden="true"><b style="font-weight: 650">Wit cost</b> <span style="color: ${C.muted}">·</span> <span style="color: ${C.muted}">1d</span> ${WO.day[1]}</span><span aria-hidden="true"><span style="color: ${C.muted}">${label}</span> ${since}+</span><span style="${SR}">${CHIP_SR}</span></button>`;
}
export function chip({ open = false, compact = false, id = "wo-chip" } = {}) {
  const w = WO;
  const sep = `<span style="color: ${C.muted}">·</span>`;
  const cwin = (k, label) => `<span style="white-space: nowrap"><span style="font: 600 11px ${MONO}; color: ${C.muted}">${label}</span> ${w[k][1]}${plus(k)}</span>`;
  const parts = compact ? [cwin("day", "1d"), cwin("since", w.sinceLabel)] : [cwin("hour", "1h"), cwin("day", "1d"), cwin("month", "30d"), cwin("since", w.sinceLabel)];
  return `<button type="button" id="${id}" aria-haspopup="dialog" aria-expanded="${open}"${open ? ' aria-controls="wo-pop"' : ""} title="${CHIP_TIP}" style="display: inline-flex; gap: 7px; align-items: baseline; padding: 6px 11px; min-height: 32px; background: ${C.surface}; color: ${C.ink}; border: 1px solid ${open ? C.focus : C.line}; ${open ? `box-shadow: 0 0 0 2px ${C.focus};` : ""} border-radius: 8px; font: 500 13px ${C.font}; font-variant-numeric: tabular-nums; white-space: nowrap"><span aria-hidden="true" style="display: inline-flex; gap: 7px; align-items: baseline">${compact ? "" : `<span style="color: ${C.muted}">Wit cost</span>`}${parts.join(sep)}</span><span style="${SR}">${CHIP_SR}</span></button>`;
}

/** The Classic header: brand, theme, Wit's own tokens and ⌘K; then the seven tabs. */
export function appHeader(active, { open = false, pop = "" } = {}) {
  return `<header style="background: ${C.bg}; border-bottom: 1px solid ${C.line}">
<div style="max-width: 1180px; margin: 0 auto; padding: 10px 16px 0; display: flex; align-items: center; gap: 12px; flex-wrap: wrap">
<span style="display: flex; align-items: center; gap: 8px; font: 750 17px ${C.display}"><span role="img" aria-label="Live connection" style="width: 8px; height: 8px; border-radius: 50%; background: ${C.ok}; box-shadow: 0 0 0 3px ${C.okBg}"></span>Wit</span>
<span style="flex: 1"></span>
${btn(`${icon(C.mode === "dark" ? "moon" : "sun", 13)}Theme: ${C.mode === "dark" ? "Dark" : "Light"}`)}
${pop ? `<span style="position: relative; display: inline-flex">${chip({ open })}<div style="position: absolute; top: calc(100% + 8px); right: -181px; z-index: 5">${pop}</div></span>` : chip({ open })}
<button type="button" aria-haspopup="dialog" aria-keyshortcuts="Meta+K Control+K" style="display: inline-flex; gap: 10px; align-items: center; justify-content: space-between; min-height: 32px; padding: 0 10px; background: ${C.surface}; color: ${C.muted}; border: 1px solid ${C.line}; border-radius: 8px; font: 13px ${C.font}"><span style="display: inline-flex; gap: 7px; align-items: center">${icon("search", 13)}Search or ask…</span><kbd style="font: 11px ${MONO}; border: 1px solid ${C.line}; border-radius: 4px; padding: 1px 5px; color: ${C.muted}">⌘K</kbd></button>
</div>
<nav aria-label="Views" style="max-width: 1180px; margin: 0 auto; padding: 0 16px"><div role="tablist" aria-label="Dashboard views" style="display: flex; gap: 4px; flex-wrap: wrap">${TABS.map((t) => `<a href="#${t.toLowerCase()}" role="tab" aria-selected="${t === active}" style="padding: 12px 12px 10px; font: 600 14px ${C.font}; color: ${t === active ? C.ink : C.muted}; text-decoration: none; border-bottom: 2.5px solid ${t === active ? C.ink : "transparent"}">${t}</a>`).join("")}</div></nav>
</header>`;
}

/** The phone's tab bar: it scrolls (scroll-padding-inline keeps the selected tab clear of the fade), the selected tab is
 * scrolled into view (inline: nearest) after render, and a mask fades each side that has more tabs. */
export function phoneTabs(active, { scroll = 0, fadeLeft = false, fadeRight = true, pad = "12px 10px 10px", inset = 8 } = {}) {
  const mask = `linear-gradient(90deg, ${fadeLeft ? "transparent 0, #000 36px" : "#000 0"}, ${fadeRight ? "#000 calc(100% - 36px), transparent 100%" : "#000 100%"})`;
  return `<nav aria-label="Views" style="position: relative; overflow: hidden; -webkit-mask-image: ${mask}; mask-image: ${mask}"><div role="tablist" aria-label="Dashboard views" style="display: flex; gap: 2px; padding: 0 ${inset}px; white-space: nowrap; ${scroll ? `transform: translateX(-${scroll}px)` : ""}">${TABS.map((t) => `<a href="#${t.toLowerCase()}" role="tab" aria-selected="${t === active}" style="padding: ${pad}; min-height: 44px; box-sizing: border-box; font: 600 14px ${FONT}; color: ${t === active ? C.ink : C.muted}; text-decoration: none; border-bottom: 2.5px solid ${t === active ? C.ink : "transparent"}">${t}</a>`).join("")}</div></nav>`;
}
/** Hybrid's underlined link and its margin index (brand, the chip as text, the tabs with their questions). */
export const ul = (t, href = "#", extra = "", attrs = "") => `<a href="${href}"${attrs} style="color: inherit; text-decoration: underline; text-decoration-color: ${C.rule}; text-decoration-thickness: 1px; text-underline-offset: 4px; ${extra}">${t}</a>`;
export const ubtn = (t, extra = "", attrs = "") => `<button type="button"${attrs} style="display: inline-flex; align-items: center; min-height: 24px; background: none; border: 0; padding: 4px 0; font: 500 15px ${SERIF}; color: ${C.ink2}; text-decoration: underline; text-decoration-color: ${C.rule}; text-underline-offset: 4px; ${extra}">${t}</button>`;
export function hybridIndex(active, { open = false, compactQs = false, pop = "", brief = null } = {}) {
  const label = "Tabs";
  // On Overview, “In this briefing” lists the briefing's own items as in-page anchors (rank, short title, value or Critical); the tabs follow under “Tabs”.
  const inBrief = brief ? `<nav aria-label="In this briefing"><div style="font: 700 14px ${SERIF}; ${CAPS}; color: ${C.muted}; margin-bottom: 6px">In this briefing</div><ol style="list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px">${brief.map(([n, t, v, href, crit]) => `<li><a href="${href}" style="display: grid; grid-template-columns: 26px minmax(0, 1fr); gap: 2px 6px; align-items: baseline; min-height: 24px; padding: 3px 0; text-decoration: none; color: ${C.ink}"><span style="font: 700 14px ${SERIF}; color: ${crit ? C.accent : C.muted}">${n}</span><span style="font: 15px/1.3 ${SERIF}"><span style="text-decoration: underline; text-decoration-color: ${C.rule}; text-underline-offset: 3px">${t}</span><span style="display: block; font: italic 13.5px ${SERIF}; color: ${crit ? C.accent : C.muted}">${v}</span></span></a></li>`).join("")}</ol></nav>` : "";
  const w = WO;
  return `<div style="display: flex; flex-direction: column; gap: 16px; padding: 44px 0 32px">
<span style="display: flex; gap: 10px; align-items: center; font: 700 30px/1 ${SERIF}; letter-spacing: -.02em; padding-bottom: 14px; border-bottom: 3px double ${C.ink}"><span role="img" aria-label="Live connection" style="width: 9px; height: 9px; border-radius: 50%; background: ${C.ok}"></span>Wit</span>
<div style="position: relative"><button type="button" id="wo-chip-h" aria-haspopup="dialog" aria-expanded="${open}"${open ? ' aria-controls="wo-pop"' : ""} title="${CHIP_TIP}" style="display: block; text-align: left; background: none; border: 0; padding: 0; font: 15px/1.5 ${SERIF}; color: ${C.ink2}; font-variant-numeric: tabular-nums; ${open ? `outline: 2px solid ${C.ink}; outline-offset: 4px;` : ""}"><span aria-hidden="true" style="display: grid; grid-template-columns: auto auto; column-gap: 12px; justify-content: start"><span style="grid-column: 1 / -1; color: ${C.muted}; font-style: italic">Wit cost</span>${[["1h", "hour"], ["1d", "day"], ["30d", "month"], [w.sinceLabel, "since"]].map(([l, k]) => `<span style="color: ${C.muted}">${l}</span><span style="text-decoration: underline; text-decoration-color: ${C.rule}; text-underline-offset: 4px">${w[k][1]}${plus(k)}</span>`).join("")}</span><span style="${SR}">${CHIP_SR}</span></button>${pop ? `<div style="position: absolute; top: calc(100% + 10px); right: 0; z-index: 5">${pop}</div>` : ""}</div>
${inBrief}<nav aria-label="Views"><div style="font: 700 14px ${SERIF}; ${CAPS}; color: ${C.muted}; margin-bottom: 8px">${label}</div>
<div role="tablist" aria-label="Dashboard views" style="display: flex; flex-direction: column">${TABS.map((t) => `<a href="#${t.toLowerCase()}" role="tab" aria-selected="${t === active}" style="display: grid; gap: 1px; padding: 7px 0 7px ${t === active ? 12 : 14}px; border-left: ${t === active ? `3px solid ${C.accent}` : `1px solid ${C.line}`}; text-decoration: none"><span style="font: 700 15px/1.25 ${SERIF}; ${CAPS}; color: ${t === active ? C.accent : C.ink}">${t}</span>${compactQs ? "" : `<span style="font: italic 400 14px/1.35 ${SERIF}; color: ${C.muted}">${QUESTIONS[t]}</span>`}</a>`).join("")}</div></nav>
<div style="display: flex; flex-direction: column; align-items: flex-start; gap: 4px">${ubtn("Theme: Light")}${ubtn(`Search or ask… <kbd style="font: 12px ${MONO}; border: 1px solid ${C.rule}; border-radius: 3px; padding: 0 4px">⌘K</kbd>`)}</div></div>`;
}

/** The view head: crumbs, title, its question, the scope bar (Classic or Hybrid). */
export function vhead(tab, pic = "") {
  S.docTitle = pic ? `${pic} · ${tab} · Wit` : `${tab} · Wit`;
  const ranges = ["1 h", "Today", "7 days", "30 days", "90 days", "All"];
  if (S.design === "Hybrid") {
    return `<header style="display: flex; flex-direction: column; gap: 12px; padding-bottom: 22px; border-bottom: 1px solid ${C.line}">
<nav aria-label="Breadcrumb" style="font: 700 14px ${SERIF}; ${CAPS}; color: ${C.accent}"><ol style="list-style: none; margin: 0; padding: 0; display: flex; gap: 8px"><li>${pic ? ul(tab, `#${tab.toLowerCase()}`) : `<span aria-current="location">${tab}</span>`}</li>${pic ? `<li aria-hidden="true">›</li><li><span aria-current="location">${pic}</span></li>` : ""}</ol></nav>
<h1 style="margin: 0; font: 600 52px/1.04 ${SERIF}; letter-spacing: -.025em">${tab}${pic ? `<span style="color: ${C.muted}; font-weight: 400"> · ${pic}</span>` : ""}</h1>
<p style="margin: 0; font: italic 400 21px/1.4 ${SERIF}; color: ${C.ink2}; max-width: 44ch">${QUESTIONS[tab]}</p>
<div role="group" aria-label="Scope" style="display: flex; flex-wrap: wrap; gap: 6px 18px; align-items: center; margin-top: 4px; padding-top: 10px; border-top: 1px solid ${C.line}; font: 15px ${SERIF}; color: ${C.muted}">
<label>Project <select style="border: 0; border-bottom: 1px solid ${C.rule}; background: transparent; font: 15px ${SERIF}; color: ${C.ink}"><option>acme-api</option></select></label>
<label>Branch <select style="border: 0; border-bottom: 1px solid ${C.rule}; background: transparent; font: 15px ${SERIF}; color: ${C.ink}"><option>All branches</option></select></label>
<span role="group" aria-label="Time range" style="display: inline-flex; flex-wrap: wrap; gap: 4px">${ranges.map((r) => `<button type="button" aria-pressed="${r === "30 days"}" style="display: inline-flex; align-items: center; min-height: 24px; padding: 0 6px; border: 0; background: none; font: ${r === "30 days" ? 700 : 500} 15px ${SERIF}; color: ${r === "30 days" ? C.ink : C.muted}; ${r === "30 days" ? `text-decoration: underline; text-decoration-color: ${C.accent}; text-decoration-thickness: 2px; text-underline-offset: 6px;` : ""}">${r}</button>`).join("")}</span>
${ubtn("Compare…")}${ubtn("Refresh")}<span style="font: italic 14px ${SERIF}">updated 12 s ago</span></div></header>`;
  }
  return `<header style="display: flex; flex-direction: column; gap: 10px">
<nav aria-label="Breadcrumb" style="font: 13.5px ${C.font}; color: ${C.muted}"><ol style="list-style: none; margin: 0; padding: 0; display: flex; gap: 8px">${pic ? `<li><a href="#${tab.toLowerCase()}" style="color: ${C.muted}">${tab}</a></li><li aria-hidden="true">›</li><li><span aria-current="location" style="color: ${C.ink}">${pic}</span></li>` : `<li><span aria-current="location" style="color: ${C.ink}">${tab}</span></li>`}</ol></nav>
<h1 style="margin: 0; font: 750 44px/1.1 ${C.display}; letter-spacing: -.02em">${tab}${pic ? `<span style="color: ${C.muted}; font-weight: 400"> › ${pic}</span>` : ""}</h1>
<p style="margin: 0; font: 17.5px/1.5 ${C.font}; color: ${C.ink}">${QUESTIONS[tab]}</p>
<div role="group" aria-label="Scope" style="display: flex; flex-wrap: wrap; gap: 10px 14px; align-items: center; margin-top: 4px">
${btn(`Project: acme-api ${icon("chevD", 12)}`, `background: transparent; border-color: transparent; padding-left: 0`)}
<label style="display: inline-flex; gap: 8px; align-items: center; font: 500 13px ${C.font}; color: ${C.muted}">Branch <select style="min-height: 30px; font: 13px ${C.font}; padding: 0 8px; border: 1px solid ${C.line}; border-radius: 8px; background: ${C.surface}; color: ${C.ink}"><option>All branches</option></select></label>
${seg(ranges, "30 days", "Time range")}
${btn("Compare…")}${btn("Refresh")}
<span style="font: 12.5px ${MONO}; color: ${C.muted}">Updated 12 s ago</span>
</div></header>`;
}

/** Key numbers: the house tile (left rule in the band's colour). A tile with href is a link, else a button that opens "Why?". */
export function keyNums(list) {
  return `<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px">${list.map(([l, v, note, tone, ic, href]) => {
    const inner = `<span style="display: flex; justify-content: space-between; gap: 8px; font: 13px ${C.font}; color: ${C.muted}">${l}${icon(href ? "arrowR" : "info", 14, C.muted)}</span><span style="font: 750 26px/1.2 ${C.display}; font-variant-numeric: tabular-nums">${v}</span><span style="display: inline-flex; gap: 5px; align-items: center; font: 12.5px ${C.font}; color: ${tone === C.line ? C.muted : tone}">${ic ? icon(ic, 12, "currentColor", 2) : ""}${note}</span>`;
    const st = `text-align: left; text-decoration: none; background: ${C.surface}; color: ${C.ink}; border: 1px solid ${C.line}; border-left: 3px solid ${tone}; border-radius: 10px; padding: 12px 14px; display: flex; flex-direction: column; gap: 3px; min-width: 0`;
    return href ? `<a href="${href}" style="${st}">${inner}</a>` : `<button type="button" aria-expanded="false" style="${st}">${inner}</button>`;
  }).join("")}</div>`;
}
/** The headline. It is announced after a change the user makes (range, project), never on a timer: live=false where its figures tick. */
export const headline = (t, live = true) => `<p${live ? ' aria-live="polite"' : ""} style="margin: 0; font: 600 ${S.design === "Hybrid" ? "26px/1.38" : "22px/1.4"} ${C.display}; max-width: 70ch">${t}</p>`;
/** A View's pic in the hash: By practice is pic cards; the rest are their names. */
export const picOf = (t) => (t === "By practice" ? "cards" : t.toLowerCase());
/** The View switcher: each View is a URL, so it is a nav of links with aria-current (styled as .cv-lens), not pressed buttons. */
/** Each View's own question, shown at the right of its View row (the tab's h1 question stays above). */
export const VIEW_Q = {
  "By practice": "Is each practice on, and is it paying off?", Tools: "Which tools need a look?", Products: "Which AI product does better here?", Machine: "Is this machine keeping up?",
  Next: "Which change is worth the most?", Trials: "Did the changes I tried work?", Guardrails: "Is anything getting worse?", Catalogue: "What does this project need, and what exists?",
  History: "What changed between two points, and how did it ship?", Delivery: "How fast and safely does code ship?",
};
export const viewLinks = (tab, items, on, { wrap = true, size = 13.5, minH = 34 } = {}) => `<nav aria-label="${tab} views" style="display: inline-flex; ${wrap ? "flex-wrap: wrap; " : ""}align-self: flex-start; border: 1px solid ${C.line}; border-radius: 8px; overflow: hidden; background: ${C.surface}">${items.map((t, i) => `<a href="#${tab.toLowerCase()}?pic=${picOf(t)}"${t === on ? ' aria-current="page"' : ""} style="display: inline-flex; align-items: center; min-height: ${minH}px; padding: 0 14px; ${i ? `border-left: 1px solid ${C.line};` : ""} background: ${t === on ? C.ink : "transparent"}; color: ${t === on ? C.bg : C.muted}; font: 600 ${size}px ${C.font}; text-decoration: none; white-space: nowrap">${t}</a>`).join("")}</nav>`;
/** The View nav on a phone (under 640 px): it scrolls sideways (44 px links), a mask fades the side with more Views, scroll-padding-inline
 * keeps the current View clear of the fade, and the current View is scrolled into view on render (inline: nearest). When the current View
 * is the last (Code › Delivery), the scroller opens at its right end (row-reverse), so the fade is on the left. */
export const viewScroller = (tab, items, on, { end = false } = {}) => {
  const mask = `linear-gradient(90deg, ${end ? "transparent 0, #000 32px" : "#000 0"}, ${end ? "#000 100%" : "#000 calc(100% - 32px), transparent 100%"})`;
  return `<nav aria-label="${tab} views" style="display: flex; ${end ? "flex-direction: row-reverse; " : ""}overflow-x: auto; scroll-padding-inline: 32px; scrollbar-width: none; -webkit-mask-image: ${mask}; mask-image: ${mask}"><div style="flex: none; display: flex; border: 1px solid ${C.line}; border-radius: 8px; overflow: hidden; background: ${C.surface}">${items.map((t, i) => `<a href="#${tab.toLowerCase()}?pic=${picOf(t)}"${t === on ? ' aria-current="page"' : ""} style="display: inline-flex; align-items: center; min-height: 44px; padding: 0 14px; ${i ? `border-left: 1px solid ${C.line};` : ""} background: ${t === on ? C.ink : "transparent"}; color: ${t === on ? C.bg : C.muted}; font: 600 13.5px ${C.font}; text-decoration: none; white-space: nowrap">${t}</a>`).join("")}</div></nav>`;
};
export const viewRow = (items, on, note = VIEW_Q[on], tab) => `<div style="display: flex; flex-wrap: wrap; gap: 10px 18px; align-items: center; justify-content: space-between"><div style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap"><span aria-hidden="true" style="font: 600 12px ${MONO}; letter-spacing: .08em; text-transform: uppercase; color: ${C.muted}">View</span>${viewLinks(tab, items, on)}</div>${note ? `<p style="margin: 0; font: italic 14px ${C.font}; color: ${C.ink2}">${note}</p>` : ""}</div>`;
/** The shapes of statusDot, to draw inside another svg at (x, y). */
export const dotShape = (s, x, y, size = 12) => {
  const svg = statusDot(s, size).replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
  return `<g transform="translate(${(x - size / 2).toFixed(1)} ${(y - size / 2).toFixed(1)}) scale(${size / 14})">${svg}</g>`;
};

/** The note shown once after the merge: every destination is a link. legacy names the old tab the link was for. */
export function mergeNotice({ legacy = "", compact = false } = {}) {
  const L = (t, h) => link(t, h, "font-weight: 600; font-size: inherit; display: inline");
  const msg = legacy === "setup" ? `You opened <b>Setup</b>; it's ${L("Practices › Tools", "#practices?pic=tools")} now, with its Timeline under the table. By practice, Products and Machine are the other Views here.`
    : legacy === "flow" ? `You opened <b>Flow</b>; it's ${L("Code › Delivery", "#code?pic=delivery")} now. Deploys, lead time and failed CI also mark ${L("Code › History", "#code?pic=history")}'s strip.`
    : compact ? `Seven tabs now: Setup is ${L("Practices › Tools", "#practices?pic=tools")} (Timeline too), Discover is ${L("Improvements › Next", "#improvements?pic=next")}, Flow is ${L("Code › Delivery", "#code?pic=delivery")}, and Running now is ${L("Right now", "#overview?focus=status")}.`
    : `Seven tabs now: Setup's hooks, skills and agents are ${L("Practices › Tools", "#practices?pic=tools")}, with Setup's Timeline under them; Discover is ${L("Improvements › Next", "#improvements?pic=next")}; Flow is ${L("Code › Delivery", "#code?pic=delivery")}; Overview's Running now is its ${L("Right now", "#overview?focus=status")} row. Old links still work.`;
  if (S.design === "Hybrid") return `<p role="note" style="margin: 0; padding-left: 12px; border-left: 2px solid ${C.rule}; font: italic 15.5px/1.55 ${SERIF}; color: ${C.ink2}">${msg} ${ubtn("Got it", "font-style: normal; font-size: 15px")}</p>`;
  return `<div role="note" style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap; background: ${C.runBg}; color: ${C.ink}; border: 1px solid ${C.line}; border-radius: 10px; padding: 9px 14px; font: ${compact ? "13px/1.45" : "13.5px/1.5"} ${C.font}">${icon("info", 15, C.run)}<span style="flex: 1; min-width: ${compact ? 200 : 260}px">${msg}</span>${btn("Got it", `min-height: ${compact ? 44 : 32}px`)}</div>`;
}

// ---------- pages and shells ----------
function page(title, w, body, h) {
  // A View's page names it in document.title, “Delivery · Code · Wit”; the board's own title is in boards.json and canvas.json.
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${S.docTitle || title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<style>
body{margin:0;background:${C.bg}}
a{color:${C.focus}}a:hover{color:${C.focusHover}}
button{cursor:pointer}
details>summary{list-style:none}details>summary::-webkit-details-marker{display:none}
</style>
</helmet>
<div style="background: ${C.bg}; color: ${C.ink}; font-family: ${C.font}; min-height: 100%; ${w ? `width: ${w}px; position: relative;` : ""}">
${body}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":${w || 1440},"height":${h}}}'>
class Component extends DCLogic {
renderVals() {
return {};
}
}
</script>
</body>
</html>
`;
}
export const BOARDS = [];
/** Writes one board and records it (file, title, width, canvas row) for shoot.mjs and canvas.mjs. */
export function board(file, title, w, row, body) {
  const h = HEIGHTS[file] ?? 1200;
  writeFileSync(`${OUT}/${file}`, page(title, w, body, h));
  S.docTitle = "";
  BOARDS.push({ file, title, w: w || 1440, row });
}
export const main = (inner, gap = 28) => `<main style="max-width: 1180px; margin: 0 auto; padding: 28px 16px 64px; display: flex; flex-direction: column; gap: ${gap}px">${inner}</main>`;
/** A whole page in Classic (design bar, header, main). */
export const classic = (tab, inner, { gap = 22, open = false, pop = "" } = {}) => `${designBar("Classic")}${appHeader(tab, { open, pop })}\n${main(inner, gap)}`;
/** A whole page in Hybrid: the content column, and the margin index to its right. */
export const skipLink = () => `<a href="#main" style="${SR}">Skip to content</a>`;
export const hybrid = (tab, inner, { gap = 26, overlay = "", open = false, pop = "" } = {}) => `<div style="position: relative">${skipLink()}${designBar("Hybrid")}
<div style="display: grid; grid-template-columns: minmax(0, 1fr) 1000px 230px minmax(0, 1fr); column-gap: 44px; align-items: start">
<header style="grid-column: 3; grid-row: 1; background: transparent">${hybridIndex(tab, { open, compactQs: true, pop })}</header>
<main id="main" style="grid-column: 2; grid-row: 1; padding: 36px 0 88px; display: flex; flex-direction: column; gap: ${gap}px; min-width: 0">${inner}</main>
</div>${overlay}</div>`;
/** Hybrid's section heading: small caps with a rule. */
export const hh = (t, id = "") => `<h2${id ? ` id="${id}"` : ""} style="display: flex; align-items: center; gap: 14px; margin: 0; font: 700 15px ${SERIF}; ${CAPS}; color: ${C.muted}">${t}<span aria-hidden="true" style="flex: 1; border-top: 1px solid ${C.line}"></span></h2>`;
/** A section heading in the current design: Hybrid's rule heading, or Classic's small mono h2. */
export const secH = (t, id = "") => (S.design === "Hybrid" ? hh(t, id) : eyebrowH(t, id));
/** A chart's width in px at its container's width in each design, so it is drawn 1 unit = 1 px and its text stays 11 px or more. */
export const chartW = (classic, hybrid) => (S.design === "Hybrid" ? hybrid : classic);
