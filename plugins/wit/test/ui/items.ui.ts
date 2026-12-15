/**
 * The hook, skill and agent switches in the Practices view (PRAC-23..PRAC-28), in headless Chrome
 * against a throwaway project and a throwaway home folder (CLAUDE_CONFIG_DIR, never ~/.claude):
 * three groups; the home folder's switches are disabled and switching them changes nothing; by
 * keyboard, a project skill and a project hook switch off (settings.json changes) and back on (the
 * exact bytes come back); `wit_action_undo item:<id>` also puts the bytes back; axe in light and
 * dark; nothing scrolls sideways at 360 px; every design shows the same three groups.
 * Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && node --test --import ./plugins/wit/test/setup.ts --test-concurrency=1 plugins/wit/test/ui/items.ui.ts
 * (WIT_UI_SHOTS=<dir> also saves the Practices view at 1440 px in light and dark.)
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { axe, openPage, settle, shots, skipWithoutChrome, uiSuite, type Page } from "../helpers/ui.ts";

const S = uiSuite("wit-ui-items", { extra: setUp });
const skip = skipWithoutChrome("Item switches UI test");

const PROJECT_SETTINGS = `{
  "hooks": {
    "Stop": [
      { "hooks": [ { "type": "command", "command": "echo project-stop" } ] }
    ]
  }
}
`;
const HOME_SETTINGS = `{\n  "hooks": { "PreToolUse": [ { "matcher": "Bash", "hooks": [ { "type": "command", "command": "echo home-guard" } ] } ] }\n}\n`;

const settingsFile = () => join(S.root, ".claude", "settings.json");
const homeSettings = () => join(S.tmp, "claude", "settings.json");
const stashFile = () => join(S.root, ".claude", "wit-disabled-hooks.json");
const read = (f: string) => (existsSync(f) ? readFileSync(f, "utf8") : null);

function setUp(root: string, tmp: string) {
  // The project: a skill and a Stop hook. The home folder: a skill and a PreToolUse hook.
  mkdirSync(join(root, ".claude", "skills", "lint"), { recursive: true });
  writeFileSync(join(root, ".claude", "skills", "lint", "SKILL.md"), "---\nname: lint\ndescription: lints\n---\nLint.\n");
  writeFileSync(join(root, ".claude", "settings.json"), PROJECT_SETTINGS);
  mkdirSync(join(tmp, "claude", "skills", "tidy"), { recursive: true });
  writeFileSync(join(tmp, "claude", "skills", "tidy", "SKILL.md"), "---\nname: tidy\ndescription: tidies\n---\nTidy.\n");
  writeFileSync(join(tmp, "claude", "settings.json"), HOME_SETTINGS);
}

/** The switch for a group's item by name, as the page shows it now (a fresh lookup each time: the view re-renders). */
const sw = (page: Page, group: string, name: string) =>
  page.evaluate(
    (g: string, n: string) => {
      const row = [...document.querySelectorAll(`#det-practices .it-group[data-group="${g}"] .it-row`)].find((r) => r.querySelector(".it-name")?.textContent === n);
      const b = row?.querySelector<HTMLButtonElement>("button.pr-sw");
      return b ? { id: b.dataset.id!, checked: b.getAttribute("aria-checked"), disabled: b.disabled, word: row!.querySelector(".it-word")!.textContent } : null;
    },
    group,
    name,
  );

/** Focuses an item's switch and presses Space, then waits for the page to show the new state. */
async function pressSpace(page: Page, id: string, want: "true" | "false") {
  await page.focus(`#det-practices button[data-id="${id}"]`);
  await page.keyboard.press("Space");
  await page.waitForFunction((i: string, w: string) => document.querySelector(`#det-practices button[data-id="${i}"]`)?.getAttribute("aria-checked") === w, { timeout: 15_000 }, id, want);
  await settle(page);
}

