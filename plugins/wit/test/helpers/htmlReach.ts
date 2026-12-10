// A small HTML walker for the parity harness: the opening tags in a fragment, each with whether it
// (or an element around it) is hidden by default: the hidden attribute, aria-hidden="true", or an
// inline display:none / visibility:hidden.
const VOID = new Set(["area", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr", "path", "circle", "rect", "line", "polyline", "polygon", "ellipse", "use", "stop"]);

export type Tag = { name: string; attrs: string; hidden: boolean };

const hides = (attrs: string) => /(^|\s)hidden(\s|=|$)/.test(attrs) || /aria-hidden="true"/.test(attrs) || /style="[^"]*(display:\s*none|visibility:\s*hidden)/.test(attrs);

export function tags(html: string): Tag[] {
  const out: Tag[] = [];
  const stack: { name: string; hidden: boolean }[] = [];
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g)) {
    const [, close, raw, attrs] = m as unknown as [string, string, string, string];
    const name = raw.toLowerCase();
    if (close) {
      const i = stack.map((s) => s.name).lastIndexOf(name);
      if (i >= 0) stack.length = i;
      continue;
    }
    const hidden = (stack.at(-1)?.hidden ?? false) || hides(attrs);
    out.push({ name, attrs, hidden });
    if (!VOID.has(name) && !attrs.trimEnd().endsWith("/")) stack.push({ name, hidden });
  }
  return out;
}

/** The value of one attribute in a tag's attribute text. */
export const attr = (t: Tag, a: string) => t.attrs.match(new RegExp(`(?:^|\\s)${a}="([^"]*)"`))?.[1] ?? null;
