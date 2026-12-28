// Python endpoints (CODE-17, plan §5 Detectors): FastAPI (`@app.get`, `api_route`, `add_api_route`,
// `APIRouter(prefix=)` and `include_router`), Flask (`@app.route(methods=)`, `@bp.get`, `add_url_rule`,
// `Blueprint(url_prefix=)` and `register_blueprint`, nested blueprints) and Django (`urlpatterns` of
// `path`, `re_path` and `url`, with `include()` of a module, a list or an inline list). Each file is read
// on its own into facts (apps, routes, mounts, URLconf lists, imports and path-like constants), and the
// facts of a project resolve into endpoints keyed `<METHOD> <resolved path>`, path parameters written
// `{name}` and Django's methods `ANY`. HTTP and test client calls, hooks, decorators in docstrings,
// comments and strings, decorators on objects that are no app, and `path()` outside urlpatterns are none.
// The reader is pure, linear and never throws, and keeps only names, methods, templates and lines.
// Its accuracy is the sealed `endpoints-python` corpus's, judged by the one gate (`build/accuracy.ts`).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { accuracyGate, type CorpusExpect, scoreCorpus } from "../build/accuracy.ts";
import {
  normalizeTemplate,
  pythonEndpointKeys,
  readPythonEndpoints,
  readPythonFile,
  resolvePythonEndpoints,
  routePath,
} from "../src/analyze/detectors/endpoints-python.ts";

type Files = Record<string, string>;
const project = (files: Files) => Object.entries(files).map(([path, text]) => ({ path, text }));
const endpoints = (files: Files) => readPythonEndpoints(project(files));
const keys = (files: Files) => pythonEndpointKeys(endpoints(files));

const FASTAPI: Files = {
  "main.py": `from fastapi import FastAPI
from .routers import items
from .routers.users import router as users_router

app = FastAPI(title="T")
app.include_router(items.router, prefix="/items")
app.include_router(users_router)


@app.get("/")
async def root():
    return {}
`,
  "routers/__init__.py": "",
  "routers/items.py": `from fastapi import APIRouter
PREFIX = "/v1"
router = APIRouter(prefix=PREFIX)


@router.get("/{item_id}")
@router.put("/{item_id:int}")
async def item(item_id: int):
    return {}
`,
  "routers/users.py": `from fastapi import APIRouter

router = APIRouter(prefix="/users", tags=["users"])


@router.api_route("", methods=["GET", "post"])
def users():
    return []


@router.websocket("/ws")
async def ws(socket):
    pass


def listing():
    return []


router.add_api_route("/list", listing)
router.add_api_route("/bulk", listing, methods=["PUT", "delete"])
`,
};

// @req CODE-17
test("a golden FastAPI project: decorators on the app and on routers, api_route's and add_api_route's methods, and include_router's prefix before the router's own", () => {
  assert.deepEqual(endpoints(FASTAPI), [
    { framework: "fastapi", method: "GET", path: "/", template: "/", handler: "root", file: "main.py", line: 10 },
    { framework: "fastapi", method: "GET", path: "/items/v1/{item_id}", template: "/{item_id}", handler: "item", file: "routers/items.py", line: 6 },
    { framework: "fastapi", method: "PUT", path: "/items/v1/{item_id}", template: "/{item_id}", handler: "item", file: "routers/items.py", line: 7 },
    { framework: "fastapi", method: "GET", path: "/users", template: "", handler: "users", file: "routers/users.py", line: 6 },
    { framework: "fastapi", method: "POST", path: "/users", template: "", handler: "users", file: "routers/users.py", line: 6 },
    { framework: "fastapi", method: "GET", path: "/users/list", template: "/list", handler: "listing", file: "routers/users.py", line: 20 },
    { framework: "fastapi", method: "PUT", path: "/users/bulk", template: "/bulk", handler: "listing", file: "routers/users.py", line: 21 },
    { framework: "fastapi", method: "DELETE", path: "/users/bulk", template: "/bulk", handler: "listing", file: "routers/users.py", line: 21 },
  ]);
  assert.deepEqual(keys(FASTAPI), ["GET /", "GET /items/v1/{item_id}", "PUT /items/v1/{item_id}", "GET /users", "POST /users", "GET /users/list", "PUT /users/bulk", "DELETE /users/bulk"]);
});

