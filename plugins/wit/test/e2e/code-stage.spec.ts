/**
 * The Map's stage as an island (UX-22) and its 2.5D tilt (ARCH-24), in headless Chrome on the map scenario
 * (test/sim/scenarios/map.ts): with keyboard focus on the Map's tree, a live update (a transcript line, the
 * stream's `changed`) redraws the page around the stage while the stage stays where it is, its active item,
 * selection and camera unchanged, in 2D and in 3D; the 3D button tilts the same level, turned in 90° steps by its
 * buttons and q and e, kept in the link as d3=. Each 3D test runs for both 3D renderers (ARCH-43): in WebGL2
 * (data-renderer=webgl2), and on the 2.5D canvas (data-renderer=canvas) under the forced no-WebGL fixture.
 *
 * Run: npm run build && npx playwright test code-stage
 */
import assert from "node:assert/strict";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { HX_BOX } from "../../web/src/history/layout.js";
import { hxStripShown } from "../../web/src/history/lod.js";
import { SC_FORCED_HATCH, scIso } from "../../web/src/scene/canvas.js";
import { build } from "../sim/build/scenario.ts";
import { mapTruth } from "../sim/scenarios/map.ts";
import { axe, openPage, settle, uiTest, type OpenOptions, type Page, type Suite } from "./fixtures.ts";
import { liveUpdateKeepsStage, markStage, sameStage, type SceneSeam, stageAt, stageOf } from "./stage.ts";

/** The seed's own repository and files make way for the scenario's (its sessions and settings stay). */
function seedMap(root: string) {
  rmSync(join(root, ".git"), { recursive: true, force: true });
  for (const f of readdirSync(root)) if (/^f\d\.ts$/.test(f)) rmSync(join(root, f));
  build(mapTruth, root);
}

// The page's clock runs on from NOW until a test pauses it for the nudge.
const test = uiTest("wit-codestage", { extra: seedMap }, "running");

/** The two 3D renderers (ARCH-43) and how a page gets each: WebGL2 where the browser has it, the 2.5D canvas without. */
const RENDERERS_3D: [string, OpenOptions][] = [["webgl2", {}], ["canvas", { webgl: false }]];

/** Opens `hash`, selects an item from the keys with focus on the tree, then checks a live update keeps the stage (stage.ts). */
async function keepsThrough(S: Suite, hash: string, renderer: string, camera: string, opts: OpenOptions = {}) {
  const w = await openPage(S, hash, opts);
  await stageAt(w.page, "src");
  const st = await stageOf(w.page);
  assert.deepEqual([st.keep, st.renderer], ["code-stage", renderer]);
  await w.page.focus("#hx-tree");
  await w.page.keyboard.press("ArrowDown");
  await w.page.keyboard.press("ArrowDown");
  await w.page.waitForFunction(() => location.hash.includes("sel="));
  await settle(w.page);
  const sel = await stageOf(w.page);
  assert.equal(sel.camera, camera);
  assert.ok(sel.sel && sel.hash.includes(`sel=${encodeURIComponent(sel.sel)}`), "data-sel is the link's sel=");
  await liveUpdateKeepsStage(w, S);
  assert.deepEqual(w.errors, []);
  await w.page.close();
}

// @req UX-22
test("with focus on a Map treeitem, zoomed in 2D, a live update leaves the stage in place: activeElement, aria-activedescendant, data-sel and the camera unchanged", async ({ S }) => {
  await keepsThrough(S, "#code?focus=src&zoom=2_400_300", "svg", "2_400_300");
});

for (const [renderer, opts] of RENDERERS_3D) {
  // @req UX-22 ARCH-24 ARCH-43
  test(`with focus on a Map treeitem in 3D (${renderer}), a live update leaves the stage in place: activeElement, aria-activedescendant, data-sel and the camera unchanged`, async ({ S }) => {
    await keepsThrough(S, "#code?focus=src&d3=90", renderer, "1_500_300", opts);
  });
}

