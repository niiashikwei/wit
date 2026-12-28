// The endpoints-go family (CODE-20, plan §5 Detectors): gin and net/http endpoints read from Go without
// running anything, one file at a time. Routers are gin engines and groups and net/http muxes, by
// constructor or by declared type; routes are gin's verb methods, Any, Handle and Match, and a mux's
// HandleFunc and Handle with Go 1.22 method and host patterns. Prefixes come from groups, from
// functions in the same file that are handed a router, and from StripPrefix mounts. Each endpoint is
// keyed `<METHOD> <resolved path>` with its handler's name. Client calls, httptest requests, comments,
// strings, test files and verb-named methods on things that are no router give none. The detector is
// pure, linear and never throws, and keeps only methods, route templates and handler names. Its
// accuracy is the sealed `endpoints-go` corpus's, judged by the one gate (`build/accuracy.ts`).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { scanSource } from "../src/analyze/code/scan.ts";
import { goEndpoints } from "../src/analyze/detectors/endpoints-go.ts";

const IMPORTS = 'import (\n\t"net/http"\n\n\t"github.com/gin-gonic/gin"\n)\n';
const keys = (file: string, ...l: string[]) => goEndpoints(file, l.join("\n") + "\n").map((e) => e.key);
const go = (...l: string[]) => keys("main.go", "package main", IMPORTS, ...l);
const CORPUS = join(import.meta.dirname, "corpus", "endpoints-go");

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

// ---- golden gin and net/http ----------------------------------------------------------------------

// @req CODE-20
test("gin: each verb, Any, Handle and Match give their methods, groups prefix, chains carry the router, and paths join as gin joins them", () => {
  assert.deepEqual(
    go(
      "func main() {",
      "\tr := gin.Default()",
      '\tr.GET("/a", h)',
      '\tr.POST("/a", h)',
      '\tr.PUT("/a/:id", h)',
      '\tr.PATCH("/a/:id", h)',
      '\tr.DELETE("/a/:id", h)',
      '\tr.HEAD("/a", h)',
      '\tr.OPTIONS("/a", h)',
      '\tr.Any("/files/*path", h)',
      '\tr.Handle("GET", "/handled", h)',
      '\tr.Handle(http.MethodPost, "/handled", h)',
      '\tr.Match([]string{"GET", http.MethodPut}, "/matched", h)',
      '\tr.GET("", h)',
      '\tr.GET("no-slash", h)',
      '\tg := r.Group("/g")',
      '\tg.GET("", h)',
      '\tg.GET("/", h)',
      '\tg.GET("x/", h)',
      '\tg.Group("v1/").GET("y", h).POST("//z//", h)',
      '\tr.Group("/u", mw).Use(mw).GET("/:a/:b/*c", h)',
      "\tr.Group(\"/multi\").",
      '\t\tGET("/line", h)',
      "}",
    ),
    [
      "GET /a", "POST /a", "PUT /a/{id}", "PATCH /a/{id}", "DELETE /a/{id}", "HEAD /a", "OPTIONS /a", "ANY /files/{path}", "GET /handled", "POST /handled",
      "GET /matched", "PUT /matched", "GET /", "GET /no-slash", "GET /g", "GET /g/", "GET /g/x/", "GET /g/v1/y", "POST /g/v1/z/", "GET /u/{a}/{b}/{c}",
      "GET /multi/line",
    ],
  );
});

// @req CODE-20
test("gin: a method must be an upper-case token, Match keeps the methods it can read, and an empty or unreadable list maps nothing", () => {
  assert.deepEqual(
    go(
      "func main() {",
      "\tr := gin.New()",
      '\tr.Handle("get", "/lower", h)',
      '\tr.Handle(method, "/var", h)',
      '\tr.Handle("PURGE", "/purge", h)',
      '\tr.Handle("GET")',
      '\tr.Match([]string{}, "/none", h)',
      '\tr.Match(methods, "/var", h)',
      '\tr.Match([]string{"GET", verb, "x"}, "/partial", h)',
      '\tr.Match([]string{http.MethodDelete, http.MethodOptions, http.MethodTrace, http.MethodConnect, http.MethodHead, http.MethodPatch, http.MethodBogus}, "/all", h)',
      '\tr.GET()',
      "}",
    ),
    ["PURGE /purge", "GET /partial", "DELETE /all", "OPTIONS /all", "TRACE /all", "CONNECT /all", "HEAD /all", "PATCH /all"],
  );
});

