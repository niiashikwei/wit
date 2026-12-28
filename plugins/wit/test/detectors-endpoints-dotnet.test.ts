// The endpoints-dotnet family (CODE-19, plan §5 Detectors): ASP.NET Core endpoints read from C# without
// running anything. Attribute-routed controllers give one endpoint per selector, class route and HTTP
// method, keyed `<METHOD> <resolved path>` with the handler `Class.Method`, their `[controller]`,
// `[action]` and `[area]` tokens replaced; minimal APIs give one per `MapGet`/`MapPost`/`MapPut`/
// `MapDelete`/`MapPatch`/`MapMethods` call under the prefixes of the `MapGroup` chain it hangs from, a
// group passed to a method in the same file included. HttpClient calls, `[NonAction]` and non-public
// methods, classes ASP.NET doesn't discover, comments, strings, `MapHub`, static files and other
// framework endpoints give none. The detector is pure, linear and never throws, and keeps only methods,
// route templates and handler names. Its accuracy is the sealed `endpoints-dotnet` corpus's, judged by
// the one gate (`build/accuracy.ts`).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import { scanSource } from "../src/analyze/code/scan.ts";
import { dotnetEndpoints } from "../src/analyze/detectors/endpoints-dotnet.ts";

const cs = (...l: string[]) => dotnetEndpoints("A.cs", l.join("\n") + "\n").map((e) => e.key);
const CORPUS = join(import.meta.dirname, "corpus", "endpoints-dotnet");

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

// ---- controllers ----------------------------------------------------------------------------------

// @req CODE-19
test("controllers: each verb attribute gives its method under the class route, with [controller], [action] and [area] replaced", () => {
  assert.deepEqual(
    cs(
      "using Microsoft.AspNetCore.Mvc;",
      "namespace Shop.Api.Controllers;",
      "[ApiController]",
      '[Route("api/[controller]")]',
      "public class ItemsController : ControllerBase",
      "{",
      "    [HttpGet] public IActionResult List() => Ok();",
      '    [HttpGet("{id:int}")] public IActionResult Get(int id) => Ok();',
      "    [HttpPost] public IActionResult Create(Item item) => Ok();",
      '    [HttpPut("{id}")] public IActionResult Put(int id) => Ok();',
      '    [HttpDelete("{id}")] public void Delete(int id) { }',
      '    [HttpPatch("{id}")] public void Patch(int id) { }',
      '    [HttpHead("{id}")] public void Head(int id) { }',
      "    [HttpOptions] public void Options() { }",
      '    [HttpGet("[action]")] public Task<IActionResult> SearchAsync() => null;',
      '    [HttpGet("[action]/{q}"), ActionName("find")] public void FindAsync(string q) { }',
      '    [Microsoft.AspNetCore.Mvc.HttpGetAttribute("qualified")] public void Q() { }',
      "}",
      '[Area("Shop")]',
      '[Route("[area]/[controller]/[action]")]',
      '[ControllerName("goods")]',
      "public class ProductController : Controller",
      "{",
      "    [HttpGet] public IActionResult Index() => View();",
      '    [HttpPost("{id}")] public IActionResult Buy(int id) => View();',
      "}",
      '[Route("x/[Controller]/[ACTION]")]',
      "public class lowercasecontroller : ControllerBase { [HttpGet] public void Go() { } }",
    ),
    [
      "GET /api/Items", "GET /api/Items/{id}", "POST /api/Items", "PUT /api/Items/{id}", "DELETE /api/Items/{id}",
      "PATCH /api/Items/{id}", "HEAD /api/Items/{id}", "OPTIONS /api/Items", "GET /api/Items/Search", "GET /api/Items/find/{q}",
      "GET /api/Items/qualified", "GET /Shop/goods/Index", "POST /Shop/goods/Buy/{id}", "GET /x/lowercase/Go",
    ],
  );
});

// @req CODE-19
test("controllers: selectors combine as ASP.NET combines them, and an action with no route at all is conventional and gives nothing", () => {
  assert.deepEqual(
    cs(
      '[Route("r")]',
      "public class SelController : ControllerBase",
      "{",
      '    [HttpGet] [Route("a")] public void A() { }',
      '    [Route("b")] [HttpGet] [HttpHead] public void B() { }',
      '    [HttpGet] [HttpPost("c")] public void C() { }',
      '    [Route("d")] public void D() { }',
      "    public void E() { }",
      '    [HttpGet("f")] [Route("g")] public void F() { }',
      '    [AcceptVerbs("get", "Post")] public void G() { }',
      '    [AcceptVerbs("PUT", Route = "h")] public void H() { }',
      '    [HttpGet("/abs")] public void I() { }',
      '    [HttpGet("~/tilde/{x}")] public void J() { }',
      '    [HttpGet(Name = "named")] public void K() { }',
      '    [HttpGet("")] public void L() { }',
      '    [Route("m")] [Route("n")] [HttpDelete] public void M() { }',
      '    [HttpGet("o", Order = 2), HttpPut("o")] public void O() { }',
      '    [AcceptVerbs("GET", Route = Unknown)] public void P() { }',
      "}",
      '[Route("x")] [Route("y")]',
      'public class TwoController : ControllerBase { [HttpGet("z")] public void Z() { } [HttpGet("/top")] public void T() { } }',
      "public class NoRouteController : ControllerBase",
      "{",
      "    [HttpGet] public void A() { }",
      "    public void B() { }",
      '    [HttpGet("own")] public void C() { }',
      '    [HttpGet] [HttpPost("mixed")] public void D() { }',
      '    [AcceptVerbs("GET")] public void E() { }',
      '    [Route("any")] public void F() { }',
      "}",
    ),
    [
      "GET /r/a", "GET /r/b", "HEAD /r/b", "POST /r/c", "GET /r", "ANY /r/d", "ANY /r", "GET /r/f", "ANY /r/g", "GET /r", "POST /r",
      "PUT /r/h", "GET /abs", "GET /tilde/{x}", "GET /r", "GET /r", "DELETE /r/m", "DELETE /r/n", "GET /r/o", "PUT /r/o",
      "GET /x/z", "GET /y/z", "GET /top", "GET /own", "POST /mixed", "ANY /any",
    ],
  );
});

