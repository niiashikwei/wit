from flask import Flask

app = Flask(__name__)

from app import views, api  # noqa: E402,F401
