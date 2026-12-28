package com.example.bookstore

import org.springframework.http.HttpEntity
import org.springframework.http.HttpMethod
import org.springframework.stereotype.Service
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.client.RestClient
import org.springframework.web.client.RestTemplate
import org.springframework.web.client.getForObject
import org.springframework.web.reactive.function.client.WebClient

@Service
@RequestMapping("/catalog-service")
class CatalogService(
    private val restTemplate: RestTemplate,
    private val webClient: WebClient,
    private val restClient: RestClient,
) {

    fun book(id: Long): Book? = restTemplate.getForObject<Book>("/books/{id}", id)

    fun add(book: Book) {
        webClient.post().uri("/books").bodyValue(book).retrieve().toBodilessEntity().block()
    }

    fun author(id: Long): Author? = restClient.get().uri("/authors/{id}", id).retrieve().body(Author::class.java)

    fun remove(id: Long) = restTemplate.delete("/books/{id}", id)

    fun replaceAll(books: List<Book>) {
        RestTemplate().exchange("/books", HttpMethod.PUT, HttpEntity(books), Void::class.java)
    }

    @GetMapping("/cached")
    fun cached(): List<Book> = emptyList()
}
