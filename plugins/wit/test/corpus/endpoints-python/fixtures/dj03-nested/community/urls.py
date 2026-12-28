from django.urls import path, re_path

from . import views

urlpatterns = [
    path("", views.index),
    path("threads/<int:thread_id>/", views.thread),
    path("threads/<int:thread_id>/reply/", views.reply),
    re_path(r"^u/(?P<name>[-\w]+)/$", views.user),
]
urlpatterns += [
    path("search/", views.search),
]
