from uuid import uuid4

from payments.domain.payment import Money, Payment, PaymentId
from payments.domain.payment_repository import PaymentRepository


class PaymentService:
    def __init__(self, payments: PaymentRepository, gateway):
        self.payments = payments
        self.gateway = gateway

    def take(self, amount: Money, token: str) -> PaymentId:
        payment = Payment(PaymentId(str(uuid4())), amount)
        self.gateway.charge(token, amount)
        self.payments.save(payment)
        return payment.id
