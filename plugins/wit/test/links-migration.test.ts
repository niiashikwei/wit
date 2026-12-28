// Slice 7 of 2.16 (§6 "Links, migration and what every design keeps"): the guards that keep the seven
// tabs whole. No table or selector in the page is keyed by a removed tab outside LEGACY_TABS and the
// notices; every View switcher is a nav of links marked aria-current="page", which every design's CSS
// selects; each design dresses every view in PICS; every metric has one home page and is a key number
// at most once a page (UI-8), and an old tab's link that names one of its metrics lands on that home;
// no page in any design shows CSS or a colour code as text (a regex over markup once made a link of
// #5cff94).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { DEFINITIONS, definitionsView } from "../src/core/definitions.ts";
import { homeOf, keyNumbersFor, LEGACY_TABS, pageHeading, parseHash, VIEW_PAGES, VIEWS } from "../web/src/nav.js";
import { PICS } from "../web/src/code/pics.js";
import { cssFor, PARADIGMS, presentView } from "../web/src/paradigms/index.js";
import { viewModel } from "../web/src/paradigms/model.js";
import { matrixMainframeMap, matrixRemember, matrixReset } from "../web/src/paradigms/matrix.js";
import { samForget, samList, samRealmKey } from "../web/src/paradigms/samsara.js";
import { DATA, DEFS, NOW, states, SUMMARY_VIEWS } from "./helpers/paradigmFixture.ts";

const WEB = join(import.meta.dirname, "..", "web", "src");
/** Every page source: web/src's modules and the shell, the built dashboard left out. */
function sources(dir = WEB): { file: string; text: string }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return sources(p);
    return /\.(js|html)$/.test(e.name) ? [{ file: p.slice(WEB.length + 1), text: readFileSync(p, "utf8") }] : [];
  });
}
/** A source's code, its comments blanked (line and block), so a word in a comment is no key. */
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");

/** The tabs 2.16 and 2.12 removed: none of them is a view, so nothing in the page may be keyed by one. */
const REMOVED = ["setup", "discover", "flow", "quality", "resources", "process", "live", "status", "health"];
/** The removed tabs whose names are no everyday data key (status, live, process, health and resources are fields of tool answers too). */
const TAB_WORDS = ["setup", "discover", "flow", "quality"];
const KEY = new RegExp(`(?<![\\w.$-])["']?(${TAB_WORDS.join("|")})(:[a-z]+)?["']?\\s*:(?!:)`, "g");
const SELECTOR = new RegExp(`#(?:tab|v|sum)-(${REMOVED.join("|")})\\b|data-view=\\\\?["'](${REMOVED.join("|")})\\\\?["']|\\[data-view=["']?(${REMOVED.join("|")})`, "g");
/**
 * Where a removed tab may still be a key: the tables that say what each old tab became (LEGACY_TABS, the notices'
 * PRACTICES_MOVES and MERGE_216) and the shell's Discover state (the recommendations dismissed, not a view's table).
 */
