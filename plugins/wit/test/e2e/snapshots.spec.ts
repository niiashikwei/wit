/**
 * Every design in the registry x every page (each view, and each of the Code tab's Views, UI-34), at
 * 1280 px in light, on the frozen store: the accessibility tree of the header and of the main content
 * matches its committed snapshot (__snapshots__/snapshots.spec.ts/<design>-<page>-header|main.yml, the
 * Code tab's Map as "code" and its other Views as "code-<pic>"), so every label, number and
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
import { keyNumbers, VIEW_PAGES } from "../../web/src/nav.js";
import { PARADIGMS } from "../../web/src/paradigms/index.js";
import { answersFor, apiQuiet, openPage, settle, uiTest } from "./fixtures.ts";

const test = uiTest("wit-snap");
// Each test only reads, so they spread over the workers (each with its own store and server).
test.describe.configure({ mode: "parallel" });
const IDS: string[] = (PARADIGMS as { id: string }[]).map((p) => p.id);
/** Every page: its view, the Code View it shows (none off Code), its link and its snapshots' name. */
const PAGES = (VIEW_PAGES as { key: string }[]).map(({ key }) => {
  const [view, pic = null] = key.split(":") as [string, string?];
  return { view, pic, hash: pic && pic !== "map" ? `#${view}?pic=${pic}` : `#${view}`, name: pic && pic !== "map" ? `${view}-${pic}` : view };
});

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
async function matchAria(loc: Locator, name: string, mask: (s: string) => string = (s) => s) {
  const file = test.info().snapshotPath(name);
  if (!existsSync(file) || ["all", "changed"].includes(test.info().config.updateSnapshots)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${mask(await stableAria(loc))}\n`);
  }
  const want = readFileSync(file, "utf8").replace(/\n$/, "");
  await expect.poll(async () => mask(await loc.ariaSnapshot()), { message: name, timeout: 20_000 }).toBe(want);
}

/**
 * Practices › Machine samples this computer's processes and disk at each read (2.16): its numbers, and
 * which process groups are running, are the machine running the test, not the frozen store's. So its
 * snapshot is of its summary (the question, headline, key numbers and Views nav), with numbers and
 * their byte units masked, and its resources.* key numbers are not compared (the tools' read is a
 * later sample); its commands' times still are. Its details are checked by shell-handlers.spec.
 */
const LIVE_PAGES = new Set(["practices-machine"]);
const maskLive = (s: string) => s.replace(/\d[\d.,]*( ?[KMGT]?B\b)?/g, "#");

type Num = { id: string; display: string; value: unknown };

for (const id of IDS) {
  for (const { view, pic, hash, name } of PAGES) {
    // @req UX-2 UI-9 UI-8 UI-34
    test(`${id} ${name}: the header and main content match their snapshot, and the key numbers match the tools' own answers`, async ({ S }) => {
      const opened = await openPage(S, hash, { paradigm: id, width: 1280, height: 900 });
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
        const want = (keyNumbers(view, data, DEFINITIONS, pic) as Num[]).map((n) => ({ id: n.id, display: n.display }));
        assert.ok(want.length >= 3, `${name}: ${want.length} key numbers`);
        if (LIVE_PAGES.has(name)) want.splice(0, want.length, ...want.filter((n) => !n.id.startsWith("resources.")));
        const shown = await page.evaluate((v: string) => Object.fromEntries([...document.querySelectorAll<HTMLElement>(`#sum-${v} [data-act=why][data-metric]`)].filter((e) => e.checkVisibility()).map((e) => [e.dataset.metric!, (e.textContent ?? "").replace(/\s+/g, " ").trim()])), view);
        for (const n of want) {
          assert.ok(n.id in shown, `${id} ${name}: no visible ${n.id} (shown: ${Object.keys(shown).join(", ")})`);
          assert.ok(shown[n.id]!.includes(n.display), `${id} ${name} ${n.id}: the page shows "${shown[n.id]}", the tools say ${n.display}`);
        }
      }
      const mask = LIVE_PAGES.has(name) ? maskLive : undefined;
      await matchAria(page.locator("header.top"), `${id}-${name}-header.yml`, mask);
      await matchAria(page.locator(mask ? `#sum-${view}` : "#main"), `${id}-${name}-main.yml`, mask);
      assert.deepEqual(errors, []);
      await page.close();
    });
  }
}
