// The models-node family (CODE-22, plan §5 Detectors): tables, columns and foreign keys read from
// TypeORM entities in a project's TypeScript and JavaScript files without running anything, keyed
// `table <name>`, `column <table>.<column>` and `fk <table>.<column> -> <table>`. View entities,
// embeddables and child entities alone, inverse relations, RelationId and VirtualColumn, DTOs, other
// ORMs, decorators of the same name from other modules, comments and strings give none. The detector
// is pure, linear and never throws, and keeps only names. Its accuracy is the sealed `models-node`
// corpus's, judged by the one gate (`build/accuracy.ts`).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { scanSource } from "../src/analyze/code/scan.ts";
import { nodeModels } from "../src/analyze/detectors/models-node.ts";

type F = [string, string];
const ts = (path: string, ...lines: string[]): F => [path, lines.join("\n") + "\n"];
const files = (fs: F[]) => fs.map(([path, text]) => ({ path, text }));
const keys = (...fs: F[]) => nodeModels(files(fs)).map((e) => e.key);
const IMPORT =
  'import { Entity, Column, PrimaryColumn, PrimaryGeneratedColumn, CreateDateColumn, UpdateDateColumn, DeleteDateColumn, VersionColumn, ObjectIdColumn, ManyToOne, OneToOne, OneToMany, ManyToMany, JoinColumn, JoinTable, ChildEntity, TableInheritance, ViewEntity, ViewColumn, RelationId, VirtualColumn, Index } from "typeorm";';
/** A TypeORM file at src/model.ts with the given lines. */
const model = (...lines: string[]) => ts("src/model.ts", IMPORT, ...lines);
/** The keys of one TypeORM file. */
const one = (...lines: string[]) => keys(model(...lines));
const CORPUS = join(import.meta.dirname, "corpus", "models-node");

/** Every project of the sealed corpus: its fixture folder and its files (path relative to the corpus). */
function projects(): [string, F[]][] {
  const walk = (rel: string): F[] =>
    readdirSync(join(CORPUS, rel))
      .sort()
      .flatMap((name) => {
        const path = `${rel}/${name}`;
        return statSync(join(CORPUS, path)).isDirectory() ? walk(path) : [[path, readFileSync(join(CORPUS, path), "utf8")] as F];
      });
  return readdirSync(join(CORPUS, "fixtures"))
    .sort()
    .map((name) => [`fixtures/${name}`, walk(`fixtures/${name}`)]);
}

// ---- tables and columns ---------------------------------------------------------------------------

// @req CODE-22
test("an @Entity class is a table, its decorated properties columns, and a ManyToOne a <relation>Id join column with its foreign key", () => {
  assert.deepEqual(
    one(
      "@Entity()",
      "export class User {",
      "  @PrimaryGeneratedColumn()",
      "  id: number;",
      "  @Column()",
      "  firstName: string;",
      "  @Column({ unique: true }) email!: string;",
      "  @CreateDateColumn() createdAt?: Date;",
      "  @OneToMany(() => Post, (post) => post.author)",
      "  posts: Post[];",
      "  plain: string;",
      "  get fullName(): string { return this.firstName; }",
      "  save() { @Column() const x = 1; }",
      "}",
      "@Entity()",
      "export class Post {",
      "  @PrimaryGeneratedColumn() id: number;",
      '  @Column("text") body: string;',
      "  @ManyToOne(() => User, (user) => user.posts)",
      "  author: User;",
      "}",
    ),
    ["table user", "column user.id", "column user.firstName", "column user.email", "column user.createdAt", "table post", "column post.id", "column post.body", "column post.authorId", "fk post.authorId -> user"],
  );
});

// @req CODE-22
test("a table is the literal @Entity name, with a literal schema, else the class name in TypeORM's snake case; a name that isn't a literal identifier gives nothing", () => {
  assert.deepEqual(
    one(
      '@Entity("products") class A { @PrimaryColumn() id: number }',
      '@Entity({ name: "brands", schema: "catalog" }) class B { @PrimaryColumn() id: number }',
      '@Entity("orders", { schema: "sales" }) class C { @PrimaryColumn() id: number }',
      '@Entity({ name: `lines`, database: "x", synchronize: false }) class D { @PrimaryColumn() id: number }',
      "@Entity() class APIKeyUsage { @PrimaryColumn() id: number }",
      "@Entity() class OAuth2Token { @PrimaryColumn() id: number }",
      "@Entity({ synchronize: false }) class UserProfile { @PrimaryColumn() id: number }",
      "@Entity() class Größe { @PrimaryColumn() id: number }",
      "@Entity(process.env.TABLE) class E { @PrimaryColumn() id: number }",
      '@Entity("audit-log") class F { @PrimaryColumn() id: number }',
      '@Entity({ name: "g", schema: SCHEMA }) class G { @PrimaryColumn() id: number }',
      "@Entity(`h${1}`) class H { @PrimaryColumn() id: number }",
      '@Entity("a\\u0062") class I { @PrimaryColumn() id: number }',
    ),
    [
      "table products", "column products.id", "table catalog.brands", "column catalog.brands.id", "table sales.orders", "column sales.orders.id",
      "table lines", "column lines.id", "table api_key_usage", "column api_key_usage.id", "table o_auth2_token", "column o_auth2_token.id",
      "table user_profile", "column user_profile.id", "table größe", "column größe.id",
    ],
  );
});

// @req CODE-22
test("every column decorator is a column, named by its options' literal name in either argument, else the property, in TypeScript and JavaScript", () => {
  assert.deepEqual(
    one(
      "@Entity() export default class Row {",
      '  @PrimaryGeneratedColumn("uuid", { name: "row_id" }) id!: string;',
      '  @PrimaryColumn({ name: "code", length: 4 }) public readonly code: string;',
      '  @Column("varchar", { name: "display_name", length: 9 }) name?: string;',
      '  @Column({ type: "int", name: "n" }) count = 0;',
      "  @UpdateDateColumn() private updatedAt: Date",
      "  @DeleteDateColumn() declare deletedAt: Date",
      "  @VersionColumn() protected version: number",
      "  @ObjectIdColumn() _id: string",
      "  @Column() $meta: string",
      "  @Column() static: string",
      "  @Column() get: string",
      "  @Column({ name: process.env.COL }) hidden: string;",
      '  @Column({ name: "two words" }) spaced: string;',
      "  @Column() #secret: string;",
      '  @Column() ["computed"]: string;',
      '  @Column() "quoted": string;',
      "  @Column()",
      "  multi:",
      '    | "a"',
      '    | "b";',
      "  @Column() noSemi: number",
      "  @Column() last: number",
      "}",
    ),
    [
      "table row", "column row.row_id", "column row.code", "column row.display_name", "column row.n", "column row.updatedAt", "column row.deletedAt",
      "column row.version", "column row._id", "column row.$meta", "column row.static", "column row.get", "column row.quoted", "column row.multi", "column row.noSemi", "column row.last",
    ],
  );
  assert.deepEqual(
    keys(ts("src/Note.js", 'import { Entity, Column, PrimaryGeneratedColumn } from "typeorm";', '@Entity("notes")', "export class Note {", "  @PrimaryGeneratedColumn()", "  id;", '  @Column("varchar")', '  title = "";', "  @Column() body", "  method() { return 1; }", "}")),
    ["table notes", "column notes.id", "column notes.title", "column notes.body"],
  );
});

