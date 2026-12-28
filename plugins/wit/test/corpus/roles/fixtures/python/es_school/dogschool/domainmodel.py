from __future__ import annotations

from eventsourcing.domain import Aggregate, event


class Dog(Aggregate):
    @event("Registered")
    def __init__(self, name: str) -> None:
        self.name = name
        self.tricks: list[str] = []

    @event("TrickAdded")
    def add_trick(self, trick: str) -> None:
        self.tricks.append(trick)


class School(Aggregate):
    class Created(Aggregate.Created):
        name: str

    class Joined(Aggregate.Event):
        dog_id: str

    @event(Joined)
    def join(self, dog_id: str) -> None:
        self.dogs.append(dog_id)
