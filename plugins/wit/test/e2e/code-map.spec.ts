/**
 * The Code tab's Map (ARCH-11, ARCH-22) in headless Chrome, on a project built from a scenario whose
 * HEAD truth is declared (test/sim/scenarios/map.ts): the Map draws exactly the universe's files,
 * each sized by its blob bytes; it is coloured by Flags unless the link names another colour (old
 * colour= links still work); the legend counts each family's flagged files as the truth declares,
 * folds the families at 0, explains how to read the map and filters by family (only=); the table
 * twin is always there; under forced colours a severity's swatch and cell share one pattern; axe is
 * clean in light and dark.
 *
 * Run: npm run build && npx playwright test code-map
 */
import assert from "node:assert/strict";
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { build } from "../sim/build/scenario.ts";
import { mapTruth } from "../sim/scenarios/map.ts";
import { headTruth } from "../sim/truth.ts";
import { axe, openPage, settle, uiTest, type Page } from "./fixtures.ts";

/** The seed's own repository and files make way for the scenario's (its sessions and settings stay). */
function seedMap(root: string) {
  rmSync(join(root, ".git"), { recursive: true, force: true });
  for (const f of readdirSync(root)) if (/^f\d\.ts$/.test(f)) rmSync(join(root, f));
  build(mapTruth, root);
}

const test = uiTest("wit-codemap", { extra: seedMap });
const TRUTH = headTruth(mapTruth);
/** The families the Map draws, as the legend lists them: 2.13's, with 2.14's SOLID L and I (test-first is History's: in Now it folds, at 0). */
const FAMILIES = ["solid", "solid-l", "solid-i", "coupling", "cycles", "complexity", "hotspot", "tdd"];

/** Waits for the Map to be drawn. */
async function mapReady(page: Page) {
  await page.waitForSelector("#sum-code .hx-map .hx-svg", { state: "visible", timeout: 20_000 });
  await settle(page);
}

/** What the Map shows: each file cell (path, group, bytes from its rectangle, flags, severity, dimmed), the legend's families with counts, its fold line and the table's rows. */
async function read(page: Page) {
  return page.evaluate(() => {
    const cells = [...document.querySelectorAll<SVGAElement>("#sum-code .hx-map a.hx-cell")].map((a) => {
      const r = a.querySelector("rect")!;
      return {
        path: a.dataset.path!,
        group: a.dataset.group!,
        area: (Number(r.getAttribute("width")) + 1) * (Number(r.getAttribute("height")) + 1),
        flags: (a.dataset.flags ?? "").split(" ").filter(Boolean),
        sev: Number(a.dataset.sev),
        dim: a.classList.contains("hx-dim"),
        name: a.getAttribute("aria-label") ?? "",
      };
    });
    const families = [...document.querySelectorAll<HTMLElement>("#sum-code .hx-legend [data-family]")].map((e) => ({ family: e.dataset.family!, count: Number(e.querySelector(".hx-n")?.textContent), href: e.querySelector("a")?.getAttribute("href") ?? null, pressed: e.querySelector("a")?.getAttribute("aria-current") === "true" }));
    const fold = document.querySelector("#sum-code .hx-legend .hx-fold")?.textContent?.trim() ?? null;
    const how = !!document.querySelector("#sum-code .hx-legend details.hx-how summary");
    const rows = [...document.querySelectorAll<HTMLAnchorElement>("#sum-code .hx-map table.hx-tbl:not(.hx-etbl) tbody th a")].map((a) => ({ path: a.dataset.focus!, href: a.getAttribute("href") }));
    const all = document.querySelector<HTMLAnchorElement>("#sum-code .hx-map a.hx-all")?.getAttribute("href") ?? null;
    const colour = document.querySelector<HTMLElement>('#sum-code .cv-colour a[aria-current="true"]')?.dataset.colour ?? null;
    return { cells, families, fold, how, rows, all, colour };
  });
}

