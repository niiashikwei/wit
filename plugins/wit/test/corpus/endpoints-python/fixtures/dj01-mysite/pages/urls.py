from django.urls import path
from django.views.generic import TemplateView

from .views import contact, home

urlpatterns = [
    path("", home, name="home"),
    path("about/", TemplateView.as_view(template_name="about.html"), name="about"),
    path("contact/", contact, name="contact"),
]
