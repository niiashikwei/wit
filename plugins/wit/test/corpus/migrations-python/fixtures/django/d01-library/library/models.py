from django.db import models


class Author(models.Model):
    name = models.CharField(max_length=200)


class Genre(models.Model):
    name = models.CharField(max_length=60, unique=True)

    class Meta:
        ordering = ["name"]


class Book(models.Model):
    title = models.CharField(max_length=200)
    isbn = models.CharField(max_length=13, unique=True)
    published_on = models.DateField()
    pages = models.PositiveIntegerField()
    writer = models.ForeignKey(Author, on_delete=models.CASCADE, related_name="books")
    genres = models.ManyToManyField(Genre, blank=True)

    class Meta:
        indexes = [models.Index(fields=["title"])]