// @req CODE-17
test("a file reads on its own as facts: imports made absolute, path-like constants, apps with their kind and prefix, routes as written and mounts", () => {
  assert.deepEqual(readPythonFile("routers/items.py", FASTAPI["routers/items.py"]!), {
    file: "routers/items.py",
    module: "routers.items",
    imports: [{ local: "APIRouter", module: "fastapi", name: "APIRouter" }],
    consts: [{ name: "PREFIX", value: "/v1" }],
    apps: [{ name: "router", kind: "apirouter", prefix: { ref: "PREFIX" }, line: 3 }],
    routes: [
      { receiver: "router", verb: "get", methods: null, template: "/{item_id}", handler: "item", line: 6 },
      { receiver: "router", verb: "put", methods: null, template: "/{item_id:int}", handler: "item", line: 7 },
    ],
    mounts: [],
    urls: [],
  });
  assert.deepEqual(readPythonFile("main.py", FASTAPI["main.py"]!), {
    file: "main.py",
    module: "main",
    imports: [
      { local: "FastAPI", module: "fastapi", name: "FastAPI" },
      { local: "items", module: "routers", name: "items" },
      { local: "users_router", module: "routers.users", name: "router" },
    ],
    consts: [],
    apps: [{ name: "app", kind: "fastapi", prefix: null, line: 5 }],
    routes: [{ receiver: "app", verb: "get", methods: null, template: "/", handler: "root", line: 10 }],
    mounts: [
      { parent: "app", verb: "include_router", child: "items.router", prefix: "/items", line: 6 },
      { parent: "app", verb: "include_router", child: "users_router", prefix: null, line: 7 },
    ],
    urls: [],
  });
  const stored = project(FASTAPI).map((f) => readPythonFile(f.path, f.text));
  assert.deepEqual(resolvePythonEndpoints(JSON.parse(JSON.stringify(stored))), endpoints(FASTAPI), "stored facts resolve as the text does");
  const pkg = readPythonFile("app/api/__init__.py", "from . import a\nfrom ..core.config import X as Y\nimport os.path, json as j\n");
  assert.equal(pkg.module, "app.api");
  assert.deepEqual(pkg.imports, [
    { local: "a", module: "app.api", name: "a" },
    { local: "Y", module: "app.core.config", name: "X" },
    { local: "os", module: "os", name: null },
    { local: "j", module: "json", name: null },
  ]);
});

const FLASK: Files = {
  "shop/__init__.py": `from flask import Flask


def create_app():
    app = Flask(__name__)
    from . import auth
    from .api import api, v2

    app.register_blueprint(auth.bp)
    app.register_blueprint(api, url_prefix="/api/v1")
    api.register_blueprint(v2, url_prefix="/v2")
    app.add_url_rule("/", endpoint="index")

    @app.route("/hello", methods=("GET", "post"))
    @app.route("/hi")
    def hello():
        return "hi"

    return app
`,
  "shop/auth.py": `from flask import Blueprint

bp = Blueprint("auth", __name__, url_prefix="/auth")


@bp.route("/login", methods=["GET", "POST"])
def login():
    return ""


@bp.before_app_request
def load_user():
    pass
`,
  "shop/api.py": `import flask

api = flask.Blueprint("api", __name__, url_prefix="/ignored")
v2 = flask.Blueprint("v2", __name__)


@api.get("/items/<int:item_id>")
def item(item_id):
    return {}


@v2.delete("/items/<path:rest>")
def remove(rest):
    return {}


def view():
    return ""


api.add_url_rule("/view", "view", view, methods=["PUT"])
`,
};

// @req CODE-17
test("a golden Flask project: an app factory, blueprints whose url_prefix register_blueprint overrides, a nested blueprint, add_url_rule, stacked routes and methods as a tuple or in lower case", () => {
  assert.deepEqual(endpoints(FLASK), [
    { framework: "flask", method: "GET", path: "/", template: "/", handler: "index", file: "shop/__init__.py", line: 12 },
    { framework: "flask", method: "GET", path: "/hello", template: "/hello", handler: "hello", file: "shop/__init__.py", line: 14 },
    { framework: "flask", method: "POST", path: "/hello", template: "/hello", handler: "hello", file: "shop/__init__.py", line: 14 },
    { framework: "flask", method: "GET", path: "/hi", template: "/hi", handler: "hello", file: "shop/__init__.py", line: 15 },
    { framework: "flask", method: "GET", path: "/auth/login", template: "/login", handler: "login", file: "shop/auth.py", line: 6 },
    { framework: "flask", method: "POST", path: "/auth/login", template: "/login", handler: "login", file: "shop/auth.py", line: 6 },
    { framework: "flask", method: "GET", path: "/api/v1/items/{item_id}", template: "/items/{item_id}", handler: "item", file: "shop/api.py", line: 7 },
    { framework: "flask", method: "DELETE", path: "/api/v1/v2/items/{rest}", template: "/items/{rest}", handler: "remove", file: "shop/api.py", line: 12 },
    { framework: "flask", method: "PUT", path: "/api/v1/view", template: "/view", handler: "view", file: "shop/api.py", line: 21 },
  ]);
});

