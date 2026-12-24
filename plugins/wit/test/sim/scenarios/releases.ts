/**
 * The named-range tasks' seed: releases v2.0.0 (c02), v2.10.0 (c08), v2.10.1 (c11), v2.11.0 (c17) and
 * v2.11.1 (c21), then 3 more commits. Its right answers, written by hand:
 * - "Which commit introduced the cycle in src/billing?" c13 (and in src/api, c05);
 * - "Which module has the most TDD breaks in v2.11?" src/billing, 3 (src/api 1; c09's is v2.10's);
 * - "compare v2.10 to v2.11" is v2.10.1 → v2.11.1;
 * - v2.11's first chapter is the billing cycle at c13, before the v2.11.0 tag.
 */
import { scenario } from "../scenario-types.ts";
import { DAY, HOUR, NOW } from "../time.ts";
import { commits, cycle, noTest, release, spec, testOf, ts, withTest } from "./code.ts";

const T0 = NOW - 3 * DAY;
const SOURCES = { "src/api/handler.ts": ts("handler", ["./auth.ts"]), "src/api/auth.ts": ts("auth"), "src/billing/invoice.ts": ts("invoice", ["./tax.ts"]), "src/billing/tax.ts": ts("tax") };
const untested = (i: number, path: string, deps: string[]) => ({ msg: `fix: ${path}`, files: { [path]: ts(path.split("/").at(-1)!.slice(0, -3), deps, i) }, events: [noTest(`e-c${i}`, path)] });

export const releases = scenario({
  name: "releases",
  steps: commits(25, T0, 2 * HOUR, {
    0: { msg: "feat: api and billing", files: { ...SOURCES, ...Object.fromEntries(Object.keys(SOURCES).map((p) => [testOf(p), spec(`../${p}`)])) } },
    2: { tag: release("v2.0.0") },
    5: { msg: "feat: auth calls the handler", files: withTest("src/api/auth.ts", ts("auth", ["./handler.ts"]), 5), introduces: [cycle("k-api", "src/api/auth.ts", "src/api/handler.ts")] },
    8: { tag: release("v2.10.0") },
    9: untested(9, "src/api/handler.ts", ["./auth.ts"]),
    11: { tag: release("v2.10.1") },
    13: { msg: "feat: tax reads invoices", files: withTest("src/billing/tax.ts", ts("tax", ["./invoice.ts"]), 13), introduces: [cycle("k-billing", "src/billing/invoice.ts", "src/billing/tax.ts")] },
    14: untested(14, "src/billing/invoice.ts", ["./tax.ts"]),
    15: untested(15, "src/billing/tax.ts", ["./invoice.ts"]),
    17: { tag: release("v2.11.0") },
    18: untested(18, "src/billing/invoice.ts", ["./tax.ts"]),
    19: untested(19, "src/api/handler.ts", ["./auth.ts"]),
    21: { tag: release("v2.11.1") },
  }),
  expect: {
    defaultRange: { rule: 2, from: "c11", to: "c21" },
    releases: {
      "v2.11": { from: "c11", to: "c21" },
      "v2.10": { from: "c02", to: "c11" },
      "v2.0": { from: "c00", to: "c02" },
      "v2.10.1": { from: "c02", to: "c11" },
      "v2.11.0": { from: "c11", to: "c17" },
      "compare v2.10 to v2.11": { from: "c11", to: "c21" },
      "v2.9": null,
      "v2.12": null,
    },
    ranges: [
      {
        from: "c11",
        to: "c21",
        classes: { "k-billing": "introduced", "e-c14": "introduced", "e-c15": "introduced", "e-c18": "introduced", "e-c19": "introduced", "k-api": "carried" },
        blame: { "k-billing": "c13", "k-api": "c05" },
        order: [["k-billing"], ["e-c14", "e-c15", "e-c18", "e-c19"], ["k-api"]],
      },
    ],
    asks: { cycleIntroducedIn: { "src/billing": "c13", "src/api": "c05" }, tddBreaksByModule: { range: "v2.11", modules: { "src/billing": 3, "src/api": 1 } }, firstChapter: { range: "v2.11", step: "c13" } },
  },
});