// @req CODE-19
test("a controller is a public, concrete, non-generic, top-level class named or derived as one, and nothing else is", () => {
  assert.deepEqual(
    cs(
      'public class PlainController { [HttpGet("plain")] public string A() => ""; }',
      'public class Api : ControllerBase { [HttpGet("base")] public void A() { } }',
      'public class Api2 : MyController { [HttpGet("base2")] public void A() { } }',
      'public class Api3 : Base.ApiControllerBase<Thing>, IDisposable { [HttpGet("base3")] public void A() { } }',
      '[Controller] public class Marked { [HttpGet("marked")] public void A() { } }',
      '[ApiController] public class Api4 { [HttpGet("api4")] public void A() { } }',
      'public sealed partial class PartialController : ControllerBase { [HttpGet("partial")] public void A() { } }',
      'public class Primary(IService s, IOptions<X> o) : ControllerBase { [HttpGet("primary")] public void A() { } }',
      'public class Thing { [HttpGet("thing")] public void A() { } }',
      '[NonController] public class NoController : ControllerBase { [HttpGet("non")] public void A() { } }',
      'internal class InController : ControllerBase { [HttpGet("internal")] public void A() { } }',
      'class DefController : ControllerBase { [HttpGet("default")] public void A() { } }',
      'file class FileController : ControllerBase { [HttpGet("file")] public void A() { } }',
      'public abstract class AbsController : ControllerBase { [HttpGet("abs")] public void A() { } }',
      'public static class StatController { [HttpGet("stat")] public static void A() { } }',
      'public class GenController<T> : ControllerBase where T : class { [HttpGet("gen")] public void A() { } }',
      'public interface IThingController { [HttpGet("iface")] void A(); }',
      'public struct StructController { [HttpGet("struct")] public void A() { } }',
      "public enum EController { A, B }",
      "public class OuterController : ControllerBase",
      "{",
      '    [HttpGet("outer")] public void A() { }',
      '    public class InnerController : ControllerBase { [HttpGet("inner")] public void B() { } }',
      '    [HttpGet("after")] public void C() { }',
      "}",
      "namespace Block",
      "{",
      '    public class InBlockController : ControllerBase { [HttpGet("block")] public void A() { } }',
      "}",
    ),
    ["GET /plain", "GET /base", "GET /base2", "GET /base3", "GET /marked", "GET /api4", "GET /partial", "GET /primary", "GET /outer", "GET /after", "GET /block"],
  );
  // A header a closing brace cuts off opens nothing later, and a record class is no controller.
  assert.deepEqual(cs("namespace N { public class AController : ControllerBase }", '{ [HttpGet("x")] public void X() { } }'), []);
  assert.deepEqual(cs('public record class RecController { [HttpGet("rec")] public void A() { } }', "public record struct P(int X);"), []);
  // Attribute targets: an assembly's attributes make no class a controller, and a return value's no route.
  assert.deepEqual(
    cs(
      "[assembly: ApiController]",
      'public class AssemblyTarget { [HttpGet("assembly")] public void A() { } }',
      '[type: Route("typed")] public class TypedController : ControllerBase { [method: HttpGet("m")] [return: Route("ret")] public void M() { } }',
    ),
    ["GET /typed/m"],
  );
});

// @req CODE-19
test("an action is a public instance method that is no constructor, operator, generic, [NonAction] or framework override", () => {
  assert.deepEqual(
    cs(
      '[Route("a")]',
      "public class ActController : ControllerBase",
      "{",
      "    public ActController(ISvc s) { }",
      "    static ActController() { }",
      "    ~ActController() { }",
      '    [HttpGet("s")] public static void S() { }',
      '    [HttpGet("g")] public void G<T>() { }',
      '    [HttpGet("p")] private void P() { }',
      '    [HttpGet("q")] protected internal void Q() { }',
      '    [HttpGet("i")] internal void I() { }',
      "    void Implicit() { }",
      '    [HttpGet("n")] [NonAction] public void N() { }',
      "    [NonAction] public void M() { }",
      '    public override string ToString() => "";',
      "    public override bool Equals(object o) => false;",
      "    public override int GetHashCode() => 0;",
      "    public override void OnActionExecuting(ActionExecutingContext c) { }",
      "    public override void OnActionExecuted(ActionExecutedContext c) { }",
      "    public override Task OnActionExecutionAsync(ActionExecutingContext c, ActionExecutionDelegate next) => next();",
      "    public void Dispose() { }",
      "    public int Prop { get; set; }",
      "    public int Arrow => 1;",
      '    public string Field = Make("x");',
      "    public event EventHandler Changed;",
      "    public delegate void D(int x);",
      "    public static ActController operator +(ActController a, ActController b) => a;",
      '    public static implicit operator string(ActController a) => "";',
      "    public int this[int i] => i;",
      "    public abstract class Nested { }",
      '    [HttpGet("t")] public (int, string) Tuple() => (1, "");',
      '    [HttpGet("arr")] public int[] Arr() => [];',
      '    [HttpGet("nullable")] public string? Maybe() => null;',
      '    [HttpGet("v")] public virtual async Task<ActionResult<List<(int A, string B)>>> V() => null;',
      '    [HttpGet("ov")] public override IActionResult Ov() => null;',
      "    public new IActionResult Hidden() => null;",
      '    [HttpGet("w")] public IActionResult W<T>(T x) where T : class => null;',
      "}",
    ),
    ["GET /a/t", "GET /a/arr", "GET /a/nullable", "GET /a/v", "GET /a/ov", "ANY /a"],
  );
});

