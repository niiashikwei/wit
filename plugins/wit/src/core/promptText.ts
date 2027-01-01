/**
 * How the live router (router/route-prompt.py: pre_route and rule_route) reads a prompt's edges, words and lines,
 * so Wit's replay reads the same (ROUTE-2): Python's strip(), split() and splitlines(), whose characters are not
 * JavaScript's (Python takes \x1c-\x1f and U+0085 as whitespace and not U+FEFF, and breaks lines on more than \n).
 * Change them together: test/router-surface.test.ts runs both on the same prompts.
 */
const SPACE = /[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/;
const SPACES = new RegExp(`${SPACE.source}+`);
const LINE_BREAK = /[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/;

export function trimPrompt(text: string): string {
  let from = 0;
  let to = text.length;
  while (from < to && SPACE.test(text[from]!)) from++;
  while (to > from && SPACE.test(text[to - 1]!)) to--;
  return text.slice(from, to);
}

export const promptWords = (text: string): number => text.split(SPACES).filter(Boolean).length;

/** A prompt's lines with a letter in them: what the rules count, and what is kept beside a stored prompt, whose text is one line (ROUTE-4). */
export const letteredLines = (text: string): number => text.toLowerCase().split(LINE_BREAK).filter((l) => /[a-z]/.test(l)).length;
