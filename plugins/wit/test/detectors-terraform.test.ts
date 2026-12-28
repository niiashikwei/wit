// The Terraform reader (CODE-34, plan §5 Detectors): an HCL lexer reads each top-level
// `resource "<type>" "<name>"` block of a module's `.tf` files, grouped by the module's directory (the
// .tf file's own), keyed `resource <type>.<name>`. It skips `#`, `//` and `/* */` comments, quoted strings
// with their `${}` interpolations and `<<EOT`/`<<-EOT` heredocs, so `resource` text in any of them is none,
// nor are data, module, variable, output, locals, provider, terraform, moved, import, removed or check
// blocks, and `.tf.json` and `.tfvars` files are never read. It is pure, linear and never throws, and keeps
// only types, names, paths and lines: never a value. Its accuracy is the sealed `terraform` corpus's,
// judged by the one gate (`build/accuracy.ts`).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { isTerraformPath, readTerraform, readTerraformFile, terraformEntities, terraformKeys } from "../src/analyze/detectors/terraform.ts";
import { type InfraInput, infraEntities, renderInfra } from "./sim/infra.ts";

/** The keys one file's text gives, as a module of its own. */
const keys = (text: string) => terraformKeys({ dir: ".", resources: readTerraformFile(text).resources.map((r) => ({ ...r, path: "main.tf" })) });

const MAIN = `terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

provider "aws" {
  region = var.region
}

resource "aws_vpc" "main" {
  cidr_block = "10.0.0.0/16"
}

resource "aws_subnet" "public" {
  count  = 2
  vpc_id = aws_vpc.main.id
}

module "db" {
  source = "./modules/db"
}
`;
const VARIABLES = `variable "region" {
  default = "us-east-1"
}

resource "aws_internet_gateway" "gw" {
  vpc_id = aws_vpc.main.id
}
`;
const DB = `resource "aws_db_instance" "this" {
  engine = "postgres"
}
`;
const GOLDEN = [
  { path: "infra/main.tf", text: MAIN },
  { path: "infra/variables.tf", text: VARIABLES },
  { path: "infra/modules/db/main.tf", text: DB },
  { path: "infra/terraform.tfvars", text: 'region = "eu-west-1"\n' },
  { path: "infra/extra.tf.json", text: '{"resource": {"aws_eip": {"json": {}}}}\n' },
];

// @req CODE-34
test("a golden root module and its nested module read as their resources, each by type, name, file and line, grouped by the .tf file's directory and never from .tfvars or .tf.json", () => {
  assert.deepEqual(readTerraform(GOLDEN), {
    modules: [
      {
        dir: "infra",
        resources: [
          { type: "aws_vpc", name: "main", path: "infra/main.tf", line: 11 },
          { type: "aws_subnet", name: "public", path: "infra/main.tf", line: 15 },
          { type: "aws_internet_gateway", name: "gw", path: "infra/variables.tf", line: 5 },
        ],
      },
      { dir: "infra/modules/db", resources: [{ type: "aws_db_instance", name: "this", path: "infra/modules/db/main.tf", line: 1 }] },
    ],
  });
  assert.deepEqual(readTerraform(GOLDEN).modules.map(terraformKeys), [["resource aws_vpc.main", "resource aws_subnet.public", "resource aws_internet_gateway.gw"], ["resource aws_db_instance.this"]]);
  assert.deepEqual(readTerraform([...GOLDEN].reverse()), readTerraform(GOLDEN), "the files' order doesn't matter: they are read in path order");
  assert.deepEqual(readTerraform([{ path: "main.tf", text: DB }]).modules, [{ dir: ".", resources: [{ type: "aws_db_instance", name: "this", path: "main.tf", line: 1 }] }], "a file at the root is in module .");
  assert.deepEqual(readTerraform([]), { modules: [] });
});

