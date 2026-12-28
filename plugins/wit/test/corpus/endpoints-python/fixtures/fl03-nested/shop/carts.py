from flask import Blueprint, request

carts = Blueprint("carts", __name__, url_prefix="/cart")


@carts.route("/<uuid:cart_id>", methods=["GET"])
def get_cart(cart_id):
    return {}


@carts.route("/<uuid:cart_id>/items", methods=["POST"])
def add_item(cart_id):
    return request.json, 201


@carts.route("/<uuid:cart_id>/items/<int:line>", methods=["DELETE"])
def remove_item(cart_id, line):
    return "", 204
