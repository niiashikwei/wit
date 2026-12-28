package com.example.chat

import org.springframework.messaging.handler.annotation.MessageMapping
import org.springframework.messaging.handler.annotation.SendTo
import org.springframework.stereotype.Controller
import org.springframework.ui.Model
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestMethod
import org.springframework.web.bind.annotation.ResponseBody

@Controller
@RequestMapping("/chat")
class MessageController(private val rooms: Rooms) {

    @GetMapping
    fun page(model: Model): String {
        model.addAttribute("rooms", rooms.names())
        return "chat"
    }

    @PostMapping("/messages")
    @ResponseBody
    fun post(@RequestBody message: Message): Message = rooms.post(message)

    @MessageMapping("/send")
    @SendTo("/topic/messages")
    fun relay(message: Message): Message = message

    @GetMapping("/rooms/{room}")
    fun room(@PathVariable room: String, model: Model): String {
        model.addAttribute("room", rooms.get(room))
        return "room"
    }

    @RequestMapping("/rooms/{room}/leave", method = [RequestMethod.POST, RequestMethod.DELETE])
    @ResponseBody
    fun leave(@PathVariable room: String) = rooms.leave(room)
}
