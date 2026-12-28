from app.domain.inventory.repository import ItemRepository
from app.domain.shipping.shipment import Shipment, ShipmentId
from app.repositories.shipment_repository import ShipmentRepository


class FulfilmentService:
    def __init__(self, items: ItemRepository, shipments: ShipmentRepository):
        self.items = items
        self.shipments = shipments

    async def fulfil(self, order_ref: str, skus: list[str]) -> Shipment:
        for code in skus:
            item = await self.items.by_sku(code)
            if item is None:
                raise LookupError(code)
            item.pick(1)
            await self.items.save(item)
        shipment = Shipment(ShipmentId(order_ref), order_ref, skus)
        await self.shipments.add(shipment)
        return shipment
