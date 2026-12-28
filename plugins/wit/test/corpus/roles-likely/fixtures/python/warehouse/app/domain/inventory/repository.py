from abc import ABC, abstractmethod

from .item import Item
from .item_id import ItemId


class ItemRepository(ABC):
    @abstractmethod
    async def get(self, item_id: ItemId) -> Item | None: ...

    @abstractmethod
    async def by_sku(self, code: str) -> Item | None: ...

    @abstractmethod
    async def save(self, item: Item) -> None: ...
