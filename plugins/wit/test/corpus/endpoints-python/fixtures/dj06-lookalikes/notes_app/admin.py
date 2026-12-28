from django.contrib import admin
from django.urls import path

from .models import Note


@admin.register(Note)
class NoteAdmin(admin.ModelAdmin):
    def get_urls(self):
        urls = super().get_urls()
        extra = [path("stats/", self.admin_site.admin_view(self.stats))]
        return extra + urls

    def stats(self, request):
        return None
