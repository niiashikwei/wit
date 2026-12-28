from django.urls import include, path

from shop import views as shop_views

extra_patterns = [
    path("reports/", shop_views.report),
    path("charge/", shop_views.charge),
]

unused_patterns = [
    path("old-checkout/", shop_views.old_checkout),
]

urlpatterns = [
    path("community/", include("community.urls")),
    path("credit/", include(extra_patterns)),
    path("shop/", include(("shop.urls", "shop"), namespace="shop")),
    path("api/", include([
        path("v1/", include("shop.api_urls")),
        path("health/", shop_views.health),
    ])),
]
