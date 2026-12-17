// The Code view over the real wit_codebase, no stub: Wit scans a small layered project (tracked in
// git), works out its modules, cycle, rule break and insights, and the page shows them, down to a
// file's importers. The stubbed spec (req-code-view.spec.ts) covers every design and the pictures;
// this one proves the scanner, the analysis and the tool behind them, end to end, in one design.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { offsite, openPage, uiTest } from "./fixtures.ts";

/** Four modules under src/: ui and core import each other (a cycle), core imports ui against the rule, api uses ui. */
const FILES: Record<string, string> = {
  "src/core/store.ts": 'import { render } from "../ui/view.ts";\nexport class Store { show() { return render(); } }\n',
  "src/ui/view.ts": 'import { Store } from "../core/store.ts";\nexport function render() { return String(Store); }\n',
  "src/api/handler.ts": 'import { render } from "../ui/view.ts";\nimport express from "express";\nexport const handle = () => [render(), express];\n',
  "src/tools/cli.ts": 'import { handle } from "../api/handler.ts";\nif (import.meta.main) handle();\n',
  // The same 60-odd-token function in two files, its names changed: duplicated code (ARCH-15).
  "src/api/sum.ts": `export function total(items: number[]) {\n  let sum = 0;\n  for (const item of items) {\n    if (item > 0 && item < 100) sum += item * 2;\n    else if (item >= 100) sum += item;\n  }\n  return sum > 10 ? sum - 1 : sum + 1;\n}\n`,
  "src/tools/add.ts": `export function count(values: number[]) {\n  let acc = 0;\n  for (const v of values) {\n    if (v > 0 && v < 100) acc += v * 2;\n    else if (v >= 100) acc += v;\n  }\n  return acc > 10 ? acc - 1 : acc + 1;\n}\n`,
  // A class whose add and count share items but reset touches only total: 1 of its 3 method pairs connected (ARCH-18).
  "src/core/cart.ts": "export class Cart {\n  items: number[] = [];\n  total = 0;\n  add(x: number) { this.items.push(x); }\n  count() { return this.items.length; }\n  reset() { this.total = 0; }\n}\n",
  // Two assertions in a test file (ARCH-19).
  "test/cart.test.ts": 'import assert from "node:assert/strict";\nimport { Cart } from "../src/core/cart.ts";\nassert.equal(new Cart().count(), 0);\nassert.ok(new Cart());\n',
  // sum.ts untested, add.ts fully tested: the same branchy function is risky in one and not the other (ARCH-20).
  "coverage/lcov.info": "SF:src/api/sum.ts\nLF:8\nLH:0\nend_of_record\nSF:src/tools/add.ts\nLF:8\nLH:8\nend_of_record\n",
  ".claude/wit.json": JSON.stringify({ architecture: { rules: [{ from: "src/core/**", mustNot: "src/ui/**" }] } }),
};

