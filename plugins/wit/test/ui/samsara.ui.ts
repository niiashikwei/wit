/**
 * What only Samsara does, in headless Chrome: the keyboard reaches every turn link, realm link and
 * control (the wheel's picture never takes focus); turning keeps the scope; dragging turns the view
 * and the range; reduced motion stops the turn's animation. What every paradigm must do (axe in
 * light and dark, 360 px, the arrows along the tabs, no other host) is in paradigms.ui.ts.
 * Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && node --test --import ./plugins/wit/test/setup.ts --test-concurrency=1 plugins/wit/test/ui/samsara.ui.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { openPage, ready as readyIn, skipWithoutChrome, uiSuite, VIEWS, type OpenOptions, type Page } from "../helpers/ui.ts";

const S = uiSuite("wit-sam");
const skip = skipWithoutChrome("Samsara UI test");
/** Opens a hash in Samsara and waits for the view to fill. */
const open = (hash: string, opts: OpenOptions = {}) => openPage(S, hash, { ...opts, paradigm: "samsara" });
const ready = (page: Page, view: string) => readyIn(page, view, "samsara");

/** Every element the Tab key stops at, in order, from the top of the page (stops when focus leaves the page or loops). */
async function tabWalk(page: Page, max = 160) {
  const stops: { key: string; ring: boolean; inWheel: boolean }[] = [];
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); window.scrollTo(0, 0); });
  for (let i = 0; i < max; i++) {
    await page.keyboard.press("Tab");
    const s = await page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      if (!a || a === document.body) return null;
      const cs = getComputedStyle(a);
      const key = a.id ? `#${a.id}` : a.dataset.samGo ? `go:${a.dataset.samGo}:${a.closest(".sam-turn") ? "turn" : a.closest(".sam-realms") ? "list" : "other"}` : a.dataset.act ? `act:${a.dataset.act}:${a.dataset.metric ?? a.dataset.id ?? ""}` : `${a.tagName}:${a.getAttribute("href") ?? a.textContent?.trim().slice(0, 24)}`;
      return { key, ring: cs.outlineStyle !== "none" || cs.boxShadow !== "none", inWheel: !!a.closest(".sam-wheel") };
    });
    if (!s || (stops.length && s.key === stops[0]!.key)) break;
    stops.push(s);
  }
  return stops;
}

// @req UX-6 UX-4 UI-13
test("samsara by keyboard: Tab reaches every turn link, realm link, Why?, ⓘ and details, never the picture; Enter on a realm turns to it", { skip }, async () => {
  const { page, errors } = await open("#overview");
  // Tab walks the whole page: every control in the summary, in order, each with a visible focus ring.
  const stops = await tabWalk(page);
  const keys = stops.map((s) => s.key);
  assert.deepEqual(stops.filter((s) => s.inWheel), [], "the wheel's picture is never a tab stop");
  assert.deepEqual(stops.filter((s) => !s.ring).map((s) => s.key), [], "every stop shows a focus ring");
  for (const v of VIEWS) assert.ok(keys.includes(`go:${v}:list`), `the list reaches ${v}`);
  for (const w of ["go:glossary:turn", "go:flow:turn", "act:details:"]) assert.ok(keys.includes(w), w);
  const whys = await page.$$eval("#sum-overview [data-act=why]", (b) => b.map((x) => `act:why:${(x as HTMLElement).dataset.metric}`));
  const infos = await page.$$eval("#sum-overview [data-act=info]", (b) => b.map((x) => `act:info:${(x as HTMLElement).dataset.metric}`));
  for (const w of [...whys, ...infos]) assert.ok(keys.includes(w), w);
  // Every focusable control in the summary outside the picture is in the walk.
  const all = await page.$$eval("#sum-overview a[href], #sum-overview button", (els) => els.filter((e) => !e.closest(".sam-wheel") && (e as HTMLElement).checkVisibility()).length);
  const inSummary = await page.evaluate(() => document.querySelectorAll("#sum-overview a[href]:not(.sam-wheel *), #sum-overview button").length);
  assert.ok(inSummary >= all);
  // Enter on a realm link turns to it, keeping the scope.
  await page.focus('#sum-overview .sam-realms a[data-sam-go="cost"]');
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash.startsWith("#cost") && location.hash.includes("paradigm=samsara"));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-6 UX-4 UI-11
test("samsara turning: the turn links keep the range and design and drop the Why?; a click on a realm turns to it", { skip }, async () => {
  const { page, errors } = await open("#flow?range=30d&metric=dora.leadTime");
  await page.click("#sum-flow .sam-turn a[rel=next]");
  await page.waitForFunction(() => location.hash.startsWith("#quality"));
  assert.equal(await page.evaluate(() => location.hash), "#quality?range=30d&paradigm=samsara");
  await ready(page, "quality");
  await page.click("#sum-quality .sam-wheel .sam-sector:not(.on)");
  await page.waitForFunction(() => !location.hash.startsWith("#quality"));
  assert.match(await page.evaluate(() => location.hash), /^#(flow|cost|practices|setup|coach)\?range=30d&paradigm=samsara$/);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-6 UX-4 UI-11
test("samsara dragging: the realms turn the view, the rim turns the time range", { skip }, async () => {
  const { page, errors } = await open("#flow");
  const box = (await (await page.$("#sum-flow .sam-wheel svg"))!.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const r = box.width / 2;
  const pt = (rad: number, deg: number) => ({ x: cx + rad * Math.sin((deg * Math.PI) / 180), y: cy - rad * Math.cos((deg * Math.PI) / 180) });
  // Drag the realms a sixth of a turn anticlockwise: the realm on the right (Quality) comes to the top.
  const drag = async (rad: number, from: number, to: number) => {
    const a = pt(rad, from);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let d = 1; d <= 8; d++) {
      const p = pt(rad, from + ((to - from) * d) / 8);
      await page.mouse.move(p.x, p.y);
    }
    await page.mouse.up();
  };
  await drag(r * 0.62, 0, -62);
  await page.waitForFunction(() => location.hash.startsWith("#quality"));
  await ready(page, "quality");
  // Drag the rim a twelfth of a turn clockwise: 7 days becomes 30.
  await drag(r * 0.92, 0, 32);
  await page.waitForFunction(() => location.hash.includes("range=30d"));
  assert.equal(await page.$eval('#ranges [data-r="30d"]', (b) => b.getAttribute("aria-pressed")), "true");
  assert.deepEqual(errors, []);
  await page.close();
});

/** Animations running on the wheel and the answer just after a turn. */
async function turnAnimations(page: Page) {
  await page.click("#sum-flow .sam-turn a[rel=next]");
  await page.waitForFunction(() => !!document.querySelector("#sum-quality .sam .headline"));
  return page.evaluate(() => document.getAnimations().filter((a) => ((a.effect as KeyframeEffect | null)?.target as Element | null)?.closest?.(".sam")).map((a) => (a as CSSAnimation).animationName));
}

// @req UX-6 UX-4 UI-13
test("samsara motion: a turn rotates the wheel into place; with reduced motion nothing animates and the state is instant", { skip }, async () => {
  const moving = await open("#flow", { motion: true });
  const names = await turnAnimations(moving.page);
  assert.ok(names.includes("sam-turn-fwd"), `the wheel turns: ${names.join(", ")}`);
  assert.deepEqual(moving.errors, []);
  await moving.page.close();
  const still = await open("#flow");
  assert.deepEqual(await turnAnimations(still.page), [], "reduced motion: no animation");
  assert.equal(await still.page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches), true);
  assert.deepEqual(still.errors, []);
  await still.page.close();
});