// @req ARCH-11 ARCH-22
test("the Map draws HEAD's universe sized by blob bytes, coloured by Flags; the legend counts each family as the truth declares, folds those at 0 and says how to read the map; the table twin lists every file; axe clean in light and dark", async ({ S }) => {
  for (const dark of [false, true]) {
    const { page, errors } = await openPage(S, "#code", { dark });
    await mapReady(page);
    const m = await read(page);
    assert.equal(m.colour, "flags", "Flags is the default colour");
    // The schema's table is an entity cell in the Data root after the files (2.14, ARCH-36), and the Dockerfile's an
    // Infra cell in the ci: root (2.15, ARCH-41), not files.
    assert.deepEqual(m.cells.map((c) => c.path).filter((p) => !/^(api|db|ci):/.test(p)).sort(), TRUTH.universe, "one cell per universe file, nothing outside it");
    // Within a module, cells share its box: their areas stand as their bytes do.
    for (const [mod, t] of Object.entries(TRUTH.modules)) {
      const inside = m.cells.filter((c) => c.path.startsWith(`${mod}/`));
      assert.equal(inside.length, t.files, `${mod}: its files`);
      const area = inside.reduce((n, c) => n + c.area, 0);
      for (const c of inside) assert.ok(Math.abs(c.area / area - TRUTH.area[c.path]! / t.area) < 0.03, `${c.path}: area ${(c.area / area).toFixed(3)} for bytes ${(TRUTH.area[c.path]! / t.area).toFixed(3)}`);
      // Each declared family's flagged files, counted from the cells.
      const counts: Record<string, number> = {};
      for (const c of inside) for (const f of c.flags) counts[f] = (counts[f] ?? 0) + 1;
      assert.deepEqual(counts, t.families, `${mod}: family counts`);
    }
    // The legend: only families with flags, each counted; the rest folded into one line.
    const total: Record<string, number> = {};
    for (const t of Object.values(TRUTH.modules)) for (const [f, n] of Object.entries(t.families)) total[f] = (total[f] ?? 0) + n!;
    assert.deepEqual(Object.fromEntries(m.families.map((f) => [f.family, f.count])), total, "the compact legend lists only families with a count, each with it");
    const folded = FAMILIES.filter((f) => !total[f]).length;
    assert.equal(m.fold, folded ? `${folded} more ${folded === 1 ? "kind" : "kinds"}, none here` : null, "no fold line when every family has a count");
    assert.ok(m.how, "How to read the map");
    // A flagged file says its flags in its name; a file with none says so.
    const cyc = m.cells.find((c) => c.path === "src/api/server.ts")!;
    assert.match(cyc.name, /import cycle \(observed\)/);
    assert.match(m.cells.find((c) => c.path === "src/core/big.ts")!.name, /single responsibility \(likely\)/);
    assert.match(m.cells.find((c) => c.path === "src/ui/theme.ts")!.name, /no flags/);
    assert.ok(m.cells.filter((c) => c.flags.length).every((c) => c.sev > 0) && m.cells.filter((c) => !c.flags.length).every((c) => c.sev === 0), "severity follows the flags");
    // The table twin: every file of the level, each a real link to its level (the entities have a table of their own).
    assert.deepEqual(m.rows.map((r) => r.path).sort(), TRUTH.universe);
    assert.ok(m.rows.every((r) => r.href?.startsWith("#code?") && r.href.includes("focus=")), "each row is a link to its file");
    assert.match(m.all ?? "", /details=1/, "Show all as table");
    assert.deepEqual(await axe(page), [], `axe ${dark ? "dark" : "light"}`);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req ARCH-22
test("a module's legend counts only its files' families and folds the rest into one line", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?focus=src%2Fui");
  await mapReady(page);
  const m = await read(page);
  const t = TRUTH.modules["src/ui"]!;
  assert.deepEqual(Object.fromEntries(m.families.map((f) => [f.family, f.count])), t.families, "src/ui's families, each counted");
  const folded = FAMILIES.filter((f) => !t.families[f as keyof typeof t.families]).length;
  assert.ok(folded > 0, "the truth leaves families at 0 in src/ui");
  assert.equal(m.fold, `${folded} more ${folded === 1 ? "kind" : "kinds"}, none here`);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-22
test("a legend row filters the Map by its family: the link keeps only=, the other cells are dimmed and named filtered, and the row again clears it", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code");
  await mapReady(page);
  const before = await read(page);
  const cycles = before.families.find((f) => f.family === "cycles")!;
  await page.click('#sum-code .hx-legend [data-family="cycles"] a');
  await page.waitForFunction(() => location.hash.includes("only=cycles"));
  await mapReady(page);
  const on = await read(page);
  assert.ok(on.families.find((f) => f.family === "cycles")!.pressed, "the row says it is the filter");
  for (const c of on.cells) {
    assert.equal(c.dim, !c.flags.includes("cycles"), `${c.path}: dimmed unless in a cycle`);
    if (c.dim) assert.match(c.name, /filtered/i);
  }
  assert.ok(cycles.href?.includes("only=cycles"));
  await page.click('#sum-code .hx-legend [data-family="cycles"] a');
  await page.waitForFunction(() => !location.hash.includes("only="));
  await mapReady(page);
  assert.ok((await read(page)).cells.every((c) => !c.dim), "cleared");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-11
test("Colour by: Complexity, Churn, Coverage, Size and Who wrote it each recolour the same cells; an old colour=complexity link still works", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?colour=complexity");
  await mapReady(page);
  const first = await read(page);
  assert.equal(first.colour, "complexity");
  for (const colour of ["churn", "coverage", "size", "who", "flags"]) {
    await page.click(`#sum-code .cv-colour a[data-colour="${colour}"]`);
    await page.waitForFunction((c) => (c === "flags" ? !location.hash.includes("colour=") : location.hash.includes(`colour=${c}`)), colour);
    await mapReady(page);
    const m = await read(page);
    assert.equal(m.colour, colour);
    assert.deepEqual(m.cells.map((c) => [c.path, Math.round(c.area)]), first.cells.map((c) => [c.path, Math.round(c.area)]), `${colour}: nothing moves`);
  }
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-22
test("under forced colours a severity's legend swatch and its cells share one pattern, and axe stays clean", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code");
  await mapReady(page);
  await page.emulateMedia({ forcedColors: "active" });
  await settle(page);
  const pairs = await page.evaluate(() => {
    const fill = (e: Element | null) => (e ? getComputedStyle(e).fill : null);
    return [0, 1, 2, 3, 4].map((s) => ({ s, swatch: fill(document.querySelector(`#sum-code .hx-legend .hx-ramp .hx-s${s}`)), cell: fill(document.querySelector(`#sum-code .hx-map a.hx-cell.hx-s${s} rect`)) }));
  });
  const shown = pairs.filter((p) => p.cell !== null);
  assert.ok(shown.length >= 2, "cells in two severities at least");
  for (const p of shown) {
    assert.match(p.swatch ?? "", /url\(/, `severity ${p.s}: the swatch is a pattern`);
    assert.equal(p.cell, p.swatch, `severity ${p.s}: cell and swatch share it`);
  }
  assert.equal(new Set(pairs.map((p) => p.swatch)).size, 5, "each severity its own pattern");
  // The Map and its legend; the page's chrome under forced colours is outside this check (docs/releases/2.12.md).
  assert.deepEqual(await axe(page, [], "#sum-code .hx-map"), []);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-22
test("under forced colours Who wrote it draws each product and No AI mark as a pattern of its own, shared by its legend swatch and its cells, and axe stays clean", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?colour=who");
  await mapReady(page);
  await page.emulateMedia({ forcedColors: "active" });
  await settle(page);
  const pairs = await page.evaluate(() => {
    const fill = (e: Element | null) => (e ? getComputedStyle(e).fill : null);
    // The products' swatches (the schema's table, an entity cell since 2.14, adds Not measured: it has no author).
    return [...document.querySelectorAll("#sum-code .hx-legend .hx-ramp .hx-sw rect")].filter((r) => [...r.classList].some((c) => /^hx-w/.test(c))).map((r) => {
      const cls = [...r.classList].find((c) => /^hx-w/.test(c))!;
      return { cls, swatch: fill(r), cell: fill(document.querySelector(`#sum-code .hx-map a.hx-cell.${cls} > rect`)) };
    });
  });
  assert.deepEqual(pairs.map((p) => p.cls), ["hx-w1", "hx-w0"], "Claude Code, then No AI mark");
  for (const p of pairs) {
    assert.match(p.swatch ?? "", /url\(/, `${p.cls}: the swatch is a pattern`);
    assert.equal(p.cell, p.swatch, `${p.cls}: cell and swatch share it`);
  }
  assert.equal(new Set(pairs.map((p) => p.swatch)).size, pairs.length, "each its own pattern");
  assert.deepEqual(await axe(page, [], "#sum-code .hx-map"), []);
  assert.deepEqual(errors, []);
  await page.close();
});

/*
 * Semantic zoom and the tree (ARCH-23, UX-23, UX-25): the Map is one tab stop, a tree whose active item is
 * aria-activedescendant; the level comes from focus= (L0 the system, L1 a module, L2 a file, L3 a symbol, a
 * method named Owner.name); the zoom control and mini-map; a click selects and a second drills; only ⌘/Ctrl
 * and wheel zoom.
 */

/** The focus a link names ("" for none). */
const focusOf = (page: Page) => page.evaluate(() => new URLSearchParams(location.hash.split("?")[1] ?? "").get("focus") ?? "");

/** Waits for the Map's tree at a focus ("" the system), drawn and settled. */
async function treeAt(page: Page, focus: string) {
  await page.waitForFunction((f) => document.querySelector<HTMLElement>("#sum-code #hx-tree")?.dataset.focus === f, focus, { timeout: 20_000 });
  await settle(page);
}

/** The tree as the page has it: its tab stops, the active item (id, focus, position, set size, name), the level's badge, the zoom and whether the tree holds keyboard focus. */
function tree(page: Page) {
  return page.evaluate(() => {
    const t = document.querySelector<HTMLElement>("#sum-code #hx-tree")!;
    const id = t.getAttribute("aria-activedescendant");
    const active = id ? document.getElementById(id) : null;
    const items = [...t.querySelectorAll<HTMLElement>('[role="treeitem"]')];
    return {
      role: t.getAttribute("role"),
      stops: [...document.querySelectorAll<HTMLElement>("#sum-code .hx-stage [tabindex]")].filter((e) => e.tabIndex >= 0).length,
      id,
      focus: active?.dataset.focus ?? null,
      pos: Number(active?.getAttribute("aria-posinset")),
      size: Number(active?.getAttribute("aria-setsize")),
      name: active?.getAttribute("aria-label") ?? "",
      items: items.length,
      itemsOk: items.every((e) => e.tabIndex === -1 && e.getAttribute("aria-level") === "1" && Number(e.getAttribute("aria-setsize")) === items.length && !!e.id && !!e.getAttribute("aria-label")),
      level: document.querySelector<HTMLElement>("#sum-code .hx-level")?.textContent?.trim() ?? null,
      scale: document.querySelector<HTMLElement>("#sum-code .hx-scale")?.textContent?.trim() ?? null,
      mini: !!document.querySelector("#sum-code .hx-mini"),
      touch: getComputedStyle(t).touchAction,
      held: document.activeElement === t,
      selected: [...t.querySelectorAll(".hx-sel")].map((e) => (e as HTMLElement).dataset.focus),
    };
  });
}

/** Each module's family count strip: its data (family → files), the text it shows, its fill and font and its name's; and CanvasText as the page resolves it. */
async function readStrips(page: Page) {
  return page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "CanvasText";
    document.body.append(probe);
    const canvasText = getComputedStyle(probe).color;
    probe.remove();
    const style = (e: Element | null) => (e ? { fill: getComputedStyle(e).fill, font: ["fontFamily", "fontWeight", "fontSize"].map((k) => getComputedStyle(e)[k as "fontFamily"]).join(" "), hidden: e.getAttribute("aria-hidden") } : null);
    const mods = [...document.querySelectorAll<SVGAElement>("#sum-code .hx-map a.hx-mod")].map((a) => {
      const next = a.nextElementSibling?.classList.contains("hx-strip") ? a.nextElementSibling : null;
      return {
        key: a.dataset.focus!,
        counts: Object.fromEntries((a.dataset.strip ?? "").split(" ").filter(Boolean).map((x) => [x.split(":")[0]!, Number(x.split(":")[1])])),
        text: next?.textContent ?? "",
        strip: style(next),
        name: style(a.querySelector(".hx-ml")),
      };
    });
    return { mods, canvasText };
  });
}

// @req ARCH-22 ARCH-23
test("each module's header shows its family count strip after its name: it counts the truth's families, is drawn in the name's ink in a monospaced 11 px in light and dark, hidden from assistive technology, and in CanvasText under forced colours", async ({ S }) => {
  for (const dark of [false, true]) {
    const { page, errors } = await openPage(S, "#code", { dark });
    await mapReady(page);
    const { mods } = await readStrips(page);
    const flagged = Object.entries(TRUTH.modules).filter(([, t]) => Object.keys(t.families).length);
    assert.ok(mods.filter((m) => m.text).length >= 2, "strips shown on two modules at least");
    for (const [key, t] of flagged) {
      const m = mods.find((x) => x.key === key)!;
      assert.ok(m, `${key}: a module box`);
      assert.deepEqual(m.counts, t.families, `${key}: its strip counts its files' families`);
      // A narrow module's header shows what fits of it, possibly nothing (its name and data still count every family).
      if (!m.text) continue;
      for (const seg of m.text.split(" · ")) assert.match(seg, /^\S+ \d+$/, `${key}: whole segments`);
      assert.equal(m.strip!.fill, m.name!.fill, `${key} ${dark ? "dark" : "light"}: the name's ink`);
      assert.notEqual(m.strip!.fill, "rgb(0, 0, 0)", `${key}: the design's ink, not SVG's default black`);
      // Monospaced, so HX_LOD.char measures it as hxStripShown does, as the canvas draws it.
      assert.match(m.strip!.font, /monospace 600 11px$/, `${key}: the strip's font`);
      assert.equal(m.strip!.hidden, "true", `${key}: hidden from assistive technology`);
    }
    if (!dark) {
      await page.emulateMedia({ forcedColors: "active" });
      await settle(page);
      const forced = await readStrips(page);
      for (const m of forced.mods.filter((x) => x.text)) assert.equal(m.strip!.fill, forced.canvasText, `${m.key}: CanvasText under forced colours`);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
});

// @req ARCH-23 UX-23 ARCH-9
test("a link to path#Owner.name opens the symbol level of its file with that method active; each level L0 to L3 says its level and is axe clean in light and dark", async ({ S }) => {
  const levels: [string, string, string][] = [["#code", "", "L0 System"], ["#code?focus=src%2Fapi", "src/api", "L1 Module"], ["#code?focus=src%2Fapi%2Frouter.ts", "src/api/router.ts", "L2 File"], ["#code?focus=src%2Fapi%2Frouter.ts%23Router.handle", "src/api/router.ts#Router.handle", "L3 Symbol"]];
  for (const dark of [false, true]) {
    for (const [hash, focus, level] of levels) {
      const { page, errors } = await openPage(S, hash, { dark });
      await treeAt(page, focus);
      const t = await tree(page);
      assert.equal(t.role, "tree");
      assert.equal(t.stops, 1, `${level}: the Map is one tab stop`);
      assert.ok(t.items > 0 && t.itemsOk, `${level}: every item a treeitem at level 1, out of the tab order, named, with its id and the level's set size`);
      assert.match(t.level ?? "", new RegExp(`^${level}`), "the level's badge");
      if (focus.includes("#")) {
        assert.equal(t.focus, focus, "the method the link names is the active item");
        assert.match(t.name, /^Router\.handle, method/, "a method is named Owner.name");
      }
      if (focus === "src/api/router.ts") assert.deepEqual(await page.$$eval("#hx-tree [role=treeitem]", (es) => es.map((e) => (e as HTMLElement).dataset.focus)), ["src/api/router.ts#Router.handle", "src/api/router.ts#Router.mount", "src/api/router.ts#toolFor"], "the file's symbols in source order");
      assert.deepEqual(await axe(page), [], `${level} ${dark ? "dark" : "light"}`);
      assert.deepEqual(errors, []);
      await page.close();
    }
  }
});

// @req UX-23
test("the tree's keys: Home, End, Up and Down move the active item in Hilbert order; Enter drills to the first child, then Backspace goes up with the item you came from active again; Right and Left do the same; focus stays on the tree; under a legend filter Down skips the dimmed items", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?focus=src");
  await treeAt(page, "src");
  await page.focus("#hx-tree");
  await page.keyboard.press("Home");
  let t = await tree(page);
  assert.equal(t.pos, 1);
  await page.keyboard.press("ArrowDown");
  assert.equal((await tree(page)).pos, 2);
  await page.keyboard.press("ArrowUp");
  assert.equal((await tree(page)).pos, 1);
  await page.keyboard.press("End");
  t = await tree(page);
  assert.equal(t.pos, t.size);
  // To src/api's box, by the keys alone.
  const at = await page.$eval('#hx-tree [data-focus="src/api"]', (e) => Number(e.getAttribute("aria-posinset")));
  await page.keyboard.press("Home");
  for (let i = 1; i < at; i++) await page.keyboard.press("ArrowDown");
  const from = await tree(page);
  assert.equal(from.focus, "src/api");
  for (const [down, up] of [["Enter", "Backspace"], ["ArrowRight", "ArrowLeft"]]) {
    await page.keyboard.press(down!);
    await treeAt(page, "src/api");
    t = await tree(page);
    assert.equal(t.pos, 1, `${down}: the first child is active`);
    assert.ok(t.held, `${down}: keyboard focus stays on the tree`);
    await page.keyboard.press(up!);
    await treeAt(page, "src");
    t = await tree(page);
    assert.equal(t.id, from.id, `${up}: the item you came from is active again`);
    assert.ok(t.held, `${up}: keyboard focus stays on the tree`);
  }
  // Under a legend filter the page hands the reducer the dimmed items, so Down skips them (the reducer's unit tests hold the rule).
  await page.goto(`${S.base}#code?focus=src&only=cycles`);
  await treeAt(page, "src");
  await page.focus("#hx-tree");
  const kept = await page.$$eval('#hx-tree [role="treeitem"]:not(.hx-dim)', (es) => es.map((e) => ({ focus: (e as HTMLElement).dataset.focus!, pos: Number(e.getAttribute("aria-posinset")) })).sort((a, b) => a.pos - b.pos).map((i) => i.focus));
  assert.ok(kept.length > 1 && (await page.$$('#hx-tree [role="treeitem"].hx-dim')).length > 0, "some dimmed, some kept");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowDown");
  await page.waitForFunction((f) => document.getElementById(document.querySelector("#hx-tree")?.getAttribute("aria-activedescendant") ?? "")?.dataset.focus === f, kept[1]!);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-25 ARCH-23
test("a click selects, a second click drills, ⌘-click opens a new tab; a plain wheel scrolls the page, ⌘ or Ctrl and the wheel zoom; the zoom control and the mini-map; one finger pans only when zoomed", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?focus=src%2Fapi", { height: 600 });
  await treeAt(page, "src/api");
  const cell = '#hx-tree [data-focus="src/api/routes.ts"]';
  await page.click(cell);
  await page.waitForFunction(() => new URLSearchParams(location.hash.split("?")[1] ?? "").get("sel") === "src/api/routes.ts");
  let t = await tree(page);
  assert.equal(await focusOf(page), "src/api", "a first click doesn't drill");
  assert.equal(t.focus, "src/api/routes.ts", "it selects: the active item");
  assert.deepEqual(t.selected, ["src/api/routes.ts"], "ringed");
  // ⌘-click (Ctrl elsewhere) leaves the page where it is and opens the node in a new tab.
  const [tab] = await Promise.all([page.context().waitForEvent("page"), page.click(cell, { modifiers: ["ControlOrMeta"] })]);
  await tab.close();
  assert.equal(await focusOf(page), "src/api");
  await page.click(cell);
  await treeAt(page, "src/api/routes.ts");
  assert.equal(await focusOf(page), "src/api/routes.ts", "a second click drills");
  await page.goBack();
  await treeAt(page, "src/api");
  // A plain wheel over the Map scrolls the page and leaves the scale.
  await page.locator("#hx-tree").scrollIntoViewIfNeeded();
  const box = (await page.locator("#hx-tree").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const y0 = await page.evaluate(() => scrollY);
  await page.mouse.wheel(0, 200);
  await page.waitForFunction((y) => scrollY > y, y0);
  t = await tree(page);
  assert.equal(t.scale, "100%");
  assert.equal(t.mini, false, "no mini-map at scale 1");
  assert.equal(t.touch, "pan-y", "at scale 1 one finger scrolls the page");
  // Ctrl and the wheel zoom in.
  const at = (await page.locator("#hx-tree").boundingBox())!;
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -200);
  await page.keyboard.up("Control");
  await page.waitForFunction(() => document.querySelector("#sum-code .hx-scale")?.textContent?.trim() !== "100%");
  t = await tree(page);
  assert.ok(parseInt(t.scale!) > 100, `zoomed in: ${t.scale}`);
  assert.ok(t.mini, "the mini-map shows at scale > 1");
  assert.equal(t.touch, "none", "zoomed, one finger pans");
  assert.match(await page.evaluate(() => location.hash), /zoom=/, "the camera is in the link");
  // Fit returns to scale 1; + and − step it.
  await page.click('#sum-code .hx-zoom [data-zoom="fit"]');
  await page.waitForFunction(() => document.querySelector("#sum-code .hx-scale")?.textContent?.trim() === "100%");
  assert.equal((await tree(page)).mini, false);
  assert.doesNotMatch(await page.evaluate(() => location.hash), /zoom=/);
  await page.click('#sum-code .hx-zoom [data-zoom="in"]');
  await page.waitForFunction(() => document.querySelector("#sum-code .hx-scale")?.textContent?.trim() === "200%");
  await page.click('#sum-code .hx-zoom [data-zoom="out"]');
  await page.waitForFunction(() => document.querySelector("#sum-code .hx-scale")?.textContent?.trim() === "100%");
  // Touch, as the Map hears it (pointer events): one finger at 1× leaves the camera to the page; zoomed, it pans; two pinch.
  const zoomOf = () => page.evaluate(() => new URLSearchParams(location.hash.split("?")[1] ?? "").get("zoom"));
  const touch = (steps: [string, number, number, number][]) => page.evaluate((st) => {
    for (const [type, id, dx, dy] of st) {
      const svg = document.querySelector("#hx-tree svg")!;
      const r = svg.getBoundingClientRect();
      svg.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", isPrimary: id === 1, bubbles: true, clientX: r.x + r.width / 2 + dx, clientY: r.y + r.height / 2 + dy }));
    }
  }, steps);
  await touch([["pointerdown", 1, 0, 0], ["pointermove", 1, 60, 0], ["pointerup", 1, 60, 0]]);
  await settle(page);
  assert.equal(await zoomOf(), null, "at 1× one finger is the page's");
  await page.click('#sum-code .hx-zoom [data-zoom="in"]');
  await page.waitForFunction(() => new URLSearchParams(location.hash.split("?")[1] ?? "").get("zoom") === "2_500_300");
  await touch([["pointerdown", 1, 0, 0], ["pointermove", 1, 60, 30], ["pointerup", 1, 60, 30]]);
  await page.waitForFunction(() => { const z = new URLSearchParams(location.hash.split("?")[1] ?? "").get("zoom"); return !!z && z !== "2_500_300"; });
  const [, x, y] = (await zoomOf())!.split("_").map(Number);
  assert.ok(x! < 500 && y! < 300, `zoomed, one finger pans: the map follows it (${x}, ${y})`);
  await touch([["pointerdown", 1, -20, 0], ["pointerdown", 2, 20, 0], ["pointermove", 1, -60, 0], ["pointerup", 1, -60, 0], ["pointerup", 2, 20, 0]]);
  await page.waitForFunction(() => Number(new URLSearchParams(location.hash.split("?")[1] ?? "").get("zoom")?.split("_")[0]) > 2);
  assert.deepEqual(errors, []);
  await page.close();
});

/** The link's query as an object. */
const linkOf = (page: Page) => page.evaluate(() => Object.fromEntries(new URLSearchParams(location.hash.split("?")[1] ?? "")));

// @req ARCH-23 UX-23
test("a new level opens at Fit with nothing selected: zoomed and with an item selected, Enter drills and the link has no zoom= or sel=, the scale 100%", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?focus=src");
  await treeAt(page, "src");
  await page.focus("#hx-tree");
  await page.keyboard.press("+");
  await page.waitForFunction(() => location.hash.includes("zoom="));
  await page.keyboard.press("ArrowDown");
  await page.waitForFunction(() => location.hash.includes("sel="));
  const sel = (await linkOf(page)).sel!;
  await page.keyboard.press("Enter");
  await treeAt(page, sel);
  const q = await linkOf(page);
  assert.equal(q.zoom, undefined, "no zoom=");
  assert.equal(q.sel, undefined, "no sel=");
  assert.equal((await tree(page)).scale, "100%");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-23 ARCH-23
test("selecting, moving and zooming replace the link, so Back leaves the level rather than stepping through each key; Backspace at the system and Enter on L3's own symbol change nothing; Backspace at src goes up to the system with src active", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?focus=src");
  await treeAt(page, "src");
  const before = await page.evaluate(() => history.length);
  await page.focus("#hx-tree");
  await page.keyboard.press("ArrowDown");
  await page.waitForFunction(() => location.hash.includes("sel="));
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("+");
  await page.waitForFunction(() => location.hash.includes("zoom="));
  await page.click('#sum-code .hx-zoom [data-zoom="in"]');
  await page.waitForFunction(() => /zoom=4_/.test(location.hash));
  assert.equal(await page.evaluate(() => history.length), before, "no entry added");
  // Up from src: the system, the link naming src as the item you came from (the system draws src's modules, not src).
  await page.focus("#hx-tree");
  await page.keyboard.press("Backspace");
  await treeAt(page, "");
  let t = await tree(page);
  assert.deepEqual([(await linkOf(page)).sel, t.held], ["src", true]);
  // At the system there is no up.
  const top = await page.evaluate(() => location.hash);
  await page.keyboard.press("Backspace");
  await settle(page);
  assert.equal(await page.evaluate(() => location.hash), top, "Backspace at L0: nothing");
  // At L3 Enter on the focused symbol drills nowhere.
  await page.goto(`${S.base}#code?focus=src%2Fapi%2Frouter.ts%23Router.mount`);
  await treeAt(page, "src/api/router.ts#Router.mount");
  await page.focus("#hx-tree");
  const l3 = await page.evaluate(() => location.hash);
  await page.keyboard.press("Enter");
  await settle(page);
  assert.equal(await page.evaluate(() => location.hash), l3, "Enter on L3's symbol: nothing");
  t = await tree(page);
  assert.equal(t.focus, "src/api/router.ts#Router.mount");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-25
test("with nothing selected the first item is active, and a click on it selects it rather than drilling", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?focus=src%2Fapi");
  await treeAt(page, "src/api");
  const first = (await tree(page)).focus!;
  await page.click(`#hx-tree [data-focus="${first}"]`);
  await page.waitForFunction((f) => new URLSearchParams(location.hash.split("?")[1] ?? "").get("sel") === f, first);
  assert.equal(await focusOf(page), "src/api", "a first click doesn't drill");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-23
test("above 1× a press or drag on the mini-map centres the view there, replacing zoom=", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?focus=src&zoom=4_500_300");
  await treeAt(page, "src");
  const before = await page.evaluate(() => history.length);
  await page.locator("#sum-code .hx-mini").scrollIntoViewIfNeeded();
  const mini = (await page.locator("#sum-code .hx-mini").boundingBox())!;
  const centre = async () => (await linkOf(page)).zoom!.split("_").map(Number);
  const near = (c: number[], x: number, y: number) => c[0] === 4 && Math.abs(c[1]! - x) <= 12 && Math.abs(c[2]! - y) <= 12;
  // A quarter of the way across the mini-map and down is the box's (250, 150).
  await page.mouse.move(mini.x + mini.width / 4, mini.y + mini.height / 4);
  await page.mouse.down();
  await page.waitForFunction(() => new URLSearchParams(location.hash.split("?")[1] ?? "").get("zoom") !== "4_500_300");
  assert.ok(near(await centre(), 250, 150), `pressed: ${await centre()}`);
  // Dragged to its middle: the box's middle.
  await page.mouse.move(mini.x + (mini.width * 3) / 4, mini.y + (mini.height * 3) / 4, { steps: 4 });
  await page.waitForFunction(() => Number(new URLSearchParams(location.hash.split("?")[1] ?? "").get("zoom")?.split("_")[1]) > 600);
  assert.ok(near(await centre(), 750, 450), `dragged: ${await centre()}`);
  await page.mouse.up();
  assert.equal(await page.evaluate(() => history.length), before, "replaced, not pushed");
  assert.deepEqual(errors, []);
  await page.close();
});

// @req UX-25
test("a cancelled touch is let go: after one finger's pointercancel, another finger alone pans rather than pinches", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?focus=src%2Fapi&zoom=2_500_300");
  await treeAt(page, "src/api");
  await page.evaluate(() => {
    const svg = document.querySelector("#hx-tree svg")!;
    const r = svg.getBoundingClientRect();
    const fire = (type: string, id: number, dx: number) => svg.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", bubbles: true, clientX: r.x + r.width / 2 + dx, clientY: r.y + r.height / 2 }));
    fire("pointerdown", 1, -40);
    fire("pointercancel", 1, -40);
    fire("pointerdown", 2, 40);
    fire("pointermove", 2, 100);
    fire("pointerup", 2, 100);
  });
  await page.waitForFunction(() => new URLSearchParams(location.hash.split("?")[1] ?? "").get("zoom") !== "2_500_300");
  const [scale, x] = (await linkOf(page)).zoom!.split("_").map(Number);
  assert.equal(scale, 2, "no pinch: the scale is kept");
  assert.ok(x! < 500, `panned: ${x}`);
  assert.deepEqual(errors, []);
  await page.close();
});

// @req ARCH-23 UX-23
test("the symbol level's hard cases: two classes with a method of one name are Circle.area and Square.area, a TypeScript overload is one function, and a getter with its setter are two items, Box.v and Box.v@2, each named with its line; Enter on the second opens Box.v's level with it active", async ({ S }) => {
  const { page, errors } = await openPage(S, "#code?focus=src%2Fapi%2Fshapes.ts");
  await treeAt(page, "src/api/shapes.ts");
  const its = await page.$$eval("#hx-tree [role=treeitem]", (es) => es.map((e) => ({ focus: (e as HTMLElement).dataset.focus!, id: e.id, name: e.getAttribute("aria-label")! })));
  assert.deepEqual(its.map((i) => i.focus), ["src/api/shapes.ts#Circle.area", "src/api/shapes.ts#Square.area", "src/api/shapes.ts#parse", "src/api/shapes.ts#Box.v", "src/api/shapes.ts#Box.v@2"]);
  assert.equal(new Set(its.map((i) => i.id)).size, its.length, "each its own id");
  assert.match(its[3]!.name, /^Box\.v \(line \d+\), method/);
  assert.match(its[4]!.name, /^Box\.v \(line \d+\), method/);
  assert.notEqual(its[3]!.name, its[4]!.name);
  await page.focus("#hx-tree");
  await page.keyboard.press("End");
  await page.waitForFunction(() => location.hash.includes("sel=src%2Fapi%2Fshapes.ts%23Box.v%402"));
  await page.keyboard.press("Enter");
  await treeAt(page, "src/api/shapes.ts#Box.v");
  const t = await tree(page);
  assert.deepEqual([t.focus, t.held], ["src/api/shapes.ts#Box.v@2", true], "the second, active, focus kept");
  assert.deepEqual(await axe(page), []);
  assert.deepEqual(errors, []);
  await page.close();
});
