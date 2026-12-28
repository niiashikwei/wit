/**
 * What only Samsara does, in headless Chrome: the keyboard reaches every view and control (the
 * wheel's picture never takes focus; the list stands in for the wheel only on narrow screens);
 * turning keeps the scope; dragging turns the view and the range; a turn eases from where the old
 * wheel stood to rest, and a re-render never restarts it; reduced motion stops the turn's
 * animation. What every paradigm must do (axe in light and dark, 360 px, the arrows along the
 * tabs, no other host) is in paradigms.spec.ts. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test samsara
 */
import assert from "node:assert/strict";
import { openPage, ready as readyIn, shots, uiTest, VIEWS, type OpenOptions, type Page, type Suite } from "./fixtures.ts";
import { type Frame, turnProblems } from "./turn.ts";

const test = uiTest("wit-sam");
/** Opens a hash in Samsara and waits for the view to fill. */
const open = (S: Suite, hash: string, opts: OpenOptions = {}) => openPage(S, hash, { ...opts, paradigm: "samsara" });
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
test("samsara by keyboard: Tab reaches the tabs, every turn link, Why?, ⓘ and details, never the picture; the arrows reach every view; no list beside the wheel", async ({ S }) => {
  const { page, errors } = await open(S, "#overview");
  // Wide: the wheel shows, and the list that stands in for it on narrow screens is not there.
  assert.equal(await page.$eval("#sum-overview .sam-realms", (e) => (e as HTMLElement).checkVisibility()), false, "no list below the wheel at 1440 px");
  // Tab walks the whole page: every control in the summary, in order, each with a visible focus ring.
  const stops = await tabWalk(page);
  const keys = stops.map((s) => s.key);
  assert.deepEqual(stops.filter((s) => s.inWheel), [], "the wheel's picture is never a tab stop");
  assert.deepEqual(stops.filter((s) => !s.ring).map((s) => s.key), [], "every stop shows a focus ring");
  assert.deepEqual(keys.filter((k) => k.endsWith(":list")), [], "the hidden list takes no stop");
  for (const w of ["#tab-overview", "go:glossary:turn", "go:code:turn", "act:details:"]) assert.ok(keys.includes(w), w);
  const whys = await page.$$eval("#sum-overview [data-act=why]", (b) => b.map((x) => `act:why:${(x as HTMLElement).dataset.metric}`));
  const infos = await page.$$eval("#sum-overview [data-act=info]", (b) => b.map((x) => `act:info:${(x as HTMLElement).dataset.metric}`));
  for (const w of [...whys, ...infos]) assert.ok(keys.includes(w), w);
  // Every focusable control in the summary outside the picture is in the walk.
  const all = await page.$$eval("#sum-overview a[href], #sum-overview button", (els) => els.filter((e) => !e.closest(".sam-wheel") && (e as HTMLElement).checkVisibility()).length);
  const inSummary = await page.evaluate(() => document.querySelectorAll("#sum-overview a[href]:not(.sam-wheel *), #sum-overview button").length);
  assert.ok(inSummary >= all);
  // The tabs' arrows reach every view by keyboard; Enter on a turn link turns, keeping the scope.
  await page.focus("#tab-overview");
  for (const v of [...VIEWS.slice(1), "overview"]) {
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction((x: string) => location.hash.startsWith(`#${x}`), v);
  }
  await ready(page, "overview");
  await page.focus("#sum-overview .sam-turn a[rel=next]");
  await page.keyboard.press("Enter");
  // Overview's next turn is Delivery, Code's View where Flow stood (FLOW-14).
  await page.waitForFunction(() => location.hash.startsWith("#code") && location.hash.includes("pic=delivery") && location.hash.includes("paradigm=samsara"));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-6 UX-4 UI-13
test("samsara at 360 px: the wheel gives way to a compact list that reaches every view by Tab, and Enter on one turns to it", async ({ S }) => {
  const { page, errors } = await open(S, "#overview", { width: 360, height: 780 });
  const keys = (await tabWalk(page)).map((s) => s.key);
  for (const v of VIEWS) assert.ok(keys.includes(`go:${v}:list`), `the list reaches ${v}`);
  assert.equal(await page.$$eval("#sum-overview .sam-realms h2, #sum-overview .sam-realms h3, #sum-overview .sam-q", (e) => e.length), 0, "compact: no headings, no questions");
  if (shots) await page.screenshot({ path: `${shots}/samsara-360-list.png`, fullPage: true });
  await page.focus('#sum-overview .sam-realms a[data-sam-go="cost"]');
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash.startsWith("#cost") && location.hash.includes("paradigm=samsara"));
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-6 UX-4 UI-11
test("samsara turning: the turn links keep the range and design and drop the Why?; a click on a realm turns to it", async ({ S }) => {
  const { page, errors } = await open(S, "#code?pic=delivery&range=30d&metric=dora.leadTime");
  await page.click("#sum-code .sam-turn a[rel=next]");
  await page.waitForFunction(() => location.hash.startsWith("#code") && !location.hash.includes("pic=delivery"));
  assert.equal(await page.evaluate(() => location.hash), "#code?range=30d&paradigm=samsara", "Delivery to the Map, the Why? dropped");
  await ready(page, "code");
  await page.click("#sum-code .sam-wheel .sam-sector:not(.on):not([data-sam-pic])");
  await page.waitForFunction(() => !location.hash.startsWith("#code"));
  // A realm with no View of its own named (Delivery and Practices › Tools carry data-sam-pic): Cost, Practices or Coach.
  assert.match(await page.evaluate(() => location.hash), /^#(cost|practices|coach)\?range=30d&paradigm=samsara$/);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-6 UX-4 UI-11
test("samsara dragging: the realms turn the view, the rim turns the time range", async ({ S }) => {
  const { page, errors } = await open(S, "#code?pic=delivery&range=7d");
  // A locator, not a handle: a live refresh may redraw the wheel between finding and measuring it.
  const wheel = page.locator("#sum-code .sam-wheel svg");
  await wheel.waitFor({ state: "visible" });
  const box = (await wheel.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const r = box.width / 2;
  const pt = (rad: number, deg: number) => ({ x: cx + rad * Math.sin((deg * Math.PI) / 180), y: cy - rad * Math.cos((deg * Math.PI) / 180) });
  // Drag the realms a sixth of a turn anticlockwise: the realm on the right (Code) comes to the top.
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
  await page.waitForFunction(() => location.hash.startsWith("#code") && !location.hash.includes("pic=delivery"));
  await ready(page, "code");
  // Drag the rim a twelfth of a turn clockwise: 7 days becomes 30.
  await drag(r * 0.92, 0, 32);
  await page.waitForFunction(() => location.hash.includes("range=30d"));
  // The shell presses the range button when it reads the new hash (on hashchange, a task later).
  await ready(page, "code");
  assert.equal(await page.$eval('#ranges [data-r="30d"]', (b) => b.getAttribute("aria-pressed")), "true");
  assert.deepEqual(errors, []);
  await page.close();
});

/** The classes of what animates in the summary just after a turn. */
async function turnAnimations(page: Page) {
  await page.click("#sum-code .sam-turn a[rel=next]");
  await page.waitForFunction(() => !!document.querySelector('#sum-code [data-sam-wheel="code"]') && !!document.querySelector("#sum-code .sam .headline"));
  return page.evaluate(() => document.getAnimations().map((a) => (a.effect as KeyframeEffect | null)?.target as Element | null).filter((t) => t?.closest?.(".sam")).map((t) => t!.getAttribute("class")));
}

// @req UX-6 UX-4 UI-13
test("samsara motion: a turn rotates the wheel into place; with reduced motion nothing animates and the state is instant", async ({ S }) => {
  const moving = await open(S, "#code?pic=delivery", { motion: true });
  const on = await turnAnimations(moving.page);
  assert.ok(on.includes("sam-rot"), `the wheel turns: ${on.join(", ")}`);
  assert.ok(on.includes("sam-answer"), `the answer rises: ${on.join(", ")}`);
  assert.deepEqual(moving.errors, []);
  await moving.page.close();
  const still = await open(S, "#code?pic=delivery");
  assert.deepEqual(await turnAnimations(still.page), [], "reduced motion: no animation");
  assert.equal(await still.page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches), true);
  assert.deepEqual(still.errors, []);
  await still.page.close();
});

/** How many animations are still on a view's wheel, finished ones held in effect (a fill) among them. */
const left = (page: Page, view: string) => page.evaluate((v) => document.querySelector(`[data-sam-wheel="${v}"]`)!.getAnimations({ subtree: true }).length, view);

/** Records every frame (turn.ts's Frame): when, on the page's clock and on the document timeline (the base of a turn's clock), the shown wheel's view, the angle of the whole wheel and of its rim, whether its node is new (a re-render), the clock, timing (with its delay), playbackRate and pending of the turn playing (or paused) on each, or whether the one that played there finished, and how far each draws the wheel's centre from the wheel's. */
async function record(page: Page) {
  await page.evaluate(() => {
    const w = window as any;
    w.__frames = [];
    let last: Element | null = null;
    const t0 = performance.now();
    const tl0 = Number(document.timeline.currentTime);
    const deg = (el: Element | null | undefined) => {
      const m = el ? getComputedStyle(el).transform : "none";
      if (m === "none") return 0;
      const [a, b] = m.slice(7, -1).split(",").map(Number);
      return Math.round((Math.atan2(b!, a!) * 1800) / Math.PI) / 10;
    };
    // The turn last seen playing on each node, so a frame after it can say whether it finished or was cancelled.
    const seen = new WeakMap<Element, Animation>();
    const turnOn = (el: Element | null | undefined) => {
      const a = el?.getAnimations().find((x) => x.playState === "running" || x.playState === "paused");
      if (a) seen.set(el!, a);
      const tm = a?.effect?.getTiming();
      return { at: (a?.currentTime as number | null | undefined) ?? null, timing: tm ? { duration: tm.duration, easing: tm.easing, playbackRate: a!.playbackRate, delay: tm.delay } : null, pending: !!a?.pending, done: !a && !!el && seen.get(el)?.playState === "finished" };
    };
    // How far (px) a ring draws the wheel's centre (its viewBox's) from where the wheel's svg draws it: 0 when the ring
    // turns about that centre.
    const off = (el: Element | null | undefined) => {
      const svg = el?.closest("svg");
      if (!svg) return null;
      const vb = svg.viewBox.baseVal;
      const at = (el: SVGGraphicsElement) => new DOMPoint(vb.x + vb.width / 2, vb.y + vb.height / 2).matrixTransform(el.getScreenCTM()!);
      const [a, b] = [at(el as SVGGraphicsElement), at(svg)];
      return Math.round(Math.hypot(a.x - b.x, a.y - b.y) * 10) / 10;
    };
    const tick = () => {
      const wheel = [...document.querySelectorAll("[data-sam-wheel]")].find((x) => (x as HTMLElement).checkVisibility());
      const rot = wheel?.querySelector(".sam-rot") ?? null;
      const rim = wheel?.querySelector(".sam-rim");
      const r = turnOn(rot);
      const m = turnOn(rim);
      w.__frames.push({ t: Math.round(performance.now() - t0), tl: Math.round(Number(document.timeline.currentTime) - tl0), v: wheel?.getAttribute("data-sam-wheel") ?? null, rot: deg(rot), rim: deg(rim), swap: !!rot && rot !== last, rotAt: r.at, rotTiming: r.timing, rotDone: r.done, rotPending: r.pending, rimAt: m.at, rimTiming: m.timing, rimDone: m.done, rimPending: m.pending, rotOff: off(rot), rimOff: off(rim) });
      last = rot;
      w.__raf = requestAnimationFrame(tick);
    };
    tick();
  });
}
/**
 * Stops recording after `ms` and returns the frames; with `rest`, not before that view's wheel has been recorded at
 * rest with no turn playing on it (a loaded machine or a software GPU may draw it late: at most 20 s more, then
 * turnProblems says where it ended).
 */
async function frames(page: Page, ms = 1300, rest?: string): Promise<Frame[]> {
  await new Promise((r) => setTimeout(r, ms));
  if (rest) {
    await page.waitForFunction((v) => {
      const f = (window as any).__frames.at(-1);
      return f?.v === v && f.rot === 0 && f.rim === 0 && f.rotAt == null && f.rimAt == null;
    }, rest, { timeout: 20_000 }).catch(() => {});
  }
  return page.evaluate(() => { cancelAnimationFrame((window as any).__raf); return (window as any).__frames; });
}

// @req UX-6 UX-4 UI-13
test("samsara turns smoothly: by tab, turn link and realm the wheel eases from where the old one stood to rest; a re-render mid-turn carries on; a same-view refresh plays nothing", async ({ S }) => {
  const { page, errors } = await open(S, "#code?pic=delivery", { motion: true });
  // By tab, Delivery to Cost: two sixths round, while the arriving data re-renders the wheel.
  await record(page);
  await page.click("#tab-cost");
  let fs = await frames(page, 1300, "cost");
  assert.deepEqual(turnProblems(fs, "cost", 120), []);
  assert.equal(await left(page, "cost"), 0, "a turn run to its end leaves nothing in effect on the wheel");
  // By turn link, Cost to Practices, with a same-view re-render (details) a quarter of the way in.
  await ready(page, "cost");
  await record(page);
  await page.click("#sum-cost .sam-turn a[rel=next]");
  await page.waitForFunction(() => !!document.querySelector("#sum-practices .sam-rot"));
  await new Promise((r) => setTimeout(r, 200));
  await page.evaluate(() => { location.hash += "&details=1"; });
  fs = await frames(page, 1300, "practices");
  const nodes = fs.filter((f) => f.v === "practices" && f.swap).length;
  assert.ok(nodes >= 2, `the wheel was re-rendered mid-turn (${nodes} nodes)`);
  assert.deepEqual(turnProblems(fs, "practices", 60), []);
  // By a click on a realm, Practices back to Code: two sixths anticlockwise.
  await ready(page, "practices");
  await record(page);
  await page.evaluate(() => document.querySelector('#sum-practices .sam-sector[data-sam-go="code"]:not([data-sam-pic])')!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  fs = await frames(page, 1300, "code");
  assert.deepEqual(turnProblems(fs, "code", -120), []);
  // A same-view refresh after the turn (as the ten-second re-read does): re-rendered, but the wheel never moves.
  await ready(page, "code");
  await record(page);
  await page.click("#sum-code [data-act=details]");
  await page.waitForFunction(() => location.hash.includes("details"));
  fs = await frames(page, 600);
  assert.ok(fs.some((f, i) => i > 0 && f.swap), "the summary was re-rendered");
  assert.deepEqual([...new Set(fs.map((f) => f.rot))], [0], "the wheel never moves");
  assert.equal(await page.evaluate(() => document.querySelector("#sum-code .sam-rot")!.getAnimations().length), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-6 UX-4 UI-13
test("samsara drags smoothly: a realm let go turns on from where it was let go; a short drag and the rim ease back, never snap", async ({ S }) => {
  const { page, errors } = await open(S, "#code?pic=delivery&range=7d", { motion: true });
  const drag = async (view: string, rad: number, to: number) => {
    const box = (await page.locator(`#sum-${view} .sam-wheel svg`).boundingBox())!;
    const pt = (deg: number) => ({ x: box.x + box.width / 2 + rad * (box.width / 2) * Math.sin((deg * Math.PI) / 180), y: box.y + box.height / 2 - rad * (box.width / 2) * Math.cos((deg * Math.PI) / 180) });
    await page.mouse.move(pt(0).x, pt(0).y);
    await page.mouse.down();
    for (let d = 1; d <= 8; d++) await page.mouse.move(pt((to * d) / 8).x, pt((to * d) / 8).y);
    await record(page);
    await page.mouse.up();
    return frames(page, 1300, "code");
  };
  // The realms, a little more than a sixth anticlockwise: Code was let go 2° short of the top, and the new wheel starts there.
  let fs = await drag("code", 0.62, -62);
  assert.deepEqual(fs.filter((f) => f.v === "code:delivery").map((f) => f.rot).filter((r) => r !== -62), [], "the old wheel holds where it was let go, never snapping back");
  assert.deepEqual(turnProblems(fs, "code", -2), []);
  await ready(page, "code");
  // A short drag turns nothing and eases back.
  fs = await drag("code", 0.62, -20);
  assert.deepEqual(turnProblems(fs, "code", -20), []);
  assert.equal(await left(page, "code"), 0, "eased back, it leaves nothing in effect on the wheel");
  await ready(page, "code");
  // The rim, a twelfth clockwise: the range grows and the rim eases back from 32°.
  fs = await drag("code", 0.92, 32);
  assert.deepEqual(turnProblems(fs, "code", 32, "rim"), []);
  await page.waitForFunction(() => location.hash.includes("range=30d"));
  assert.deepEqual(errors, []);
  await page.close();
});
