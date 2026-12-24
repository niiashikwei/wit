// The paused-clock rule for the browser specs: once a test has called page.clock.pauseAt, page timers
// are frozen while fetches resolve in real time, so settle, ready and stableAria (which wait on page
// timers or on a fixed real-time window) no longer mean the page is done. A test then uses settlePaused.

/** The source with every comment and string (template text too, but not its ${…} code) blanked to spaces, keeping lines and offsets. */
export function codeOnly(src: string): string {
  const out = src.split("");
  const blank = (i: number) => { if (out[i] !== "\n") out[i] = " "; };
  // What the scanner is inside: code (with its brace depth, for a template's ${…}) or a template's text.
  const stack: ({ kind: "code"; depth: number } | { kind: "tpl" })[] = [{ kind: "code", depth: 0 }];
  for (let i = 0; i < src.length; i++) {
    const top = stack.at(-1)!;
    const c = src[i]!;
    if (top.kind === "tpl") {
      if (c === "\\") { blank(i); blank(++i); continue; }
      if (c === "`") { stack.pop(); continue; }
      if (c === "$" && src[i + 1] === "{") { stack.push({ kind: "code", depth: 0 }); i++; continue; }
      blank(i);
      continue;
    }
    if (c === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") blank(i++); continue; }
    if (c === "/" && src[i + 1] === "*") { const end = src.indexOf("*/", i + 2); const stop = end < 0 ? src.length : end + 2; while (i < stop) blank(i++); i--; continue; }
    if (c === '"' || c === "'") {
      blank(i);
      for (i++; i < src.length && src[i] !== c && src[i] !== "\n"; i++) { if (src[i] === "\\") blank(i++); blank(i); }
      blank(i);
      continue;
    }
    if (c === "`") { stack.push({ kind: "tpl" }); continue; }
    if (c === "{") top.depth++;
    if (c === "}") { if (top.depth === 0 && stack.length > 1) { stack.pop(); continue; } top.depth--; }
  }
  return out.join("");
}

/** The index just past the `)` that closes the call opened at `open` (the end when it never closes). */
function callEnd(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === "(") depth++;
    else if (code[i] === ")" && --depth === 0) return i + 1;
  }
  return code.length;
}

const lineAt = (code: string, i: number) => code.slice(0, i).split("\n").length;

/**
 * Every settle(, ready( or stableAria( that a test( body calls after its first pauseAt( (or pauseNow(, the fixtures' helper), as
 * "line N: settle( after pauseAt( on line M". Comments and strings don't count.
 */
export function waitsAfterPause(src: string): string[] {
  const code = codeOnly(src);
  const found: string[] = [];
  for (const t of code.matchAll(/(?<![\w.$])test(?:\.(?:only|skip|fixme|fail))?\(/g)) {
    const open = t.index + t[0].length - 1;
    const body = code.slice(open, callEnd(code, open));
    const pause = body.search(/\b(?:pauseAt|pauseNow)\(/);
    if (pause < 0) continue;
    for (const w of body.slice(pause).matchAll(/(?<![\w.$])(settle|ready|stableAria)\(/g))
      found.push(`line ${lineAt(code, open + pause + w.index)}: ${w[1]}( after pauseAt( on line ${lineAt(code, open + pause)}`);
  }
  return found;
}
