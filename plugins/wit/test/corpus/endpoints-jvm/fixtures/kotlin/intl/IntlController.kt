package com.example.intl

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/intl")
class IntlController {

    @GetMapping("/größe")
    fun `größe`() = "groß"

    @GetMapping("/日本/{id}")
    fun 日本(@PathVariable id: String) = id

    @GetMapping("/emoji/🎉")
    fun party() = "🎉"

    @GetMapping("/esc/\u00e9t\u00e9")
    fun summer() = "été"

    @GetMapping("/dollar/\$x")
    fun dollar() = "\$x is literal here"

    // @GetMapping("/日本/old")
}
