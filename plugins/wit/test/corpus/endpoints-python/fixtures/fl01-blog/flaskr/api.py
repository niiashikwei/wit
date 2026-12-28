from flask import Blueprint, jsonify

api_bp = Blueprint("api", __name__, url_prefix="/api")


@api_bp.get("/posts")
def posts():
    return jsonify([])


@api_bp.post("/posts")
def new_post():
    return jsonify({}), 201


@api_bp.delete("/posts/<int:post_id>")
def delete_post(post_id):
    return "", 204


@api_bp.errorhandler(404)
def not_found(e):
    return jsonify(error=str(e)), 404
