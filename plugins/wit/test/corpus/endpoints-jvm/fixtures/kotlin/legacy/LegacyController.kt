package com.example.legacy

import org.springframework.stereotype.Controller
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestMethod
import org.springframework.web.bind.annotation.ResponseBody

@Controller
@RequestMapping("/legacy")
open class LegacyController {

    @RequestMapping(value = arrayOf("/a", "/b"), method = arrayOf(RequestMethod.GET))
    @ResponseBody
    open fun ab(): String = "ab"

    @RequestMapping(method = [RequestMethod.POST])
    @ResponseBody
    open fun post(): String = "posted"

    @RequestMapping
    @ResponseBody
    open fun any(): String = "any"

    @org.springframework.web.bind.annotation.GetMapping("/fq")
    @ResponseBody
    open fun fq(): String = "fully qualified"

    // TODO: @PutMapping("/c")
}
