/**
 * The Prompt Coach's scoring engine: pure functions, no store. A prompt gets an intent (what it was
 * for), six skills scored 0–100 by rule-based detectors that fire only where they apply to that
 * intent, one strength, one gap, and a minimal rewrite that adds only the missing part. Exploring
 * is allowed to be loose: a question is never marked down for having no test to run.
 */
import { categorise } from "./category.ts";
import { clarityChecks } from "./clarity.ts";

export const INTENTS = ["explore", "question", "fix", "feature", "refactor", "review", "ops", "opinion", "reply"] as const;
export type Intent = (typeof INTENTS)[number];
export const SKILLS = ["context", "success", "specificity", "scope", "examples", "fit"] as const;
export type Skill = (typeof SKILLS)[number];

export const SKILL_LABEL: Record<Skill, string> = {
  context: "Context",
  success: "Success check",
  specificity: "Specificity",
  scope: "Scope & constraints",
  examples: "Examples & preferences",
  fit: "Fit",
};

/** Which skills count for each intent. A reply ("yes", "go ahead") is not scored at all. */
export const APPLIES: Record<Intent, Skill[]> = {
  explore: ["context", "specificity", "fit"],
  question: ["specificity", "fit"],
  fix: ["context", "success", "specificity", "scope", "fit"],
  feature: ["context", "success", "specificity", "scope", "examples", "fit"],
  refactor: ["context", "success", "specificity", "scope", "examples", "fit"],
  review: ["context", "specificity", "scope", "fit"],
  ops: ["success", "specificity", "fit"],
  // Asking for a judgement (which is better, what do you think) needs no file, test or scope.
  opinion: ["specificity", "fit"],
  reply: [],
};

/** How much each skill counts in a prompt's score, before feedback tunes it. */
export const WEIGHTS: Record<Skill, number> = { context: 1.2, success: 1.3, specificity: 1, scope: 0.8, examples: 0.6, fit: 0.8 };

/** Words a prompt of each intent usually needs: fewer makes Claude guess, many more buries the ask. */
const LENGTH: Record<Intent, [number, number]> = {
  explore: [3, 200], question: [3, 150], fix: [8, 400], feature: [10, 600], refactor: [8, 400], review: [4, 300], ops: [3, 200], opinion: [3, 150], reply: [1, 1],
};

const words = (t: string) => t.split(/\s+/).filter(Boolean);

/** What the prompt was for, from the task categoriser. */
export function intentOf(text: string): Intent {
  const c = categorise(text, { edits: [], reads: 0, bash: [] });
  const n = words(text).length;
  if (c === "approve" || c === "interrupt") return "reply";
  if (OPINION.test(text)) return "opinion";
  // Asking about a failure is still asking.
  if (QUESTION.test(text) && /\?\s*$/.test(text)) return "question";
  if (c === "chore") return n < 6 ? "reply" : "explore";
  if (c === "status") return "question";
  if (c === "explore") return /\?\s*$/.test(text) || QUESTION.test(text) ? "question" : "explore";
  if (c === "bugfix") return "fix";
  if (c === "refactor" || c === "review" || c === "ops") return c;
  return "feature";
}

