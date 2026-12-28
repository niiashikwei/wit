from django.urls import path, re_path

from . import views

app_name = "blog"
urlpatterns = [
    path("", views.post_list, name="post_list"),
    path("<int:year>/<int:month>/<slug:slug>/", views.post_detail, name="post_detail"),
    path("tag/<str:tag>/", views.by_tag, name="by_tag"),
    re_path(r"^archive/(?P<year>[0-9]{4})/$", views.archive, name="archive"),
    path("feed/", views.LatestPostsFeed(), name="feed"),
]
