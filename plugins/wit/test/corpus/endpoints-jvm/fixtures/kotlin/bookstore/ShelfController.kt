package com.example.bookstore

import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("shelves")
class ShelfController @Autowired constructor(private val repo: ShelfRepository) {

    init {
        require(repo.isReady()) { "the shelf repository isn't ready" }
    }

    @GetMapping
    fun all(): List<Shelf> = repo.all()

    @GetMapping("{id}")
    fun one(@PathVariable id: Long): Shelf {
        log.info("GET /shelves/{}", id)
        return repo.one(id)
    }

    @PutMapping("/{id}/books/{bookId}")
    fun shelve(@PathVariable id: Long, @PathVariable bookId: Long) = repo.add(id, bookId)

    @DeleteMapping("/{id}/books/{bookId}")
    fun unshelve(@PathVariable id: Long, @PathVariable bookId: Long) = repo.remove(id, bookId)

    companion object {
        private val log = LoggerFactory.getLogger(ShelfController::class.java)
    }

    @GetMapping("/count")
    fun count(): Int = repo.all().size
}
