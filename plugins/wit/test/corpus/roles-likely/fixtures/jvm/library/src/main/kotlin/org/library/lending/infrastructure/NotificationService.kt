package org.library.lending.infrastructure

import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse

class NotificationService(private val client: HttpClient = HttpClient.newHttpClient()) {
    fun remind(memberId: String, message: String) {
        val req = HttpRequest.newBuilder(URI.create("https://notify.example/members/$memberId"))
            .POST(HttpRequest.BodyPublishers.ofString(message))
            .build()
        client.send(req, HttpResponse.BodyHandlers.discarding())
    }
}
