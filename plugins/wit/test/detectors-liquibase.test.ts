// The liquibase detector family (CODE-27, plan §5 Detectors): a pure, linear, never-throwing XML element
// reader, and the changeSet operations of a project's Liquibase changelogs (XML, YAML through the openapi
// leaf's YAML reader, and formatted or plain SQL through the sql leaf's reader), in the order the master
// changelogs' include and includeAll run them, with declared contexts and label filters applied. It is
// measured on its sealed held-out corpus (`test/corpus/liquibase/`) by the one accuracy gate, and stores
// only names and types.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { type LiquibaseFile, type LiquibaseRead, liquibaseKeys, readLiquibase } from "../src/analyze/detectors/liquibase.ts";
import { MAX_XML_DEPTH, readXml, type XmlElement } from "../src/analyze/detectors/liquibase-xml.ts";

const CORPUS = join(import.meta.dirname, "corpus", "liquibase");
const corpus = JSON.parse(readFileSync(join(CORPUS, "expect.json"), "utf8")) as CorpusExpect;
const fixtures = [...new Set([...corpus.positives, ...corpus.negatives].map((l) => l.fixture))].sort();

/** Every file under a fixture folder, as paths relative to it. */
function project(fixture: string): LiquibaseFile[] {
  const out: LiquibaseFile[] = [];
  const walk = (rel: string) => {
    for (const name of readdirSync(join(CORPUS, fixture, rel)).sort()) {
      const path = rel ? `${rel}/${name}` : name;
      if (statSync(join(CORPUS, fixture, path)).isDirectory()) walk(path);
      else out.push({ path, text: readFileSync(join(CORPUS, fixture, path), "utf8") });
    }
  };
  walk("");
  return out;
}

