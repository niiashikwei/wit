package com.example.admin

import org.springframework.stereotype.Component
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@GetMapping("/top-level")
fun topLevel() = "a top-level function is no handler"

@PostMapping("/top-level")
fun topLevelPost() = Unit

data class Point(val x: Int, val y: Int)

@RestController
class Real {
    @GetMapping("/real")
    fun real() = Point(1, 2)
}

class NotController(val name: String)

@GetMapping("/orphan")
fun orphan() = NotController("x")

@Component
@RequestMapping("/component")
class Comp {
    @GetMapping("/x")
    fun x() = "component"
}