// @req CODE-19
test("each endpoint names its handler: Class.Method for an action, the method group or the enclosing method for a minimal API", () => {
  const found = dotnetEndpoints(
    "H.cs",
    [
      "var app = WebApplication.Create(args);",
      'app.MapGet("/lambda", () => 1);',
      'app.MapGet("/group", Handlers.GetAll);',
      'app.MapGet("/local", GetOne);',
      "static int GetOne() => 1;",
      '[Route("h")]',
      "public class HController : ControllerBase",
      "{",
      '    [HttpGet("a")] public async Task<IActionResult> GetAsync() => null;',
      "}",
      "public static class Routes",
      "{",
      '    public static void Map(IEndpointRouteBuilder e) { e.MapPost("/inner", () => 2); }',
      "}",
    ].join("\n"),
  );
  assert.deepEqual(found, [
    { method: "GET", path: "/lambda", key: "GET /lambda", handler: "" },
    { method: "GET", path: "/group", key: "GET /group", handler: "Handlers.GetAll" },
    { method: "GET", path: "/local", key: "GET /local", handler: "GetOne" },
    { method: "GET", path: "/h/a", key: "GET /h/a", handler: "HController.GetAsync" },
    { method: "POST", path: "/inner", key: "POST /inner", handler: "Routes.Map" },
  ]);
  const rec = dotnetEndpoints("R.cs", 'public record class Rec { public static void Map(IEndpointRouteBuilder e) { e.MapGet("/rec", () => 1); } }');
  assert.deepEqual(rec.map((e) => e.handler), ["Rec.Map"]);
});

// ---- constants and paths --------------------------------------------------------------------------

// @req CODE-19
test("route strings: same-file const strings, +, nameof, verbatim, escaped and interpolated strings are resolved, and an unresolved one is dropped alone", () => {
  assert.deepEqual(
    cs(
      "static class R",
      "{",
      '    public const string Root = "api";',
      '    public const string Items = Root + "/items";',
      '    internal const string One = Items + "/{id}";',
      '    public const string Loop = Loop2 + "/a";',
      '    public const string Loop2 = Loop + "/b";',
      '    public const string Call = string.Concat("a");',
      '    public const string Same = "same";',
      '    public const string Clash = "one";',
      "    public const int Number = 5;",
      '    public static readonly string ReadOnly = "ro";',
      '    public const string Verb = @"verb""atim";',
      String.raw`    public const string Esc = "e\u0073c\x41\U00000042\0";`,
      '    public const string Interp = $"{Root}/interp";',
      '    public const string Empty = "";',
      "}",
      'class Other { const string Same = "same"; const string Clash = "two"; const string; const string Dangling = }',
      "[Route(R.Root)]",
      "public class ConstController : ControllerBase",
      "{",
      "    [HttpGet(R.Items)] public void A() { }",
      "    [HttpGet(R.One)] public void B() { }",
      "    [HttpGet(R.Loop)] public void C() { }",
      "    [HttpGet(R.Call)] public void D() { }",
      "    [HttpGet(R.Same)] public void E() { }",
      "    [HttpGet(R.Clash)] public void F() { }",
      "    [HttpGet(R.Number)] public void G() { }",
      "    [HttpGet(R.ReadOnly)] public void H() { }",
      "    [HttpGet(R.Verb)] public void I() { }",
      "    [HttpGet(R.Esc)] public void J() { }",
      "    [HttpGet(R.Interp)] public void K() { }",
      "    [HttpGet(nameof(Named))] public void Named() { }",
      '    [HttpGet(nameof(R.Items) + "/x")] public void L() { }',
      '    [HttpGet("a" + "b")] public void M() { }',
      '    [HttpGet($"{Missing}/x")] public void N() { }',
      '    [HttpGet($"{R.Root,10}")] public void O() { }',
      '    [HttpGet($"{R.Root:x}")] public void P() { }',
      '    [HttpGet($"{{literal}}/{R.Root}")] public void Q() { }',
      '    [HttpGet($@"v{R.Root}")] public void S() { }',
      "    [HttpGet(Unknown)] public void T() { }",
      '    [HttpGet("""raw""")] public void U() { }',
      '    [HttpGet(("paren"))] public void V() { }',
      '    [HttpGet("a" + )] public void W() { }',
      "    [HttpGet(R.Empty)] public void X() { }",
      "    [HttpGet(nameof())] public void Y() { }",
      '    [HttpGet($$"double")] public void Z() { }',
      '    [HttpGet($"x}y")] public void Z2() { }',
      "}",
    ),
    [
      "GET /api/api/items", "GET /api/api/items/{id}", "GET /api/same", 'GET /api/verb"atim', "GET /api/escAB\0", "GET /api/api/interp",
      "GET /api/Named", "GET /api/Items/x", "GET /api/ab", "GET /api/{literal}/api", "GET /api/vapi", "GET /api",
    ],
  );
  // An interpolation hole that never closes resolves to nothing.
  assert.deepEqual(cs('const string Root = "r";', 'public class AController : ControllerBase { [HttpGet($"{Root")] public void A() { } }'), []);
  assert.deepEqual(dotnetEndpoints("A.cs", 'app.MapGet($"{"'), []);
});