// @req CODE-34
test("only a .tf file is read: not .tf.json, .tfvars, .tfvars.json, .tftest.hcl, .hcl, an upper-case .TF, or a file Terraform ignores (a name starting with . or #)", () => {
  for (const p of ["main.tf", "infra/main.tf", "a/b/c/x.tf", "override.tf", "infra/x_override.tf", "dir.tf/main.tf"]) assert.equal(isTerraformPath(p), true, p);
  for (const p of ["main.tf.json", "terraform.tfvars", "prod.auto.tfvars", "x.tfvars.json", "x.tftest.hcl", "x.hcl", "MAIN.TF", "main.tf~", "main.tf.bak", ".hidden.tf", "infra/.x.tf", "#main.tf#", "infra/#x.tf", ".tf", "main.tfx", "tf", ""]) assert.equal(isTerraformPath(p), false, p);
  const block = 'resource "aws_eip" "x" {}\n';
  assert.deepEqual(readTerraform(["a.tf.json", "b.tfvars", ".c.tf", "#d.tf", "e.tfvars.json"].map((path) => ({ path, text: block }))), { modules: [] });
});

// @req CODE-34
test("each resource gives the sim's tf-resource entity: eid tf:<module dir>#<type>.<name>, . for the root, as the scenario DSL declares it", () => {
  assert.deepEqual(terraformEntities(readTerraform(GOLDEN)), [
    { id: "tf:infra#aws_vpc.main", kind: "tf-resource", name: "aws_vpc.main" },
    { id: "tf:infra#aws_subnet.public", kind: "tf-resource", name: "aws_subnet.public" },
    { id: "tf:infra#aws_internet_gateway.gw", kind: "tf-resource", name: "aws_internet_gateway.gw" },
    { id: "tf:infra/modules/db#aws_db_instance.this", kind: "tf-resource", name: "aws_db_instance.this" },
  ]);
  const sim: InfraInput = { kind: "terraform", resources: [{ type: "aws_s3_bucket", name: "logs" }, { type: "google_storage_bucket", name: "data-lake" }, { type: "azurerm_resource_group", name: "_main" }], secret: "planted-tf-secret" };
  for (const path of ["infra/prod/main.tf", "main.tf"]) assert.deepEqual(terraformEntities(readTerraform([{ path, text: renderInfra(path, sim) }])), infraEntities(path, sim), `the sim's text at ${path} reads as the sim's entities`);
});

// @req CODE-34
test("lookalike blocks give no resource: data, module, variable, output, locals, provider, terraform, moved (its from), import, removed and check (its scoped data), nor a resource nested in any block", () => {
  const text = `data "aws_ami" "ubuntu" {
  most_recent = true
}
module "vpc" {
  source = "x"
}
variable "name" {}
output "id" {
  value = aws_vpc.real.id
}
locals {
  resource = "aws_instance"
}
provider "aws" {
  region = "us-east-1"
}
terraform {
  backend "s3" {}
}
moved {
  from = aws_instance.old
  to   = aws_vpc.real
}
import {
  to = aws_iam_role.imported
  id = "role"
}
removed {
  from = aws_instance.gone
  lifecycle {
    destroy = false
  }
}
check "health" {
  data "http" "probe" {
    url = "https://example.com"
  }
}
dynamic "resource" {
  resource "aws_instance" "nested" {}
}
resource "aws_vpc" "real" {
  resource "aws_subnet" "inner" {}
  tags = { resource = "x" }
}
`;
  assert.deepEqual(keys(text), ["resource aws_vpc.real"]);
});

