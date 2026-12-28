from django.db import models


class Place(models.Model):
    name = models.CharField(max_length=50)
    address = models.CharField(max_length=80)
    latitude = models.FloatField(null=True)
    longitude = models.FloatField(null=True)


class Restaurant(Place):
    serves_hot_dogs = models.BooleanField(default=False)
    serves_pizza = models.BooleanField(default=False)


class Bar(Place):
    has_happy_hour = models.BooleanField(default=True)


class Supplier(models.Model):
    name = models.CharField(max_length=50)
    customer = models.ForeignKey(Restaurant, on_delete=models.CASCADE)
    rating = models.SmallIntegerField(null=True)


class CachedPlace(Place):
    class Meta:
        proxy = True

    def refresh(self):
        pass