// @req CODE-19
test("paths are written with one leading slash, no trailing or double slashes, route parameters as {name}, and a path that can't be a route is dropped", () => {
  assert.deepEqual(
    cs(
      '[Route("/norm/")]',
      "public class NormController : ControllerBase",
      "{",
      '    [HttpGet("a//b/")] public void A() { }',
      '    [HttpGet("{id:int:min(1)}/{slug?}/{*rest}")] public void B() { }',
      '    [HttpGet("{**all}")] public void C() { }',
      '    [HttpGet("{page=1}")] public void D() { }',
      String.raw`    [HttpGet("{code:regex(^\\d{{3}}$)}")] public void E() { }`,
      '    [HttpGet("lit{{x}}")] public void F() { }',
      '    [HttpGet("[[esc]]")] public void G() { }',
      '    [HttpGet("[unknown]")] public void H() { }',
      '    [HttpGet("q?x=1")] public void I() { }',
      '    [HttpGet("frag#x")] public void J() { }',
      '    [HttpGet("http://evil/x")] public void K() { }',
      '    [HttpGet("{unclosed")] public void L() { }',
      '    [HttpGet("[area]/x")] public void M() { }',
      '    [HttpGet("[action")] public void N() { }',
      '    [HttpGet("{}")] public void O() { }',
      "}",
      '[Route("~/")] public class RootController : ControllerBase { [HttpGet] public void A() { } [HttpGet("~")] public void B() { } }',
    ),
    [
      "GET /norm/a/b", "GET /norm/{id}/{slug}/{rest}", "GET /norm/{all}", "GET /norm/{page}", "GET /norm/{code}", "GET /norm/lit{x}",
      "GET /norm/[esc]", "GET /", "GET /~",
    ],
  );
});

// ---- minimal APIs ---------------------------------------------------------------------------------

// @req CODE-19
test("minimal APIs: each Map verb call gives its method, MapMethods its listed methods, and Map, a computed path or a bare call give none", () => {
  assert.deepEqual(
    cs(
      "var app = WebApplication.Create(args);",
      'app.MapGet("/a", () => 1);',
      'app.MapPost("b", () => 1);',
      'app.MapPut("/c/{id:int}", (int id) => id);',
      'app.MapDelete("/d", Handlers.Delete);',
      'app.MapPatch("/e", () => 1);',
      'app.MapMethods("/f", new[] { "get", "HEAD" }, () => 1);',
      'app.MapMethods("/g", new string[] { HttpMethods.Put, HttpMethod.Delete.Method }, () => 1);',
      'app.MapMethods("/h", ["OPTIONS"], () => 1);',
      'app.MapMethods("/i", verbs, () => 1);',
      'app.MapMethods("/j", new List<string> { "TRACE", "not a method", "" }, () => 1);',
      'app.MapMethods("/k");',
      'app.MapMethods("/k2", new[] { "GET" });',
      'app.Map("/l", () => 1);',
      "app.MapGet(path, () => 1);",
      'MapGet("/bare", () => 1);',
      'app.MapGet("/m" + Suffix, () => 1);',
      "app.MapGet();",
      'app.MapGet<int>("/generic", () => 1);',
      'app.MapGet("/n", () => 1).WithName("n").Produces<string>(200);',
      'app?.MapGet("/o", () => 1);',
      'app!.MapGet("/p", () => 1);',
      'this.app.MapGet("/q", () => 1);',
      'routes[0].MapGet("/r", () => 1);',
    ),
    [
      "GET /a", "POST /b", "PUT /c/{id}", "DELETE /d", "PATCH /e", "GET /f", "HEAD /f", "PUT /g", "DELETE /g", "OPTIONS /h", "TRACE /j", "GET /k2",
      "GET /n", "GET /o", "GET /p", "GET /q", "GET /r",
    ],
  );
});