const DJANGO: Files = {
  "config/urls.py": `"""Root URLconf: path("docs/", views.docs) is only an example."""
from django.contrib import admin
from django.urls import include, path, re_path
from django.conf.urls.static import static

from blog import urls as blog_urls
from . import views

extra = [
    path("charge/", views.charge),
]

urlpatterns = [
    path("admin/", admin.site.urls),
    path("", views.home, name="home"),
    path("blog/", include(blog_urls)),
    path("shop/", include(("shop.urls", "shop"), namespace="shop")),
    path("credit/", include(extra)),
    re_path(r"^api/(?P<version>v[0-9]+)/", include([
        path("ping/", views.ping),
    ])),
] + static("/media/", document_root="/srv/media")

urlpatterns += [path(route="about/", view=views.AboutView.as_view())]
`,
  "blog/urls.py": `from django.conf.urls import url
from . import views

urlpatterns = [
    url(r'^$', views.index),
    url(r'^(?P<slug>[\\w-]+)\\.html$', views.post),
]
`,
  "shop/urls.py": `from django.urls import path
from .views import Catalog

urlpatterns = [path("<slug:category>/", Catalog.as_view())]
`,
};

// @req CODE-17
test("a golden Django project: the root URLconf is the one nothing includes, and include() of a module by name or import, a tuple, a list and an inline list prefixes what it includes, each list's endpoints in the order the lists are first reached", () => {
  assert.deepEqual(endpoints(DJANGO), [
    { framework: "django", method: "ANY", path: "/", template: "", handler: "views.home", file: "config/urls.py", line: 15 },
    { framework: "django", method: "ANY", path: "/about/", template: "about/", handler: "views.AboutView", file: "config/urls.py", line: 24 },
    { framework: "django", method: "ANY", path: "/blog/", template: "", handler: "views.index", file: "blog/urls.py", line: 5 },
    { framework: "django", method: "ANY", path: "/blog/{slug}.html", template: "{slug}.html", handler: "views.post", file: "blog/urls.py", line: 6 },
    { framework: "django", method: "ANY", path: "/shop/{category}/", template: "{category}/", handler: "Catalog", file: "shop/urls.py", line: 4 },
    { framework: "django", method: "ANY", path: "/credit/charge/", template: "charge/", handler: "views.charge", file: "config/urls.py", line: 10 },
    { framework: "django", method: "ANY", path: "/api/{version}/ping/", template: "ping/", handler: "views.ping", file: "config/urls.py", line: 20 },
  ]);
});

// @req CODE-17
test("lookalikes are none: HTTP and test client calls, hooks, decorators in docstrings, comments and strings, a decorator on an object that is no app, and path() outside urlpatterns", () => {
  const files: Files = {
    "fastapi_neg.py": `"""@app.get("/doc")"""
import requests
from fastapi import FastAPI
from fastapi.testclient import TestClient
from .vendor import Router

app = FastAPI()
bus = Router()
client = TestClient(app)
# @app.get("/comment")
TEMPLATE = '@app.post("/string")'


@bus.get("/bus")
def on_bus():
    requests.get("https://example.com/x")
    return client.get("/real")


@app.on_event("startup")
@app.middleware("http")
def hooks():
    pass


@app.get("/real")
def real():
    return {}
`,
    "vendor.py": "class Router:\n    def get(self, t):\n        return lambda f: f\n",
    "flask_neg.py": `from flask import Flask
import httpx

app = Flask(__name__)


@app.errorhandler(404)
@app.before_request
@app.cli.command("seed")
def hooks():
    return httpx.post("https://example.com")


def test_client():
    with app.test_client() as c:
        c.get("/x")
        c.post("/y")


@app.route("/ok")
def ok():
    return "ok"
`,
    "notes/urls.py": `from django.urls import path
from . import views

# urlpatterns = [path("commented/", views.c)]
DOC = 'urlpatterns = [path("string/", views.s)]'
unused = [path("unused/", views.u)]


def helper():
    return path("helper/", views.h)


urlpatterns = [path("real/", views.real)]
`,
    "notes/tests.py": `import os

class T:
    def test(self):
        self.client.get("/real/")
        return os.path.join("a", "b")
`,
  };
  assert.deepEqual(keys(files), ["GET /real", "GET /ok", "ANY /real/"]);
});