// @req CODE-20
test("net/http: the default mux and a mux by constructor, literal, var or DefaultServeMux, with Go 1.22 method and host patterns", () => {
  assert.deepEqual(
    go(
      "func main() {",
      '\thttp.HandleFunc("/a", h)',
      '\thttp.Handle("/b/", h)',
      "\tmux := http.NewServeMux()",
      '\tmux.HandleFunc("GET /c/{id}", h)',
      '\tmux.HandleFunc("POST\\t /c", h)',
      '\tmux.HandleFunc("DELETE host.example.com/c/{id}", h)',
      '\tmux.HandleFunc("GET /d/{rest...}", h)',
      '\tmux.HandleFunc("GET /{$}", h)',
      '\tmux.HandleFunc("GET /e/{$}", h)',
      '\tmux.HandleFunc("PURGE /cache", h)',
      '\tmux.HandleFunc("get /lower", h)',
      '\tmux.HandleFunc("example.com", h)',
      '\tmux.HandleFunc("GET", h)',
      '\tmux.HandleFunc("", h)',
      '\tmux.HandleFunc(pattern, h)',
      "\tm2 := &http.ServeMux{}",
      '\tm2.Handle("/m2", h)',
      "\tvar m3 http.ServeMux",
      '\tm3.HandleFunc("/m3", h)',
      '\thttp.DefaultServeMux.HandleFunc("/default", h)',
      '\tmux.GET("/not-gin", h)',
      '\tmux.HandleFunc("/no-handler")',
      "}",
    ),
    ["ANY /a", "ANY /b/", "GET /c/{id}", "POST /c", "DELETE /c/{id}", "GET /d/{rest}", "GET /", "GET /e/", "PURGE /cache", "ANY /m2", "ANY /m3", "ANY /default", "ANY /no-handler"],
  );
});

// @req CODE-20
test("each endpoint names its handler when it is a name, and only methods, templates and handlers are kept", () => {
  const found = goEndpoints(
    "main.go",
    [
      IMPORTS,
      "func main() {",
      "\tr := gin.New()",
      '\tr.GET("/a", handlers.List)',
      '\tr.GET("/b", list)',
      '\tr.GET("/c", func(c *gin.Context) {})',
      '\tr.GET("/d", mw, h.Get)',
      '\tr.GET("/e", h.Wrap(x))',
      '\tr.GET("/f")',
      "\tmux := http.NewServeMux()",
      '\tmux.HandleFunc("GET /g", s.get)',
      '\tmux.Handle("/h", http.HandlerFunc(s.h))',
      "}",
    ].join("\n"),
  );
  assert.deepEqual(found, [
    { method: "GET", path: "/a", key: "GET /a", handler: "handlers.List" },
    { method: "GET", path: "/b", key: "GET /b", handler: "list" },
    { method: "GET", path: "/c", key: "GET /c", handler: "" },
    { method: "GET", path: "/d", key: "GET /d", handler: "h.Get" },
    { method: "GET", path: "/e", key: "GET /e", handler: "" },
    { method: "GET", path: "/f", key: "GET /f", handler: "" },
    { method: "GET", path: "/g", key: "GET /g", handler: "s.get" },
    { method: "ANY", path: "/h", key: "ANY /h", handler: "" },
  ]);
});

// ---- routers: scope, parameters and fields ---------------------------------------------------------

// @req CODE-20
test("a router variable is bound in its block, = rebinds it, a typed parameter or package var is a router, and an unbound name is none", () => {
  assert.deepEqual(
    go(
      "var top = gin.New()",
      "var typed *gin.Engine",
      "func a() {",
      "\tr := gin.New()",
      '\tg := r.Group("/a")',
      '\tg.GET("/x", h)',
      "\t{",
      '\t\tg := r.Group("/inner")',
      '\t\tg.GET("/y", h)',
      "\t}",
      '\tg.GET("/z", h)',
      "\tif ok {",
      '\t\tg = r.Group("/reassigned")',
      "\t}",
      '\tg.GET("/w", h)',
      '\tr := r.Group("/self")',
      '\tr.GET("/s", h)',
      "}",
      'func b(g *gin.RouterGroup) { g.GET("/param", h) }',
      "func c() {",
      '\tg.GET("/unbound", h)',
      "\tr := gin.New()",
      "\tr = nothing()",
      '\tr.GET("/gone", h)',
      "\tx := 1",
      '\tx.GET("/number", h)',
      '\tunknown = gin.New()',
      '\tunknown.GET("/assigned", h)',
      "}",
      'func d() { top.GET("/top", h); typed.GET("/typed", h) }',
      "func e(a, b *gin.Engine, c string, d ...gin.IRoutes) {",
      '\ta.GET("/ea", h)',
      '\tb.GET("/eb", h)',
      '\tc.GET("/ec", h)',
      '\td.GET("/ed", h)',
      "}",
      'func (s *Server) f(mux *http.ServeMux, _ int) { mux.HandleFunc("/f", h) }',
      'func g[T any](r gin.IRouter) { r.GET("/generic", h) }',
      'var lit = func(r *gin.Engine) { r.GET("/literal", h) }',
      "type HandlerFn func(r *gin.Engine)",
      'type S struct { x int }',
      "func k(fn func(r *gin.Engine)) {",
      '\tr.GET("/k", h)',
      "}",
      "func m() (*gin.Engine, error) {",
      '\tr.GET("/m", h)',
      "\treturn nil, nil",
      "}",
    ),
    [
      "GET /a/x", "GET /inner/y", "GET /a/z", "GET /reassigned/w", "GET /self/s", "GET /param", "GET /assigned", "GET /top", "GET /typed", "GET /ea", "GET /eb",
      "ANY /f", "GET /generic", "GET /literal",
    ],
  );
});

