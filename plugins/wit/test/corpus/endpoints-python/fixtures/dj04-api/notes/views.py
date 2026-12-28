import requests
from django.http import JsonResponse
from django.views import View
from django.views.decorators.http import require_http_methods


class NoteList(View):
    def get(self, request):
        return JsonResponse({"notes": []})

    def post(self, request):
        return JsonResponse({}, status=201)


class NoteDetail(View):
    def get(self, request, pk):
        return JsonResponse({})


@require_http_methods(["GET"])
def note_export(request, pk, fmt):
    return JsonResponse({})


def stats(request):
    r = requests.get("https://metrics.example.com/notes")
    return JsonResponse(r.json())
