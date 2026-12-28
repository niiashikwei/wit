package com.example.bookstore

import org.springframework.beans.factory.annotation.Value
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

object ApiPaths {
    const val BASE = "/api/v3"
    const val ORDERS = "$BASE/orders"
    const val UNUSED = "/api/unused"
}

@RestController
@RequestMapping(ApiPaths.ORDERS)
class OrderApi(private val orders: OrderStore) {

    @Value("\${orders.limit:10}")
    private var limit: Int = 10

    @GetMapping
    fun list(): List<Order> = orders.all().take(limit)

    @GetMapping("/{id}")
    fun one(@PathVariable id: String): Order = orders.one(id)

    @PostMapping
    fun place(@RequestBody order: Order): Order = orders.place(order)

    @GetMapping(ITEMS)
    fun items(@PathVariable id: String): List<Item> = orders.one(id).items

    @GetMapping("$ITEMS/{itemId}")
    fun item(@PathVariable id: String, @PathVariable itemId: String): Item =
        orders.one(id).items.first { it.id == itemId }

    companion object {
        const val ITEMS = "/{id}/items"
    }
}
