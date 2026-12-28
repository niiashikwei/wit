from flask import Blueprint, redirect, render_template, url_for

from .auth import login_required

bp = Blueprint("blog", __name__)


@bp.route("/")
def index():
    return render_template("blog/index.html", posts=[])


@bp.route("/create", methods=("GET", "POST"))
@login_required
def create():
    return render_template("blog/create.html")


@bp.route("/<int:id>/update", methods=("GET", "POST"))
@login_required
def update(id):
    return render_template("blog/update.html")


@bp.route("/<int:id>/delete", methods=("POST",))
@login_required
def delete(id):
    return redirect(url_for("blog.index"))


@bp.app_template_filter("shout")
def shout(s):
    return s.upper()
