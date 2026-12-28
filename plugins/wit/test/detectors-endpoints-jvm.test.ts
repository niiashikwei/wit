// The endpoints-jvm family (CODE-18, plan §5 Detectors): Spring endpoints read from Java and Kotlin
// without running anything. A class annotated @RestController or @Controller is a controller; each
// method in its body with a mapping annotation (@GetMapping, @PostMapping, @PutMapping, @DeleteMapping,
// @PatchMapping, @RequestMapping) gives one endpoint per resolved path and method, keyed
// `<METHOD> <resolved path>`, with its handler `Class.method`. Feign and HTTP-interface clients,
// RestTemplate, WebClient and MockMvc calls, comments, strings and mappings on classes that are no
// controller give none. The detector is pure, linear and never throws, and keeps only methods, route
// templates and handler names. Its accuracy is the sealed `endpoints-jvm` corpus's, judged by the one
// gate (`build/accuracy.ts`).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { scanSource } from "../src/analyze/code/scan.ts";
import { jvmEndpoints } from "../src/analyze/detectors/endpoints-jvm.ts";

const keys = (file: string, ...l: string[]) => jvmEndpoints(file, l.join("\n") + "\n").map((e) => e.key);
const java = (...l: string[]) => keys("A.java", ...l);
const kotlin = (...l: string[]) => keys("A.kt", ...l);
const CORPUS = join(import.meta.dirname, "corpus", "endpoints-jvm");

/** Every fixture of the sealed corpus, by its path relative to the corpus folder. */
function fixtures(): [string, string][] {
  const out: [string, string][] = [];
  const walk = (rel: string): void => {
    for (const name of readdirSync(join(CORPUS, rel)).sort()) {
      const path = `${rel}/${name}`;
      if (statSync(join(CORPUS, path)).isDirectory()) walk(path);
      else out.push([path, readFileSync(join(CORPUS, path), "utf8")]);
    }
  };
  walk("fixtures");
  return out;
}

// ---- golden Java and Kotlin -----------------------------------------------------------------------

// @req CODE-18
test("Java: each shortcut and @RequestMapping gives its method, and paths join under the class's prefix", () => {
  assert.deepEqual(
    java(
      "import static org.springframework.web.bind.annotation.RequestMethod.*;",
      "@RestController",
      '@RequestMapping("/api")',
      "public class A {",
      "  @GetMapping public List<X> list() { return null; }",
      '  @PostMapping("/x") X create() { return null; }',
      '  @PutMapping(value = "/x/{id}") X put() { return null; }',
      '  @DeleteMapping(path = "x/{id}") void del() {}',
      '  @PatchMapping({"/x/{id}", "/y/{id}"}) X patch() { return null; }',
      '  @RequestMapping(value = "/r", method = RequestMethod.GET) X r() { return null; }',
      '  @RequestMapping(path = {"/s"}, method = {RequestMethod.POST, RequestMethod.PUT}) X s() { return null; }',
      '  @RequestMapping(value = "/t", method = DELETE) X t() { return null; }',
      '  @RequestMapping(value = "/o", method = { OPTIONS, TRACE, HEAD }) X o() { return null; }',
      '  @RequestMapping("/any") X any() { return null; }',
      String.raw`  @GetMapping("/{id:\\d+}/{rest:[a-z]{2,3}}/{plain}") X rx() { return null; }`,
      '  @GetMapping("/") X slash() { return null; }',
      '  @GetMapping("") X empty() { return null; }',
      '  @GetMapping(value = "/search", params = "q", produces = MediaType.APPLICATION_JSON_VALUE, name = "find") X q() { return null; }',
      "}",
    ),
    [
      "GET /api", "POST /api/x", "PUT /api/x/{id}", "DELETE /api/x/{id}", "PATCH /api/x/{id}", "PATCH /api/y/{id}", "GET /api/r",
      "POST /api/s", "PUT /api/s", "DELETE /api/t", "OPTIONS /api/o", "TRACE /api/o", "HEAD /api/o", "ANY /api/any",
      "GET /api/{id}/{rest}/{plain}", "GET /api/", "GET /api", "GET /api/search",
    ],
  );
});

