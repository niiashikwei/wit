from django.urls import path

from . import views

# urlpatterns = [
#     path("legacy/", views.legacy),
# ]

LEGACY = """
urlpatterns = [path("old/", views.old)]
"""

urlpatterns = [
    path("", views.home),
    path("robots.txt", views.robots),
    path("sitemap.xml", views.sitemap),
    path("café/", views.cafe),
    path("😀/", views.emoji),
]

handler404 = "web.views.not_found"
