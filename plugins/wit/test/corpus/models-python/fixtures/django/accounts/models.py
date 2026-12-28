import uuid

from django.conf import settings
from django.contrib.auth.models import AbstractUser, Group
from django.contrib.auth.models import User as AuthUser
from django.db import models


class Profile(models.Model):
    user = models.OneToOneField(AuthUser, on_delete=models.CASCADE, primary_key=True)
    bio = models.TextField(blank=True)
    avatar = models.ImageField(upload_to="avatars/", blank=True)
    birth_date = models.DateField(null=True, blank=True)
    website = models.URLField(blank=True)

    class Meta:
        db_table = "user_profiles"


class Address(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="addresses")
    line1 = models.CharField(max_length=255)
    line2 = models.CharField(max_length=255, blank=True)
    city = models.CharField(max_length=100)
    postcode = models.CharField(max_length=20, db_column="postal_code")
    country = models.CharField(max_length=2)
    is_default = models.BooleanField(default=False)


class Team(models.Model):
    name = models.CharField(max_length=100)
    group = models.OneToOneField(Group, on_delete=models.CASCADE)
    lead = models.ForeignKey(Profile, on_delete=models.SET_NULL, null=True)
    members = models.ManyToManyField(AuthUser, related_name="teams")

    class Meta:
        db_table = "accounts_teams"
        unique_together = [("name", "group")]


class Membership(models.Model):
    team = models.ForeignKey(Team, on_delete=models.CASCADE)
    user = models.ForeignKey("auth.User", on_delete=models.CASCADE)
    role = models.CharField(max_length=20, default="member")
    joined = models.DateTimeField(auto_now_add=True)
