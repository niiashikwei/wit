from decimal import Decimal


class CopayCalculator:
    """The patient's share of a visit, from the plan's rules."""

    def __init__(self, rate: Decimal, cap: Decimal):
        self.rate = rate
        self.cap = cap

    def copay(self, fee: Decimal) -> Decimal:
        return min(fee * self.rate, self.cap)
