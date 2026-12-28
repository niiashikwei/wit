from .item import Item


class RestockService:
    """Which items need reordering, and how many."""

    def __init__(self, reorder_point: int, batch: int):
        self.reorder_point = reorder_point
        self.batch = batch

    def to_reorder(self, items: list[Item]) -> dict[str, int]:
        return {str(i.id): self.batch for i in items if i.stock.on_hand <= self.reorder_point}
