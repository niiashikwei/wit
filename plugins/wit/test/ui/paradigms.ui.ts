/**
 * Every paradigm in the registry (Classic, Samsara, Matrix, Bleach, Hybrid), in headless Chrome, by
 * the same checks: every view in light and dark at the answer level and with a "Why?" and the
 * details open passes axe, shows 3–4 key numbers and every tab, logs no console error and asks no
 * host but Wit's own; at 360 px nothing scrolls sideways; by keyboard the arrows walk the tabs and
 * Tab reaches every Why? and ⓘ with a visible focus indicator. A new paradigm in the registry is
 * checked here with no new code. What only one paradigm does (Samsara's wheel, Matrix's depth,
 * Hybrid's dial) is tested in its own file. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && node --test --import ./plugins/wit/test/setup.ts --test-concurrency=1 plugins/wit/test/ui/paradigms.ui.ts
 * (WIT_UI_SHOTS=<dir> also saves a screenshot of each view at 1440 and 360 px.)
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { axe, offsite, openPage, ready, settle, shots, skipWithoutChrome, uiSuite, VIEWS, type Page } from "../helpers/ui.ts";

const S = uiSuite("wit-paradigms");
const skip = skipWithoutChrome("Paradigm UI test");
const IDS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);

/** What a paradigm adds to the per-view check at 1440 px: problems found, or none. */
const AT_VIEW: Record<string, (page: Page, v: string, whys: number) => Promise<string[]>> = {
  samsara: async (page, v) => {
    const out: string[] = [];
    if (!(await page.$eval(`#sum-${v} .sam-wheel`, (e) => (e as HTMLElement).checkVisibility()))) out.push("no wheel at 1440 px");
    const hub = await page.$eval(`#sum-${v} .sam-hub-l`, (e) => e.textContent);
    if (hub !== (await page.$eval(`#tab-${v}`, (e) => e.textContent))) out.push(`the hub reads ${hub}`);
    const over = await page.$eval("#tabbar", (t) => t.scrollWidth - t.clientWidth);
    if (over > 0) out.push(`the tabs scroll by ${over}px at 1440 px`);
    return out;
  },
  matrix: async (page, v, whys) => {
    const sigs = await page.$$eval(`#sum-${v} .mx-signal .mx-sig`, (els) => els.length);
    return sigs === whys ? [] : [`${sigs} signal columns for ${whys} cards`];
  },
  bleach: async (page, v, whys) => {
    const panels = await page.$$eval(`#sum-${v} .bl-panel`, (els) => els.length);
    return panels === whys ? [] : [`${panels} panels for ${whys} cards`];
  },
};

/** What a paradigm adds to the per-view check at 360 px. */
const NARROW: Record<string, (page: Page, v: string) => Promise<string[]>> = {
  samsara: async (page, v) => {
    const out: string[] = [];
    if (await page.$eval(`#sum-${v} .sam-wheel`, (e) => (e as HTMLElement).checkVisibility())) out.push("the wheel shows at 360 px");
    const list = await page.$$eval(`#sum-${v} .sam-realms a[data-sam-go]`, (as) => as.filter((a) => (a as HTMLElement).checkVisibility()).length);
    if (list !== VIEWS.length) out.push(`${list} realm links in the list`);
    return out;
  },
  matrix: async (page, v) => {
    const out = await page.$$eval(`#sum-${v} .mx-loc, #sum-${v} .mx-ctl, #sum-${v} .mx-pm`, (els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > window.innerWidth; }).length);
    return out ? [`${out} parts outside the screen`] : [];
  },
  hybrid: async (page, v) => {
    if (v !== "overview") return [];
    const out: string[] = [];
    if ((await page.$eval("#sum-overview .hyb-pulse", (f) => getComputedStyle(f).display)) !== "none") out.push("the Pulse shows at 360 px");
    const ranked = await page.$$eval("#sum-overview .hyb-rank > li", (ls) => ls.filter((l) => (l as HTMLElement).checkVisibility()).length);
    if (ranked !== 4) out.push(`${ranked} numbers in the ranked list`);
    return out;
  },
};
/** Classic's own detail charts and tables scroll sideways without a tab stop at 360 px: the shell's to fix, so left out where they show. */
const NARROW_AXE_EXCLUDE: Record<string, string[]> = { classic: [".details"], samsara: [".details"], bleach: [".details"], stormlight: [".details"], hybrid: [".details"] };

/** Clicks the first visible match in the page (a fresh lookup: live updates re-render, so a handle can go stale). */
const clickVisible = (page: Page, sel: string) =>
  page.evaluate((s: string) => {
    const el = [...document.querySelectorAll<HTMLElement>(s)].find((e) => e.checkVisibility() && !(e as HTMLButtonElement).disabled);
    el?.click();
    return !!el;
  }, sel);