// @req CODE-19
test("route groups: a MapGroup chain's prefixes reach the calls on it, through variables, chains, filters and scopes", () => {
  assert.deepEqual(
    cs(
      "var app = WebApplication.Create(args);",
      'var api = app.MapGroup("/api");',
      'var v1 = api.MapGroup("v1/").WithTags("v1").AddEndpointFilter<Filter>().RequireAuthorization();',
      'v1.MapGet("/x", () => 1);',
      'api.MapGroup("/inline").MapPost("/y", () => 1);',
      'app.MapGroup("/z").MapGroup("/zz").MapGet("", () => 1);',
      'RouteGroupBuilder typed = app.MapGroup("/typed");',
      'typed.MapGet("/t", () => 1);',
      'typed = app.MapGroup("/re");',
      'typed.MapGet("/t", () => 1);',
      "var unknown = app.MapGroup(prefix);",
      'unknown.MapGet("/u", () => 1);',
      'unknown.MapGroup("/deeper").MapGet("/u2", () => 1);',
      "var plain = Something();",
      'plain.MapGet("/plain", () => 1);',
      '{ var api = app.MapGroup("/shadow"); api.MapGet("/s", () => 1); }',
      'api.MapGet("/after", () => 1);',
      'app.UseEndpoints(e => { e.MapGet("/lambda", () => 1); });',
      '(app as IEndpointRouteBuilder).MapGet("/cast", () => 1);',
      'var cond = flag ? app.MapGroup("/c1") : app.MapGroup("/c2");',
      'cond.MapGet("/cond", () => 1);',
      "var number = 5;",
      'number.MapGet("/number", () => 1);',
    ),
    [
      "GET /api/v1/x", "POST /api/inline/y", "GET /z/zz", "GET /typed/t", "GET /re/t", "GET /plain", "GET /shadow/s", "GET /api/after",
      "GET /lambda", "GET /cast", "GET /number",
    ],
  );
  // A receiver that is one of two groups (a conditional, a null coalescing or a switch expression) has no one prefix, so it maps nothing;
  // branches that agree keep their prefix.
  assert.deepEqual(
    cs(
      "var app = WebApplication.Create(args);",
      'var either = app.MapGroup("/e1") ?? app.MapGroup("/e2");',
      'either.MapGet("/either", () => 1);',
      'var picked = kind switch { 1 => app.MapGroup("/s1"), _ => app.MapGroup("/s2") };',
      'picked.MapGet("/picked", () => 1);',
      'var later = app.MapGroup("/l1");',
      'later = flag ? later : app.MapGroup("/l2");',
      'later.MapGet("/later", () => 1);',
      '(flag ? app.MapGroup("/p1") : app.MapGroup("/p2")).MapGet("/paren", () => 1);',
      'Local(flag ? app.MapGroup("/a1") : app.MapGroup("/a2"), "s");',
      'Local(app.MapGroup("/known"), flag ? "x" : "y");',
      'var nested = app.MapGroup(flag ? "/n1" : "/n2");',
      'nested.MapGet("/nested", () => 1);',
      'var after = app.MapGroup("/after").WithTags(flag ? "a" : "b");',
      'after.MapGet("/tagged", () => 1);',
      'var same = flag ? app.MapGroup("/same") : other ?? app.MapGroup("/same");',
      'same.MapGet("/x", () => 1);',
      'var agreed = flag ? app.MapGroup("/agreed") : app.MapGroup("/agreed");',
      'agreed.MapGet("/x", () => 1);',
      '(flag ? app : app).MapGet("/root", () => 1);',
      'static void Local(RouteGroupBuilder g, string s) => g.MapGet("/local", () => 1);',
    ),
    ["GET /after/tagged", "GET /agreed/x", "GET /root", "GET /known/local"],
  );
});

// @req CODE-19
test("a group passed to a method in the same file, as an extension receiver or an argument, gives that method's calls its prefixes", () => {
  assert.deepEqual(
    cs(
      "var app = WebApplication.Create(args);",
      'var v1 = app.MapGroup("/api").MapGroup("/v1");',
      'app.MapGroup("/one").MapThings();',
      "v1.MapThings();",
      'Ext.MapOther(app.MapGroup("/two"), "s");',
      'Ext.MapOther(other: app.MapGroup("/named"), s: "s");',
      'MapLocal(app.MapGroup("/local"));',
      "app.MapThings();",
      "static void MapLocal(RouteGroupBuilder g) => g.MapDelete(\"/l\", () => 1);",
      "public static class Ext",
      "{",
      '    public static void MapThings(this RouteGroupBuilder g) { g.MapGet("/things", () => 1); }',
      '    public static void MapOther(RouteGroupBuilder g, string s) { g.MapPost("/other", () => 1); }',
      '    public static void Unused(this RouteGroupBuilder g) { g.MapGet("/unused", () => 1); }',
      "}",
      "public static class Api",
      "{",
      '    static void V(RouteGroupBuilder g) => g.MapGet("/v", () => 1);',
      '    public static void Map(WebApplication app) { V(app.MapGroup("/defined-first")); W(app.MapGroup("/w")); }',
      '    static void W(RouteGroupBuilder w) { X(w.MapGroup("/x")); }',
      '    static void X(RouteGroupBuilder x) { x.MapPut("/deep", () => 1); }',
      "}",
    ),
    [
      "DELETE /local/l", "GET /one/things", "GET /api/v1/things", "GET /things", "POST /two/other", "POST /named/other", "GET /unused",
      "GET /defined-first/v", "PUT /w/x/deep",
    ],
  );
  // A parameter that only unknown groups reach maps nothing; one that a known group reaches too keeps the known prefix.
  assert.deepEqual(
    cs(
      "var app = WebApplication.Create(args);",
      "Unknown(app.MapGroup(prefix));",
      "Mixed(app.MapGroup(prefix));",
      'Mixed(app.MapGroup("/m"));',
      'static void Unknown(RouteGroupBuilder g) => g.MapGet("/u", () => 1);',
      'static void Mixed(RouteGroupBuilder g) => g.MapGet("/x", () => 1);',
    ),
    ["GET /m/x"],
  );
});

// @req CODE-19
test("a group passed down a chain of methods keeps every prefix four methods deep, and deeper or round a cycle maps nothing under a parameter rather than a guess", () => {
  /** A chain of `depth` methods declared last first, each passing its group on under one more prefix, the last mapping `/x`. */
  const chain = (depth: number, ...extra: string[]) => {
    const methods: string[] = [];
    for (let k = depth; k >= 1; k--)
      methods.push(
        k === depth
          ? `static void P${k}(RouteGroupBuilder g) => g.MapGet("/x", () => 1);`
          : `static void P${k}(RouteGroupBuilder g) => P${k + 1}(g.MapGroup("/p${k + 1}"));`,
      );
    return cs("var app = WebApplication.Create(args);", 'P1(app.MapGroup("/a"));', 'app.MapGet("/top", () => 1);', ...extra, ...methods);
  };
  assert.deepEqual(chain(1), ["GET /top", "GET /a/x"]);
  assert.deepEqual(chain(4), ["GET /top", "GET /a/p2/p3/p4/x"]);
  assert.deepEqual(chain(5), ["GET /top"]);
  assert.deepEqual(chain(8), ["GET /top"]);
  // Once the chain is too deep, a parameter elsewhere in the file maps nothing either; a method nobody calls keeps the root.
  assert.deepEqual(
    chain(5, 'Near(app.MapGroup("/n"));', 'static void Near(RouteGroupBuilder g) => g.MapGet("/near", () => 1);', 'static void Never(RouteGroupBuilder g) => g.MapGet("/never", () => 1);'),
    ["GET /top", "GET /never"],
  );
  // A method that passes its group back to itself under another prefix never settles.
  assert.deepEqual(
    cs(
      "var app = WebApplication.Create(args);",
      'R(app.MapGroup("/a"));',
      'static void R(RouteGroupBuilder g) { g.MapGet("/r", () => 1); R(g.MapGroup("/x")); }',
    ),
    [],
  );
});

