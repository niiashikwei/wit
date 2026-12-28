import os

from flask import Flask


def create_app(test_config=None):
    app = Flask(__name__, instance_relative_config=True)
    app.config.from_mapping(
        SECRET_KEY="dev",
        DATABASE=os.path.join(app.instance_path, "flaskr.sqlite"),
    )

    @app.route("/hello")
    def hello():
        return "Hello, World!"

    from . import auth, blog
    from .api import api_bp

    app.register_blueprint(auth.bp)
    app.register_blueprint(blog.bp)
    app.register_blueprint(api_bp, url_prefix="/api/v1")
    app.add_url_rule("/", endpoint="index")

    return app
