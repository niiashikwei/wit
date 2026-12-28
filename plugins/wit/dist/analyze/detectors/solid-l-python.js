/**
 * The solid-l reader (ARCH-33) for Python: each class a file declares, with its bases and its members'
 * bodies, by indentation. A class whose bases name `Protocol` or `Interface` is an interface. The tokens are
 * walked once; a def's statements are read as they pass, and a header is read at most `HEADER_MAX` tokens.
 */
import { ID, STR } from "../code/tokenize.js";
import {            CONSTRUCTORS, callsSuper, HEADER_MAX, isMember, isName, isOp,             NAME,              refusalAt, set } from "./solid-l-read.js";

const PROTOCOLS = set("Protocol Interface");

/** An open Python block: a class or a def, with what its body has shown so far. */
                
                        
              
                    
               
                
               
               
                    
                         
                
                
                   
                    
               
  

/** The classes a Python file declares. */
export function readPython(r        )          {
  const { toks, m } = r;
  const out          = [];
  const stack            = [];
  let decorators           = [];
  let lineCol = 0;
  const close = (b         , end        ) => {
    if (b.kind !== "def" || !b.owner || CONSTRUCTORS.has(b.name)) return;
    const body       = b.abstract ? "abstract" : b.refuses ? "refuses" : b.real ? "implements" : "empty";
    b.owner.members.push({ name: b.name, line: b.line, body, callsSuper: callsSuper(r, b.from, end) });
  };
  for (let i = 0; i < toks.length; i++) {
    r.work.n++;
    const u = toks[i] ;
    if (u.bol) {
      while (stack.length && u.col <= stack[stack.length - 1] .col && i >= stack[stack.length - 1] .bodyStart) close(stack.pop() , i);
      lineCol = u.col;
      if (!isOp(u, "@") && u.t !== "def" && u.t !== "async" && u.t !== "class") decorators = [];
    }
    const top = stack[stack.length - 1];
    if (top?.kind === "def" && i >= top.bodyStart) statement(r, top, i);
    if (u.k !== ID) {
      if (isOp(u, "@") && u.bol) {
        let name = "";
        for (let k = i + 1; toks[k]?.k === ID; k += 2) {
          r.work.n++;
          name = toks[k] .t;
          if (!isOp(toks[k + 1], ".")) break;
        }
        decorators.push(name);
      }
      continue;
    }
    const startsLine = u.bol || (toks[i - 1]?.t === "async" && toks[i - 1] .bol);
    if (!startsLine || (u.t !== "class" && u.t !== "def")) continue;
    const nameTok = toks[i + 1];
    const named = u.t === "class" ? isName : isMember;
    if (!named(nameTok)) continue;
    let k = i + 2;
    const bases           = [];
    if (isOp(toks[k], "(")) {
      if (m[k]  < 0) continue;
      if (u.t === "class") pythonBases(r, k, bases);
      k = m[k]  + 1;
    }
    for (let n = 0; k < toks.length && n < HEADER_MAX && !isOp(toks[k], ":"); n++) {
      r.work.n++;
      if (toks[k] .bol) break;
      k = (isOp(toks[k], "[") || isOp(toks[k], "(")) && m[k]  > k ? m[k]  + 1 : k + 1;
    }
    const owner = top?.kind === "class" && lineCol > top.col ? top.type : undefined;
    const block          = {
      kind: u.t === "class" ? "class" : "def", col: lineCol, bodyStart: k + 1, name: nameTok.t, line: nameTok.line, owner,
      abstract: decorators.includes("abstractmethod") || decorators.includes("abstractproperty"),
      bodyCol: null, stmts: 0, real: false, refuses: false, returned: false, from: k + 1,
    };
    decorators = [];
    if (u.t === "class") {
      block.type = { name: nameTok.t, kind: bases.some((b) => PROTOCOLS.has(b)) ? "interface" : "class", bases, line: nameTok.line, members: [] };
      out.push(block.type);
    }
    stack.push(block);
  }
  while (stack.length) close(stack.pop() , toks.length);
  return out;
}

/** A Python class's bases inside the `(` at `k`: each argument's last dotted name, keyword arguments left out. */
function pythonBases(r        , k        , bases          ) {
  const { toks, m } = r;
  let cur = "";
  let keyword = false;
  for (let j = k + 1; j < m[k] ; j++) {
    r.work.n++;
    const u = toks[j] ;
    if (u.k === ID) cur = u.t;
    else if (isOp(u, "=")) keyword = true;
    else if (isOp(u, ",")) {
      if (!keyword && NAME.test(cur)) bases.push(cur);
      cur = "";
      keyword = false;
    } else if ((isOp(u, "[") || isOp(u, "(")) && m[j]  > j) j = m[j] ;
  }
  if (!keyword && NAME.test(cur)) bases.push(cur);
}

/** Reads token `i` of a def's body: a statement at the body's own level says whether the body is empty, refuses or implements. */
function statement(r        , b         , i        ) {
  const { toks } = r;
  const u = toks[i] ;
  let at = false;
  if (i === b.bodyStart && !u.bol) {
    b.bodyCol = -1;
    at = true;
  } else if (u.bol) {
    b.bodyCol ??= u.col;
    at = u.col === b.bodyCol;
  }
  if (!at) return;
  b.stmts++;
  const next = toks[i + 1];
  const alone = !next || next.bol;
  if (u.k === STR && b.stmts === 1 && alone) return;
  if ((u.t === "pass" && u.k === ID) || isOp(u, "...")) return;
  if (u.t === "raise" && u.k === ID && !b.returned && refusalAt(r, i + 1, true)) {
    b.refuses = true;
    return;
  }
  if (u.t === "return" && u.k === ID) b.returned = true;
  b.real = true;
}
