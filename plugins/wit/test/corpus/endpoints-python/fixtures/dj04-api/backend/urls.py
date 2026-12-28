from django.urls import include, path
from django.views.generic.base import RedirectView

urlpatterns = [
    path("", RedirectView.as_view(url="/api/"), name="root"),
    path("api/", include("notes.urls")),
    path("accounts/", include("django.contrib.auth.urls")),
]
