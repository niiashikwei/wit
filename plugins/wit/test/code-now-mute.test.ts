// Mute in Now's panel (ARCH-31, UX-24; slice 12b): the selected file's Now flags, each named by its key (the Code tab's
// answer's `now` tuples), with Mute where a change can be made: an aria-pressed toggle in the design's button style,
// keyed by the flag's (rule, paths) in a row of elements only, so the redraw after the write keeps the same button,
// focused, as Unmute. The words the status line says, and the key numbers' "3 (1 muted)".
import assert from "node:assert/strict";
import { test } from "node:test";
import { nmFamily, nmFlags, nmId, nmPanel, nmWords } from "../web/src/code/mutes.js";
import { cvMutedCount } from "../web/src/code/view.js";
import { tlParts } from "../web/src/history/timeline.js";
import { keyNumbers } from "../web/src/nav.js";
import { CODEBASE, DEFS } from "./helpers/paradigmFixture.ts";
import { RULES } from "../src/analyze/history/findings.ts";
import { hmLabel } from "../web/src/history/timemap.js";

const BREAK = ["layer-break:r1", ["src/api/a.ts", "src/db/q.ts"], null, 1];
const RUN = ["cyclomatic", ["src/api/a.ts"], "run", 0];
const CYCLE = ["file-cycle", ["src/api/a.ts", "src/api/b.ts"], null, 0];
const MOD = ["module-cycle", ["src/api", "src/db"], null, 0];
const HUB = ["hub", ["src/h.ts"], null, 0];
const NOW = [RUN, CYCLE, BREAK, MOD, HUB];

// @req ARCH-31
test("Now's flags on a file are those whose key names it (a module cycle names its modules), each in its family by its rule", () => {
  assert.deepEqual(nmFlags(NOW, "src/api/a.ts"), [RUN, CYCLE, BREAK]);
  assert.deepEqual([nmFlags(NOW, "src/db/q.ts"), nmFlags(NOW, "src/api"), nmFlags(NOW, "src/x.ts"), nmFlags(undefined, "src/a.ts")], [[BREAK], [MOD], [], []]);
  assert.deepEqual(["cyclomatic", "file-cycle", "module-cycle", "hub", "layer-break:r1"].map(nmFamily), ["complexity", "cycles", "cycles", "coupling", "coupling"]);
});

// @req ARCH-31
test("every state rule in RULES has its family and its description in the panel, so a new or renamed rule can't render an undefined one", () => {
  for (const r of Object.values(RULES)) {
    const rule = r.rule === "layer-break" ? "layer-break:r1" : r.rule;
    assert.equal(nmFamily(rule), r.family, r.rule);
    const html = nmPanel([[rule, ["src/a.ts", "src/b.ts"], null, 0]], "src/a.ts", { mute: true });
    assert.match(html, new RegExp(`<b>${hmLabel(r.family)}</b>`), r.rule);
    assert.match(html, /<span class="hm-why meta">[A-Z][^<:]+: /, `${r.rule}: what it finds`);
    assert.doesNotMatch(html, /undefined/, r.rule);
  }
});

// @req ARCH-31 UX-24
test("what the status line says of a flag: its family's label and what it names (a function, a break's import, else the file)", () => {
  assert.deepEqual([nmWords(BREAK, "src/api/a.ts"), nmWords(RUN, "src/api/a.ts"), nmWords(CYCLE, "src/api/b.ts"), nmWords(HUB, "src/h.ts")], [
    "Coupling and layering in src/api/a.ts → src/db/q.ts",
    "Complexity and change risk in src/api/a.ts#run",
    "Import cycles in src/api/b.ts",
    "Coupling and layering in src/h.ts",
  ]);
});

