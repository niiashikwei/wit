from payments.domain.payment import Money, Payment, PaymentId


class PostgresPaymentRepository:
    def __init__(self, conn):
        self.conn = conn

    def get(self, payment_id: PaymentId):
        row = self.conn.execute("select amount, currency from payments where id = %s", (payment_id.value,)).fetchone()
        return row and Payment(payment_id, Money(row[0], row[1]))

    def save(self, payment: Payment) -> None:
        self.conn.execute("insert into payments (id) values (%s) on conflict do nothing", (payment.id.value,))
