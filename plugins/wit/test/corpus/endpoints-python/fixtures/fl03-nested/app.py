from flask import Flask

from shop.api import api
from shop.admin import admin

app = Flask(__name__)
app.register_blueprint(api, url_prefix="/api")
app.register_blueprint(admin)
