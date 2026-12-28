package io.ship.domain.service

import io.ship.domain.model.Parcel

class RoutingService(private val hubs: List<String>) {
    fun nextHub(parcel: Parcel, from: String): String =
        hubs.getOrElse(hubs.indexOf(from) + 1) { hubs.last() }
}
