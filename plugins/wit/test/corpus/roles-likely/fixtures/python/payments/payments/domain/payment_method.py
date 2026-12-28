from datetime import date


class PaymentMethod:
    def __init__(self, method_id: str, customer_id: str, last4: str, expires: date):
        self.id = method_id
        self.customer_id = customer_id
        self.last4 = last4
        self.expires = expires
        self.default = False

    def make_default(self) -> None:
        self.default = True

    def expired(self, today: date) -> bool:
        return today > self.expires
