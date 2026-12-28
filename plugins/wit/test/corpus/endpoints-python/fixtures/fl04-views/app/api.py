from flask import Blueprint, jsonify

from app import app

bp = Blueprint("v1", __name__)


@bp.route("/ping")
def ping():
    return jsonify("pong")


@bp.route("/time", methods=["GET", "HEAD"])
def time():
    return jsonify(0)


app.register_blueprint(bp, url_prefix="/api/v1")
