/**
 * What only Google Earth does, in headless Chrome: a placemark's balloon (region altitude); the
 * altitude + and −, the time slider, every placemark and ⓘ and the search box by keyboard; the
 * fly-to is a transition that prefers-reduced-motion turns off. What every paradigm must do (axe
 * in light and dark, 360 px, the arrows along the tabs, no other host) is in paradigms.ui.ts.
 * Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && node --test --import ./plugins/wit/test/setup.ts --test-concurrency=1 plugins/wit/test/ui/earth.ui.ts
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { axe, openPage, shots, skipWithoutChrome, uiSuite, type OpenOptions, type Page } from "../helpers/ui.ts";

const S = uiSuite("wit-earth-ui");
const skip = skipWithoutChrome("Earth UI test");
/** Opens a hash in Google Earth and waits for the view to fill. */
const open = (hash: string, opts: OpenOptions = {}) => openPage(S, hash, { ...opts, paradigm: "earth" });

/** Presses Tab until the focus matches `sel`, checking it shows a focus ring; returns the path taken. */
async function tabTo(page: Page, sel: string, max = 90) {
  const path: string[] = [];
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    const here = await page.evaluate((s: string) => {
      const a = document.activeElement as HTMLElement | null;
      return { hit: !!a?.matches(s), name: `${a?.id || a?.dataset.act || a?.tagName}:${(a?.getAttribute("aria-label") ?? a?.textContent ?? "").trim().slice(0, 24)}`, outline: a ? getComputedStyle(a).outlineStyle : "none" };
    }, sel);
    path.push(here.name);
    if (here.hit) {
      assert.notEqual(here.outline, "none", `${sel} shows a focus ring`);
      return path;
    }
  }
  throw new Error(`never reached ${sel}: ${path.join(" → ")}`);
}

// @req UX-4 UI-13 UI-9
test("earth: a placemark's balloon (region altitude) is axe clean in light and dark, and its card and pin are marked open", { skip }, async () => {
  for (const dark of [false, true]) {
    const { page, errors } = await open("#flow?metric=dora.leadTime", { dark });
    assert.ok(await page.$("#sum-flow .earth-alt-region .earth-balloon #why-panel"), "the Why? opens as a balloon");
    assert.ok(await page.$("#sum-flow .earth-pin.earth-open"), "its pin stands out");
    assert.deepEqual(await axe(page), [], dark ? "dark" : "light");
    if (shots) await page.screenshot({ path: join(shots, `flow-region${dark ? "-dark" : ""}.png`), fullPage: true });
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req UX-7 UI-13 UX-4
test("earth by keyboard: the time slider, every placemark and ⓘ, the altitude + and −, the details button and the search box", { skip }, async () => {
  const { page, errors } = await open("#cost");
  // The time slider: each stop is a button; Enter moves the range.
  await tabTo(page, "#tab-cost");
  await tabTo(page, '#ranges button[data-r="30d"]');
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash.includes("range=30d"));
  await page.waitForFunction(() => !!document.querySelector("#sum-cost .earth-view .info"));
  // Every placemark and its ⓘ, then the altitude controls and the details button, all reachable.
  await page.focus('#ranges button[data-r="30d"]');
  const ids = await page.$$eval("#sum-cost [data-act=why]", (els) => els.map((e) => (e as HTMLElement).dataset.metric!));
  for (const id of ids) {
    await tabTo(page, `[data-act=why][data-metric="${id}"]`);
    await tabTo(page, `[data-act=info][data-metric="${id}"]`, 2);
  }
  await page.focus("#ranges button[aria-pressed=true]");
  await tabTo(page, "#sum-cost .earth-in");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash.includes("details=1") && !!document.querySelector("#sum-cost .earth-alt-street"));
  assert.equal(await page.$eval("#det-cost", (d) => (d as HTMLElement).hidden), false, "+ descends to street level");
  await page.focus("#ranges button[aria-pressed=true]");
  await tabTo(page, "#sum-cost .earth-out");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => !location.hash.includes("details=1") && !!document.querySelector("#sum-cost .earth-alt-orbit"));
  // A placemark by keyboard opens its balloon (region); − closes it again (orbit).
  await page.focus(`[data-act=why][data-metric="${ids[1]}"]`);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => !!document.querySelector("#sum-cost .earth-alt-region #why-panel"));
  await page.focus("#ranges button[aria-pressed=true]");
  await tabTo(page, "#sum-cost .earth-out");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => !location.hash.includes("metric=") && !!document.querySelector("#sum-cost .earth-alt-orbit"));
  await page.focus("#ranges button[aria-pressed=true]");
  await tabTo(page, "#sum-cost .earth-descend");
  // ⌘K: Earth's search box opens the palette.
  await page.keyboard.down("Control");
  await page.keyboard.press("k");
  await page.keyboard.up("Control");
  await page.waitForSelector("#pal:not([hidden])");
  await page.keyboard.type("why is ci slow");
  await page.waitForFunction(() => document.querySelector("#pal li[aria-selected=true]")?.textContent?.includes("CI"));
  assert.deepEqual(await axe(page), [], "the search box");
  if (shots) await page.screenshot({ path: join(shots, "search.png") });
  await page.keyboard.press("Escape");
  assert.deepEqual(errors, []);
  await page.close();
});

/** Animations running in the page now (CSS animations and transitions). */
const running = (page: Page) => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").map((a) => (a as CSSTransition).transitionProperty ?? (a as CSSAnimation).animationName));

// @req UX-7 UI-13
test("earth motion: the fly-to between altitudes is a transition; under prefers-reduced-motion every level change is instant and nothing moves", { skip }, async () => {
  const moving = await open("#flow", { motion: true });
  await moving.page.$eval("#sum-flow .earth-descend", (b) => (b as HTMLElement).click());
  await moving.page.waitForFunction(() => !!document.querySelector("#sum-flow .earth-alt-street"));
  assert.ok((await running(moving.page)).includes("--earth-zz"), "the globe flies down");
  await moving.page.close();
  const still = await open("#flow?metric=dora.leadTime");
  assert.deepEqual(await running(still.page), [], "no pulse, no glint");
  await still.page.$eval("#sum-flow .earth-descend", (b) => (b as HTMLElement).click());
  await still.page.waitForFunction(() => !!document.querySelector("#sum-flow .earth-alt-street"));
  assert.deepEqual(await running(still.page), [], "no fly-to");
  const z = await still.page.$eval("#panel-flow", (p) => getComputedStyle(p).getPropertyValue("--earth-zz").trim());
  assert.equal(z, "3.2", "already at street level");
  assert.deepEqual([...moving.errors, ...still.errors], []);
  await still.page.close();
});