// @req CODE-18
test("Java: a class-level path array multiplies, a qualified or missing class mapping works, and leading slashes are added", () => {
  assert.deepEqual(
    java(
      "@org.springframework.web.bind.annotation.RestController",
      '@RequestMapping(value = {"/v1", "v2/"}, produces = "application/json")',
      "public final class B {",
      '  @GetMapping("/a") String a() { return ""; }',
      '  @GetMapping("b") String b() { return ""; }',
      "}",
      "@Controller class C {",
      "  @GetMapping String root() { return \"\"; }",
      '  @GetMapping("x") @ResponseBody String x() { return ""; }',
      '  @GetMapping(value = {}) String none() { return ""; }',
      "}",
      '@Controller @RequestMapping("/") class D { @GetMapping("/d") String d() { return ""; } @GetMapping String root() { return ""; } }',
    ),
    ["GET /v1/a", "GET /v2/a", "GET /v1/b", "GET /v2/b", "GET /", "GET /x", "GET /", "GET /d", "GET /"],
  );
});

// @req CODE-18
test("a method-level method is added to a class-level one, an empty method list is no restriction, and one that names no method maps nothing", () => {
  assert.deepEqual(
    java(
      '@RestController @RequestMapping(value = "/r", method = RequestMethod.GET)',
      "class U {",
      '  @RequestMapping("/a") void a() {}',
      '  @PostMapping("/b") void b() {}',
      '  @RequestMapping(value = "/c", method = {RequestMethod.GET, RequestMethod.HEAD}) void c() {}',
      "}",
      '@RestController @RequestMapping("/n")',
      "class N {",
      '  @RequestMapping(value = "/unknown", method = RequestMethod.FETCH) void u() {}',
      '  @RequestMapping(value = "/computed", method = METHODS) void m() {}',
      '  @RequestMapping(value = "/empty", method = {}) void e() {}',
      '  @RequestMapping(value = "/odd", method = "GET") void o() {}',
      '  @RequestMapping(value = "/mixed", method = {RequestMethod.PUT, SOMETHING}) void x() {}',
      "}",
    ),
    ["GET /r/a", "GET /r/b", "POST /r/b", "GET /r/c", "HEAD /r/c", "ANY /n/empty", "PUT /n/mixed"],
  );
});

// @req CODE-18
test("Kotlin: positional varargs, [...] and arrayOf(...) arrays, expression bodies, and classes inside the controller", () => {
  assert.deepEqual(
    kotlin(
      "@RestController",
      '@RequestMapping("/k", "/kk")',
      "class K(private val s: S) {",
      "    @GetMapping fun all() = s.all()",
      '    @GetMapping("/a", "/b") suspend fun ab(): List<X> = s.ab()',
      '    @PostMapping(value = ["/c"], consumes = ["application/json"]) fun c(@RequestBody x: X) = x',
      '    @RequestMapping(path = arrayOf("/d"), method = arrayOf(RequestMethod.PUT, RequestMethod.PATCH)) fun d() {}',
      '    @RequestMapping("/e", method = [RequestMethod.DELETE]) fun e() {}',
      "    data class Dto(val a: Int)",
      '    @GetMapping("/after") fun after() = Dto(1)',
      '    companion object { const val X = "/x" }',
      "    @GetMapping(X) fun x() = Unit",
      "}",
    ),
    [
      "GET /k", "GET /kk", "GET /k/a", "GET /k/b", "GET /kk/a", "GET /kk/b", "POST /k/c", "POST /kk/c", "PUT /k/d", "PATCH /k/d",
      "PUT /kk/d", "PATCH /kk/d", "DELETE /k/e", "DELETE /kk/e", "GET /k/after", "GET /kk/after", "GET /k/x", "GET /kk/x",
    ],
  );
  assert.deepEqual(keys("build.gradle.kts", "@RestController class G { @GetMapping(\"/kts\") fun g() = 1 }"), ["GET /kts"]);
  assert.deepEqual(keys("Upper.JAVA", "@RestController class G { @GetMapping(\"/upper\") void g() {} }"), ["GET /upper"]);
});

