from decimal import Decimal

from payments.domain.payment import Money


class PayoutService:
    def __init__(self, payments, payouts, fee_rate: Decimal):
        self.payments = payments
        self.payouts = payouts
        self.fee_rate = fee_rate

    def settle(self, merchant_id: str, gross: Money) -> Money:
        net = Money(gross.amount * (1 - self.fee_rate), gross.currency)
        self.payouts.record(merchant_id, net)
        return net