// @req CODE-20
test("a struct field declared as a router is one wherever it is reached, and a field of any other type is not", () => {
  assert.deepEqual(
    go(
      "type S struct {",
      "\trouter *gin.Engine",
      "\tapi    *gin.RouterGroup",
      "\tmux    *http.ServeMux",
      "\tplain  http.ServeMux",
      "\tother  *Thing",
      "}",
      "func (s *S) routes() {",
      '\ts.router.GET("/f1", h)',
      '\ts.api.POST("/f2", h)',
      '\ts.mux.HandleFunc("GET /f3", h)',
      '\ts.plain.HandleFunc("/f4", h)',
      '\ts.other.GET("/no", h)',
      '\ts.deep.router.GET("/f5", h)',
      '\tnewS().router.GET("/f6", h)',
      '\ts.router.Group("/v1").GET("/f7", h)',
      "}",
    ),
    ["GET /f1", "POST /f2", "GET /f3", "ANY /f4", "GET /f5", "GET /f6", "GET /v1/f7"],
  );
});

// ---- mounts ---------------------------------------------------------------------------------------

// @req CODE-20
test("a function declared once with a router parameter is mounted at each router a call passes it; otherwise its parameter is a root", () => {
  assert.deepEqual(
    go(
      "func Setup() {",
      "\tr := gin.New()",
      '\tapi := r.Group("/api")',
      '\tusers(api.Group("/users"))',
      '\tusers(r.Group("/legacy-users"))',
      "\th := &Handler{}",
      "\th.Register(api)",
      "\tdup(api)",
      "\tnotDeclared(api)",
      "\tcyc(api)",
      "\tusers(notARouter)",
      "\tusers()",
      "}",
      "func users(rg *gin.RouterGroup) {",
      '\trg.GET("", h)',
      '\trg.GET("/:id", h)',
      "}",
      "func (h *Handler) Register(a, b gin.IRouter) {",
      '\ta.GET("/registered", h)',
      '\tb.GET("/b-root", h)',
      "}",
      'func dup(g *gin.RouterGroup) { g.GET("/dup1", h) }',
      'func (x *X) dup(g *gin.RouterGroup) { g.GET("/dup2", h) }',
      'func never(g gin.IRoutes) { g.GET("/never", h) }',
      'func cyc(g *gin.RouterGroup) { g.GET("/cyc", h); cyc(g.Group("/again")) }',
    ),
    [
      "GET /api/users", "GET /legacy-users", "GET /api/users/{id}", "GET /legacy-users/{id}", "GET /api/registered", "GET /b-root", "GET /dup1", "GET /dup2",
      "GET /never", "GET /api/cyc",
    ],
  );
});