// @req CODE-22
test("an embedded @Column(() => T) adds T's columns as <prefix><Name>, its own or a literal prefix; a nested embedded or prefix false gives none", () => {
  assert.deepEqual(
    one(
      "export class Address {",
      "  @Column() street: string;",
      '  @Column({ name: "zip" }) postcode: string;',
      "  @Column() zipCode: string;",
      "  @Column(() => Inner) inner: Inner;",
      "  label(): string { return this.street; }",
      "}",
      "export class Inner { @Column() deep: string; }",
      "@Entity() export class Person {",
      "  @PrimaryGeneratedColumn() id: number;",
      "  @Column(() => Address) home: Address;",
      '  @Column((type) => Address, { prefix: "Work" }) office: Address;',
      '  @Column(type => Address, { prefix: "billing_addr" }) billing: Address;',
      "  @Column(() => Address, { prefix: false }) bare: Address;",
      '  @Column(() => Address, { prefix: "" }) empty: Address;',
      "  @Column(() => Address, { prefix: PREFIX }) unknown: Address;",
      "  @Column(() => Missing) missing: Missing;",
      "}",
    ),
    [
      "table person", "column person.id", "column person.homeStreet", "column person.homeZip", "column person.homeZipcode",
      "column person.workStreet", "column person.workZip", "column person.workZipcode",
      "column person.billingAddrStreet", "column person.billingAddrZip", "column person.billingAddrZipcode",
    ],
  );
});

// ---- relations ------------------------------------------------------------------------------------

// @req CODE-22
test("join columns: @JoinColumn names one or many, referencedColumnName names the default, and the target's primary columns give <relation><Key> each", () => {
  assert.deepEqual(
    one(
      '@Entity("regions") class Region {',
      "  @PrimaryColumn() country: string;",
      "  @PrimaryColumn() code: string;",
      "  @Column() label: string;",
      "}",
      '@Entity() class Account { @PrimaryGeneratedColumn("uuid") uuid: string; @Column({ primary: true }) tenant: string; @Column() handle: string }',
      '@Entity("stores") class Store {',
      "  @PrimaryGeneratedColumn() id: number;",
      '  @ManyToOne(() => Region) @JoinColumn([{ name: "region_country", referencedColumnName: "country" }, { name: "region_code", referencedColumnName: "code" }]) region: Region;',
      '  @ManyToOne(() => Account, { nullable: false }) @JoinColumn({ referencedColumnName: "handle" }) manager: Account;',
      '  @ManyToOne(type => Account) @JoinColumn({ name: "owner_ref" }) owner: Account;',
      "  @ManyToOne(() => Region) depot: Region;",
      "  @ManyToOne(() => Account) @JoinColumn() buyer: Account;",
      "  @ManyToOne(() => Account) @JoinColumn({}) seller: Account;",
      "  @ManyToOne(() => Account) @JoinColumn({ name: COLUMN }) hidden: Account;",
      "  @ManyToOne(() => Account) @JoinColumn({ referencedColumnName: REF }) unknownRef: Account;",
      "  @ManyToOne(() => Account) @JoinColumn([{ name: COLUMN }, {}]) half: Account;",
      // The first named option that references the column, or references none, names it.
      '  @ManyToOne(() => Account) @JoinColumn([{ name: "any_first" }, { name: "by_ref", referencedColumnName: "handle" }]) looseFirst: Account;',
      '  @ManyToOne(() => Account) @JoinColumn([{ name: "by_ref_first", referencedColumnName: "handle" }, { name: "any" }]) refFirst: Account;',
      "}",
    ),
    [
      "table regions", "column regions.country", "column regions.code", "column regions.label",
      "table account", "column account.uuid", "column account.tenant", "column account.handle",
      "table stores", "column stores.id",
      "column stores.region_country", "fk stores.region_country -> regions", "column stores.region_code", "fk stores.region_code -> regions",
      "column stores.managerHandle", "fk stores.managerHandle -> account",
      "column stores.owner_ref", "fk stores.owner_ref -> account",
      "column stores.depotCountry", "fk stores.depotCountry -> regions", "column stores.depotCode", "fk stores.depotCode -> regions",
      "column stores.buyerUuid", "fk stores.buyerUuid -> account", "column stores.buyerTenant", "fk stores.buyerTenant -> account",
      "column stores.sellerUuid", "fk stores.sellerUuid -> account", "column stores.sellerTenant", "fk stores.sellerTenant -> account",
      "column stores.any_first", "fk stores.any_first -> account", "column stores.by_ref_first", "fk stores.by_ref_first -> account",
    ],
  );
});

// @req CODE-22
test("a OneToOne owns a join column only with @JoinColumn; inverse sides and classes that aren't entities give none, and createForeignKeyConstraints false and unknown targets no foreign key", () => {
  assert.deepEqual(
    one(
      "@Entity() class Wallet { @PrimaryGeneratedColumn() id: number; @OneToOne(() => Account, (a) => a.wallet) account: Account }",
      "@Entity() class Account {",
      "  @PrimaryGeneratedColumn() id: number;",
      '  @OneToOne(() => Wallet, (w) => w.account) @JoinColumn({ name: "wallet_ref" }) wallet: Wallet;',
      "  @OneToOne(() => Wallet) @JoinColumn() spare: Wallet;",
      "  @OneToOne(() => Wallet) other: Wallet;",
      "  @OneToMany(() => Wallet, (w) => w.account) wallets: Wallet[];",
      "  @ManyToOne(() => Wallet, { createForeignKeyConstraints: false }) loose: Wallet;",
      '  @ManyToOne("Wallet") byName: Wallet;',
      "  @ManyToOne(Wallet) direct: Wallet;",
      '  @ManyToOne(() => Elsewhere) @JoinColumn({ name: "far_id" }) far: Elsewhere;',
      "  @ManyToOne(() => Elsewhere) farDefault: Elsewhere;",
      "  @ManyToOne(() => Plain) plain: Plain;",
      "  @ManyToOne(() => NoKey) noKey: NoKey;",
      '  @ManyToOne(() => Hidden) @JoinColumn({ name: "hid" }) hidden: Hidden;',
      "  @ManyToOne(() => Hidden) hiddenDefault: Hidden;",
      "  @ManyToOne(function () { return Wallet; }) fn: Wallet;",
      "  @ManyToOne() none: Wallet;",
      "  @RelationId((a: Account) => a.wallet) walletId: number;",
      "}",
      "class Plain { @PrimaryColumn() id: number }",
      "@Entity() class NoKey { @Column() x: number }",
      "@Entity(NAME) class Hidden { @PrimaryColumn() key: number }",
    ),
    [
      "table wallet", "column wallet.id",
      "table account", "column account.id", "column account.wallet_ref", "fk account.wallet_ref -> wallet", "column account.spareId", "fk account.spareId -> wallet",
      "column account.looseId", "column account.byNameId", "fk account.byNameId -> wallet", "column account.directId", "fk account.directId -> wallet",
      "column account.far_id", "column account.hid", "column account.hiddenDefaultKey",
      "table no_key", "column no_key.x",
    ],
  );
});