const DETECTORS: Record<Exclude<Skill, "fit" | "specificity">, [string, RegExp][]> = {
  context: [
    ["file", /(^|\s)@[\w./-]+/],
    ["path", /\b[\w.-]+\/[\w./-]+\.\w{1,6}\b|\b[\w-]+\.(ts|tsx|js|jsx|mjs|py|go|rs|rb|java|kt|swift|c|cc|cpp|h|cs|php|sql|sh|ya?ml|json|toml|md|css|html)\b/],
    ["symbol", /`[^`\n]{2,60}`|\b[a-z]+[A-Z]\w*\(?|\b\w{3,}\(\)/],
    ["error", /\b(\w*Error|Exception|Traceback|panic|exit code \d+|stack trace|segfault)\b|\n\s+at \S+[:(]\d+|:\d+:\d+/],
  ],
  success: [
    ["command", /\b(npm (run )?test|npm run \w+|pnpm \w+|yarn \w+|pytest|go test|cargo (test|build)|make \w+|jest|vitest|mvn \w+|gradle \w+|tsc)\b|\brun (the )?\w*\s?(tests?|suite|build|linter?)\b/i],
    ["expected", /\b(should (now )?(return|show|print|pass|be)|expect(ed)? (output|result|to)|so that|until (it|the|all)|must (pass|return)|returns? \S+ (for|when|instead)|exit 0|green)\b/i],
    ["repro", /\b(to reproduce|steps to|repro\b|reproduc\w+|when i (run|click|open|call))\b/i],
    ["verify", /\b(verify|confirm|make sure|check that|prove|add (a )?(failing )?test|write (a )?test)\b/i],
  ],
  scope: [
    ["only", /\b(only|just) (change|touch|edit|modify|update|in|the)\b/i],
    ["dont", /\b(don'?t|do not|never|without) (touch|chang|modif|edit|break|add|remov|refactor|rename)\w*/i],
    ["bounds", /\b(out of scope|leave \S+( \S+)? (alone|as is)|keep (the )?\S+( \S+)? (same|unchanged|as is)|limit(ed)? to|no new (deps|dependencies|files)|smallest (possible )?change|minimal (diff|change))\b/i],
  ],
  examples: [
    ["like", /\b(like|similar to|same (as|way as)|mirror|match(ing)?) (the )?(@|`|\w+\.\w+|existing|one in|pattern|style)/i],
    ["eg", /\be\.g\.|\b(for example|for instance|such as)\b/i],
    ["prefer", /\bprefer\w* \S+( \S+){0,4} (over|to|instead of)\b|\buse \S+ (not|instead of|rather than)\b/i],
    ["code", /```/],
  ],
};

const VAGUE = /\b(fix (it|this|that)|make it (better|work|nicer|good)|improve (it|this|that)|clean (it|this) up|do the thing|it (doesn'?t|does not|isn'?t) work(ing)?|something('?s)? (wrong|off|broken)|handle it|sort it out)\b/gi;
const VERB = /^\s*(please\s+|can you\s+|could you\s+|now\s+|then\s+)?(add|implement|build|create|write|fix|rename|move|extract|replace|remove|delete|refactor|update|change|convert|split|merge|migrate|test|review|explain|find|investigate|document|deploy|release|bump|show|list|make|set|wire|port|optimi[sz]e|speed up|reduce|increase|upgrade|downgrade|revert|debug|trace|profile|audit|summari[sz]e|compare|draft|generate|configure|install|enable|disable|run|check|validate)\b/i;
const QUESTION = /^\s*(what|why|how|where|which|who|when|can|could|does|do|is|are|should|will|would|has|have)\b/i;
/** Asking for a judgement rather than work: "is X better than Y", "your honest opinion", "what do you think". */
const OPINION = /\b(better|worse) than\b|\b(honest|your) (opinion|take|view|thoughts)\b|\bwhat do you (think|recommend)\b|\bwhich (is|would be) (better|best|faster)\b|\bpros and cons\b|\b(\w+) (vs\.?|versus) (\w+)\?/i;

export interface SkillScore {
  score: number;
  hits: string[];
}
export type Skills = Partial<Record<Skill, SkillScore>>;

const level = (hits: number, none: number, one = 75) => (hits === 0 ? none : hits === 1 ? one : 100);
const NONE: Record<"context" | "success" | "scope" | "examples", [number, number]> = { context: [20, 70], success: [15, 75], scope: [35, 85], examples: [40, 85] };

/** Fixes and features: the work a success check (or a standing one) is expected for. */
export const isCheckedIntent = (intent: Intent) => intent === "fix" || intent === "feature";

/**
 * A project's standing check (its check command in CLAUDE.md) is the success check for fixes and
 * features: met, whatever the prompt says, so it is never their gap. Other intents keep their own.
 * Applied by the callers that know the project (scorePrompt, the Coach), not by `detect`.
 */
export function withStanding(skills: Skills, intent: Intent, standing: boolean): Skills {
  return standing && isCheckedIntent(intent) ? { ...skills, success: { score: 100, hits: ["standing"] } } : skills;
}

/**
 * Each applicable skill's score and the detectors that fired, from the prompt's text alone.
 * `repeated` boilerplate earns no keyword credit.
 */
export function detect(text: string, intent: Intent, repeated = false): Skills {
  const out: Skills = {};
  const n = words(text).length;
  for (const skill of APPLIES[intent]) {
    if (skill === "fit") {
      const [lo, hi] = LENGTH[intent];
      const score = n < lo ? 100 - ((lo - n) / lo) * 70 : n > hi ? Math.max(40, 100 - ((n - hi) / hi) * 60) : 100;
      out.fit = { score: Math.round(score), hits: n < lo ? ["short"] : n > hi ? ["long"] : ["length"] };
    } else if (skill === "specificity") {
      const vague = (text.match(VAGUE) ?? []).length;
      const verb = (intent === "question" ? QUESTION : VERB).test(text);
      const object = /[`"'@]|\b[\w-]+\.\w{2,5}\b|\d|\b[a-z]+[A-Z]\w*/.test(text) || n >= 8;
      const hits = [...(verb ? ["verb"] : []), ...(object ? ["object"] : []), ...(vague ? ["vague"] : [])];
      out.specificity = { score: Math.max(0, Math.min(100, 40 + (verb ? 25 : 0) + (object ? 35 : 0) - vague * 40)), hits };
    } else {
      const fired = DETECTORS[skill].filter(([, re]) => re.test(text)).map(([name]) => name);
      const hits = repeated && skill !== "context" ? [] : fired;
      const [none, one] = NONE[skill];
      out[skill] = { score: level(hits.length, none, one), hits: repeated && fired.length && skill !== "context" ? ["repeated"] : hits };
    }
  }
  // The clarity checks (clarity.ts): a pass adds the detector a skill lacked, a fail marks it down.
  for (const c of clarityChecks(text)) {
    const k = out[c.skill];
    if (!k) continue;
    if (c.passed) {
      if (!k.hits.length && (c.id === "names-target" || (c.id === "says-done" && !repeated))) out[c.skill] = { score: c.skill === "context" ? 70 : 75, hits: [c.id === "names-target" ? "target" : "done"] };
    } else if (c.id === "trims-logs") out.fit = { score: Math.min(k.score, 40), hits: ["long", "logs"] };
    else if (c.id === "not-vague") out.specificity = { score: Math.min(k.score, 40), hits: [...k.hits.filter((h) => h !== "vague"), "vague"] };
    else if (c.id === "one-ask") out.scope = { score: Math.min(k.score, 35), hits: [...k.hits, "many-asks"] };
    else if (c.id === "pastes-error") out.context = { score: Math.min(k.score, 70), hits: [...k.hits, "no-error"] };
  }
  return out;
}