// @req CODE-34
test("block shapes: quoted or bare labels, a one-line block, tabs, an inline comment before or between the labels; none when the { is on another line, with one or three labels, a non-literal or invalid label, an upper-case keyword, or not at a line's start", () => {
  const text = `resource aws_instance bare {
}
resource "aws_eip" mixed {}
resource "random_id" "one_line" { byte_length = 8 }
\tresource\t"aws_s3_bucket"\t"tabbed"\t{
}
/* lead */ resource "aws_sqs_queue" "after_comment" {
}
resource /* a */ "aws_sns_topic" /* b */ "between" {
}
resource "aws_lb" "no_space"{
}
resource "aws_lb" "brace_next_line"
{
}
resource "aws_lb" {
}
resource "aws_lb" "a" "b" {
}
resource "aws_lb" "\${var.name}" {
}
resource "aws_\\u006cb" "escaped" {
}
resource "aws_lb" "1starts_with_digit" {
}
resource "aws_lb" "has space" {
}
resource "aws_lb" "" {
}
resource "" "empty_type" {
}
Resource "aws_lb" "upper" {
}
x = 1 resource "aws_lb" "mid_line" {
}
resource = "aws_lb"
resource "aws_lb" "after_attr" {
}
resource
"aws_lb" "label_next_line" {
}
resource "aws_lb" "ok-dash_1" {
}
`;
  assert.deepEqual(keys(text), [
    "resource aws_instance.bare",
    "resource aws_eip.mixed",
    "resource random_id.one_line",
    "resource aws_s3_bucket.tabbed",
    "resource aws_sqs_queue.after_comment",
    "resource aws_sns_topic.between",
    "resource aws_lb.no_space",
    "resource aws_lb.after_attr",
    "resource aws_lb.ok-dash_1",
  ]);
});

// @req CODE-34
test("comments: #, // and /* */ (multi-line, or never closed) hide resource text, and a resource follows a closed comment", () => {
  const text = `# resource "aws_instance" "hash" {}
// resource "aws_instance" "slashes" {}
/* resource "aws_instance" "block" {} */
/*
resource "aws_instance" "multi" {
}
*/
resource "aws_vpc" "after" { # resource "aws_instance" "trailing" {}
  cidr_block = "10.0.0.0/16" // resource "aws_instance" "x" {}
}
/* resource "aws_instance" "unclosed" {
}
resource "aws_vpc" "swallowed" {
}
`;
  assert.deepEqual(keys(text), ["resource aws_vpc.after"]);
  assert.deepEqual(readTerraformFile(text).resources.map((r) => r.line), [8]);
});

// @req CODE-34
test("strings: escapes, ${} and %{} with nested strings and braces, $${ and %%{, and #, //, /*, <<EOT and braces inside are all string; a string left open ends at its line", () => {
  const text = `locals {
  a = "resource \\"aws_instance\\" \\"escaped\\" {"
  b = "\${var.x == "}" ? "{" : "}"}"
  c = "%{ if true }{%{ endif }"
  d = "$\${literal} %%{ literal } {"
  e = "# not a comment // nor this /* nor this"
  f = "<<EOT"
  g = "\${jsonencode({ a = "}", b = { c = "{" } })}"
  h = "\\\\"
}
resource "aws_vpc" "one" {
}
locals {
  open = "never closed {
}
resource "aws_vpc" "two" {
  description = "multi \${
    join(",", ["}", "{"])
  } line"
}
resource "aws_vpc" "three" {
}
`;
  assert.deepEqual(keys(text), ["resource aws_vpc.one", "resource aws_vpc.two", "resource aws_vpc.three"]);
  assert.deepEqual(readTerraformFile(text).resources.map((r) => r.line), [11, 16, 21], "a newline inside an interpolation still counts");
  assert.deepEqual(readTerraformFile('x = "ends in a backslash \\\nresource "aws_vpc" "after_backslash" {\n}\n').resources, [{ type: "aws_vpc", name: "after_backslash", line: 2 }], "a backslash never escapes the newline that ends an open string");
});

// @req CODE-34
test("comments and heredocs inside a ${} or %{} expression are skipped like any others: their braces and quotes never close or open the template, and their lines still count", () => {
  const nestedAfter = (expr: string) => `module "m" {
  a = "${expr}"
  resource "aws_vpc" "nested" {
  }
}
resource "aws_vpc" "after" {
}
`;
  const cases: [string, string][] = [
    ["# comment", "\${ var.x # \" {\n  }"],
    ["// comment", "\${ var.x // \" {\n  }"],
    ["/* */ comment", "%{ if /* } \" { */ true }yes%{ endif }"],
    ["multi-line /* */ comment", "\${\n    /* } {\n       \" { */\n    var.z\n  }"],
    ["heredoc", "\${join(\"\", [<<-EOT\n    } \" {\n    EOT\n  ])}"],
  ];
  for (const [name, expr] of cases) {
    const text = nestedAfter(expr);
    const after = text.split("\n").findIndex((l) => l.includes('"after"')) + 1;
    assert.deepEqual(readTerraformFile(text).resources, [{ type: "aws_vpc", name: "after", line: after }], name);
  }
  assert.deepEqual(readTerraformFile('x = "\${ var.a << 2 }"\nresource "aws_vpc" "after_shift" {\n}\n').resources, [{ type: "aws_vpc", name: "after_shift", line: 2 }], "a << in an expression that opens no heredoc is a shift");
  assert.deepEqual(readTerraformFile('x = "\${ var.a /* never closed }"\nresource "aws_vpc" "swallowed" {\n}\n').resources, [], "a comment never closed in an expression takes the rest");
});

