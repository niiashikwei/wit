// Kotlin fixture: hand counts sit beside each row of the table in code-scan.test.ts.
package demo

class Cart(private val items: List<Item>) {
    fun total(discount: Double = 0.0): Double {
        var sum = 0.0
        for (item in items) {
            sum += if (item.free) 0.0 else item.price
        }
        return sum * (1 - discount)
    }

    fun label(n: Int?): String = when (n ?: 0) {
        0 -> "none"
        1, 2 -> "few"
        else -> items.map { it -> it.name }.joinToString()
    }

    fun <T> Iterable<T>.firstOk(pred: (T) -> Boolean): T? {
        this.forEach { if (pred(it) && it != null) return it }
        return null
    }

    val text = """if (x) { while } ${items.size}"""
}
