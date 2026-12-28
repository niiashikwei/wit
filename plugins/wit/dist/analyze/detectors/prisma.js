/**
 * The Prisma block reader (CODE-14, plan §5 Detectors): a `schema.prisma` read as tables, columns,
 * foreign keys and indexes.
 *
 * - A `model` is a table, named by its `@@map` (positional or `name:`) or else the model, qualified by
 *   its `@@schema`. Its scalar, enum, composite-type and `Unsupported(…)` fields are columns, named by
 *   their `@map`; a field whose type is a model is a relation, no column, and its
 *   `@relation(fields: […], references: […])` is a foreign key between the two tables' column names.
 * - `@@index` and `@@fulltext` are indexes, `@@unique` and a field's `@unique` unique ones, over column
 *   names; one naming a field that isn't a column of its model is dropped, as is such a foreign key.
 * - Enums, composite `type`s, `view`s, `generator` and `datasource` blocks, comments, `@@id`, and a field
 *   whose type no block declares (it may live in another file) are none of these.
 *
 * Pure, linear in the input (one lexing pass, then passes over the tokens that never step back) and
 * never throwing: a block that never closes reads as nothing (up to the next block's header), a string ends at its line, and an
 * attribute whose brackets never close is skipped at the line that starts the next field or `@@` attribute. It keeps only names, types and lines: never a default, a URL or an env name.
 */
                                                

                                                                                               
                                                                                                                                        
                                                                                                                  
                                                                                              
                                                                                                                       

const SCALARS = new Set(["String", "Boolean", "Int", "BigInt", "Float", "Decimal", "DateTime", "Json", "Bytes", "Unsupported"]);
const BLOCKS = new Set(["model", "enum", "type", "view", "generator", "datasource"]);

// Token kinds: an identifier, a string's contents, an attribute name (`@x`, `@@x`, `@db.X`), a punctuator, a newline, anything else.
const ID = 0;
const STR = 1;
const AT = 2;
const P = 3;
const NL = 4;
const OTHER = 5;
const PUNCT = "{}()[],:=?";

const isSpace = (c        ) => c === 32 || c === 9 || c === 13 || c === 11 || c === 12 || c === 0xa0 || c === 0xfeff || c === 0x2028 || c === 0x2029;
const isIdent = (c        ) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || (c > 127 && !isSpace(c));

                                                         

/** One pass over the text: comments dropped, strings unescaped and ended at their line. */
function lex(text        , work      )       {
  const t       = { k: [], v: [], line: [] };
  const push = (k        , v        , line        ) => (t.k.push(k), t.v.push(v), t.line.push(line));
  const n = text.length;
  let line = 1;
  let i = 0;
  while (i < n) {
    work.n++;
    const c = text.charCodeAt(i);
    if (c === 10) {
      push(NL, "", line++);
      i++;
    } else if (isSpace(c)) i++;
    else if (c === 47 && text.charCodeAt(i + 1) === 47) {
      while (i < n && text.charCodeAt(i) !== 10) (work.n++, i++);
    } else if (c === 34) {
      let s = "";
      i++;
      while (i < n && text.charCodeAt(i) !== 34 && text.charCodeAt(i) !== 10) {
        work.n++;
        if (text.charCodeAt(i) === 92 && i + 1 < n && text.charCodeAt(i + 1) !== 10) i++;
        s += text[i++];
      }
      if (text.charCodeAt(i) === 34) i++;
      push(STR, s, line);
    } else if (c === 64) {
      const start = i++;
      if (text.charCodeAt(i) === 64) i++;
      while (i < n && (isIdent(text.charCodeAt(i)) || text.charCodeAt(i) === 46)) (work.n++, i++);
      push(AT, text.slice(start, i), line);
    } else if (isIdent(c)) {
      const start = i;
      while (i < n && isIdent(text.charCodeAt(i))) (work.n++, i++);
      push(ID, text.slice(start, i), line);
    } else {
      push(PUNCT.includes(text[i] ) ? P : OTHER, text[i] , line);
      i++;
    }
  }
  return t;
}

                                                                                                                                                                  
                                                                 
                                                                                                                          
                              

/** The lexed tokens with the bounds-guarded reads and bracket scans every pass shares; `work` counts their steps. */
class Tokens {
           k          ;
           v          ;
           line          ;
           T        ;
           work      ;
  constructor(t      , work      ) {
    this.k = t.k;
    this.v = t.v;
    this.line = t.line;
    this.T = t.k.length;
    this.work = work;
  }

  is(i        , k        , v         ) {
    return i < this.T && this.k[i] === k && (v === undefined || this.v[i] === v);
  }

  /** Whether `keyword Name {` starts a block at `i`. */
  header(i        ) {
    return this.is(i, ID) && BLOCKS.has(this.v[i] ) && this.is(i + 1, ID) && this.is(i + 2, P, "{");
  }

  /** Whether a line starting at `i` starts a field (`name Type`) or a block attribute (`@@x`). */
  starts(i        ) {
    return (this.is(i, AT) && this.v[i] .startsWith("@@")) || (this.is(i, ID) && this.is(i + 1, ID));
  }

