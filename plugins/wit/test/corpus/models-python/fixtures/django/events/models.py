from datetime import timedelta

from django.contrib.postgres.fields import ArrayField
from django.db.models import (
    CASCADE,
    SET_NULL,
    BooleanField,
    CharField,
    DateTimeField,
    DurationField,
    ForeignKey,
    JSONField,
    Model,
    OneToOneField,
    PositiveIntegerField,
    TextField,
)


class Venue(Model):
    name: CharField = CharField(max_length=120)
    city = CharField(max_length=80)
    capacity = PositiveIntegerField(default=0)
    amenities = ArrayField(CharField(max_length=40), default=list, blank=True)


class Event(Model):
    venue = ForeignKey(Venue, on_delete=SET_NULL, null=True, related_name="events")
    title = CharField(max_length=200)
    starts_at = DateTimeField()
    duration = DurationField(default=timedelta(hours=2))
    is_public = BooleanField(default=True)
    metadata = JSONField(default=dict, blank=True)

    def ends_at(self):
        return self.starts_at + self.duration


class Ticket(Model):
    event = ForeignKey(Event, on_delete=CASCADE, related_name="tickets")
    holder_name = CharField(max_length=120)
    seat = CharField(max_length=8, blank=True)
    checked_in = BooleanField(default=False)


class Recording(Model):
    event = OneToOneField(Event, on_delete=CASCADE, related_name="recording")
    url = CharField(max_length=500)
    transcript = TextField(blank=True)


class Speaker(Model):
    name = CharField(max_length=120)
    bio = TextField(blank=True)
    events = ArrayField(PositiveIntegerField(), default=list)
    home_venue = ForeignKey("events.Venue", on_delete=SET_NULL, null=True, db_column="venue_ref")