// @req CODE-18
test("each endpoint names its handler as Class.method, and only methods, templates and handlers are kept", () => {
  const found = jvmEndpoints(
    "H.kt",
    [
      '@RestController @RequestMapping("/h")',
      "class H {",
      '  @GetMapping("/a") fun <T> `tick tock`(): T = TODO()',
      '  @GetMapping("/b") fun String.ext(): String = this',
      '  @PostMapping("/c")',
      "  @ResponseBody",
      "  suspend fun post(@RequestBody body: Body) = body",
      '  @GetMapping("/d") val notAFunction = 1',
      "}",
    ].join("\n"),
  );
  assert.deepEqual(found, [
    { method: "GET", path: "/h/a", key: "GET /h/a", handler: "H.tick tock" },
    { method: "GET", path: "/h/b", key: "GET /h/b", handler: "H.ext" },
    { method: "POST", path: "/h/c", key: "POST /h/c", handler: "H.post" },
    { method: "GET", path: "/h/d", key: "GET /h/d", handler: "H" },
  ]);
  const javaFound = jvmEndpoints("J.java", '@RestController class J { @GetMapping("/g") public <T> ResponseEntity<Map<String, List<T>>> generic() { return null; } }');
  assert.deepEqual(javaFound, [{ method: "GET", path: "/g", key: "GET /g", handler: "J.generic" }]);
});

// ---- constants ------------------------------------------------------------------------------------

// @req CODE-18
test("Java string constants in the same file are resolved, through + and qualified names, and an unresolved path is dropped alone", () => {
  assert.deepEqual(
    java(
      "@RestController",
      "@RequestMapping(Paths.BASE)",
      "class P {",
      '  static final String ONE = "/one";',
      '  private static final String TWO = ONE + "/two";',
      "  @GetMapping(ONE) void one() {}",
      "  @GetMapping(TWO) void two() {}",
      '  @GetMapping(Paths.DEEP + "/x") void deep() {}',
      '  @GetMapping({UNKNOWN, "/known"}) void partly() {}',
      "  @GetMapping(UNKNOWN) void unknown() {}",
      "  @GetMapping(LOOP) void loop() {}",
      "  @GetMapping(CALL) void call() {}",
      "  @GetMapping(SAME) void same() {}",
      "  @GetMapping(CLASH) void clash() {}",
      '  @GetMapping("/a" + ) void dangling() {}',
      '  @GetMapping(("/paren")) void paren() {}',
      "  @GetMapping(TEXT) void text() {}",
      "  @GetMapping(CHAR) void chr() {}",
      '  @GetMapping({("/nested"), "/flat"}) void nested() {}',
      "}",
      "final class Paths {",
      '  static final String BASE = "/base";',
      '  static final String DEEP = BASE + "/deep";',
      '  static final String LOOP = LOOP2 + "/a";',
      '  static final String LOOP2 = LOOP + "/b";',
      '  static final String CALL = String.valueOf("/c");',
      '  static final String SAME = "/same";',
      '  static final String CLASH = "/one-clash";',
      '  static final String TEXT = """',
      "      /text",
      '      """;',
      "  static final String CHAR = 'c' + \"\";",
      "}",
      "final class Again {",
      '  static final String SAME = "/same";',
      '  static final String CLASH = "/other-clash";',
      "  static final String;",
      "  static final String NOTHING =",
      "}",
    ),
    ["GET /base/one", "GET /base/one/two", "GET /base/base/deep/x", "GET /base/known", "GET /base/same", "GET /base/flat"],
  );
});

// @req CODE-18
test("Java constants are static final fields or interface fields: a local or a mutable field of the same name neither resolves nor shadows one", () => {
  assert.deepEqual(
    java(
      "@RestController",
      "class P {",
      '  static final String P = "/x";',
      '  void f() { String P = "/y"; }',
      '  private static String MUTABLE = "/mutable";',
      '  final String FIELD = "/field";',
      "  @GetMapping(P) void p() {}",
      "  @GetMapping(MUTABLE) void mutable() {}",
      "  @GetMapping(FIELD) void field() {}",
      "  @GetMapping(Api.ROOT) void root() {}",
      "  @GetMapping(Api.DEFAULTED) void defaulted() {}",
      "  @GetMapping(Api.ANON) void anon() {}",
      "  @GetMapping(Ann.VALUE) void ann() {}",
      "}",
      "public interface Api {",
      '  String ROOT = "/root";',
      '  default String g() { String DEFAULTED = "/local"; return DEFAULTED; }',
      '  Runnable R = new Runnable() { public void run() { String ANON = "/anon"; } };',
      "}",
      '@interface Ann { String VALUE = "/ann"; }',
      "}",
    ),
    ["GET /x", "GET /root", "GET /ann"],
  );
});