// @req CODE-34
test("heredocs: <<EOT and <<-EOT bodies (braces, quotes, comments and resource text) are skipped to their closing marker, indented or not; one never closed takes the rest; << not followed by a marker and a newline is none", () => {
  const text = `resource "aws_instance" "web" {
  user_data = <<-EOT
    resource "aws_instance" "in_heredoc" {
    "unbalanced { [ (
    # EOT is not the marker here
    EOTX
    EOT
  policy = <<POLICY
{"a": "}"}
/* resource "x" "y" {
POLICY
  nested = base64encode(<<-INNER
    resource "aws_instance" "inner" {
    INNER
  )
}
locals {
  shift = 1 << 2
  not_heredoc = <<EOT not a marker line
  real_heredoc = <<EOT
}
resource "aws_vpc" "swallowed" {
}
EOT
}
resource "aws_vpc" "after" {
}
locals {
  crlf = <<EOT\r
resource "aws_vpc" "crlf_body" {\r
EOT\r
}
resource "aws_vpc" "last" {
  never_closed = <<EOT
}
resource "aws_vpc" "lost" {
}
`;
  assert.deepEqual(keys(text), ["resource aws_instance.web", "resource aws_vpc.after", "resource aws_vpc.last"]);
  assert.deepEqual(readTerraformFile(text).resources.map((r) => r.line), [1, 26, 33]);
});

// @req CODE-34
test("a module's resource named twice (in two files, or twice in one) is read once, from the first file in path order; the same address in two modules is two", () => {
  const block = (name: string) => `resource "aws_vpc" "${name}" {\n}\n`;
  const read = readTerraform([
    { path: "net/b.tf", text: block("main") },
    { path: "net/a.tf", text: block("main") + block("main") + block("other") },
    { path: "app/main.tf", text: block("main") },
  ]);
  assert.deepEqual(
    read.modules.map((m) => [m.dir, m.resources.map((r) => `${r.path}:${r.line} ${r.name}`)]),
    [
      ["app", ["app/main.tf:1 main"]],
      ["net", ["net/a.tf:1 main", "net/a.tf:5 other"]],
    ],
  );
});

// @req CODE-34
test("Unicode: comments, strings and heredocs read as written, a name is any Terraform identifier (Unicode letters, digits, _ and -, not first a digit or -), and names like an object's own properties are only names", () => {
  const text = `\uFEFF# Grüße 🌍: resource "aws_instance" "kommentar" {}
resource "aws_s3_bucket" "café" {
  tags = { "説明" = "resource \\"x\\" \\"y\\" {", emoji = "🚀" }
}
resource "aws_s3_bucket" "日本" {
}
resource "aws_s3_bucket" "__proto__" {
}
resource "aws_s3_bucket" "constructor" {
}
resource "aws_s3_bucket" "hasOwnProperty" {
}
resource "aws_s3_bucket" "-dash" {
}
resource "aws_s3_bucket" "🚀" {
}
resource "aws_s3_bucket" "nb\u00a0sp" {
}
resource aws_s3_bucket ünï {
}
`;
  assert.deepEqual(keys(text), [
    "resource aws_s3_bucket.café",
    "resource aws_s3_bucket.日本",
    "resource aws_s3_bucket.__proto__",
    "resource aws_s3_bucket.constructor",
    "resource aws_s3_bucket.hasOwnProperty",
    "resource aws_s3_bucket.ünï",
  ]);
  const twice = readTerraform([{ path: "m/a.tf", text: 'resource "x_y" "__proto__" {}\nresource "x_y" "__proto__" {}\n' }]);
  assert.equal(twice.modules[0]!.resources.length, 1);
});

