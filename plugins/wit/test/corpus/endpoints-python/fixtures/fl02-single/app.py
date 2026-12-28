"""Notes service.

Run it with ``flask --app app run``. The old routes looked like::

    @app.route("/v0/notes")
"""
import requests
from flask import Flask, abort, jsonify, request

app = Flask(__name__)
NOTES = {}

# @app.route("/admin")
# def admin():
#     ...


@app.before_request
def auth():
    if request.headers.get("X-Key") != "k":
        abort(401)


@app.after_request
def headers(resp):
    resp.headers["X-Frame-Options"] = "DENY"
    return resp


@app.errorhandler(404)
def not_found(e):
    return jsonify(error="not found"), 404


@app.template_filter("money")
def money(v):
    return f"${v:.2f}"


@app.route("/")
def index():
    return "notes"


@app.route("/notes", methods=["GET", "POST"])
def notes():
    if request.method == "POST":
        NOTES[len(NOTES)] = request.json
    return jsonify(NOTES)


@app.route("/notes/<int:note_id>", methods=["GET", "PUT", "DELETE"])
def note(note_id):
    return jsonify(NOTES.get(note_id))


@app.route("/notes/<int:note_id>/share", methods=['post'])
def share(note_id):
    r = requests.post("https://share.example.com/api", json=NOTES[note_id])
    return jsonify(r.json())


@app.get("/users/<username>")
def profile(username):
    return jsonify(user=username)


@app.patch("/users/<username>")
def patch_profile(username):
    return jsonify(user=username)


@app.route("/files/<path:subpath>")
def files(subpath):
    return subpath


@app.route(
    "/search",
    methods=["GET"],
    strict_slashes=False,
)
def search():
    q = request.args.get("q", "")
    upstream = requests.get("https://search.example.com", params={"q": q})
    return jsonify(upstream.json())


def mark(path):
    return "@app.route('" + path + "')"