// @req CODE-22
test("an owning ManyToMany with @JoinTable adds a join table: named or <table>_<relation>_<target>, with named or <table><Key> columns and their foreign keys", () => {
  assert.deepEqual(
    one(
      '@Entity("students") class Student {',
      "  @PrimaryGeneratedColumn() id: number;",
      "  @ManyToMany(() => Course, (c) => c.students)",
      "  @JoinTable({",
      '    name: "enrollments",',
      '    joinColumn: { name: "student_id", referencedColumnName: "id" },',
      '    inverseJoinColumn: { name: "course_id", referencedColumnName: "id" },',
      "  })",
      "  courses: Course[];",
      "  @ManyToMany(() => Club) @JoinTable() clubs: Club[];",
      "  @ManyToMany(() => Club) @JoinTable({ joinColumns: [{ name: \"a\" }], inverseJoinColumns: [{ name: \"b\" }, { name: \"c\" }] }) pairs: Club[];",
      '  @ManyToMany(() => Club) @JoinTable({ name: "s", schema: "x", joinColumn: { referencedColumnName: "id" } }) schemed: Club[];',
      "  @ManyToMany(() => Club) @JoinTable({ name: NAME }) hidden: Club[];",
      "  @ManyToMany(() => Elsewhere) @JoinTable() far: Elsewhere[];",
      "  @ManyToMany(() => Club) notOwned: Club[];",
      "}",
      '@Entity("courses") class Course { @PrimaryGeneratedColumn() id: number; @ManyToMany(() => Student, (s) => s.courses) students: Student[] }',
      '@Entity({ name: "clubs", schema: "extra" }) class Club { @PrimaryColumn() id: number; @PrimaryColumn({ name: "season_no" }) season: number; @ManyToMany(() => Course) @JoinTable() courses: Course[] }',
    ),
    [
      "table students", "column students.id",
      "table enrollments", "column enrollments.student_id", "fk enrollments.student_id -> students", "column enrollments.course_id", "fk enrollments.course_id -> courses",
      "table students_clubs_clubs", "column students_clubs_clubs.studentsId", "fk students_clubs_clubs.studentsId -> students",
      "column students_clubs_clubs.clubsId", "fk students_clubs_clubs.clubsId -> extra.clubs", "column students_clubs_clubs.clubsSeasonNo", "fk students_clubs_clubs.clubsSeasonNo -> extra.clubs",
      "table students_pairs_clubs", "column students_pairs_clubs.a", "fk students_pairs_clubs.a -> students",
      "column students_pairs_clubs.b", "fk students_pairs_clubs.b -> extra.clubs",
      "table x.s", "column x.s.studentsId", "fk x.s.studentsId -> students", "column x.s.clubsId", "fk x.s.clubsId -> extra.clubs", "column x.s.clubsSeasonNo", "fk x.s.clubsSeasonNo -> extra.clubs",
      "table courses", "column courses.id",
      "table extra.clubs", "column extra.clubs.id", "column extra.clubs.season_no",
      // A bare @JoinTable() takes its owner's schema.
      "table extra.clubs_courses_courses", "column extra.clubs_courses_courses.clubsId", "fk extra.clubs_courses_courses.clubsId -> extra.clubs",
      "column extra.clubs_courses_courses.clubsSeasonNo", "fk extra.clubs_courses_courses.clubsSeasonNo -> extra.clubs",
      "column extra.clubs_courses_courses.coursesId", "fk extra.clubs_courses_courses.coursesId -> courses",
    ],
  );
});

// ---- inheritance ----------------------------------------------------------------------------------

// @req CODE-22
test("bases give their columns first: abstract classes, other entities and typeorm's BaseEntity, through any depth and across files", () => {
  const base = ts(
    "src/common/base.entity.ts",
    'import { BaseEntity, Column, CreateDateColumn, PrimaryGeneratedColumn } from "typeorm";',
    "export abstract class Audited extends BaseEntity {",
    '  @PrimaryGeneratedColumn("uuid") id!: string;',
    '  @CreateDateColumn({ name: "created_at" }) createdAt!: Date;',
    "}",
    "export abstract class Owned<T> extends Audited { @Column() ownerId!: string; }",
  );
  const project = ts(
    "src/projects/project.entity.ts",
    'import { Column, Entity, ManyToOne } from "typeorm";',
    'import { Owned } from "../common/base.entity";',
    '@Entity("projects") export class Project extends Owned<string> implements Named { @Column() name!: string; }',
    '@Entity("archived") export class Archived extends Project { @Column() archivedAt!: Date; }',
    "@Entity() export class Task extends Owned<{ a: 1 }> { @ManyToOne(() => Project) project!: Project; @ManyToOne(() => Task) parent?: Task; }",
    "@Entity() export class Loop extends Loop2 { @Column() a: number }",
    "export class Loop2 extends Loop { @Column() b: number }",
    "@Entity() export class Mixed extends Mixin(Owned) { @Column() m: number }",
  );
  assert.deepEqual(keys(base, project), [
    "table projects", "column projects.id", "column projects.created_at", "column projects.ownerId", "column projects.name",
    "table archived", "column archived.id", "column archived.created_at", "column archived.ownerId", "column archived.name", "column archived.archivedAt",
    "table task", "column task.id", "column task.created_at", "column task.ownerId", "column task.projectId", "fk task.projectId -> projects", "column task.parentId", "fk task.parentId -> task",
    "table loop", "column loop.b", "column loop.a",
    "table mixed", "column mixed.m",
  ]);
});