// @req CODE-17
test("string literals read as Python reads them: escapes, raw, bytes and triple-quoted strings, a line continued inside one, adjacent strings joined, and an f-string only without fields", () => {
  const text = String.raw`from fastapi import FastAPI
app = FastAPI()
@app.get("/a\"b")
@app.get('/c\'d')
@app.get("/e\\f")
@app.get("/g\d")
@app.get(r"/h\d")
@app.get("/i\nj")
@app.get("/k\tl")
@app.get("/p\
q")
@app.get("""/m""")
@app.get(f"/n{{x}}")
@app.get(b"/o" '/r')
def h(): ...
`;
  assert.deepEqual(
    readPythonFile("a.py", text).routes.map((r) => r.template),
    ['/a"b', "/c'd", "/e\\f", "/g\\d", "/h\\d", "/i\nj", "/k\tl", "/pq", "/m", "/n{x}", "/o/r"],
  );
});

// @req CODE-17
test("templates: parameters read as {name} whatever their converter, Django regexes as their literal text with named groups, and parts join with one slash", () => {
  for (const [raw, regex, want] of [
    ["/items/{item_id}", false, "/items/{item_id}"],
    ["/files/{file_path:path}", false, "/files/{file_path}"],
    ["/users/<username>", false, "/users/{username}"],
    ["/u/<int:id>/<path:rest>", false, "/u/{id}/{rest}"],
    ["<slug:slug>/", false, "{slug}/"],
    ["/a/<b", false, "/a/<b"],
    ["/a/{b", false, "/a/{b"],
    ["^archive/(?P<year>[0-9]{4})/$", true, "archive/{year}/"],
    ["^reset/(?P<uidb64>[0-9A-Za-z_\\-]+)/(?P<token>[0-9A-Za-z]{1,13}-[0-9A-Za-z]{1,32})/$", true, "reset/{uidb64}/{token}/"],
    ["^(?P<slug>[\\w-]+)\\.html$", true, "{slug}.html"],
    ["^(?P<a>(x|y)[)\\]])/$", true, "{a}/"],
    ["^(\\d+)/$", true, "(\\d+)/"],
    ["^$", true, ""],
    ["^api/", true, "api/"],
    ["^(?P<a>[0-9", true, "{a}"],
    ["^(?P<oops", true, "(?P<oops"],
    ["(?P<id>\\d+)/", true, "{id}/"],
  ] as const)
    assert.equal(normalizeTemplate(raw, regex), want, raw);
  for (const [parts, want] of [
    [["/api", "/items"], "/api/items"],
    [["/api/", "/items"], "/api/items"],
    [["api/", "items/"], "/api/items/"],
    [["/v1", "users"], "/v1/users"],
    [["/items", ""], "/items"],
    [["/items", "/"], "/items/"],
    [["polls/", ""], "/polls/"],
    [["", ""], "/"],
    [[], "/"],
  ] as const)
    assert.equal(routePath([...parts]), want, parts.join(" + "));
});

// @req CODE-17
test("mounts: a router mounted twice is at both prefixes, a cycle is cut, an app is always a root, and a mount on an object that is no app is ignored", () => {
  assert.deepEqual(
    keys({
      "main.py": `from fastapi import FastAPI, APIRouter
app = FastAPI()
r1 = APIRouter(prefix="/r")
r2 = APIRouter(prefix="/s")
loose = APIRouter(prefix="/loose")
app.include_router(r1)
app.include_router(r1, prefix="/again")
r1.include_router(app)
r1.include_router(r2)
r2.include_router(r1)
nothing.include_router(loose)


@r1.get("/one")
def one(): ...


@r2.get("/two")
def two(): ...


@loose.get("/x")
def x(): ...


@app.get("/root")
def root(): ...
`,
    }),
    ["GET /r/one", "GET /again/r/one", "GET /r/s/two", "GET /again/r/s/two", "GET /loose/x", "GET /root"],
  );
  assert.deepEqual(
    keys({
      "app.py": `from flask import Flask, Blueprint
app = Flask(__name__)
bp = Blueprint("bp", __name__, url_prefix="/bp")
stray = Blueprint("stray", __name__, url_prefix="/stray")
app.register_blueprint(bp)
app.register_blueprint(bp, url_prefix="/other")
bp.register_blueprint(app)
unknown.register_blueprint(stray)


@bp.route("/p")
def p(): ...


@stray.route("/s")
def s(): ...
`,
    }),
    ["GET /bp/p", "GET /other/p", "GET /stray/s"],
  );
});

