/**
 * Mute and Unmute in Now (ARCH-31, UX-24) in headless Chrome, with history.db absent: History's fill is off, the store is
 * on disk (so history.db would be a file beside it), the file the warm-up's History teaser made is removed, and the
 * pages' History reads are answered "not ready" without reaching the server, so nothing asks History. Three files break the layering rule, the selected one's
 * break has Mute in Now's panel; Enter on it writes the mute, the Code tab's answer is read again, and the same button,
 * still focused, is Unmute (aria-pressed true); the status line says how to undo it; the file's glyph is slashed, its
 * fill drops, the legend gains Muted · 1 and the cell's name says muted; the Rule breaks key number reads "3 (1 muted)"
 * (a muted flag still counts). Enter again unmutes it and everything reads as before. In every design. A refused mute
 * or unmute says so in the status line and changes nothing.
 *
 * Run: npm run build && npx playwright test code-now-mute.spec
 */
import assert from "node:assert/strict";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { historyPath } from "../../src/core/history.ts";
import { scenario } from "../sim/scenario-types.ts";
import { DAY, NOW } from "../sim/time.ts";
import { openPage, settle, uiTest, type Page } from "./fixtures.ts";
import { seedScenario } from "./history.ts";

const mod = (name: string, imports: string[] = []) => `${imports.map((p, i) => `import { v as i${i} } from "${p}";\n`).join("")}export const v = "${name}";\nexport const ${name} = () => v${imports.map((_, i) => ` + i${i}`).join("")};\n`;
const breaks = scenario({
  name: "now-mute",
  steps: [
    {
      id: "c0", at: NOW - 3 * DAY, msg: "feat: start",
      files: { "src/db/q.ts": mod("q"), "src/api/a.ts": mod("a", ["../db/q.ts"]), "src/api/b.ts": mod("b", ["../db/q.ts"]), "src/api/c.ts": mod("c", ["../db/q.ts"]) },
      config: { architecture: { rules: [{ from: "src/api/**", mustNot: "src/db/**" }] } },
    },
  ],
  expect: {},
});

const test = uiTest("wit-now-mute", {
  extra: seedScenario(breaks),
  // The store on disk, so history.db would be a file beside it; History never fills.
  env: (tmp) => ({ WIT_DB: join(tmp, "data", "wit.db"), WIT_HISTORY_FILL: "off" }),
}, "running");
const DESIGNS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
const LINK = "#code?sel=src%2Fapi%2Fa.ts";
const BUTTON = "#hx-panel .nm-flag .hm-mute";

/** What Mute changes in Now: the button, focus, the status line, a's fill, glyph and name, the legend's Muted row and the Rule breaks key number. */
const shown = (page: Page) =>
  page.evaluate((sel) => {
    const b = document.querySelector<HTMLButtonElement & { mark?: number }>(sel);
    const a = document.querySelector('#hx-tree a.hx-cell[data-path="src/api/a.ts"]');
    return {
      pressed: b?.getAttribute("aria-pressed") ?? null,
      label: b?.textContent ?? null,
      focused: !!b && document.activeElement === b && b.mark === 1,
      status: document.querySelector("#hx-status")?.textContent ?? "",
      fill: [...(a?.classList ?? [])].find((c) => /^hx-s\d$/.test(c)) ?? null,
      slashed: !!a?.querySelector(".sc-g-coupling.sc-muted .sc-slash"),
      name: a?.getAttribute("aria-label") ?? "",
      muted: document.querySelector('.hx-legend [data-family="muted"] .hx-n')?.textContent ?? null,
      breaks: document.querySelector('.num-main[data-metric="arch.ruleBreaks"] .num-val')?.textContent?.trim() ?? null,
    };
  }, BUTTON);

