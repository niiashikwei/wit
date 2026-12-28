package com.example.test

import com.example.bookstore.BookController
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest
import org.springframework.boot.test.web.client.TestRestTemplate
import org.springframework.boot.test.web.client.getForEntity
import org.springframework.test.web.reactive.server.WebTestClient
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post

@WebMvcTest(BookController::class)
class BookControllerTest(@Autowired val mockMvc: MockMvc) {

    @Autowired
    lateinit var webTestClient: WebTestClient

    @Autowired
    lateinit var restTemplate: TestRestTemplate

    @Test
    fun `GET api books returns 200`() {
        mockMvc.get("/api/books/1").andExpect { status { isOk() } }
    }

    @Test
    fun `POST api books creates`() {
        mockMvc.post("/api/books") {
            contentType = org.springframework.http.MediaType.APPLICATION_JSON
            content = """{"title": "x"}"""
        }.andExpect { status { isCreated() } }
    }

    @Test
    fun `lists with WebTestClient`() {
        webTestClient.get().uri("/api/books").exchange().expectStatus().isOk
    }

    @Test
    fun `lists with TestRestTemplate`() {
        restTemplate.getForEntity<String>("/api/books")
    }
}