// @req CODE-17
test("what can't be read gives nothing rather than a guess: an f-string or computed template or prefix (a blueprint's own is rescued by register_blueprint's), and a verb its framework doesn't have", () => {
  assert.deepEqual(
    keys({
      "main.py": `from fastapi import FastAPI, APIRouter
from flask import Flask, Blueprint
app = FastAPI()
hidden = APIRouter()
fprefix = APIRouter(prefix=f"/{V}")
app.include_router(hidden, prefix=compute())
app.include_router(fprefix)
web = Flask(__name__)
bad = Blueprint("b", __name__, url_prefix=f"/{x}")
saved = Blueprint("s", __name__, url_prefix=f"/{x}")
web.register_blueprint(bad)
web.register_blueprint(saved, url_prefix="/saved")
web.add_url_rule("/bare")


@bad.route("/no")
def no(): ...


@saved.route("/yes")
def yes(): ...


@hidden.get("/h")
def h(): ...


@fprefix.get("/f")
def f(): ...


@app.get(f"/{dynamic}")
def dyn(): ...


@app.get(f"/plain")
def plain(): ...


@app.get(PATH)
def p(): ...


@app.route("/fastapi-has-no-route")
def r(): ...


@web.trace("/flask-has-no-trace")
def t(): ...


@app.get("/a" "/b")
def joined(): ...


PATH = "/const"
`,
    }),
    ["GET /bare", "GET /saved/yes", "GET /plain", "GET /const", "GET /a/b"],
  );
});

// @req CODE-17
test("names resolve through imports: re-exports, import a.b as c, a submodule imported from its package, aliased and dotted constructors, a star import, and constants for prefixes, plain, annotated or a module's", () => {
  const files: Files = {
    "main.py": `import fastapi
from api import router as api_router, API
import pkg.sub as sub
from pkg import sub as sub2
from ...toofar import nothing

app = fastapi.FastAPI()
app.include_router(api_router, prefix=API)
app.include_router(sub.router, prefix=sub.PREFIX)
app.include_router(sub2.other)
app.include_router(nothing)
app.include_router(sub.missing)
app.include_router(sub.router.deeper)
`,
    "api/__init__.py": "from .routes import router\nfrom .consts import API\n",
    "api/routes.py": 'from fastapi import APIRouter as R\nrouter = R()\n\n@router.get("/a")\ndef a(): ...\n',
    "api/consts.py": 'API: str = "/api"\n',
    "pkg/sub.py": `from fastapi import *
PREFIX = "/sub"
router = APIRouter()
other = APIRouter(prefix="/other")


@router.post("/b")
def b(): ...


@other.get("/c")
def c(): ...
`,
  };
  assert.deepEqual(keys(files), ["GET /api/a", "POST /sub/b", "GET /other/c"]);
  files["main.py"] += "import pkg\napp.include_router(pkg.sub.router, prefix=pkg.sub.PREFIX + '/x')\napp.include_router(pkg.sub.router, prefix='/again')\n";
  assert.deepEqual(keys(files), ["GET /api/a", "POST /sub/b", "POST /again/b", "GET /other/c"], "import pkg reaches pkg.sub's names");
});

// @req CODE-17
test("add_api_route and add_url_rule read their template and view by keyword as well as by position", () => {
  const eps = endpoints({
    "main.py": `from fastapi import FastAPI
from flask import Flask
app = FastAPI()
web = Flask(__name__)


def h(): ...


app.add_api_route(path="/kw", endpoint=h, methods=["POST"])
web.add_url_rule(rule="/rule", view_func=h)
web.add_url_rule("/pos", "pos", h)
`,
  });
  assert.deepEqual(
    eps.map((e) => `${e.method} ${e.path} ${e.handler}`),
    ["POST /kw h", "GET /rule h", "GET /pos h"],
  );
});

