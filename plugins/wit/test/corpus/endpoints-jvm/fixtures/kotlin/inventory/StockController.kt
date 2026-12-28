package com.example.inventory

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestMethod
import org.springframework.web.bind.annotation.RestController

private const val STOCK = "/api/stock"
private const val BY_SKU = "/{sku}"

@RestController
@RequestMapping(STOCK, "/api/inventory/stock")
class StockController(private val stock: Stock) {

    @GetMapping
    fun all() = stock.all()

    @GetMapping(BY_SKU)
    fun one(@PathVariable sku: String) = stock.one(sku)

    @PostMapping("$BY_SKU/adjust")
    fun adjust(@PathVariable sku: String, @RequestBody delta: Int) = stock.adjust(sku, delta)

    @RequestMapping(value = [BY_SKU + "/reserve"], method = [RequestMethod.POST, RequestMethod.DELETE])
    fun reserve(@PathVariable sku: String) = stock.toggleReservation(sku)
}
