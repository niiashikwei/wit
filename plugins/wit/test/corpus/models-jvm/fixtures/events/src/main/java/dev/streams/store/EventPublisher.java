package dev.streams.store;

import org.springframework.context.event.EventListener;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Component;

@Component
public class EventPublisher {

    private final KafkaTemplate<String, byte[]> kafka;

    private long published;

    public EventPublisher(KafkaTemplate<String, byte[]> kafka) {
        this.kafka = kafka;
    }

    @EventListener
    public void on(StoredEvent event) {
        published++;
        kafka.send("events", event.toString().getBytes());
    }
}
