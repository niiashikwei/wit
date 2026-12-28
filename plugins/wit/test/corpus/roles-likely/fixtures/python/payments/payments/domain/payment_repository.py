from typing import Optional, Protocol

from .payment import Payment, PaymentId


class PaymentRepository(Protocol):
    def get(self, payment_id: PaymentId) -> Optional[Payment]: ...

    def save(self, payment: Payment) -> None: ...