// @req CODE-34
test("poisoned input never throws and reads what it can: not a list, not files, not text, binary, lone quotes, comment and heredoc openers, unclosed interpolations, stray closers and huge lines", () => {
  for (const bad of [null, undefined, 42, "main.tf", {}, [null], [42], [{}], [{ path: 1, text: "" }], [{ path: "a.tf", text: 7 }], [{ path: "a.tf" }]]) assert.deepEqual(readTerraform(bad as never), { modules: [] }, JSON.stringify(bad));
  for (const bad of [null, undefined, 42, {}, ["resource"]]) assert.deepEqual(readTerraformFile(bad as never), { resources: [] });
  const garbage = Array.from({ length: 4096 }, (_, i) => String.fromCharCode((i * 7919) % 65536)).join("");
  for (const text of [
    garbage,
    '"',
    '"\\',
    "/*",
    "/",
    "#",
    "<<",
    "<<-",
    "<<EOT",
    "<<EOT\n",
    '"${',
    '"${"',
    '"%{',
    "}}}]]))",
    "resource",
    'resource "a_b"',
    'resource "a_b" "c"',
    "\uD800resource \uDFFF",
    "resource " + "a".repeat(200_000) + ' "b" {}',
    '"' + "${".repeat(5000),
    'resource "a_b" "c" {}\n'.repeat(2000),
  ])
    assert.doesNotThrow(() => terraformEntities(readTerraform([{ path: "a.tf", text }])), JSON.stringify(text.slice(0, 40)));
  assert.deepEqual(keys('}}}\n]])\nresource "a_b" "c" {\n}\n'), ["resource a_b.c"], "stray closers don't go below the top level");
});

// @req CODE-34
test("planted secrets are never kept: a .tfvars file, a variable default, a provider credential, a resource argument, a locals value and a heredoc", () => {
  const secrets = ["tfvars-s3cr3t-value", "var-default-s3cr3t", "provider-cr3dential-s3cr3t", "resource-passw0rd-s3cr3t", "locals-s3cr3t-value", "heredoc-s3cr3t-body", "json-s3cr3t-value"];
  const files = [
    { path: "prod/terraform.tfvars", text: 'db_password = "tfvars-s3cr3t-value"\n' },
    { path: "prod/secrets.auto.tfvars", text: 'resource "aws_x" "tfvars-s3cr3t-value" {}\n' },
    { path: "prod/extra.tf.json", text: '{"resource": {"aws_x": {"y": {"password": "json-s3cr3t-value"}}}}\n' },
    {
      path: "prod/main.tf",
      text: `variable "db_password" {
  type      = string
  default   = "var-default-s3cr3t"
  sensitive = true
}
provider "aws" {
  access_key = "AKIA0000"
  secret_key = "provider-cr3dential-s3cr3t"
}
locals {
  token = "locals-s3cr3t-value"
}
resource "aws_db_instance" "main" {
  username = "app"
  password = "resource-passw0rd-s3cr3t"
  user_data = <<-EOT
    export TOKEN=heredoc-s3cr3t-body
  EOT
}
`,
    },
  ];
  const read = readTerraform(files);
  const out = JSON.stringify([read, read.modules.map(terraformKeys), terraformEntities(read), files.filter((f) => isTerraformPath(f.path)).map((f) => readTerraformFile(f.text))]);
  for (const s of secrets) {
    assert.ok(!out.includes(s), `${s} is not kept`);
    assert.ok(!out.includes(Buffer.from(s).toString("base64")), `${s} is not kept in base64`);
  }
  assert.deepEqual(read.modules.map(terraformKeys), [["resource aws_db_instance.main"]]);
});

/** Steps the reader takes for `text`, from the counter passed in. */
const workOf = (text: string) => {
  const work = { n: 0 };
  readTerraform([{ path: "a.tf", text }], { work });
  return work.n;
};

