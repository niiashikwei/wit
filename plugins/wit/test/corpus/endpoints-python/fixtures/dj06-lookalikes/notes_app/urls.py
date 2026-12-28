"""URLs for notes.

    path("drafts/", views.drafts)  # removed in 3.0
"""
from django.urls import path, re_path

from . import views

# path("trash/", views.trash),

urlpatterns = [
    path("", views.index, name="index"),
    # path("archive/", views.archive),
    path("<int:pk>/", views.detail, name="detail"),
    re_path(r"^print/(?P<pk>[0-9]+)\.pdf$", views.print_pdf),
]

draft_patterns = [path("drafts/", views.drafts)]
