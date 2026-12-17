/**
 * What only Hybrid does, in headless Chrome: Ask by its own bar and by ⌘K (the answer comes first,
 * labelled as local, and is announced politely), an evidence link opens its view keeping the scope,
 * "show me" opens a view, the keyboard walk (index, Ask bar, every figure) with a visible focus, the
 * margin index beside the text and folded under Contents at 360 px, axe in light and dark with an
 * answer on every view, and no motion under reduced motion. What every paradigm must do is in
 * paradigms.spec.ts. Skips with a message when no Chrome is installed.
 *
 * Run: npm run build && npx playwright test hybrid
 */
import assert from "node:assert/strict";
import { axe, offsite, openPage, SERVED_VIEWS, settle, uiTest, VIEWS, type OpenOptions, type Page, type Suite } from "./fixtures.ts";

// The page's clock runs on from NOW: Hybrid tells a new answer from the last by the time it was given.
const test = uiTest("wit-hyb", {}, "running");
const open = (S: Suite, hash: string, opts: OpenOptions = {}) => openPage(S, hash, { ...opts, paradigm: "hybrid" });

/** Asks through the Ask bar and waits for the answer to come first. */
async function askBar(page: Page, q: string) {
  // The page settles first so the answer that follows is this question's, not a late redraw's.
  await settle(page);
  await page.fill("#hyb-q", q);
  await page.press("#hyb-q", "Enter");
  await page.waitForFunction((x: string) => document.querySelector("#ask .hyb-a-top .hyb-aq")?.textContent?.includes(x), q);
  await settle(page);
}
const focused = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement as HTMLElement;
    const shows = (el: Element, pseudo?: string) => { const c = getComputedStyle(el, pseudo); return (c.outlineStyle !== "none" && parseFloat(c.outlineWidth) >= 2) || c.boxShadow !== "none"; };
    return { id: a.id, act: a.dataset.act ?? "", metric: a.dataset.metric ?? "", tag: a.tagName, ring: shows(a) || (a.id === "hyb-q" && shows(a.closest("form")!)) };
  });