// @req ARCH-31 UX-24
test("the panel lists the selected file's Now flags, each row keyed by its (rule, paths) and holding only elements; with a change allowed, Mute is an aria-pressed toggle in the design's button style carrying the flag's key, Unmute when muted", () => {
  const html = nmPanel(NOW, "src/api/a.ts", { mute: true });
  const id = nmId(BREAK);
  assert.match(id, /^[a-z0-9]+$/);
  assert.notEqual(nmId(RUN), id);
  assert.equal(nmId(["layer-break:r1", ["src/api/a.ts", "src/db/q.ts"], null, 0]), id, "the same flag muted or not: the same row, so its button is kept");
  assert.match(html, /<h4 id="nm-sel-h">src\/api\/a\.ts<\/h4>/);
  assert.equal((html.match(/class="hm-flag nm-flag"/g) ?? []).length, 3);
  const row = html.match(new RegExp(`<li class="hm-flag nm-flag" id="nm-f-${id}">(.*?)</li>`))![1]!;
  assert.match(row, /^<span class="hm-line"><b>Coupling and layering<\/b> · rule <code>layer-break:r1<\/code>, muted<\/span><span class="hm-why meta">An import that breaks a layering rule in \.claude\/wit\.json: src\/api\/a\.ts → src\/db\/q\.ts\.<\/span><button [^>]*>Unmute<\/button>$/, "elements only");
  const button = row.match(/<button [^>]*>/)![0];
  assert.match(button, new RegExp(`type="button" class="btn hm-mute" id="nm-mute-${id}"`));
  assert.match(button, /aria-pressed="true"/);
  assert.equal(JSON.parse(button.match(/data-now-mute="([^"]*)"/)![1]!.replace(/&quot;/g, '"')).rule, "layer-break:r1");
  assert.match(html, /<b>Complexity and change risk<\/b> · rule <code>cyclomatic<\/code><\/span><span class="hm-why meta">A function over cyclomatic complexity 10: run\.<\/span><button [^>]*aria-pressed="false"[^>]*>Mute<\/button>/);
  assert.doesNotMatch(nmPanel(NOW, "src/api/a.ts", { mute: false }), /<button/, "no change allowed (a snapshot, the desktop app): no Mute");
  assert.equal(nmPanel(NOW, "src/x.ts", { mute: true }), "", "no Now flag on it: nothing");
  assert.match(nmPanel([["hub", ["<b>.ts"], null, 0]], "<b>.ts", { mute: true }), /&lt;b&gt;\.ts/, "escaped");
});

// @req ARCH-31
test("Now's stage panel: the selected file's flags with Mute in place of the bare selection line; no Now flags on it, the line as before", () => {
  const ctx = { nowHref: "#code", href: () => "#code", rangeHref: () => "#code?to=HEAD" };
  const base = { history: false, teaser: { ready: false, reason: null, range: { from: null } }, sheet: "side", sel: "src/api/a.ts", now: NOW, canMute: true };
  const p = tlParts(base, ctx).panel;
  assert.match(p, /<section class="hm-sel nm-sel"/);
  assert.match(p, /id="nm-mute-/);
  assert.doesNotMatch(p, /Selected: /);
  assert.doesNotMatch(tlParts({ ...base, canMute: false }, ctx).panel, /nm-mute-/);
  assert.match(tlParts({ ...base, sel: "src/x.ts" }, ctx).panel, /<p class="tl-sel">Selected: src\/x\.ts<\/p>/);
  assert.match(tlParts({ ...base, now: undefined }, ctx).panel, /Selected: src\/api\/a\.ts/);
});

// @req ARCH-31
test("the key numbers count a muted cycle or rule break and say so, \"3 (1 muted)\"; with none muted, as before", () => {
  const brk = (from: string, muted = false) => ({ rule: "r", from, to: "src/db/q.ts", line: 1, spec: "x", ...(muted ? { muted: true } : {}) });
  const a = { ...CODEBASE.system, key: { ...CODEBASE.system.key, ruleBreaks: 3, cycles: 1 }, ruleBreaks: [brk("a.ts", true), brk("b.ts"), brk("c.ts")], cycles: [{ members: ["x", "y"], edges: 2, muted: true }] };
  const by = Object.fromEntries(keyNumbers("code", { wit_codebase: a }, DEFS).map((n: any) => [n.id, n]));
  assert.deepEqual([by["arch.ruleBreaks"].display, by["arch.ruleBreaks"].value, by["arch.cycles"].display], ["3 (1 muted)", 3, "1 (1 muted)"], "a muted flag still counts");
  const plain = Object.fromEntries(keyNumbers("code", { wit_codebase: { ...a, ruleBreaks: [brk("a.ts")], cycles: [] } }, DEFS).map((n: any) => [n.id, n.display]));
  assert.deepEqual([plain["arch.ruleBreaks"], plain["arch.cycles"]], ["3", "1"]);
  assert.deepEqual([cvMutedCount(undefined, "cycles"), cvMutedCount(CODEBASE.none, "cycles")], [null, null], "no answer or no scan: nothing to say");
});