// @req CODE-20
test("Handle with a router, bare, wrapped in middleware or under StripPrefix, mounts it and is no endpoint; any other handler is one", () => {
  assert.deepEqual(
    go(
      "func main() {",
      "\troot := http.NewServeMux()",
      "\tapi := http.NewServeMux()",
      '\tapi.HandleFunc("GET /users", h)',
      '\troot.Handle("/api/", http.StripPrefix("/api", api))',
      "\tadmin := http.NewServeMux()",
      '\tadmin.HandleFunc("POST /reindex", h)',
      '\troot.Handle("/admin/", logged(auth(http.StripPrefix("/admin", admin))))',
      "\tboth := http.NewServeMux()",
      '\tboth.HandleFunc("/both", h)',
      '\troot.Handle("/x/", http.StripPrefix("/x", http.StripPrefix("/y", both)))',
      "\tplain := http.NewServeMux()",
      '\tplain.HandleFunc("/plain/p", h)',
      '\troot.Handle("/plain/", plain)',
      "\tr := gin.New()",
      '\tr.GET("/gin", h)',
      '\troot.Handle("/g/", http.StripPrefix("/g", r))',
      '\thttp.Handle("/", root)',
      '\troot.Handle("/files/", http.StripPrefix("/files", http.FileServer(http.Dir("."))))',
      '\troot.Handle("/computed/", http.StripPrefix(prefix, api))',
      '\troot.Handle("/wrapped/", mw(api, other))',
      '\troot.Handle("/curried/", cors()(plain))',
      '\troot.Handle("/ptr/", &plain)',
      '\troot.Handle("/odd/", mw(api) + 1)',
      '\troot.Handle("/empty/", mw())',
      '\troot.Handle("/lit/", T{}.Wrap(api))',
      "}",
    ),
    ["GET /api/users", "POST /admin/reindex", "ANY /x/y/both", "ANY /plain/p", "GET /g/gin", "ANY /files/", "ANY /wrapped/", "ANY /odd/", "ANY /empty/", "ANY /lit/"],
  );
});

// ---- constants and literals -----------------------------------------------------------------------

// @req CODE-20
test("paths are literals, same-file const strings and http.Method* names joined with +; anything computed gives nothing", () => {
  assert.deepEqual(
    go(
      'const base = "/base"',
      "const (",
      '\tusers        = base + "/users"',
      "\ttyped string = `/typed`",
      "\tcount        = 3",
      '\ta, b         = "/a", "/b"',
      '\tparen        = ("/p" + ("/q"))',
      '\tcycle1       = cycle2 + "/1"',
      '\tcycle2       = cycle1 + "/2"',
      '\tdupe         = "/one"',
      '\tsame         = "/same"',
      "\tlong         = base +",
      '\t\t"/long"',
      "\tnoValue",
      "\tbadType int = 4",
      ")",
      'const dupe = "/two"',
      'const same = "/same"',
      "const raw = `/raw\\n\r`",
      String.raw`const esc = "/esc\x41\u00e9\101\t"`,
      'const call = fmt.Sprint("/c")',
      "const",
      "func main() {",
      "\tr := gin.New()",
      "\tr.GET(users, h)",
      "\tr.GET(typed, h)",
      "\tr.GET(count, h)",
      "\tr.GET(a, h)",
      "\tr.GET(paren, h)",
      "\tr.GET(cycle1, h)",
      "\tr.GET(dupe, h)",
      "\tr.GET(same, h)",
      "\tr.GET(long, h)",
      "\tr.GET(raw, h)",
      "\tr.GET(esc, h)",
      "\tr.GET(call, h)",
      "\tr.GET(missing, h)",
      "\tr.GET(noValue, h)",
      '\tpath := "/var"',
      "\tr.GET(path, h)",
      '\tr.GET(base + "/" + "x", h)',
      "\tr.GET(base + , h)",
      "\tr.GET('c', h)",
      '\tr.GET("/" + http.MethodGet, h)',
      '\tr.GET("/" + http.Other, h)',
      '\tr.GET("/unclosed + "x, h)',
      "\tr.GET(-1, h)",
      "}",
    ),
    ["GET /base/users", "GET /typed", "GET /p/q", "GET /same", "GET /base/long", "GET /raw\\n", "GET /escAéA\t", "GET /base/x", "GET /GET"],
  );
});

// ---- imports and files ----------------------------------------------------------------------------

