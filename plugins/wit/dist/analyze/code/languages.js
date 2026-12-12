// Which files the scanner analyses, and how each language is read: its tokenizer steps (lexSteps.ts), how
// its functions are found (find.ts) and measured (measure.ts), the tokens that add a path (cyclomatic) and
// the ones that break the flow (cognitive). Data and the hooks each language takes: adding a language is an
// entry here, plus a step or finder for anything new about it.
import {
  angleHeader, bodyBrace, exprBodied,              findBrace, findPython,          goHeader, jsArrow, jsFunction, keywordFunction, kotlinLineBreak,
  tsTypeRegion,
} from "./find.js";
import {
  backtickName, blockComment, cppPrefix, cppRaw, csNameStart, csString, goRaw, hashComment, jsNameStart, kotlinQuote, lifetime,
  lineComment, lineJoin, nameStart, number, preprocessor, pyOperator, pyPrefix, pyQuote, quote, regex, rustBytes, rustRaw, template,
  tripleQuote, word,
} from "./lexSteps.js";
import {               measure, measurePython } from "./measure.js";
                                                         

const EXT                         = {
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  ts: "typescript", tsx: "typescript", mts: "typescript", cts: "typescript",
  py: "python", go: "go", java: "java", kt: "kotlin", kts: "kotlin", cs: "csharp", rs: "rust",
  c: "c", h: "c", cc: "cpp", cpp: "cpp", cxx: "cpp", hpp: "cpp", hh: "cpp", hxx: "cpp",
};

/** The language a path is analysed as, by its extension; null when it is not analysed. */
export function languageOf(path        )                {
  const base = path.slice(path.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return null;
  return EXT[base.slice(dot + 1).toLowerCase()] ?? null;
}

                    
                                    
                                    
                
                                                                                               
                                                                                                
                                                                              
                    
                                                                         
                                                                                                                   
                                                                              
                           
                                                                                 
                             
                                                                                       
                           
                                                        
                   
                                                                            
                        
                            
                   
                                                                       
                     
                                                                                       
                        
                                                                                                            
                 
               
                      
                                                           
                       
                                                                         
                    
                                                                                               
                        
                                                                   
                   
                                               
                       
  

const set = (s        ) => new Set(s.split(" "));
const JS_CONTROL = set("if for while switch catch with function return typeof await yield void delete new super import");

const C_COMMENTS = [lineComment, blockComment(false)];
const NESTED_COMMENTS = [lineComment, blockComment(true)];
const C_LEX           = { steps: [preprocessor, ...C_COMMENTS, word(nameStart, [cppPrefix, cppRaw]), number(true), quote(false)] };
const JS_LEX           = { steps: [...C_COMMENTS, word(jsNameStart), number(false), quote(false), template, regex] };
const BRACE = { find: findBrace, measure };
const BODIES = bodyBrace({ initLists: false, stringTrailers: false });
const INIT_BODIES = bodyBrace({ initLists: true, stringTrailers: false });

const js = (ts         )       => ({
  family: "js",
  lex: JS_LEX,
  ...BRACE,
  finders: ts
    ? [tsTypeRegion, jsFunction(true), jsArrow(true), bodyBrace({ initLists: false, stringTrailers: true })]
    : [jsFunction(false), jsArrow(false), BODIES],
  cyc: set("if for while case catch"),
  coalesce: set("??"),
  ternary: true,
  loops: set("for while do"),
  switches: set("switch"),
  control: JS_CONTROL,
  self: ts ? set("this") : new Set(),
});

export const SPECS                       = {
  javascript: js(false),
  typescript: js(true),
  python: {
    family: "python",
    lex: { steps: [lineJoin, hashComment, word(nameStart, [pyPrefix]), number(false), pyQuote, pyOperator] },
    find: findPython,
    finders: [],
    measure: measurePython,
    cyc: set("if elif for while except case"),
    coalesce: new Set(),
    ternary: false,
    loops: set("for while"),
    switches: set("match"),
    control: new Set(),
    self: set("self cls"),
    markers: set("* /"),
  },
  go: {
    family: "brace",
    lex: { steps: [...C_COMMENTS, word(nameStart), number(false), quote(false), goRaw] },
    ...BRACE,
    finders: [keywordFunction({ kw: "func", header: goHeader, lineBreakEnds: () => true, exprBody: false })],
    headerSemicolons: true,
    squareGenerics: true,
    cyc: set("if for case"),
    coalesce: new Set(),
    ternary: false,
    loops: set("for"),
    switches: set("switch select"),
    control: set("if for switch select func return go defer"),
    self: new Set(),
  },
  java: {
    family: "brace",
    lex: { steps: [...C_COMMENTS, word(nameStart), number(false), tripleQuote(true, false), quote(false)] },
    ...BRACE,
    finders: [BODIES],
    cyc: set("if for while case catch"),
    coalesce: new Set(),
    ternary: true,
    loops: set("for while do"),
    switches: set("switch"),
    control: set("if for while switch catch synchronized try return new throw assert"),
    self: new Set(),
  },
  kotlin: {
    family: "brace",
    lex: { steps: [...NESTED_COMMENTS, word(nameStart), number(false), tripleQuote(false, false), kotlinQuote, quote(false), backtickName] },
    ...BRACE,
    finders: [keywordFunction({ kw: "fun", header: angleHeader(false), lineBreakEnds: kotlinLineBreak, exprBody: true })],
    lineEndsHeader: true,
    cyc: set("if for while catch"),
    coalesce: set("?:"),
    ternary: false,
    loops: set("for while do"),
    switches: set("when"),
    armKw: "when",
    arm: "->",
    armDefault: "else",
    control: new Set(),
    self: new Set(),
  },
  csharp: {
    family: "brace",
    lex: { steps: [preprocessor, ...C_COMMENTS, word(csNameStart), number(false), tripleQuote(false, true), quote(false), csString] },
    ...BRACE,
    finders: [exprBodied, INIT_BODIES],
    cyc: set("if for foreach while case catch"),
    coalesce: set("??"),
    ternary: true,
    loops: set("for foreach while do"),
    switches: set("switch"),
    control: set("if for foreach while switch catch using lock fixed return new throw typeof sizeof nameof default checked unchecked when"),
    self: new Set(),
  },
  rust: {
    family: "brace",
    lex: { steps: [...NESTED_COMMENTS, word(nameStart, [rustBytes, rustRaw]), number(false), lifetime, quote(true)] },
    ...BRACE,
    finders: [keywordFunction({ kw: "fn", header: angleHeader(true), lineBreakEnds: () => false, exprBody: false })],
    cyc: set("if for while"),
    coalesce: new Set(),
    ternary: false,
    loops: set("for while loop"),
    switches: set("match"),
    armKw: "match",
    arm: "=>",
    armDefault: "_",
    control: new Set(),
    self: set("self"),
    refAmp: true,
  },
  c: cish(false),
  cpp: cish(true),
};

function cish(cpp         )       {
  return {
    family: "brace",
    lex: C_LEX,
    ...BRACE,
    finders: [cpp ? INIT_BODIES : BODIES],
    cyc: set("if for while case catch"),
    coalesce: new Set(),
    ternary: true,
    loops: set("for while do"),
    switches: set("switch"),
    control: set("if for while switch catch return sizeof alignof typeid throw new delete static_assert defined constexpr"),
    self: new Set(),
    refAmp: cpp,
    voidParams: true,
  };
}
