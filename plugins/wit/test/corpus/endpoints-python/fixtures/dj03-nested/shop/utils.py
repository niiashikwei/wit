from pathlib import Path

from django.urls import path, reverse

BASE = Path(__file__).resolve().parent


def media_path(name):
    return BASE / "media" / name


def build_route(view):
    # Not wired into any urlpatterns: a helper that makes one on demand.
    return path("generated/", view)


def link(slug):
    return reverse("shop:product", kwargs={"slug": slug})
