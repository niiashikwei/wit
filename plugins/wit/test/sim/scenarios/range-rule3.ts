/**
 * Default-range rule 3: one release tag (v1.0.0 at c55, 4 commits before HEAD) is too few for rule 1
 * and fewer than the 2 rule 2 needs, so the range is the last 50 first-parent commits: c09 → c59. In it:
 * the core cycle from c00 fixed (c30), a complex calculation introduced (c40), the page changed with no
 * test (c50), and the page's layer break from c00 carried.
 */
import { scenario } from "../scenario-types.ts";
import { DAY, HOUR, NOW } from "../time.ts";
import { branchesFor, branchy, commits, complex, cycle, layerBreak, noTest, spec, testOf, ts, withTest } from "./code.ts";

const T0 = NOW - 4 * DAY;
const SOURCES = { "src/core/a.ts": ts("a", ["./b.ts"]), "src/core/b.ts": ts("b", ["./a.ts"]), "src/ui/page.ts": ts("page", ["../store/repo.ts"]), "src/store/repo.ts": ts("repo") };

export const rangeRule3 = scenario({
  name: "range-rule3",
  steps: commits(60, T0, HOUR, {
    0: {
      msg: "feat: core, page and store",
      files: { ...SOURCES, ...Object.fromEntries(Object.keys(SOURCES).map((p) => [testOf(p), spec(`../${p}`)])) },
      config: { architecture: { rules: [{ from: "src/ui/**", mustNot: "src/store/**" }] } },
      introduces: [cycle("k-core", "src/core/a.ts", "src/core/b.ts"), layerBreak("r-page", "src/ui/page.ts", "src/store/repo.ts")],
    },
    30: { msg: "fix: b stands alone", files: withTest("src/core/b.ts", ts("b", [], 30), 30), removes: ["k-core"] },
    40: { msg: "feat: calculations", files: withTest("src/core/calc.ts", branchy("calc", branchesFor(1)), 40), introduces: [complex("cx-calc", "src/core/calc.ts", 1)] },
    50: { msg: "fix: page", files: { "src/ui/page.ts": ts("page", ["../store/repo.ts"], 50) }, events: [noTest("e-c50", "src/ui/page.ts")] },
    55: { tag: { name: "v1.0.0", message: "Release v1.0.0" } },
  }),
  expect: {
    defaultRange: { rule: 3, from: "c09", to: "c59" },
    ranges: [
      { from: "c09", to: "c59", classes: { "k-core": "fixed", "cx-calc": "introduced", "e-c50": "introduced", "r-page": "carried" }, blame: { "k-core": "c30", "cx-calc": "c40", "e-c50": "c50", "r-page": "c00" }, order: [["cx-calc", "e-c50"], ["r-page"], ["k-core"]] },
    ],
  },
});