// @req ARCH-31 UX-24
test("with history.db absent, Mute then Unmute in Now updates \"3 (1 muted)\" and keeps focus: Enter on Mute, the Code tab's answer read again, the same button pressed, the glyph slashed and the fill token changed; in every design", async ({ S, context }) => {
  const db = historyPath(S.root)!;
  for (const f of [db, `${db}-wal`, `${db}-shm`]) rmSync(f, { force: true });
  await context.route((u) => u.pathname.startsWith("/api/wit_evolution"), (r) => r.fulfill({ json: { ready: false, reason: null, readiness: null, range: { from: null, to: null } } }));
  for (const paradigm of DESIGNS) {
    const { page, errors } = await openPage(S, LINK, { paradigm });
    await page.waitForSelector(BUTTON, { timeout: 30_000 });
    await settle(page);
    const before = await shown(page);
    assert.equal(before.pressed, "false", paradigm);
    assert.equal(before.label, "Mute");
    assert.equal(before.breaks, "3", `${paradigm}: three rule breaks`);
    assert.notEqual(before.fill, "hx-s0", "the break colours a.ts");
    assert.equal(before.muted, null, "no Muted row yet");
    assert.doesNotMatch(before.name, /muted/);
    // Enter on the focused button (marked, so the test knows it is the same element after the redraw).
    await page.evaluate((sel) => { const b = document.querySelector<HTMLButtonElement & { mark?: number }>(sel)!; b.mark = 1; b.focus(); }, BUTTON);
    const read = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/wit_codebase", { timeout: 20_000 });
    await page.keyboard.press("Enter");
    await read;
    await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute("aria-pressed") === "true" && !!document.querySelector('.hx-legend [data-family="muted"]'), BUTTON, { timeout: 20_000 });
    await settle(page);
    const on = await shown(page);
    assert.equal(on.label, "Unmute", paradigm);
    assert.ok(on.focused, `${paradigm}: focus stays on the same button`);
    assert.equal(on.status, "Muted Coupling and layering in src/api/a.ts → src/db/q.ts; Undo with this button.");
    assert.equal(on.breaks, "3 (1 muted)", `${paradigm}: a muted flag still counts`);
    assert.notEqual(on.fill, before.fill, "the cell's fill token changed");
    assert.equal(on.fill, "hx-s0", "a's only flag is muted: it leaves the fill");
    assert.ok(on.slashed, "its glyph is slashed");
    assert.equal(on.muted, "1", "Muted · 1");
    assert.match(on.name, /muted/, "the cell's name says muted");
    // Enter again unmutes; focus stays.
    await page.keyboard.press("Enter");
    await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute("aria-pressed") === "false" && !document.querySelector('.hx-legend [data-family="muted"]'), BUTTON, { timeout: 20_000 });
    await settle(page);
    const off = await shown(page);
    assert.ok(off.focused, `${paradigm}: focus kept on Mute`);
    assert.equal(off.label, "Mute");
    assert.equal(off.status, "Unmuted Coupling and layering in src/api/a.ts → src/db/q.ts.");
    assert.equal(off.breaks, "3");
    assert.equal(off.fill, before.fill);
    assert.deepEqual(errors, [], paradigm);
    await page.close();
  }
  assert.equal(existsSync(db), false, "Now's Mute neither needs nor makes history.db");
});

// @req ARCH-31 UX-24
test("a refused mute in Now says so in the status line (\"Couldn't mute …\") and leaves the button unpressed and the key number as it was", async ({ S, context }) => {
  await context.route((u) => u.pathname.startsWith("/api/wit_evolution"), (r) => r.fulfill({ json: { ready: false, reason: null, readiness: null, range: { from: null, to: null } } }));
  await context.route((u) => u.pathname === "/api/wit_mute", (r) => r.fulfill({ status: 409, json: { error: "Refused: cyclomatic in src/api/a.ts isn't a flag in Now: read the page again" } }));
  const { page, errors } = await openPage(S, LINK);
  await page.waitForSelector(BUTTON, { timeout: 30_000 });
  await settle(page);
  await page.focus(BUTTON);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("#hx-status")?.textContent?.startsWith("Couldn't"), null, { timeout: 20_000 });
  const s = await shown(page);
  assert.equal(s.status, "Couldn't mute Coupling and layering in src/api/a.ts → src/db/q.ts: Refused: cyclomatic in src/api/a.ts isn't a flag in Now: read the page again.");
  assert.deepEqual([s.pressed, s.label, s.breaks, s.muted], ["false", "Mute", "3", null], "nothing was muted");
  assert.deepEqual(errors.filter((e) => !/409/.test(e)), []);
  await page.close();
});

// @req ARCH-31 UX-24
test("a refused unmute in Now says so in the status line (\"Couldn't unmute …\") and leaves the button pressed and the key number muted", async ({ S, context }) => {
  await context.route((u) => u.pathname.startsWith("/api/wit_evolution"), (r) => r.fulfill({ json: { ready: false, reason: null, readiness: null, range: { from: null, to: null } } }));
  const { page, errors } = await openPage(S, LINK);
  await page.waitForSelector(BUTTON, { timeout: 30_000 });
  await settle(page);
  await page.focus(BUTTON);
  await page.keyboard.press("Enter");
  await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute("aria-pressed") === "true", BUTTON, { timeout: 20_000 });
  await settle(page);
  const refuse = (u: URL) => u.pathname === "/api/wit_unmute";
  await context.route(refuse, (r) => r.fulfill({ status: 409, json: { error: "Refused: no such mute" } }));
  await page.focus(BUTTON);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("#hx-status")?.textContent?.startsWith("Couldn't"), null, { timeout: 20_000 });
  const s = await shown(page);
  assert.equal(s.status, "Couldn't unmute Coupling and layering in src/api/a.ts → src/db/q.ts: Refused: no such mute.");
  assert.deepEqual([s.pressed, s.label, s.breaks, s.muted], ["true", "Unmute", "3 (1 muted)", "1"], "still muted");
  // Leave the project as it was: unmute for real.
  await context.unroute(refuse);
  await page.focus(BUTTON);
  await page.keyboard.press("Enter");
  await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute("aria-pressed") === "false", BUTTON, { timeout: 20_000 });
  assert.deepEqual(errors.filter((e) => !/409/.test(e)), []);
  await page.close();
});
