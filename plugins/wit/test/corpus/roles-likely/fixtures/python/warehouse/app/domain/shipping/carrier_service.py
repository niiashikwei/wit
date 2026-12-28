import aiohttp


class CarrierService:
    def __init__(self, base_url: str):
        self.base_url = base_url

    async def book_pickup(self, shipment_id: str) -> str:
        async with aiohttp.ClientSession() as session:
            async with session.post(f"{self.base_url}/pickups", json={"shipment": shipment_id}) as resp:
                data = await resp.json()
                return data["pickup_id"]
