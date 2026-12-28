import requests

STRIPE = "https://api.stripe.example/v1"


class StripeService:
    def __init__(self, secret: str):
        self.auth = (secret, "")

    def charge(self, token: str, amount) -> str:
        r = requests.post(f"{STRIPE}/charges", auth=self.auth, data={"source": token, "amount": int(amount.amount * 100)})
        r.raise_for_status()
        return r.json()["id"]
