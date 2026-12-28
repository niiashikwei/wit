import os
from os import path as osp
from pathlib import Path

import requests
from django.conf import settings
from django.http import FileResponse, JsonResponse
from django.shortcuts import redirect
from django.urls import path as url_path, reverse, reverse_lazy
from django.views.decorators.cache import cache_page
from django.views.decorators.http import require_GET, require_POST

EXPORTS = Path(settings.BASE_DIR) / "exports"
success_url = reverse_lazy("index")


@cache_page(60)
def index(request):
    return JsonResponse({"notes": []})


@require_GET
def detail(request, pk):
    return JsonResponse({"pk": pk})


@require_POST
def print_pdf(request, pk):
    out = os.path.join(EXPORTS, f"{pk}.pdf")
    if not osp.exists(out):
        requests.post("https://render.example.com/pdf", json={"pk": pk})
    return FileResponse(open(out, "rb"))


def drafts(request):
    return redirect(reverse("index"))


def make_route():
    return url_path("generated/", drafts)