// @req UX-13 UX-15 UI-13
test("hybrid Ask: the bar answers first, labelled as local, announced politely; the evidence link opens its view keeping the scope; ⌘K asks too; show me opens a view", async ({ S }) => {
  const { page, errors, requests } = await open(S, "#cost?range=30d");
  assert.equal(await page.$eval("#ask .hyb-askf button[type=submit]", (b) => b.textContent), "Ask");
  await askBar(page, "why is cost up?");
  const first = await page.$eval("#main", (m) => { const all = [...m.querySelectorAll(".hyb-a-top, .hyb-lede")]; return all.map((e) => e.className); });
  assert.deepEqual(first.slice(0, 2), ["hyb-a hyb-a-top", "headline hyb-lede"], "the answer stands above the briefing");
  assert.match(await page.$eval("#ask .hyb-a-top .hyb-src", (p) => p.textContent!), /^Answered from your data · nothing leaves this machine · Evidence: Cost › Estimated cost$/);
  assert.match(await page.$eval("#hyb-live", (p) => `${p.getAttribute("aria-live")} ${p.textContent}`), /^polite Answer: Estimated cost: \$/);
  assert.equal(await page.$eval("#hyb-q", (i) => [document.activeElement === i, (i as HTMLInputElement).value].join()), "true,", "focus stays in the bar, emptied for the next question");
  // A second question goes on top; an unanswerable one says so.
  await askBar(page, "blorp the zorgons");
  assert.match(await page.$eval("#ask .hyb-a-top .hyb-ab", (d) => d.textContent!), /^I can't answer “blorp the zorgons” from your data\./);
  assert.equal(await page.$$eval("#ask .hyb-answers > li", (l) => l.length), 2);
  // ⌘K: "Ask: …" first, Enter asks.
  await page.keyboard.down("Control");
  await page.keyboard.press("k");
  await page.keyboard.up("Control");
  await page.waitForSelector("#pal:not([hidden])", { state: "attached" });
  await page.keyboard.type("what should I fix first?");
  await page.waitForFunction(() => document.querySelector("#pal li[aria-selected=true] .k-ask"));
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("#ask .hyb-a-top .hyb-aq")?.textContent?.includes("what should I fix first?"));
  assert.match(await page.$eval("#ask .hyb-a-top .hyb-a-lede", (p) => p.textContent!), /^Start with “/);
  // The evidence link of the cost answer (now second) opens Cost at its Why?, keeping the 30-day range.
  await page.click('#ask .hyb-answers > li:nth-child(3) .hyb-src a[data-hyb-metric="cost.estimated"]');
  await page.waitForFunction(() => location.hash.includes("metric=cost.estimated") && !!document.querySelector("#sum-cost #why-panel"));
  assert.match(await page.evaluate(() => location.hash), /^#cost\?range=30d&metric=cost\.estimated&paradigm=hybrid$/);
  // Show me: the view opens.
  await askBar(page, "show me flow");
  await page.waitForFunction(() => location.hash.startsWith("#flow") && !!document.querySelector("#sum-flow .hyb-lede"));
  assert.ok(await page.$eval("#sum-flow .hyb-lede", (e) => (e as HTMLElement).checkVisibility()));
  assert.equal(await page.$$eval("#ask .hyb-answers > li", (l) => l.length), 4, "the answers stay across views");
  assert.equal(await page.$$eval("#ask > section > .hyb-answers > li, #ask .hyb-ask > .hyb-answers > li", (l) => l.length), 3, "the newest three in full");
  assert.equal(await page.$eval("#ask details.hyb-older summary", (s) => s.textContent), "1 earlier answer", "the oldest folds away");
  assert.deepEqual(await axe(page), []);
  assert.deepEqual(offsite(S, requests), []);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UI-27 UX-13
test("a live redraw while you type keeps what is typed in the Ask bar, its focus and the caret", async ({ S }) => {
  const { page, errors } = await open(S, "#cost");
  await settle(page);
  await page.click("#hyb-q");
  await page.keyboard.type("why is co");
  await page.evaluate(() => (document.querySelector("#hyb-q") as HTMLInputElement).setSelectionRange(4, 4));
  // Any redraw of the view does: the glossary filter's input redraws without moving focus.
  await page.evaluate(() => { (window as any).before = document.querySelector("#hyb-q"); document.querySelector("#g-filter")!.dispatchEvent(new Event("input")); });
  assert.equal(await page.evaluate(() => (window as any).before !== document.querySelector("#hyb-q")), true, "the Ask bar was drawn again");
  assert.deepEqual(await page.evaluate(() => { const q = document.querySelector("#hyb-q") as HTMLInputElement; return [q.value, document.activeElement === q, q.selectionStart]; }), ["why is co", true, 4]);
  await page.keyboard.type("X");
  assert.equal(await page.inputValue("#hyb-q"), "why Xis co");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-13 UX-8 UX-4 UI-13
test("hybrid by keyboard: Tab walks the index, the Ask bar and every figure with a visible focus; Enter on a figure opens its Why? under its sentence and keeps focus", async ({ S }) => {
  const { page, errors } = await open(S, "#flow");
  const stops: Awaited<ReturnType<typeof focused>>[] = [];
  for (let i = 0; i < 90 && !stops.some((s) => s.id === "hyb-more-flow"); i++) {
    await page.keyboard.press("Tab");
    stops.push(await focused(page));
  }
  const at = (id: string) => stops.findIndex((s) => s.id === id);
  assert.ok(at("tab-flow") >= 0 && at("hyb-q") > at("tab-flow"), `index, then the bar: ${stops.map((s) => s.id || s.act || s.tag).join(" ")}`);
  for (const s of stops.slice(at("hyb-q"))) assert.ok(s.ring, `a focus indicator on ${s.id || s.act || s.tag}`);
  for (const m of ["dora.deployFrequency", "dora.leadTime", "dora.changeFailureRate", "ci.criticalPath"]) {
    assert.ok(stops.some((s) => s.act === "why" && s.metric === m), `Why? ${m}`);
    assert.ok(stops.some((s) => s.act === "info" && s.metric === m), `ⓘ ${m}`);
  }
  await page.focus("#hyb-why-flow-dora-leadTime");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => location.hash.includes("metric=dora.leadTime") && !!document.querySelector('#sum-flow li[data-metric="dora.leadTime"] #why-panel'));
  assert.equal((await focused(page)).id, "hyb-why-flow-dora-leadTime");
  await page.focus("#hyb-more-flow");
  await page.keyboard.press("Space");
  await page.waitForFunction(() => !(document.getElementById("det-flow") as HTMLElement).hidden);
  assert.ok(await page.$("#sum-flow .hyb-twin [role=region][tabindex='0'] table caption"), "the table twin, a focusable named region");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-13 UX-4 UI-13
test("hybrid with an answer, every view in light and dark: axe clean, landmarks (main, nav, article, complementary), no console error", async ({ S }) => {
  const problems: string[] = [];
  for (const dark of [false, true]) {
    const { page, errors } = await open(S, "#overview", { dark });
    await askBar(page, "what needs me?");
    for (const v of SERVED_VIEWS) {
      await page.evaluate((x: string) => { location.hash = `#${x}?paradigm=hybrid`; }, v);
      await page.waitForFunction((x: string) => !(document.querySelector(`.viewpanel[data-view="${x}"]`) as HTMLElement).hidden && (x === "glossary" || !!document.querySelector(`#sum-${x} .hyb-lede, #sum-${x} .hyb-skel`)), v);
      await settle(page);
      for (const b of await axe(page)) problems.push(`${v} ${dark ? "dark" : "light"}: ${b}`);
      if (v !== "glossary") {
        const marks = await page.evaluate((x: string) => ["main", "nav", `#sum-${x} article`, `#sum-${x} aside`].map((s) => !!document.querySelector(s)), v);
        if (marks.includes(false)) problems.push(`${v}: landmarks ${marks}`);
      }
    }
    for (const e of errors) problems.push(`console ${e}`);
    await page.close();
  }
  assert.deepEqual(problems, []);
});

// @req UX-8 UI-13
test("hybrid layout: at 1440 px the index is a margin column beside the text, never fixed; at 360 px one column, the index folded under Contents, no sideways scroll", async ({ S }) => {
  const wide = await open(S, "#overview");
  const w = await wide.page.evaluate(() => {
    const top = document.querySelector(".top")!.getBoundingClientRect();
    const text = document.querySelector("#sum-overview .hyb-lede")!.getBoundingClientRect();
    return { beside: top.left > text.right, pos: getComputedStyle(document.querySelector(".top")!).position, tabs: [...document.querySelectorAll("#tabbar a")].filter((a) => (a as HTMLElement).checkVisibility()).length, fold: (document.getElementById("hyb-fold") as HTMLElement).checkVisibility(), measure: text.width };
  });
  assert.deepEqual([w.beside, w.pos, w.tabs, w.fold], [true, "sticky", VIEWS.length, false]);
  assert.ok(w.measure <= 760, `a readable measure (${w.measure}px)`);
  await wide.page.close();
  const { page, errors } = await open(S, "#cost", { width: 360, height: 780 });
  assert.equal(await page.$$eval("#tabbar a", (as) => as.filter((a) => (a as HTMLElement).checkVisibility()).length), 0, "folded");
  await page.click("#hyb-fold");
  await page.waitForFunction(() => document.getElementById("hyb-fold")!.getAttribute("aria-expanded") === "true");
  assert.equal(await page.$$eval("#tabbar a", (as) => as.filter((a) => (a as HTMLElement).checkVisibility()).length), VIEWS.length);
  await page.click("#tab-flow");
  await page.waitForFunction(() => location.hash.startsWith("#flow") && document.getElementById("hyb-fold")!.getAttribute("aria-expanded") === "false");
  await page.waitForSelector('#ask [data-hyb-q="why is ci slow?"]', { state: "visible" });
  await settle(page);
  await askBar(page, "why is ci slow?");
  assert.deepEqual(await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]), [360, 360]);
  assert.deepEqual(await axe(page, [".details"]), []);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-8 UI-13 UX-4
test("hybrid motion: reduced motion runs no animation or transition; without the preference, only short colour transitions", async ({ S }) => {
  const motion = (page: Page) =>
    page.evaluate(() => {
      const els = [...document.querySelectorAll("#main *, .top *")];
      const moving = els.filter((e) => { const c = getComputedStyle(e); return c.transitionDuration.split(",").some((d) => parseFloat(d) > 0) || c.animationName !== "none"; });
      return { animations: document.getAnimations().length, moving: moving.length, longest: Math.max(0, ...els.map((e) => Math.max(...getComputedStyle(e).transitionDuration.split(",").map((d) => parseFloat(d))))) };
    });
  const { page, errors } = await open(S, "#overview");
  await askBar(page, "what needs me?");
  const reduced = await motion(page);
  assert.deepEqual([reduced.animations, reduced.moving], [0, 0]);
  await page.close();
  const free = await open(S, "#overview", { motion: true });
  const m = await motion(free.page);
  assert.ok(m.moving > 0 && m.longest <= 0.25, `${m.moving} short transitions (${m.longest}s)`);
  assert.deepEqual([...errors, ...free.errors], []);
  await free.page.close();
});
