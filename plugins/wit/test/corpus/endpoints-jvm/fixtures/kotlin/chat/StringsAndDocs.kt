package com.example.chat

import org.springframework.web.bind.annotation.GetMapping

/**
 * Docs for [GetMapping]: write `@GetMapping("/kdoc")` on a controller method.
 */
val SAMPLE = """
    @RestController
    class Raw {
        @GetMapping("/raw")
        fun raw() = "raw"
    }
"""

fun template(path: String) = "@PostMapping(\"${path.trim()}\") fun p() = Unit"

class Plain {
    @GetMapping("/plain")
    fun plain() = "a plain class is no controller"
}
