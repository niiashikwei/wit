import os.path

from django.contrib.auth import logout
from django.shortcuts import redirect, render

UPLOADS = os.path.join(os.path.dirname(__file__), "uploads")


def home(request):
    return render(request, "home.html")


def login_view(request):
    return render(request, "login.html")


def logout_view(request):
    logout(request)
    return redirect("home")


def signup(request):
    return render(request, "signup.html")


def profile(request, username):
    avatar = os.path.join(UPLOADS, username + ".png")
    return render(request, "profile.html", {"avatar": avatar})


def reset(request, uidb64, token):
    return redirect("login")