// @req CODE-34
test("linear work: doubling the input at most doubles the steps, pathological inputs included", () => {
  const corpusFile = readFileSync(join(import.meta.dirname, "corpus", "terraform", "fixtures", "aws", "web-asg", "main.tf"), "utf8");
  const units: [string, (k: number) => string][] = [
    ["golden", (k) => MAIN.repeat(k)],
    ["corpus", (k) => corpusFile.repeat(k)],
    ["many resources", (k) => Array.from({ length: 50 * k }, (_, i) => `resource "aws_vpc" "v${i}" {\n}\n`).join("")],
    ["deep nesting", (k) => "{".repeat(100 * k) + "}".repeat(100 * k)],
    ["unclosed block comments", (k) => "/*".repeat(100 * k)],
    ["comment openers", (k) => "/* x */\n".repeat(50 * k)],
    ["unclosed heredocs", (k) => "x = <<EOT\n".repeat(50 * k)],
    ["heredoc bodies", (k) => "x = <<EOT\n" + 'resource "a_b" "c" {\n'.repeat(50 * k) + "EOT\n"],
    ["unclosed strings", (k) => '"'.repeat(100 * k)],
    ["nested interpolations", (k) => '"' + '${"'.repeat(50 * k)],
    ["interpolation lines", (k) => 'x = "${\n' + "a\n".repeat(100 * k) + '}"\n'],
    ["escapes", (k) => '"' + "\\".repeat(200 * k) + '"'],
    ["long labels", (k) => 'resource "' + "x".repeat(200 * k) + '" "' + "y".repeat(200 * k) + '" {}\n'],
    ["unicode", (k) => "日本語 café 🚀\n".repeat(50 * k)],
  ];
  for (const [what, make] of units) {
    const w1 = workOf(make(20));
    const w2 = workOf(make(40));
    assert.ok(w1 > 0, `${what}: the counter passed in is counted`);
    assert.ok(w2 <= 2.2 * w1, `${what}: ${w1} -> ${w2}`);
    assert.ok(w2 <= 8 * make(40).length, `${what}: ${w2} steps for ${make(40).length} chars`);
  }
});

/** Every file under `dir`, as a `/`-separated path relative to `root`. */
const filesUnder = (root: string, dir: string): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(root, `${dir}/${e.name}`) : [`${dir}/${e.name}`]));

// @req CODE-34
test("the sealed terraform corpus passes the detector gate: recall and precision Wilson 95% lower bounds of at least 0.90 on at least 150 predictions", (t) => {
  const dir = join(import.meta.dirname, "corpus", "terraform");
  const expect = JSON.parse(readFileSync(join(dir, "expect.json"), "utf8")) as CorpusExpect;
  const read = readTerraform(filesUnder(dir, "fixtures").map((path) => ({ path, text: readFileSync(join(dir, path), "utf8") })));
  const fixtures = [...new Set([...expect.positives, ...expect.negatives].map((l) => l.fixture))];
  const found = Object.fromEntries(fixtures.map((f) => [f, terraformKeys(read.modules.find((m) => m.dir === f) ?? { dir: f, resources: [] })]));
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, expect.gate);
  t.diagnostic(`terraform: TP ${score.tp} FP ${score.fp} of ${score.positives} positives; recall lower ${gate.recall.lower?.toFixed(3)}, precision lower ${gate.precision.lower?.toFixed(3)} at n ${gate.precision.n}`);
  for (const [fw, c] of Object.entries(score.byFramework)) t.diagnostic(`${fw}: TP ${c.tp} FP ${c.fp} of ${c.positives}`);
  for (const m of score.missed) t.diagnostic(`missed ${m.fixture}: ${m.key}`);
  for (const m of score.extra) t.diagnostic(`extra ${m.fixture}: ${m.key}`);
  assert.deepEqual(read.modules.map((m) => m.dir).filter((d) => !fixtures.includes(d)), [], "every module read is a fixture");
  assert.equal(expect.gate, "detector");
  assert.deepEqual(gate.reasons, []);
  assert.equal(gate.pass, true);
});
