from django.db import models

# class Archive(models.Model):
#     title = models.CharField(max_length=100)
#     stored = models.DateTimeField()

LEGACY = """
class Legacy(models.Model):
    name = models.CharField(max_length=10)
"""


def make_model(name):
    class Dynamic(models.Model):
        value = models.IntegerField()

    return Dynamic


class Notebook(models.Model):
    title = models.CharField(max_length=100)
    color = models.CharField(max_length=7, default="#ffffff")
    pinned = models.BooleanField(default=False)

    def make_page(self):
        page_size = models.IntegerField(default=10)
        return page_size

    class Helper:
        label = models.CharField(max_length=10)


class Note(models.Model):
    notebook = models.ForeignKey(Notebook, on_delete=models.CASCADE)
    heading = models.CharField(max_length=200); body = models.TextField()
    created = models.DateTimeField(
        auto_now_add=True,
    )
    word_count = models.IntegerField(
        default=0
    )  # updated by a signal
    attachment = \
        models.FileField(upload_to="notes/", blank=True)
    reminder = models.DateTimeField(null=True)  # models.CharField(max_length=5)


class Reminder(models.Model):
    note = models.ForeignKey("Note", on_delete=models.CASCADE)
    when = models.DateTimeField()
    message = "remind me"
    sent = models.BooleanField(default=False)