const ALLOWED: { file: string; line: RegExp; why: string }[] = [
  { file: "nav.js", line: /^\s*(setup|quality|flow|discover|status): \{ view:/, why: "LEGACY_TABS: where each old tab landed" },
  { file: "code/notices.js", line: /^\s*(setup|process|live|resources): \{ said:|^\s*flow: FLOW_TEXT|^\s*discover: DISCOVER_TEXT/, why: "the notices' words for each old tab" },
  { file: "shell.html", line: /^\s*discover: \{ dismissed:|discover: \{ dismissed: state\.discover\.dismissed|discover: state\.sdlc\.wit_discover/, why: "the recommendations dismissed (Improvements' state) and wit_discover's answer, not tables by view" },
];
/** Every key or selector naming a removed tab, outside the allowed tables. */
function removedKeys(files: { file: string; text: string }[]): string[] {
  const out: string[] = [];
  for (const { file, text } of files) {
    code(text).split("\n").forEach((line, i) => {
      for (const m of [...line.matchAll(KEY), ...line.matchAll(SELECTOR)]) {
        if (ALLOWED.some((a) => a.file === file && a.line.test(line))) continue;
        out.push(`${file}:${i + 1}: ${m[0]}`);
      }
    });
  }
  return out;
}

// @req UI-35
test("no table or selector in the page is keyed by a removed tab outside LEGACY_TABS, the notices and the Discover state", () => {
  assert.deepEqual(removedKeys(sources()), []);
});

// @req UI-35
test("the removed-tab check catches a table keyed by a removed tab, a tab's id in CSS and a data-view, and lets a word in a comment or a palette alias be", () => {
  const found = removedKeys([
    { file: "x.js", text: 'const T = { setup: 1, "flow:delivery": 2 };\n// setup: is fine here\nconst A = "setup process live";\nconst css = `#tab-discover::before{}`;\nconst s = \'<a data-view="quality">\';' },
    { file: "nav.js", text: '  setup: { view: "practices", pic: "tools" },\n  setup: 5,' },
  ]);
  assert.deepEqual(found, ["x.js:1: setup:", 'x.js:1: "flow:delivery":', "x.js:4: #tab-discover", 'x.js:5: data-view="quality"', "nav.js:2: setup:"]);
});

/** Every View switcher in the page: a nav labelled as a tab's Views, or the Code tab's View nav. */
const SWITCHER = /<nav class="cv-lens[^"]*"[^>]*aria-label="(?:View|[A-Z][a-z]+ views)"/;
// @req UI-35 UI-34 UI-14
test("every View switcher is a nav of links marked aria-current=\"page\", never aria-pressed buttons, and every design's CSS selects .cv-lens a[aria-current]", () => {
  const navs: string[] = [];
  for (const v of SUMMARY_VIEWS) for (const { s } of states(v)) for (const p of PARADIGMS as any[]) {
    const html = presentView(p, v, DATA, DEFS, s) ?? "";
    for (const m of html.matchAll(/<nav class="cv-lens[^"]*"[^>]*>[\s\S]*?<\/nav>/g)) if (SWITCHER.test(m[0])) navs.push(m[0]);
  }
  for (const pic of ["tools", "trials", "delivery"]) {
    const v = pic === "tools" ? "practices" : pic === "trials" ? "improvements" : "code";
    for (const p of PARADIGMS as any[]) for (const m of (presentView(p, v, DATA, DEFS, { pic, discover: { dismissed: [], now: NOW } }) ?? "").matchAll(/<nav class="cv-lens[^"]*"[^>]*>[\s\S]*?<\/nav>/g)) if (SWITCHER.test(m[0])) navs.push(m[0]);
  }
  assert.ok(navs.length > 20, `${navs.length} View switchers rendered`);
  for (const n of navs) {
    assert.doesNotMatch(n, /aria-pressed|<button/, n.slice(0, 120));
    assert.equal((n.match(/aria-current="page"/g) ?? []).length, 1, `one current View: ${n.slice(0, 160)}`);
    assert.doesNotMatch(n, /aria-current="true"/, n.slice(0, 120));
  }
  // No source builds a View switcher from pressed buttons.
  for (const { file, text } of sources()) assert.doesNotMatch(code(text), /role="group" aria-label="[^"]*\bViews?\b[^"]*"[^`]*aria-pressed/, file);
  const shell = readFileSync(join(WEB, "shell.html"), "utf8");
  assert.match(shell, /\.cv-lens a\[aria-current\]\{/, "Classic's (the shell's) rule");
  assert.doesNotMatch(shell, /\.cv-lens a\[aria-pressed/);
  for (const p of PARADIGMS as any[]) if (p.id !== "classic") assert.match(cssFor(p), /\.cv-lens a\[aria-current\]\{/, p.id);
});

// @req UI-35 UX-2 UX-12
test("each design dresses every view in PICS: Classic's h1 names the View, Samsara stands it in a place round the wheel, Matrix remembers it for its view's terminal", () => {
  samForget();
  matrixReset();
  const places = samList();
  for (const [view, ps] of Object.entries(PICS) as [string, { key: string; label: string }[]][]) {
    for (const p of ps) {
      const at = `${view}:${p.key}`;
      assert.match(pageHeading(view, p.key), new RegExp(`› ${p.label}</span>$`), `Classic ${at}`);
      assert.ok(places.includes(samRealmKey(view, p.key)), `Samsara ${at}: no place round the wheel (${samRealmKey(view, p.key)})`);
      matrixRemember(view, viewModel(view, DATA, { pic: p.key, defs: DEFS }));
    }
    assert.ok(VIEWS.some((v: any) => v.key === view), `Matrix: ${view} has a terminal`);
  }
  // Every View read reaches its view's terminal: none is left unread.
  assert.doesNotMatch(matrixMainframeMap("cost", null), /mx-unread" data-mx-focus="(code|practices|improvements)"/);
  matrixReset();
});

// @req UI-8 UI-35
test("every metric has one home page, a key number is on at most one page and once on it, and an old tab's link naming one of its metrics lands on its home", () => {
  const pages = new Set(VIEW_PAGES.map((p: any) => p.key));
  const keyAt = new Map<string, string>();
  for (const d of DEFINITIONS) {
    assert.ok(!["setup", "discover", "flow"].includes(d.view as string), `${d.id}: a removed view`);
    const h = homeOf(d);
    const key = h.pic ? `${h.view}:${h.pic}` : h.view;
    assert.ok(pages.has(key), `${d.id}: its home ${key} is no page`);
  }
  for (const pg of VIEW_PAGES as any[]) {
    const ids = keyNumbersFor(pg.view, pg.pic).map((k: any) => k.id);
    assert.equal(new Set(ids).size, ids.length, `${pg.key}: a key number twice`);
    for (const id of ids) keyAt.set(`${pg.key} ${id}`, pg.key);
  }
  // Each old tab's own metrics (wit_definitions' aliases), named by an old link, open the metric's home.
  for (const [from, alias] of [["setup", "setup"], ["process", "setup"], ["discover", "discover"], ["flow", "flow"], ["delivery", "flow"]] as const) {
    for (const d of (definitionsView({ view: alias }) as { definitions: any[] }).definitions) {
      const s = parseHash(`#${from}?metric=${d.id}`);
      const h = homeOf(d);
      assert.deepEqual([s.view, s.pic], [h.view, h.pic ?? null], `#${from}?metric=${d.id}`);
    }
  }
  assert.ok(Object.values(LEGACY_TABS).every((t: any) => VIEWS.some((v: any) => v.key === t.view)));
});

/** A page's visible words: no style or script, no tags, entities read. */
const visible = (html: string) =>
  html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[e as "amp"]);
/** CSS or a colour code shown as text on a design's pages: every view in every pinned state, each View, and Matrix's every level. */
function boardProblems(p: any): string[] {
  const out: string[] = [];
  const check = (at: string, html: string | null) => {
    const t = visible(html ?? "");
    if (/font:/i.test(t)) out.push(`${at}: "font:" shown`);
    const c = t.match(/#[0-9a-f]{6}\b/i);
    if (c) out.push(`${at}: the colour ${c[0]} shown`);
  };
  samForget();
  matrixReset();
  for (const v of SUMMARY_VIEWS) {
    for (const { key, s, data } of states(v)) check(`${p.id} ${key}`, presentView(p, v, data, DEFS, s));
    for (const ps of [(PICS as any)[v] ?? []]) for (const x of ps) check(`${p.id} ${v}:${x.key}`, presentView(p, v, DATA, DEFS, { pic: x.key, discover: { dismissed: [], now: NOW } }));
    if (p.id === "matrix") for (const alt of ["l0", "l1", "l2", "l3"]) check(`${p.id} ${v} ${alt}`, presentView(p, v, DATA, DEFS, { alt, discover: { dismissed: [], now: NOW } }));
  }
  return out;
}
// @req UI-35 UX-2
test("board check: no page of any design shows \"font:\" or a #rrggbb colour as text", () => {
  for (const p of PARADIGMS as any[]) assert.deepEqual(boardProblems(p), [], p.id);
});

// @req UI-35
test("the board check catches CSS and a colour code shown as text, and lets them be in a style or an attribute", () => {
  const classic = PARADIGMS[0] as any;
  const leaky = { ...classic, id: "leaky", present: (v: string, m: any) => (m.loading ? null : `<style>.x{font:12px a;color:#5cff94}</style><p style="color:#5cff94">${v === "cost" ? 'font: 12px <a href="#5cff94">#5cff94</a>' : "fine"}</p>`) };
  const found = boardProblems(leaky);
  assert.ok(found.includes('leaky cost: "font:" shown') && found.includes("leaky cost: the colour #5cff94 shown"), found.join("\n"));
  assert.ok(!found.some((x) => x.startsWith("leaky coach")), "a colour in a style or attribute is no text");
});

// @req UI-35
test("the README describes the seven tabs: its views table lists exactly the tabs, in nav order, and no line sends you to Setup, Flow or Discover as a tab", () => {
  const readme = readFileSync(join(import.meta.dirname, "..", "..", "..", "README.md"), "utf8");
  const table = readme.slice(readme.indexOf("| View | The question it answers |"));
  const rows = [...table.slice(0, table.indexOf("\n\n")).matchAll(/^\| \*\*([^*]+)\*\* \|/gm)].map((m) => m[1]);
  assert.deepEqual(rows, VIEWS.map((v: any) => v.label));
  assert.match(readme, /Seven tabs \(Overview, Code, Cost, Practices, Coach, Improvements, Glossary\)/);
  for (const stale of [/\bTen views\b/, /\bIn Setup\b/, /\bSetup (and|view|shows)\b/, /\bthe Flow view\b/, /\bFlow (view|shows)\b/, /Flow's charts/, /\| \*\*(Setup|Flow|Discover)\*\* \|/]) assert.doesNotMatch(readme, stale);
});
