package dev.pay.infra

import dev.pay.core.FraudCheck
import dev.pay.core.FxRates
import dev.pay.core.IdempotencyStore
import dev.pay.core.Ledger
import dev.pay.core.Money
import dev.pay.core.Payment
import dev.pay.core.Webhook
import java.math.BigDecimal
import java.math.RoundingMode
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

class RuleBasedFraudCheck(private val blockedIps: Set<String>) : FraudCheck {
    private val reports = ConcurrentHashMap<String, Boolean>()

    override fun score(payment: Payment, ip: String): Double =
        if (ip in blockedIps) 1.0 else (payment.money.amount.toDouble() / 10_000).coerceAtMost(0.9)

    override fun report(paymentId: String, fraudulent: Boolean) {
        reports[paymentId] = fraudulent
    }

    override fun explain(paymentId: String): List<String> {
        throw NotImplementedError("rule traces are not kept")
    }
}

class SiftFraudCheck(private val client: SiftClient) : FraudCheck {
    override fun score(payment: Payment, ip: String): Double = client.score(payment.id, ip)
    override fun report(paymentId: String, fraudulent: Boolean) = client.label(paymentId, fraudulent)
    override fun explain(paymentId: String): List<String> = client.reasons(paymentId)
}

class InMemoryLedger : Ledger {
    private val lines = mutableListOf<Triple<String, String, Money>>()

    override fun post(debit: String, credit: String, money: Money, memo: String): String {
        lines += Triple(debit, credit, money)
        return "E${lines.size}"
    }

    override fun balance(account: String): Money {
        val total = lines.fold(BigDecimal.ZERO) { acc, (d, c, m) ->
            when (account) {
                d -> acc - m.amount
                c -> acc + m.amount
                else -> acc
            }
        }
        return Money(total, "EUR")
    }

    override fun entries(account: String, from: Instant, to: Instant): List<String> {
        TODO("needs timestamps on lines")
    }

    override fun reverse(entryId: String): String {
        val (d, c, m) = lines[entryId.drop(1).toInt() - 1]
        return post(c, d, m, "reversal of $entryId")
    }
}

class FixedFxRates(private val table: Map<Pair<String, String>, BigDecimal>) : FxRates {
    override fun rate(from: String, to: String): BigDecimal = table[from to to] ?: error("no rate $from->$to")

    override fun convert(money: Money, to: String): Money =
        Money((money.amount * rate(money.currency, to)).setScale(2, RoundingMode.HALF_EVEN), to)

    override fun supportedCurrencies(): Set<String> = table.keys.flatMap { listOf(it.first, it.second) }.toSet()
}

class StripeWebhook(private val secret: String) : Webhook {
    override fun verify(payload: String, signature: String): Boolean {
        val mac = Mac.getInstance("HmacSHA256").apply { init(SecretKeySpec(secret.toByteArray(), "HmacSHA256")) }
        return mac.doFinal(payload.toByteArray()).joinToString("") { "%02x".format(it) } == signature
    }

    override fun parse(payload: String): Map<String, Any?> = com.squareup.moshi.Moshi.Builder().build()
        .adapter(Map::class.java).fromJson(payload) as Map<String, Any?>

    override fun acknowledge(eventId: String) {
        // Stripe needs only the 2xx response
    }
}

class RedisIdempotencyStore(private val redis: RedisCommands) : IdempotencyStore {
    override fun seen(key: String): Boolean = redis.exists("idem:$key") > 0

    override fun remember(key: String, response: String) {
        redis.setex("idem:$key", 86_400, response)
    }

    override fun response(key: String): String? = redis.get("idem:$key")

    override fun forget(key: String) {
        redis.del("idem:$key")
    }
}

class LocalIdempotencyStore : IdempotencyStore {
    private val responses = ConcurrentHashMap<String, String>()

    override fun seen(key: String): Boolean = responses.containsKey(key)

    override fun remember(key: String, response: String) {
        responses[key] = response
    }

    override fun response(key: String): String? = responses[key]

    override fun forget(key: String) = throw UnsupportedOperationException()
}

interface SiftClient {
    fun score(id: String, ip: String): Double
    fun label(id: String, bad: Boolean)
    fun reasons(id: String): List<String>
}

interface RedisCommands {
    fun exists(key: String): Long
    fun setex(key: String, seconds: Long, value: String)
    fun get(key: String): String?
    fun del(key: String)
}
