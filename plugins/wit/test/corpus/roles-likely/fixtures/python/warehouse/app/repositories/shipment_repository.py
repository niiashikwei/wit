from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.shipping.shipment import Shipment


class ShipmentRepository:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def add(self, shipment: Shipment) -> None:
        self.session.add(shipment)

    async def pending(self) -> list[Shipment]:
        result = await self.session.execute("select * from shipments where dispatched_at is null")
        return list(result.scalars())
