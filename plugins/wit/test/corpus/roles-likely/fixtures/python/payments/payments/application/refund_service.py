from payments.domain.payment import Money, PaymentId
from payments.domain.payment_repository import PaymentRepository


class RefundService:
    def __init__(self, payments: PaymentRepository):
        self.payments = payments

    def refund(self, payment_id: PaymentId, part: Money) -> None:
        payment = self.payments.get(payment_id)
        if payment is None:
            raise LookupError(payment_id)
        payment.refund(part)
        self.payments.save(payment)
