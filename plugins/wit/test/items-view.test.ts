// The hook, skill and agent switches in the Practices view: pure data in, HTML out (PRAC-23).
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderItems, renderPractices } from "../web/src/views.js";

const item = (over: Record<string, unknown> = {}) => ({
  id: "skill:project:aaaaaaaaaaaa", kind: "skill", group: "project", name: "lint", file: ".claude/skills/lint/SKILL.md", on: true, readOnly: false, locked: null,
  used: true, also: [], capture: false, expect: "e1", off: "Off: Wit adds the deny rule `Skill(lint)` to .claude/settings.json.", ...over,
});
const group = (key: string, label: string, items: any[], readOnly = false) => ({
  key, label, readOnly, note: `${label} note`, on: items.filter((i) => i.on).length, total: items.length,
  kinds: ["hook", "skill", "agent"].map((kind) => ({ kind, label: { hook: "Hooks", skill: "Skills", agent: "Agents" }[kind], items: items.filter((i) => i.kind === kind) })),
});
const ITEMS = {
  on: 4, total: 6, note: "Changes take effect in your next session.",
  groups: [
    group("wit", "Wit", [item({ id: "hook:wit:1", kind: "hook", group: "wit", name: "session_start", event: "SessionStart", file: "wit: hooks/hooks.json", capture: true }), item({ id: "skill:wit:2", group: "wit", name: "wit:coach", on: false })]),
    group("project", "This project", [
      item(),
      item({ id: "hook:project:3", kind: "hook", name: "guard <x>", event: "PreToolUse", matcher: "Bash", file: ".claude/settings.json" }),
      item({ id: "skill:project:4", name: "dup", also: ["home"], locked: "Turned off by `Skill` in .claude/settings.json: change that rule by hand.", on: false }),
    ]),
    group("home", "Home directory", [item({ id: "skill:home:5", group: "home", name: "dup", readOnly: true, used: false, also: ["project"], file: "~/.claude/skills/dup/SKILL.md" })], true),
  ],
};

// @req PRAC-23
test("three groups under the practices, each split into hooks, skills and agents with counts", () => {
  const html = renderItems(ITEMS, { canToggle: true });
  const at = (s: string) => html.indexOf(s);
  assert.ok(at(">Wit <") > 0 && at(">Wit <") < at(">This project <") && at(">This project <") < at(">Home directory <"));
  assert.match(html, /<span data-metric="practices\.itemsOn">4 of 6 on<\/span>/);
  assert.match(html, /<h4 id="it-g-wit">Wit <span class="meta">1 of 2 on<\/span><\/h4>/);
  assert.match(html, /<h5>Hooks <span class="meta">\(1\)<\/span><\/h5>/);
  assert.match(html, /<h5>Agents <span class="meta">\(0\)<\/span><\/h5><p class="meta">None\.<\/p>/);
  assert.match(html, /This project note/);
  assert.match(html, /Changes take effect in your next session\./);
  const full = renderPractices({ now: 0, on: 0, total: 0, adherence: null, gain: { usd: 0, minutes: 0 }, tooEarly: 0, cards: [], items: ITEMS }, { canToggle: true });
  assert.ok(full.includes(html), "the Practices view ends with them");
  assert.equal(renderItems(undefined, {}), "", "an answer without items shows none");
});

// @req PRAC-23
test("every switch has its state as a word, its file and what off does; names are escaped", () => {
  const html = renderItems(ITEMS, { canToggle: true });
  assert.match(html, /<span class="it-word">on<\/span><button type="button" class="pr-sw" role="switch" aria-checked="true" aria-label="This project skill lint" data-act="item-toggle" data-id="skill:project:aaaaaaaaaaaa" data-on="false" data-expect="e1"><\/button>/);
  assert.match(html, /<span class="it-word">off<\/span><button type="button" class="pr-sw" role="switch" aria-checked="false" aria-label="Wit skill wit:coach" data-act="item-toggle" data-id="skill:wit:2" data-on="true" data-expect="e1"><\/button>/);
  assert.match(html, /guard &lt;x&gt;/);
  assert.match(html, /PreToolUse · Bash/);
  assert.match(html, /<span class="it-file">\.claude\/skills\/lint\/SKILL\.md<\/span>/);
  assert.match(html, /Off: Wit adds the deny rule `Skill\(lint\)`/);
  assert.match(html, /Off stops Wit collecting what it records/, "a capture hook says what off costs");
  assert.match(html, /Also in Home directory/);
  assert.match(html, /Not used: the one in This project wins/);
});

// @req PRAC-23
test("home switches and locked ones are disabled but show their state; the page that can't switch disables all", () => {
  const html = renderItems(ITEMS, { canToggle: true });
  assert.match(html, /aria-checked="true" aria-label="Home directory skill dup" data-act="item-toggle" data-id="skill:home:5" data-on="false" data-expect="e1" disabled aria-describedby="it-ro-home"><\/button>/);
  assert.match(html, /id="it-ro-home"[^>]*>Set in your home folder: shown, not changed here\.</);
  assert.match(html, /aria-checked="false" aria-label="This project skill dup" data-act="item-toggle" data-id="skill:project:4" data-on="true" data-expect="e1" disabled>/);
  assert.match(html, /Turned off by `Skill` in \.claude\/settings\.json/);
  const ro = renderItems(ITEMS, {});
  assert.equal((ro.match(/role="switch"/g) ?? []).length, (ro.match(/ disabled/g) ?? []).length);
  assert.match(ro, /wit serve/);
});

// @req PRAC-23
test("a project or home hook shows its command, so two hooks run by the same program are told apart; Wit's hooks don't repeat theirs", () => {
  const its = (over: Record<string, unknown>) => ({ ...ITEMS, groups: [group("project", "This project", [item({ id: "hook:project:9", kind: "hook", name: "echo", event: "Stop", command: "echo <done>", file: ".claude/settings.json", ...over })])] });
  assert.match(renderItems(its({}), { canToggle: true }), /<code class="it-cmd">echo &lt;done&gt;<\/code>/);
  const witOnly = { ...ITEMS, groups: [group("wit", "Wit", [item({ id: "hook:wit:9", kind: "hook", group: "wit", name: "session_start", event: "SessionStart", command: "node run.js session_start", file: "wit: hooks/hooks.json" })])] };
  assert.doesNotMatch(renderItems(witOnly, { canToggle: true }), /it-cmd/);
});