// @req CODE-17
test("Django includes: a cycle is cut, a file including itself is still a root, an include nothing in the project defines gives nothing, and a view that isn't a name is an endpoint without a handler", () => {
  const eps = endpoints({
    "root/urls.py": 'from django.urls import include, path\nurlpatterns = [path("a/", include("a.urls")), path("self/", include("root.urls")), path("ext/", include("django.contrib.auth.urls"))]\n',
    "a/urls.py": 'urlpatterns = [path("x/", v), path("b/", include("b.urls")), path("lam/", lambda r: None)]\n',
    "b/urls.py": 'urlpatterns = [path("y/", v), path("a/", include("a.urls"))]\n',
  });
  assert.deepEqual(pythonEndpointKeys(eps), ["ANY /a/x/", "ANY /a/lam/", "ANY /a/b/y/"]);
  assert.equal(eps.find((e) => e.path === "/a/lam/")?.handler, "", "a lambda view has no handler");
});

// @req CODE-17
test("Unicode names and templates read as written, and names like an object's own properties are only names", () => {
  assert.deepEqual(
    keys({
      "main.py": `from fastapi import FastAPI
appé = FastAPI()
constructor = FastAPI()
__proto__ = APIRouter(prefix="/proto")
constructor.include_router(__proto__)


@appé.get("/café/{naïve}")
def größe(naïve): ...


@__proto__.get("/x")
def toString(): ...
`,
      "web/urls.py": 'urlpatterns = [path("😀/<str:ключ>/", views.v)]\n',
    }),
    ["GET /café/{naïve}", "GET /proto/x", "ANY /😀/{ключ}/"],
  );
});

// @req CODE-17
test("poisoned input never throws and reads what it can: not text, binary, unterminated strings, unclosed brackets, deep nesting and a huge line", () => {
  const none = { file: "", module: "", imports: [], consts: [], apps: [], routes: [], mounts: [], urls: [] };
  for (const bad of [null, undefined, 42, {}, ["@app.get('/x')"]]) assert.deepEqual(readPythonFile(bad as unknown as string, bad as unknown as string), none);
  for (const bad of [null, undefined, 42, {}, [null, 1, { path: 1, text: 2 }, { path: "a.py" }]])
    assert.deepEqual(readPythonEndpoints(bad as unknown as { path: string; text: string }[]), []);
  const garbage = Array.from({ length: 4096 }, (_, i) => String.fromCharCode((i * 7919) % 65536)).join("");
  const head = "from fastapi import FastAPI\napp = FastAPI()\n";
  for (const text of [
    garbage,
    "@",
    "@app",
    "@app.get",
    "@app.get(",
    "@app.get()",
    "@app.get(42)\ndef x(): ...",
    "@app.get(methods=)\ndef x(): ...",
    "from",
    "from .",
    "from . import",
    "from a import (b as",
    "import",
    "import a as",
    "app =",
    "app = FastAPI(",
    "app.include_router(",
    "app.include_router()",
    "app.register_blueprint(bp, url_prefix=)",
    "urlpatterns =",
    "urlpatterns = [",
    "urlpatterns += [path(",
    "urlpatterns = [path(), include(), path(include())]",
    'urlpatterns = [path("a/", include(()))]',
    'urlpatterns = [path("a/", include())]',
    'urlpatterns = [path("a/", v))]',
    'x = """unterminated\n@app.get("/no")\n',
    "x = 'unterminated\n",
    "(".repeat(5000),
    "[".repeat(5000) + "]".repeat(5000),
    "urlpatterns = " + "[".repeat(5000),
    `@app.get(${"[".repeat(5000)}"/x"${"]".repeat(5000)})\ndef x(): ...`,
    "@".repeat(5000),
    head + "@app.get(\"/" + "a".repeat(200_000) + '")\ndef x(): ...\n',
  ])
    assert.doesNotThrow(() => readPythonEndpoints([{ path: "a.py", text: head + text }]), JSON.stringify(text.slice(0, 40)));
  assert.deepEqual(keys({ "a.py": head + '@app.get("/a"\ndef a(): ...\n@app.get("/b")\ndef b(): ...\n' }), ["GET /b"], "a def or decorator at column 0 ends an unclosed call");
  assert.deepEqual(keys({ "urls.py": 'urlpatterns = [\n    path("a/", v),\n    path("b/", v\n]\n' }), ["ANY /a/"], "a call closed by the wrong bracket is dropped");
  assert.deepEqual(keys({ "urls.py": 'urlpatterns = [path("a/", v))]\n' }), [], "so is a list");
  assert.deepEqual(keys({ "a.py": head + 'x = """\n@app.get("/no")\n' }), [], "an unterminated docstring runs to the end");
  assert.deepEqual(keys({ "a.py": head + "@app.get(42)\ndef x(): ...\n@app.get()\ndef y(): ...\n" }), [], "a template that isn't a string");
  assert.deepEqual(keys({ "a.py": head + '@app.api_route("/m", methods=METHODS)\ndef m(): ...\n' }), ["ANY /m"], "methods that can't be read are ANY");
});

