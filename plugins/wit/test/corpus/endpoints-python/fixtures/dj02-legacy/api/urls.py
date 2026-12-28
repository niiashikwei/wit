from django.conf.urls import url

from api import views

urlpatterns = [
    url(r'^items/$', views.items),
    url(r'^items/(?P<pk>\d+)/$', views.item),
    url(r'^items/(?P<pk>\d+)/history/$', views.item_history),
]
