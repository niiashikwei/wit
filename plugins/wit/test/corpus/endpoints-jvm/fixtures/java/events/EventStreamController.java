package com.example.events;

import java.time.Duration;

import org.springframework.http.MediaType;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.SendTo;
import org.springframework.messaging.simp.annotation.SubscribeMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import reactor.core.publisher.Flux;

@RestController
@RequestMapping("/events")
public class EventStreamController {

    private final EventBus bus;

    public EventStreamController(EventBus bus) {
        this.bus = bus;
    }

    @GetMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public Flux<Event> stream() {
        return bus.events().mergeWith(Flux.interval(Duration.ofSeconds(15)).map(i -> Event.ping()));
    }

    @PostMapping("/publish")
    public void publish(@RequestBody Event event) {
        bus.publish(event);
    }

    @MessageMapping("/chat.send")
    @SendTo("/topic/public")
    public ChatMessage send(ChatMessage message) {
        return message;
    }

    @SubscribeMapping("/topic/news")
    public String news() {
        return bus.headline();
    }
}