// @req CODE-22
test("a @ChildEntity adds its columns to its root's table with the @TableInheritance column, and a relation to it points at the root's table", () => {
  assert.deepEqual(
    keys(
      model(
        '@Entity() @TableInheritance({ column: { type: "varchar", name: "kind" } })',
        "export class Content { @PrimaryGeneratedColumn() id: number; @Column() title: string }",
        '@ChildEntity("clip") export class Video extends Content { @Column() duration: number; @ManyToOne(() => Author) author: Author }',
        "@ChildEntity() export class Short extends Video { @Column() loop: boolean }",
        '@Entity("payments") @TableInheritance({ column: { type: "varchar" } }) export abstract class Payment { @PrimaryGeneratedColumn() id: number }',
        "@ChildEntity() export class Card extends Payment { @Column() last4: string }",
        '@Entity("ledgers") @TableInheritance({ column: "variant" }) export class Ledger { @PrimaryGeneratedColumn() id: number }',
        "@Entity() @TableInheritance() export class Plain { @PrimaryGeneratedColumn() id: number }",
        "@ChildEntity() export class Leaf extends Plain { @Column() x: number }",
        "@ChildEntity() export class Orphan { @Column() y: number }",
        "@ChildEntity() export class Lost extends Unknown { @Column() z: number }",
        "@Entity() export class Author { @PrimaryGeneratedColumn('uuid') uuid: string; @ManyToOne(() => Short) favourite: Short }",
      ),
      ts("src/later.ts", 'import { ChildEntity, Column } from "typeorm";', 'import { Content } from "./model";', "@ChildEntity() export class Photo extends Content { @Column() size: string }"),
    ),
    [
      "table content", "column content.id", "column content.title", "column content.kind",
      "column content.duration", "column content.authorUuid", "fk content.authorUuid -> author", "column content.loop", "column content.size",
      "table payments", "column payments.id", "column payments.type", "column payments.last4",
      "table ledgers", "column ledgers.id", "column ledgers.variant",
      "table plain", "column plain.id", "column plain.x",
      "table author", "column author.uuid", "column author.favouriteId", "fk author.favouriteId -> content",
    ],
  );
});

// ---- imports and resolution -----------------------------------------------------------------------

// @req CODE-22
test("only typeorm's decorators count: by name, alias or namespace; another module's Entity or Column, and a file without typeorm, give none", () => {
  assert.deepEqual(
    keys(
      ts(
        "src/db/entities.ts",
        'import * as orm from "typeorm";',
        'import { Column as Field, Entity as Table, ManyToOne as BelongsTo, PrimaryGeneratedColumn as Id } from "typeorm";',
        'import { Column } from "./fake";',
        'import type { Entity } from "typeorm";',
        '@orm.Entity("teams") export class Team { @orm.PrimaryGeneratedColumn() id: number; @orm.Column({ name: "team_name" }) name: string }',
        '@Table("members") export class Member { @Id() id: number; @Field() nickname: string; @Column() fake: string; @BelongsTo(() => Team) @orm.JoinColumn({ name: "team_id" }) team: Team }',
        '@Entity("typed") export class Typed { @Field() a: string }',
        '@other.Entity("other") export class Other { @orm.Column() b: string }',
      ),
      ts("src/mikro/book.ts", 'import { Entity, PrimaryKey, Property } from "@mikro-orm/core";', "@Entity() export class Book { @PrimaryKey() id!: number; @Property() title!: string }"),
      ts("src/seq/player.ts", 'import { Table, Column, Model } from "sequelize-typescript";', '@Table({ tableName: "players" }) export class Player extends Model { @Column name: string }'),
      ts("src/plain.ts", '@Entity("plain") export class Plain { @Column() c: string }'),
      ts("src/dto.ts", 'import { IsString } from "class-validator";', 'import "typeorm";', "export class Dto { @IsString() name: string }"),
      ts("src/req.js", 'const { Entity, Column } = require("typeorm");', '@Entity("required") class R { @Column() c }'),
      ts("README.md", 'import { Entity } from "typeorm";', '@Entity("md") class M {}'),
    ),
    ["table teams", "column teams.id", "column teams.team_name", "table members", "column members.id", "column members.nickname", "column members.team_id", "fk members.team_id -> teams"],
  );
});

// @req CODE-22
test("targets and bases resolve by the file's own classes, its imports (relative paths, aliases, defaults, namespaces), then a unique name", () => {
  const imp = 'import { Column, Entity, ManyToOne, PrimaryGeneratedColumn, PrimaryColumn } from "typeorm";';
  assert.deepEqual(
    keys(
      ts("src/a/user.ts", imp, '@Entity("a_users") export class User { @PrimaryGeneratedColumn() id: number }'),
      ts("src/b/user.ts", imp, '@Entity("b_users") export class User { @PrimaryColumn() code: string }'),
      ts("src/b/index.ts", imp, 'export { User } from "./user";', '@Entity("b_index") export class Indexed { @PrimaryColumn() key: string }'),
      ts("src/c/tag.js", imp, '@Entity("tags") export default class Tag { @PrimaryColumn() slug }'),
      ts("src/c/solo.ts", imp, '@Entity("solos") export class Solo { @PrimaryColumn() ref: string }'),
      ts(
        "src/c/post.ts",
        imp,
        'import { User as Writer } from "../a/user";',
        'import { User } from "../b/user.js";',
        'import Tag from "./tag";',
        'import * as b from "../b";',
        'import { Ghost } from "../nowhere";',
        'import { Solo } from "@app/solo";',
        'import { Indexed } from "../b/";',
        '@Entity("posts") export class Post {',
        "  @PrimaryGeneratedColumn() id: number;",
        "  @ManyToOne(() => Writer) writer: Writer;",
        "  @ManyToOne(() => User) reviewer: User;",
        "  @ManyToOne(() => Tag) tag: Tag;",
        "  @ManyToOne(() => b.Indexed) indexed: b.Indexed;",
        "  @ManyToOne(() => Ghost) ghost: Ghost;",
        "  @ManyToOne(() => Solo) solo: Solo;",
        "  @ManyToOne(() => Indexed) again: Indexed;",
        '  @ManyToOne("User") ambiguous: User;',
        '  @ManyToOne("Solo") named: Solo;',
        "  @ManyToOne(() => Post) self: Post;",
        "}",
      ),
    ),
    [
      "table a_users", "column a_users.id", "table b_users", "column b_users.code", "table b_index", "column b_index.key", "table tags", "column tags.slug", "table solos", "column solos.ref",
      "table posts", "column posts.id", "column posts.writerId", "fk posts.writerId -> a_users", "column posts.reviewerCode", "fk posts.reviewerCode -> b_users",
      "column posts.tagSlug", "fk posts.tagSlug -> tags", "column posts.indexedKey", "fk posts.indexedKey -> b_index", "column posts.soloRef", "fk posts.soloRef -> solos",
      "column posts.againKey", "fk posts.againKey -> b_index", "column posts.namedRef", "fk posts.namedRef -> solos", "column posts.selfId", "fk posts.selfId -> posts",
    ],
  );
});

