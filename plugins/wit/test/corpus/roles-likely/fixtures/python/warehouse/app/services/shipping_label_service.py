import httpx


class ShippingLabelService:
    def __init__(self, token: str):
        self._client = httpx.AsyncClient(base_url="https://labels.example", headers={"Authorization": f"Bearer {token}"})

    async def label_pdf(self, shipment_id: str) -> bytes:
        resp = await self._client.get(f"/labels/{shipment_id}.pdf")
        resp.raise_for_status()
        return resp.content