  /** The end of a bracketed run opened at `i` (`(` or `[`), within `end`: one past its closer, or -1 when it never closes. */
  close(i        , end        ) {
    let depth = 0;
    for (let j = i; j < end; j++) {
      this.work.n++;
      if (this.k[j] !== P) continue;
      if (this.v[j] === "(" || this.v[j] === "[") depth++;
      else if (this.v[j] === ")" || this.v[j] === "]") if (--depth === 0) return j + 1;
    }
    return -1;
  }

  /** An attribute's arguments between `(` at `i` and its closer at `end - 1`: positional values and `name:` ones, as token ranges. */
  args(i        , end        ) {
    const pos          = [];
    const named = new Map               ();
    let depth = 0;
    let s = i + 1;
    for (let j = i + 1; j < end; j++) {
      this.work.n++;
      const v = this.k[j] === P ? this.v[j] : "";
      if (v === "(" || v === "[") depth++;
      else if ((v === ")" || v === "]") && depth > 0) depth--;
      else if ((v === "," && depth === 0) || j === end - 1) {
        let e = j;
        while (s < e && this.k[s] === NL) (this.work.n++, s++);
        while (e > s && this.k[e - 1] === NL) (this.work.n++, e--);
        if (this.is(s, ID) && this.is(s + 1, P, ":")) named.set(this.v[s] , [s + 2, e]);
        else if (s < e) pos.push([s, e]);
        s = j + 1;
      }
    }
    return { pos, named };
  }

  /** A range holding one string: its contents, or null. */
  str(r                   ) {
    return r && r[1] - r[0] === 1 && this.k[r[0]] === STR ? this.v[r[0]]  : null;
  }

  /** A `[a, b(sort: Desc)]` list's names, or null when it isn't one. */
  names(r                   ) {
    if (!r || !this.is(r[0], P, "[") || this.close(r[0], r[1]) !== r[1]) return null;
    const got           = [];
    let depth = 0;
    let first = true;
    for (let j = r[0] + 1; j < r[1] - 1; j++) {
      this.work.n++;
      if (this.k[j] === NL) continue;
      const v = this.k[j] === P ? this.v[j] : "";
      if (first && depth === 0) {
        if (this.k[j] !== ID) return null;
        got.push(this.v[j] );
        first = false;
      } else if (v === "(" || v === "[") depth++;
      else if (v === ")" || v === "]") depth--;
      else if (v === "," && depth === 0) first = true;
    }
    return got;
  }
}

/**
 * The blocks: a keyword, a name and `{`, to the first `}`; one that meets another's header first never
 * closed and is dropped there. Models are read; enums and composite types are only declared names.
 */
function parseModels(t        )                                             {
  const models          = [];
  const declared = new Set        ();
  let i = 0;
  while (i < t.T) {
    t.work.n++;
    if (!t.header(i)) {
      i++;
      continue;
    }
    let end = i + 3;
    while (end < t.T && !(t.k[end] === P && t.v[end] === "}") && !t.header(end)) (t.work.n++, end++);
    if (end === t.T) break;
    if (t.k[end] !== P) {
      i = end;
      continue;
    }
    const kind = t.v[i] ;
    const name = t.v[i + 1] ;
    if (kind === "model") models.push(readModel(t, name, t.line[i] , i + 3, end));
    else if (kind === "enum" || kind === "type") declared.add(name);
    i = end + 1;
  }
  return { models, declared };
}

/** A model's lines: a field or block attribute per line, running on while its brackets are open until a line starts another. */
function readModel(t        , name        , line        , from        , to        )        {
  const m        = { name, line, map: null, schema: null, fields: [], indexes: [] };
  let s = from;
  let depth = 0;
  for (let j = from; j <= to; j++) {
    t.work.n++;
    const v = t.k[j] === P ? t.v[j] : "";
    if (v === "(" || v === "[") depth++;
    else if ((v === ")" || v === "]") && depth > 0) depth--;
    if (j < to && (t.k[j] !== NL || (depth > 0 && !t.starts(j + 1)))) continue;
    if (t.is(s, AT)) blockAttr(t, m, s, j);
    else if (t.is(s, ID) && t.is(s + 1, ID)) field(t, m, s, j);
    s = j + 1;
    depth = 0;
  }
  return m;
}

function blockAttr(t        , m       , s        , end        ) {
  const name = t.v[s] ;
  const shut = t.is(s + 1, P, "(") ? t.close(s + 1, end) : -1;
  if (shut < 0) return;
  const a = t.args(s + 1, shut);
  if (name === "@@map") m.map = t.str(a.pos[0] ?? a.named.get("name")) ?? m.map;
  else if (name === "@@schema") m.schema = t.str(a.pos[0]) ?? m.schema;
  else if (name === "@@index" || name === "@@unique" || name === "@@fulltext") {
    const fields = t.names(a.pos[0] ?? a.named.get("fields"));
    if (fields?.length) m.indexes.push({ fields, unique: name === "@@unique", line: t.line[s]  });
  }
}