// @req UX-22
test("a change of the stage's own keys (sel, zoom, colour) redraws the summary in place without showing the view again: the stage and its tree stay the same elements and keep focus", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?focus=src");
  await stageAt(page, "src");
  await page.focus("#hx-tree");
  await markStage(page);
  // Showing the view again rewrites the tab's title; a stage-only change never does.
  await page.evaluate(() => {
    const w = window as unknown as { viewShown: number };
    w.viewShown = 0;
    new MutationObserver((rs) => { w.viewShown += rs.length; }).observe(document.getElementById("tab-title")!, { childList: true, characterData: true, subtree: true });
  });
  await page.keyboard.press("End");
  await page.waitForFunction(() => location.hash.includes("sel="));
  await page.keyboard.press("+");
  await page.waitForFunction(() => location.hash.includes("zoom="));
  await settle(page);
  assert.ok(await sameStage(page), "the same stage after sel= and zoom=");
  assert.ok((await stageOf(page)).held);
  await page.click('#sum-code .cv-colour a[data-colour="size"]');
  await page.waitForFunction(() => location.hash.includes("colour=size"));
  await settle(page);
  assert.ok(await sameStage(page), "the same stage after colour=");
  assert.equal(await page.evaluate(() => (window as unknown as { viewShown: number }).viewShown), 0, "the view was not shown again");
  assert.deepEqual(errors, []);
  await page.close();
});

for (const [renderer, opts] of RENDERERS_3D) {
  // @req ARCH-24 ARCH-43
  test(`3D (${renderer}): the 3D button tilts the same level; ⟳, ⟲, e and q turn it in 90° steps kept in the link as d3=; the tree keeps its items and focus, the selected building is in x-ray; 3 goes back to 2D; axe clean in light and dark`, async ({ S }) => {
    for (const dark of [false, true]) {
      const { page, errors } = await openPage(S, "#code?focus=src", { ...opts, dark });
      await stageAt(page, "src");
      const flat = await page.$$eval("#hx-tree [role=treeitem]", (es) => es.map((e) => e.id));
      await page.click('#sum-code [data-d3="toggle"]');
      await page.waitForFunction(() => /[?&]d3=0\b/.test(location.hash));
      await stageAt(page, "src");
      let st = await stageOf(page);
      assert.deepEqual([st.renderer, st.d3], [renderer, "0"]);
      assert.equal(await page.getAttribute('#sum-code [data-d3="toggle"]', "aria-pressed"), "true");
      assert.deepEqual(await page.$$eval("#hx-tree [role=treeitem]", (es) => es.map((e) => e.id)).then((ids) => ids.sort()), [...flat].sort(), "the same items, the same ids");
      await page.click('#sum-code [data-yaw="right"]');
      await page.waitForFunction(() => /[?&]d3=90\b/.test(location.hash));
      assert.equal((await stageOf(page)).renderer, renderer, "a turn keeps the renderer");
      await page.focus("#hx-tree");
      await page.keyboard.press("e");
      await page.waitForFunction(() => /[?&]d3=180\b/.test(location.hash));
      await page.keyboard.press("q");
      await page.waitForFunction(() => /[?&]d3=90\b/.test(location.hash));
      await page.click('#sum-code [data-yaw="left"]');
      await page.waitForFunction(() => /[?&]d3=0\b/.test(location.hash));
      await page.focus("#hx-tree");
      // 2.5D fits the level: + is no zoom there.
      await page.keyboard.press("+");
      await settle(page);
      assert.doesNotMatch(await page.evaluate(() => location.hash), /zoom=/, "no zoom in 2.5D");
      await page.keyboard.press("End");
      await page.waitForFunction(() => location.hash.includes("sel="));
      await settle(page);
      st = await stageOf(page);
      assert.ok(st.held, "the tree keeps keyboard focus");
      assert.match(await page.getAttribute("#code-stage", "data-xray") ?? "", /^\d+$/, "x-ray says how many buildings in front of the selection it faded");
      assert.deepEqual(await axe(page), [], `3D ${dark ? "dark" : "light"}`);
      await page.keyboard.press("3");
      await page.waitForFunction(() => !location.hash.includes("d3="));
      await stageAt(page, "src");
      st = await stageOf(page);
      assert.deepEqual([st.renderer, st.d3, st.held], ["svg", null, true], "3 again: 2D, focus kept");
      assert.deepEqual(errors, []);
      await page.close();
    }
  });
}