// @req CODE-17
test("planted secrets are never kept: URLs with userinfo, env names and defaults, keys in constants, settings and handler defaults, a URL or user info in a route or URL template, and a webhook key or base64 value in a path-like constant", () => {
  const secrets = ["s3cr3t-P4ss", "db.internal.example", "SUPER_SECRET_ENV", "sk_live_51Hx", "whsec_abc123", "fallback-pass", "postgresql://", "tok3n-Ab9", "pw0rd-Zz1", "aB3dE5fG7hJ9kL1mN3pQ5rS7", "4AAQSkZJRgABAQEASABIAAD"];
  const files: Files = {
    "config.py": `import os
DATABASE_URL = "postgresql://admin:s3cr3t-P4ss@db.internal.example:5432/app"
TOKEN = os.environ.get("SUPER_SECRET_ENV", "fallback-pass")
STRIPE = "sk_live_51Hx"
API = "/api"
`,
    "main.py": `from fastapi import FastAPI
from flask import Flask
from config import API, STRIPE
app = FastAPI()
web = Flask(__name__)
web.config["SECRET_KEY"] = "whsec_abc123"


@app.get(API + "/x")
def x(token: str = "sk_live_51Hx"):
    return STRIPE


@app.get("/pay", dependencies=[Depends(key("whsec_abc123"))])
def pay(): ...


@app.get("/@{user}")
def profile(user): ...
`,
    "hooks.py": `import responses
from django.urls import path, re_path
SLACK = "/services/T0A1B2C3D/B0E4F5G6H/aB3dE5fG7hJ9kL1mN3pQ5rS7"
IMAGE = "/9j/4AAQSkZJRgABAQEASABIAAD"
STATIC = "/static/app_v2/2024-release"


@responses.get("https://u:tok3n-Ab9@host.example/x")
def mocked(): ...


@responses.patch("user:pw0rd-Zz1@vault.example/y")
def mocked_too(): ...


links = [url("https://u:tok3n-Ab9@host.example/z", v)]
urlpatterns = [path("ok/", v), re_path(r"^(?P<email>[^@/]+)/profile/$", v)]
`,
  };
  const facts = project(files).map((f) => readPythonFile(f.path, f.text));
  const out = JSON.stringify([facts, endpoints(files)]);
  for (const s of secrets) assert.ok(!out.includes(s), `${s} is not kept`);
  assert.deepEqual(keys(files), ["GET /pay", "GET /@{user}", "ANY /ok/", "ANY /{email}/profile/"], "an @ in a path or a regex is kept");
  assert.deepEqual(facts[2]!.consts, [{ name: "STATIC", value: "/static/app_v2/2024-release" }], "a path of words is kept");
});

/** Steps the reader takes over `files`, from the counter passed in. */
const workOf = (files: { path: string; text: string }[]) => {
  const work = { n: 0 };
  readPythonEndpoints(files, { work });
  return work.n;
};

/** Every `.py` file under `dir`, with its path relative to it. */
function pyFiles(dir: string, prefix = ""): { path: string; text: string }[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((e) =>
      e.isDirectory() ? pyFiles(dir, `${prefix}${e.name}/`) : e.name.endsWith(".py") ? [{ path: `${prefix}${e.name}`, text: readFileSync(join(dir, prefix, e.name), "utf8") }] : [],
    );
}

const CORPUS = join(import.meta.dirname, "corpus", "endpoints-python");
const single = (text: string) => [{ path: "a.py", text }];
const many = (n: number, make: (i: number) => [string, string]) => Array.from({ length: n }, (_, i) => make(i)).map(([path, text]) => ({ path, text }));

