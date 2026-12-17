/**
 * Every design in the registry x every view, at 1280 px in light, on the frozen store: the
 * accessibility tree of the header and of the main content matches its committed snapshot
 * (__snapshots__/snapshots.spec.ts/<design>-<view>-header|main.yml), so every label, number and
 * verdict on screen is a known value; and each view's key numbers are checked against the same tool
 * handlers run apart from the page (a child process on the same store, under the same clock), so a
 * snapshot can never bless a wrong number. Update the snapshots with `npx playwright test snapshots
 * --update-snapshots` and review the diff. Skips with a message when no Chrome is installed.
 */
import assert from "node:assert/strict";
import { expect, type Locator } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { DEFINITIONS } from "../../src/core/definitions.ts";
import { keyNumbers } from "../../web/src/nav.js";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { answersFor, apiQuiet, openPage, SERVED_VIEWS, settle, uiTest } from "./fixtures.ts";

const test = uiTest("wit-snap");
// Each test only reads, so they spread over the workers (each with its own store and server).
test.describe.configure({ mode: "parallel" });
const IDS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);

/** The tool and its input a page request read (as the server parses its query string). */
function askOf(url: string): [string, Record<string, unknown>] | null {
  const u = new URL(url);
  if (!u.pathname.startsWith("/api/wit_")) return null;
  const input: Record<string, unknown> = {};
  for (const [k, v] of u.searchParams) if (v !== "") input[k] = v;
  return [u.pathname.slice("/api/".length), input];
}

/** A locator's accessibility tree once it has stopped changing (the same for 1 s), at most 20 s. */
async function stableAria(loc: Locator): Promise<string> {
  let last = await loc.ariaSnapshot();
  for (let since = Date.now(), end = Date.now() + 20_000; Date.now() < end; ) {
    await new Promise((r) => setTimeout(r, 200));
    const now = await loc.ariaSnapshot();
    if (now !== last) { last = now; since = Date.now(); } else if (Date.now() - since >= 1000) break;
  }
  return last;
}

/**
 * The accessibility tree matches the committed snapshot exactly, every word and number literal (waited
 * for up to 20 s while the page fills in). Playwright's own toMatchAriaSnapshot writes numbers as
 * patterns (/\d+ days/) and matches lists partially, so the snapshot is written from ariaSnapshot()
 * as it is: when missing, or with --update-snapshots.
 */
async function matchAria(loc: Locator, name: string) {
  const file = test.info().snapshotPath(name);
  if (!existsSync(file) || ["all", "changed"].includes(test.info().config.updateSnapshots)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${await stableAria(loc)}\n`);
  }
  const want = readFileSync(file, "utf8").replace(/\n$/, "");
  await expect.poll(() => loc.ariaSnapshot(), { message: name, timeout: 20_000 }).toBe(want);
}

type Num = { id: string; display: string; value: unknown };
/** Hybrid writes a figure into a sentence: "no data yet" for no value, a lone word such as "Holding" in lower case (paradigms/hybrid.js). */
const hybridWords = (n: Num) => (n.value == null && n.display === "–" ? "no data yet" : /^[A-Z][a-z]+$/.test(n.display) ? n.display.toLowerCase() : n.display);

for (const id of IDS) {
  for (const view of SERVED_VIEWS) {
    // @req UX-2 UI-9 UI-8
    test(`${id} ${view}: the header and main content match their snapshot, and the key numbers match the tools' own answers`, async ({ S }) => {
      const opened = await openPage(S, `#${view}`, { paradigm: id, width: 1280, height: 900 });
      const { page, errors, requests } = opened;
      await apiQuiet(opened);
      await settle(page);
      if (view !== "glossary") {
        // The tools the page read for this view, asked again apart from the page; the key numbers they make.
        const asks = new Map<string, Record<string, unknown>>();
        for (const u of requests) {
          const a = askOf(u);
          if (a && !asks.has(a[0])) asks.set(a[0], a[1]);
        }
        const tools = [...asks.keys()].filter((t) => !["wit_definitions", "wit_projects", "wit_inventory", "wit_overhead", "wit_live", "wit_timeline"].includes(t));
        const answers = answersFor(S, tools.map((t) => [t, asks.get(t)!]));
        const data = Object.fromEntries(tools.map((t, i) => [t, answers[i]]));
        const want = (keyNumbers(view, data, DEFINITIONS) as Num[]).map((n) => ({ id: n.id, display: id === "hybrid" ? hybridWords(n) : n.display }));
        assert.ok(want.length >= 3, `${view}: ${want.length} key numbers`);
        const shown = await page.evaluate((v: string) => Object.fromEntries([...document.querySelectorAll<HTMLElement>(`#sum-${v} [data-act=why][data-metric]`)].filter((e) => e.checkVisibility()).map((e) => [e.dataset.metric!, (e.textContent ?? "").replace(/\s+/g, " ").trim()])), view);
        for (const n of want) {
          assert.ok(n.id in shown, `${id} ${view}: no visible ${n.id} (shown: ${Object.keys(shown).join(", ")})`);
          assert.ok(shown[n.id]!.includes(n.display), `${id} ${view} ${n.id}: the page shows "${shown[n.id]}", the tools say ${n.display}`);
        }
      }
      await matchAria(page.locator("header.top"), `${id}-${view}-header.yml`);
      await matchAria(page.locator("#main"), `${id}-${view}-main.yml`);
      assert.deepEqual(errors, []);
      await page.close();
    });
  }
}
