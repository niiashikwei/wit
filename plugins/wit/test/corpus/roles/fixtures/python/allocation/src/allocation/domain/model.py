from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import List, Optional, Set

from . import events
from .seedwork import AggregateRoot, Entity, ValueObject


@dataclass(unsafe_hash=True)
class OrderLine(ValueObject):
    orderid: str
    sku: str
    qty: int


class Batch(Entity):
    def __init__(self, ref: str, sku: str, qty: int, eta: Optional[date]):
        self.reference = ref
        self.sku = sku
        self.eta = eta
        self._purchased_quantity = qty
        self._allocations: Set[OrderLine] = set()

    def can_allocate(self, line: OrderLine) -> bool:
        return self.sku == line.sku


class Product(AggregateRoot):
    def __init__(self, sku: str, batches: List[Batch], version_number: int = 0):
        self.sku = sku
        self.batches = batches
        self.version_number = version_number
        self.events: List[events.Event] = []