// @req CODE-18
test("Kotlin const vals are resolved, through $NAME and ${NAME} templates and +, and an escaped $ is literal", () => {
  assert.deepEqual(
    kotlin(
      'private const val ROOT = "/root"',
      "object Routes {",
      '    const val ITEMS = "$ROOT/items"',
      '    const val ONE: String = "${ITEMS}/{id}"',
      '    const val BAD = "${ROOT.lowercase()}/x"',
      '    const val PRICE = ITEMS + "/price"',
      '    const val DOLLAR = "/cost$"',
      '    const val SPACE = "/a$ b"',
      "}",
      "@RestController",
      "class R {",
      "    @GetMapping(Routes.ITEMS) fun items() = 1",
      "    @GetMapping(Routes.ONE) fun one() = 1",
      "    @GetMapping(Routes.BAD) fun bad() = 1",
      '    @GetMapping("$ROOT/inline") fun inline() = 1',
      '    @GetMapping("\\$ROOT/escaped") fun escaped() = 1',
      "    @GetMapping(Routes.PRICE) fun price() = 1",
      '    @GetMapping("$MISSING/x") fun missing() = 1',
      "    @GetMapping(Routes.DOLLAR, Routes.SPACE) fun dollar() = 1",
      '    @GetMapping("""/raw""") fun raw() = 1',
      "}",
    ),
    ["GET /root/items", "GET /root/items/{id}", "GET /root/inline", "GET /$ROOT/escaped", "GET /root/items/price", "GET /cost$", "GET /a$ b"],
  );
});

// ---- what is no endpoint --------------------------------------------------------------------------

// @req CODE-18
test("nested classes: an inner controller has its own prefix, and nested non-controllers, interfaces, enums and anonymous classes map nothing", () => {
  const found = jvmEndpoints(
    "O.java",
    [
      '@RestController @RequestMapping("/outer")',
      "class O {",
      '  @GetMapping("/a") void a() {}',
      '  @RestController @RequestMapping("/inner") static class I { @GetMapping("/b") void b() {} }',
      '  static class H { @GetMapping("/h") void h() {} }',
      '  interface Q { @GetMapping("/q") void q(); }',
      '  enum E { A, B; @GetMapping("/e") void e() {} }',
      '  record Rec(int n) { @GetMapping("/rec") void r() {} }',
      '  void anon() { Runnable r = new Runnable() { @GetMapping("/anon") public void run() {} }; record Local(int x) {} }',
      '  void lambda() { list.forEach(x -> { if (x) { return; } }); Object o = O.class; String record = "r"; record.length(); }',
      '  @GetMapping("/c") void c() {}',
      "}",
    ].join("\n"),
  );
  assert.deepEqual(found.map((e) => `${e.key} ${e.handler}`), ["GET /outer/a O.a", "GET /inner/b I.b", "GET /outer/c O.c"]);
  assert.deepEqual(
    kotlin(
      '@GetMapping("/top") fun top() = 1',
      "class Bodiless(val x: Int)",
      '@GetMapping("/after-bodiless") fun after() = 1',
      "@RestController class R2 {",
      '    val listener = object : Runnable { @GetMapping("/anon") override fun run() {} }',
      "    enum class Color { RED; @GetMapping(\"/enum\") fun e() = 1 }",
      "    annotation class Marker(val v: String)",
      "    class Holder(val x: Int = object : Any() {}.hashCode())",
      '    @GetMapping("/ok") fun ok() = 1',
      "    fun f() = R2::class",
      "}",
      "class Semi(val x: Int);",
      '@GetMapping("/after-semi") fun afterSemi() = 1',
    ),
    ["GET /ok"],
  );
});

