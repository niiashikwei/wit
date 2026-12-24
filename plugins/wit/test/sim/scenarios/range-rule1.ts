/**
 * Default-range rule 1: the last release (v1.0.0 at c07, after v0.9.0 at c03) is followed by 12
 * first-parent commits, at least max(10, 5% of the 20-commit horizon), so the range is v1.0.0 → HEAD,
 * even with two releases there. In it: a cycle between api and store introduced (c09), a layer rule
 * broken from ui to store (c16) (the api–store cycle is a module cycle too), a complex query made worse (from c00, worse since c12), routes changed
 * with no test (c14), and the ui cycle from c05 fixed (c11).
 */
import { scenario } from "../scenario-types.ts";
import { DAY, HOUR, NOW } from "../time.ts";
import { branchesFor, branchy, commits, complex, cycle, layerBreak, moduleCycle, noTest, release, spec, testOf, ts, withTest } from "./code.ts";

const T0 = NOW - 2 * DAY;
const SOURCES = {
  "src/api/routes.ts": ts("routes", ["../store/db.ts"]),
  "src/store/db.ts": ts("db"),
  "src/store/query.ts": branchy("query", branchesFor(1)),
  "src/ui/view.ts": ts("view", ["../api/routes.ts"]),
  "src/ui/a.ts": ts("a"),
  "src/ui/b.ts": ts("b"),
};

export const rangeRule1 = scenario({
  name: "range-rule1",
  steps: commits(20, T0, HOUR, {
    0: {
      msg: "feat: routes, store and ui",
      files: { ...SOURCES, ...Object.fromEntries(Object.keys(SOURCES).map((p) => [testOf(p), spec(`../${p}`)])) },
      config: { architecture: { rules: [{ from: "src/ui/**", mustNot: "src/store/**" }] } },
      introduces: [complex("cx-query", "src/store/query.ts", 1)],
    },
    3: { tag: release("v0.9.0") },
    5: { msg: "feat: a and b use each other", files: { ...withTest("src/ui/a.ts", ts("a", ["./b.ts"]), 5), ...withTest("src/ui/b.ts", ts("b", ["./a.ts"]), 5) }, introduces: [cycle("k-ui", "src/ui/a.ts", "src/ui/b.ts")] },
    7: { tag: release("v1.0.0") },
    9: { msg: "feat: the store calls back into routes", files: withTest("src/store/db.ts", ts("db", ["../api/routes.ts"]), 9), introduces: [cycle("k-api", "src/api/routes.ts", "src/store/db.ts"), moduleCycle("m-api", "src/api", "src/store")] },
    11: { msg: "fix: b no longer needs a", files: withTest("src/ui/b.ts", ts("b", [], 11), 11), removes: ["k-ui"] },
    12: { msg: "feat: more query cases", files: withTest("src/store/query.ts", branchy("query", branchesFor(3)), 12), updates: [{ id: "cx-query", severity: 3 }] },
    14: { msg: "fix: routes", files: { "src/api/routes.ts": ts("routes", ["../store/db.ts"], 14) }, events: [noTest("e-c14", "src/api/routes.ts")] },
    16: { msg: "feat: the view reads the store", files: withTest("src/ui/view.ts", ts("view", ["../api/routes.ts", "../store/db.ts"]), 16), introduces: [layerBreak("r-ui-store", "src/ui/view.ts", "src/store/db.ts")] },
  }),
  expect: {
    defaultRange: { rule: 1, from: "c07", to: "c19" },
    ranges: [
      {
        from: "c07",
        to: "c19",
        classes: { "k-api": "introduced", "m-api": "introduced", "r-ui-store": "introduced", "cx-query": "worse", "e-c14": "introduced", "k-ui": "fixed" },
        blame: { "k-api": "c09", "m-api": "c09", "r-ui-store": "c16", "cx-query": "c00", "e-c14": "c14", "k-ui": "c11" },
        worseSince: { "cx-query": "c12" },
        order: [["k-api", "m-api", "r-ui-store"], ["cx-query"], ["e-c14"], ["k-ui"]],
      },
      { from: "c03", to: "c07", classes: { "k-ui": "introduced", "cx-query": "carried" }, blame: { "k-ui": "c05" } },
    ],
  },
});
