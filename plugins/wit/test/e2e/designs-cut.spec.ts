/**
 * Three designs from 2.12 (UX-29), in headless Chrome: Bleach, Stormlight and Hybrid are gone, so the
 * design bar offers Classic, Samsara and Matrix. A link that names a removed design (in the hash or
 * before the #) or a saved choice of one lands on Classic, the link rewritten and Classic saved, with
 * a one-line notice above the headline: a focusable panel line with a Dismiss button, never a toast
 * or a live region. It shows on the page the link lands on, until the next navigation or a
 * dismissal; dismissing stores `wit-design-notice` and moves focus to the page's title, and a
 * dismissed notice never shows again. A removed design's link opened in a tab already open (a
 * hashchange) says so too. The id-to-Classic rule for each removed design is unit-tested
 * (paradigm-removed.test.ts), so one design's link runs here.
 *
 * Run: npm run build && npx playwright test designs-cut
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { axe, DESIGN_NOTICE, media, ready, settle, shots, uiTest, watch, type Page, type Suite } from "./fixtures.ts";

const test = uiTest("wit-designs-cut");
/** The notice's words for a removed design. */
const words = (label: string) => `${label} was removed in Wit 2.12, so this is Classic`;

/** Opens a link as it is (a saved choice set first, once, when given) and waits for Classic's view. */
async function open(S: Suite, link: string, view: string, saved?: string): Promise<{ page: Page; errors: string[] }> {
  const page = await S.browser.newPage();
  const { errors } = watch(page);
  if (saved) await page.addInitScript((id) => { if (!sessionStorage.getItem("wit-e2e-saved")) { sessionStorage.setItem("wit-e2e-saved", "1"); localStorage.setItem("wit-paradigm", id); } }, saved);
  await page.goto(S.base + link, { waitUntil: "domcontentloaded" });
  await ready(page, view, "classic");
  return { page, errors };
}

/** Where a page stands: its design, saved choice and link, the design bar's choices and the notice (shown, its words, a toast or not, focusable). */
function landed(page: Page) {
  return page.evaluate(() => {
    const notes = [...document.querySelectorAll<HTMLElement>(".design-notice")].filter((e) => e.checkVisibility());
    const note = notes[0];
    return {
      design: document.documentElement.dataset.paradigm,
      saved: localStorage.getItem("wit-paradigm"),
      hash: location.hash,
      search: location.search,
      bar: [...document.querySelectorAll<HTMLElement>("#paradigms [role=radio]")].map((b) => `${b.dataset.paradigm}:${b.querySelector(".lens-n")?.textContent}`),
      notice: notes.length,
      text: note?.textContent?.replace(/\s+/g, " ").trim() ?? null,
      aboveHeadline: !!note && !!note.closest("[id^=sum-]")?.querySelector(".headline") && !!(note.compareDocumentPosition(note.closest("[id^=sum-]")!.querySelector(".headline")!) & Node.DOCUMENT_POSITION_FOLLOWING),
      toast: !!note && (!!note.closest(".toast, [role=status], [role=alert], [aria-live]") || note.matches("[role=status], [role=alert], [aria-live]")),
      focusable: !!note?.querySelector("button"),
    };
  });
}