// @req CODE-20
test("only Go files that import gin or net/http are read, by their alias, and _test.go files give nothing", () => {
  assert.deepEqual(keys("main.go", 'import g "github.com/gin-gonic/gin"', 'func f() { r := g.New(); r.GET("/alias", h); x := gin.New(); x.GET("/unaliased", h) }'), ["GET /alias"]);
  assert.deepEqual(keys("main.go", 'import (\n\tnh "net/http"\n\t_ "net/http/pprof"\n\t. "github.com/gin-gonic/gin"\n)', 'func f() { nh.HandleFunc("/nh", h); http.HandleFunc("/plain", h); r := Default(); r.GET("/dot", h) }'), ["ANY /nh"]);
  assert.deepEqual(keys("main.go", 'import "net/http"', 'import "github.com/gin-gonic/gin"', 'func f() { http.HandleFunc("/one", h); gin.New().GET("/two", h) }'), ["ANY /one", "GET /two"]);
  assert.deepEqual(keys("main.go", 'func f() { r := gin.New(); r.GET("/no-import", h); http.HandleFunc("/no-import", h) }'), []);
  assert.deepEqual(keys("main.go", "import (", '\t"fmt"', "\tbroken", '\t"github.com/gin-gonic/gin"', ")", 'func f() { gin.New().GET("/after-broken", h) }'), ["GET /after-broken"]);
  assert.deepEqual(keys("main.go", "import", 'func f() { gin.New().GET("/x", h) }'), []);
  assert.deepEqual(keys("server_test.go", IMPORTS, 'func f() { gin.New().GET("/test", h) }'), []);
  assert.deepEqual(keys("UPPER.GO", IMPORTS, 'func f() { gin.New().GET("/upper", h) }'), ["GET /upper"]);
  assert.deepEqual(keys("main.ts", IMPORTS, 'func f() { gin.New().GET("/ts", h) }'), []);
  assert.deepEqual(keys("Makefile", IMPORTS), []);
  assert.deepEqual(goEndpoints("main.go", undefined as unknown as string), []);
  assert.deepEqual(goEndpoints("main.go", ""), []);
});

// ---- what is no endpoint --------------------------------------------------------------------------

// @req CODE-20
test("lookalikes map nothing: clients, httptest, comments, strings, other routers, verb-named methods and gin's non-route methods", () => {
  assert.deepEqual(
    keys(
      "main.go",
      "package main",
      "import (",
      '\t"net/http"',
      '\t"net/http/httptest"',
      '\t"github.com/gin-gonic/gin"',
      '\t"github.com/labstack/echo/v4"',
      '\t"github.com/go-chi/chi/v5"',
      '\t"github.com/gorilla/mux"',
      ")",
      '// r.GET("/comment", h)',
      '/* http.HandleFunc("/block", h) */',
      'var s = "r.GET(\\"/string\\", h)"',
      'var raw = `mux.HandleFunc("GET /raw", h)`',
      "type Cache struct{}",
      "func (c *Cache) GET(k string) {}",
      "func f(c *Cache, cl *http.Client, w http.ResponseWriter, req *http.Request) {",
      '\tc.GET("/cache")',
      '\thttp.Get("/client")',
      '\thttp.Post("/client", "", nil)',
      '\thttp.NewRequest("GET", "/req", nil)',
      '\tcl.Get("/client")',
      '\thttp.DefaultClient.Do(req)',
      '\thttptest.NewRequest("GET", "/test", nil)',
      '\te := echo.New(); e.GET("/echo", h)',
      '\tcr := chi.NewRouter(); cr.Get("/chi", h); cr.HandleFunc("/chi", h)',
      '\tgr := mux.NewRouter(); gr.HandleFunc("/gorilla", h).Methods("GET"); gr.Handle("/gorilla", h)',
      "\tr := gin.New()",
      "\tr.Use(mw)",
      "\tr.NoRoute(h)",
      "\tr.NoMethod(h)",
      '\tr.Static("/static", ".")',
      '\tr.StaticFile("/f", "f")',
      '\tr.StaticFS("/fs", fs)',
      '\tr.LoadHTMLGlob("t/*")',
      '\tr.Run(":8080").GET("/after-run", h)',
      '\tr.Group("/only-a-prefix")',
      "\tr.ServeHTTP(w, req)",
      '\tgin.New().GET("/inline", h)',
      '\tgin.H{"path": "/h"}',
      '\thttp.ListenAndServe(":8080", nil)',
      '\thttp.Redirect(w, req, "/redirect", 302)',
      '\tr.GET("/real", h)',
      "}",
    ),
    ["GET /inline", "GET /real"],
  );
});