// @req CODE-22
test("each entity says its kind, framework, table, column and target, and a key found twice is given once", () => {
  assert.deepEqual(
    nodeModels(files([model('@Entity("tags") class Tag { @PrimaryColumn() id: number; @Column({ name: "id" }) again: number; @ManyToOne(() => Tag) parent: Tag; @Column() parentId: number }')])),
    [
      { kind: "table", framework: "typeorm", table: "tags", key: "table tags" },
      { kind: "column", framework: "typeorm", table: "tags", column: "id", key: "column tags.id" },
      { kind: "column", framework: "typeorm", table: "tags", column: "parentId", key: "column tags.parentId" },
      { kind: "fk", framework: "typeorm", table: "tags", column: "parentId", target: "tags", key: "fk tags.parentId -> tags" },
    ],
  );
});

// @req CODE-22
test("edge shapes: import forms, option objects, and unreadable options, targets and namespaces give what the rules say", () => {
  assert.deepEqual(
    keys(
      ts(
        "src/x.ts",
        'import type * as T from "typeorm";',
        'import type from "typeorm";',
        'import Def, { Entity, type Index, type as Kind, "Column" as Col, "Col\\u0075mn" as Bad, PrimaryColumn, ManyToOne, ManyToMany, JoinColumn, JoinTable, TableInheritance, ChildEntity } from "typeorm";',
        'import { 42, Column as Lost } from "typeorm";',
        'import * as ext from "external-models";',
        'import { helpers } from "./helpers";',
        'import * as local from "./local";',
        "@T.Entity() class Typed { @PrimaryColumn() id: number }",
        "@Entity({ name: NAME }) class A { @PrimaryColumn() id: number }",
        "@Entity() @TableInheritance({ column: 42 }) class B { @PrimaryColumn() id: number }",
        "@Entity() @TableInheritance({ column: { name: KIND } }) class B2 { @PrimaryColumn() id: number }",
        "@ChildEntity() class Loop1 extends Loop2 { @Col() l1: number }",
        "@ChildEntity() class Loop2 extends Loop1 { @Col() l2: number }",
        "@ChildEntity() class Lone { @PrimaryColumn() id: number }",
        "@Entity() class R {",
        "  @PrimaryColumn() id: number;",
        '  @Col({ "name": "quoted_key", ...rest, [computed]: 1, name: "dup", "na\\u006de": "esc" }) q: string;',
        "  @Col({ name }) short: string;",
        "  @Bad() bad: string;",
        "  @Lost() lost: string;",
        "  @Col({ a: { b: { c: { d: { e: 1 } } } } }) deep: string;",
        "  @ManyToOne(() => getTarget()) a1: R;",
        '  @ManyToOne("not a name") a2: R;',
        "  @ManyToOne(() => R) @JoinColumn(OPTS) a3: R;",
        "  @ManyToOne(() => R) @JoinColumn([OPTS]) a4: R;",
        '  @ManyToOne(() => R) @JoinColumn({ name: "x1" }, extra) a5: R;',
        "  @ManyToOne(() => Lone) a6: Lone;",
        '  @ManyToOne(() => ext.Thing) @JoinColumn({ name: "ext_id" }) a7: unknown;',
        '  @ManyToOne(() => helpers.Thing) @JoinColumn({ name: "help_id" }) a8: unknown;',
        '  @ManyToOne(() => local) @JoinColumn({ name: "local_id" }) a9: unknown;',
        "  @ManyToMany(() => R) @JoinTable(OPTS) m1: R[];",
        "  @ManyToMany(() => R) @JoinTable({ schema: SCHEMA }) m2: R[];",
        "  @ManyToMany(() => R) @JoinTable({ joinColumn: OPTS }) m3: R[];",
        "  @Col(() => make()) e1: unknown;",
        "  @Col(() => Emb) e2: Emb;",
        "}",
        "class Emb { plain: string; @Col() inner: string }",
      ),
    ),
    [
      "table b", "column b.id", "table b2", "column b2.id",
      "table r", "column r.id", "column r.quoted_key", "column r.deep", "column r.a6Id", "column r.ext_id", "column r.help_id", "column r.local_id", "column r.e2Inner",
    ],
  );
});

// ---- lookalikes -----------------------------------------------------------------------------------

// @req CODE-22
test("lookalikes give nothing: views, virtual and relation-id columns, embeddables alone, DTOs, comments, strings, templates and regexes", () => {
  assert.deepEqual(
    one(
      '@ViewEntity({ name: "sales", expression: `SELECT 1` }) export class Sales { @ViewColumn() month: Date; @Column() fake: number }',
      "export class Embeddable { @Column() street: string }",
      "export abstract class Base { @PrimaryColumn() id: number }",
      "/**",
      ' * @Entity("doc")',
      " * class Doc { @Column() ref: string }",
      " */",
      '// @Entity("drafts") class Draft { @Column() d: string }',
      '/* @Entity("block") */',
      '@Entity("real") export class Real {',
      "  @PrimaryColumn() id: number;",
      "  // @Column() commented: string;",
      '  @VirtualColumn({ query: (a) => `SELECT 1` }) virtual: number;',
      "  @RelationId((r: Real) => r.parent) parentRef: number;",
      '  note = "@Column() hidden: string";',
      "  tpl = `@Column() ${x} tpl: string`;",
      '  re = /@Column\\(\\) re/;',
      '  @Index() @Column({ comment: "@Column() inside" }) indexed: string;',
      "  method(@Column() param: string) {}",
      "  @Column() async run() {}",
      "  @Column() get value() { return 1; }",
      "  @Column() set value(v) {}",
      "  @Column() *gen() {}",
      "  static { @Column() inBlock: string }",
      "  [key: string]: unknown;",
      "}",
      "function factory() { @Entity() class Inner { @Column() x: number } return Inner; }",
      "namespace N { @Entity() export class Namespaced { @Column() y: number } }",
      'const s = \'@Entity("quoted") class Q {}\';',
      "export const make = (n: string) => Entity(n);",
      "@Entity() export default class { @Column() anonymous: string }",
    ),
    ["table real", "column real.id", "column real.indexed"],
  );
});

