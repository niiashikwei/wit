from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.inventory.item import Item
from app.domain.inventory.repository import ItemRepository


class SqlAlchemyItemRepository(ItemRepository):
    def __init__(self, session: AsyncSession):
        self.session = session

    async def get(self, item_id):
        return await self.session.get(Item, item_id)

    async def by_sku(self, code):
        return (await self.session.scalars(select(Item).where(Item.sku == code))).first()

    async def save(self, item):
        self.session.add(item)
        await self.session.flush()
