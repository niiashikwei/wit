from django.db import models


class Customer(models.Model):
    name = models.CharField(max_length=100)


class CustomerEntity(models.Model):
    customer = models.ForeignKey(Customer, on_delete=models.CASCADE)
