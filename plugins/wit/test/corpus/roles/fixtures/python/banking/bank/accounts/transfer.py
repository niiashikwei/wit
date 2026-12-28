from decimal import Decimal

from bank.shared.ddd import DomainService

from .domain import Account


class TransferService(DomainService):
    def transfer(self, source: Account, target: Account, amount: Decimal) -> None:
        if amount <= 0:
            raise ValueError("amount")
