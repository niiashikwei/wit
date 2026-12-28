from eventsourcing.domain import aggregate, event


@aggregate
class Trainer:
    def __init__(self, name: str) -> None:
        self.name = name


@aggregate("Opened")
class Session:
    def __init__(self, trainer_id: str) -> None:
        self.trainer_id = trainer_id

    @event("Closed")
    def close(self) -> None:
        self.closed = True