type Pt = [number, number];
type Iso = { key: string; kind: string; tone: string; strip?: string[]; roof: Pt[]; sides: Pt[][] };
/** The 3D stage's scene and its canvas's backing size, scrolled into view. */
const city = (page: Page) => page.evaluate(() => {
  const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas.hx-canvas")!;
  c.scrollIntoView({ block: "center" });
  // The scene is held in the stage's model by the id the canvas carries (PERF-8).
  return { scene: (new Function("return W")() as SceneSeam).scSceneOf(c) as { boxes: unknown[] }, size: { w: c.width, h: c.height } };
});
const bounds = (pts: Pt[]) => ({ x0: Math.min(...pts.map((p) => p[0])), x1: Math.max(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), y1: Math.max(...pts.map((p) => p[1])) });

for (const [renderer, opts] of RENDERERS_3D) {
  // @req ARCH-22 ARCH-43
  test(`3D (${renderer}): each module's family count strip is written on its roof, centred over its buildings, in the module's ink, as the 2.5D canvas writes it`, async ({ S }) => {
    const { page, errors } = await openPage(S, "#code?focus=src&d3=0", opts);
    await stageAt(page, "src");
    assert.equal((await stageOf(page)).renderer, renderer);
    const { scene, size } = await city(page);
    const unit = size.w / HX_BOX.w;
    // Where each shown strip's text lies: centred on its roof, its baseline at the roof's middle, 11 px a unit, a monospaced 0.6 em a character.
    const strips = (scIso(scene, size) as Iso[]).filter((b) => b.kind === "module" && b.strip).flatMap((b) => {
      const r = bounds(b.roof);
      const text = hxStripShown(b.strip, (r.x1 - r.x0) / 2 / unit);
      const [cx, cy, wide] = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2, text.length * 11 * unit * 0.6];
      return text ? [{ key: b.key, text, x: Math.round(cx - wide / 2 - 4), y: Math.round(cy - 11 * unit), w: Math.round(wide + 8), h: Math.round(13 * unit) }] : [];
    });
    assert.ok(strips.length >= 2, `strips on two roofs at least: ${JSON.stringify(strips)}`);
    // The Map's canvases as the page shows them, each over the last; a region's pixels in the module's ink.
    const inked = await page.evaluate((rs) => {
      const cs = [...document.querySelectorAll<HTMLCanvasElement>("#hx-tree canvas")];
      const out = document.createElement("canvas");
      [out.width, out.height] = [cs[0]!.width, cs[0]!.height];
      const x = out.getContext("2d")!;
      for (const c of cs) x.drawImage(c, 0, 0);
      const p = document.createElement("i");
      document.querySelector("#hx-tree")!.append(p);
      p.style.color = "var(--cv-node-ink)";
      const ink = getComputedStyle(p).color.match(/[\d.]+/g)!.slice(0, 3).map(Number);
      p.remove();
      return rs.map((r) => {
        const d = x.getImageData(r.x, r.y, r.w, r.h).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i + 3]! > 200 && [0, 1, 2].every((k) => Math.abs(d[i + k]! - ink[k]!) <= 6)) n++;
        return n;
      });
    }, strips);
    strips.forEach((st, i) => assert.ok(inked[i]! > 20, `${st.key}: "${st.text}" written on its roof in the module's ink (${inked[i]} px)`));
    assert.deepEqual(errors, []);
    await page.close();
  });
}

