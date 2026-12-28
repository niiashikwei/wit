// The Map's stage in the browser specs (UX-22, ARCH-24): what it shows, whether it stayed the same elements
// through a redraw, and the live-update check every stage spec runs.
import assert from "node:assert/strict";
import { nudge, settle, settlePaused, type Opened, type Page } from "./fixtures.ts";

/** The stage as the page has it: renderer, active item, selection, camera, yaw, whether the tree holds keyboard focus. */
export function stageOf(page: Page) {
  return page.evaluate(() => {
    const host = document.querySelector<HTMLElement>("#code-stage");
    const tree = document.querySelector<HTMLElement>("#hx-tree");
    return {
      keep: host?.dataset.keep ?? null,
      renderer: host?.dataset.renderer ?? null,
      sel: host?.dataset.sel ?? null,
      camera: host?.dataset.camera ?? null,
      d3: host?.dataset.d3 ?? null,
      active: tree?.getAttribute("aria-activedescendant") ?? null,
      held: !!tree && document.activeElement === tree,
      hash: location.hash,
    };
  });
}

/**
 * The page's modules (its bundle's W) as the specs read the stage's model by: the canvas's scene, held there by the id
 * the canvas carries, never in the page's HTML (ARCH-24, PERF-8). In a page function: `(new Function("return W")() as SceneSeam)`.
 */
export type SceneSeam = { scSceneOf(canvas: Element | null): unknown };

/** Keeps the stage's host and tree elements, to check after a redraw that they are the same ones, still in the page. */
export const markStage = (page: Page) => page.evaluate(() => { (window as unknown as { __stage: Element[] }).__stage = [document.querySelector("#code-stage")!, document.querySelector("#hx-tree")!]; });
export const sameStage = (page: Page) => page.evaluate(() => {
  const [host, tree] = (window as unknown as { __stage: Element[] }).__stage;
  return host === document.querySelector("#code-stage") && host!.isConnected && tree === document.querySelector("#hx-tree");
});
export const reads = (w: Opened, tool: string) => w.requests.filter((u) => new URL(u).pathname === `/api/${tool}`).length;

/** Waits for the stage at a focus, drawn and settled. */
export async function stageAt(page: Page, focus: string) {
  await page.waitForFunction((f) => document.querySelector<HTMLElement>("#code-stage #hx-tree")?.dataset.focus === f, focus, { timeout: 20_000 });
  await settle(page);
}

/**
 * With keyboard focus on the tree and an item selected, a changed event on the live stream reads the Map's
 * answer again and the page is drawn again, while the stage stays: the same host and tree, focus, active item,
 * selection and camera.
 */
export async function liveUpdateKeepsStage(w: Opened, S: Parameters<typeof nudge>[1]) {
  const { page } = w;
  const poke = await nudge(page, S, "changed");
  // A second ahead: a large page may still be drawing when the pause lands, and the clock never goes back.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
  // Past the 3 s an answer must reach before a change reads it again.
  await page.clock.runFor(3_000);
  await settlePaused(page, w);
  const before = await stageOf(page);
  assert.ok(before.held, "the tree holds keyboard focus");
  await markStage(page);
  const n = reads(w, "wit_codebase");
  await poke(w);
  assert.ok(reads(w, "wit_codebase") > n, "the Map's answer was read again");
  assert.deepEqual(await stageOf(page), before, "focus, active item, selection, camera and the link unchanged");
  assert.ok(await sameStage(page), "the stage never left the page");
}

