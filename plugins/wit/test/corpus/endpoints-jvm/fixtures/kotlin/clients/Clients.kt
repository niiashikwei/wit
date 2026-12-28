package com.example.clients

import org.springframework.cloud.openfeign.FeignClient
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.service.annotation.GetExchange
import org.springframework.web.service.annotation.HttpExchange
import org.springframework.web.service.annotation.PutExchange

@FeignClient("billing")
interface BillingClient {
    @GetMapping("/invoices/{id}")
    fun invoice(@PathVariable id: String): Invoice

    @PostMapping("/invoices")
    fun create(invoice: Invoice): Invoice
}

@HttpExchange("/api/shipping")
interface ShippingClient {
    @GetExchange("/{id}")
    fun shipment(@PathVariable id: String): Shipment

    @PutExchange("/{id}")
    fun update(@PathVariable id: String, shipment: Shipment): Shipment
}
