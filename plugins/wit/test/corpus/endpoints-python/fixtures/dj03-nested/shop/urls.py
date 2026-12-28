from django.urls import path

from . import views

urlpatterns = [
    path("", views.catalog, name="catalog"),
    path("p/<slug:slug>/", views.product, name="product"),
    path("cart/", views.cart, name="cart"),
    path("checkout/", views.checkout, name="checkout"),
]
