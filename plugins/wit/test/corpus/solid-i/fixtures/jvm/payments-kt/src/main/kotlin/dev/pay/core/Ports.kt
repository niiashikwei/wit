package dev.pay.core

import java.math.BigDecimal
import java.time.Instant

data class Money(val amount: BigDecimal, val currency: String)
data class Payment(val id: String, val money: Money, val status: String, val at: Instant)

interface PaymentProvider {
    fun authorize(money: Money, token: String): Payment
    fun capture(paymentId: String): Payment
    fun refund(paymentId: String, money: Money? = null): Payment
    fun cancel(paymentId: String)
    fun status(paymentId: String): String
}

interface FraudCheck {
    fun score(payment: Payment, ip: String): Double
    fun report(paymentId: String, fraudulent: Boolean)
    fun explain(paymentId: String): List<String>
}

interface Ledger {
    fun post(debit: String, credit: String, money: Money, memo: String): String
    fun balance(account: String): Money
    fun entries(account: String, from: Instant, to: Instant): List<String>
    fun reverse(entryId: String): String
}

interface FxRates {
    fun rate(from: String, to: String): BigDecimal
    fun convert(money: Money, to: String): Money
    fun supportedCurrencies(): Set<String>
}

interface Webhook {
    fun verify(payload: String, signature: String): Boolean
    fun parse(payload: String): Map<String, Any?>
    fun acknowledge(eventId: String)
}

interface IdempotencyStore {
    fun seen(key: String): Boolean
    fun remember(key: String, response: String)
    fun response(key: String): String?
    fun forget(key: String)
}
