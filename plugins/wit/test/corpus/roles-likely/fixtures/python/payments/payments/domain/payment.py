from dataclasses import dataclass
from decimal import Decimal
from enum import Enum


@dataclass(frozen=True)
class PaymentId:
    value: str


@dataclass(frozen=True)
class Money:
    amount: Decimal
    currency: str

    def __add__(self, other: "Money") -> "Money":
        assert other.currency == self.currency
        return Money(self.amount + other.amount, self.currency)


class Payment:
    def __init__(self, payment_id: PaymentId, amount: Money):
        self.id = payment_id
        self.amount = amount
        self.refunded = Money(Decimal(0), amount.currency)

    def refund(self, part: Money) -> None:
        if (self.refunded + part).amount > self.amount.amount:
            raise ValueError("refund exceeds payment")
        self.refunded = self.refunded + part
