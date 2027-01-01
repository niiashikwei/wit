// The mask for Practices › Machine's snapshots (test/e2e/live-mask.ts): the same text whatever the
// computer running the test has free, and every other word kept.
import assert from "node:assert/strict";
import { test } from "node:test";
import { maskLive } from "./e2e/live-mask.ts";

// @req UX-2
test("a Machine snapshot reads the same whether the computer's free disk is good, needs a look or is bad", () => {
  const page = (free: string, grade: string, tally: string) =>
    [`- paragraph: This machine is at 45% load, ${free} of its disk free; tests take 12.5 s at the median.`, `- paragraph: 4 signals · ${tally}`, `- button "Memory in use 1.2 GB"`, `- button "Free disk ${free} ${grade}"`, `- button "Free disk ${free} ${grade} Why?"`, `- listitem: Free disk ${free} ${grade}`, `- listitem: Test command time – Not judged`].join("\n");
  const bad = maskLive(page("9%", "Bad", "1 bad"));
  assert.equal(maskLive(page("64%", "Good", "1 good")), bad);
  assert.equal(maskLive(page("13%", "Needs a look", "1 needs a look")), bad);
  assert.deepEqual(bad.split("\n"), [
    "- paragraph: This machine is at #% load, #% of its disk free; tests take # s at the median.",
    "- paragraph: # signals · (tally)",
    '- button "Memory in use #"',
    '- button "Free disk #% (graded)"',
    '- button "Free disk #% (graded) Why?"',
    "- listitem: Free disk #% (graded)",
    "- listitem: Test command time – Not judged",
  ]);
  assert.equal(maskLive('- button "Free disk 9%"'), '- button "Free disk #%"', "a tile that lost its grade is not passed over");
});
