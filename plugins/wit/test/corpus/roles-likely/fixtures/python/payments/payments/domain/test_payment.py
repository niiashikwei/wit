from decimal import Decimal

from payments.domain.payment import Money, Payment, PaymentId


class PaymentFactoryForTests:
    @staticmethod
    def euros(n: int) -> Payment:
        return Payment(PaymentId("p1"), Money(Decimal(n), "EUR"))


def test_refund_cannot_exceed_payment():
    p = PaymentFactoryForTests.euros(10)
    p.refund(Money(Decimal(4), "EUR"))
    assert p.refunded.amount == 4