/** The weighted mean of the skills that apply, with weights tuned by feedback (each 0.5–1.5×). */
export function scoreOf(skills: Skills, tune: Partial<Record<Skill, number>> = {}): number | null {
  let sum = 0;
  let w = 0;
  for (const s of SKILLS) {
    const k = skills[s];
    if (!k) continue;
    const weight = WEIGHTS[s] * (tune[s] ?? 1);
    sum += k.score * weight;
    w += weight;
  }
  return w ? Math.round(sum / w) : null;
}

export const BANDS: [number, string][] = [[85, "Sharp"], [70, "Solid"], [60, "Developing"], [0, "Needs work"]];
export const bandOf = (score: number | null) => (score == null ? null : BANDS.find(([min]) => score >= min)![1]);

const STRENGTH: Record<string, string> = {
  "context.file": "You pointed Claude at the file, so it didn't have to search for it.",
  "context.path": "You named the file, so Claude could go straight to it.",
  "context.symbol": "You named the function or symbol to work on.",
  "context.error": "You pasted the error, so Claude could see exactly what failed.",
  "context.target": "You named the code to work on, so Claude didn't have to search for it.",
  "success.done": "You said what done looks like, so Claude knew when to stop.",
  "success.command": "You named the test or command to run, so Claude could verify its work.",
  "success.expected": "You said what the result should be, so Claude knew when it was done.",
  "success.repro": "You gave steps to reproduce, so Claude could confirm the fix.",
  "success.verify": "You asked Claude to prove it worked, not just to say so.",
  "specificity.verb": "You said exactly what to do and to what.",
  "scope.only": "You fenced the change to one place, which keeps the diff small.",
  "scope.dont": "You said what not to touch, so nothing else moved.",
  "scope.bounds": "You set clear limits on the change.",
  "examples.like": "You pointed at an example to follow, so Claude could match it.",
  "examples.eg": "You gave an example of what you mean.",
  "examples.prefer": "You stated a preference, so Claude didn't have to guess between options.",
  "examples.code": "You showed the shape you want in code.",
  "fit.length": "The length fits the task: enough detail, nothing extra.",
};