// ---- what is no endpoint --------------------------------------------------------------------------

// @req CODE-19
test("lookalikes map nothing: HttpClient and Refit clients, hubs, pages, components, framework Map calls, comments and strings", () => {
  assert.deepEqual(
    cs(
      'var todos = await http.GetFromJsonAsync<Todo[]>("/todos");',
      'await http.PostAsJsonAsync("/todos", todo);',
      'await http.DeleteAsync("/todos/1");',
      'var request = new HttpRequestMessage(HttpMethod.Get, "/todos/2");',
      'app.MapHub<ChatHub>("/hubs/chat");',
      'app.MapHealthChecks("/healthz");',
      'app.MapFallbackToFile("index.html");',
      'app.MapFallback("{*path}", () => 1);',
      "app.UseStaticFiles();",
      "app.MapStaticAssets();",
      "app.MapControllers();",
      'app.MapControllerRoute("default", "{controller=Home}/{action=Index}/{id?}");',
      "app.MapGrpcService<Greeter>();",
      'app.MapGroup("/unused");',
      'app.Map("/branch", b => b.Run(c => Task.CompletedTask));',
      'Console.WriteLine("app.MapGet(\\"/fake\\", () => 1)");',
      'var verbatim = @"app.MapPost(""/v"", () => 1);";',
      'var interp = $"app.MapPut(\\"/{id}\\")";',
      '// app.MapGet("/commented", () => 1);',
      '/* app.MapGet("/block", () => 1); */',
      'public interface IApi { [Get("/users/{user}")] Task<User> GetUser(string user); [HttpGet("contract")] Task<User> C(); }',
      "public class ChatHub : Hub { public Task Send(string m) => Task.CompletedTask; }",
      "public class IndexModel : PageModel { public void OnGet() { } }",
      '[Route("/counter")] public partial class Counter : ComponentBase { public void Increment() { } }',
      "public class Timing { public Task InvokeAsync(HttpContext c) => Task.CompletedTask; }",
      "[ApiController]",
      '[Route("api/legacy")]',
      "public class LegacyController : ControllerBase",
      "{",
      '    // [HttpGet("old")]',
      "    [NonAction] public IActionResult Old() => Ok();",
      '    /* [HttpPost("bulk")] */ [HttpGet("live")] public IActionResult Live() => Ok();',
      '    /// <summary>Replaces <c>[HttpGet("v1")]</c>.</summary>',
      '    private const string Doc = "[HttpDelete(\\"purge\\")]";',
      '    [HttpGet("doc")] public string Docs() => Doc;',
      '    public async Task<IActionResult> Proxy() { var r = await _http.GetAsync("api/upstream"); return Ok(); }',
      "}",
    ),
    ["GET /api/legacy/live", "GET /api/legacy/doc", "ANY /api/legacy"],
  );
  assert.deepEqual(dotnetEndpoints("A.ts", 'app.MapGet("/x", () => 1);'), []);
  assert.deepEqual(dotnetEndpoints("Makefile", 'app.MapGet("/x", () => 1);'), []);
  assert.deepEqual(dotnetEndpoints("A.cs", undefined as unknown as string), []);
  assert.deepEqual(dotnetEndpoints("A.cs", ""), []);
  assert.deepEqual(dotnetEndpoints("Upper.CS", 'app.MapGet("/upper", () => 1);').map((e) => e.key), ["GET /upper"]);
});

// ---- hostile inputs -------------------------------------------------------------------------------

