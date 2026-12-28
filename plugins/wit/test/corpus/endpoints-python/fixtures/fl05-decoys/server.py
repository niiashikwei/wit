from flask import Flask

app = Flask(__name__)
cache = {}


@app.route("/")
def index():
    return "ok"


@app.route("/items", methods=["POST"])
def create():
    return {}, 201


@app.cli.command("seed")
def seed():
    """Seed the db: equivalent to @app.route("/seed")."""
    cache.clear()


@app.teardown_appcontext
def close(exc):
    pass


@app.shell_context_processor
def ctx():
    return {"cache": cache}
