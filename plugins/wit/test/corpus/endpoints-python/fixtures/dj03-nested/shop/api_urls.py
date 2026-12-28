from django.urls import path

from .api import ProductDetail, ProductList

urlpatterns = [
    path("products/", ProductList.as_view()),
    path("products/<int:pk>/", ProductDetail.as_view()),
]
