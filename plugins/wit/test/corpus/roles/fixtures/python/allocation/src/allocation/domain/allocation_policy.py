from typing import List

from .model import Batch, OrderLine
from .seedwork import DomainService


class AllocationPolicy(DomainService):
    def choose(self, line: OrderLine, batches: List[Batch]) -> Batch:
        return next(b for b in sorted(batches, key=lambda b: b.eta or 0) if b.can_allocate(line))
