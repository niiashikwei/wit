from django.urls import path

from notes.views import NoteDetail, NoteList, note_export, stats

urlpatterns = [
    path("notes/", NoteList.as_view(), name="note-list"),
    path("notes/<uuid:pk>/", NoteDetail.as_view(), name="note-detail"),
    path("notes/<uuid:pk>/export.<str:fmt>", note_export, name="note-export"),
    path("stats/", stats),
    path(route="tags/", view=stats, name="tags"),
]
