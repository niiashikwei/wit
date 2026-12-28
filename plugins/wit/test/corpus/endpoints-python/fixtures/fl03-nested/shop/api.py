from flask import Blueprint

from .products import products
from .carts import carts

api = Blueprint("api", __name__)
api.register_blueprint(products)
api.register_blueprint(carts, url_prefix="/carts")


@api.get("/status")
def status():
    return {"ok": True}
