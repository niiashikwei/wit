/**
 * Every view in every design on a project with every source of data (test/sim/project.ts): each
 * shows its content with no console error, no failed answer, nothing fetched from anywhere but Wit's
 * own server, and no "nothing here yet" notice where the project has that data (UI-12, DEF-6).
 */
import assert from "node:assert/strict";
import { VIEWS } from "../../web/src/nav.js";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { simulate } from "../sim/project.ts";
import { offsite, openPage, uiTest } from "./fixtures.ts";

const test = uiTest("wit-sim-tour", { codex: true, extra: (r, t) => { simulate(r, t, "small"); } });
const KEYS = (VIEWS as { key: string }[]).map((v) => v.key);
const IDS = (PARADIGMS as { id: string }[]).map((p) => p.id);

/** Notices that say a source is missing or empty: on this project every source has data. */
const MISSING = /^(no|none|nothing|not (measured|scored|enough)|needs)\b|not set up|turn (it )?on|isn't (set up|on)|does not send/i;

// @req UI-12 DEF-6
test("on a project with every source of data, every view in every design shows its content: no error, failed answer, offsite request or empty notice", async ({ S }) => {
  const problems: string[] = [];
  for (const id of IDS) {
    const { page, errors, requests } = await openPage(S, "#overview", { paradigm: id });
    const failed: string[] = [];
    page.on("response", (r) => { if (r.url().includes("/api/") && r.status() >= 400) failed.push(`${r.status()} ${r.url()}`); });
    for (const v of KEYS) {
      await page.evaluate((k) => document.querySelector<HTMLElement>(`#tabbar a[data-view="${k}"]`)!.click(), v);
      await page.waitForFunction((k) => {
        const sum = document.getElementById(`sum-${k}`);
        const filled = k === "glossary" ? !!document.querySelector("#v-glossary .g-item") : !!sum?.querySelector(".headline");
        // Loaded: nothing busy and no "Waiting for the first numbers…" left in it.
        const waiting = [...document.querySelectorAll(`#v-${k} .notice, #sum-${k} .notice`)].some((n) => /^\s*Waiting for/i.test(n.textContent ?? ""));
        return filled && !waiting && !document.querySelector(`#v-${k} [aria-busy="true"]`);
      }, v, { timeout: 30_000 });
      // Its details too, where most of a view's lists and tables are.
      // A locator, looked up again at the click: the view may draw itself again meanwhile.
      const more = page.locator(`#sum-${v} [data-act="details"][aria-expanded="false"]`);
      if (await more.count()) {
        await more.first().click();
        // Loaded as the summary is: a section whose answer is still coming says "Waiting for…" (Cost's task table waits on wit_tasks).
        await page.waitForFunction((k) => {
          const det = document.getElementById(`det-${k}`);
          const waiting = [...document.querySelectorAll(`#det-${k} .notice`)].some((n) => /^\s*Waiting for/i.test(n.textContent ?? ""));
          return !det?.hidden && !waiting && !document.querySelector(`#det-${k} [aria-busy="true"]`);
        }, v, { timeout: 30_000 });
      }
      const notices = await page.$$eval(`#v-${v} .notice, #sum-${v} .notice, #det-${v} .notice`, (n) => n.map((x) => x.textContent!.replace(/\s+/g, " ").trim()));
      for (const n of notices) if (MISSING.test(n)) problems.push(`${id} ${v}: "${n.slice(0, 140)}"`);
    }
    assert.deepEqual(errors.filter((e) => !/EventSource|net::/.test(e)), [], `${id}: console errors`);
    assert.deepEqual(failed, [], `${id}: failed answers`);
    assert.deepEqual(offsite(S, requests), [], `${id}: only Wit's own server`);
    await page.close();
  }
  assert.deepEqual(problems, []);
});
