from django.db import models
from django.utils import timezone


class SoftDeleteMixin:
    """A plain mixin: Django ignores fields declared on a class that is no model."""

    deleted_at = models.DateTimeField(null=True, blank=True)

    def soft_delete(self):
        self.deleted_at = timezone.now()
        self.save(update_fields=["deleted_at"])


class SlugMixin(object):
    slug = models.SlugField(max_length=100)


class UUIDModel(models.Model):
    uuid = models.UUIDField(unique=True, editable=False)

    class Meta:
        abstract = True


class TrackedModel(UUIDModel):
    created_by = models.ForeignKey("auth.User", null=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta(UUIDModel.Meta):
        abstract = True


class AuditLog(SoftDeleteMixin, TrackedModel):
    action = models.CharField(max_length=40)
    payload = models.JSONField(default=dict)


class Setting(SlugMixin, models.Model):
    key = models.CharField(max_length=100, unique=True)
    value = models.TextField()