// @req PRAC-23 PRAC-25 PRAC-26 UI-8
test("three groups; home switches disabled and unchangeable; a project skill and hook switch off and back on by keyboard, the exact bytes restored", { skip }, async () => {
  const { page, errors } = await openPage(S, "#practices");
  await page.waitForFunction(() => document.querySelectorAll("#det-practices .it-group").length === 3, { timeout: 15_000 });
  assert.deepEqual(await page.$$eval("#det-practices .it-group", (gs) => gs.map((g) => (g as HTMLElement).dataset.group)), ["project", "wit", "home"]);
  assert.deepEqual(await page.$$eval("#det-practices .it-group h4", (hs) => hs.map((h) => h.firstChild!.textContent!.trim())), ["This project", "Wit", "Home directory"]);

  // The home folder's: shown on, disabled, and a click changes neither the switch nor the file.
  const homeBytes = read(homeSettings());
  for (const name of ["tidy", "echo"]) {
    const h = await sw(page, "home", name);
    assert.ok(h, `home ${name} listed`);
    assert.deepEqual([h!.checked, h!.disabled, h!.word], ["true", true, "on"], `home ${name}`);
    await page.evaluate((i: string) => document.querySelector<HTMLButtonElement>(`#det-practices button[data-id="${i}"]`)!.click(), h!.id);
    await settle(page);
    assert.equal((await sw(page, "home", name))!.checked, "true");
  }
  assert.ok(await page.$eval("#det-practices .it-group[data-group=home]", (g) => g.textContent!.includes("Set in your home folder")));
  // The API refuses a home item too, whatever the page does.
  const refused = await page.evaluate(async (id: string, root: string) => (await fetch("/api/wit_item_toggle", { method: "POST", headers: { "content-type": "application/json", "x-wit": "1" }, body: JSON.stringify({ id, on: false, project: root }) })).status, (await sw(page, "home", "tidy"))!.id, S.root);
  assert.notEqual(refused, 200);
  // The browser logs that deliberate refusal as a failed load: not one of the page's errors.
  const failed = errors.findIndex((e) => e.includes("status of 500"));
  if (failed >= 0) errors.splice(failed, 1);
  assert.equal(read(homeSettings()), homeBytes, "the home folder's settings are never written");

  // A project skill: off adds the deny rule; on puts the exact bytes back.
  const skill = (await sw(page, "project", "lint"))!;
  assert.deepEqual([skill.checked, skill.disabled, skill.word], ["true", false, "on"]);
  await pressSpace(page, skill.id, "false");
  assert.equal((await sw(page, "project", "lint"))!.word, "off");
  assert.notEqual(read(settingsFile()), PROJECT_SETTINGS);
  assert.deepEqual(JSON.parse(read(settingsFile())!).permissions.deny, ["Skill(lint)"]);
  await pressSpace(page, skill.id, "true");
  assert.equal(read(settingsFile()), PROJECT_SETTINGS, "the skill's switch back restores the exact bytes");

  // A project hook: off moves the entry into the stash; on puts it back, exact bytes, stash gone.
  const hook = (await sw(page, "project", "echo"))!;
  assert.deepEqual([hook.checked, hook.disabled], ["true", false]);
  await pressSpace(page, hook.id, "false");
  assert.equal(JSON.parse(read(settingsFile())!).hooks?.Stop, undefined);
  assert.equal(JSON.parse(read(stashFile())!).hooks[0].entry.command, "echo project-stop");
  await pressSpace(page, hook.id, "true");
  assert.equal(read(settingsFile()), PROJECT_SETTINGS, "the hook's switch back restores the exact bytes");
  assert.equal(read(stashFile()), null, "the stash goes when it is empty");

  // Off again, then `wit_action_undo item:<id>`: the bytes come back.
  await pressSpace(page, skill.id, "false");
  const undo = await page.evaluate(async (id: string, root: string) => (await fetch("/api/wit_action_undo", { method: "POST", headers: { "content-type": "application/json", "x-wit": "1" }, body: JSON.stringify({ id: `item:${id}`, project: root }) })).json(), skill.id, S.root);
  assert.equal(undo.restored, "bytes");
  assert.equal(read(settingsFile()), PROJECT_SETTINGS);
  assert.equal(read(homeSettings()), homeBytes);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req PRAC-23 UI-13
test("the switches pass axe in light and dark, and nothing scrolls sideways at 360 px", { skip }, async () => {
  for (const dark of [false, true]) {
    const { page, errors } = await openPage(S, "#practices", { dark });
    await page.waitForFunction(() => document.querySelectorAll("#det-practices .it-group").length === 3, { timeout: 15_000 });
    assert.deepEqual(await axe(page), [], dark ? "dark" : "light");
    if (shots) {
      const el = await page.$("#det-practices .it-wrap");
      await el!.scrollIntoView();
      await page.screenshot({ path: join(shots, `practices-items${dark ? "-dark" : ""}.png`), fullPage: true });
      await el!.screenshot({ path: join(shots, `practices-items-groups${dark ? "-dark" : ""}.png`) });
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  const { page } = await openPage(S, "#practices", { width: 360, height: 780 });
  await page.waitForFunction(() => document.querySelectorAll("#det-practices .it-group").length === 3, { timeout: 15_000 });
  const [w, inner] = (await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])) as [number, number];
  assert.ok(w <= inner, `the page is ${w}px wide in a ${inner}px window`);
  if (shots) await page.screenshot({ path: join(shots, "practices-items-360.png"), fullPage: true });
  await page.close();
});

for (const paradigm of ["samsara", "matrix", "bleach", "stormlight", "hybrid"]) {
  // @req PRAC-28
  test(`${paradigm}: the Practices view shows the same three groups, the home switches disabled`, { skip }, async () => {
    const { page, errors } = await openPage(S, "#practices", { paradigm });
    await page.waitForFunction(() => document.querySelectorAll("#det-practices .it-group").length === 3, { timeout: 15_000 });
    const groups = await page.$$eval("#det-practices .it-group", (gs) => gs.filter((g) => (g as HTMLElement).checkVisibility()).map((g) => (g as HTMLElement).dataset.group));
    assert.deepEqual(groups, ["project", "wit", "home"]);
    const home = await page.$$eval("#det-practices .it-group[data-group=home] button.pr-sw", (bs) => bs.map((b) => (b as HTMLButtonElement).disabled));
    assert.ok(home.length >= 2 && home.every(Boolean), `home switches ${home}`);
    assert.equal((await sw(page, "project", "lint"))!.disabled, false);
    assert.deepEqual(errors, []);
    await page.close();
  });
}
