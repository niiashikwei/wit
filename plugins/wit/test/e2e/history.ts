// History in the browser specs (ARCH-25, ARCH-28, UX-26, UX-28): a project seeded from a scenario, what the
// stage's strip and panel show, and task(), the insight tasks' action counter.
import assert from "node:assert/strict";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { build } from "../sim/build/scenario.ts";
import type { Scenario } from "../sim/scenario-types.ts";
import { settle, type Page } from "./fixtures.ts";

/** The SHAs of the scenario each seed built, by step id. */
export const SHAS = new Map<string, Record<string, string>>();

/** The seed's own repository and files make way for the scenario's (its sessions and settings stay). */
export const seedScenario = (s: Scenario) => (root: string) => {
  rmSync(join(root, ".git"), { recursive: true, force: true });
  for (const f of readdirSync(root)) if (/^f\d\.ts$/.test(f)) rmSync(join(root, f));
  SHAS.set(s.name, build(s, root).shas);
};

/** What the stage shows of time: Now or History, the range's ends (SHAs) and the playhead (its 12-character SHA), the sheet, the strip's height and state. */
export function timeOf(page: Page) {
  return page.evaluate(() => {
    const host = document.querySelector<HTMLElement>("#code-stage");
    const strip = document.querySelector<HTMLElement>("#code-stage .tl");
    return {
      time: host?.dataset.time ?? null,
      from: host?.dataset.from ?? null,
      to: host?.dataset.to ?? null,
      at: host?.dataset.at ?? null,
      sheet: host?.dataset.sheet ?? null,
      strip: strip?.dataset.state ?? null,
      height: strip ? Math.round(strip.querySelector<HTMLElement>(".tl-main")!.getBoundingClientRect().height) : null,
      label: document.querySelector("#hx-panel .tl-label")?.textContent ?? null,
      hash: location.hash,
    };
  });
}

/** Waits for the stage in History with the link's range read and its strip drawn (its sliders there), then settles. */
export async function historyAt(page: Page) {
  await page.waitForFunction(() => {
    const host = document.querySelector("#code-stage");
    return host?.getAttribute("data-time") === "history" && !host.hasAttribute("data-reading") && !!host.querySelector("#tl-b[role=slider]");
  }, null, { timeout: 30_000 });
  await settle(page);
}

/** Waits for the stage in Now, its collapsed strip and the teaser's range in the panel. */
export async function nowAt(page: Page) {
  await page.waitForFunction(() => document.querySelector("#code-stage")?.getAttribute("data-time") === "now" && !!document.querySelector("#hx-panel .tl-teaser[href]"), null, { timeout: 30_000 });
  await settle(page);
}

/**
 * An insight task (the plan's Testing, "Insight tasks"): the page's clicks, key presses and typed texts
 * counted as actions; done() fails when they are more than `max`.
 */
export function task(page: Page, max: number) {
  let n = 0;
  return {
    click: async (sel: string) => { n++; await page.click(sel); },
    press: async (key: string) => { n++; await page.keyboard.press(key); },
    type: async (text: string) => { n++; await page.keyboard.type(text); },
    get actions() { return n; },
    done: () => assert.ok(n <= max, `${n} actions, at most ${max}`),
  };
}