// ---- hostile inputs -------------------------------------------------------------------------------

// @req CODE-22
test("poisoned and Unicode inputs: prototype names and non-Latin names are text, control characters are no name, and nothing throws", () => {
  assert.deepEqual(
    one(
      "@Entity() class __proto__ { @PrimaryColumn() constructor_: number; @Column() toString: string; @Column() hasOwnProperty: string; @ManyToOne(() => constructor) prototype: constructor }",
      '@Entity("constructor") class constructor { @PrimaryColumn() __proto__: number }',
      '@Entity() class Größe { @PrimaryColumn() id: number; @Column({ name: "名前" }) name: string; @Column({ name: "a\u202eb" }) evil: string; @Column({ name: "a\\u0000b" }) nul: string; @Column({ name: "x".repeat(200) }) long: string }',
      `@Entity("${"t".repeat(200)}") class TooLong { @PrimaryColumn() id: number }`,
    ),
    [
      "table __proto__", "column __proto__.constructor_", "column __proto__.toString", "column __proto__.hasOwnProperty", "column __proto__.prototype_Proto_", "fk __proto__.prototype_Proto_ -> constructor",
      "table constructor", "column constructor.__proto__",
      "table größe", "column größe.id", "column größe.名前",
    ],
  );
  // Garbage, wrong types and truncated input: the detector always answers.
  assert.deepEqual(nodeModels([]), []);
  assert.deepEqual(nodeModels([{ path: "a.ts", text: null as unknown as string }, { path: 7 as unknown as string, text: "x" }]), []);
  assert.deepEqual(nodeModels(null as unknown as []), []);
  assert.deepEqual(one("@Entity() class A {", "  @PrimaryColumn() id: number;", "  @Column() name: string"), ["table a", "column a.id", "column a.name"]);
  assert.deepEqual(one("@Entity() class A", "@Entity(", "@Column({ name: ", "@ManyToOne(() =>", "@", "class", "class extends {", "} } ) ]"), []);
  assert.deepEqual(one("@Entity() class A extends", "{ @Column() x: number }"), []);

  // Random damage to real projects, and random bytes: the detector always answers.
  const corpus = projects();
  let seed = 22;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const alphabet = " \n\t\\@$(){}[]<>,;:=\"'`.#?!/*\u00e9\ud83d\u202e";
  for (let n = 0; n < 200; n++) {
    const [, fs] = corpus[Math.floor(rnd() * corpus.length)]!;
    const i = Math.floor(rnd() * fs.length);
    const [path, text] = fs[i]!;
    const at = Math.floor(rnd() * text.length);
    const cut = text.slice(at, at + Math.floor(rnd() * 600));
    const noise = Array.from({ length: 60 }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    for (const t of [cut, noise, cut + noise, noise + cut, text.slice(0, at) + noise + text.slice(at)]) {
      const damaged = fs.map(([p, x], j) => [p, j === i ? t : x] as F);
      for (const e of nodeModels(files(damaged))) assert.ok(/^(table|column|fk) /.test(e.key), e.key);
      for (const e of nodeModels([{ path, text: t }])) assert.ok(/^(table|column|fk) /.test(e.key), e.key);
    }
  }
});

// @req CODE-22
test("only names are kept: a planted secret in connection options, a default, a column option, a comment or a non-identifier name is never returned", () => {
  const secrets = ["hunter2", "sk_live_51Hx", "AKIAIOSFODNN7EXAMPLE", "ghp_planted", "xoxb-planted"];
  const out = nodeModels(
    files([
      ts(
        "src/data-source.ts",
        'import { DataSource } from "typeorm";',
        'export const db = new DataSource({ type: "postgres", url: "postgres://admin:hunter2@db/app", password: "hunter2", entities: [] });',
      ),
      model(
        '@Entity({ name: "postgres://u:hunter2@h/x" }) class Leaky { @PrimaryColumn() id: number }',
        "@Entity() class Account {",
        '  @PrimaryColumn({ default: "sk_live_51Hx" }) id: string;',
        '  @Column({ name: "AKIAIOSFODNN7EXAMPLE x", default: "hunter2" }) token: string; // xoxb-planted',
        '  @Column({ comment: "ghp_planted" }) password: string = "hunter2";',
        '  @ManyToOne(() => Account) @JoinColumn({ name: "hunter2 x", referencedColumnName: "sk_live_51Hx y" }) parent: Account;',
        '  @ManyToMany(() => Account) @JoinTable({ name: "xoxb-planted", joinColumn: { name: "ghp_planted!" } }) peers: Account[];',
        '  @Column(() => Account, { prefix: "hunter2 " }) embedded: Account;',
        "}",
      ),
    ]),
  );
  assert.deepEqual(out.map((e) => e.key), ["table account", "column account.id", "column account.password"]);
  const all = JSON.stringify(out);
  for (const s of secrets) assert.ok(!all.includes(s), s);
});

// @req CODE-22
test("long chains of bases and child entities, deep brackets and cycles are read without running out of stack", () => {
  const n = 5000;
  const imp = IMPORT;
  // Abstract bases: each class extends the one after it, the last with a column.
  const bases = Array.from({ length: n }, (_, i) => `export abstract class B${i}${i < n - 1 ? ` extends B${i + 1}` : ""} { ${i === n - 1 ? "@PrimaryColumn() id: number" : ""} }`);
  assert.deepEqual(keys(ts("src/a.ts", imp, "@Entity() class Leaf extends B0 { @Column() x: number }", ...bases)), ["table leaf", "column leaf.id", "column leaf.x"]);
  // Child entities: each a child of the one after it, the last the root.
  const kids = Array.from({ length: n }, (_, i) => (i < n - 1 ? `@ChildEntity() class C${i} extends C${i + 1} { @Column() c${i}: number }` : `@Entity() class C${i} { @PrimaryColumn() id: number }`));
  const sti = keys(ts("src/b.ts", imp, ...kids));
  assert.equal(sti[0], `table c${n - 1}`);
  assert.equal(sti.filter((k) => k.startsWith("column ")).length, n);
  // A base cycle and deep brackets in an initializer and a decorator.
  assert.deepEqual(one("@Entity() class A extends B { @Column() a: number }", "class B extends A { @Column() b: number }"), ["table a", "column a.b", "column a.a"]);
  const deep = "(".repeat(n) + ")".repeat(n);
  assert.deepEqual(one(`@Entity() class D { @PrimaryColumn() id: number = ${deep}; @Column(${deep}) x: number }`), ["table d", "column d.id", "column d.x"]);
  const generic = "Array<".repeat(n) + "number" + ">".repeat(n);
  assert.deepEqual(one(`@Entity() class G<T extends ${generic}> extends Array<${generic}> { @PrimaryColumn() id: ${generic} }`), ["table g", "column g.id"]);
});

// @req CODE-22
test("what a project can make is bounded by its size: thousands of entities on one long base chain stop at the budget", () => {
  const n = 2000;
  const chain = Array.from({ length: n }, (_, i) => `@Entity() class E${i}${i ? ` extends E${i - 1}` : ""} { @Column() c${i}: number }`);
  const out = keys(model(...chain));
  assert.deepEqual(out.slice(0, 4), ["table e0", "column e0.c0", "table e1", "column e1.c0"]);
  assert.ok(out.length > 1000 && out.length < (n * n) / 4, `${out.length} keys`);
});

// ---- linear work ----------------------------------------------------------------------------------

/** Runs `run`, counting what `work` doesn't see: the elements its array searches and maps visit (each
 *  callback of find, findIndex, some, every, filter, map and flatMap, and each element indexOf and
 *  includes compare), and apart from those, as `loops`, each element a for-of loop or a spread takes and
 *  each character split reads and join writes (the shared tokenizer's own loops among them). */
function visits(run: () => void): { n: number; loops: number } {
  const P = Array.prototype as unknown as Record<string, (this: unknown[], ...a: unknown[]) => unknown>;
  const saved = new Map<string, (this: unknown[], ...a: unknown[]) => unknown>();
  let n = 0;
  let loops = 0;
  const A = Array.prototype as unknown as { [Symbol.iterator]: (this: unknown[]) => Iterator<unknown> };
  const S = String.prototype as unknown as { split: (this: string, ...a: unknown[]) => string[] };
  const iterate = A[Symbol.iterator];
  const split = S.split;
  A[Symbol.iterator] = function () {
    const it = iterate.call(this);
    return { next: () => (loops++, it.next()), [Symbol.iterator]() { return this; } } as Iterator<unknown>;
  };
  S.split = function (...a) {
    loops += this.length;
    return split.apply(this, a);
  };
  const join = P.join!;
  saved.set("join", join);
  P.join = function (...a) {
    const out = join.apply(this, a) as string;
    loops += out.length;
    return out;
  };
  for (const name of ["find", "findIndex", "some", "every", "filter", "map", "flatMap"]) {
    const orig = P[name]!;
    saved.set(name, orig);
    P[name] = function (cb, ...rest) {
      return orig.call(this, (...a: unknown[]) => (n++, (cb as (...a: unknown[]) => unknown)(...a)), ...rest);
    };
  }
  const indexOf = P.indexOf!;
  for (const name of ["indexOf", "includes"]) {
    const orig = P[name]!;
    saved.set(name, orig);
    P[name] = function (...a) {
      const at = indexOf.apply(this, a) as number;
      n += at < 0 ? this.length : at + 1;
      return orig.apply(this, a);
    };
  }
  try {
    run();
  } finally {
    for (const [name, orig] of saved) P[name] = orig;
    A[Symbol.iterator] = iterate;
    S.split = split;
  }
  return { n, loops };
}

// @req CODE-22
test("linear work: doubling the input at most doubles the detector's steps, pathological inputs included", () => {
  const H = IMPORT + "\n";
  const units: [string, (k: number) => F[]][] = [
    ["many entities with foreign keys", (k) => [["a.ts", H + Array.from({ length: 20 * k }, (_, i) => `@Entity() class E${i} { @PrimaryGeneratedColumn() id: number; @ManyToOne(() => E${i ? i - 1 : 0}) prev: E${i ? i - 1 : 0} }\n`).join("")]]],
    ["many columns", (k) => [["a.ts", H + "@Entity() class A {\n" + Array.from({ length: 40 * k }, (_, i) => `@Column({ name: "c${i}", type: "varchar" }) p${i}: string;\n`).join("") + "}\n"]]],
    ["a shared base with many columns under many entities", (k) => [["a.ts", H + "abstract class Base {\n" + Array.from({ length: 10 * k }, (_, i) => `@Column() p${i}: number;\n`).join("") + "}\n" + Array.from({ length: 10 * k }, (_, i) => `@Entity() class E${i} extends Base {}\n`).join("")]]],
    ["a shared embeddable with many columns under many embeddeds", (k) => [["a.ts", H + "class W {\n" + Array.from({ length: 10 * k }, (_, i) => `@Column() f${i}: number;\n`).join("") + "}\n@Entity() class H {\n" + Array.from({ length: 10 * k }, (_, i) => `@Column(() => W) n${i}: W;\n`).join("") + "}\n"]]],
    ["a long chain of entity bases", (k) => [["a.ts", H + Array.from({ length: 10 * k }, (_, i) => `@Entity() class B${i}${i ? ` extends B${i - 1}` : ""} { @Column() p${i}: number }\n`).join("")]]],
    ["a long chain of abstract bases", (k) => [["a.ts", H + Array.from({ length: 100 * k }, (_, i) => `abstract class B${i}${i ? ` extends B${i - 1}` : ""} { @Column() p${i}: number }\n`).join("") + `@Entity() class Leaf extends B${100 * k - 1} {}\n`]]],
    ["many children of one root", (k) => [["a.ts", H + '@Entity() @TableInheritance({ column: "kind" }) class Root { @PrimaryColumn() id: number }\n' + Array.from({ length: 50 * k }, (_, i) => `@ChildEntity() class C${i} extends Root { @Column() c${i}: number }\n`).join("")]]],
    ["many relations to a target with a wide key", (k) => [["a.ts", H + "@Entity() class T {\n" + Array.from({ length: 10 }, (_, i) => `@PrimaryColumn() k${i}: number;\n`).join("") + "}\n@Entity() class H {\n" + Array.from({ length: 20 * k }, (_, i) => `@ManyToOne(() => T) r${i}: T;\n`).join("") + "}\n"]]],
    ["many join tables", (k) => [["a.ts", H + Array.from({ length: 20 * k }, (_, i) => `@Entity() class L${i} { @PrimaryColumn() id: number; @ManyToMany(() => R${i}) @JoinTable() rs: R${i}[] }\n@Entity() class R${i} { @PrimaryColumn() id: number }\n`).join("")]]],
    ["many files importing each other", (k) => Array.from({ length: 10 * k }, (_, i) => [`src/e${i}.ts`, `${H}import { E${i ? i - 1 : 0} } from "./e${i ? i - 1 : 0}";\n@Entity() export class E${i} { @PrimaryColumn() id: number; @ManyToOne(() => E${i ? i - 1 : 0}) prev: E${i ? i - 1 : 0} }\n`] as F)],
    ["many same-named classes", (k) => Array.from({ length: 10 * k }, (_, i) => [`src/m${i}.ts`, `${H}@Entity("t${i}") export class Same { @PrimaryColumn() id: number; @ManyToOne("Same") other: Same }\n`] as F)],
    ["many decorators on one property", (k) => [["a.ts", H + "@Entity() class A {\n" + '@Index() @Column({ name: "c" }) '.repeat(30 * k) + "id: number }\n"]]],
    ["many class decorators", (k) => [["a.ts", H + '@Index(["a"]) '.repeat(30 * k) + "@Entity() class A { @PrimaryColumn() id: number }\n"]]],
    ["deep brackets", (k) => [["a.ts", H + "@Entity() class A { @PrimaryColumn() id: number = " + "(".repeat(200 * k) + ")".repeat(200 * k) + " }\n"]]],
    ["deep generics", (k) => [["a.ts", H + "@Entity() class A<T extends " + "Array<".repeat(100 * k) + "number" + ">".repeat(100 * k) + "> { @PrimaryColumn() id: number }\n"]]],
    ["unclosed classes", (k) => [["a.ts", H + "@Entity() class A {\n".repeat(100 * k)]]],
    ["unclosed decorators", (k) => [["a.ts", H + "@Entity() class A { @Column(\n".repeat(100 * k)]]],
    ["big option objects", (k) => [["a.ts", H + "@Entity() class A {\n" + Array.from({ length: 20 * k }, (_, i) => `@Column({ ${Array.from({ length: 10 }, (_, j) => `o${j}: ${j}`).join(", ")}, name: "c${i}" }) p${i}: number;\n`).join("") + "}\n"]]],
    ["many imports", (k) => [["a.ts", H + Array.from({ length: 50 * k }, (_, i) => `import { X${i} as Y${i} } from "./x${i}";\n`).join("") + "@Entity() class A { @PrimaryColumn() id: number }\n"]]],
    ["one join column list naming many referenced columns", (k) => [["a.ts", H + '@Entity() class T { @PrimaryColumn() id: number }\n@Entity() class A { @PrimaryColumn() id: number; @ManyToOne(() => T) @JoinColumn([' + Array.from({ length: 20 * k }, (_, i) => `{ name: "a${i}", referencedColumnName: "r${i}" }, `).join("") + "]) t: T }\n"]]],
    ["many relations each referencing one column of a wide key", (k) => [["a.ts", H + "@Entity() class T {\n" + Array.from({ length: 20 * k }, (_, i) => `@PrimaryColumn() k${i}: number;\n`).join("") + "}\n@Entity() class A { @PrimaryColumn() id: number;\n" + Array.from({ length: 20 * k }, (_, i) => `@ManyToOne(() => T) @JoinColumn({ referencedColumnName: "k0" }) r${i}: T;\n`).join("") + "}\n"]]],
    ["many references through one long import", (k) => [
      [`src/${"d".repeat(200 * k)}/t.ts`, H + "@Entity() export class T { @PrimaryColumn() id: number }\n"],
      ["src/a.ts", `${H}import { T } from "./${"d".repeat(200 * k)}/t";\n@Entity() class A { @PrimaryColumn() id: number;\n` + Array.from({ length: 20 * k }, (_, i) => `@ManyToOne(() => T) r${i}: T;\n`).join("") + "}\n"],
    ]],
    ["a heavily decorated base member under many entities", (k) => [["a.ts", H + "abstract class Base { " + "@Index() ".repeat(20 * k) + "@Column() p: number }\n" + Array.from({ length: 20 * k }, (_, i) => `@Entity() class E${i} extends Base {}\n`).join("")]]],
  ];
  const slow: string[] = [];
  for (const [what, make] of units) {
    const w = (fs: F[]) => {
      const work = { n: 0 };
      const seen = visits(() => nodeModels(files(fs), { work }));
      return { steps: work.n + seen.n, all: work.n + seen.n + seen.loops };
    };
    const chars = (fs: F[]) => fs.reduce((a, [, t]) => a + t.length, 0);
    const w1 = w(make(20));
    const w2 = w(make(40));
    if (w2.all > 2.2 * w1.all) slow.push(`${what}: ${w1.all} -> ${w2.all}`);
    if (w2.steps > 12 * chars(make(40))) slow.push(`${what}: ${w2.steps} steps for ${chars(make(40))} characters`);
  }
  assert.deepEqual(slow, []);
});

// @req CODE-22
test("never throws on a relation to a target of 150,000 primary columns, past what one call's arguments can hold", () => {
  const n = 150_000;
  const target = "@Entity() class T {\n" + Array.from({ length: n }, (_, i) => `@PrimaryColumn() k${i}: number;\n`).join("") + "}\n";
  const out = keys(model("@Entity() class H { @PrimaryColumn() id: number; @ManyToOne(() => T) t: T }", target));
  assert.deepEqual(out.slice(0, 4), ["table h", "column h.id", "column h.tK0", "fk h.tK0 -> t"]);
  assert.ok(out.includes(`column h.tK${n - 1}`) && out.includes(`column t.k${n - 1}`), `${out.length} keys`);
});

// @req CODE-22
test("on real projects the detector's work stays within 1.3 times the code scan's for the same files", () => {
  for (const [fixture, fs] of projects()) {
    const mine = { n: 0 };
    const scan = { n: 0 };
    nodeModels(files(fs), { work: mine });
    for (const [path, text] of fs) scanSource(path, text, { work: scan });
    assert.ok(mine.n <= 1.3 * scan.n, `${fixture}: ${mine.n} steps against the scan's ${scan.n}`);
  }
});

// ---- the held-out gate ----------------------------------------------------------------------------

// @req CODE-22
test("the sealed models-node corpus passes the detector gate", (t) => {
  const expect = JSON.parse(readFileSync(join(CORPUS, "expect.json"), "utf8")) as CorpusExpect;
  const found: Record<string, string[]> = {};
  for (const [fixture, fs] of projects()) found[fixture] = nodeModels(files(fs)).map((e) => e.key);
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, expect.gate);
  const report = `TP ${score.tp} of ${score.positives}, FP ${score.fp}; recall lower ${gate.recall.lower?.toFixed(3)}, precision lower ${gate.precision.lower?.toFixed(3)} at n ${gate.precision.n}; missed ${JSON.stringify(score.missed)}; extra ${JSON.stringify(score.extra)}`;
  t.diagnostic(`models-node gate: ${report}`);
  assert.equal(expect.gate, "detector");
  assert.ok(gate.pass, `${gate.reasons.join("; ")}: ${report}`);
});
