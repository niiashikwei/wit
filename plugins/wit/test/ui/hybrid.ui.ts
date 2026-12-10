/**
 * What only Hybrid does, in headless Chrome: its reading-level dial by keyboard (first in the
 * summary, Enter on a number keeps focus, 4 opens details) and its motion (none under reduced
 * motion, only short state transitions otherwise). What every paradigm must do (axe in light and
 * dark at every level, 360 px with the Pulse giving way, the arrows along the tabs, no other host)
 * is in paradigms.ui.ts. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && node --test --import ./plugins/wit/test/setup.ts --test-concurrency=1 plugins/wit/test/ui/hybrid.ui.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { openPage, skipWithoutChrome, uiSuite, type OpenOptions, type Page } from "../helpers/ui.ts";

const S = uiSuite("wit-hyb");
const skip = skipWithoutChrome("Hybrid UI test");
/** Opens a hash in Hybrid and waits for the view to fill. */
const open = (hash: string, opts: OpenOptions = {}) => openPage(S, hash, { ...opts, paradigm: "hybrid" });

/** The focused element: a name for it, and whether a focus ring shows (on it, or on the tile's ::after for a key number). */
const focused = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement as HTMLElement;
    const ring = (el: Element, pseudo?: string) => { const c = getComputedStyle(el, pseudo); return c.outlineStyle !== "none" && parseFloat(c.outlineWidth) >= 2; };
    return { id: a.id, act: a.dataset.act ?? "", metric: a.dataset.metric ?? "", tag: a.tagName, ring: ring(a) || (a.classList.contains("hyb-num") && ring(a, "::after")) };
  });


// @req UX-8 UX-4 UI-13
test("hybrid by keyboard: Tab reaches the dial first, then every Why? and ⓘ with a visible ring; Enter opens Why? and keeps focus; the dial opens details", { skip }, async () => {
  const { page, errors } = await open("#flow");
  const stops: Awaited<ReturnType<typeof focused>>[] = [];
  for (let i = 0; i < 80 && !stops.some((s) => s.id === "hyb-more-flow"); i++) {
    await page.keyboard.press("Tab");
    stops.push(await focused(page));
  }
  const inSummary = stops.slice(stops.findIndex((s) => s.id === "hyb-dial4-flow"));
  assert.ok(inSummary.length > 1, `reached the dial: ${stops.map((s) => s.id || s.act || s.tag).join(" ")}`);
  for (const s of inSummary) assert.ok(s.ring, `a focus ring on ${s.id || s.act}`);
  const metrics = ["dora.deployFrequency", "dora.leadTime", "dora.changeFailureRate", "ci.criticalPath"];
  for (const m of metrics) {
    assert.ok(inSummary.some((s) => s.act === "why" && s.metric === m && s.id === `hyb-why-flow-${m.replace(/\./g, "-")}`), `Why? ${m}`);
    assert.ok(inSummary.some((s) => s.act === "info" && s.metric === m), `ⓘ ${m}`);
  }
  assert.equal(inSummary[0]!.id, "hyb-dial4-flow", "the dial comes first");
  // Enter on a key number opens its Why?; the re-render keeps focus on the same number.
  await page.focus("#hyb-why-flow-dora-leadTime");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash.includes("metric=dora.leadTime") && !!document.querySelector("#sum-flow #why-panel"));
  assert.equal((await focused(page)).id, "hyb-why-flow-dora-leadTime");
  assert.equal(await page.$eval("#hyb-why-flow-dora-leadTime", (b) => b.getAttribute("aria-expanded")), "true");
  assert.equal(await page.$eval("#hyb-dial3-flow", (b) => [b.getAttribute("data-act"), b.getAttribute("aria-current")].join(" ")), "close-why step");
  // The dial's 4 by keyboard: details open, focus stays on the dial.
  await page.focus("#hyb-dial4-flow");
  await page.keyboard.press("Space");
  await page.waitForFunction(() => !(document.getElementById("det-flow") as HTMLElement).hidden);
  assert.equal((await focused(page)).id, "hyb-dial4-flow");
  assert.ok(await page.$("#sum-flow .hyb-twin [role=region][tabindex='0'] table caption"), "the table twin, a focusable named region");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-8 UI-13 UX-4
test("hybrid motion: reduced motion runs no animation or transition; without the preference, only short state transitions", { skip }, async () => {
  const motion = (page: Page) =>
    page.evaluate(() => {
      const els = [...document.querySelectorAll("#main *, .top *")];
      const moving = els.filter((e) => { const c = getComputedStyle(e); return c.transitionDuration.split(",").some((d) => parseFloat(d) > 0) || c.animationName !== "none"; });
      return { animations: document.getAnimations().length, moving: moving.length, longest: Math.max(0, ...els.map((e) => Math.max(...getComputedStyle(e).transitionDuration.split(",").map((d) => parseFloat(d))))) };
    });
  const { page, errors } = await open("#overview");
  await page.click("#sum-overview .hyb-num");
  await page.waitForSelector("#sum-overview #why-panel");
  const reduced = await motion(page);
  assert.deepEqual([reduced.animations, reduced.moving], [0, 0], "nothing moves under prefers-reduced-motion: reduce");
  await page.close();
  const free = await open("#overview", { motion: true });
  const m = await motion(free.page);
  assert.ok(m.moving > 0, "hover and selection transitions exist when motion is welcome");
  assert.ok(m.longest <= 0.25, `transitions stay short (${m.longest}s)`);
  assert.deepEqual([...errors, ...free.errors], []);
  await free.page.close();
});
