package com.example.misc

import org.springframework.web.bind.annotation.RestController

@RestController
class Lookalikes {

    private val routes = mutableMapOf<String, String>()

    @JvmName("getMappingFor")
    fun mappingFor(path: String): String? = routes[path]

    fun describe(kind: String): String = when (kind) {
        "get" -> "@GetMapping(\"/described\")"
        "post" -> "@PostMapping(\"/described\")"
        else -> "@RequestMapping"
    }

    fun register() {
        getMapping("/registered")
        requestMapping("/also")
    }

    private fun getMapping(path: String) {
        routes[path] = "GET"
    }

    private fun requestMapping(path: String) {
        routes[path] = "ANY"
    }
}
