package io.ship.adapters

import org.springframework.web.reactive.function.client.WebClient
import org.springframework.web.reactive.function.client.awaitBody

class GeocodingService(private val web: WebClient) {
    suspend fun coordinates(address: String): Pair<Double, Double> =
        web.get().uri("/geocode?q={q}", address).retrieve().awaitBody()
}
