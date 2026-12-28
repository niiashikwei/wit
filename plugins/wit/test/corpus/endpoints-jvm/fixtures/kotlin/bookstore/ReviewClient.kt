package com.example.bookstore

import org.springframework.cloud.openfeign.FeignClient
import org.springframework.web.bind.annotation.DeleteMapping
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestMethod

@FeignClient(name = "reviews", url = "\${reviews.url}")
interface ReviewClient {

    @GetMapping("/reviews/{bookId}")
    fun forBook(@PathVariable bookId: Long): List<Review>

    @PostMapping("/reviews")
    fun add(@RequestBody review: Review): Review

    @DeleteMapping("/reviews/{id}")
    fun remove(@PathVariable id: Long)

    @RequestMapping(method = [RequestMethod.PUT], value = ["/reviews/{id}"])
    fun replace(@PathVariable id: Long, @RequestBody review: Review): Review
}
