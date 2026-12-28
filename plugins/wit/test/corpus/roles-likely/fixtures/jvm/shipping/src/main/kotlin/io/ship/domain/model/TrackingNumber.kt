package io.ship.domain.model

@JvmInline
value class TrackingNumber(val value: String) {
    init {
        require(value.matches(Regex("[A-Z]{2}\\d{9}[A-Z]{2}"))) { "bad tracking number" }
    }
}
