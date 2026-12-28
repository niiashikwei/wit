from flask import Blueprint, render_template

admin = Blueprint("admin", __name__, url_prefix="/admin", template_folder="templates")


@admin.route("/")
def dashboard():
    return render_template("admin/index.html")


@admin.route("/users", methods=["GET", "POST"])
def users():
    return render_template("admin/users.html")


@admin.context_processor
def inject():
    return {"section": "admin"}


@admin.app_errorhandler(500)
def oops(e):
    return render_template("500.html"), 500
