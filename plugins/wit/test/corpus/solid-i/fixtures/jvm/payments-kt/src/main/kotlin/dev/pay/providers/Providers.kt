package dev.pay.providers

import dev.pay.core.Money
import dev.pay.core.Payment
import dev.pay.core.PaymentProvider
import java.time.Instant
import java.util.UUID

class AdyenProvider(private val api: AdyenApi) : PaymentProvider {
    override fun authorize(money: Money, token: String): Payment {
        val res = api.authorise(money.amount.movePointRight(2).toLong(), money.currency, token)
        return Payment(res.pspReference, money, res.resultCode, Instant.now())
    }

    override fun capture(paymentId: String): Payment {
        val res = api.capture(paymentId)
        return Payment(paymentId, res.money, "captured", Instant.now())
    }

    override fun refund(paymentId: String, money: Money?): Payment {
        val res = api.refund(paymentId, money?.amount?.movePointRight(2)?.toLong())
        return Payment(res.pspReference, res.money, "refunded", Instant.now())
    }

    override fun cancel(paymentId: String) {
        api.cancel(paymentId)
    }

    override fun status(paymentId: String): String = api.status(paymentId)
}

class BankTransferProvider(private val iban: String) : PaymentProvider {
    private val payments = mutableMapOf<String, Payment>()

    override fun authorize(money: Money, token: String): Payment {
        val p = Payment(UUID.randomUUID().toString(), money, "awaiting_transfer", Instant.now())
        payments[p.id] = p
        return p
    }

    override fun capture(paymentId: String): Payment =
        throw UnsupportedOperationException("bank transfers are captured when the money arrives")

    override fun refund(paymentId: String, money: Money?): Payment = TODO("manual refunds via $iban")

    override fun cancel(paymentId: String) {
        payments.remove(paymentId)
    }

    override fun status(paymentId: String): String = payments[paymentId]?.status ?: "unknown"
}

class CryptoProvider : PaymentProvider {
    override fun authorize(money: Money, token: String): Payment =
        Payment(token, money, "pending_confirmations", Instant.now())

    override fun capture(paymentId: String): Payment = TODO()

    override fun refund(paymentId: String, money: Money?): Payment = TODO()

    override fun cancel(paymentId: String) = TODO()

    override fun status(paymentId: String): String = "pending_confirmations"
}

class SandboxProvider : PaymentProvider {
    override fun authorize(money: Money, token: String): Payment =
        Payment("sandbox-$token", money, if (token == "declined") "refused" else "authorised", Instant.now())

    override fun capture(paymentId: String): Payment = Payment(paymentId, Money(java.math.BigDecimal.ONE, "EUR"), "captured", Instant.now())

    override fun refund(paymentId: String, money: Money?): Payment =
        Payment(paymentId, money ?: Money(java.math.BigDecimal.ONE, "EUR"), "refunded", Instant.now())

    override fun cancel(paymentId: String) {
        if (paymentId.startsWith("live-")) throw UnsupportedOperationException("not supported for live ids")
        println("cancelled $paymentId")
    }

    override fun status(paymentId: String): String = if (paymentId.startsWith("sandbox-")) "authorised" else "unknown"
}

interface AdyenApi {
    fun authorise(minor: Long, currency: String, token: String): AdyenResult
    fun capture(ref: String): AdyenResult
    fun refund(ref: String, minor: Long?): AdyenResult
    fun cancel(ref: String)
    fun status(ref: String): String
}

data class AdyenResult(val pspReference: String, val resultCode: String, val money: Money)
