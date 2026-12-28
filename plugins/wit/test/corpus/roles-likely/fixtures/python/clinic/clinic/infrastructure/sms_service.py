import httpx


class SmsService:
    def __init__(self, client: httpx.Client | None = None):
        self.client = client or httpx.Client(base_url="https://sms.example")

    def send(self, phone: str, text: str) -> None:
        self.client.post("/messages", json={"to": phone, "body": text}).raise_for_status()
