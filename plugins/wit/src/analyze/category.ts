/**
 * A task's category (feature, bugfix, test, refactor, docs, review, explore, ops, chore, status,
 * approve, interrupt) from its prompt, else from what it touched. A leaf module: tasks, prompts and
 * model fit all read it, so none of them has to import another to get it.
 */
import { isTestFile } from "../core/code.ts";

export const CATEGORIES = ["feature", "bugfix", "test", "refactor", "docs", "review", "explore", "ops", "chore", "status", "approve", "interrupt"] as const;
export type Category = (typeof CATEGORIES)[number];

const RULES: [Category, RegExp][] = [
  ["interrupt", /^\[request interrupted/i],
  // Asking where things stand: in a session that runs work on its own, a frequent and costly turn.
  ["status", /\b(status( report| update)?|progress report|where are we|what'?s left|projected times?)\b/i],
  ["review", /\b(review|audit|critique|look over|sanity.check)\b/i],
  ["bugfix", /\b(fix(es|ed|ing)?|bugs?|broken|errors?|fail(s|ing|ed|ure)?|crash(es|ing)?|regression|doesn'?t work|not working|wrong)\b/i],
  ["test", /\b(tests?|testing|coverage|specs?|e2e|tdd)\b/i],
  ["docs", /\b(docs?|readme|documentation|changelog|docstrings?|comments?)\b/i],
  ["refactor", /\b(refactor\w*|clean ?up|rename|simplif\w*|restructur\w*|reorganiz\w*|tidy|dedupe)\b/i],
  ["ops", /\b(deploy\w*|ci|pipelines?|release|docker\w*|k8s|kubernetes|workflows?|publish|merge|commit|push|rebase|pr|pull request|version bump)\b/i],
  ["feature", /\b(add|implement|build|create|support|feature|introduce|make|new|enable|allow)\b/i],
  ["explore", /\b(explain|what|why|how|where|which|investigate|understand|research|find|look into|show me|tell me)\b|\?\s*$/i],
];

const APPROVE = /^(yes|yep|yeah|ok(ay)?|sure|go( ahead)?|approved?|i approve|lgtm|do it|continue|proceed|done|started it)\b/i;

/** A task's category from its prompt, else from what it touched. */
export function categorise(prompt: string, touched: { edits: string[]; reads: number; bash: string[] }): Category {
  for (const [c, re] of RULES) if (re.test(prompt)) return c;
  const { edits } = touched;
  if (edits.length) {
    if (edits.every(isTestFile)) return "test";
    if (edits.every((f) => /\.(md|mdx|rst|txt|adoc)$/i.test(f))) return "docs";
    if (edits.every((f) => /(^|\/)(\.github|\.gitlab-ci|Dockerfile|docker-compose|\.circleci)/.test(f))) return "ops";
    return "feature";
  }
  if (touched.bash.some((c) => /^(git (commit|push|merge|rebase)|gh pr|npm publish|docker)/.test(c))) return "ops";
  // A go-ahead or an answer: the work it set off is categorised above when it edited anything.
  if (APPROVE.test(prompt)) return "approve";
  if (touched.reads) return "explore";
  return "chore";
}
