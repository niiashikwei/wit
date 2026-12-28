package com.example.coroutines

import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import org.springframework.http.MediaType
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.reactive.function.client.WebClient
import org.springframework.web.reactive.function.client.awaitBody

@RestController
class StreamController(private val repo: TickRepository, private val web: WebClient) {

    @GetMapping("/api/stream/ticks", produces = [MediaType.TEXT_EVENT_STREAM_VALUE])
    fun ticks(): Flow<Tick> = flow {
        while (true) {
            emit(Tick(System.currentTimeMillis()))
            delay(1000)
        }
    }

    @GetMapping("/api/stream/{id}")
    suspend fun one(@PathVariable id: String): Tick? = repo.find(id)

    @PostMapping("/api/stream")
    suspend fun add(@RequestBody tick: Tick): Tick = repo.save(tick)

    @RequestMapping("/api/stream/any")
    suspend fun any(): String = web.get().uri("/api/stream/upstream").retrieve().awaitBody()
}
