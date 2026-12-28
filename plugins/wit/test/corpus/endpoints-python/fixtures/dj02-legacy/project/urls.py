from django.conf import settings
from django.conf.urls import include, url
from django.conf.urls.static import static

from accounts import views as account_views

urlpatterns = [
    url(r'^$', account_views.home, name='home'),
    url(r'^accounts/', include('accounts.urls')),
    url(r'^api/(?P<version>v[12])/', include('api.urls')),
] + static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)

if settings.DEBUG:
    import debug_toolbar
    urlpatterns += [
        url(r'^__debug__/', include(debug_toolbar.urls)),
    ]
