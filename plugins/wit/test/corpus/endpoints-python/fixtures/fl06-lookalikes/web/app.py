"""Not routes, though they look like them.

    @app.route("/admin", methods=["GET", "POST"])
    def admin(): ...

    bp = Blueprint("x", __name__, url_prefix="/x")
"""
import requests
from flask import Flask, g, jsonify, request, url_for
from werkzeug.routing import Rule

from .signals import bus

app = Flask(__name__)
rule = Rule("/raw/<id>", endpoint="raw")


@app.before_first_request
def warm():
    requests.get("https://cache.example.com/warm")


@app.url_value_preprocessor
def pull_lang(endpoint, values):
    g.lang = values.pop("lang", None) if values else None


@app.url_defaults
def add_lang(endpoint, values):
    values.setdefault("lang", "en")


@app.teardown_request
def teardown(exc):
    pass


@app.context_processor
def inject_user():
    return {"user": g.get("user")}


@bus.route("orders.created")
def on_order(evt):
    return evt


@app.route("/", methods=["GET"])
def index():
    # @app.route("/secret")
    return jsonify(home=url_for("index"))


@app.route("/upload", methods=["POST"])
def upload():
    f = request.files.get("file")
    r = requests.post("https://store.example.com/blobs", data=f)
    requests.put("https://store.example.com/index", json={"id": r.json()["id"]})
    return jsonify(ok=True), 201


def proxy(path):
    upstream = requests.request("GET", "https://upstream.example.com/" + path)
    return upstream.content


HELP = '@app.route("/help")'
TEMPLATE = """
@bp.route("/b")
def b(): pass
"""
