/**
 * The solid-i reader (ARCH-34) for Python: each top-level class, with its bases and its methods' bodies. An
 * ABC, a Protocol, or a class whose every method raises `NotImplementedError` (an informal interface) is an
 * interface; any other class is an implementer, skipped while it still declares abstract methods.
 */
import { ID } from "../code/tokenize.ts";
import { type Body, namesIn, pythonBody, type Reading } from "./solid-i-body.ts";
import { BASES_MAX, isName, isOp, NAME, set, skippedName, type Types } from "./solid-i-read.ts";

/** Bases that mark an interface or say nothing, so they are no interface an implementer names. */
const PY_MARKERS = set("ABC ABCMeta Protocol Generic object");

type PyMethod = { name: string; body: Body; raises: boolean; abstract: boolean };

/** Python's top-level classes: an ABC, a Protocol or a class whose every method raises NotImplementedError is an interface, any other class an implementer. */
export function readPython(r: Reading, out: Types): void {
  const { toks, match } = r;
  for (let k = 0; k < toks.length; k++) {
    r.work.n++;
    const kw = toks[k]!;
    const name = toks[k + 1];
    if (kw.t !== "class" || kw.k !== ID || !kw.bol || kw.col !== 0 || !isName(name)) continue;
    let j = k + 2;
    const bases: string[] = [];
    if (isOp(toks[j], "(") && match[j]! > j) {
      const c = match[j]!;
      for (let i = j + 1; i < c; i++) {
        r.work.n++;
        const t = toks[i]!;
        if (t.t === "[" || t.t === "(") i = Math.max(i, match[i]!);
        else if (t.k === ID && isOp(toks[i + 1], "=")) i += 2 + (toks[i + 2]?.t === "ABCMeta" ? +!bases.push("ABC") : 0);
        else if (t.k === ID && !isOp(toks[i + 1], ".") && bases.length < BASES_MAX) bases.push(t.t);
      }
      j = c + 1;
    }
    if (!isOp(toks[j], ":")) continue;
    let end = j + 1;
    while (end < toks.length && !(toks[end]!.bol && toks[end]!.col === 0)) (end++, r.work.n++);
    const methods = pythonMethods(r, j + 1, end);
    k = end - 1;
    const protocol = bases.includes("Protocol");
    const abc = bases.includes("ABC") || bases.includes("ABCMeta");
    const abstract = methods.filter((m) => m.abstract).map((m) => m.name);
    const callable = methods.filter((m) => m.name !== "__init__");
    const informal = callable.length > 0 && callable.every((m) => m.raises);
    const ext = bases.filter((b) => !PY_MARKERS.has(b));
    if (protocol || abc || informal) {
      const members = protocol || informal ? callable.map((m) => m.name) : abstract.length > 0 ? abstract : callable.filter((m) => m.body === "stub").map((m) => m.name);
      out.interfaces.push({ name: name.t, members: [...new Set(members)], abstract: [...new Set(abstract)], extends: ext });
    } else
      out.classes.push({
        name: name.t,
        line: kw.line,
        bases: ext.map((b) => ({ name: b, iface: true })),
        members: methods.map((m) => ({ name: m.name, body: m.body, explicit: "", open: true, abstract: false })),
        skip: abstract.length > 0 || skippedName(name.t),
      });
  }
}

/** The methods of a Python class body, tokens `a` to `b`: those first on a line at the body's indent. */
function pythonMethods(r: Reading, a: number, b: number): PyMethod[] {
  const { toks, match } = r;
  const out: PyMethod[] = [];
  const indent = toks[a]?.bol ? toks[a]!.col : -1;
  let abstract = false;
  for (let k = a; k < b; k++) {
    r.work.n++;
    const t = toks[k]!;
    if (!t.bol || t.col !== indent) continue;
    if (t.t === "@") {
      for (let j = k + 1; j < b && !toks[j]!.bol; j++) abstract ||= (r.work.n++, toks[j]!.t === "abstractmethod" || toks[j]!.t === "abstractproperty");
      continue;
    }
    const d = t.t === "async" ? k + 1 : k;
    const close = match[d + 2] ?? -1;
    if (toks[d]?.t !== "def" || toks[d + 1]?.k !== ID || !NAME.test(toks[d + 1]!.t) || !isOp(toks[d + 2], "(") || close < 0) {
      abstract = false;
      continue;
    }
    let colon = close + 1;
    while (colon < b && !isOp(toks[colon], ":")) (colon = Math.max(colon, match[colon]!) + 1, r.work.n++);
    let end = colon + 1;
    while (end < b && !(toks[end]!.bol && toks[end]!.col <= indent)) (end++, r.work.n++);
    out.push({ name: toks[d + 1]!.t, ...pythonBody(r, colon + 1, end, namesIn(r, d + 3, close)), abstract });
    abstract = false;
    k = end - 1;
  }
  return out;
}

