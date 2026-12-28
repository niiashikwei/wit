from flask import render_template

from app import app


@app.route("/")
@app.route("/index")
def index():
    return render_template("index.html")


@app.route("/about/")
def about():
    return render_template("about.html")


def contact():
    return render_template("contact.html")


app.add_url_rule("/contact", "contact", contact, methods=["GET", "POST"])
app.add_url_rule("/legal", view_func=about)