// @req CODE-18
test("lookalikes map nothing: clients, calls, non-controller classes, meta-annotations, comments and strings", () => {
  assert.deepEqual(
    java(
      '@FeignClient("x") interface F { @GetMapping("/f") String f(); }',
      '@Service @RequestMapping("/svc") class Svc { @GetMapping("/s") void s() { rest.getForObject("/r", String.class); } }',
      '@Component class Comp { @PostMapping("/c") void c() {} }',
      '@ControllerAdvice @RequestMapping("/adv") class Adv { @GetMapping("/a") void a() {} }',
      '@RestControllerAdvice class Adv2 { @GetMapping("/a2") void a() {} }',
      '@RequestMapping(method = RequestMethod.GET) @Retention(RUNTIME) public @interface Meta { @AliasFor(annotation = RequestMapping.class) String[] value() default {}; }',
      '@HttpExchange("/h") interface Hx { @GetExchange("/g") String g(); }',
      '@io.micronaut.http.annotation.Controller("/m") class Mn { @Get("/m") String m() { return ""; } }',
      '@Path("/jax") class Jax { @GET @Path("/{id}") String get() { return ""; } }',
      '// @RestController class Commented { @GetMapping("/c") void c() {} }',
      '/* @RestController class Block { @GetMapping("/b") void b() {} } */',
      'class Strings { String s = "@RestController class S { @GetMapping(\\"/s\\") void s() {} }"; String t = """',
      "  @RestController",
      '  class T { @GetMapping("/t") void t() {} }',
      '  """; char at = \'@\'; }',
      '@RestController class Real { Class<?> c = Real.class; @GetMapping("/real") void real() { mockMvc.perform(get("/mock")); } }',
      '@RestController class Odd { @ void bare() {} @[ @GetMapping("/z") void z() {} @',
    ),
    ["GET /real", "GET /z"],
  );
  assert.deepEqual(
    kotlin(
      '@file:JvmName("Routes")',
      '/* /* @RestController */ class X { @GetMapping("/nested") fun n() = 1 } */',
      'val s = """@RestController class Raw { @GetMapping("/raw") fun r() = 1 }"""',
      'fun t(p: String) = "@GetMapping(\\"${p}\\")"',
      '@WebMvcTest(Real::class) class T { fun t() { mockMvc.get("/x") } }',
      '@field:JsonProperty("x") @RestController class Real { @get:GetMapping("/getter") val g = 1; @GetMapping("/real") fun real() = Real::class }',
      '@[RestController GetMapping] class Multi { @GetMapping("/multi") fun m() = 1 }',
    ),
    ["GET /getter", "GET /real"],
  );
  assert.deepEqual(keys("A.ts", '@RestController class A { @GetMapping("/x") f() {} }'), []);
  assert.deepEqual(keys("Makefile", "@RestController class A {}"), []);
  assert.deepEqual(jvmEndpoints("A.java", undefined as unknown as string), []);
  assert.deepEqual(jvmEndpoints("A.java", ""), []);
});

// ---- hostile inputs -------------------------------------------------------------------------------