// @req CODE-20
test("odd shapes read safely: var blocks, empty constants, unnamed parameters, calls without arguments and StripPrefix without a prefix", () => {
  assert.deepEqual(
    go(
      "var (",
      "\tblock = http.NewServeMux()",
      ")",
      'const semi = "/semi"; const empty = ;',
      "func unnamed(*gin.Engine, string) {}",
      "func main() {",
      '\tblock.HandleFunc("/block", h)',
      "\tr := gin.New()",
      "\tr.GET(semi, h)",
      "\tr.GET(empty, h)",
      '\tr.Group().GET("/no-prefix", h)',
      "\tr.Handle()",
      "\tr.Match()",
      "\tblock.HandleFunc()",
      "\tinner := http.NewServeMux()",
      '\tinner.HandleFunc("/inner", h)',
      '\tblock.Handle("/one-arg/", http.StripPrefix(inner))',
      "\tunnamed(r)",
      "}",
      "func (s *S) unfinished",
    ),
    ["ANY /block", "GET /semi"],
  );
  assert.deepEqual(keys("main.go", 'import "github.com/gin-gonic/gin"', "const tail ="), []);
  assert.deepEqual(keys("main.go", "import `net/http"), []);
  assert.deepEqual(keys("main.go", "import `"), []);
  assert.deepEqual(keys("main.go", 'import "net/http\\"'), []);
});

// @req CODE-20
test("constants that double their text stop at the text cap, and nothing after the cap is kept", () => {
  const lines = ['const D0 = "' + "x".repeat(64) + '"'];
  for (let i = 0; i < 30; i++) lines.push(`const D${i + 1} = D${i} + D${i}`);
  assert.deepEqual(go(...lines, "func main() { r := gin.New(); r.GET(D30, h); r.GET(D0, h) }"), []);
  assert.deepEqual(go(...lines, "func main() { r := gin.New(); r.GET(D0, h) }"), ["GET /" + "x".repeat(64)]);
});

// ---- hostile inputs -------------------------------------------------------------------------------

