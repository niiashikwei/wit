package com.acme.ordering.infrastructure.client;

import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.core.publisher.Mono;

@Component
public class PaymentService {
    private final WebClient client;

    public PaymentService(WebClient.Builder builder) {
        this.client = builder.baseUrl("http://payments").build();
    }

    public Mono<String> authorize(String orderId, long cents) {
        return client.post().uri("/authorizations").bodyValue(new Object[] {orderId, cents}).retrieve().bodyToMono(String.class);
    }
}
