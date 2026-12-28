from django.contrib.contenttypes.fields import GenericForeignKey, GenericRelation
from django.contrib.contenttypes.models import ContentType
from django.db import models


class Customer(models.Model):
    name = models.CharField(max_length=200)
    vat_number = models.CharField(max_length=20, blank=True)
    notes = GenericRelation("Note")

    class Meta:
        app_label = "payments"


class Invoice(models.Model):
    customer = models.ForeignKey(to="Customer", on_delete=models.PROTECT)
    number = models.CharField(max_length=30, unique=True)
    issued_on = models.DateField()
    total = models.DecimalField(max_digits=12, decimal_places=2)
    paid = models.BooleanField(default=False)

    class Meta:
        app_label = "payments"
        unique_together = ("customer", "number")
        get_latest_by = "issued_on"


class LegacyLedger(models.Model):
    entry_id = models.IntegerField(primary_key=True, db_column="ENTRY_ID")
    account = models.CharField(max_length=20, db_column="ACCT")
    amount = models.DecimalField(max_digits=14, decimal_places=2, db_column="AMT")
    posted = models.DateTimeField(db_column="POSTED_AT")

    class Meta:
        managed = False
        db_table = "LEDGER_ENTRIES"


class Note(models.Model):
    content_type = models.ForeignKey(ContentType, on_delete=models.CASCADE)
    object_id = models.PositiveIntegerField()
    content_object = GenericForeignKey("content_type", "object_id")
    text = models.TextField()

    class Meta:
        indexes = [models.Index(fields=["content_type", "object_id"])]