const GAP: Record<string, string> = {
  context: "Point Claude at the code: an @file, a path, a function name or the exact error.",
  success: "Say how to check it worked: a test to run, a command, or the expected output.",
  specificity: "Name the change and where it goes; “fix it” or “make it better” leaves Claude guessing.",
  scope: "Say what's in and out of bounds: “only touch X”, “don't change Y”.",
  examples: "Show the shape you want: “like @existing-file”, a short snippet, or “prefer A over B”.",
  "fit.short": "Add a sentence of detail; a very short prompt makes Claude guess.",
  "fit.long": "Trim to the goal, the limits and the check; a long prompt buries the ask.",
  "fit.corrected": "Your next message corrected this one; a sentence more up front saves the round trip.",
  repeated: "This reads like a repeated template; boilerplate earns no credit, so say what's specific to this task.",
};

const ADD: Record<string, string> = {
  context: " (in @path/to/file; paste the exact error if there is one)",
  success: " Then run `<test command>` and confirm <expected result>.",
  specificity: " Specifically: change <what> in <where> so that <outcome>.",
  scope: " Only touch <files or area>; leave <what to keep> as is.",
  examples: " Follow the pattern in @<similar file>.",
  "fit.short": " Specifically: change <what> in <where> so that <outcome>.",
  "fit.corrected": " Specifically: change <what> in <where> so that <outcome>.",
};

export interface Coaching {
  strength: string | null;
  gap: Skill | null;
  gapText: string | null;
  /** The prompt with only the missing part added (`added` is what to highlight), or a note when it should shrink. */
  rewrite: { before: string; added: string; note: string | null } | null;
}

/** The skill to work on: the weakest applicable one under 70, its detail ("fit.short") for wording. */
function weakest(skills: Skills): [Skill, string] | null {
  // "Fix it" is the gap to name first: nothing else lands until the ask is clear.
  if (skills.specificity?.hits.includes("vague")) return ["specificity", "specificity"];
  let worst: [Skill, string, number] | null = null;
  for (const s of SKILLS) {
    const k = skills[s];
    if (!k || k.score >= 70) continue;
    // Ties go to the one that counts more.
    if (!worst || k.score * 10 - WEIGHTS[s] < worst[2] * 10 - WEIGHTS[worst[0]]) {
      const detail = k.hits.includes("repeated") ? "repeated" : s === "fit" ? `fit.${k.hits[0]}` : s;
      worst = [s, detail, k.score];
    }
  }
  return worst ? [worst[0], worst[1]] : null;
}

/** One strength (the best skill and the detector behind it), one gap and a minimal rewrite. */
export function coach(text: string, skills: Skills): Coaching {
  let strength: string | null = null;
  let best = -Infinity;
  for (const s of SKILLS) {
    const k = skills[s];
    if (!k || k.score < 70) continue;
    // A named file or a test to run is more useful praise than "specific" or "the right length".
    const rank = k.score - (s === "specificity" || s === "fit" ? 35 : 0);
    const said = k.hits.map((h) => STRENGTH[`${s}.${h}`]).find(Boolean);
    if (said && rank > best) ((strength = said), (best = rank));
  }
  const w = weakest(skills);
  if (!w) return { strength, gap: null, gapText: null, rewrite: null };
  const [gap, detail] = w;
  const before = text.trim();
  const rewrite =
    detail === "fit.long"
      ? { before, added: "", note: "Keep the goal, the limits and the check; move the background into a file and point to it with @." }
      : detail === "repeated"
        ? { before, added: ADD[gap] ?? "", note: "Replace the template with what's specific to this task." }
        : { before, added: ADD[detail]!, note: null };
  return { strength, gap, gapText: GAP[detail]!, rewrite };
}

