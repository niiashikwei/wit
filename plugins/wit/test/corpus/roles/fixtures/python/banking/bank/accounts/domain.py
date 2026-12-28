from dataclasses import dataclass
from decimal import Decimal

from bank.shared import ddd
from bank.shared.ddd import AggregateRoot, ValueObject


@dataclass(frozen=True)
class AccountNumber(ValueObject):
    value: str


@dataclass(frozen=True)
class Balance(ddd.ValueObject):
    amount: Decimal


class Account(AggregateRoot["AccountNumber"]):
    def __init__(self, number: AccountNumber):
        self.id = number
        self.balance = Balance(Decimal(0))


class Statement(ddd.Entity[int]):
    def __init__(self, id: int, lines: list):
        self.id = id
        self.lines = lines


@dataclass(frozen=True)
class Iban:
    value: str