test.describe("on a first visit", () => {
  test.use({ visitor: "first" });

  // @req UX-29 UX-1 UX-11
  test("a bleach link lands on Classic, saved and rewritten, with a one-line notice; a stormlight link opened in the same tab says so too; Dismiss stores it and it then never shows again; the bar offers three designs", async ({ S }) => {
    const { page, errors } = await open(S, "#coach?range=30d&paradigm=bleach", "coach");
    let got = await landed(page);
    assert.equal(got.design, "classic", "Classic");
    assert.equal(got.saved, "classic", "Classic is the saved choice from now on");
    assert.equal(got.hash, "#coach?range=30d", "the link no longer names the removed design");
    assert.deepEqual(got.bar, ["classic:Classic", "samsara:Samsara", "matrix:Matrix"], "the design bar offers three designs");
    assert.equal(got.notice, 1, "the notice shows once");
    assert.ok(got.text?.startsWith(`${words("Bleach")}.`), `its words: ${got.text}`);
    assert.ok(got.aboveHeadline, "above the headline");
    assert.ok(got.focusable && !got.toast, "a focusable panel line, never a toast or a live region");
    assert.deepEqual(await axe(page), [], "axe stays clean with the notice");
    // A removed design's link opened in the tab already open (a hashchange, not a page load) says so as well.
    await page.evaluate(() => { location.hash = "#cost?paradigm=stormlight"; });
    await ready(page, "cost", "classic");
    got = await landed(page);
    assert.deepEqual([got.design, got.saved, got.notice], ["classic", "classic", 1], "a link opened in an open tab: Classic, saved, with the notice");
    assert.ok(!got.hash.includes("paradigm="), `the link no longer names the removed design: ${got.hash}`);
    assert.ok(got.text?.startsWith(`${words("Stormlight")}.`), `its words: ${got.text}`);
    await page.locator(".design-notice button:visible").focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => ![...document.querySelectorAll<HTMLElement>(".design-notice")].some((e) => e.checkVisibility()));
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), DESIGN_NOTICE), "1", "dismissing stores wit-design-notice");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "tab-title", "focus moves to the page's title");
    // Back on the view the first link opened (drawn with Bleach's notice then), it is gone too.
    await page.$eval("#tab-coach", (a) => (a as HTMLElement).click());
    await ready(page, "coach", "classic");
    assert.equal((await landed(page)).notice, 0, "dismissed: no view shows it again");
    // Another removed design's link, in another page of the same browser (a returning visitor who dismissed it): the notice stays gone.
    const next = await open(S, "#coach?paradigm=hybrid", "coach");
    await settle(next.page);
    got = await landed(next.page);
    assert.deepEqual([got.design, got.saved, got.notice], ["classic", "classic", 0], "dismissed, it never shows again");
    assert.ok(!got.hash.includes("paradigm="), `the link no longer names the removed design: ${got.hash}`);
    assert.deepEqual([...errors, ...next.errors], []);
    await next.page.close();
    await page.close();
  });

  // @req UX-29 UX-1
  test("a saved choice of a removed design opens Classic with the notice on the page it lands on, gone at the next navigation and on a reload", async ({ S }) => {
    const { page, errors } = await open(S, "#cost", "cost", "stormlight");
    let got = await landed(page);
    assert.deepEqual([got.design, got.saved, got.notice], ["classic", "classic", 1]);
    assert.ok(got.text?.startsWith(`${words("Stormlight")}.`), `its words: ${got.text}`);
    await page.$eval("#tab-coach", (a) => (a as HTMLElement).click());
    await ready(page, "coach", "classic");
    assert.equal((await landed(page)).notice, 0, "shown once: the next navigation drops it");
    await page.reload({ waitUntil: "domcontentloaded" });
    await ready(page, "coach", "classic");
    got = await landed(page);
    assert.deepEqual([got.design, got.notice], ["classic", 0], "Classic is saved now, so nothing is owed");
    assert.equal(await page.evaluate((k) => localStorage.getItem(k), DESIGN_NOTICE), null, "not dismissed, so nothing stored");
    assert.deepEqual(errors, []);
    await page.close();
  });

  // @req UX-29 UI-13
  test("the notice in light and dark, at 1440 and 360 px: it wraps with nothing scrolling sideways, its Dismiss button is reached by Tab with a visible ring, and axe stays clean", async ({ S }) => {
    const problems: string[] = [];
    for (const [width, dark] of [[1440, false], [1440, true], [360, false], [360, true]] as const) {
      const page = await S.browser.newPage();
      const { errors } = watch(page);
      await page.setViewportSize({ width, height: 800 });
      await media(page, { dark });
      await page.goto(`${S.base}#overview?paradigm=hybrid`, { waitUntil: "domcontentloaded" });
      await ready(page, "overview", "classic");
      const at = `${width}${dark ? " dark" : ""}`;
      const r = await page.evaluate(() => {
        const n = document.querySelector<HTMLElement>(".design-notice")!;
        const b = n.getBoundingClientRect();
        return { sw: document.documentElement.scrollWidth, w: innerWidth, inside: b.left >= 0 && b.right <= innerWidth };
      });
      if (r.sw > r.w || !r.inside) problems.push(`${at}: the page is ${r.sw}px wide in ${r.w}px, the notice ${r.inside ? "inside" : "outside"}`);
      let reached = false;
      for (let i = 0; i < 60 && !reached; i++) {
        await page.keyboard.press("Tab");
        reached = await page.evaluate(() => !!document.activeElement?.closest(".design-notice"));
      }
      const ring = reached && (await page.evaluate(() => { const st = getComputedStyle(document.activeElement!); return st.outlineStyle !== "none" && parseFloat(st.outlineWidth) > 0; }));
      if (!reached || !ring) problems.push(`${at}: Dismiss ${reached ? "has no visible ring" : "is not reached by Tab"}`);
      for (const v of await axe(page)) problems.push(`${at}: ${v}`);
      for (const e of errors) problems.push(`${at}: console ${e}`);
      if (shots) await page.screenshot({ path: join(shots, `design-notice-${width}${dark ? "-dark" : ""}.png`), clip: { x: 0, y: 0, width, height: 520 } });
      await page.close();
    }
    assert.deepEqual(problems, []);
  });

  // @req UX-29 UX-1
  test("a removed design named before the # lands on Classic with the notice, the query moved out of the link", async ({ S }) => {
    const { page, errors } = await open(S, "?paradigm=bleach#overview", "overview");
    const got = await landed(page);
    assert.deepEqual([got.design, got.saved, got.search, got.notice], ["classic", "classic", "", 1]);
    assert.ok(got.text?.startsWith(`${words("Bleach")}.`), `its words: ${got.text}`);
    assert.deepEqual(errors, []);
    await page.close();
  });
});
