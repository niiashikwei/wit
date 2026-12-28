package io.ship.adapters

import org.springframework.cloud.openfeign.FeignClient
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping

@FeignClient(name = "carrier", url = "\${carrier.url}")
interface CarrierService {
    @PostMapping("/pickups/{tracking}")
    fun bookPickup(@PathVariable tracking: String): String
}
