/**
 * ai-ted's six local clarity checks, merged into the Coach (COACH-12). Each check applies to some
 * prompts and passes or fails; each belongs to one of the Coach's skills, where it adds the
 * detector Wit lacked or marks the skill down:
 *   names-target → context, pastes-error → context, says-done → success check,
 *   one-ask → scope, not-vague → specificity, trims-logs → fit.
 * No model reads the prompt.
 */
import type { Skill } from "./prompts.ts";

export interface Check {
  id: string;
  label: string;
  skill: Skill;
  applies(text: string): boolean;
  passes(text: string): boolean;
}

const TARGET = [
  /`[^`\n]+`/,
  /(?:^|[\s(])[\w.~-]*[\w~-]\/[\w./-]+/,
  /\b[\w-]+\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kt|swift|cs|cpp|c|h|php|md|json|ya?ml|toml|sql|sh|html|css|scss|vue|svelte)\b/i,
  /\b[a-z]+(?:[A-Z][a-z0-9]*)+\b/,
  /\b[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]*)+\b/,
  /\b[a-z0-9]+(?:_[a-z0-9]+)+\b/,
  /\b\w+\(\)/,
];
export const namesTarget = (t: string) => TARGET.some((re) => re.test(t));

const CODE_WORK = /\b(?:fix(?:es|ed)?|bugs?|debug|broken|errors?|fail(?:s|ed|ing)?|crash(?:es|ed)?|refactor|rename|extract|optimi[sz]e|slow|leaks?)\b/i;
const BUILD = /\b(?:add|build|create|implement|make|refactor|redesign|rewrite|change|improve|support|migrate)\b/i;
const VAGUE = /^(?:please\s+)?(?:fix|make|do|change|improve|clean ?up|update|handle|check|sort out|deal with)\s+(?:it|this|that|them|things?|stuff|everything|the (?:bug|issue|problem|error|tests?))\b/i;
const DONE = /\b(?:so that|so it|should|must|expect(?:ed|s)?|until|done when|make sure|ensure|verify|instead of|without breaking|tests? pass)\b/i;
const ERROR_WORDS = /\b(?:\w*error|errors|fail(?:s|ed|ing|ures?)?|broken|\w*exceptions?|crash(?:es|ed|ing)?|stack ?trace|doesn'?t work|not working)\b/i;
const EVIDENCE = /```|`[^`\n]+`|\b\w*(?:Error|Exception):|^\s*(?:Traceback|FAIL\b|✖|at \S+ \()|:\d+:\d+|exit code \d|"[^"\n]{12,}"|'[^'\n]{12,}'/m;
const VERBS = "add|fix|make|create|update|remove|change|write|run|check|refactor|rename|move|delete|implement|build|test|document|replace|split|merge|commit|push|deploy|install|upgrade|clean|show|explain|find";
const STARTS_WITH_VERB = new RegExp(`^(?:${VERBS})\\b`, "i");
const JOINED_ASK = new RegExp(`\\b(?:and|then|also)\\s+(?:also\\s+)?(?:${VERBS})\\b`, "gi");
const LIST_ITEM = /^\s*(?:\d+[.)]|[-*•])\s+/gm;
const LOG_LINE = /^\s*(?:\d{4}-\d{2}-\d{2}|\d{2}:\d{2}:\d{2}|\[?(?:INFO|WARN(?:ING)?|ERROR|DEBUG|TRACE)\]?\b|at \S|\S+:\d+:\d+)/;
const isQuestion = (t: string) => t.trim().endsWith("?");

/** How many separate things a prompt asks for in running prose. */
export function asks(t: string): number {
  const sentences = t.split(/(?<=[.?!;])\s+|\n+/).map((s) => s.trim().replace(/^(?:please|pls|and|also|then)\s+/i, ""));
  return sentences.filter((s) => s.endsWith("?") || STARTS_WITH_VERB.test(s)).length + (t.match(JOINED_ASK) ?? []).length;
}

export const CHECKS: Check[] = [
  { id: "names-target", label: "Names the target", skill: "context", applies: (t) => t.length >= 25 && CODE_WORK.test(t), passes: namesTarget },
  { id: "says-done", label: "Says what done looks like", skill: "success", applies: (t) => t.length >= 50 && !isQuestion(t) && BUILD.test(t), passes: (t) => DONE.test(t) },
  { id: "pastes-error", label: "Pastes the error", skill: "context", applies: (t) => t.length >= 15 && ERROR_WORDS.test(t), passes: (t) => EVIDENCE.test(t) },
  { id: "one-ask", label: "One ask, or a numbered list", skill: "scope", applies: (t) => t.length >= 80, passes: (t) => (t.match(LIST_ITEM) ?? []).length >= 2 || asks(t) < 3 },
  { id: "not-vague", label: "Not just “fix it”", skill: "specificity", applies: (t) => t.length < 40 && VAGUE.test(t), passes: (t) => namesTarget(t) || EVIDENCE.test(t) },
  {
    id: "trims-logs", label: "Trims pasted logs", skill: "fit", applies: (t) => t.length > 4000,
    passes: (t) => {
      const lines = t.split("\n").filter((l) => l.trim());
      return lines.filter((l) => LOG_LINE.test(l)).length / lines.length < 0.5;
    },
  },
];

/** The checks that apply to a prompt, each passed or failed. */
export function clarityChecks(text: string): { id: string; label: string; skill: Skill; passed: boolean }[] {
  const t = text.trim();
  return CHECKS.filter((c) => c.applies(t)).map((c) => ({ id: c.id, label: c.label, skill: c.skill, passed: c.passes(t) }));
}
