package com.example.inventory

import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.*

@RestController
@RequestMapping("/api/warehouses")
class WarehouseController(private val warehouses: Warehouses) {

    @GetMapping
    fun all() = warehouses.all()

    @GetMapping("/{code}")
    fun one(@PathVariable code: String): ResponseEntity<Warehouse> =
        warehouses.one(code)?.let { ResponseEntity.ok(it) } ?: ResponseEntity.notFound().build()

    @PostMapping
    fun open(@RequestBody w: Warehouse) = warehouses.open(w)

    @PutMapping("/{code}")
    fun replace(@PathVariable code: String, @RequestBody w: Warehouse) = warehouses.replace(code, w)

    @PatchMapping("/{code}")
    fun rename(@PathVariable code: String, @RequestBody name: String) = warehouses.rename(code, name)

    @DeleteMapping("/{code}")
    fun close(@PathVariable code: String) = warehouses.close(code)

    @GetMapping("/{code}/bins")
    fun bins(@PathVariable code: String) = warehouses.bins(code)

    @PostMapping("/{code}/bins")
    fun addBin(@PathVariable code: String, @RequestBody bin: Bin) = warehouses.addBin(code, bin)

    @GetMapping("/{code}/bins/{bin}")
    fun bin(@PathVariable code: String, @PathVariable bin: String) = warehouses.bin(code, bin)

    @DeleteMapping("/{code}/bins/{bin}")
    fun removeBin(@PathVariable code: String, @PathVariable bin: String) = warehouses.removeBin(code, bin)

    @ExceptionHandler(NoSuchElementException::class)
    fun missing(e: NoSuchElementException): ResponseEntity<String> = ResponseEntity.notFound().build()
}
