from dataclasses import dataclass

from .item_id import ItemId
from .stock_level import StockLevel


@dataclass(frozen=True)
class Sku:
    code: str

    def __post_init__(self):
        if not self.code.isalnum():
            raise ValueError("sku must be alphanumeric")


class Item:
    def __init__(self, item_id: ItemId, sku: Sku, name: str):
        self.id = item_id
        self.sku = sku
        self.name = name
        self.stock = StockLevel(0)

    def receive(self, qty: int) -> None:
        self.stock = self.stock.add(qty)

    def pick(self, qty: int) -> None:
        self.stock = self.stock.remove(qty)