/** Lower-case word set, for near-duplicate checks. */
export const shingles = (text: string) => new Set(words(text.toLowerCase().replace(/[^\w\s@./-]/g, " ")));

/** Whether two prompts are near-duplicates (Jaccard ≥ 0.85 of their words, at least 8 words each). */
export function nearDuplicate(a: Set<string>, b: Set<string>): boolean {
  if (a.size < 8 || b.size < 8) return false;
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return both / (a.size + b.size - both) >= 0.85;
}

export interface Scored {
  /** The clarity checks that applied, each passed or failed (COACH-12). */
  checks: ReturnType<typeof clarityChecks>;
  intent: Intent;
  score: number | null;
  skills: Skills;
  coaching: Coaching;
  /** 85 and up: worth checking with the on-demand judge. */
  verify: boolean;
}

/** Everything the Coach says about one prompt. */
export function scorePrompt(text: string, opts: { repeated?: boolean; tune?: Partial<Record<Skill, number>>; standing?: boolean } = {}): Scored {
  const intent = intentOf(text);
  const skills = withStanding(detect(text, intent, !!opts.repeated), intent, !!opts.standing);
  const score = scoreOf(skills, opts.tune);
  return { intent, score, skills, coaching: coach(text, skills), verify: score != null && score >= 85, checks: clarityChecks(text) };
}

/** A headline score: the mean shrunk toward a prior while there are only a few prompts. */
export const shrink = (scores: number[], prior = 65, k = 5) =>
  scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) + prior * k) / (scores.length + k)) : null;

export const LEVELS = ["Learning", "Practising", "Proficient", "Mastered"] as const;
/** A skill's mastery over its last 20 applicable prompts (at least 5 to move past Learning). */
export function masteryOf(scores: number[]): (typeof LEVELS)[number] {
  const last = scores.slice(-20);
  if (last.length < 5) return "Learning";
  const m = last.reduce((a, b) => a + b, 0) / last.length;
  return m >= 85 ? "Mastered" : m >= 70 ? "Proficient" : m >= 55 ? "Practising" : "Learning";
}

/** What a rewrite's placeholders can be filled with, from the project itself. */
export interface RewriteContext {
  /** The command that checks the work (`npm run verify`, `make test`), from package.json or the Makefile. */
  testCommand?: string | null;
  /** Files edited recently, newest first, relative to the project. */
  recentFiles?: string[];
  /** A test failing in the latest report. */
  failingTest?: string | null;
}

/**
 * A rewrite's added text with its placeholders filled from the project: the test command, the
 * failing test, a recently edited file for `@<similar file>` and `<where>`. Placeholders it can't fill stay.
 */
export function fillRewrite(added: string, ctx: RewriteContext = {}): string {
  const file = ctx.recentFiles?.[0];
  let out = added;
  if (ctx.testCommand) out = out.replace("<test command>", ctx.testCommand);
  if (ctx.failingTest) out = out.replace("<expected result>", `"${ctx.failingTest}" passes`);
  else if (ctx.testCommand) out = out.replace("<expected result>", "it passes");
  if (file) out = out.replace("@<similar file>", `@${file}`).replace("<where>", `@${file}`).replace("<files or area>", `@${file}`);
  return out;
}

/** The project's check command: package.json's verify, check or test script, else `make test`. */
export function testCommandOf(pkg: { scripts?: Record<string, unknown> } | null, makefile: string | null): string | null {
  const scripts = pkg?.scripts ?? {};
  for (const s of ["verify", "check", "test"]) if (typeof scripts[s] === "string") return s === "test" ? "npm test" : `npm run ${s}`;
  if (makefile && /^test\s*:/m.test(makefile)) return "make test";
  return null;
}