// @req CODE-18
test("poisoned and Unicode inputs: prototype names, escapes, control and bidi characters are text, and nothing throws", () => {
  assert.deepEqual(
    java(
      '@RestController @RequestMapping("/__proto__")',
      "class constructor {",
      '  static final String __proto__ = "/p";',
      '  static final String toString = "/ts";',
      "  @GetMapping(__proto__) void a() {}",
      "  @GetMapping(toString) void t() {}",
      '  @GetMapping("/\u202eevil/{id}") void b() {}',
      String.raw`  @GetMapping("/nul\0/\u0007/\uuu00e9/\101\7\477/\b\t\n\f\r\s\"\'\\\q") void c() {}`,
      '  @GetMapping("/用户/🚀") void 用户() {}',
      String.raw`  @GetMapping("/bad\u12/\uZZZZ") void bad() {}`,
      "}",
    ),
    [
      "GET /__proto__/p", "GET /__proto__/ts", "GET /__proto__/\u202eevil/{id}",
      "GET /__proto__/nul\0/\u0007/é/A\x07\x277/\b\t\n\f\r \"'\\q", "GET /__proto__/用户/🚀", "GET /__proto__/badu12/uZZZZ",
    ],
  );
  assert.equal(({} as Record<string, unknown>).p, undefined);
  // Unterminated strings, annotations and classes: what was read before the fault is kept.
  assert.deepEqual(java('@RestController class A { @GetMapping("/x") void x() {', '@GetMapping("/open'), ["GET /x"]);
  assert.deepEqual(java('@RestController class A { @GetMapping("/x"'), []);
  assert.deepEqual(java("}}}} @RestController class A { @GetMapping void x() {} }"), ["GET /"]);
  assert.deepEqual(java('@RestController class A { @GetMapping(value = "/x" void x() {} }'), []);
  // A Kotlin template that never closes before the end of the text resolves to nothing.
  assert.deepEqual(jvmEndpoints("A.kt", '@RestController class A { @GetMapping(X) fun x() = 1 }\nconst val X = "${abc"'), []);

  // Random damage to real fixtures, and random bytes: the detector always answers.
  const corpus = fixtures();
  let seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const alphabet = ' \n\t@(){}[],;:="\'`$\\/+.*#<>\u00e9\ud83d\u202e';
  for (let n = 0; n < 300; n++) {
    const [path, text] = corpus[Math.floor(rnd() * corpus.length)]!;
    const at = Math.floor(rnd() * text.length);
    const cut = text.slice(at, at + Math.floor(rnd() * 600));
    const noise = Array.from({ length: 60 }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    for (const t of [cut, noise, cut + noise, noise + cut, text.slice(0, at) + noise + text.slice(at)]) {
      for (const e of jvmEndpoints(path, t)) assert.equal(e.key, `${e.method} ${e.path}`);
    }
  }
});

// @req CODE-18
test("only methods, route templates and handler names are kept: a planted secret anywhere is never returned", () => {
  const secrets = ["hunter2", "sk_live_51Hx", "AKIAIOSFODNN7EXAMPLE", "ghp_planted", "eyJhbGciOi", "xoxb-planted"];
  const javaOut = jvmEndpoints(
    "S.java",
    [
      '@RestController @RequestMapping("${api.base:https://admin:hunter2@api.example.com}/v1")',
      'class Hidden { @GetMapping("/h") String h() { return ""; } }',
      "@RestController",
      "class S {",
      '  @Value("${db.password:hunter2}") String pw;',
      '  static final String KEY = "sk_live_51Hx";',
      '  @GetMapping(value = "/keys", headers = "X-Api-Key=sk_live_51Hx", params = "token=AKIAIOSFODNN7EXAMPLE", produces = "ghp_planted/json") String keys() { return KEY; }',
      '  @GetMapping("https://admin:hunter2@evil.example.com/x") String url() { return ""; }',
      '  @GetMapping("/q?token=hunter2") String q() { return ""; }',
      '  @GetMapping("/frag#hunter2") String f() { return ""; }',
      '  @GetMapping("${secret.path:/hunter2}") String p() { return ""; }',
      '  @GetMapping(name = "eyJhbGciOi") String named() { return ""; }',
      '  // @GetMapping("/xoxb-planted")',
      "}",
    ].join("\n"),
  );
  assert.deepEqual(javaOut, [
    { method: "GET", path: "/keys", key: "GET /keys", handler: "S.keys" },
    { method: "GET", path: "/", key: "GET /", handler: "S.named" },
  ]);
  const kotlinOut = jvmEndpoints(
    "S.kt",
    [
      'const val TOKEN = "xoxb-planted"',
      "@RestController",
      "class S {",
      '  @Value("\\${db.password:hunter2}") lateinit var pw: String',
      '  @GetMapping("/keys", headers = ["X-Api-Key=$TOKEN"]) fun keys() = TOKEN',
      '  @GetMapping("\\${secret.path:/hunter2}") fun p() = 1',
      '  @GetMapping("http://u:hunter2@h/x") fun u() = 1',
      "}",
    ].join("\n"),
  );
  assert.deepEqual(kotlinOut, [{ method: "GET", path: "/keys", key: "GET /keys", handler: "S.keys" }]);
  const all = JSON.stringify([javaOut, kotlinOut]);
  for (const s of secrets) assert.ok(!all.includes(s), s);
});

// ---- linear work ----------------------------------------------------------------------------------

// @req CODE-18
test("linear work: doubling the input at most doubles the detector's steps, pathological inputs included", () => {
  const units: [string, (k: number) => string][] = [
    ["A.java", (k) => Array.from({ length: 20 * k }, (_, i) => `@RestController @RequestMapping("/a${i}") class A${i} { @GetMapping("/b") void b() {} }\n`).join("")],
    ["A.java", (k) => "@RestController class A {\n" + '  @GetMapping("/p") @ResponseBody public String p(@PathVariable String x) { return x; }\n'.repeat(30 * k) + "}\n"],
    ["A.java", (k) => "@RestController @RequestMapping({" + '"/c",'.repeat(40 * k) + "}) class A {\n" + '  @GetMapping({"/m", "/n"}) void m() {}\n'.repeat(40 * k) + "}\n"],
    ["A.java", (k) => 'static final String A0 = "/x";\n' + Array.from({ length: 40 * k }, (_, i) => `static final String A${i + 1} = A${i} + A${i};\n`).join("") + `@RestController class C { @GetMapping(A${40 * k}) void c() {} }\n`],
    ["A.java", (k) => 'static final String A0 = "/x";\n' + Array.from({ length: 60 * k }, (_, i) => `static final String A${i + 1} = A${i} + "/y";\n`).join("") + `@RestController class C { @GetMapping(A${60 * k}) void c() {} }\n`],
    ["A.java", (k) => "@RestController class A { @GetMapping(" + "(".repeat(200 * k) + '"/x"' + ")".repeat(200 * k) + ") void x() {} }"],
    ["A.java", (k) => "@A ".repeat(200 * k) + "@RestController class A {}"],
    ["A.java", (k) => "{".repeat(200 * k) + "}".repeat(200 * k)],
    ["A.java", (k) => "@RestController class A { @GetMapping(method = {" + "RequestMethod.GET, ".repeat(100 * k) + '}, value = "/v") void v() {} }'],
    ["A.kt", (k) => "class C(val x: Int)\n".repeat(50 * k) + '@RestController class R { @GetMapping("/r") fun r() = 1 }'],
    ["A.kt", (k) => 'const val A = "/a"\n@RestController class R { @GetMapping("' + "$A".repeat(100 * k) + '") fun r() = 1 }'],
    ["A.kt", (k) => "@RestController class R {\n" + '    @GetMapping("/a", "/b") suspend fun ab(): List<X> = s.ab()\n'.repeat(30 * k) + "}\n"],
    ["A.kt", (k) => '"' + "${".repeat(100 * k)],
  ];
  for (const [file, make] of units) {
    const w = (text: string) => {
      const work = { n: 0 };
      jvmEndpoints(file, text, work);
      return work.n;
    };
    const w1 = w(make(20));
    const w2 = w(make(40));
    assert.ok(w2 <= 2.2 * w1, `${file}: ${w1} -> ${w2} for ${make(1).slice(0, 40)}`);
    assert.ok(w2 <= 12 * make(40).length, `${file}: ${w2} steps for ${make(40).length} characters`);
  }
});

// @req CODE-18
test("a long path that can't be a route is charged on every join, so many methods under it stop at the text cap instead of costing its length times their number", () => {
  const methods = 2000;
  const text =
    `@RestController @RequestMapping({"/${"a".repeat(10_000)}?", "/ok"}) class A {\n` +
    Array.from({ length: methods }, (_, i) => `  @GetMapping("/m${i}") void m${i}() {}\n`).join("") +
    "}\n";
  const work = { n: 0 };
  const found = jvmEndpoints("A.java", text, work).map((e) => e.key);
  assert.deepEqual(found.slice(0, 2), ["GET /ok/m0", "GET /ok/m1"]);
  assert.ok(found.length < methods / 10, `${found.length} endpoints under a path the cap should stop`);
  assert.ok(work.n <= 12 * text.length, `${work.n} steps for ${text.length} characters`);
});

// @req CODE-18
test("on real controllers the detector's work stays within 1.3 times the code scan's for the same file", () => {
  for (const [path, text] of fixtures()) {
    const mine = { n: 0 };
    const scan = { n: 0 };
    jvmEndpoints(path, text, mine);
    scanSource(path, text, { work: scan });
    assert.ok(mine.n <= 1.3 * scan.n, `${path}: ${mine.n} steps against the scan's ${scan.n}`);
  }
});

// ---- the held-out gate ----------------------------------------------------------------------------

// @req CODE-18
test("the sealed endpoints-jvm corpus passes the detector gate", () => {
  const expect = JSON.parse(readFileSync(join(CORPUS, "expect.json"), "utf8")) as CorpusExpect;
  const found: Record<string, string[]> = {};
  for (const [path, text] of fixtures()) found[path] = jvmEndpoints(path, text).map((e) => e.key);
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, expect.gate);
  const report = `TP ${score.tp} of ${score.positives}, FP ${score.fp}; recall lower ${gate.recall.lower?.toFixed(3)}, precision lower ${gate.precision.lower?.toFixed(3)}; missed ${JSON.stringify(score.missed)}; extra ${JSON.stringify(score.extra)}`;
  console.log(`endpoints-jvm gate: ${report}`);
  assert.ok(gate.pass, `${gate.reasons.join("; ")}: ${report}`);
});