const test = uiTest("wit-codeview-real", {
  extra: (root) => {
    for (const [path, text] of Object.entries(FILES)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    execFileSync("git", ["add", "."], { cwd: root });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-q", "-m", "feat: layered code"], { cwd: root });
  },
});

// @req ARCH-5 ARCH-6 ARCH-7 ARCH-8 ARCH-9 ARCH-13
test("the real wit_codebase: the project's modules, its import cycle and rule break first among the insights, and a file's importers", async ({ S }) => {
  const { page, errors, requests } = await openPage(S, "#code");
  const level = () => page.evaluate(() => document.querySelector<HTMLElement>("#code-view")?.dataset.cvLevel ?? "");
  await page.waitForFunction(() => document.querySelector<HTMLElement>("#code-view")?.dataset.cvLevel === "system", undefined, { timeout: 60_000 });
  assert.ok(requests.some((u) => u.includes("/api/wit_codebase")), "the view asked the tool");
  const view = (await page.locator("#code-view").innerText()).replace(/\s+/g, " ");
  // ARCH-5: the modules at the chosen depth.
  for (const m of ["core", "ui", "api", "tools"]) assert.match(view, new RegExp(`\\b${m}\\b`), `module ${m}`);
  // ARCH-6, ARCH-7, ARCH-8: the cycle and the rule break lead the insights; the CLI runs itself, so it is no orphan.
  const insights = await page.locator(".cv-ins li").allInnerTexts();
  assert.ok(insights.length >= 2, insights.join(" | "));
  assert.match(insights[0]!, /core and ui import one another/, insights.join(" | "));
  assert.match(insights[0]!, /Break it at its lightest link/, "where to break it");
  assert.match(insights[0]!, /can break the others/, "why it matters");
  assert.ok(insights.some((i) => /rule/i.test(i) && /src\/core/.test(i)), insights.join(" | "));
  assert.ok(!insights.some((i) => /Nothing imports src\/tools\/cli\.ts/.test(i)), "a file that runs itself is an entry point");
  assert.ok(insights.some((i) => /express/.test(i)), "the external package");
  // ARCH-13: honest about how it was read.
  assert.match(view, /approximate/i);
  // ARCH-9: a file's level, from the URL: who imports it, with lines.
  await page.evaluate(() => { location.hash = "#code?focus=src/ui/view.ts"; });
  await page.waitForFunction(() => document.querySelector<HTMLElement>("#code-view")?.dataset.cvLevel === "file", undefined, { timeout: 60_000 });
  assert.equal(await level(), "file");
  const file = (await page.locator("#code-view").innerText()).replace(/\s+/g, " ");
  assert.match(file, /src\/core\/store\.ts/);
  assert.match(file, /src\/api\/handler\.ts/);
  assert.deepEqual(errors, []);
  assert.deepEqual(offsite(S, requests), []);
  await page.close();
});

// @req ARCH-15 ARCH-16 ARCH-17 ARCH-18 ARCH-19 ARCH-20 ARCH-21 FLOW-10
test("the real wit_codebase's metrics: Pipeline and Code groups with the scan's, git's and CI's values, the duplicated function found with both places, the riskiest file and least cohesive class listed, DORA linked to Flow", async ({ S }) => {
  const { page, errors, requests } = await openPage(S, "#code");
  await page.waitForSelector("#code-view .cv-metrics tbody tr", { state: "attached", timeout: 60_000 });
  const groups = await page.locator("#code-view .cv-met-group").allTextContents();
  assert.deepEqual(groups.map((g) => g.trim()), ["Pipeline", "Code"]);
  const rows = await page.$$eval("#code-view .cv-met-table tbody tr:not(.cv-met-group)", (trs) => trs.map((tr) => [...tr.children].map((c) => (c.textContent ?? "").replace(/\s+/g, " ").trim())));
  assert.equal(rows.length, 23, JSON.stringify(rows));
  const row = (name: string) => rows.find((r) => r[0] === name)!;
  assert.match(row("Maintainability index")[1]!, /^\d+(\.\d)?$/, "a 0–100 index from the scan");
  assert.match(row("Duplicated code")[1]!, /^\d+(\.\d)?% · \d+ lines$/, "a share and its lines");
  assert.match(row("Code size")[1]!, /lines · \d+ files · \d+ functions/);
  assert.match(row("Code size")[2]!, /Not rated/);
  assert.match(row("Import cycles")[1]!, /^1$/);
  assert.match(row("Deploy frequency")[3]!, /How often/, "what it is");
  // FLOW-10: commits to main from git; GitHub isn't read here, so the build rows say why they're empty
  // (req-flow-ci.spec.ts reads runs through a stand-in gh and checks their values).
  assert.match(row("Commits to main")[1]!, /^\d+(\.\d)?\/wk$/, "from the project's git history");
  assert.match(row("Build duration")[1]!, /No CI runs on main read: turn on GitHub reading/);
  assert.match(row("Build success")[1]!, /No CI runs on main read/);
  // ARCH-18 to ARCH-21: design and testing from the scan and the coverage report.
  assert.match(row("Cohesion")[1]!, /^33% · 1 class$/, JSON.stringify(row("Cohesion")));
  assert.match(row("Testedness")[1]!, /^\d+(\.\d)? per 100 lines$/);
  assert.match(row("Change risk (CRAP)")[1]!, /^50% · 1 of 2 files$/, JSON.stringify(row("Change risk (CRAP)")));
  assert.match(row("Coupling")[1]!, /^\d+ files?/);
  assert.match(row("Instability")[2]!, /Good|Needs a look|Bad/, "rated");
  assert.match(await page.locator("#code-view .cv-files", { hasText: "Riskiest files" }).innerText(), /src\/api\/sum\.ts line \d+ total/);
  assert.match(await page.locator("#code-view .cv-files", { hasText: "Least cohesive" }).innerText(), /src\/core\/cart\.ts line 1 Cart/);
  for (const r of rows) assert.ok(r[4]!.length > 10, `how ${r[0]} is measured`);
  // ARCH-15: the copies, each place a link that opens its file.
  const copies = await page.locator("#code-view .cv-dups li").allInnerTexts();
  assert.ok(copies.some((c) => /src\/api\/sum\.ts lines \d+–\d+/.test(c) && /src\/tools\/add\.ts lines \d+–\d+/.test(c)), copies.join(" | "));
  // DORA rows link to Flow; a glossary link per row.
  assert.equal(await page.locator('#code-view .cv-metrics a:text("See it over time in Flow")').count(), 4);
  assert.equal(await page.locator('#code-view .cv-metrics a[href^="#glossary?metric="]').count(), 23);
  await page.locator("#code-view .cv-dups li a", { hasText: "src/api/sum.ts" }).first().click();
  await page.waitForFunction(() => document.querySelector<HTMLElement>("#code-view")?.dataset.cvLevel === "file", undefined, { timeout: 60_000 });
  assert.match(await page.locator("#cv-h").innerText(), /sum\.ts/);
  assert.ok(requests.some((u) => u.includes("/api/wit_dora")), "the view asked for the DORA numbers");
  assert.deepEqual(errors, []);
  assert.deepEqual(offsite(S, requests), []);
  await page.close();
});
