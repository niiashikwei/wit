import pytest

from app.domain.inventory.item import Item, Sku
from app.domain.inventory.item_id import ItemId


class InMemoryItemRepository:
    def __init__(self):
        self.items = {}

    async def get(self, item_id):
        return self.items.get(item_id)

    async def save(self, item):
        self.items[item.id] = item


def test_cannot_pick_more_than_on_hand():
    item = Item(ItemId.new(), Sku("A1"), "lamp")
    with pytest.raises(ValueError):
        item.pick(1)
