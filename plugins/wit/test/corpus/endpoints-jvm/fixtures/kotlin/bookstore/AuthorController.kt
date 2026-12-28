package com.example.bookstore

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

/* Kotlin block comments nest:
   /* @GetMapping("/nested") */
   so this is still a comment: @PostMapping("/still-comment")
*/
@RestController
@RequestMapping(value = ["/api/authors", "/api/writers"])
class AuthorController(private val authors: AuthorRepository) {

    @GetMapping
    fun all(): List<Author> = authors.findAll()

    @GetMapping("/{id}", "/by-id/{id}")
    fun one(@PathVariable id: Long): Author = authors.findById(id).orElseThrow()

    @PostMapping(path = ["/import"])
    fun import(@RequestBody list: List<Author>): Int = authors.saveAll(list).size
}
