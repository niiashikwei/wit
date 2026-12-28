from dataclasses import dataclass, field
from datetime import datetime


@dataclass(frozen=True)
class ShipmentId:
    value: str


@dataclass
class Shipment:
    id: ShipmentId
    order_ref: str
    items: list[str] = field(default_factory=list)
    dispatched_at: datetime | None = None

    def dispatch(self, when: datetime) -> None:
        if self.dispatched_at:
            raise ValueError("already dispatched")
        self.dispatched_at = when