// @req CODE-20
test("poisoned and Unicode inputs: prototype names, escapes, control and bidi characters are text, and nothing throws", () => {
  assert.deepEqual(
    go(
      'const __proto__ = "/proto"',
      'const constructor = "/ctor"',
      "func main() {",
      "\tr := gin.New()",
      "\tr.GET(__proto__, h)",
      "\tr.GET(constructor, h)",
      '\thasOwnProperty := r.Group("/own")',
      '\thasOwnProperty.GET("/x", h)',
      '\tr.GET("/\u202eevil/:id", h)',
      '\tr.GET("/用户/🚀", h)',
      String.raw`	r.GET("/nul\x00/\a\b\f\n\r\t\v\\\"/\q/\u12/\U0001F680/\xZZ/\U0011FFFF", h)`,
      "}",
    ),
    ["GET /proto", "GET /ctor", "GET /own/x", "GET /\u202eevil/{id}", "GET /用户/🚀", "GET /nul\0/\x07\b\f\n\r\t\v\\\"/q/u12/🚀/xZZ/U0011FFFF"],
  );
  assert.equal(({} as Record<string, unknown>).proto, undefined);
  // Unterminated strings, calls and blocks: what was read before the fault is kept.
  assert.deepEqual(go('func f() { r := gin.New(); r.GET("/x", h); r.GET("/open'), ["GET /x"]);
  assert.deepEqual(go("func f() {", "r := gin.New()", 'r.GET("/x", h'), []);
  assert.deepEqual(go('}}}} ))) ]] func main() { r := gin.New(); r.GET("/", h) }'), ["GET /"]);
  assert.deepEqual(go('func main() { r := gin.New(); r.GET("/a", h]; r.GET("/b", h) }'), ["GET /b"]);

  // Random damage to real fixtures, and random bytes: the detector always answers.
  const corpus = fixtures();
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const alphabet = ' \n\t(){}[],;:="\'`\\/+.*&:=\u00e9\ud83d\u202e';
  for (let n = 0; n < 300; n++) {
    const [path, text] = corpus[Math.floor(rnd() * corpus.length)]!;
    const at = Math.floor(rnd() * text.length);
    const cut = text.slice(at, at + Math.floor(rnd() * 600));
    const noise = Array.from({ length: 60 }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    for (const t of [cut, noise, cut + noise, noise + cut, text.slice(0, at) + noise + text.slice(at)]) {
      for (const e of goEndpoints(path, t)) assert.equal(e.key, `${e.method} ${e.path}`);
    }
  }
});

// @req CODE-20
test("only methods, route templates and handler names are kept: a planted secret anywhere is never returned", () => {
  const secrets = ["hunter2", "sk_live_51Hx", "AKIAIOSFODNN7EXAMPLE", "ghp_planted", "eyJhbGciOi", "xoxb-planted", "s3cr3t"];
  const out = goEndpoints(
    "main.go",
    [
      'import (\n\t"net/http"\n\t"os"\n\n\t"github.com/gin-gonic/gin"\n)',
      'const apiKey = "sk_live_51Hx"',
      'const dsn = "postgres://admin:s3cr3t@db/prod"',
      "func main() {",
      "\tr := gin.New()",
      '\tauth := r.Group("/", gin.BasicAuth(gin.Accounts{"admin": "hunter2"}))',
      '\tauth.GET("/keys", func(c *gin.Context) { c.Header("X-Api-Key", apiKey) })',
      '\tr.GET("https://admin:hunter2@evil.example.com/x", h)',
      '\tr.GET("/q?token=AKIAIOSFODNN7EXAMPLE", h)',
      '\tr.GET("/frag#ghp_planted", h)',
      '\tr.GET("admin:hunter2@host/x", h)',
      '\tr.GET("hunter2@host", h)',
      '\tr.GET(os.Getenv("SECRET_PATH"), h)',
      "\tr.GET(dsn, h)",
      '\tr.Group("https://u:eyJhbGciOi@h").GET("/under-url", h)',
      "\tmux := http.NewServeMux()",
      '\tmux.HandleFunc("GET deploy:xoxb-planted@internal.example.com/admin", h)',
      '\tmux.HandleFunc("https://u:hunter2@h/x", h)',
      '\tmux.HandleFunc("GET /ok", h)',
      "\tinner := http.NewServeMux()",
      '\tinner.HandleFunc("/inner", h)',
      '\tmux.Handle("/strip/", http.StripPrefix("https://u:hunter2@h", inner))',
      '\t// r.GET("/xoxb-planted", h)',
      "}",
    ].join("\n"),
  );
  assert.deepEqual(out, [
    { method: "GET", path: "/keys", key: "GET /keys", handler: "" },
    { method: "GET", path: "/ok", key: "GET /ok", handler: "h" },
  ]);
  const all = JSON.stringify(out);
  for (const s of secrets) assert.ok(!all.includes(s), s);
});

// ---- linear work ----------------------------------------------------------------------------------

// @req CODE-20
test("linear work: doubling the input at most doubles the detector's steps, pathological inputs included", () => {
  const H = `package main\n${IMPORTS}`;
  const units: ((k: number) => string)[] = [
    (k) => H + Array.from({ length: 20 * k }, (_, i) => `func f${i}() { r${i} := gin.New(); r${i}.GET("/a${i}", h) }\n`).join(""),
    (k) => H + "func f() {\n\tr := gin.New()\n" + '\tr.GET("/p/:id", mw, h.List)\n'.repeat(30 * k) + "}\n",
    (k) => H + 'const A0 = "/x"\n' + Array.from({ length: 40 * k }, (_, i) => `const A${i + 1} = A${i} + A${i}\n`).join("") + `func f() { r := gin.New(); r.GET(A${40 * k}, h) }\n`,
    (k) => H + 'const A0 = "/x"\n' + Array.from({ length: 60 * k }, (_, i) => `const A${i + 1} = A${i} + "/y"\n`).join("") + `func f() { r := gin.New(); r.GET(A${60 * k}, h) }\n`,
    (k) => H + "func f() { r := gin.New(); r.GET(" + "(".repeat(200 * k) + '"/x"' + ")".repeat(200 * k) + ", h) }\n",
    (k) => H + "{".repeat(200 * k) + "}".repeat(200 * k),
    (k) => H + "(".repeat(200 * k) + ")".repeat(200 * k),
    (k) => H + 'func f() {\n\tr := gin.New()\n\tg0 := r.Group("/g")\n' + Array.from({ length: 50 * k }, (_, i) => `\tg${i + 1} := g${i}.Group("/g")\n`).join("") + `\tg${50 * k}.GET("/x", h)\n}\n`,
    (k) => H + 'func reg(g *gin.RouterGroup) {\n' + '\tg.GET("/x", h)\n'.repeat(20 * k) + "}\nfunc f() {\n\tr := gin.New()\n" + Array.from({ length: 20 * k }, (_, i) => `\treg(r.Group("/a${i}"))\n`).join("") + "}\n",
    (k) => H + "func f() {\n\tmux := http.NewServeMux()\n\tinner := http.NewServeMux()\n" + '\tmux.Handle("/a/", m(m(m(http.StripPrefix("/a", inner)))))\n'.repeat(30 * k) + '\tinner.HandleFunc("/x", h)\n}\n',
    (k) => H + "func f() {\n\tmux := http.NewServeMux()\n\tmux.Handle(\"/a/\", " + "m(".repeat(100 * k) + "inner" + ")".repeat(100 * k) + ")\n}\n",
    (k) => H + 'func f() { r := gin.New(); r.Match([]string{' + '"GET", '.repeat(100 * k) + '}, "/m", h) }\n',
    (k) => H + "func f() { r := gin.New(); r" + ".Group(\"/g\")".repeat(100 * k) + '.GET("/x", h) }\n',
    (k) => H + "func f(" + "a, ".repeat(100 * k) + "r *gin.Engine) {\n" + '\tr.GET("/x", h)\n}\n',
    (k) => H + "const (\n" + Array.from({ length: 40 * k }, (_, i) => `\tC${i} = "/c${i}"\n`).join("") + ")\n",
    (k) => H + '"' + "\\".repeat(100 * k),
    (k) => H + 'func reg(g *gin.RouterGroup) { g.GET("/x", h) }\nfunc f() {\n\tr := gin.New()\n\tg := r.Group("/' + "p".repeat(200 * k) + '")\n' + "\treg(g)\n".repeat(50 * k) + "}\n",
    (k) => H + "const a = ".repeat(100 * k) + '"/x"\n',
  ];
  for (const make of units) {
    const w = (text: string) => {
      const work = { n: 0 };
      goEndpoints("main.go", text, work);
      return work.n;
    };
    const w1 = w(make(20));
    const w2 = w(make(40));
    assert.ok(w2 <= 2.2 * w1, `${w1} -> ${w2} for ${make(1).slice(H.length, H.length + 60)}`);
    assert.ok(w2 <= 12 * make(40).length, `${w2} steps for ${make(40).length} characters`);
  }
});

// @req CODE-20
test("linear time: a constant declared many times is read in time linear in its declarations", () => {
  // Step counts can't see array copying, so this one is timed: 40,000 declarations (600 kB) take a few
  // tens of milliseconds when linear and several seconds when each declaration copies those before it.
  const text = `package main\n${IMPORTS}` + 'const X = "/x"\n'.repeat(40_000) + "func f() { http.HandleFunc(X, h) }\n";
  const t0 = performance.now();
  const found = goEndpoints("main.go", text).map((e) => e.key);
  const ms = performance.now() - t0;
  assert.deepEqual(found, ["ANY /x"]);
  assert.ok(ms < 1500, `${Math.round(ms)} ms for ${text.length} characters`);
});

// @req CODE-20
test("a function mounted at many prefixes stops at the text cap instead of costing its routes times its mounts", () => {
  const n = 2000;
  const text =
    `package main\n${IMPORTS}func reg(g *gin.RouterGroup) {\n` +
    Array.from({ length: n }, (_, i) => `\tg.GET("/route${i}", h)\n`).join("") +
    "}\nfunc f() {\n\tr := gin.New()\n" +
    Array.from({ length: n }, (_, i) => `\treg(r.Group("/prefix${i}"))\n`).join("") +
    "}\n";
  const work = { n: 0 };
  const found = goEndpoints("main.go", text, work);
  assert.deepEqual(found.slice(0, 2).map((e) => e.key), ["GET /prefix0/route0", "GET /prefix1/route0"]);
  assert.ok(found.length < n * 10, `${found.length} endpoints under a cap that should stop them`);
  assert.ok(work.n <= 12 * text.length, `${work.n} steps for ${text.length} characters`);
});

// @req CODE-20
test("on real routers the detector's work stays within 1.3 times the code scan's for the same file", () => {
  for (const [path, text] of fixtures()) {
    const mine = { n: 0 };
    const scan = { n: 0 };
    goEndpoints(path.replace(/_test\.go$/, ".go"), text, mine);
    scanSource(path, text, { work: scan });
    assert.ok(mine.n <= 1.3 * scan.n, `${path}: ${mine.n} steps against the scan's ${scan.n}`);
  }
});

// ---- the held-out gate ----------------------------------------------------------------------------

// @req CODE-20
test("the sealed endpoints-go corpus passes the detector gate", () => {
  const expect = JSON.parse(readFileSync(join(CORPUS, "expect.json"), "utf8")) as CorpusExpect;
  const found: Record<string, string[]> = {};
  for (const [path, text] of fixtures()) found[path] = goEndpoints(path, text).map((e) => e.key);
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, expect.gate);
  const report = `TP ${score.tp} of ${score.positives}, FP ${score.fp}; recall lower ${gate.recall.lower?.toFixed(3)}, precision lower ${gate.precision.lower?.toFixed(3)}; missed ${JSON.stringify(score.missed)}; extra ${JSON.stringify(score.extra)}`;
  console.log(`endpoints-go gate: ${report}`);
  assert.ok(gate.pass, `${gate.reasons.join("; ")}: ${report}`);
});