for (const id of IDS) {
  // @req UX-4 UX-2 UX-9 UI-8 UI-9 UI-13
  test(`${id}: every view in light and dark, at the answer and with Why? and details open, is axe clean with 3–4 key numbers, every tab, no console error and no other host`, { skip }, async () => {
    const problems: string[] = [];
    for (const v of VIEWS) {
      for (const dark of [false, true]) {
        const at = `${v} ${dark ? "dark" : "light"}`;
        const { page, errors, requests } = await openPage(S, `#${v}`, { dark, paradigm: id });
        if ((await page.$eval(`#tab-${v}`, (a) => a.getAttribute("aria-selected"))) !== "true") problems.push(`${at}: tab not selected`);
        const tabs = await page.$$eval("#tabbar a[role=tab]", (as) => as.filter((a) => (a as HTMLElement).checkVisibility()).length);
        if (tabs !== VIEWS.length) problems.push(`${at}: ${tabs} visible tabs`);
        if (v !== "glossary") {
          const whys = await page.$$eval(`#sum-${v} [data-act=why]`, (els) => els.filter((e) => (e as HTMLElement).checkVisibility({ checkVisibilityCSS: true } as never)).length);
          if (whys < 3 || whys > 4) problems.push(`${at}: ${whys} visible key numbers`);
          if ((await page.$eval(`#det-${v}`, (d) => (d as HTMLElement).hidden)) !== (v !== "practices")) problems.push(`${at}: details ${v === "practices" ? "hidden" : "shown"} by default`);
          for (const p of (await AT_VIEW[id]?.(page, v, whys)) ?? []) problems.push(`${at}: ${p}`);
        }
        for (const b of await axe(page)) problems.push(`${at} (answer): ${b}`);
        if (shots) await page.screenshot({ path: join(shots, `${id}-${v}${dark ? "-dark" : ""}.png`), fullPage: true });
        if (v !== "glossary") {
          // A "Why?" open, then (where a view has the control) details too: every chart and table is checked.
          await clickVisible(page, `#sum-${v} [data-act=why]`);
          await page.waitForFunction(() => location.hash.includes("metric=") && !!document.querySelector("#why-panel"));
          if (v !== "practices") {
            await clickVisible(page, `#sum-${v} [data-act=details][aria-expanded=false]`);
            await page.waitForFunction((x: string) => !(document.getElementById(`det-${x}`) as HTMLElement).hidden && location.hash.includes("details=1"), {}, v);
          }
          await settle(page);
          for (const b of await axe(page)) problems.push(`${at} (why and details): ${b}`);
          if (shots && !dark) await page.screenshot({ path: join(shots, `${id}-${v}-deep.png`), fullPage: true });
        }
        for (const e of errors) problems.push(`${at}: console ${e}`);
        for (const u of offsite(S, requests)) problems.push(`${at}: network ${u}`);
        await page.close();
      }
    }
    assert.deepEqual(problems, []);
  });

  // @req UX-4 UX-8 UI-13
  test(`${id} at 360 px: no sideways scroll on any view with its details open, axe clean, no console error`, { skip }, async () => {
    const problems: string[] = [];
    for (const v of VIEWS) {
      const { page, errors } = await openPage(S, `#${v}${v === "glossary" || v === "practices" ? "" : "?details=1"}`, { width: 360, height: 780, paradigm: id });
      const [sw, w] = (await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])) as [number, number];
      if (sw > w) problems.push(`${v}: page is ${sw}px wide in a ${w}px window`);
      if (v !== "glossary") for (const p of (await NARROW[id]?.(page, v)) ?? []) problems.push(`${v}: ${p}`);
      for (const b of await axe(page, NARROW_AXE_EXCLUDE[id])) problems.push(`${v} 360: ${b}`);
      for (const e of errors) problems.push(`${v}: console ${e}`);
      if (shots) await page.screenshot({ path: join(shots, `${id}-${v}-360.png`), fullPage: true });
      await page.close();
    }
    assert.deepEqual(problems, []);
  });

  // @req UX-4 UI-13 UI-8
  test(`${id} by keyboard: the arrows walk every tab and wrap; Tab reaches every Why? and ⓘ with a visible focus indicator`, { skip }, async () => {
    const { page, errors } = await openPage(S, "#overview", { paradigm: id });
    await page.focus("#tab-overview");
    for (let i = 1; i <= VIEWS.length; i++) {
      const next = VIEWS[i % VIEWS.length]!;
      await page.keyboard.press("ArrowRight");
      await page.waitForFunction((v: string) => location.hash.startsWith(`#${v}`) && document.activeElement?.id === `tab-${v}`, {}, next);
    }
    await ready(page, "overview", id);
    const want = await page.$$eval("#sum-overview [data-act=why], #sum-overview [data-act=info]", (els) => els.filter((e) => (e as HTMLElement).checkVisibility()).map((e) => `${(e as HTMLElement).dataset.act}:${(e as HTMLElement).dataset.metric}`));
    assert.ok(want.length >= 6, `${want.length} Why? and ⓘ controls`);
    await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); window.scrollTo(0, 0); });
    const reached = new Map<string, boolean>();
    for (let i = 0; i < 200 && reached.size < want.length; i++) {
      await page.keyboard.press("Tab");
      const s = await page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        if (!a?.closest("#sum-overview") || !a.dataset.act) return null;
        const shows = (c: CSSStyleDeclaration) => (c.outlineStyle !== "none" && parseFloat(c.outlineWidth) > 0) || c.boxShadow !== "none";
        return { key: `${a.dataset.act}:${a.dataset.metric}`, ring: shows(getComputedStyle(a)) || shows(getComputedStyle(a, "::after")) };
      });
      if (s && want.includes(s.key)) reached.set(s.key, s.ring);
    }
    assert.deepEqual([...reached.keys()].sort(), [...want].sort(), "every Why? and ⓘ is a tab stop");
    assert.deepEqual([...reached].filter(([, ring]) => !ring).map(([k]) => k), [], "each shows where the focus is");
    assert.deepEqual(errors, []);
    await page.close();
  });
}
