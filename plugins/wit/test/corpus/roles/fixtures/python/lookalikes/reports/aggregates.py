from django.db import models
from django.db.models import Aggregate, FloatField


class Median(Aggregate):
    function = "PERCENTILE_CONT"
    output_field = FloatField()


class GroupConcat(models.Aggregate):
    function = "GROUP_CONCAT"
