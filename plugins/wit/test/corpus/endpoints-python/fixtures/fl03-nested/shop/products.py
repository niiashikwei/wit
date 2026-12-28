from flask import Blueprint

products = Blueprint("products", __name__, url_prefix="/products")


@products.get("/")
def list_products():
    return []


@products.get("/<int:pid>")
def get_product(pid):
    return {}


@products.post("/")
def create_product():
    return {}, 201


@products.put("/<int:pid>")
def update_product(pid):
    return {}


@products.delete("/<int:pid>")
def delete_product(pid):
    return "", 204