// @req ARCH-24 ARCH-22 ARCH-43
test("3D (webgl2): an overlay whose 2D context the browser lost is written again when the browser restores it (Chrome gives a dropped canvas back blank), its strips back", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?focus=src&d3=0");
  await stageAt(page, "src");
  assert.equal((await stageOf(page)).renderer, "webgl2");
  const inked = () => page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas.hx-over")!;
    return c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0);
  });
  await page.waitForFunction(() => {
    const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas.hx-over")!;
    return c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0);
  });
  // A restored context is blank: clear it, then say it was restored.
  await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas.hx-over")!;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
  });
  assert.equal(await inked(), false, "cleared");
  await page.evaluate(() => document.querySelector("#hx-tree canvas.hx-over")!.dispatchEvent(new Event("contextrestored")));
  await page.waitForFunction(() => {
    const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas.hx-over")!;
    return c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0);
  }, undefined, { timeout: 10_000 });
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-43 ARCH-22 ARCH-24
test("under forced colours 3D is the 2.5D canvas, each building's roof hatched by its class as 2D's cells are: a flagged building's roof is striped in CanvasText, an unflagged one's plain Canvas", async ({ S }) => {
  const { page, errors } = await openPage(S, `#code?focus=${encodeURIComponent("src/api")}&d3=0`);
  await stageAt(page, "src/api");
  await page.emulateMedia({ forcedColors: "active" });
  await page.waitForFunction(() => document.querySelector<HTMLElement>("#code-stage")?.dataset.renderer === "canvas");
  await settle(page);
  const { scene, size } = await city(page);
  const hatchOf = SC_FORCED_HATCH as Record<string, unknown>;
  const iso = (scIso(scene, size) as Iso[]).filter((b) => b.kind === "file");
  const flagged = iso.find((b) => hatchOf[b.tone]);
  const plain = iso.find((b) => !hatchOf[b.tone]);
  assert.ok(flagged && plain, `a flagged and an unflagged building: ${iso.map((b) => `${b.key} ${b.tone}`).join(", ")}`);
  // What stands in front of a building (drawn after it): its roof and sides, where the roof is not read.
  const front = (b: Iso) => iso.slice(iso.indexOf(b) + 1).flatMap((o) => [o.roof, ...o.sides]);
  // The share of a roof's middle (its outline shrunk to 60% about its centre, clear of its edges), where nothing in front covers it, nearer CanvasText than Canvas.
  const dark = (roof: Pt[], cover: Pt[][]) => page.evaluate(([pts, over]) => {
    const c = document.querySelector<HTMLCanvasElement>("#hx-tree canvas.hx-canvas")!;
    const sys = (name: string) => { c.style.color = name; const v = getComputedStyle(c).color.match(/[\d.]+/g)!.slice(0, 3).map(Number); c.style.color = ""; return v; };
    const [paper, text] = [sys("Canvas"), sys("CanvasText")];
    const [mx, my] = [pts.reduce((t, p) => t + p[0]! / pts.length, 0), pts.reduce((t, p) => t + p[1]! / pts.length, 0)];
    const poly = pts.map(([x, y]) => [mx + (x! - mx) * 0.6, my + (y! - my) * 0.6]);
    const within = (g: number[][], px: number, py: number) => {
      let r = false;
      for (let i = 0, j = g.length - 1; i < g.length; j = i++) if (g[i]![1]! > py !== g[j]![1]! > py && px < ((g[j]![0]! - g[i]![0]!) * (py - g[i]![1]!)) / (g[j]![1]! - g[i]![1]!) + g[i]![0]!) r = !r;
      return r;
    };
    // A pixel wholly clear of what stands in front: none of its corners under it.
    const inside = (px: number, py: number) => within(poly, px + 0.5, py + 0.5) && !over.some((g) => [[0, 0], [1, 0], [0, 1], [1, 1]].some(([dx, dy]) => within(g, px + dx!, py + dy!)));
    const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
    const near = (i: number, to: number[]) => to.reduce((t, v, k) => t + (d[i + k]! - v) ** 2, 0);
    let [all, ink] = [0, 0];
    for (let y = Math.floor(Math.min(...poly.map((p) => p[1]!))); y <= Math.max(...poly.map((p) => p[1]!)); y++) {
      for (let x = Math.floor(Math.min(...poly.map((p) => p[0]!))); x <= Math.max(...poly.map((p) => p[0]!)); x++) {
        if (!inside(x, y)) continue;
        const i = (y * c.width + x) * 4;
        all++;
        if (near(i, text) < near(i, paper)) ink++;
      }
    }
    return { all, share: ink / all };
  }, [roof, cover] as [Pt[], Pt[][]]);
  const [f, p] = [await dark(flagged!.roof, front(flagged!)), await dark(plain!.roof, front(plain!))];
  assert.ok(f.all > 100 && p.all > 100, `roofs big enough to read: ${f.all}, ${p.all}`);
  assert.ok(f.share > 0.05, `${flagged!.key} (${flagged!.tone}): its roof hatched, ${f.share.toFixed(3)} of it CanvasText`);
  assert.ok(p.share < 0.01, `${plain!.key} (${plain!.tone}): its roof plain, ${p.share.toFixed(3)} of it CanvasText`);
  assert.deepEqual(errors, []);
  await page.close();
});
