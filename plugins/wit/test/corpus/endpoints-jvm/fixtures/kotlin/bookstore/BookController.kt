package com.example.bookstore

import org.slf4j.LoggerFactory
import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/books")
class BookController(private val service: BookService) {

    private val log = LoggerFactory.getLogger(javaClass)

    @GetMapping
    fun all(): List<Book> = service.all()

    @GetMapping("/{id}")
    fun one(@PathVariable id: Long): Book {
        log.info("GET /api/books/$id")
        return service.one(id) ?: throw BookNotFound(id)
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    fun create(@RequestBody book: Book) = service.save(book)

    @PutMapping("/{id}")
    fun replace(@PathVariable id: Long, @RequestBody book: Book) = service.save(book.copy(id = id))

    @DeleteMapping("/{id}")
    fun delete(@PathVariable id: Long) {
        service.delete(id)
    }

    @GetMapping("/search")
    fun search(@RequestParam q: String): List<Book> = service.all().filter { it.title.contains(q, ignoreCase = true) }

    @PatchMapping("/{id}/price")
    fun reprice(@PathVariable id: Long, @RequestBody price: Price): Book =
        service.one(id)?.let { service.save(it.copy(price = price)) } ?: throw BookNotFound(id)

    // @GetMapping("/{id}/cover")
    // fun cover(@PathVariable id: Long): ByteArray = service.cover(id)
}