function field(t        , m       , s        , end        ) {
  const f        = { name: t.v[s] , type: t.v[s + 1] , list: false, optional: false, line: t.line[s] , map: null, rel: null };
  let p = s + 2;
  if (t.is(p, P, "(")) p = t.close(p, end);
  if (p < 0) return;
  if (t.is(p, P, "[") && t.is(p + 1, P, "]")) (f.list = true, (p += 2));
  if (t.is(p, P, "?")) (f.optional = true, p++);
  while (p < end) {
    t.work.n++;
    if (!t.is(p, AT)) {
      p++;
      continue;
    }
    const name = t.v[p] ;
    const shut = t.is(p + 1, P, "(") ? t.close(p + 1, end) : p + 1;
    if (shut < 0) break;
    const a = shut > p + 1 ? t.args(p + 1, shut) : { pos: [], named: new Map               () };
    if (name === "@map") f.map = t.str(a.pos[0] ?? a.named.get("name")) ?? f.map;
    else if (name === "@unique") m.indexes.push({ fields: [f.name], unique: true, line: f.line });
    else if (name === "@relation") {
      const fields = t.names(a.named.get("fields"));
      const refs = t.names(a.named.get("references"));
      if (fields?.length && refs?.length === fields.length) f.rel = { fields, refs };
    }
    p = shut;
  }
  m.fields.push(f);
}

/** A table's name qualified by its schema, as tables are named in keys, foreign keys and indexes. */
const qualified = (schema               , name        ) => (schema ? `${schema}.${name}` : name);
/** A field's column name: its `@map`, or the field's own. */
const columnName = (f       ) => f.map ?? f.name;

/**
 * The models as tables, columns, foreign keys and indexes. Every model's table and column names come
 * first, since a relation may name a model declared later; a second model of the same name is still
 * read, but a relation to the name means the first.
 */
function resolve(models         , declared             , work      )               {
  const out               = { tables: [], columns: [], fks: [], indexes: [] };
  const modelNames = new Set(models.map((m) => m.name));
  const isColumn = (f       ) => !modelNames.has(f.type) && (SCALARS.has(f.type) || declared.has(f.type));
  const read = models.map((m) => ({ m, table: qualified(m.schema, m.map ?? m.name), cols: new Map(m.fields.filter(isColumn).map((f) => [f.name, columnName(f)])) }));
  const byName = new Map                               ();
  for (const r of read) if (!byName.has(r.m.name)) byName.set(r.m.name, r);
  const colsOf = (cols                     , fields          ) => {
    const got = fields.map((f) => cols.get(f));
    return got.every((c) => c !== undefined) ? (got            ) : null;
  };
  for (const { m, table, cols } of read) {
    work.n++;
    out.tables.push({ model: m.name, name: m.map ?? m.name, schema: m.schema, line: m.line });
    for (const f of m.fields) {
      work.n++;
      if (isColumn(f)) out.columns.push({ table, field: f.name, name: columnName(f), type: f.type, optional: f.optional, list: f.list, line: f.line });
      const target = f.rel ? byName.get(f.type) : undefined;
      if (!f.rel || !target) continue;
      const columns = colsOf(cols, f.rel.fields);
      const refColumns = colsOf(target.cols, f.rel.refs);
      if (columns && refColumns) out.fks.push({ table, columns, refTable: target.table, refColumns, line: f.line });
    }
    for (const x of m.indexes) {
      work.n++;
      const columns = colsOf(cols, x.fields);
      if (columns) out.indexes.push({ table, columns, unique: x.unique, line: x.line });
    }
  }
  return out;
}

/** Reads `schema.prisma` text. `work` counts the steps taken (the tests' linear-work guard); leave it out otherwise. */
export function readPrisma(text        , opts                  = {})               {
  const work = opts.work ?? { n: 0 };
  if (typeof text !== "string") return { tables: [], columns: [], fks: [], indexes: [] };
  const { models, declared } = parseModels(new Tokens(lex(text, work), work));
  return resolve(models, declared, work);
}

/**
 * The match keys of what was read, each once, grouped by table in reading order: `table:<t>`,
 * `column:<t>.<c>`, `fk:<t>(<c>,…)-><t2>(<c>,…)`, `index:<t>(<c>,…)` and `unique:<t>(<c>,…)`, where
 * `<t>` is the table's name qualified by its schema. A key never names the file.
 */
export function prismaKeys(s              )           {
  const by = new Map                  ();
  const add = (table        , key        ) => by.get(table) .push(key);
  for (const t of s.tables) {
    const table = qualified(t.schema, t.name);
    if (!by.has(table)) by.set(table, [`table:${table}`]);
  }
  for (const c of s.columns) add(c.table, `column:${c.table}.${c.name}`);
  for (const f of s.fks) add(f.table, `fk:${f.table}(${f.columns.join(",")})->${f.refTable}(${f.refColumns.join(",")})`);
  for (const x of s.indexes) add(x.table, `${x.unique ? "unique" : "index"}:${x.table}(${x.columns.join(",")})`);
  return [...new Set([...by.values()].flat())];
}