const files = (o: Record<string, string>): LiquibaseFile[] => Object.entries(o).map(([path, text]) => ({ path, text }));
const read = (o: Record<string, string>) => readLiquibase(files(o));
const keys = (o: Record<string, string>) => liquibaseKeys(read(o));
const xml = (body: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<databaseChangeLog xmlns="http://www.liquibase.org/xml/ns/dbchangelog">\n${body}\n</databaseChangeLog>\n`;
const cs = (body: string, attrs = "") => `<changeSet id="x" author="a"${attrs}>${body}</changeSet>`;

/** An element as plain data, for deepEqual. */
type View = { name: string; attrs: Record<string, string>; text: string; children: View[] };
const view = (e: XmlElement): View => ({ name: e.name, attrs: Object.fromEntries(e.attrs), text: e.text, children: e.children.map(view) });

// @req CODE-27
test("the sealed liquibase corpus passes the detector gate: recall's and precision's Wilson 95% lower bounds are both at least 0.90", (t) => {
  const found = Object.fromEntries(fixtures.map((f) => [f, liquibaseKeys(readLiquibase(project(f)))]));
  const score = scoreCorpus(corpus, found);
  const gate = accuracyGate(score, corpus.gate);
  const fmt = (x: number | null) => (x === null ? "-" : x.toFixed(3));
  t.diagnostic(`recall ${fmt(gate.recall.value)} (lower ${fmt(gate.recall.lower)}), precision ${fmt(gate.precision.value)} (lower ${fmt(gate.precision.lower)}, n ${gate.precision.n})`);
  for (const [fw, c] of Object.entries(score.byFramework)) t.diagnostic(`${fw}: ${c.tp} of ${c.positives} found, ${c.fp} extra`);
  const list = (ms: { fixture: string; key: string }[]) => ms.map((m) => `  ${m.fixture}: ${m.key}`).join("\n");
  assert.ok(gate.pass, `${gate.reasons.join("; ")}\nmissed:\n${list(score.missed)}\nextra:\n${list(score.extra)}`);
});

// ---- the XML element reader ----------------------------------------------------------------------------

// @req CODE-27
test("the XML reader gives elements with their attributes, text and CDATA, decodes entities, and skips comments, processing instructions and the DOCTYPE", () => {
  const doc = readXml(
    `\ufeff<?xml version="1.0"?>\n<!DOCTYPE r [ <!ENTITY e "<b x='1'/> ]>"> <!ELEMENT r ANY> ]>\n<!-- <c/> -->\n` +
      `<r a="1" b='two' c="&lt;&amp;&gt;&quot;&apos;&#65;&#x42;&bogus;&#0;&#x110000;&#xD800;" d="x\ny\tz" e = "s p" f=g bare>` +
      `t1<![CDATA[<raw>&amp;]]>t2<k/><?pi <z/>?><e f=g>u</e><n:pre x="1" />&amp;</r>`,
  );
  assert.equal(doc.name, "");
  assert.deepEqual(doc.children.map(view), [
    {
      name: "r",
      attrs: { a: "1", b: "two", c: "<&>\"'AB&bogus;&#0;&#x110000;&#xD800;", d: "x y z", e: "s p", f: "g", bare: "" },
      text: "t1<raw>&amp;t2&",
      children: [
        { name: "k", attrs: {}, text: "", children: [] },
        { name: "e", attrs: { f: "g" }, text: "u", children: [] },
        { name: "n:pre", attrs: { x: "1" }, text: "", children: [] },
      ],
    },
  ]);
});

// @req CODE-27
test("the XML reader recovers from malformed markup: stray and mismatched close tags, unclosed elements, quotes, comments and CDATA, and a lone <", () => {
  const v = (s: string) => readXml(s).children.map(view);
  const el = (name: string, children: View[] = [], text = "", attrs: Record<string, string> = {}): View => ({ name, attrs, text, children });
  // A close tag closes the nearest open element of its name, and one with no open element is ignored.
  assert.deepEqual(v("<a><b></a><c/></zzz>"), [el("a", [el("b")]), el("c")]);
  assert.deepEqual(v("<a><b>text"), [el("a", [el("b", [], "text")])]);
  assert.deepEqual(v('<a x="1'), [el("a", [], "", { x: "1" })]);
  assert.deepEqual(v("<a"), [el("a")]);
  assert.deepEqual(v("<a><!-- <b/>"), [el("a")]);
  assert.deepEqual(v("<a><![CDATA[x<b/>"), [el("a", [], "x<b/>")]);
  assert.deepEqual(v("<a><?pi"), [el("a")]);
  assert.deepEqual(v("<!DOCTYPE a [ <!ENTITY x '>'>"), []);
  assert.deepEqual(v("<a>1 < 2 <> 3</a>"), [el("a", [], "1 < 2 <> 3")]);
  assert.deepEqual(v("<a>x</ a ><b/>"), [el("a", [], "x"), el("b")]);
  assert.deepEqual(v("<a =1 b/>"), [el("a", [], "", { "=1": "", b: "" })]);
  assert.deepEqual(v("</a>"), []);
  assert.deepEqual(v(""), []);
});

// @req CODE-27
test("the XML reader keeps elements to 100 levels deep and drops what is deeper, without recursion trouble", () => {
  const n = 5000;
  const doc = readXml("<a>".repeat(n) + "deep" + "</a>".repeat(n) + "<after/>");
  let depth = 0;
  for (let e: XmlElement | undefined = doc.children[0]; e; e = e.children[0]) depth++;
  assert.equal(MAX_XML_DEPTH, 100);
  assert.equal(depth, MAX_XML_DEPTH);
  assert.equal(doc.children[1]?.name, "after");
  const attrs = readXml(`<a ${'__proto__="x" constructor="y" '.repeat(3)}/>`).children[0]!.attrs;
  assert.equal(attrs.get("__proto__"), "x");
  assert.equal(attrs.get("constructor"), "y");
  assert.equal(Object.getPrototypeOf({}), Object.prototype);
});

// ---- changeSet operations ------------------------------------------------------------------------------

// @req CODE-27
test("XML changeSets: createTable with inline foreign keys, addColumn, createIndex, addForeignKeyConstraint, renames and drops, with schemas", () => {
  const r = read({
    "db/changelog.xml": xml(
      cs(`
  <createTable tableName="Users" schemaName="App">
    <column name="ID" type="BIGINT"><constraints primaryKey="true"/></column>
    <column name="org_id" type="INT"><constraints foreignKeyName="fk" references="app.orgs(id)"/></column>
    <column name="team_id" type="INT"><constraints referencedTableName="teams" referencedTableSchemaName="hr" referencedColumnNames="id, region"/></column>
    <column name="role" type="ENUM('admin', &quot;user&quot;)"/>
    <column name="note"/>
    <column name=""/>
  </createTable>
  <addColumn tableName="users"><column name="age" type="INT"/><column name="team" type="INT"><constraints references="teams"/></column></addColumn>
  <createIndex tableName="users" indexName="ix" unique="true"><column name="Last_Name"/><column name="lower( email )" computed="true"/></createIndex>
  <createIndex tableName="users" indexName="none"/>
  <addForeignKeyConstraint baseTableName="users" baseTableSchemaName="app" baseColumnNames="org_id, team_id" referencedTableName="orgs" referencedTableSchemaName="app" referencedColumnNames="id"/>
  <addForeignKeyConstraint baseTableName="users" baseColumnNames="x"/>
  <renameColumn tableName="users" schemaName="app" oldColumnName="Age" newColumnName="years"/>
  <renameTable oldTableName="users" newTableName="people" schemaName="app"/>
  <dropColumn tableName="people" columnName="note"/>
  <dropColumn tableName="people"><column name="a"/><column name="b"/></dropColumn>
  <dropTable tableName="people" schemaName="app" cascadeConstraints="true"/>
  <dropTable/>`),
    ),
  });
  assert.deepEqual(r.ops, [
    { op: "table", table: "app.users", file: "db/changelog.xml" },
    { op: "column", table: "app.users", column: "id", type: "bigint", file: "db/changelog.xml" },
    { op: "column", table: "app.users", column: "org_id", type: "int", file: "db/changelog.xml" },
    { op: "fk", table: "app.users", columns: ["org_id"], references: "app.orgs", refColumns: ["id"], file: "db/changelog.xml" },
    { op: "column", table: "app.users", column: "team_id", type: "int", file: "db/changelog.xml" },
    { op: "fk", table: "app.users", columns: ["team_id"], references: "hr.teams", refColumns: ["id", "region"], file: "db/changelog.xml" },
    { op: "column", table: "app.users", column: "role", type: "enum(?, ?)", file: "db/changelog.xml" },
    { op: "column", table: "app.users", column: "note", type: null, file: "db/changelog.xml" },
    { op: "column", table: "users", column: "age", type: "int", file: "db/changelog.xml" },
    { op: "column", table: "users", column: "team", type: "int", file: "db/changelog.xml" },
    { op: "fk", table: "users", columns: ["team"], references: "teams", refColumns: [], file: "db/changelog.xml" },
    { op: "index", table: "users", columns: ["last_name", "lower(email)"], name: "ix", unique: true, file: "db/changelog.xml" },
    { op: "fk", table: "app.users", columns: ["org_id", "team_id"], references: "app.orgs", refColumns: ["id"], file: "db/changelog.xml" },
    { op: "rename column", table: "app.users", column: "age", to: "years", file: "db/changelog.xml" },
    { op: "rename table", table: "app.users", to: "people", file: "db/changelog.xml" },
    { op: "drop column", table: "people", column: "note", file: "db/changelog.xml" },
    { op: "drop column", table: "people", column: "a", file: "db/changelog.xml" },
    { op: "drop column", table: "people", column: "b", file: "db/changelog.xml" },
    { op: "drop table", table: "app.people", file: "db/changelog.xml" },
  ]);
  assert.deepEqual(liquibaseKeys(r).slice(0, 4), ["table app.users", "column app.users.id", "column app.users.org_id", "fk app.users.org_id -> app.orgs"]);
  assert.deepEqual(r.order, []);
});

// @req CODE-27
test("YAML changeSets read as the XML ones do: block and flow style, columns lists, constraints, and sql as a scalar or a mapping", () => {
  const yaml = `databaseChangeLog:
  - changeSet:
      id: 1
      author: a
      changes:
        - createTable:
            schemaName: app
            tableName: users
            columns:
              - column:
                  name: id
                  type: bigint
              - column: {name: org_id, type: int, constraints: {references: orgs(id), foreignKeyName: fk}}
        - addColumn: {tableName: users, columns: [{column: {name: age, type: int}}]}
        - createIndex:
            tableName: users
            columns:
            - column: {name: age}
        - addForeignKeyConstraint: {baseTableName: users, baseColumnNames: org_id, referencedTableName: orgs}
        - renameColumn: {tableName: users, oldColumnName: age, newColumnName: years}
        - renameTable: {oldTableName: users, newTableName: people}
        - dropColumn: {tableName: people, columnName: years}
        - dropColumn:
            tableName: people
            columns:
              - column: {name: org_id}
        - dropTable: {tableName: people}
        - sql: CREATE TABLE s1 (a int)
        - sql:
            sql: |
              CREATE TABLE s2 (b int);
              ALTER TABLE s2 RENAME COLUMN b TO c;
        - sql:
        - createTable:
        - 42
        - [nested]
`;
  assert.deepEqual(keys({ "c.yaml": yaml }), [
    "table app.users",
    "column app.users.id",
    "column app.users.org_id",
    "fk app.users.org_id -> orgs",
    "column users.age",
    "index users(age)",
    "fk users.org_id -> orgs",
    "rename column users.age -> years",
    "rename table users -> people",
    "drop column people.years",
    "drop column people.org_id",
    "drop table people",
    "table s1",
    "column s1.a",
    "table s2",
    "column s2.b",
    "rename column s2.b -> c",
  ]);
  assert.equal(keys({ "c.yml": yaml }).length, 17);
});

// @req CODE-27
test("SQL in changelogs: an XML <sql> body and CDATA, a formatted SQL changelog's changesets, and a plain SQL file read through the sql reader", () => {
  const r = read({
    "master.xml": xml(`${cs(`<sql dbms="postgresql">CREATE TABLE a (id int);<comment>CREATE TABLE no (x int)</comment></sql><sql><![CDATA[CREATE INDEX i ON a (id);]]></sql>`)}
<include file="f.sql"/>
<include file="plain.sql"/>`),
    "f.sql": `-- Liquibase Formatted SQL
CREATE TABLE before_any_changeset (x int);
--changeset alice:1
CREATE TABLE b (id int REFERENCES a (id));
--rollback DROP TABLE b;
-- changeset alice:2 runOnChange:true
/* liquibase rollback
DROP TABLE c;
*/
CREATE TABLE c (id int);
--changeset alice:3 ignore:true
CREATE TABLE ignored (id int);
--changeset   alice:4   IGNORE:"false"
ALTER TABLE c ADD COLUMN d int;
`,
    "plain.sql": "DROP TABLE IF EXISTS old;\n--changeset not:read\nCREATE TABLE p (id int);",
  });
  assert.deepEqual(liquibaseKeys(r), [
    "table a",
    "column a.id",
    "index a(id)",
    "table b",
    "column b.id",
    "fk b.id -> a",
    "table c",
    "column c.id",
    "column c.d",
    "drop table old",
    "table p",
    "column p.id",
    "include master.xml 1 f.sql",
    "include master.xml 2 plain.sql",
  ]);
  assert.deepEqual(
    r.ops.map((o) => o.file),
    ["master.xml", "master.xml", "master.xml", "f.sql", "f.sql", "f.sql", "f.sql", "f.sql", "f.sql", "plain.sql", "plain.sql", "plain.sql"],
  );
});

// @req CODE-27
test("a formatted SQL changelog with Windows line ends reads as the same file with Unix ones", () => {
  const unix = `--liquibase formatted sql
--changeset a:1
CREATE TABLE a (id int);
--changeset a:2 context:test
CREATE TABLE b (id int);
--changeset a:3 labels:"core"
CREATE TABLE c (id int);
`;
  const keysOf = (text: string) => keys({ "liquibase.properties": "contexts=prod\r\nlabels=core\r\n", "f.sql": text });
  assert.deepEqual(keysOf(unix), ["table a", "column a.id", "table c", "column c.id"]);
  assert.deepEqual(keysOf(unix.replaceAll("\n", "\r\n")), keysOf(unix));
});

// @req CODE-27
test("sqlFile runs its SQL file, relative to the changelog or by the search path, and a missing file gives nothing", () => {
  assert.deepEqual(
    keys({
      "src/main/resources/db/changelog.xml": xml(
        cs(`<sqlFile path="scripts/a.sql" relativeToChangelogFile="true"/><sqlFile path="classpath:db/scripts/b.sql"/><sqlFile path="missing.sql"/><sqlFile/>`),
      ),
      "src/main/resources/db/scripts/a.sql": "CREATE TABLE a (x int);",
      "src/main/resources/db/scripts/b.sql": "DROP TABLE b;",
    }),
    ["table a", "column a.x", "drop table b"],
  );
  // A file that several sqlFile changes name is read once, at the first.
  assert.deepEqual(
    keys({ "m.xml": xml(`${cs('<sqlFile path="a.sql"/><sqlFile path="./a.sql"/>')}${cs('<sqlFile path="a.sql"/><createTable tableName="b"/>')}`), "a.sql": "DROP TABLE a;" }),
    ["drop table a", "table b"],
  );
});

// ---- includes and their order --------------------------------------------------------------------------

// @req CODE-27
test("include order: relative and search-path includes, classpath: and ./.. paths, includeAll sorted and recursive, nested chains, and each file run once", () => {
  const t = (name: string) => xml(cs(`<createTable tableName="${name}"/>`));
  const r = read({
    "src/main/resources/db/master.xml": xml(`
  <include file="changes/one.xml" relativeToChangelogFile="true"/>
  <include file="db/changes/two.yaml"/>
  <include file="classpath:/db/./changes/../changes/three.sql"/>
  <includeAll path="db/all/"/>
  <include file="changes/one.xml" relativeToChangelogFile="true"/>
  <include file="db/master.xml"/>
  <include file="db/missing.xml"/>
  <include file="db/not-a-changelog.xml"/>
  <include file="db/notes.txt"/>
  <includeAll path="db/nowhere"/>
  <include/>
  <includeAll/>`),
    "src/main/resources/db/changes/one.xml": t("one"),
    "src/main/resources/db/changes/two.yaml": "databaseChangeLog:\n  - include: {file: four.xml, relativeToChangelogFile: true}\n  - changeSet: {id: 1, author: a, changes: [{createTable: {tableName: two}}]}\n",
    "src/main/resources/db/changes/four.xml": t("four"),
    "src/main/resources/db/changes/three.sql": "CREATE TABLE three (x int);",
    "src/main/resources/db/all/b.xml": t("b"),
    "src/main/resources/db/all/a.sql": "--liquibase formatted sql\n--changeset a:1\nCREATE TABLE a (x int);",
    "src/main/resources/db/all/sub/c.yml": "databaseChangeLog:\n  - changeSet: {id: 1, author: a, changes: [{createTable: {tableName: c}}]}\n",
    "src/main/resources/db/all/B2.xml": t("b2"),
    "src/main/resources/db/all/readme.md": "createTable",
    "src/main/resources/db/all/data.csv": "id\n1",
    "src/main/resources/db/all/other.xml": "<project><createTable tableName='no'/></project>",
    "src/main/resources/db/all/other.yaml": "openapi: 3.0.0\n",
    "src/main/resources/db/not-a-changelog.xml": "<beans/>",
    "src/main/resources/db/notes.txt": "x",
  });
  const root = "src/main/resources/db/master.xml";
  const d = "src/main/resources/db/";
  assert.deepEqual(r.order, [
    { root, files: [`${d}changes/one.xml`, `${d}changes/two.yaml`, `${d}changes/four.xml`, `${d}changes/three.sql`, `${d}all/B2.xml`, `${d}all/a.sql`, `${d}all/b.xml`, `${d}all/sub/c.yml`] },
  ]);
  assert.deepEqual(
    r.ops.flatMap((o) => (o.op === "table" ? [o.table] : [])),
    ["one", "four", "two", "three", "b2", "a", "b", "c"],
  );
  assert.deepEqual(liquibaseKeys(r).slice(-2), [`include ${root} 7 ${d}all/b.xml`, `include ${root} 8 ${d}all/sub/c.yml`]);
  // Two changelogs outside a folder that both includeAll it are both masters.
  const outside = read({ "a/m.xml": xml('<includeAll path="x/"/>'), "x/c.xml": t("c"), "y/m.xml": xml('<includeAll path="x/"/>') });
  assert.deepEqual(outside.order, [{ root: "a/m.xml", files: ["x/c.xml"] }]);
  // A changelog that includeAlls its own folder isn't included by it, but is by another changelog's includeAll of that folder.
  const inside = read({ "x/c.xml": t("c"), "x/self.xml": xml('<includeAll path="./" relativeToChangelogFile="true"/>'), "y/m.xml": xml('<includeAll path="x/"/>') });
  assert.deepEqual(inside.order, [{ root: "y/m.xml", files: ["x/c.xml", "x/self.xml"] }]);
  // includeAll of the project's root folder.
  assert.deepEqual(read({ "m.xml": xml('<includeAll path="."/>'), "d/c.xml": t("c") }).order, [{ root: "m.xml", files: ["d/c.xml"] }]);
});

// @req CODE-27
test("a file path or an include, includeAll or sqlFile path of 256 characters is read, and one of 257 is not", () => {
  const t = (name: string) => xml(cs(`<createTable tableName="${name}"/>`));
  // File paths: the name itself is the length.
  const file = (n: number) => `${"p".repeat(n - 4)}.xml`;
  assert.equal(file(256).length, 256);
  assert.deepEqual(keys({ [file(256)]: t("a") }), ["table a"]);
  assert.deepEqual(keys({ [file(257)]: t("a") }), []);
  // Include paths: empty segments pad the path while its target stays c.xml, so only the include's own length differs.
  const pad = (n: number, tail: string) => `${"/".repeat(n - tail.length)}${tail}`;
  assert.equal(pad(256, "c.xml").length, 256);
  const include = (n: number) => read({ "m.xml": xml(`<include file="${pad(n, "c.xml")}"/>`), "c.xml": t("c") }).order;
  assert.deepEqual(include(256), [{ root: "m.xml", files: ["c.xml"] }]);
  assert.deepEqual(include(257), []);
  const includeAll = (n: number) => read({ "m.xml": xml(`<includeAll path="${pad(n, "d/")}"/>`), "d/c.xml": t("c") }).order;
  assert.deepEqual(includeAll(256), [{ root: "m.xml", files: ["d/c.xml"] }]);
  assert.deepEqual(includeAll(257), []);
  const sqlFile = (n: number) => keys({ "m.xml": xml(cs(`<sqlFile path="${pad(n, "a.sql")}"/>`)), "a.sql": "DROP TABLE b;" });
  assert.deepEqual(sqlFile(256), ["drop table b"]);
  assert.deepEqual(sqlFile(257), []);
});

// @req CODE-27
test("roots: changelogs a properties file declares come first, then each one nothing includes in path order, then a cycle's shallowest file; a plain SQL file is never one", () => {
  const t = (name: string, more = "") => xml(cs(`<createTable tableName="${name}"/>`) + more);
  const r = read({
    "liquibase.properties": "changeLogFile=classpath:f/two.xml\n",
    "z/liquibase.properties": "changeLogFile=nope.xml\n",
    "f/one.xml": t("one", `<include file="two.xml" relativeToChangelogFile="true"/>`),
    "f/two.xml": t("two", `<include file="one.xml" relativeToChangelogFile="true"/>`),
    "b/master.xml": t("b", `<include file="../a/child.xml" relativeToChangelogFile="true"/>`),
    "a/master.yaml": "databaseChangeLog:\n  - include: {file: a/sub/loop.xml}\n",
    "a/sub/loop.xml": t("loop", `<include file="a/master.yaml"/><include file="loop.xml" relativeToChangelogFile="true"/>`),
    "a/child.xml": t("child"),
    "c/self.xml": t("self", `<include file="self.xml" relativeToChangelogFile="true"/>`),
    "d/formatted.sql": "\n\n  --liquibase formatted sql\n--changeset a:1\nCREATE TABLE f (x int);",
    "d/plain.sql": "CREATE TABLE plain (x int);",
    "e/ring1.xml": t("ring1", `<include file="ring2.xml" relativeToChangelogFile="true"/>`),
    "e/ring2.xml": t("ring2", `<include file="ring1.xml" relativeToChangelogFile="true"/>`),
  });
  assert.deepEqual(r.order, [
    { root: "f/two.xml", files: ["f/one.xml"] },
    { root: "b/master.xml", files: ["a/child.xml"] },
    { root: "a/master.yaml", files: ["a/sub/loop.xml"] },
    { root: "e/ring1.xml", files: ["e/ring2.xml"] },
  ]);
  assert.deepEqual(
    r.ops.flatMap((o) => (o.op === "table" ? [o.table] : [])),
    ["two", "one", "b", "child", "self", "f", "loop", "ring1", "ring2"],
  );
  // Spring's change-log declares a root too.
  const spring = read({
    "src/main/resources/application.properties": "spring.liquibase.change-log=classpath:db/two.xml",
    "src/main/resources/db/one.xml": t("one", `<include file="two.xml" relativeToChangelogFile="true"/>`),
    "src/main/resources/db/two.xml": t("two", `<include file="one.xml" relativeToChangelogFile="true"/>`),
  });
  assert.deepEqual(spring.order, [{ root: "src/main/resources/db/two.xml", files: ["src/main/resources/db/one.xml"] }]);
});

// ---- contexts, labels and ignore -----------------------------------------------------------------------

const contexts = (ctx: string, extra: Record<string, string> = {}) =>
  keys({
    ...extra,
    "changelog.xml": xml(
      [
        ["", "none"],
        [' context="prod"', "prod"],
        [' context="PROD"', "upper"],
        [' context="test"', "test"],
        [' context="!test"', "not_test"],
        [' context="not prod"', "not_prod"],
        [' context="dev, prod"', "dev_or_prod"],
        [' context="dev or test"', "dev_or_test"],
        [' context="prod and eu"', "prod_and_eu"],
        [' context="prod AND !eu"', "prod_not_eu"],
        [' context="(dev or prod) and !(eu or us)"', "grouped"],
        [' contextFilter="prod"', "filter_attr"],
        [' context=""', "empty"],
        [' context="prod and"', "dangling"],
        [' context="(prod"', "unclosed"],
        [' context="prod)"', "extra_close"],
        [` context="${"!".repeat(200)}prod"`, "deep_not"],
        [` context="${"(".repeat(200)}prod"`, "deep_paren"],
        [' ignore="true"', "ignored"],
        [' ignore="TRUE"', "ignored_upper"],
        [' ignore="false"', "not_ignored"],
      ]
        .map(([attrs, name]) => cs(`<createTable tableName="${name}"/>`, attrs))
        .join("\n"),
    ),
    ...(ctx ? { "liquibase.properties": `contexts=${ctx}\n` } : {}),
  }).map((k) => k.replace("table ", ""));

// @req CODE-27
test("contexts: with none declared every changeSet runs; declared ones keep a changeSet whose context expression holds, case-insensitively", () => {
  const all = ["none", "prod", "upper", "test", "not_test", "not_prod", "dev_or_prod", "dev_or_test", "prod_and_eu", "prod_not_eu", "grouped", "filter_attr", "empty", "dangling", "unclosed", "extra_close", "deep_not", "deep_paren", "not_ignored"];
  assert.deepEqual(contexts(""), all);
  assert.deepEqual(contexts("prod"), ["none", "prod", "upper", "not_test", "dev_or_prod", "prod_not_eu", "grouped", "filter_attr", "empty", "dangling", "unclosed", "extra_close", "deep_not", "deep_paren", "not_ignored"]);
  assert.deepEqual(contexts(" Prod , EU "), ["none", "prod", "upper", "not_test", "dev_or_prod", "prod_and_eu", "filter_attr", "empty", "dangling", "unclosed", "extra_close", "deep_not", "deep_paren", "not_ignored"]);
  assert.deepEqual(contexts("test"), ["none", "test", "not_prod", "dev_or_test", "empty", "deep_not", "deep_paren", "not_ignored"]);
});

// @req CODE-27
test("contexts and labels are declared in liquibase.properties or Spring's application.properties, the first file by path winning for each", () => {
  const body = xml(
    [cs(`<createTable tableName="a"/>`, ' context="prod" labels="core"'), cs(`<createTable tableName="b"/>`, ' context="test"'), cs(`<createTable tableName="c"/>`, ' labels="wip, Beta"'), cs(`<createTable tableName="d"/>`, ' labels=" , "')].join(""),
  );
  const k = (props: Record<string, string>) => keys({ "db/changelog.xml": body, ...props }).map((x) => x.replace("table ", ""));
  assert.deepEqual(k({}), ["a", "b", "c", "d"]);
  assert.deepEqual(k({ "liquibase.properties": "# contexts=test\n! labels=x\ncontexts: prod\nlabelFilter = !wip\npassword=hunter2\n" }), ["a", "d"]);
  assert.deepEqual(k({ "liquibase.properties": "liquibase.command.contexts=test\nliquibase.command.label-filter=beta or core" }), ["b", "c", "d"]);
  assert.deepEqual(k({ "x/liquibase.properties": "liquibase.contexts=prod\nliquibase.labels=core\ncontext-filter=test" }), ["a", "d"]);
  assert.deepEqual(k({ "src/main/resources/application.properties": "spring.liquibase.contexts=test\nspring.liquibase.label-filter=beta\ncontexts=prod" }), ["b", "c", "d"]);
  assert.deepEqual(k({ "src/main/resources/application.properties": "spring.liquibase.labels=core\ncontexts=test" }), ["a", "b", "d"]);
  // The first file by path declaring each one wins.
  assert.deepEqual(k({ "a/liquibase.properties": "contexts=test", "b/liquibase.properties": "contexts=prod\nlabels=core" }), ["b", "d"]);
  // A label filter of 256 characters is read, and a longer one is not, as if none were declared.
  const filter = (n: number) => `core or ${"z".repeat(n - 8)}`;
  assert.equal(filter(256).length, 256);
  assert.deepEqual(k({ "liquibase.properties": `labels=${filter(256)}` }), ["a", "b", "d"]);
  assert.deepEqual(k({ "liquibase.properties": `labels=${filter(257)}` }), ["a", "b", "c", "d"]);
  // An empty value declares nothing, and other files with these names elsewhere aren't read as properties.
  assert.deepEqual(k({ "liquibase.properties": "contexts=\nlabels=", "my-liquibase.properties": "contexts=prod" }), ["a", "b", "c", "d"]);
});

// @req CODE-27
test("include, includeAll and formatted SQL changesets take contexts, labels and ignore too", () => {
  const r = read({
    "liquibase.properties": "contexts=prod\nlabels=!wip",
    "master.yaml": `databaseChangeLog:
  - include: {file: a.yaml, context: test}
  - include: {file: b.yaml, contextFilter: prod}
  - include: {file: c.yaml, labels: wip}
  - include: {file: d.yaml, ignore: true}
  - includeAll: {path: all/, context: "!prod"}
  - include: {file: e.sql}
`,
    "a.yaml": "databaseChangeLog:\n  - changeSet: {id: 1, author: a, changes: [{createTable: {tableName: a}}]}\n",
    "b.yaml": "databaseChangeLog:\n  - changeSet: {id: 1, author: a, changes: [{createTable: {tableName: b}}]}\n",
    "c.yaml": "databaseChangeLog:\n  - changeSet: {id: 1, author: a, changes: [{createTable: {tableName: c}}]}\n",
    "d.yaml": "databaseChangeLog:\n  - changeSet: {id: 1, author: a, changes: [{createTable: {tableName: d}}]}\n",
    "all/x.yaml": "databaseChangeLog:\n  - changeSet: {id: 1, author: a, changes: [{createTable: {tableName: x}}]}\n",
    "e.sql": `--liquibase formatted sql
--changeset a:1 context:test
CREATE TABLE e1 (x int);
--changeset a:2 context:"prod and !eu" labels:core,api
CREATE TABLE e2 (x int);
--changeset a:3 labels:wip
CREATE TABLE e3 (x int);
--changeset a:4 contextFilter:prod
CREATE TABLE e4 (x int);
`,
  });
  assert.deepEqual(r.order, [{ root: "master.yaml", files: ["b.yaml", "e.sql"] }]);
  assert.deepEqual(
    r.ops.flatMap((o) => (o.op === "table" ? [o.table] : [])),
    ["b", "e2", "e4"],
  );
});

// ---- what is no operation ------------------------------------------------------------------------------

// @req CODE-27
test("tricky negatives: rollback blocks, preConditions, comments, changes outside a changeSet, extension and data changes, and files that are no changelog", () => {
  const k = keys({
    "db/changelog.xml": xml(`
  <!-- <changeSet id="0" author="a"><createTable tableName="commented"/></changeSet> -->
  <preConditions><sqlCheck expectedResult="0">CREATE TABLE pre (x int)</sqlCheck></preConditions>
  <createTable tableName="outside"/>
  <changeSet id="1" author="a">
    <preConditions onFail="MARK_RAN"><not><tableExists tableName="pre2"/></not></preConditions>
    <comment>createTable commented</comment>
    <createTable tableName="kept"/>
    <rollback><dropTable tableName="kept"/><sql>DROP TABLE kept</sql></rollback>
    <ext:createTable tableName="ext"/>
    <insert tableName="kept"><column name="data_col" value="1"/></insert>
    <loadData tableName="kept" file="x.csv"><column name="csv_col"/></loadData>
    <createView viewName="v">SELECT 1</createView>
    <modifySql><replace replace="a" with="CREATE TABLE modified (x int)"/></modifySql>
  </changeSet>
  <changeSet id="2" author="a"><rollback>DROP TABLE kept</rollback></changeSet>`),
    "db/other.xml": "<project><changeSet><createTable tableName='pom'/></changeSet></project>",
    "db/broken.xml": "not xml at all <",
    "db/other.yaml": "changeSet:\n  changes:\n    - createTable: {tableName: rows}\n",
    "db/list.yaml": "- databaseChangeLog: []\n",
    "db/empty.yaml": "",
    "db/plain.sql": "CREATE TABLE plain (x int);",
    "db/readme.md": "<databaseChangeLog><changeSet><createTable tableName='md'/></changeSet></databaseChangeLog>",
    "db/changes.yaml": `databaseChangeLog:
  # - changeSet: {id: 0, author: a, changes: [{createTable: {tableName: commented}}]}
  - createTable: {tableName: outside}
  - changeSet:
      id: 1
      author: a
      preConditions:
        - not:
            - tableExists: {tableName: pre3}
      changes:
        - createTable: {tableName: kept_yaml}
        - comment: createTable no
        - insert: {tableName: kept_yaml, columns: [{column: {name: data_col}}]}
      rollback:
        - dropTable: {tableName: kept_yaml}
  - changeSet:
      id: 2
      author: a
      rollback: DROP TABLE kept_yaml
`,
  });
  assert.deepEqual(k, ["table kept", "table kept_yaml"]);
});

// @req CODE-27
test("stores only names and types: a planted secret in properties, defaults, values, data, remarks, index expressions, SQL strings and URLs is never in the answer", () => {
  const secrets = ["hunter2", "sk_live_51Hx", "AKIAIOSFODNN7EXAMPLE", "ghp_planted", "eyJhbGciOi"];
  const r = read({
    "liquibase.properties": "url=jdbc:postgresql://admin:hunter2@db:5432/app\npassword=hunter2\ncontexts=prod\n",
    "src/main/resources/application.properties": "spring.datasource.password=sk_live_51Hx\nspring.liquibase.password=sk_live_51Hx\n",
    "changelog.xml": xml(`
  <property name="secret" value="AKIAIOSFODNN7EXAMPLE"/>
  <changeSet id="1" author="a">
    <createTable tableName="t" remarks="ghp_planted">
      <column name="a" type="VARCHAR(10)" defaultValue="hunter2" remarks="eyJhbGciOi"/>
      <column name="b" type="ENUM('sk_live_51Hx')" defaultValueComputed="'AKIAIOSFODNN7EXAMPLE'"/>
    </createTable>
    <addColumn tableName="t"><column name="c" type="INT" valueComputed="ghp_planted"/></addColumn>
    <insert tableName="t"><column name="a" value="hunter2"/></insert>
    <createIndex tableName="t"><column name="lower('ghp_planted')"/><column name="substr(code, 1, 4) || &quot;eyJhbGciOi&quot;"/><column name="'hunter2'"/><column name="col1"/></createIndex>
    <sql>CREATE TABLE s (k text DEFAULT 'eyJhbGciOi'); INSERT INTO s VALUES ('hunter2');</sql>
  </changeSet>`),
    "c.yaml": `databaseChangeLog:
  - property: {name: k, value: ghp_planted}
  - changeSet:
      id: 1
      author: a
      changes:
        - createTable:
            tableName: y
            columns:
              - column: {name: a, type: "varchar(5)", defaultValue: sk_live_51Hx}
        - loadData: {tableName: y, file: "https://u:hunter2@host/data.csv"}
        - createIndex: {tableName: y, columns: [{column: {name: "md5('sk_live_51Hx', 2.5e3)"}}]}
`,
  });
  const out = JSON.stringify(r);
  for (const s of secrets) assert.ok(!out.includes(s), s);
  assert.deepEqual(liquibaseKeys(r), ["table y", "column y.a", "index y(md5(?,?))", "table t", "column t.a", "column t.b", "column t.c", "index t(lower(?),substr(code,?,?)||?,?,col1)", "table s", "column s.k"]);
});

// @req CODE-27
test("Unicode and poisoned names are kept as data, lowercased and capped at 128 characters", () => {
  const r = read({
    "ч/changelog.xml": xml(
      cs(`<createTable tableName="Таблица"><column name="__proto__" type="INT"/><column name="constructor"/><column name="a&#x202E;b"/></createTable>
<createTable tableName="${"x".repeat(500)}"><column name="${"Y".repeat(500)}" type="${"T".repeat(500)}"/></createTable>
<createTable tableName="toString" schemaName="hasOwnProperty"/>`),
    ),
  });
  assert.deepEqual(liquibaseKeys(r).slice(0, 4), ["table таблица", "column таблица.__proto__", "column таблица.constructor", "column таблица.a\u202eb"]);
  const long = r.ops[4]!;
  assert.ok(long.op === "table" && long.table.length === 128);
  const col = r.ops[5]!;
  assert.ok(col.op === "column" && col.column.length === 128 && col.type!.length === 128 && col.table.length === 128);
  assert.deepEqual(r.ops[6], { op: "table", table: "hasownproperty.tostring", file: "ч/changelog.xml" });
  assert.equal(Object.getPrototypeOf({}), Object.prototype);
});

// ---- robustness and work -------------------------------------------------------------------------------

/** A tiny deterministic generator, so the garbage is the same on every run. */
function prng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

const wellFormed = (r: LiquibaseRead, what: string) => {
  assert.ok(Array.isArray(r.ops) && Array.isArray(r.order), what);
  for (const k of liquibaseKeys(r)) assert.equal(typeof k, "string", what);
};

// @req CODE-27
test("never throws: every truncation of every corpus file, random garbage, lone surrogates and inputs that aren't files give a well-formed answer", () => {
  for (const f of fixtures)
    for (const file of project(f)) {
      const { text } = file;
      for (let k = 0; k <= text.length; k += 5) wellFormed(readLiquibase([{ path: file.path, text: text.slice(0, k) }]), `${f}/${file.path} cut at ${k}`);
    }
  const rand = prng(27);
  const alphabet = ["<", ">", "/", "</", "<!--", "-->", "<![CDATA[", "]]>", "<?", "?>", "<!DOCTYPE", "[", "]", '"', "'", "=", "&", "&#", ";", "&lt;", "databaseChangeLog", "changeSet", "createTable", " tableName", "column", " name", "include", " file", "sql", "rollback", " context", "!", "(", ")", "and", "x", "\n", " ", "\ud800", "é", "\u0000"];
  const yamlAlphabet = ["databaseChangeLog:", "- ", "changeSet:", "changes:", "createTable:", "tableName: ", "columns:", "column:", "name: ", "include:", "file: ", "{", "}", "[", "]", ",", ":", "\n", "  ", "'", '"', "#", "x", "|", ">"];
  for (let i = 0; i < 1500; i++) {
    const pick = (a: string[]) => Array.from({ length: Math.floor(rand() * 40) }, () => a[Math.floor(rand() * a.length)]).join("");
    const x = pick(alphabet);
    const y = pick(yamlAlphabet);
    wellFormed(readLiquibase([{ path: "a.xml", text: x }, { path: "b.yaml", text: y }, { path: "c.sql", text: `--liquibase formatted sql\n${x}` }, { path: "liquibase.properties", text: x }]), JSON.stringify([x, y]));
  }
  for (const bad of [undefined, null, 42, "x", [null], [{}], [{ path: 1, text: "x" }], [{ path: "a.xml", text: 5 }], [{ path: "a.xml" }]])
    wellFormed(readLiquibase(bad as unknown as LiquibaseFile[]), JSON.stringify(bad));
  assert.deepEqual(readXml(undefined as unknown as string).children, []);
  assert.deepEqual(readXml(42 as unknown as string).children, []);
});

// @req CODE-27
test("never throws on a formatted SQL file of 150,000 changesets or a folder of 150,000 files or folders, past what one call's arguments can hold", () => {
  const sets = readLiquibase([{ path: "a.sql", text: "--liquibase formatted sql\n" + "--changeset a:1\n".repeat(149_999) + "--changeset a:2\nDROP TABLE t;\n" }]);
  assert.deepEqual(liquibaseKeys(sets), ["drop table t"]);
  // The folder is listed when its includeAll is read; ignored, it isn't run, which keeps the test quick.
  const folder = (file: (i: number) => string) => readLiquibase([{ path: "m.xml", text: xml('<includeAll path="d/" ignore="true"/>') }, ...Array.from({ length: 150_000 }, (_, i) => ({ path: file(i), text: "" }))]);
  for (const r of [folder((i) => `d/${i}.sql`), folder((i) => `d/${i}/a.sql`)]) assert.deepEqual(r, { ops: [], order: [] });
});

/** Steps for reading a project, from the readers' step counter (passed in: the detector keeps no state). */
const workOf = (fs: LiquibaseFile[]) => {
  const work = { n: 0 };
  readLiquibase(fs, work);
  return work.n;
};
const size = (fs: LiquibaseFile[]) => fs.reduce((a, f) => a + f.path.length + f.text.length, 0);

/**
 * The linear-work budget: steps per input character, every reader together. The worst unit below
 * measures 5.8 (includes in a deep folder, each path tried from up to three folders), so the bound sits
 * above it.
 */
const STEPS_PER_CHAR = 8;

// @req CODE-27
test("linear work: doubling the input at most doubles the steps, pathological inputs included, within the per-character budget", () => {
  const all = fixtures.flatMap(project);
  const one = (path: string, text: string) => [{ path, text }];
  const units: [string, (k: number) => LiquibaseFile[]][] = [
    ["the corpus", (k) => Array.from({ length: k }, (_, i) => all.map((f) => ({ path: `r${i}/${f.path}`, text: f.text }))).flat()],
    ["open tags", (k) => one("a.xml", "<a".repeat(200 * k))],
    ["nested elements", (k) => one("a.xml", "<databaseChangeLog>" + "<a>".repeat(300 * k))],
    ["stray closes", (k) => one("a.xml", "<a>".repeat(90) + "</b>".repeat(200 * k))],
    ["mismatched closes", (k) => one("a.xml", "<a><b>".repeat(100 * k) + "</a>".repeat(100 * k))],
    ["attributes", (k) => one("a.xml", "<a " + 'x="1" '.repeat(200 * k) + "/>")],
    ["bare attributes", (k) => one("a.xml", "<a " + "x ".repeat(300 * k) + "/>")],
    ["entities", (k) => one("a.xml", "<a>" + "&amp;&#65;&bogus;".repeat(100 * k) + "</a>")],
    ["open comments", (k) => one("a.xml", "<!-- ".repeat(100 * k))],
    ["doctype brackets", (k) => one("a.xml", "<!DOCTYPE [" + "[<'".repeat(100 * k))],
    ["cdata", (k) => one("a.xml", "<a><![CDATA[" + "]]".repeat(100 * k))],
    ["changeSets", (k) => one("a.xml", xml(cs(`<createTable tableName="t"><column name="c" type="int"/></createTable>`).repeat(30 * k)))],
    ["columns", (k) => one("a.xml", xml(cs(`<createTable tableName="t">${'<column name="c" type="int"/>'.repeat(100 * k)}</createTable>`)))],
    ["index columns", (k) => one("a.xml", xml(cs(`<createIndex tableName="t">${'<column name="c"/>'.repeat(100 * k)}</createIndex>`)))],
    ["fk column lists", (k) => one("a.xml", xml(cs(`<addForeignKeyConstraint baseTableName="t" referencedTableName="r" baseColumnNames="${"a,".repeat(200 * k)}"/>`)))],
    ["context expressions", (k) => one("a.xml", xml(cs(`<createTable tableName="t"/>`, ` context="${"a or ".repeat(100 * k)}b"`)))],
    ["deep contexts", (k) => one("a.xml", xml(cs(`<createTable tableName="t"/>`, ` context="${"!(".repeat(100 * k)}a"`).repeat(5)))],
    ["sqlFile references", (k) => [{ path: "m.xml", text: xml(cs('<sqlFile path="a.sql"/>'.repeat(10 * k))) }, { path: "a.sql", text: "CREATE TABLE t (a int);\n".repeat(10 * k) }]],
    ["includes", (k) => [{ path: "m.xml", text: xml('<include file="c.xml"/>'.repeat(100 * k)) }, { path: "c.xml", text: xml("") }]],
    ["long include paths", (k) => one("a/b/c/d/e/f/g/h/m.xml", xml(`<include file="${"x/".repeat(50 * k)}c.xml"/>`.repeat(20)))],
    ["includes up long folders", (k) => [{ path: "src/main/resources/a/b/c/d/e/f/g/m.xml", text: xml(`<include file="${"x/".repeat(60)}c.xml"/><includeAll path="${"y/".repeat(60)}"/>`.repeat(10 * k)) }]],
    ["includeAll of one folder", (k) => [{ path: "m.xml", text: xml('<includeAll path="all/"/>'.repeat(50 * k)) }, ...Array.from({ length: 50 * k }, (_, i) => ({ path: `all/${i}.xml`, text: xml("") }))]],
    ["includeAll of nested folders", (k) => [{ path: "m.xml", text: xml(Array.from({ length: 20 * k }, (_, i) => `<includeAll path="d${i}/e/"/><includeAll path="d${i}/"/>`).join("")) }, ...Array.from({ length: 20 * k }, (_, i) => ({ path: `d${i}/e/f/g.xml`, text: xml("") }))]],
    ["long file paths", (k) => Array.from({ length: 10 * k }, (_, i) => ({ path: `${"p/".repeat(200)}${i}.xml`, text: xml("") }))],
    ["include chains", (k) => Array.from({ length: 100 * k }, (_, i) => ({ path: `c${i}.xml`, text: xml(`<include file="c${i + 1}.xml"/>`) }))],
    ["many files", (k) => Array.from({ length: 100 * k }, (_, i) => ({ path: `f${i}.xml`, text: xml(cs(`<createTable tableName="t${i}"/>`)) }))],
    ["formatted sql", (k) => one("a.sql", "--liquibase formatted sql\n" + "--changeset a:1 context:x labels:y\nCREATE TABLE t (a int);\n".repeat(50 * k))],
    ["yaml changeSets", (k) => one("a.yaml", "databaseChangeLog:\n" + "  - changeSet:\n      id: 1\n      changes:\n        - createTable: {tableName: t, columns: [{column: {name: c}}]}\n".repeat(30 * k))],
    ["label filters", (k) => [{ path: "liquibase.properties", text: `labels=${"a or ".repeat(40 * k)}b` }, { path: "a.xml", text: xml(cs('<createTable tableName="t"/>', ' labels="x"').repeat(30 * k)) }]],
    ["label filters at the limit", (k) => [{ path: "liquibase.properties", text: `labels=${"a or ".repeat(50)}b` }, { path: "a.xml", text: xml(cs('<createTable tableName="t"/>', ' labels="x"').repeat(30 * k)) }]],
    ["properties", (k) => [{ path: "liquibase.properties", text: "contexts=a\n".repeat(100 * k) }, { path: "a.xml", text: xml("") }]],
  ];
  for (const [what, make] of units) {
    const w1 = workOf(make(10));
    const w2 = workOf(make(20));
    assert.ok(w1 > 0, `${what}: the counter passed in is counted`);
    assert.ok(w2 <= 2.2 * w1, `${what}: ${w1} -> ${w2}`);
    assert.ok(w2 <= STEPS_PER_CHAR * size(make(20)), `${what}: ${w2} steps for ${size(make(20))} chars`);
  }
});

// @req CODE-27
test("linear time: text split by many comments, a changelog of many changeSets, and long words in a --changeset line, read in time linear in their length", () => {
  // Step counts can't see string copying or a regular expression's backtracking, so this one is timed:
  // each case takes tens of milliseconds when linear and seconds when each piece rereads what came before.
  const sql = (line: string) => `--liquibase formatted sql\n--changeset ${line}\nCREATE TABLE t (a int);\n`;
  const word = "a".repeat(30_000);
  const cases: [string, string][] = [
    ["a.xml", "<a>" + "word<!--c-->".repeat(200_000) + "</a>"],
    ["a.xml", "<a>" + "<b/>".repeat(200_000) + "</a>"],
    ["a.xml", xml(cs('<createTable tableName="t"><column name="c" type="int"/></createTable>').repeat(20_000))],
    ["a.sql", sql(`a:1 ${word}`)],
    ["a.sql", sql(`${word}\rx`)],
    ["a.sql", sql(`${word}\u2028x`)],
  ];
  for (const [path, text] of cases) {
    const t0 = performance.now();
    readLiquibase([{ path, text }]);
    const ms = performance.now() - t0;
    assert.ok(ms < 2000, `${Math.round(ms)} ms for ${text.length} characters of ${JSON.stringify(text.slice(0, 40))}`);
  }
});