// @req CODE-19
test("poisoned and Unicode inputs: prototype names, escapes, control and bidi characters are text, and nothing throws", () => {
  assert.deepEqual(
    cs(
      "static class __proto__ { public const string constructor = \"c\"; public const string toString = \"ts\"; }",
      '[Route("/__proto__")]',
      "public class hasOwnPropertyController : ControllerBase",
      "{",
      "    [HttpGet(__proto__.constructor)] public void a() { }",
      "    [HttpGet(toString)] public void t() { }",
      '    [HttpGet("\u202eevil/{id}")] public void b() { }',
      String.raw`    [HttpGet("nul\0/\a/\x7/\xZ/\u00e9/\uZZZZ/\U0010FFFF/\U99999999/\q")] public void c() { }`,
      '    [HttpGet("用户/🚀")] public void 用户() { }',
      "    [HttpGet(\"[controller]\")] public void __proto__() { }",
      "}",
      "var app = WebApplication.Create(args);",
      'var __proto__ = app.MapGroup("/proto");',
      '__proto__.MapGet("/x", () => 1);',
      'var constructor = app.MapGroup("/ctor");',
      'constructor.MapGet("/y", () => 1);',
    ),
    [
      "GET /__proto__/c", "GET /__proto__/ts", "GET /__proto__/\u202eevil/{id}", "GET /__proto__/nul\0/\x07/\x07/xZ/é/uZZZZ/\u{10FFFF}/U99999999/q",
      "GET /__proto__/用户/🚀", "GET /__proto__/hasOwnProperty", "GET /proto/x", "GET /ctor/y",
    ],
  );
  assert.equal(({} as Record<string, unknown>).c, undefined);
  // Unterminated strings, attributes and classes: what was read before the fault is kept.
  assert.deepEqual(cs('[Route("r")] public class AController : ControllerBase { [HttpGet("x")] public void X() {', '[HttpGet("/open'), ["GET /r/x"]);
  assert.deepEqual(cs('public class AController : ControllerBase { [HttpGet("x")'), []);
  assert.deepEqual(cs('}}}} ))) ]]] public class AController : ControllerBase { [HttpGet("ok")] public void X() { } }'), ["GET /ok"]);
  assert.deepEqual(cs('public class AController : ControllerBase { [HttpGet("x") public void X() { } }'), []);
  assert.deepEqual(cs('app.MapGet("/x", () => 1'), ["GET /x"]);
  assert.deepEqual(cs('app.MapGet("/x"'), ["GET /x"]);
  assert.deepEqual(cs("var g = app.MapGroup(", 'g.MapGet("/x", () => 1);'), ["GET /x"]);

  // Random damage to real fixtures, and random bytes: the detector always answers.
  const corpus = fixtures();
  let seed = 19;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const alphabet = ' \n\t@$(){}[],;:="\'`\\/+.*#<>~?!\u00e9\ud83d\u202e';
  for (let n = 0; n < 300; n++) {
    const [path, text] = corpus[Math.floor(rnd() * corpus.length)]!;
    const at = Math.floor(rnd() * text.length);
    const cut = text.slice(at, at + Math.floor(rnd() * 600));
    const noise = Array.from({ length: 60 }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join("");
    for (const t of [cut, noise, cut + noise, noise + cut, text.slice(0, at) + noise + text.slice(at)]) {
      for (const e of dotnetEndpoints(path, t)) assert.equal(e.key, `${e.method} ${e.path}`);
    }
  }
});

// @req CODE-19
test("only methods, route templates and handler names are kept: a planted secret anywhere is never returned", () => {
  const secrets = ["hunter2", "sk_live_51Hx", "AKIAIOSFODNN7EXAMPLE", "ghp_planted", "eyJhbGciOi", "xoxb-planted"];
  const out = dotnetEndpoints(
    "S.cs",
    [
      "var app = WebApplication.Create(args);",
      'app.MapGet("/m/{key=eyJhbGciOi}", () => "sk_live_51Hx").WithName("hunter2");',
      'app.MapGet("https://admin:hunter2@evil.example.com/x", () => 1);',
      'var g = app.MapGroup("/g?token=hunter2");',
      'g.MapGet("/inside", () => 1);',
      "[ApiController]",
      '[Route("api")]',
      "public class SController : ControllerBase",
      "{",
      '    private const string Key = "sk_live_51Hx";',
      '    [HttpGet("keys", Name = "hunter2")] public string Keys() => Key;',
      '    [HttpGet("https://admin:hunter2@evil.example.com/x")] public void Url() { }',
      '    [HttpGet("q?token=hunter2")] public void Q() { }',
      '    [HttpGet("frag#hunter2")] public void F() { }',
      '    [HttpGet("{token=AKIAIOSFODNN7EXAMPLE}")] public void D() { }',
      '    [HttpGet("{t:regex(ghp_planted)}")] public void R() { }',
      '    // [HttpGet("xoxb-planted")]',
      '    [HttpGet("secret")] [ApiKey("xoxb-planted")] public void K([FromHeader(Name = "hunter2")] string h) { }',
      "}",
    ].join("\n"),
  );
  assert.deepEqual(out, [
    { method: "GET", path: "/m/{key}", key: "GET /m/{key}", handler: "" },
    { method: "GET", path: "/api/keys", key: "GET /api/keys", handler: "SController.Keys" },
    { method: "GET", path: "/api/{token}", key: "GET /api/{token}", handler: "SController.D" },
    { method: "GET", path: "/api/{t}", key: "GET /api/{t}", handler: "SController.R" },
    { method: "GET", path: "/api/secret", key: "GET /api/secret", handler: "SController.K" },
  ]);
  const all = JSON.stringify(out);
  for (const s of secrets) assert.ok(!all.includes(s), s);
});

// ---- linear work ----------------------------------------------------------------------------------

// @req CODE-19
test("linear work: doubling the input at most doubles the detector's steps, pathological inputs included", () => {
  const units: ((k: number) => string)[] = [
    (k) => Array.from({ length: 20 * k }, (_, i) => `[Route("a${i}")] public class A${i}Controller : ControllerBase { [HttpGet("b")] public void B() { } }\n`).join(""),
    (k) => '[Route("r")] public class AController : ControllerBase {\n' + '  [HttpGet("p/{id:int}")] [ProducesResponseType(200)] public async Task<IActionResult> P([FromRoute] int id) => Ok(id);\n'.repeat(30 * k) + "}\n",
    (k) => '[Route("c")]'.repeat(40 * k) + " public class AController : ControllerBase {\n" + '  [HttpGet("m")] [HttpPost("n")] public void M() { }\n'.repeat(40 * k) + "}\n",
    (k) => 'const string A0 = "x";\n' + Array.from({ length: 40 * k }, (_, i) => `const string A${i + 1} = A${i} + A${i};\n`).join("") + `public class CController : ControllerBase { [HttpGet(A${40 * k})] public void C() { } }\n`,
    (k) => 'const string A0 = "x";\n' + Array.from({ length: 60 * k }, (_, i) => `const string A${i + 1} = A${i} + "/y";\n`).join("") + `public class CController : ControllerBase { [HttpGet(A${60 * k})] public void C() { } }\n`,
    (k) => "public class AController : ControllerBase { [HttpGet(" + "(".repeat(200 * k) + '"x"' + ")".repeat(200 * k) + ")] public void X() { } }",
    (k) => "[A]".repeat(200 * k) + " public class AController : ControllerBase { }",
    (k) => "{".repeat(200 * k) + "}".repeat(200 * k),
    (k) => "(".repeat(200 * k) + ")".repeat(200 * k),
    (k) => 'public class AController : ControllerBase { [AcceptVerbs(' + '"GET", '.repeat(100 * k) + 'Route = "v")] public void V() { } }',
    (k) => 'var g0 = app.MapGroup("/a");\n' + Array.from({ length: 60 * k }, (_, i) => `var g${i + 1} = g${i}.MapGroup("/b");\ng${i + 1}.MapGet("/x", () => 1);\n`).join(""),
    (k) => "app" + '.MapGroup("/a")'.repeat(100 * k) + '.MapGet("/x", () => 1);',
    (k) => "app" + ".WithTags<T>()".repeat(100 * k) + '.MapGet("/x", () => 1);',
    (k) => 'var g = app.MapGroup("/a");\n' + Array.from({ length: 40 * k }, (_, i) => `M${i}(g.MapGroup("/b${i}"));\nstatic void M${i}(RouteGroupBuilder p) { p.MapGet("/x", () => 1); M${i + 1}(p.MapGroup("/c")); }\n`).join(""),
    (k) => 'var g = app.MapGroup("/a");\n' + "g.MapThings();\n".repeat(60 * k) + 'static class E { public static void MapThings(this RouteGroupBuilder g) { g.MapGet("/t", () => 1); } }\n',
    (k) => 'app.MapGet("/x", () => {' + " var g = app.MapGroup(\"/y\"); { ".repeat(60 * k) + "}".repeat(60 * k) + "});",
    (k) => "app.MapMethods(\"/m\", new[] {" + ' "GET",'.repeat(100 * k) + " }, () => 1);",
    (k) => 'app.MapGet($"' + "{{".repeat(100 * k) + '", () => 1);',
    (k) => "Use(a ? b : c);\n".repeat(60 * k) + '(app).MapGet("/x", () => 1);\n'.repeat(60 * k),
    (k) => 'public class AController : ControllerBase { [Route("r")] ' + "[HttpGet] ".repeat(200 * k) + "public void V() { } }",
    (k) => 'static void M(int a) { a.MapGet("/x", () => 1); }\n'.repeat(60 * k) + 'x.M(app.MapGroup("/m"));\n'.repeat(60 * k),
    (k) => "public class AController : ControllerBase { public void " + "A<".repeat(100 * k) + "() { } }",
  ];
  for (const make of units) {
    const w = (text: string) => {
      const work = { n: 0 };
      dotnetEndpoints("A.cs", text, work);
      return work.n;
    };
    const w1 = w(make(20));
    const w2 = w(make(40));
    assert.ok(w2 <= 2.2 * w1, `${w1} -> ${w2} for ${make(1).slice(0, 60)}`);
    assert.ok(w2 <= 12 * make(40).length, `${w2} steps for ${make(40).length} characters`);
  }
});

// @req CODE-19
test("a long path that can't be a route is charged on every join, so many actions under it stop at the text cap", () => {
  const actions = 2000;
  const text =
    `[Route("${"a".repeat(10_000)}?")] [Route("ok")] public class AController : ControllerBase {\n` +
    Array.from({ length: actions }, (_, i) => `  [HttpGet("m${i}")] public void M${i}() { }\n`).join("") +
    "}\n";
  const work = { n: 0 };
  const found = dotnetEndpoints("A.cs", text, work).map((e) => e.key);
  assert.deepEqual(found.slice(0, 2), ["GET /ok/m0", "GET /ok/m1"]);
  assert.ok(found.length < actions / 10, `${found.length} endpoints under a path the cap should stop`);
  assert.ok(work.n <= 12 * text.length, `${work.n} steps for ${text.length} characters`);
});

// @req CODE-19
test("on real controllers and Program files the detector's work stays within 1.3 times the code scan's for the same file", () => {
  for (const [path, text] of fixtures()) {
    const mine = { n: 0 };
    const scan = { n: 0 };
    dotnetEndpoints(path, text, mine);
    scanSource(path, text, { work: scan });
    assert.ok(mine.n <= 1.3 * scan.n, `${path}: ${mine.n} steps against the scan's ${scan.n}`);
  }
});

// ---- the held-out gate ----------------------------------------------------------------------------

// @req CODE-19
test("the sealed endpoints-dotnet corpus passes the detector gate", () => {
  const expect = JSON.parse(readFileSync(join(CORPUS, "expect.json"), "utf8")) as CorpusExpect;
  const found: Record<string, string[]> = {};
  for (const [path, text] of fixtures()) found[path] = dotnetEndpoints(path, text).map((e) => e.key);
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, expect.gate);
  const report = `TP ${score.tp} of ${score.positives}, FP ${score.fp}; recall lower ${gate.recall.lower?.toFixed(3)}, precision lower ${gate.precision.lower?.toFixed(3)}; missed ${JSON.stringify(score.missed)}; extra ${JSON.stringify(score.extra)}`;
  console.log(`endpoints-dotnet gate: ${report}`);
  assert.ok(gate.pass, `${gate.reasons.join("; ")}: ${report}`);
});