// @req CODE-17
test("linear work: doubling the input at most doubles the steps, pathological mounts, includes, brackets, constants, apps and imported URL calls included", () => {
  const corpus = pyFiles(join(CORPUS, "fixtures", "fa03-nested"));
  const app = "from fastapi import FastAPI, APIRouter\napp = FastAPI()\n";
  const units: [string, (k: number) => { path: string; text: string }[]][] = [
    ["corpus projects", (k) => Array.from({ length: k }, (_, i) => corpus.map((f) => ({ path: `p${i}/${f.path}`, text: f.text }))).flat()],
    ["many routes", (k) => single(app + '@app.get("/x/{id}")\ndef x(id): ...\n'.repeat(50 * k))],
    ["mount chain", (k) => single(app + Array.from({ length: 20 * k }, (_, i) => `r${i} = APIRouter(prefix="/r")\nr${i}.include_router(r${i + 1})\n@r${i}.get("/x")\ndef x(): ...\n`).join("") + "app.include_router(r0)\n")],
    ["mount diamond", (k) => single(app + Array.from({ length: 20 * k }, (_, i) => `r${i + 1} = APIRouter(prefix="/r")\nr${i}.include_router(r${i + 1})\nr${i}.include_router(r${i + 1}, prefix="/b")\n@r${i}.get("/x")\ndef x(): ...\n`).join("") + "r0 = APIRouter()\napp.include_router(r0)\n")],
    ["include chain", (k) => many(20 * k, (i) => [`m${i}/urls.py`, `urlpatterns = [path("x/", v), path("n/", include("m${i + 1}.urls"))]\n`])],
    ["include diamond", (k) => many(20 * k, (i) => [`m${i}/urls.py`, `urlpatterns = [path("x/", v), path("a/", include("m${i + 1}.urls")), path("b/", include("m${i + 1}.urls"))]\n`])],
    ["re-export chain", (k) => many(20 * k, (i) => [`m${i}.py`, `from m${i + 1} import router\nfrom fastapi import FastAPI\napp = FastAPI()\napp.include_router(router)\n`])],
    ["unclosed brackets", (k) => single(app + "@app.get(" + "(".repeat(50 * k) + "\n")],
    ["nested lists", (k) => single("urlpatterns = " + "[".repeat(50 * k) + "path('x/', v)" + "]".repeat(50 * k) + "\n")],
    ["unterminated strings", (k) => single(app + "x = '\n".repeat(50 * k))],
    ["decorators", (k) => single(app + "@app.get('/x')\n".repeat(50 * k) + "def x(): ...\n")],
    ["imports", (k) => single("from a import " + Array.from({ length: 50 * k }, (_, i) => `n${i} as m${i}`).join(", ") + "\n")],
    ["constants", (k) => single(Array.from({ length: 50 * k }, (_, i) => `C${i} = "/c${i}"\n`).join(""))],
    ["apps", (k) => single("from fastapi import APIRouter\n" + Array.from({ length: 50 * k }, (_, i) => `r${i} = APIRouter()\n`).join(""))],
    [
      "imports and URL entries",
      (k) => single("from django.urls import path\nfrom v import " + Array.from({ length: 50 * k }, (_, i) => `v${i}`).join(", ") + "\nurlpatterns = [\n" + 'path("x/", v0),\n'.repeat(50 * k) + "]\n"),
    ],
  ];
  for (const [what, make] of units) {
    const w1 = workOf(make(20));
    const w2 = workOf(make(40));
    const chars = make(40).reduce((a, f) => a + f.text.length, 0);
    assert.ok(w1 > 0, `${what}: the counter passed in is counted`);
    assert.ok(w2 <= 2.2 * w1, `${what}: ${w1} -> ${w2}`);
    assert.ok(w2 <= 40 * chars, `${what}: ${w2} steps for ${chars} chars`);
  }
});

// @req CODE-17
test("the sealed endpoints-python corpus passes the detector gate: recall and precision Wilson 95% lower bounds of at least 0.90 on at least 150 predictions", (t) => {
  const expect = JSON.parse(readFileSync(join(CORPUS, "expect.json"), "utf8")) as CorpusExpect;
  const fixtures = [...new Set([...expect.positives, ...expect.negatives].map((l) => l.fixture))];
  const found = Object.fromEntries(fixtures.map((f) => [f, pythonEndpointKeys(readPythonEndpoints(pyFiles(join(CORPUS, f))))]));
  const score = scoreCorpus(expect, found);
  const gate = accuracyGate(score, expect.gate);
  t.diagnostic(`endpoints-python: TP ${score.tp} FP ${score.fp} of ${score.positives} positives; recall lower ${gate.recall.lower?.toFixed(3)}, precision lower ${gate.precision.lower?.toFixed(3)} at n ${gate.precision.n}`);
  for (const [fw, c] of Object.entries(score.byFramework)) t.diagnostic(`${fw}: TP ${c.tp} FP ${c.fp} of ${c.positives}`);
  for (const m of score.missed) t.diagnostic(`missed ${m.fixture}: ${m.key}`);
  for (const m of score.extra) t.diagnostic(`extra ${m.fixture}: ${m.key}`);
  assert.equal(expect.gate, "detector");
  assert.deepEqual(gate.reasons, []);
  assert.equal(gate.pass, true);
});
