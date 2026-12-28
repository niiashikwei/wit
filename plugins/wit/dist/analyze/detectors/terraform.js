/**
 * The Terraform reader (CODE-34, plan §5 Detectors): a project's `.tf` files read as their resources, each
 * module's by type and name, keyed `resource <type>.<name>`.
 *
 * - Only a `.tf` file is read: never `.tf.json`, `.tfvars`, `.tfvars.json` or `.tftest.hcl`, nor a file
 *   Terraform ignores (a name starting with `.` or `#`). A file's module is its own directory (`.` at the
 *   root), so a nested module is a module of its own.
 * - Through the HCL lexer (`terraform-lexer.ts`, which skips comments, strings and heredocs), a resource is
 *   a `resource` block at the top level: the word `resource` first on its line, two labels (quoted literals
 *   or bare identifiers, each a valid Terraform identifier) and its `{` on that line. So `data`, `module`,
 *   `variable`, `output`, `locals`, `provider`, `terraform`, `moved`, `import`, `removed` and `check`
 *   blocks, blocks nested in another, and attributes named `resource` are none.
 * - A module's resource named twice is read once, from the first file in path order.
 * - It keeps only types, names, paths and lines: never a value.
 *
 * Each resource gives the sim's entity (`test/sim/infra.ts`): kind `tf-resource`, eid
 * `tf:<module dir>#<type>.<name>` (§5 hashes the module directory's lineage, the type and the name; its
 * match key is the type and name). Pure, linear in the input and never throwing.
 */
                                                
import {                lexHcl } from "./terraform-lexer.js";

                                                    
                                                                                       
                                                                                    
                                                                
                                                    
                                                                                 

const IDENT = /^[\p{ID_Start}_][\p{ID_Continue}-]*$/u;
const base = (path        ) => path.slice(path.lastIndexOf("/") + 1);
const dirOf = (path        ) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ".");
const byKey =    (key                  ) => (a   , b   ) => (key(a) < key(b) ? -1 : Number(key(a) > key(b)));

/** Whether Terraform reads `path` as HCL configuration: a `.tf` file whose name starts with neither `.` nor `#`. */
export function isTerraformPath(path        )          {
  const name = base(path);
  return name.endsWith(".tf") && !name.startsWith(".") && !name.startsWith("#");
}

/** A block label's text: a bare identifier, or a quoted literal that is a valid identifier; else null. */
function label(t                      )                {
  if (t?.kind === "ident") return t.text;
  return t?.kind === "string" && t.literal !== null && IDENT.test(t.literal) ? t.literal : null;
}

/** One `.tf` file's top-level resource blocks, in order. */
export function readTerraformFile(text        , opts                  = {})             {
  const work = opts.work ?? { n: 0 };
  const resources                          = [];
  if (typeof text !== "string") return { resources };
  const tokens = lexHcl(text, work);
  let depth = 0;
  let lineStart = true;
  tokens.forEach((t, i) => {
    work.n++;
    if (t.kind === "newline") return void (lineStart = true);
    if (lineStart && depth === 0 && t.kind === "ident" && t.text === "resource") {
      const type = label(tokens[i + 1]);
      const name = label(tokens[i + 2]);
      const brace = tokens[i + 3];
      if (type !== null && name !== null && brace?.kind === "open" && brace.char === "{") resources.push({ type, name, line: t.line });
    }
    lineStart = false;
    if (t.kind === "open") depth++;
    else if (t.kind === "close" && depth > 0) depth--;
  });
  return { resources };
}

/** A project's `.tf` files read as their modules' resources, modules by directory and files in path order. */
export function readTerraform(files          , opts                  = {})                {
  const work = opts.work ?? { n: 0 };
  if (!Array.isArray(files)) return { modules: [] };
  const read = files.filter((f)              => typeof f?.path === "string" && typeof f.text === "string" && isTerraformPath(f.path)).sort(byKey((f) => f.path));
  const modules = new Map                                                 ();
  for (const f of read) {
    const dir = dirOf(f.path);
    for (const r of readTerraformFile(f.text, { work }).resources) {
      const m = modules.get(dir) ?? modules.set(dir, { module: { dir, resources: [] }, seen: new Set() }).get(dir) ;
      if (m.seen.has(`${r.type}.${r.name}`)) continue;
      m.seen.add(`${r.type}.${r.name}`);
      m.module.resources.push({ ...r, path: f.path });
    }
  }
  return { modules: [...modules.values()].map((m) => m.module).sort(byKey((m) => m.dir)) };
}

/** A module's match keys: `resource <type>.<name>` for each resource. */
export function terraformKeys(m          )           {
  return m.resources.map((r) => `resource ${r.type}.${r.name}`);
}

/** The resources as the sim's `tf-resource` entities. */
export function terraformEntities(read               )                     {
  return read.modules.flatMap((m) => m.resources.map((r) => ({ id: `tf:${m.dir}#${r.type}.${r.name}`, kind: "tf-resource"         , name: `${r.type}.${r.name}` })));
}
